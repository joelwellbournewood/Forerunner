/**
 * U-110 (X-6, the plan check before Approve): a task's acceptance criteria may name a file that
 * only another task of the same plan writes. Each task starts from the default branch (with the
 * work of the tasks it waits for), so while the other task's pull request is not merged the file
 * is not in its folder: the review sends it back on every run (on the stand-ins, two tasks were
 * sent back four times each and ended needing the person). The rule, the smallest true one: when
 * a criterion names a file that is not on the default branch and that another task of the plan
 * writes, the task waits for that task (a dependency the card shows as "after ..."), unless it
 * already waits for it, directly or through another task, or the wait would make a loop.
 *
 * Which files a text names: a path with a file extension (`index.html`, `site/about.html`,
 * `README.md`), web addresses left out. Which task writes a file: one whose title names it, or
 * whose outcome names it when its title names no file. No file, network or process here: the
 * caller says whether a file is on the default branch.
 */

/** The fields of a plan task the rule reads and changes. */
export interface PlanFilesTask {
  key?: string | undefined;
  title: string;
  outcome: string;
  acceptanceCriteria: string[];
  dependsOn: string[];
}

/** One wait the rule added: `task` (a key) now waits for `after` (a key) because of `file`. */
export interface AddedWait {
  task: string;
  after: string;
  file: string;
}

/** The most a task may wait for (the plan's own limit, `PlanTask.dependsOn`). */
const MAX_DEPENDS_ON = 50;

const EXTENSIONS = [
  "html",
  "htm",
  "css",
  "scss",
  "sass",
  "less",
  "js",
  "mjs",
  "cjs",
  "jsx",
  "ts",
  "tsx",
  "vue",
  "svelte",
  "json",
  "md",
  "markdown",
  "txt",
  "xml",
  "svg",
  "png",
  "jpg",
  "jpeg",
  "gif",
  "webp",
  "ico",
  "py",
  "rb",
  "go",
  "rs",
  "java",
  "kt",
  "swift",
  "c",
  "h",
  "cpp",
  "hpp",
  "cs",
  "php",
  "sh",
  "ps1",
  "yml",
  "yaml",
  "toml",
  "ini",
  "cfg",
  "csv",
  "tsv",
  "sql",
];

const FILE_RE = new RegExp(
  `(?:^|[\\s"'\`(\\[<])((?:[\\w.-]+/)*[\\w-][\\w.-]*\\.(?:${EXTENSIONS.join("|")}))(?=$|[\\s"'\`),.;:!?\\]>])`,
  "gi",
);

/** The files a text names (relative paths with a known extension; web addresses left out). */
export function filesNamedIn(text: string): string[] {
  const plain = text.replace(/\b[a-z][a-z0-9+.-]*:\/\/\S+/gi, " ").replace(/\bwww\.\S+/gi, " ");
  const out = new Set<string>();
  for (const m of plain.matchAll(FILE_RE)) {
    const path = (m[1] ?? "").replace(/^\.\//, "");
    if (!path || path.split("/").some((part) => part === "..")) continue;
    out.add(path);
  }
  return [...out];
}

/** The files a task writes: those its title names, else those its outcome names. */
export function filesWrittenBy(task: Pick<PlanFilesTask, "title" | "outcome">): string[] {
  const named = filesNamedIn(task.title);
  return named.length ? named : filesNamedIn(task.outcome);
}

/**
 * The plan's tasks with the waits the rule adds (a new list; the tasks given are not changed),
 * and the waits added. `onDefaultBranch` says whether a file is on the project's default branch
 * (its folder, for a project without a repository); a file it cannot tell about counts as not
 * there, so the task waits (a wait too many costs time, never a paid run sent back).
 */
export async function waitForPlannedFiles<T extends PlanFilesTask>(
  tasks: readonly T[],
  onDefaultBranch: (path: string) => Promise<boolean>,
): Promise<{ tasks: T[]; added: AddedWait[] }> {
  const out = tasks.map((t) => ({ ...t, dependsOn: [...t.dependsOn] }));
  const byKey = new Map(out.filter((t) => t.key).map((t) => [t.key as string, t]));
  const writes = new Map(out.map((t) => [t, new Set(filesWrittenBy(t))]));
  /** Whether `from` waits for `to`, directly or through other tasks of the plan. */
  const waitsFor = (from: string, to: string): boolean => {
    const seen = new Set<string>();
    const stack = [from];
    while (stack.length) {
      const k = stack.pop() as string;
      if (seen.has(k)) continue;
      seen.add(k);
      for (const d of byKey.get(k)?.dependsOn ?? []) {
        if (d === to) return true;
        if (byKey.has(d)) stack.push(d);
      }
    }
    return false;
  };
  const known = new Map<string, Promise<boolean>>();
  const there = (path: string) => {
    let p = known.get(path);
    if (!p) {
      p = onDefaultBranch(path).catch(() => false);
      known.set(path, p);
    }
    return p;
  };
  const added: AddedWait[] = [];
  for (const task of out) {
    const key = task.key;
    if (!key) continue;
    const own = writes.get(task) as Set<string>;
    const needed = filesNamedIn(task.acceptanceCriteria.join("\n")).filter((f) => !own.has(f));
    for (const file of needed) {
      const makers = out.filter(
        (t): t is typeof t & { key: string } =>
          t !== task && !!t.key && (writes.get(t) as Set<string>).has(file),
      );
      if (!makers.length) continue;
      if (makers.some((m) => m.key === key || waitsFor(key, m.key))) continue;
      if (await there(file)) continue;
      for (const maker of makers) {
        if (task.dependsOn.length >= MAX_DEPENDS_ON) break;
        // A wait the other way already exists: this one would make a loop.
        if (waitsFor(maker.key, key)) continue;
        task.dependsOn.push(maker.key);
        added.push({ task: key, after: maker.key, file });
      }
    }
  }
  return { tasks: out, added };
}
