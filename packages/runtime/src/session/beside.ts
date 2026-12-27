/**
 * Which tasks may work at the same time (ADR 0136). Fixed rules, no model: two tasks work side by
 * side only when neither needs the other's result and both name the files they will change and
 * share none. What is not known runs one after the other.
 *
 * This module imports nothing, so the command registry can read the setting's words.
 */
export const SIDE_BY_SIDE_SETTING = "side_by_side";
export const SIDE_BY_SIDE_MAX = 3;
export const SIDE_BY_SIDE_DEFAULT = 2;

/** How many agents may work at once in a project; 1: never side by side. */
export function sideBySideOf(
  settings: Readonly<Record<string, unknown>> | null | undefined,
): number {
  const n = settings?.[SIDE_BY_SIDE_SETTING];
  return typeof n === "number" && Number.isInteger(n) && n >= 1
    ? Math.min(n, SIDE_BY_SIDE_MAX)
    : SIDE_BY_SIDE_DEFAULT;
}

export const sideBySideWords = (n: number): string =>
  n <= 1 ? "One agent at a time" : `Up to ${n} agents at once`;

export function sideBySideEffect(n: number): string {
  return n <= 1
    ? "every task waits for the one before it"
    : `Forerunner starts up to ${n} tasks together when none needs another's result and each changes different files; the budget stays the same`;
}

/**
 * Files many kinds of work change without saying so: a package added, a lock file written. Two
 * tasks that both name one share it by name; a task that names one also shares every other.
 */
const SHARED_BY_NATURE =
  /^(package\.json|package-lock\.json|pnpm-lock\.yaml|yarn\.lock|bun\.lockb?|pyproject\.toml|poetry\.lock|uv\.lock|requirements[^/]*\.txt|cargo\.(toml|lock)|go\.(mod|sum)|gemfile(\.lock)?|composer\.(json|lock))$/i;

/** The person's log line of a task whose work met another's on the same lines. */
export const TASK_CLASH_EVENT = "task.clash";

/** `again`: it runs once more in this session, at the next Start, or not by itself. */
export function clashLine(
  title: string,
  files: readonly string[],
  again: "now" | "next_start" | "no",
): string {
  const names =
    files.slice(0, 3).join(", ") + (files.length > 3 ? ` and ${files.length - 3} more` : "");
  const met = `While "${title}" was being done, the same lines of ${names} were changed in the project's folder`;
  if (again === "no") return `${met}. What it had done so far was not added.`;
  return `${met}. Nothing was overwritten: its work was not added and it is done once more${again === "now" ? " now, by itself" : " at the next Start"}.`;
}

/** The names a plan gave, cleaned: relative, with "/", without "./" and a trailing "/" or "*". */
export function expectedFiles(names: readonly string[]): string[] {
  const out = new Set<string>();
  for (const raw of names) {
    let name = raw
      .trim()
      .normalize("NFC")
      // "index.html (header)": what in it, said behind the name.
      .replace(/\s+\([^)]*\)$/, "")
      .replace(/\\/g, "/")
      .replace(/^\.\//, "")
      .replace(/\/(\.?\/)+/g, "/");
    // A pattern counts as the folder it is in: what it matches is not known yet.
    const star = name.search(/[*?{[]/);
    if (star >= 0) name = name.slice(0, name.lastIndexOf("/", star) + 1);
    name = name.replace(/\/+$/, "");
    // The whole project, or a place outside it.
    if (!name || name === "." || name.split("/").includes("..") || /^([a-z]:|\/|~)/i.test(name))
      name = ".";
    out.add(name.slice(0, 400));
  }
  return [...out].sort();
}

function overlap(a: string, b: string): boolean {
  if (a === "." || b === ".") return true;
  // Windows and macOS read "Index.html" and "index.html" as one file.
  const x = a.toLowerCase();
  const y = b.toLowerCase();
  const nameOf = (p: string) => p.slice(p.lastIndexOf("/") + 1);
  return (
    x === y ||
    x.startsWith(`${y}/`) ||
    y.startsWith(`${x}/`) ||
    (SHARED_BY_NATURE.test(nameOf(x)) && SHARED_BY_NATURE.test(nameOf(y)))
  );
}

export interface BesideTask {
  id: string;
  depends_on: readonly string[];
  files: readonly string[] | null;
  specialist?: string | null;
}

/** Work that puts something online or changes stored data: nothing else changes meanwhile. */
const ALONE: ReadonlySet<string> = new Set(["ops-deploy", "migration-specialist"]);

/** Why two tasks do not work side by side; null when they may. */
export type ApartWhy = "needs" | "not_named" | "same_files" | "alone";

export function apart(
  a: BesideTask,
  b: BesideTask,
  all: ReadonlyMap<string, BesideTask>,
): ApartWhy | null {
  if (waitsFor(a, b.id, all) || waitsFor(b, a.id, all)) return "needs";
  if (ALONE.has(a.specialist ?? "") || ALONE.has(b.specialist ?? "")) return "alone";
  if (!a.files?.length || !b.files?.length) return "not_named";
  const theirs = b.files;
  return a.files.some((x) => theirs.some((y) => overlap(x, y))) ? "same_files" : null;
}

/** Whether the task needs `id`'s result, directly or through the tasks between them. */
function waitsFor(t: BesideTask, id: string, all: ReadonlyMap<string, BesideTask>): boolean {
  const seen = new Set<string>();
  const next = [...t.depends_on];
  for (let d = next.pop(); d !== undefined; d = next.pop()) {
    if (d === id) return true;
    if (seen.has(d)) continue;
    seen.add(d);
    next.push(...(all.get(d)?.depends_on ?? []));
  }
  return false;
}

export function mayWorkBeside(
  task: BesideTask,
  atWork: readonly BesideTask[],
  all: ReadonlyMap<string, BesideTask>,
): boolean {
  return atWork.every((o) => apart(task, o, all) === null);
}

/**
 * The tasks of a plan in the groups they would run in, for the plan as the person reads it: each
 * task joins the first group after everything it needs where it fits beside every other one.
 */
export function plannedTogether(tasks: readonly BesideTask[], max: number): string[][] {
  const all = new Map(tasks.map((t) => [t.id, t]));
  const groups: BesideTask[][] = [];
  const groupOf = new Map<string, number>();
  for (const t of tasks) {
    const after = Math.max(-1, ...t.depends_on.map((d) => groupOf.get(d) ?? -1));
    let at = t.files?.length
      ? groups.findIndex((g, i) => i > after && g.length < max && mayWorkBeside(t, g, all))
      : -1;
    if (at < 0) at = groups.push([]) - 1;
    groups[at]?.push(t);
    groupOf.set(t.id, at);
  }
  return groups.map((g) => g.map((t) => t.id));
}
