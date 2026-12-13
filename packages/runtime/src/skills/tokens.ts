import { renderSkillsSection } from "../brief.ts";
import { githubSectionsTokens } from "../estimates/model.ts";

/**
 * skills-run (SK-10, ADR 0124): the input tokens of a run's skill listing, the brief's
 * '## Skills you may use' section, counted as the brief's GitHub sections are (W8c-left-1). An
 * empty listing ('none') is in every brief, so every sample already paid for it: it counts 0.
 * A task's listing carries the precedence line (F24 part B), so it is counted with it.
 */
export function listingTokens(skills: readonly { name: string; description: string }[]): number {
  return skills.length === 0
    ? 0
    : githubSectionsTokens(renderSkillsSection(skills, { work: true }));
}
