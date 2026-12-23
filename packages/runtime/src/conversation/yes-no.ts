/**
 * What a short line of the person says to the question that waits (ADR 0129, item 5): yes, no,
 * or take it back. The whole line has to say it: "yes, go ahead" and "ja, los" are a yes, "yes,
 * but 160" and "no problem" are not, and go to the model like any other line. English, German and
 * the French, Italian and Spanish words of `isYes`.
 *
 * Found with the real model (2026-12-23): only the bare words were read, so "yes, go ahead" had
 * the app drop the question it answered and ask it anew, four times out of four.
 */
export type ShortAnswer = "yes" | "no" | "undo";

/** Each phrase is taken out of the line, the longest first. */
const YES = [
  "yes|yeah|yep|yup|yea|y|sure|sure thing|ok|okay|okey|of course|absolutely|definitely|certainly",
  "go|go on|go ahead|go for it|do|do it|do that|do so|do this|make it so|proceed|carry on",
  "approve|approved|confirm|confirmed|i confirm|agreed|correct|exactly|sounds good|looks good",
  "that is fine|thats fine|thats right|that is right|fine by me|im sure|i am sure",
  "ja|jo|jep|jawohl|klar|na klar|genau|gerne|gern|natürlich|sicher|einverstanden|passt|stimmt",
  "in ordnung|von mir aus|mach das|mach es|machs|mach|mach mal|tu das|tu es|los|leg los|los gehts",
  "fang an|weiter|bestätigt|bestätige|ich bestätige|das passt|oui|sí|si|daccord|vas y|allez y|bien sûr|👍|✅",
];
const NO = [
  "no|nope|nah|no thanks|no thank you|dont|do not|dont do it|do not do it|dont do that|do not do that",
  "cancel|cancel it|cancel that|stop|never mind|nevermind|forget it|forget that|leave it|leave it as it is",
  "not now|not yet|rather not|better not|nein|nö|ne|nein danke|nicht|noch nicht|jetzt nicht|lieber nicht",
  "doch nicht|besser nicht|mach das nicht|mach es nicht|lass es|lass das|lass mal|vergiss es|abbrechen|brich ab",
  "brich das ab|non|👎",
];
const UNDO = [
  "undo|undo it|undo that|undo this|take it back|take that back|change it back|put it back|revert|revert it|revert that",
  "undo the last change|undo the last one|undo my last change|undo the change|undo what you just did",
  "rückgängig|rückgängig machen|mach das rückgängig|mach es rückgängig|machs rückgängig|mach das wieder rückgängig",
  "mach es wieder rückgängig|rückgängig bitte|das rückgängig machen|die letzte änderung rückgängig machen",
  "mach die letzte änderung rückgängig|nimm das zurück|nimm es zurück",
];
/** Words that change nothing about the answer they stand beside. */
const BESIDE = [
  "please|pls|thanks|thank you|then|now|just|well|so|right|right away|actually|again|oh|and|great|perfect|good|wait|sorry|all",
  "bitte|danke|dann|jetzt|mal|doch|also|sofort|gleich|einfach|ach|oh|und|gut|super|perfekt|halt|warte|sorry|wieder|merci|gracias",
];

const phrases = (list: readonly string[]) =>
  list
    .flatMap((l) => l.split("|"))
    .map((p) => p.split(" "))
    .sort((a, b) => b.length - a.length);
const KINDS: ReadonlyArray<readonly [ShortAnswer | "beside", string[][]]> = [
  ["undo", phrases(UNDO)],
  ["no", phrases(NO)],
  ["yes", phrases(YES)],
  ["beside", phrases(BESIDE)],
];
/** A longer line says more than an answer. */
const MOST_WORDS = 8;

const words = (line: string): string[] =>
  line
    .normalize("NFC")
    .toLowerCase()
    .replace(/['’`]/g, "")
    .replace(/(👍|👎|✅)/gu, " $1 ")
    .replace(/[^\p{L}\p{N}👍👎✅]+/gu, " ")
    .trim()
    .split(" ")
    .filter(Boolean);

/** What stands at the start of these words, and how many of them say it. */
function startsWith(list: readonly string[]): { kind: ShortAnswer | "beside"; n: number } | null {
  let best: { kind: ShortAnswer | "beside"; n: number } | null = null;
  for (const [kind, all] of KINDS)
    for (const p of all)
      if (p.length > (best?.n ?? 0) && p.every((w, i) => list[i] === w))
        best = { kind, n: p.length };
  return best;
}

/** The answer a whole line gives, or null when it says anything else beside it. */
export function shortAnswer(line: string): ShortAnswer | null {
  if (line.includes("?")) return null;
  const list = words(line);
  if (!list.length || list.length > MOST_WORDS) return null;
  const found = new Set<ShortAnswer>();
  for (let i = 0; i < list.length; ) {
    const at = startsWith(list.slice(i));
    if (!at) return null;
    if (at.kind !== "beside") found.add(at.kind);
    i += at.n;
  }
  if (found.size === 1) return [...found][0] as ShortAnswer;
  // "mach das wieder rückgängig" holds a "mach das".
  if (found.has("undo") && !found.has("no")) return "undo";
  return found.has("no") && onlyOkBeside(list) ? "no" : null;
}

/** Whether the only yes in a line that also says no is an "ok" at its start. */
function onlyOkBeside(list: readonly string[]): boolean {
  return /^(ok|okay|okey)$/.test(list[0] ?? "") && shortAnswer(list.slice(1).join(" ")) === "no";
}

/** Words after a yes that take some of it back: then only a plain yes confirms. */
const HOLDS_BACK =
  /\b(but|only|except|unless|instead|if|not|dont|until|wait|first|aber|nur|außer|statt|wenn|falls|nicht|kein|keine|erst|bis)\b/;

/**
 * Whether a longer line starts with a yes and takes none of it back ("yes, raise it to 170, and
 * rename the FAQ"): the model reads what the rest asks, and may then pass the yes on.
 */
export function startsWithYes(line: string): boolean {
  if (line.includes("?")) return false;
  const list = words(line);
  return startsWith(list)?.kind === "yes" && !HOLDS_BACK.test(list.join(" "));
}
