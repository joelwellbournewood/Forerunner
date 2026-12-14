/**
 * F18 (U-107, round 3): the words of Merge on Forerunner's own docs pull request that clashes
 * with the default branch (`loop/docs-repair.ts`), in a leaf module so the UI's fake daemon says
 * exactly what the daemon says (design §5: one sentence, what happens, no internal codes).
 */

/**
 * The row before the press: what Merge does about the clash. Round 4: it says the other outcome
 * too, so the row is true when the rebuild finds nothing left to add and closes the pull request.
 */
export function docsClashSentence(number: number, base: string): string {
  return `#${number} clashes with ${base}: Merge rebuilds Forerunner's docs on the current ${base} and merges them, or closes #${number} if nothing is left to add.`;
}

/** The press's answer once that docs pull request was rebuilt. */
export function docsRebuiltSentence(number: number, base: string): string {
  return `Rebuilt #${number} on ${base}; merging it.`;
}

/**
 * The press's answer when the rebuild left nothing to add, so the pull request was closed. Round
 * 4: the docs it added that are left to the open tasks that write them are named.
 */
export function docsEmptyClosedSentence(
  number: number,
  base: string,
  left: readonly string[] = [],
): string {
  if (!left.length) return `Closed #${number}: ${base} already has everything it added.`;
  const one = left.length === 1;
  return `Closed #${number}: ${base} has the rest, and ${left.join(", ")} ${one ? "is" : "are"} left to the ${one ? "task that writes it" : "tasks that write them"}.`;
}

/**
 * F18 (U-107, round 5): the row of a docs (or take-out) pull request whose Merge found a check
 * still running. Nothing merges such a pull request unattended (it has no task), so the row says
 * what the person does next. Round 6: the row keeps it until the next press, so it says what was
 * true at the press, and stays true once the check has passed or failed (the next press then
 * merges, or says which check failed).
 */
export function docsChecksRunningSentence(number: number): string {
  return `#${number} was not merged: its checks were still running. Press Merge again once they pass.`;
}
