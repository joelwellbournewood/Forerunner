import { errorMessage, ForerunnerError, log } from "@forerunner/platform";
import type { JsonValue, ProjectRow, StateStore } from "@forerunner/state";
import { z } from "zod";
import { buildCard } from "../change-card.ts";
import { ownsProject } from "../ownership.ts";
import type { CommandContext, CommandDef } from "../types.ts";
import { asObject, authorOf, matchProjects, patchHumanPrefs, resolveProject } from "./shared.ts";

/**
 * Context (spec Q.3): there is always an active project. It is stored per human in
 * human.notify_prefs under "active_project", with the last ten under "project_history" so
 * "go back" works. Commands without a named project apply to the active one.
 */
export const ACTIVE_PROJECT_KEY = "active_project";
export const PROJECT_HISTORY_KEY = "project_history";
const HISTORY_MAX = 10;

export async function activeProjectOf(store: StateStore, humanId: string): Promise<string | null> {
  const human = await store.human.get(humanId);
  const id = human?.notify_prefs[ACTIVE_PROJECT_KEY];
  return typeof id === "string" && id ? id : null;
}

function historyOf(prefs: Record<string, JsonValue>): string[] {
  const h = prefs[PROJECT_HISTORY_KEY];
  return Array.isArray(h) ? h.filter((x): x is string => typeof x === "string") : [];
}

const switchParams = z
  .object({
    /** Project name or id. */
    project: z.string().min(1).optional(),
    /** Go back to the previous active project. */
    back: z.boolean().optional(),
  })
  .refine((p) => !!p.project || p.back === true, { message: "name a project or say back" });
export type ProjectSwitchParams = z.infer<typeof switchParams>;

async function targetOf(
  params: ProjectSwitchParams,
  ctx: CommandContext,
): Promise<{ target: ProjectRow; current: ProjectRow | null; history: string[] }> {
  const human = await ctx.store.human.mustGet(ctx.humanId);
  const currentId =
    (human.notify_prefs[ACTIVE_PROJECT_KEY] as string | undefined) ?? ctx.activeProjectId ?? null;
  const current = currentId ? ((await ctx.store.project.get(currentId)) ?? null) : null;
  const history = historyOf(human.notify_prefs);
  if (params.back) {
    const previousId = [...history].reverse().find((id) => id !== currentId);
    const previous = previousId ? await ctx.store.project.get(previousId) : undefined;
    if (!previous) {
      throw new ForerunnerError("validation", "there is no previous project to go back to");
    }
    return { target: previous, current, history };
  }
  const { project } = await resolveProject(ctx, params.project);
  return { target: project, current, history };
}

function switchSentence(params: ProjectSwitchParams, target: ProjectRow): string {
  return params.back
    ? `Switched back to ${target.name}. Undo.`
    : `Switched the active project to ${target.name}. Undo.`;
}

export const projectSwitch: CommandDef<ProjectSwitchParams> = {
  name: "project.switch",
  description:
    "Make another project the active one by name, or go back to the previous active project.",
  params: switchParams,
  risk: "low",
  scope: "global",
  reversible: true,
  undoStrategy: "restore the previous active project from the change log",
  async plan(params, ctx) {
    const { target, current } = await targetOf(params, ctx);
    return buildCard({
      command: "project.switch",
      what: "the active project",
      oldValue: current?.name ?? "none",
      newValue: target.name,
      scope: "global",
      risk: "low",
      sentence: switchSentence(params, target),
      reversible: true,
      projectId: target.id,
      projectName: target.name,
    });
  },
  async run(params, ctx) {
    const { target, current, history } = await targetOf(params, ctx);
    const next = [...history.filter((id) => id !== target.id)];
    if (current && current.id !== target.id) next.push(current.id);
    const trimmed = [...new Set(next)].slice(-HISTORY_MAX);
    await patchHumanPrefs(ctx.store, ctx.humanId, {
      [ACTIVE_PROJECT_KEY]: target.id,
      [PROJECT_HISTORY_KEY]: trimmed,
    });
    return {
      before: { active_project: current?.id ?? null, project_history: history },
      after: { active_project: target.id, project_history: trimmed },
      sentence: switchSentence(params, target),
      projectId: target.id,
      activeProjectId: target.id,
    };
  },
  async undo(_params, before, _after, ctx) {
    const b = asObject(before);
    await patchHumanPrefs(ctx.store, ctx.humanId, {
      [ACTIVE_PROJECT_KEY]: typeof b.active_project === "string" ? b.active_project : null,
      [PROJECT_HISTORY_KEY]: Array.isArray(b.project_history) ? b.project_history : [],
    });
  },
};

const createParams = z.object({
  name: z.string().min(1).max(120),
  goal: z.string().default(""),
  repos: z.array(z.string()).default([]),
  /** Make it the active project. Default true. */
  switch: z.boolean().default(true),
});
export type ProjectCreateParams = z.infer<typeof createParams>;

function createSentence(p: ProjectCreateParams): string {
  return `Created the project ${p.name}${p.switch ? " and made it the active project" : ""}. Undo.`;
}

/** Names are unique, a deleted project's included: it keeps its name so it can be restored. */
async function assertNameFree(store: StateStore, name: string): Promise<void> {
  const existing = await store.project.byName(name);
  if (!existing) return;
  throw new ForerunnerError(
    "validation",
    existing.status === "archived"
      ? `a deleted project named ${name} still has this name; restore it or choose another name`
      : `a project named ${name} already exists`,
    { details: { projectId: existing.id } },
  );
}

export const projectCreate: CommandDef<ProjectCreateParams> = {
  name: "project.create",
  description: "Create a project with a name, a goal and optional repositories.",
  params: createParams,
  risk: "low",
  scope: "global",
  reversible: true,
  undoStrategy: "archive the created project and restore the previous active project",
  async plan(params, ctx) {
    await assertNameFree(ctx.store, params.name);
    return buildCard({
      command: "project.create",
      what: "the list of projects",
      oldValue: "without it",
      newValue: params.name,
      scope: "global",
      risk: "low",
      sentence: createSentence(params),
      reversible: true,
      projectName: params.name,
    });
  },
  async run(params, ctx) {
    await assertNameFree(ctx.store, params.name);
    const human = await ctx.store.human.mustGet(ctx.humanId);
    const project = await ctx.store.project.insert({
      name: params.name,
      goal: params.goal,
      repos: params.repos,
      autonomy_level: human.default_autonomy,
      ...authorOf(ctx),
    });
    // The standard doc set (spec G.5): the daemon's port scaffolds it as the dashboard's
    // create does; a port that fails never fails the creation (the daemon records the gap).
    try {
      await ctx.ports.projectCreated?.(project.id);
    } catch (e) {
      log("commands").warn("project docs hook failed", {
        projectId: project.id,
        error: errorMessage(e),
      });
    }
    const previousActive =
      (human.notify_prefs[ACTIVE_PROJECT_KEY] as string | undefined) ?? ctx.activeProjectId ?? null;
    if (params.switch) {
      await patchHumanPrefs(ctx.store, ctx.humanId, { [ACTIVE_PROJECT_KEY]: project.id });
    }
    return {
      before: { project_id: null, active_project: previousActive },
      after: {
        project_id: project.id,
        active_project: params.switch ? project.id : previousActive,
      },
      sentence: createSentence(params),
      projectId: project.id,
      activeProjectId: params.switch ? project.id : undefined,
    };
  },
  async undo(_params, before, after, ctx) {
    const a = asObject(after);
    const b = asObject(before);
    if (typeof a.project_id === "string") {
      const row = await ctx.store.project.get(a.project_id);
      if (row) {
        await ctx.store.project.update(row.id, row.version, {
          status: "archived",
          active: false,
          ...authorOf(ctx),
        });
      }
    }
    await patchHumanPrefs(ctx.store, ctx.humanId, {
      [ACTIVE_PROJECT_KEY]: typeof b.active_project === "string" ? b.active_project : null,
    });
  },
};

// ----- delete and restore (ADR 0095) -------------------------------------------------------

const archiveParams = z.object({
  /** Project name or id; never the active project by default, a delete names what it deletes. */
  project: z.string().min(1),
});
export type ProjectArchiveParams = z.infer<typeof archiveParams>;

/** On a shared state, another human's project is theirs to delete or restore. */
function assertMine(project: ProjectRow, ctx: CommandContext): void {
  if (!ownsProject(project, { humanId: ctx.humanId, agentId: ctx.agentId }))
    throw new ForerunnerError("tool_not_allowed", `${project.name} is not your project`, {
      details: { projectId: project.id },
    });
}

async function archiveTarget(p: ProjectArchiveParams, ctx: CommandContext): Promise<ProjectRow> {
  const { project } = await resolveProject(ctx, p.project);
  assertMine(project, ctx);
  const running = await ctx.store.session.list(
    { project_id: project.id, status: "running" },
    { limit: 1 },
  );
  if (running.length)
    throw new ForerunnerError(
      "validation",
      `a session is running in ${project.name}; stop it first, then delete the project`,
      { details: { projectId: project.id, sessionId: running[0]?.id ?? null } },
    );
  return project;
}

async function restoreTarget(p: ProjectArchiveParams, ctx: CommandContext): Promise<ProjectRow> {
  const named = p.project.trim();
  const direct = await ctx.store.project.get(named);
  if (direct) {
    assertMine(direct, ctx);
    if (direct.status === "archived") return direct;
    throw new ForerunnerError("validation", `${direct.name} is not deleted`);
  }
  const archived = (
    await ctx.store.project.list({ status: "archived" }, { orderBy: "name" })
  ).filter((x) => ownsProject(x, { humanId: ctx.humanId, agentId: ctx.agentId }));
  const matches = matchProjects(archived, named);
  if (matches.length === 1) return matches[0] as ProjectRow;
  throw new ForerunnerError(
    matches.length ? "validation" : "not_found",
    matches.length
      ? `several deleted projects match "${named}"`
      : `no deleted project named "${named}"`,
    { details: { candidates: (matches.length ? matches : archived).map((m) => m.name) } },
  );
}

async function setStatus(
  ctx: CommandContext,
  projectId: string,
  status: ProjectRow["status"],
  active: boolean,
): Promise<void> {
  const row = await ctx.store.project.mustGet(projectId);
  await ctx.store.project.update(row.id, row.version, { status, active, ...authorOf(ctx) });
  try {
    await ctx.ports.projectStatusChanged?.(projectId);
  } catch (e) {
    log("commands").warn("project schedules not refreshed", { projectId, error: errorMessage(e) });
  }
}

/** The active project after one is gone: the last one worked on that is still there, else none. */
async function nextActive(ctx: CommandContext, gone: string): Promise<string | null> {
  const human = await ctx.store.human.mustGet(ctx.humanId);
  for (const id of historyOf(human.notify_prefs).reverse()) {
    if (id !== gone && (await ctx.store.project.get(id))?.status === "active") return id;
  }
  return null;
}

const archiveSentence = (p: ProjectRow) =>
  `Deleted the project ${p.name}. Its data is kept and it can be restored. Undo.`;
const restoreSentence = (p: ProjectRow) => `Restored the project ${p.name}. Undo.`;

export const projectArchive: CommandDef<ProjectArchiveParams> = {
  name: "project.archive",
  description:
    "Delete a project: it leaves every list and nothing runs in it any more. Its data is kept, so project.restore brings it back.",
  params: archiveParams,
  risk: "medium",
  scope: "global",
  reversible: true,
  undoStrategy: "give the project its previous status back, and the active project",
  async plan(params, ctx) {
    const project = await archiveTarget(params, ctx);
    return buildCard({
      command: "project.archive",
      what: `the project ${project.name}`,
      oldValue: project.status,
      newValue: "deleted (can be restored)",
      scope: "global",
      risk: "medium",
      sentence: archiveSentence(project),
      reversible: true,
      projectId: project.id,
      projectName: project.name,
    });
  },
  async run(params, ctx) {
    const project = await archiveTarget(params, ctx);
    const stored = await activeProjectOf(ctx.store, ctx.humanId);
    await setStatus(ctx, project.id, "archived", false);
    const wasActive = (stored ?? ctx.activeProjectId) === project.id;
    const next = wasActive ? await nextActive(ctx, project.id) : stored;
    if (wasActive) await patchHumanPrefs(ctx.store, ctx.humanId, { [ACTIVE_PROJECT_KEY]: next });
    return {
      before: {
        project_id: project.id,
        status: project.status,
        active: project.active,
        active_project: stored,
      },
      after: { project_id: project.id, status: "archived", active: false, active_project: next },
      sentence: archiveSentence(project),
      projectId: project.id,
      ...(wasActive ? { activeProjectId: next } : {}),
    };
  },
  async undo(_params, before, _after, ctx) {
    const b = asObject(before);
    if (typeof b.project_id !== "string") return;
    await setStatus(
      ctx,
      b.project_id,
      b.status === "paused" ? "paused" : "active",
      b.active !== false,
    );
    if (b.active_project === b.project_id)
      await patchHumanPrefs(ctx.store, ctx.humanId, { [ACTIVE_PROJECT_KEY]: b.project_id });
  },
};

export const projectRestore: CommandDef<ProjectArchiveParams> = {
  name: "project.restore",
  description: "Bring a deleted project back, with everything it had.",
  params: archiveParams,
  risk: "low",
  scope: "global",
  reversible: true,
  undoStrategy: "delete the project again",
  async plan(params, ctx) {
    const project = await restoreTarget(params, ctx);
    return buildCard({
      command: "project.restore",
      what: `the project ${project.name}`,
      oldValue: "deleted",
      newValue: "active",
      scope: "global",
      risk: "low",
      sentence: restoreSentence(project),
      reversible: true,
      projectId: project.id,
      projectName: project.name,
    });
  },
  async run(params, ctx) {
    const project = await restoreTarget(params, ctx);
    await setStatus(ctx, project.id, "active", true);
    return {
      before: { project_id: project.id, status: "archived" },
      after: { project_id: project.id, status: "active" },
      sentence: restoreSentence(project),
      projectId: project.id,
    };
  },
  async undo(_params, before, _after, ctx) {
    const b = asObject(before);
    if (typeof b.project_id === "string") await setStatus(ctx, b.project_id, "archived", false);
  },
};
