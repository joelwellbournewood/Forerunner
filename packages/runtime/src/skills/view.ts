import type { SkillView } from "../daemon/api-types.ts";
import { readAtWords } from "./find-words.ts";
import type { SkillEntry } from "./resolve.ts";
import { type AgentChoice, ALL, type SkillAgents, type SkillUse, usedInLine } from "./uses.ts";

/**
 * skills-run (SK-5, SK-6; ADR 0124): a skill's row in the Extensions panel and the checks of a
 * "Use in" change, in one place for the daemon's routes and the UI tests' fake daemon (no I/O
 * here: the routes read the catalog, the fake its own state).
 */

/**
 * W8j-win-skfindred: the skills list's words for a project whose repository is still being read
 * when the list stops waiting for it (LIST_WAIT_MS, 3 s): its list is not known yet, so the
 * panel never says the project has no skills. sk-carried-rest (W8j-wf-firstfail): it promises
 * only what follows (the daemon's `extension.changed` when the read ends, and the panel reads
 * the list again), never that the skills show: the read may end in failure.
 */
export const REPO_SKILLS_READING_LINE =
  "This project's skills are still being read from its repository; this list updates when the read ends.";

/**
 * sk-carried-rest (W8j-wf-firstfail): the skills list's words for a project whose repository
 * could not be read, with nothing kept from an earlier read, so the panel never says the project
 * has no skills. `problem` is the clause Find skills puts after "cannot be read now:" for a
 * source (`sourceProblemOf`: "it could not be reached"), said of the project's repository: "This
 * project's skills cannot be read now: its repository could not be reached."
 */
export function repoSkillsUnreadableLine(problem: string): string {
  const why = problem.startsWith("it ")
    ? `its repository ${problem.slice(3)}`
    : problem.endsWith(" it")
      ? `${problem.slice(0, -3)} its repository`
      : problem;
  return `This project's skills cannot be read now: ${why}.`;
}

/**
 * Where a skill comes from, in the row's words. skills-find (W8j-skrv-panelcommit,
 * W8j-skrv-restartnone): a repository skill says when its list was read, never a commit id (the
 * run's log line names the commit): "From this project's repository, read 5 December 14:02", and
 * "...; it cannot be read now" while the list is the last one read.
 */
export function skillFromLine(
  entry: Pick<SkillEntry, "origin" | "version" | "source" | "readAt" | "unreachable">,
  timeZone?: string,
): string {
  if (entry.origin === "repository") {
    const read = entry.readAt
      ? `From this project's repository, read ${readAtWords(entry.readAt, timeZone)}`
      : "From this project's repository";
    return entry.unreachable ? `${read}; it cannot be read now` : read;
  }
  if (entry.origin === "folder") return "From this project's folder";
  return entry.source
    ? `From ${entry.source}, version ${entry.version}`
    : `Added here, version ${entry.version}`;
}

export type SkillViewEntry = Pick<
  SkillEntry,
  | "key"
  | "name"
  | "description"
  | "version"
  | "origin"
  | "projectId"
  | "enabled"
  | "uses"
  | "problem"
  | "note"
  | "source"
  | "readAt"
  | "unreachable"
>;

export function skillView(
  entry: SkillViewEntry,
  projectName: (id: string) => string | null,
  choices: readonly AgentChoice[],
  /** The person's time zone, for when a repository's list was read. */
  timeZone?: string,
): SkillView {
  return {
    key: entry.key,
    name: entry.name,
    description: entry.description,
    version: entry.version,
    origin: entry.origin,
    projectId: entry.projectId,
    projectName: entry.projectId ? projectName(entry.projectId) : null,
    // A skill that cannot be used is never on, whatever its switch was set to (skills-find,
    // W8j-skrv-unusablecount): the panel counts and shows `enabled` as it is.
    enabled: entry.enabled && entry.problem === null,
    uses: entry.uses.map((u) => ({
      project: u.project,
      agents: u.agents === ALL ? ALL : [...u.agents],
    })),
    usedIn: usedInLine(entry.uses, projectName, choices),
    from: skillFromLine(entry, timeZone),
    problem: entry.problem,
    note: entry.note,
  };
}

/** A skill that cannot be used is not switched on (W8j-skrv-unusablecount). */
export function skillCannotBeSwitchedOn(name: string): string {
  return `${name} cannot be used, so it cannot be switched on.`;
}

/**
 * Why these uses cannot be set (a project not here, an agent that is not one), or null.
 * skills-agents (W8j-skrun-useinnames): a name that is no agent (the registry's writing specialist
 * is writer-marketing, not writer) is refused with the agents there are, by the names the app
 * shows: '"writer" is not one of your agents; they are the coder, the writer, the project
 * manager, the chat and the critic.' The name is the caller's, quoted and cut, as data.
 */
export function skillUsesRefusal(
  uses: readonly SkillUse[],
  projectName: (id: string) => string | null,
  choices: readonly AgentChoice[],
): string | null {
  const agentIds = new Set(choices.map((c) => c.id));
  for (const u of uses) {
    if (u.project !== ALL && !projectName(u.project))
      return "One of those projects is not on this computer.";
    if (u.agents !== ALL)
      for (const a of u.agents) if (!agentIds.has(a)) return notAnAgentLine(a, choices);
  }
  return null;
}

/** '"writer" is not one of your agents; they are the coder, ... and the critic.' */
export function notAnAgentLine(name: string, choices: readonly AgentChoice[]): string {
  const shown = JSON.stringify(name.replace(/\s+/g, " ").slice(0, 40));
  const labels = choices.map((c) => c.label);
  const they =
    labels.length <= 1
      ? (labels[0] ?? "")
      : `${labels.slice(0, -1).join(", ")} and ${labels[labels.length - 1]}`;
  return `${shown} is not one of your agents; they are ${they}.`;
}

/** A repository skill is used in its own project only. */
export const REPO_SKILL_ELSEWHERE =
  "A skill from a project's repository is used in that project only.";

/** A repository skill's agents from the uses the editor sent, or null when one names another project. */
export function repoSkillAgents(uses: readonly SkillUse[], projectId: string): SkillAgents | null {
  if (uses.some((u) => u.project !== projectId)) return null;
  if (uses.some((u) => u.agents === ALL)) return ALL;
  return [...new Set(uses.flatMap((u) => (u.agents === ALL ? [] : u.agents)))];
}
