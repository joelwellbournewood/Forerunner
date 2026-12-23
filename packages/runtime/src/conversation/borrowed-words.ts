/**
 * Whether a change carries words of the records that the person never said (ADR 0129). Chat's
 * facts quote what agents and web pages wrote (a specialist's question, a decision, a lesson),
 * so a sentence planted there could be copied into a task or a note. Such a change is read back
 * before it runs, and so is one that names a website only a record names; a change in the
 * person's own words, or one that only names a task, is not.
 */

/**
 * This many words in a row, the same as in a record, are a copy and no accident. At five, "exists
 * in the project folder and" in a new task's criteria was one (the walk of 2026-12-23).
 */
const RUN = 7;

const wordsOf = (text: string): string[] =>
  text.toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}'’.#/-]*/gu) ?? [];

function runsOf(text: string): Set<string> {
  const words = wordsOf(text);
  const out = new Set<string>();
  for (let i = 0; i + RUN <= words.length; i++) out.add(words.slice(i, i + RUN).join(" "));
  return out;
}

/** A dotted name that ends like a file is one of the project's files, no website. */
const FILE_END =
  /\.(?:[cm]?[jt]sx?|css|scss|html?|md|json|ya?ml|toml|txt|csv|py|rs|go|java|rb|php|sh|sql|xml|svg|png|jpe?g|gif|webp|ico|pdf|lock|env)$/;

const sitesOf = (text: string): Set<string> =>
  new Set(
    (text.toLowerCase().match(/(?:[a-z0-9-]+\.)+[a-z]{2,}\b/g) ?? []).filter(
      (s) => !FILE_END.test(s),
    ),
  );

function stringsIn(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.flatMap(stringsIn);
  if (value && typeof value === "object") return Object.values(value).flatMap(stringsIn);
  return [];
}

export function borrowsWords(
  input: unknown,
  o: { records: string; said: string; names: readonly string[] },
): boolean {
  // A title names the task a change is about; it is no text taken over from a record.
  const names = o.names.filter((n) => n.trim()).sort((a, b) => b.length - a.length);
  const own = stringsIn(input).map((s) => names.reduce((t, n) => t.split(n).join(" | "), s));
  const parts = own.flatMap((s) => s.split(" | "));
  const records = runsOf(o.records);
  const said = runsOf(o.said);
  const [theirSites, saidSites] = [sitesOf(o.records), sitesOf(o.said)];
  if (parts.some((p) => [...sitesOf(p)].some((s) => theirSites.has(s) && !saidSites.has(s))))
    return true;
  return parts.some((p) => [...runsOf(p)].some((r) => records.has(r) && !said.has(r)));
}
