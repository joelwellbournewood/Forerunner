import { z } from "zod";

/**
 * skills-run (SK-5, ADR 0124): where a skill is used. "Use in" is a list of {project, agents}:
 * `project` is a project's id or "all" (every project); `agents` is "all" or any of planning
 * (the project manager), chat, critic and each specialist by name. A fetched skill keeps its
 * uses in its extension row's config; a project's repository skill keeps its switch and its
 * agents in the project's settings under `repo_skills`.
 */
export const ALL = "all" as const;
export const AGENT_PLANNING = "planning";
export const AGENT_CHAT = "chat";
export const AGENT_CRITIC = "critic";

const AgentName = z.string().trim().min(1).max(64);
export const SkillAgentsSchema = z.union([z.literal(ALL), z.array(AgentName).max(100)]);
export const SkillUseSchema = z
  .object({
    project: z.string().trim().min(1).max(200),
    agents: SkillAgentsSchema,
  })
  .strict();
export const SkillUsesSchema = z.array(SkillUseSchema).max(100);
export type SkillUse = z.infer<typeof SkillUseSchema>;
export type SkillAgents = z.infer<typeof SkillAgentsSchema>;

/** The body of PUT /skills/:key/uses. */
export const PutSkillUsesSchema = z.object({ uses: SkillUsesSchema }).strict();

/** True when a use covers this project (null: a chat without a project) and this agent. */
export function usesCover(
  uses: readonly SkillUse[],
  projectId: string | null,
  agent: string,
): boolean {
  return uses.some(
    (u) =>
      (u.project === ALL || (projectId !== null && u.project === projectId)) &&
      (u.agents === ALL || u.agents.includes(agent)),
  );
}

/** True when a use covers this project for any agent (the session token's set). */
export function usedInProject(uses: readonly SkillUse[], projectId: string): boolean {
  return uses.some(
    (u) =>
      (u.project === ALL || u.project === projectId) && (u.agents === ALL || u.agents.length > 0),
  );
}

/** A repository skill's choice in the project's settings (`repo_skills[name]`). */
export const RepoSkillChoiceSchema = z
  .object({ enabled: z.boolean(), agents: SkillAgentsSchema })
  .strict();
export type RepoSkillChoice = z.infer<typeof RepoSkillChoiceSchema>;

/** On for every agent of the project until the person says otherwise (SK-4). */
export const REPO_SKILL_DEFAULT: RepoSkillChoice = { enabled: true, agents: ALL };

/** The project's `repo_skills`, each entry checked; an entry that fails is read as the default. */
export function repoSkillChoices(settings: unknown): Record<string, RepoSkillChoice> {
  const raw =
    settings && typeof settings === "object"
      ? (settings as Record<string, unknown>).repo_skills
      : undefined;
  const out: Record<string, RepoSkillChoice> = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  for (const [name, v] of Object.entries(raw as Record<string, unknown>)) {
    const parsed = RepoSkillChoiceSchema.safeParse(v);
    if (parsed.success) out[name] = parsed.data;
  }
  return out;
}

export function repoSkillChoice(settings: unknown, name: string): RepoSkillChoice {
  return repoSkillChoices(settings)[name] ?? REPO_SKILL_DEFAULT;
}

/** A fetched skill's uses from its extension row's config; none until the person sets them. */
export function rowUses(config: unknown): SkillUse[] {
  const raw =
    config && typeof config === "object" ? (config as Record<string, unknown>).uses : undefined;
  const parsed = SkillUsesSchema.safeParse(raw ?? []);
  return parsed.success ? parsed.data : [];
}

export interface AgentChoice {
  id: string;
  label: string;
}

/**
 * The agents a skill can be used by, in the panel's order (the specialists by name, then the
 * project manager, the chat and the critic), each named as the rest of the app names it
 * (skills-agents, W8j-skrv-labelcase): "the coder", "the writer" (writer-marketing), "the
 * project manager", "the chat", "the critic", one form everywhere in Use in.
 */
export function agentChoices(specialists: readonly string[]): AgentChoice[] {
  return [
    ...[...new Set(specialists)].sort().map((s) => ({ id: s, label: specialistLabel(s) })),
    { id: AGENT_PLANNING, label: "the project manager" },
    { id: AGENT_CHAT, label: "the chat" },
    { id: AGENT_CRITIC, label: "the critic" },
  ];
}

/**
 * The registry's specialists whose id is not how a person names them. The UI imports this file,
 * so it does not import `@forerunner/critic`; `saidByName` there holds the same words, and
 * skills-module.test.ts holds them equal for every registry specialist.
 */
const SPECIALIST_WORDS: Readonly<Record<string, string>> = {
  "writer-marketing": "writer",
  "migration-specialist": "migration specialist",
  "data-analyst": "data analyst",
  "ops-deploy": "deployment specialist",
  "science-evaluator": "evaluator",
};

/** A specialist as the session log and the cards name it: "the coder", "the writer". */
export function specialistLabel(name: string): string {
  const id = name.trim().toLowerCase();
  return `the ${SPECIALIST_WORDS[id] ?? (id.replace(/[-_\s]+/g, " ").trim() || name)}`;
}

function joinWords(words: readonly string[]): string {
  if (words.length <= 1) return words[0] ?? "";
  return `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
}

/**
 * The agents of one use in words: "every agent", "every agent but the critic", "the coder and
 * the critic". skills-agents (W8j-skrun-useinnames): only agents there are; a stored name that
 * is no agent (an old row, a specialist since removed) is never said, since no run would use it.
 */
export function agentsWords(agents: SkillAgents, choices: readonly AgentChoice[]): string {
  if (agents === ALL) return "every agent";
  const chosen = new Set(agents);
  const missing = choices.filter((c) => !chosen.has(c.id));
  if (missing.length === 0) return "every agent";
  const named = choices.filter((c) => chosen.has(c.id)).map((c) => c.label);
  if (named.length === 0) return "no agent";
  if (missing.length <= 2 && choices.length > 3) {
    return `every agent but ${joinWords(missing.map((m) => m.label))}`;
  }
  return joinWords(named);
}

/**
 * skills-agents (W8j-skdoc-cloudrunner, W8j-skrv-everyagent): what a Used in line that names a
 * specialist adds, since tasks run on the cloud runner load no skill (ADR 0124 amendment
 * 2026-12-05); every other agent it names loads the skill on this computer.
 */
export const NOT_ON_CLOUD_RUNNER = " (not on the cloud runner yet)";

const NOT_SPECIALISTS: ReadonlySet<string> = new Set([AGENT_PLANNING, AGENT_CHAT, AGENT_CRITIC]);

/**
 * The "Used in" line of a skill's row: "Invoices: every agent (not on the cloud runner yet)";
 * "All projects: the chat and the critic"; uses joined by "; ". Names, never ids.
 */
export function usedInLine(
  uses: readonly SkillUse[],
  projectName: (id: string) => string | null,
  choices: readonly AgentChoice[],
): string {
  const specialists = new Set(choices.filter((c) => !NOT_SPECIALISTS.has(c.id)).map((c) => c.id));
  let tasks = false;
  const parts = uses
    .map((u) => {
      const where = u.project === ALL ? "All projects" : projectName(u.project);
      if (!where) return null;
      if (u.agents === ALL ? specialists.size > 0 : u.agents.some((a) => specialists.has(a)))
        tasks = true;
      return `${where}: ${agentsWords(u.agents, choices)}`;
    })
    .filter((p): p is string => p !== null);
  if (!parts.length) return "Not used by any agent yet.";
  return `${parts.join("; ")}${tasks ? NOT_ON_CLOUD_RUNNER : ""}`;
}
