import { type BriefSkill, renderSkillsSection } from "../brief.ts";
import { githubSectionsTokens } from "../estimates/model.ts";

/**
 * skills-run (SK-10, ADR 0124): the input tokens of a run's skills in its brief, the
 * '## Skills you may use' section, counted as the brief's GitHub sections are (W8c-left-1). An
 * empty listing ('none') is in every brief, so every sample already paid for it: it counts 0.
 * A task's listing carries the precedence line (F24 part B), so it is counted with it, and
 * (U-109) the skills' text it quotes under "Skills to follow" when the skills carry it
 * (`workSkillTexts`).
 */
export function listingTokens(
  skills: readonly Pick<BriefSkill, "name" | "description" | "text" | "more">[],
): number {
  return skills.length === 0
    ? 0
    : githubSectionsTokens(renderSkillsSection(skills, { work: true }));
}
