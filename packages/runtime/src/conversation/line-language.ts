/**
 * The language a line is written in, for the heading the chat's model answers under (ADR 0129).
 * The model used to work it out itself: a mention of German in its rules was enough for an
 * English line to be answered in German (the exam of 2026-12-23), and so was an earlier German
 * line. The app counts the line's small words instead; what stands in quotes is a title or
 * someone else's words and says nothing about the line.
 */
const SMALL_WORDS: Readonly<Record<string, string>> = {
  English:
    "the a an is are was were be do does did done have has had what when where which who why how that this these those it its i you we they my your me us of to in on for from with and or not no can could should would will please make add let any there of off about if so then only all many much",
  German:
    "der die das den dem des ein eine einen einem einer ist sind war waren sein hat haben hatte was wann wo welche welcher welches wer warum wieso wie dass dies diese dieser es ich du sie wir ihr mein meine dein mir mich dich uns von zu im in auf für aus mit und oder nicht kein keine kann könnte soll sollte wird werden bitte mach mache füge lass gibt über wenn dann nur alle viele viel noch schon auch zum zur beim am um bis",
  French:
    "le la les un une des du de est sont était quoi que qui quand où quel quelle pourquoi comment ce cette ces il elle je tu nous vous ils mon ma mes ton moi et ou ne pas peut dois veux sur dans pour avec sans par plus fait faire ajoute quelles quels combien",
  Italian:
    "il lo la gli le un una uno di del della è sono era che cosa chi quando dove quale perché come questo questa ho hai ha io tu noi voi mio mia e o non può devo voglio su nel per con senza più fatto fare aggiungi quanti quante",
  Spanish:
    "el la los las un una unos de del es son era qué que quién cuándo dónde cuál por porque cómo este esta esto he has ha yo tú nosotros mi mis y o no puede debo quiero en para con sin más hecho hacer añade cuántos cuántas",
};
const SETS = Object.entries(SMALL_WORDS).map(
  ([language, list]) => [language, new Set(list.split(" "))] as const,
);

/** The language, when its small words say it plainly; null for a short or mixed line. */
export function languageOfLine(line: string): string | null {
  const words = line
    .replace(/["“„«][^"“”„«»]*["”“»]/g, " ")
    .normalize("NFC")
    .toLowerCase()
    .split(/[^\p{L}]+/u)
    .filter(Boolean);
  const scores = SETS.map(([language, set]) => ({
    language,
    n: words.filter((w) => set.has(w)).length,
  })).sort((a, b) => b.n - a.n);
  const [first, second] = scores;
  if (!first || first.n === 0 || first.n === second?.n) return null;
  return first.language;
}

/**
 * What the model is told of it: `heading` over the person's message ("to answer now, in German"),
 * and `last`, the last words it reads, for a line in another language than the facts and rules
 * around it, which are English (with the heading alone one German line in six was answered in
 * English). In German, the person's own form of address, else always the informal one.
 */
export function languageAsked(line: string): { heading: string; last: string } {
  const language = languageOfLine(line);
  if (!language) return { heading: "its language", last: "" };
  if (language === "English") return { heading: language, last: "" };
  return {
    heading: language,
    last: `(Answer in ${language}${language === "German" ? ', with "du" unless they wrote "Sie"' : ""}.)`,
  };
}
