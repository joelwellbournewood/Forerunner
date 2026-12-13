import { codeFence, type ReviewSkillText, renderReviewSkills } from "@forerunner/critic";
import { githubSectionsTokens } from "../estimates/model.ts";
import { skillText } from "./preload.ts";
import type { SkillEntry } from "./resolve.ts";

/**
 * F24 part B (ADR 0124 amendment 2026-12-13): a task review checks the work against the skills
 * the task's run had and the critic's own, so it gets their text, not only a listing: each
 * SKILL.md read as the planning preload reads it (`skillText`), quoted under the review's own
 * section after the criteria (`renderReviewSkills` in the critic package, fenced as data).
 *
 * The text is input of every call of the review, and small task budgets pay for it (3 critic
 * runs of the real project on 10 Dec already ended budget_exceeded), so it is capped: a skill
 * whose block is over `REVIEW_SKILL_TOKEN_CAP` tokens, or that would take the section over
 * `REVIEW_SKILLS_TOKEN_CAP`, is named with a line that says to read it with use_skill, and the
 * review still needs its verdict. A skill whose file cannot be read as text is left out (its run
 * could not read it either). The section's tokens are counted as the brief's GitHub sections are
 * (`githubSectionsTokens`) and priced into the review's calls (`reviewCallUsdMicro`) and the
 * task's figure (compose's `skillTokensNow`).
 */
export const REVIEW_SKILL_TOKEN_CAP = 1_000;

/** The most the review's skills section quotes in all, in tokens (the rest: use_skill). */
export const REVIEW_SKILLS_TOKEN_CAP = 2_000;

/**
 * The skills a task review quotes, each once: the work run's first, then the critic's own that
 * are not among them, each part by name.
 */
export function reviewSkillList(
  work: readonly SkillEntry[],
  critic: readonly SkillEntry[],
): SkillEntry[] {
  const byName = (a: SkillEntry, b: SkillEntry) => a.name.localeCompare(b.name);
  const seen = new Set<string>();
  const out: SkillEntry[] = [];
  for (const s of [...[...work].sort(byName), ...[...critic].sort(byName)]) {
    if (seen.has(s.name)) continue;
    seen.add(s.name);
    out.push(s);
  }
  return out;
}

/** Each skill's text as the review quotes it, within the caps (in the list's order). */
export function reviewSkillTexts(skills: readonly SkillEntry[]): ReviewSkillText[] {
  const out: ReviewSkillText[] = [];
  let used = 0;
  for (const s of skills) {
    const text = skillText(s);
    if (text === null) continue;
    // The skill's own block, as the section renders it (its heading and its fence).
    const tokens = githubSectionsTokens(`### ${s.name}\n${codeFence("text", text)}`);
    const room = tokens <= REVIEW_SKILL_TOKEN_CAP && used + tokens <= REVIEW_SKILLS_TOKEN_CAP;
    if (room) used += tokens;
    out.push({ name: s.name, text: room ? text : null });
  }
  return out;
}

/** The input tokens of the review's skills section for these texts (0: none). */
export function reviewSkillsTokens(texts: readonly ReviewSkillText[]): number {
  return texts.length ? githubSectionsTokens(renderReviewSkills(texts)) : 0;
}
