/**
 * w8i-tests-carried (W8e-left-66 b): a text cut to at most `max` characters at its last whole
 * sentence (one that ends with ".", "!" or "?", a closing quote or parenthesis kept with it); with
 * no sentence end in the first third of it, at its last word, marked "…". Whole when it fits.
 *
 * w8i-redo-minor-b (W8i-tc-cutword): a sentence ends where a space follows it in the whole text,
 * never at the end of the slice: before, a cut just after the dot of a file name ended inside the
 * word with no mark ('... names notes/readme.' from 'notes/readme.txt'), as a dot followed by a
 * letter ends no sentence. A text cut at a whole sentence is marked too (" …" after it): before,
 * it gave no sign that it went on.
 *
 * A module with no imports: the daemon's card words (`request-words.ts`) use it too, and the UI's
 * fake daemon bundles those for the browser.
 */
export function cutAtSentence(text: string, max: number): string {
  const t = text.replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  // Room for the mark after the last whole sentence.
  const room = max - CUT_SENTENCE_MARK.length;
  let end = -1;
  for (const m of t.matchAll(/[.!?]["')\]]*(?=\s)/g)) {
    const at = m.index + m[0].length;
    if (at > room) break;
    end = at;
  }
  if (end >= max / 3) return `${t.slice(0, end)}${CUT_SENTENCE_MARK}`;
  const words = t.slice(0, max - 1);
  const space = words.lastIndexOf(" ");
  return `${(space > max / 2 ? words.slice(0, space) : words).replace(/[\s,;:]+$/, "")}…`;
}

/** What follows a text cut at its last whole sentence (W8i-tc-cutword): it went on. */
export const CUT_SENTENCE_MARK = " …";
