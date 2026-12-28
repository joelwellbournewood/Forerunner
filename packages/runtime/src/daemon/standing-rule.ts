/**
 * U-134: the part of a person's note on one task that speaks for the whole project ("Always use
 * British spelling on these pages"). The check of 2026-12-28 sent a page back with those words;
 * the next task never heard them. Only plain forms count: a sentence that starts with "always" or
 * "never", one that says "from now on", or "every/all/each … must …". A question is none.
 */
const STARTS = /^(?:(?:and|but|so|also|please)[, ]+)*(?:always|never)\b/i;
const FROM_NOW = /\b(?:from now on|from here on|going forward|in (?:the )?future)\b/i;
const EVERY_MUST = /\b(?:every|all|each)\b.*\b(?:must|should|ha(?:s|ve) to|needs? to)\b/i;

export function standingRuleIn(note: string | null | undefined): string | null {
  const rules = (note ?? "")
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.trim())
    .filter(
      (s) =>
        // The memory keeps no shorter text.
        s.length >= 20 &&
        !s.endsWith("?") &&
        (STARTS.test(s) || FROM_NOW.test(s) || EVERY_MUST.test(s)),
    );
  return rules.length ? rules.join(" ") : null;
}
