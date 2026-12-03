/**
 * w8i-tests-carried (W8e-left-66 b): a text cut to at most `max` characters at its last whole
 * sentence (one that ends with ".", "!" or "?", a closing quote or parenthesis kept with it); with
 * no sentence end in the first third of it, at its last word, marked "…". Whole when it fits.
 *
 * A module with no imports: the daemon's card words (`request-words.ts`) use it too, and the UI's
 * fake daemon bundles those for the browser.
 */
export function cutAtSentence(text: string, max: number): string {
  const t = text.replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  const head = t.slice(0, max);
  let end = -1;
  for (const m of head.matchAll(/[.!?]["')\]]*(?=\s|$)/g)) end = m.index + m[0].length;
  if (end >= max / 3) return head.slice(0, end);
  const words = t.slice(0, max - 1);
  const space = words.lastIndexOf(" ");
  return `${(space > max / 2 ? words.slice(0, space) : words).replace(/[\s,;:]+$/, "")}…`;
}
