import type { SkillEntry } from "./resolve.ts";

/**
 * skills-agents (ADR 0124, amendment 2026-12-05 "skills for every agent"): what the project
 * manager, the chat, the critic and the session log need beyond a task run's set. Pure, with no
 * store: the executor, the intake, the task check, the conversation agent, the critic adapter
 * and the tests read the same words.
 */

function joinNames(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/**
 * skills-agents (W8j-skdoc-cloudrunner; ADR 0124 amendment 2026-12-05): the cloud runner loads
 * no skill (its session grant holds none). A task run there whose specialist has skills on in
 * its project says so once in its log, naming them: "Tasks run on the cloud runner use no skill
 * yet, so this run goes without release-notes; it is used when tasks run on your computer."
 */
export function cloudNoSkillsLine(names: readonly string[]): string {
  const them = joinNames(names);
  return `Tasks run on the cloud runner use no skill yet, so this run goes without ${them}; ${
    names.length === 1 ? "it is" : "they are"
  } used when tasks run on your computer.`;
}

/**
 * Why a skill on now for a run's agent is not in its session (W8j-skdoc-afterstartline): the
 * person switched it on, it was added (merged to the project's repository, fetched), or the
 * person set this agent to use it, after the session started. Read from the audit rows the
 * skills routes and the extension registry write.
 */
export type SkillAfterCause = "switched_on" | "added" | "agent";

/** The audit rows that say what the person did to a skill (`skills/routes.ts`, the registry). */
const SWITCHED_ON_TOOLS = new Set(["skills.enable", "extensions.enable"]);
const USES_TOOLS = new Set(["skills.uses"]);

/**
 * The cause from the audit rows written since the session started (oldest first): a switch-on
 * of this skill wins (it was off at the start), then a Use in change, else it was added.
 */
export function afterSessionCauseOf(
  rows: readonly { tool: string; input_summary: string | null }[],
  key: string,
): SkillAfterCause {
  let uses = false;
  for (const r of rows) {
    if (!SWITCHED_ON_TOOLS.has(r.tool) && !USES_TOOLS.has(r.tool)) continue;
    let input: Record<string, unknown> = {};
    try {
      const parsed: unknown = JSON.parse(r.input_summary ?? "{}");
      if (parsed && typeof parsed === "object") input = parsed as Record<string, unknown>;
    } catch {
      continue;
    }
    if (input.key !== key && input.extensionId !== key) continue;
    if (SWITCHED_ON_TOOLS.has(r.tool)) return "switched_on";
    uses = true;
  }
  return uses ? "agent" : "added";
}

/**
 * The session log's line for a skill on for this run's agent now that the session did not hold
 * at its start, saying what the person did (W8j-skdoc-afterstartline): "release-notes was
 * switched on after this session started; it is used from the next session.", "... was added to
 * this project's repository after ...", "pdf was added after ...", "... was set to be used by
 * the coder after ...".
 */
export function skillAfterSessionLine(
  name: string,
  cause: SkillAfterCause = "switched_on",
  input: { agentLabel?: string; origin?: SkillEntry["origin"] } = {},
): string {
  const what =
    cause === "switched_on"
      ? "was switched on"
      : cause === "agent"
        ? `was set to be used by ${input.agentLabel ?? "this agent"}`
        : input.origin === "repository"
          ? "was added to this project's repository"
          : input.origin === "folder"
            ? "was added to this project's folder"
            : "was added";
  return `${name} ${what} after this session started; it is used from the next session.`;
}
