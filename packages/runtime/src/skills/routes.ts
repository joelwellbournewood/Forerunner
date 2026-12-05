import { errorMessage, ForerunnerError, log } from "@forerunner/platform";
import { type Context, Hono } from "hono";
import type { z } from "zod";
import type { SkillsView } from "../daemon/api-types.ts";
import { ToggleSkillBody } from "../daemon/api-types.ts";
import { parseRepoSkillKey, type SkillCatalog, type SkillEntry } from "./resolve.ts";
import {
  agentChoices,
  PutSkillUsesSchema,
  REPO_SKILL_DEFAULT,
  type RepoSkillChoice,
  repoSkillChoices,
  SkillUsesSchema,
} from "./uses.ts";
import {
  REPO_SKILL_ELSEWHERE,
  repoSkillAgents,
  skillCannotBeSwitchedOn,
  skillUsesRefusal,
  skillView,
} from "./view.ts";

/**
 * skills-run (SK-5, SK-6; ADR 0124): the Extensions panel's Skills group. GET /skills lists
 * every skill this Forerunner knows (each project's repository skills read now from the default
 * branch's head, and the skills added from elsewhere); PUT /skills/:key/uses sets where one is
 * used; POST /skills/:key/toggle switches one on or off. A repository skill keeps its switch
 * and its agents in its project's settings under `repo_skills`; another skill in its extension
 * row (`enabled`, `config.uses`). Each write is one audit row. A run reads the choices at its
 * start, a run going on keeps its skills (use_skill refuses one switched off at its next call).
 */
export interface SkillsRoutesDeps {
  catalog: SkillCatalog;
  projects: {
    get(
      id: string,
    ): Promise<{ id: string; name: string; version: number; settings: unknown } | null | undefined>;
    update(
      id: string,
      version: number,
      patch: { settings: never },
    ): Promise<{ id: string; version: number; settings: unknown }>;
    /** The projects a skill can be used in, by name (not archived). */
    list(): Promise<{ id: string; name: string }[]>;
  };
  extensions: {
    get(id: string): Promise<
      | {
          id: string;
          kind: string;
          version: number;
          config: unknown;
          enabled: boolean;
        }
      | null
      | undefined
    >;
    update(id: string, version: number, patch: { config: never }): Promise<unknown>;
    /**
     * A skill added from elsewhere is switched by the extension registry, as its row in the
     * rest of the panel is: one waiting for approval or managed on another screen is refused
     * there, and the registry writes its own audit row (extensions.enable / extensions.disable).
     */
    toggle(id: string, enabled: boolean): Promise<unknown>;
  };
  /** The registry's specialists by name, for the agents a skill can be used by. */
  specialists(): readonly string[];
  /** One audit row for a write: the tool, what was asked and what it now is. */
  audit(tool: string, input: Record<string, unknown>, result: string): Promise<void>;
}

const logger = log("skills:routes");

function statusFor(code: ForerunnerError["code"]): 400 | 403 | 404 | 409 | 500 {
  switch (code) {
    case "validation":
      return 400;
    case "approval_required":
      return 403;
    case "not_found":
      return 404;
    case "version_conflict":
      return 409;
    default:
      return 500;
  }
}

async function body<T>(c: Context, schema: z.ZodType<T>): Promise<T> {
  let json: unknown;
  try {
    json = JSON.parse(await c.req.text());
  } catch {
    throw new ForerunnerError("validation", "request body must be JSON");
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success)
    throw new ForerunnerError("validation", "invalid request body", {
      details: {
        issues: parsed.error.issues.map((i) => `${i.path.join(".") || "<root>"}: ${i.message}`),
      },
    });
  return parsed.data;
}

export function createSkillsRoutes(deps: SkillsRoutesDeps): Hono {
  const app = new Hono();

  app.onError((err, c) => {
    if (err instanceof ForerunnerError)
      return c.json(
        { code: err.code, message: err.message, details: err.details },
        statusFor(err.code),
      );
    logger.error("unhandled", { error: errorMessage(err) });
    return c.json({ code: "internal", message: errorMessage(err) }, 500);
  });

  const context = async () => {
    const projects = await deps.projects.list();
    const names = new Map(projects.map((p) => [p.id, p.name] as const));
    const choices = agentChoices(deps.specialists());
    return { projects, projectName: (id: string) => names.get(id) ?? null, choices };
  };

  const entryOf = async (key: string): Promise<SkillEntry> => {
    const entry = await deps.catalog.byKey(key);
    if (!entry) throw new ForerunnerError("not_found", "That skill is not here any more.");
    return entry;
  };

  /** A repository skill's choice written into its project's settings. */
  const writeRepoChoice = async (
    projectId: string,
    name: string,
    change: (now: RepoSkillChoice) => RepoSkillChoice,
  ): Promise<RepoSkillChoice> => {
    const project = await deps.projects.get(projectId);
    if (!project)
      throw new ForerunnerError("not_found", "That skill's project is not here any more.");
    const settings = (project.settings ?? {}) as Record<string, unknown>;
    const choices = repoSkillChoices(settings);
    const next = change(choices[name] ?? REPO_SKILL_DEFAULT);
    await deps.projects.update(project.id, project.version, {
      settings: { ...settings, repo_skills: { ...choices, [name]: next } } as never,
    });
    return next;
  };

  app.get("/skills", async (c) => {
    const ctx = await context();
    const { entries } = await deps.catalog.all();
    const view: SkillsView = {
      skills: entries.map((e) => skillView(e, ctx.projectName, ctx.choices)),
      agents: ctx.choices,
      projects: ctx.projects.map((p) => ({ id: p.id, name: p.name })),
    };
    return c.json(view);
  });

  app.put("/skills/:key/uses", async (c) => {
    const key = c.req.param("key");
    const { uses } = await body(c, PutSkillUsesSchema);
    const ctx = await context();
    const refusal = skillUsesRefusal(uses, ctx.projectName, ctx.choices);
    if (refusal) throw new ForerunnerError("validation", refusal);
    const entry = await entryOf(key);
    const repo = parseRepoSkillKey(key);
    if (repo) {
      const agents = repoSkillAgents(uses, repo.projectId);
      if (agents === null) throw new ForerunnerError("validation", REPO_SKILL_ELSEWHERE);
      await writeRepoChoice(repo.projectId, repo.name, (now) => ({ ...now, agents }));
    } else {
      const row = await deps.extensions.get(key);
      if (row?.kind !== "skill")
        throw new ForerunnerError("not_found", "That skill is not here any more.");
      const config = (row.config ?? {}) as Record<string, unknown>;
      await deps.extensions.update(row.id, row.version, {
        config: { ...config, uses: SkillUsesSchema.parse(uses) } as never,
      });
    }
    const after = await entryOf(key);
    const view = skillView(after, ctx.projectName, ctx.choices);
    await deps.audit(
      "skills.uses",
      { key, name: entry.name, uses },
      `${entry.name}: ${view.usedIn}`,
    );
    return c.json(view);
  });

  app.post("/skills/:key/toggle", async (c) => {
    const key = c.req.param("key");
    const { enabled } = await body(c, ToggleSkillBody);
    const ctx = await context();
    const entry = await entryOf(key);
    if (enabled && entry.problem !== null)
      throw new ForerunnerError("validation", skillCannotBeSwitchedOn(entry.name));
    const repo = parseRepoSkillKey(key);
    if (repo) {
      await writeRepoChoice(repo.projectId, repo.name, (now) => ({ ...now, enabled }));
      await deps.audit(
        enabled ? "skills.enable" : "skills.disable",
        { key, name: entry.name },
        `${entry.name} is ${enabled ? "on" : "off"}`,
      );
    } else {
      const row = await deps.extensions.get(key);
      if (row?.kind !== "skill")
        throw new ForerunnerError("not_found", "That skill is not here any more.");
      await deps.extensions.toggle(row.id, enabled);
    }
    const after = await entryOf(key);
    return c.json(skillView(after, ctx.projectName, ctx.choices));
  });

  return app;
}
