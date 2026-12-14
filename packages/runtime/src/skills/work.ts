import type { BriefSkill } from "../brief.ts";
import type { SkillEntry } from "./resolve.ts";
import { reviewSkillList, reviewSkillTexts } from "./review.ts";
import { SKILL_FILE } from "./skill.ts";

/**
 * U-109 (ADR 0124 amendment 2026-12-14): a task run's skills as its brief gives them. A listing
 * alone left reading them to the model: in the skills walk on the real model on 6 December the
 * coder read 1 of its 2 skills and the tester none. So each skill's SKILL.md is quoted in
 * the brief under "Skills to follow" (`renderSkillsSection`), the first message of the run on
 * both drivers, written to the prompt cache once and read from it on each later call.
 *
 * The quote follows the task review's rules exactly (`reviewSkillTexts`, F24 part B): the same
 * reading of the file, the same caps (about 1,000 tokens a skill, 2,000 in all) in the same
 * order, so a skill the worker got in full is the one its review quotes in full. A skill over
 * them is named with a line that says to read it with use_skill (`text` null); one whose file
 * cannot be read as text is listed only (`text` absent), as use_skill could not read it either.
 * `redact` takes out each secret value this process handed a run, as use_skill's answer is
 * scrubbed (ADR 0124 item 12). In the listing's order.
 */
export function workSkillTexts(
  skills: readonly SkillEntry[],
  redact: (text: string) => string = (text) => text,
): BriefSkill[] {
  const texts = new Map(reviewSkillTexts(reviewSkillList(skills, [])).map((t) => [t.name, t.text]));
  return skills.map((s) => {
    const listed = { name: s.name, description: s.description };
    if (!texts.has(s.name)) return listed;
    const text = texts.get(s.name) ?? null;
    if (text === null) return { ...listed, text: null };
    return {
      ...listed,
      text: redact(text),
      ...(s.files.some((f) => f !== SKILL_FILE) ? { more: true } : {}),
    };
  });
}
