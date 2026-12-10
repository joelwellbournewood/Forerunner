/**
 * skills-agents (SK-26, SK-27, SK-32; ADR 0124's amendment of 2026-12-06): the project manager
 * names which of a specialist's skills each task gets.
 *
 * The planning call's message carries one section listing, per specialist, the skills switched on
 * for it in the project (names only: a skill's description is its author's text and stays out of
 * the planner's message). The plan's task says `skills`: absent or null for every skill on its
 * specialist's line, [] for none, a list for those names. A name that is not on for the task's
 * specialist is dropped: on the plan card (with one sentence), again at approval (what is stored
 * is clean), and again when the run starts (a skill switched off since).
 */
import type { TaskSkillsSeen } from "@forerunner/state";
import { canonicalSpecialistName } from "../registry/specialist-names.ts";
import { specialistLabel } from "./uses.ts";

/** The section's heading, as the model reads it. */
export const PLAN_SKILLS_HEADING = "## Skills per specialist";

/** The section's rule, exactly as the model receives it (asserted in tests). */
export const PLAN_SKILLS_RULE =
  'These specialists have skills switched on in this project. For each task, name the ones it needs in "skills", from its specialist\'s line only. Leave "skills" out to give the task every skill on its specialist\'s line, or write "skills": [] for none.';

/** One specialist's skills on in a project, by name. */
export interface SpecialistSkills {
  /** The registry's name ("writer-marketing"). */
  specialist: string;
  /** The names of the skills on for it, sorted. */
  skills: readonly string[];
}

/**
 * The planning message's section: one line per specialist with a skill on, the specialists and
 * their skills sorted by name; "" when no specialist has one (the message is then as before).
 */
export function planSkillsSection(lines: readonly SpecialistSkills[]): string {
  const shown = lines
    .filter((l) => l.skills.length > 0)
    .map((l) => ({ specialist: l.specialist, skills: [...new Set(l.skills)].sort() }))
    .sort((a, b) => a.specialist.localeCompare(b.specialist));
  if (shown.length === 0) return "";
  return [
    PLAN_SKILLS_HEADING,
    PLAN_SKILLS_RULE,
    ...shown.map((l) => `- ${l.specialist}: ${l.skills.join(", ")}`),
  ].join("\n");
}

/**
 * What a planned task gets of what its specialist has on: `named` null keeps null (every skill
 * on); a list keeps the names on, in the plan's order, once each; the others are `dropped`.
 */
export function plannedSkills(
  named: readonly string[] | null | undefined,
  on: readonly string[],
): { skills: string[] | null; dropped: string[] } {
  if (named === null || named === undefined) return { skills: null, dropped: [] };
  const onSet = new Set(on);
  const skills: string[] = [];
  const dropped: string[] = [];
  for (const name of new Set(named)) (onSet.has(name) ? skills : dropped).push(name);
  return { skills, dropped };
}

/**
 * F20 (ADR 0124's amendment of 2026-12-10): what a task keeps of what was on for its specialist
 * when its list was named (`task.skills_seen`, migration 0016): written with a list, null without
 * one (`named` null already gives every skill on, late ones included).
 */
export function skillsSeenFor(
  named: readonly string[] | null | undefined,
  specialist: string,
  on: readonly string[],
): TaskSkillsSeen | null {
  if (named === null || named === undefined) return null;
  return {
    specialist: canonicalSpecialistName(specialist),
    on: [...new Set(on)].sort((a, b) => a.localeCompare(b)),
  };
}

/**
 * F20 (ADR 0124's amendment of 2026-12-10): a task's list as its next run reads it. The plan's
 * names, then every skill on now for the task's specialist (`on`) that was not on for it when the
 * list was named (`seen.on`): fetched, added to the project's repository, switched on or set to be
 * used by that specialist since, so the plan never had the choice to leave it out. A skill the
 * plan saw and left out stays out, whatever version it is at now (a name, not a version, is
 * kept). `named` null stays null (every skill on). A list with no `seen` (stored before migration
 * 0016), or named for another specialist than `specialist` (an Edit or a split part moved the
 * task), is the plan's names alone, as before.
 */
export function namedSkillsNow(
  named: readonly string[] | null | undefined,
  seen: TaskSkillsSeen | null | undefined,
  specialist: string,
  on: readonly string[],
): string[] | null {
  if (named === null || named === undefined) return null;
  if (!seen || canonicalSpecialistName(seen.specialist) !== canonicalSpecialistName(specialist))
    return [...named];
  const before = new Set(seen.on);
  const listed = new Set(named);
  const late = [...new Set(on)]
    .filter((name) => !before.has(name) && !listed.has(name))
    .sort((a, b) => a.localeCompare(b));
  return [...named, ...late];
}

/**
 * SK-32: a task's skills as the plan card and the task drawer say them, from `on` (the skills on
 * now for its specialist): the names the plan gave it that are on, or every one when it named
 * none, sorted as its brief lists them; null when it named none and none is on (no line).
 * `dropped`: the names it gave that are not on.
 */
export function taskSkillsNow(
  named: readonly string[] | null | undefined,
  on: readonly string[],
): { skills: string[] | null; dropped: string[] } {
  const { skills, dropped } = plannedSkills(named, on);
  const shown = skills ?? (on.length > 0 ? [...new Set(on)] : null);
  return { skills: shown ? [...shown].sort((a, b) => a.localeCompare(b)) : null, dropped };
}

function joinNames(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/**
 * The plan card's sentence for the names the plan gave a task that are not on for its
 * specialist: "pdf is not switched on for the writer in this project, so this task goes without
 * it."
 */
export function notOnForTaskLine(dropped: readonly string[], specialist: string): string {
  const many = dropped.length > 1;
  return `${joinNames(dropped)} ${many ? "are" : "is"} not switched on for ${specialistLabel(specialist)} in this project, so this task goes without ${many ? "them" : "it"}.`;
}

/**
 * The session log's line for a skill the plan named that is no longer on for the specialist
 * when the run starts: "pdf is not switched on for the writer now, so this run goes without it."
 */
export function notOnNowLine(name: string, agentLabel: string): string {
  return `${name} is not switched on for ${agentLabel} now, so this run goes without it.`;
}
