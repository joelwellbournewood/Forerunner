/**
 * helpers-visible (HL-13, HL-14; ADR 0125): a specialist's prompt has a "## Helpers" section
 * (its registry file) that says when and how to ask a helper. A run that is not offered
 * `ask_helper` (helpers not offered here, the specialist's switch off, its helpers not measured,
 * or no folder to copy) gets that section as one line instead, so its prompt never tells it to
 * use a tool it does not have. Model-facing text: tests assert it exactly.
 */

/** What a run without `ask_helper` reads in its prompt's Helpers section. */
export const HELPERS_OFF_LINE = "Helpers are off for you.";

const HEADING = /^## Helpers[ \t]*$/m;

/**
 * The run's system prompt: as written when the run is offered `ask_helper`; else with its
 * Helpers section (from its heading to the next "## " heading or the end) as `HELPERS_OFF_LINE`.
 * A prompt with no Helpers section is unchanged.
 */
export function withHelpersSection(prompt: string, offered: boolean): string {
  if (offered) return prompt;
  const m = HEADING.exec(prompt);
  if (!m) return prompt;
  const start = m.index;
  const bodyAt = start + m[0].length;
  const next = /^## /m.exec(prompt.slice(bodyAt));
  const end = next ? bodyAt + next.index : prompt.length;
  const tail = prompt.slice(end);
  return `${prompt.slice(0, start)}## Helpers\n\n${HELPERS_OFF_LINE}\n${tail ? `\n${tail}` : ""}`;
}
