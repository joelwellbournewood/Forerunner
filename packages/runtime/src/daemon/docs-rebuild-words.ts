/**
 * F18 (U-107, round 3): the words of Merge on Forerunner's own docs pull request that clashes
 * with the default branch (`loop/docs-repair.ts`), in a leaf module so the UI's fake daemon says
 * exactly what the daemon says (design §5: one sentence, what happens, no internal codes).
 */

/** The row before the press: what Merge does about the clash. */
export function docsClashSentence(number: number, base: string): string {
  return `#${number} clashes with ${base}: Merge rebuilds Forerunner's docs on the current ${base} and merges them.`;
}

/** The press's answer once that docs pull request was rebuilt. */
export function docsRebuiltSentence(number: number, base: string): string {
  return `Rebuilt #${number} on ${base}; merging it.`;
}

/** The press's answer when the rebuild left nothing to add, so the pull request was closed. */
export function docsEmptyClosedSentence(number: number, base: string): string {
  return `Closed #${number}: ${base} already has everything it added.`;
}
