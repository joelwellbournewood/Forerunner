import { errorMessage, ForerunnerError, log } from "@forerunner/platform";
import { joinedIntoOf, joinedRefusalSentence } from "@forerunner/runtime/daemon/join-words";
import type { JsonValue, ProjectRow, StateStore } from "@forerunner/state";
import { z } from "zod";
import { buildCard } from "../change-card.ts";
import type { CommandContext, CommandDef, CommandOutcome } from "../types.ts";
import { joinedCreateUndoBlocked } from "./project-join.ts";
import { asObject, authorOf, patchHumanPrefs, resolveProject } from "./shared.ts";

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

/**
 * The history after making `targetId` the active project: the project left (`currentId`) is the
 * last one, so "go back" returns to it, also when it was in the history before (it was kept at
 * its old place, and "go back" went to an older project); the target is not in it. Shared by
 * `project.switch` and `project.create` with `switch` (W15-36: the New project dialog's
 * creation kept no history, so "go back" found "no previous project").
 */
function historyAfterSwitch(
  history: string[],
  currentId: string | null,
  targetId: string,
): string[] {
  const next = history.filter((id) => id !== targetId && id !== currentId);
  if (currentId && currentId !== targetId) next.push(currentId);
  return next.slice(-HISTORY_MAX);
}

/**
 * The name a removed project keeps (W15-36): the Undo of its creation archives it and frees its
 * name for a new project, renaming it "<name> (removed)" (or "(removed 2)", … when that is
 * taken too); the name it had is kept in its settings for the words that say it was removed.
 */
const REMOVED_NAME_KEY = "removed_name";

/**
 * The name a project had before its creation was undone, or null for a project still there. A
 * project closed into another by Make one project (d1109-onerepo-join) was not removed: its page
 * and records stay readable under its name, so it is null here too (`joinedProjectRefusal`).
 */
export function removedProjectName(project: ProjectRow): string | null {
  if (project.status !== "archived") return null;
  if (joinedIntoOf(project)) return null;
  const kept = project.settings[REMOVED_NAME_KEY];
  return typeof kept === "string" && kept ? kept : project.name;
}

/**
 * W15B-02: what refuses anything that would start work on a removed project (a start from any
 * trigger, the intake's plan, a credential's wake), in one sentence; null for a project still
 * there. A removed project starts nothing, by itself or by a press (fail closed: money).
 */
export function removedProjectRefusal(project: ProjectRow): string | null {
  const joined = joinedProjectRefusal(project);
  if (joined) return joined;
  const name = removedProjectName(project);
  return name === null ? null : `The project "${name}" was removed, so nothing of it runs.`;
}

/**
 * d1109-onerepo-join (OJ-06): a project closed into another starts nothing of its own; its work
 * runs in the kept project. Null for any other project.
 */
export function joinedProjectRefusal(project: ProjectRow): string | null {
  const into = joinedIntoOf(project);
  return into ? joinedRefusalSentence(project.name, into.name) : null;
}

/** '"Kite club" joined "Site"': where a closed project's work went (a fragment), or null. */
export function joinedProjectWords(project: ProjectRow): string | null {
  const into = joinedIntoOf(project);
  return into ? `"${project.name}" joined "${into.name}"` : null;
}

/**
 * W15B-02: the state of a session of the project that runs now (running, paused or about to
 * run; running first), never counting the intake's planning call or the chat's own row; null
 * when none does. The creation's Undo is refused while one runs: removing the project under a
 * working session would leave it spending on a project that is gone.
 */
async function runningSessionOf(
  store: StateStore,
  projectId: string,
): Promise<"running" | "paused" | "planned" | null> {
  const rows = await store.session.list({
    project_id: projectId,
    status: ["running", "paused", "planned"],
  } as never);
  const work = rows.filter((s) => {
    if (s.summary === "conversation") return false;
    const plan = s.plan as { intake?: unknown } | null;
    return !(plan && typeof plan === "object" && !Array.isArray(plan) && plan.intake);
  });
  for (const state of ["running", "paused", "planned"] as const)
    if (work.some((s) => s.status === state)) return state;
  return null;
}

/**
 * W15B-02 (review of fix/w15-tail): the session's state and what to do, true for each (§5 rule
 * 9; the session page's own words: a paused session is one stopping after its task).
 */
const SESSION_STATE_WORDS = {
  running: "is running. Stop it first",
  paused: "is stopping after its task. Stop it now, or wait for it to end",
  planned: "is starting. Stop it first",
} as const;

async function freedName(store: StateStore, name: string): Promise<string> {
  for (let n = 1; ; n++) {
    const candidate = n === 1 ? `${name} (removed)` : `${name} (removed ${n})`;
    if (!(await store.project.byName(candidate))) return candidate;
  }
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
    // The latest project left that is still there: never a removed one (W15-36).
    for (const id of [...history].reverse()) {
      if (id === currentId) continue;
      const previous = await ctx.store.project.get(id);
      if (previous && previous.status !== "archived") return { target: previous, current, history };
    }
    // w8i-redo-minor-a (W8h-wr7-lowercase): a sentence the person reads (chat, the palette).
    throw new ForerunnerError("validation", "There is no earlier project to go back to.");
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
      // The read-back in one line when it waits for a yes (a chat turn that read a record).
      ask: params.back ? `Switch back to ${target.name}?` : `Switch to ${target.name}?`,
    });
  },
  async run(params, ctx) {
    const { target, current, history } = await targetOf(params, ctx);
    const trimmed = historyAfterSwitch(history, current?.id ?? null, target.id);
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
  /** Never back to a removed project (W15-36: its creation was undone since). */
  async undoBlocked(_params, before, _after, ctx) {
    const b = asObject(before);
    if (typeof b.active_project !== "string") return null;
    const previous = await ctx.store.project.get(b.active_project);
    const removed = previous ? removedProjectName(previous) : null;
    return removed === null ? null : `the project ${removed} was removed`;
  },
  async undo(_params, before, _after, ctx) {
    const b = asObject(before);
    await patchHumanPrefs(ctx.store, ctx.humanId, {
      [ACTIVE_PROJECT_KEY]: typeof b.active_project === "string" ? b.active_project : null,
      [PROJECT_HISTORY_KEY]: Array.isArray(b.project_history) ? b.project_history : [],
    });
  },
};

/**
 * w8-together (W8-join-4): `together`'s definition as the chat's model receives it. No id: the
 * daemon reads the repository's project from GitHub at the read-back and again at the yes.
 */
export const PROJECT_CREATE_TOGETHER_PARAM =
  "true to work on the repository together with the other Forerunner project it names, as the same project; only when the person asked to work on it together. Never a project id: the app reads the project from the repository.";

const createParams = z.object({
  name: z.string().min(1).max(120),
  goal: z.string().default(""),
  repos: z.array(z.string()).default([]),
  /** Make it the active project. Default true. */
  switch: z.boolean().default(true),
  together: z.literal(true).optional().describe(PROJECT_CREATE_TOGETHER_PARAM),
});
export type ProjectCreateParams = z.infer<typeof createParams>;

/** The other Forerunner project in the read-back: its name, or words that quote none. */
function togetherTarget(name: string | null): string {
  return name ? `"${name}"` : "another Forerunner project";
}

/**
 * W8-join-4: chat's Work together, read back once before anything is made. The name is the
 * repository's (cleaned and scanned); one that reads as an instruction is never quoted.
 */
export function togetherCreateAsk(name: string | null): string {
  return `Work on ${togetherTarget(name)} together: this Forerunner joins it as the same project. Nothing on GitHub changes now.`;
}

/** What chat's Work together did (Changes, the tool's answer): `target` already quoted. */
export function togetherCreatedSentence(target: string): string {
  return `Working on ${target} together with the other Forerunner now. Undo.`;
}

/** A name another project has, as the dashboard's create says it (one sentence, what to do). */
function duplicateProjectWords(name: string): string {
  return `There is already a project called "${name}". Pick another name.`;
}

function createSentence(p: ProjectCreateParams): string {
  return `Created the project ${p.name}${p.switch ? " and made it the active project" : ""}. Undo.`;
}

/**
 * The run's sentence names the project that was made (review of fix/d1109-onerepo-link: after
 * Work together the Changes row on "Kite club" read "Created the project Kites": the name typed,
 * not the one the daemon's creation gave it from the repository's marker, or a removed row's
 * own name when Work together brought it back). A name other than the one asked for came from
 * the repository, so the outcome carries the untrusted mark (d1109-chat-guard): the chat model
 * gets the sentence as data.
 */
function createdOutcomeWords(
  params: ProjectCreateParams,
  project: ProjectRow,
): Pick<CommandOutcome, "sentence" | "untrusted"> {
  const sentence = createSentence({ ...params, name: project.name });
  if (project.name === params.name) return { sentence };
  const repo = project.repos[0] ?? params.repos[0];
  return {
    sentence,
    untrusted: { source: "repo_file", ...(repo ? { origin: `repository:${repo}` } : {}) },
  };
}

/**
 * project.create's definition, as the chat's model receives it (d1109-onerepo-link, ADR 0117):
 * one repository or folder is one project, so a link another project uses is refused with that
 * project's name, and the model offers it instead of a second project.
 */
export const PROJECT_CREATE_DESCRIPTION =
  "Create a project with a name, a goal and optional repositories (a GitHub repository, a folder on this computer, or both: the work is then in the folder, which is kept in step with the repository). One repository or folder is one project: when another project already uses the link, this is refused with that project's name; then offer that project instead: the person can open it or add the new work to it, never a second project. To open it for the person, call project_switch. When the refusal says the repository is another Forerunner's project and the person asks to work on it together, call this again with the same repositories and together true.";

/**
 * W8-join-4: Work together said in chat or voice. What it would join, read from GitHub now
 * (`ports.repositoryUse.together`); refused in words when the daemon has no such port.
 */
async function togetherFacts(
  params: ProjectCreateParams,
  ctx: CommandContext,
): Promise<{ name: string | null }> {
  const read = ctx.ports.repositoryUse?.together;
  if (!read || !ctx.ports.repositoryUse?.createTogether)
    throw new ForerunnerError("validation", "Work together cannot be started from here.", {
      details: { cause: "together_refused" },
    });
  return read(params.repos);
}

export const projectCreate: CommandDef<ProjectCreateParams> = {
  name: "project.create",
  description: PROJECT_CREATE_DESCRIPTION,
  params: createParams,
  // W8-join-4: Work together is read back once (medium): it joins another Forerunner's project.
  risk: (params) => (params.together ? "medium" : "low"),
  maxRisk: "medium",
  scope: "global",
  reversible: true,
  undoStrategy: "archive the created project and restore the previous active project",
  async plan(params, ctx) {
    if (params.together) {
      const facts = await togetherFacts(params, ctx);
      const repo = params.repos[0];
      return buildCard({
        command: "project.create",
        what: "the list of projects",
        oldValue: "without it",
        newValue: facts.name ?? "the repository's project",
        scope: "global",
        risk: "medium",
        sentence: togetherCreatedSentence(togetherTarget(facts.name)),
        reversible: true,
        projectName: facts.name ?? params.name,
        ask: togetherCreateAsk(facts.name),
        // The name is the repository's text: data for the chat model (d1109-chat-guard).
        ...(facts.name
          ? {
              untrusted: { source: "repo_file", ...(repo ? { origin: `repository:${repo}` } : {}) },
            }
          : {}),
      });
    }
    // d1109-onerepo-link: a link another project uses is refused here, before any read-back.
    await ctx.ports.repositoryUse?.check(params.repos);
    const existing = await ctx.store.project.byName(params.name);
    if (existing) {
      throw new ForerunnerError("validation", duplicateProjectWords(existing.name), {
        details: { cause: "duplicate_name", projectId: existing.id },
      });
    }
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
      ask: `Create the project "${params.name}"?`,
    });
  },
  async run(params, ctx) {
    const createTogether = params.together ? ctx.ports.repositoryUse?.createTogether : undefined;
    if (params.together && !createTogether) await togetherFacts(params, ctx);
    // d1109-onerepo-link: checked again at the run (a read-back's yes may come later); the
    // dialog's own creation (`createProject`) checks it itself, before anything is written.
    // W8-join-4: Work together's creation reads the repository's project again itself.
    const checked =
      ctx.ports.createProject || createTogether
        ? null
        : await ctx.ports.repositoryUse?.check(params.repos);
    const repos = Array.isArray(checked) ? (checked as string[]) : params.repos;
    // A together project takes the repository's name (or the typed one when that is taken).
    const existing = createTogether ? null : await ctx.store.project.byName(params.name);
    if (existing) {
      throw new ForerunnerError("validation", duplicateProjectWords(existing.name), {
        details: { cause: "duplicate_name", projectId: existing.id },
      });
    }
    const human = await ctx.store.human.mustGet(ctx.humanId);
    // W15-36: the New project dialog's creation is the daemon's own (`ports.createProject`: the
    // brief, the plan from it or the doc set), so one click is this one command and one row.
    const project = createTogether
      ? await createTogether({ name: params.name, goal: params.goal, repos: params.repos })
      : ctx.ports.createProject
        ? await ctx.ports.createProject({
            name: params.name,
            goal: params.goal,
            repos: params.repos,
          })
        : await ctx.store.project.insert({
            name: params.name,
            goal: params.goal,
            repos,
            autonomy_level: human.default_autonomy,
            ...authorOf(ctx),
          });
    // The standard doc set (spec G.5): the daemon's port scaffolds it as the dashboard's
    // create does; a port that fails never fails the creation (the daemon records the gap).
    try {
      // The dialog's creation (and Work together's) brings its own doc set step.
      if (!ctx.ports.createProject && !createTogether) await ctx.ports.projectCreated?.(project.id);
    } catch (e) {
      log("commands").warn("project docs hook failed", {
        projectId: project.id,
        error: errorMessage(e),
      });
    }
    const previousActive =
      (human.notify_prefs[ACTIVE_PROJECT_KEY] as string | undefined) ?? ctx.activeProjectId ?? null;
    // Made active, the project left goes on the history as with project.switch, so "go back"
    // returns to it (requirements Q.3; W15-36: the New project dialog's creation kept none).
    const history = historyOf(human.notify_prefs);
    const nextHistory = params.switch
      ? historyAfterSwitch(history, previousActive, project.id)
      : history;
    if (params.switch) {
      await patchHumanPrefs(ctx.store, ctx.humanId, {
        [ACTIVE_PROJECT_KEY]: project.id,
        [PROJECT_HISTORY_KEY]: nextHistory,
      });
    }
    return {
      before: { project_id: null, active_project: previousActive, project_history: history },
      after: {
        project_id: project.id,
        active_project: params.switch ? project.id : previousActive,
        project_history: nextHistory,
      },
      ...(createTogether
        ? {
            // W8-join-4: the name is the repository's; data for the chat model.
            sentence: togetherCreatedSentence(`"${project.name}"`),
            untrusted: {
              source: "repo_file" as const,
              ...(project.repos[0] ? { origin: `repository:${project.repos[0]}` } : {}),
            },
          }
        : createdOutcomeWords(params, project)),
      projectId: project.id,
      activeProjectId: params.switch ? project.id : undefined,
    };
  },
  /**
   * W15B-02: never while a session of the project runs (its planning call does not count: the
   * plan it drafts is not filed for a removed project). The person stops it first; the Undo
   * stays offered.
   */
  async undoBlocked(params, _before, after, ctx) {
    const a = asObject(after);
    const createdId = typeof a.project_id === "string" ? a.project_id : null;
    if (!createdId) return null;
    const row = await ctx.store.project.get(createdId);
    // d1109-onerepo-join: a project closed into another is no removed one; its creation is not
    // undone while its work is in the kept project (Make one project's Undo comes first).
    const joined = row ? joinedProjectWords(row) : null;
    if (joined) return joined;
    if (!row || row.status === "archived") return null;
    const state = await runningSessionOf(ctx.store, createdId);
    if (state) return `a session of ${row.name || params.name} ${SESSION_STATE_WORDS[state]}`;
    // OJ-06 (d1109-onerepo-join): undoing it would archive the kept project with the closed
    // project's moved work inside.
    return joinedCreateUndoBlocked(ctx.store, row);
  },
  /**
   * W15-36: the project goes. It is archived (its tasks, cards and changes keep their rows) and
   * its name is freed for a new project: it becomes "<name> (removed)", the words Changes shows
   * for its rows. Its open cards leave the Inbox (nothing can be done for a removed project).
   * The project you were on before is active again when the removed one was the active one;
   * "go back" never returns to it. Everything is read from the row and the store, so the same
   * after a restart.
   */
  async undo(_params, before, after, ctx) {
    const a = asObject(after);
    const b = asObject(before);
    const createdId = typeof a.project_id === "string" ? a.project_id : null;
    if (createdId) {
      const row = await ctx.store.project.get(createdId);
      if (row && row.status !== "archived") {
        await ctx.store.project.update(row.id, row.version, {
          status: "archived",
          active: false,
          name: await freedName(ctx.store, row.name),
          settings: { ...row.settings, [REMOVED_NAME_KEY]: row.name },
          ...authorOf(ctx),
        });
      }
      for (const card of await ctx.store.humanRequest.list({
        project_id: createdId,
        status: "open",
      })) {
        await ctx.store.humanRequest.withdraw(card.id, card.version);
      }
    }
    const human = await ctx.store.human.mustGet(ctx.humanId);
    const activeNow = human.notify_prefs[ACTIVE_PROJECT_KEY];
    const patch: Record<string, JsonValue> = {
      [PROJECT_HISTORY_KEY]: historyOf(human.notify_prefs).filter((id) => id !== createdId),
    };
    // Another project made active since stays active: the undo takes back the creation.
    if (activeNow === undefined || activeNow === null || activeNow === createdId) {
      const previous =
        typeof b.active_project === "string" ? await ctx.store.project.get(b.active_project) : null;
      patch[ACTIVE_PROJECT_KEY] = previous && previous.status !== "archived" ? previous.id : null;
    }
    await patchHumanPrefs(ctx.store, ctx.humanId, patch);
  },
};
