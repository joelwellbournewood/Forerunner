/**
 * U-110 (X-6, the plan check before Approve): a task's acceptance criteria may name a file that
 * only another task of the same plan writes. Each task starts from the default branch (with the
 * work of the tasks it waits for), so while the other task's pull request is not merged the file
 * is not in its folder: the review sends it back on every run (on the stand-ins, two tasks were
 * sent back four times each and ended needing the person). The rule, the smallest true one: when
 * a criterion names a file that is not on the default branch and that another task of the plan
 * writes, the task waits for that task (a dependency the card shows as "after ..."), unless it
 * already waits for it, directly or through another task. Where the wait would make a loop (a
 * home page that links the about page, whose check names the home page), the check is changed
 * instead: the criterion says which task the file comes from and that it may not be there yet
 * (`fromAnotherTask`), so the work and its review leave that file to the other task.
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

/**
 * One check the rule changed: `task` (a key) could not wait for `after` (a key), the task that
 * writes `file`, so its criterion `criterion` (the new text) says the file comes from that task.
 */
export interface ChangedCheck {
  task: string;
  after: string;
  file: string;
  criterion: string;
}

/**
 * The words a criterion gets when a file it names comes from another task of the plan that its
 * task cannot wait for: the person reads them on the plan card, the worker and the critic in the
 * task's criteria (critic.md: "A linked file that did not load is this task's problem unless the
 * brief leaves it to another task"; the review request carries the criteria beside the brief).
 */
export function fromAnotherTask(file: string, title: string): string {
  return `(${file} comes from the task "${title}" and may not be there yet)`;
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

const RULED_OUT =
  /\b(?:no|not(?! only)|never|without|nothing|neither|nor|cannot)\b.*\b(?:link|href|src|refer|point|mention|import|includ|load|depend|chang|touch|edit|modif|creat|add|us(?:e|es|ing)\b)|n't\b.*\b(?:link|refer|point|mention|import|includ|load|depend|chang|touch|edit|modif|creat|add|use\b)/i;

/**
 * The files a check needs: those it names, but not one it only rules out ("no link to
 * menu.html"). Before (the trial of 2026-12-27), a page that was to stand alone waited for the page it
 * was told not to link to.
 */
export function filesNeededIn(criterion: string): string[] {
  const out = new Set<string>();
  for (const clause of criterion.split(/[.;:!?](?=\s|$)/)) {
    let from = 0;
    for (const file of filesNamedIn(clause)) {
      const at = clause.indexOf(file, from);
      from = at < 0 ? from : at;
      if (!RULED_OUT.test(clause.slice(0, at < 0 ? undefined : at))) out.add(file);
    }
  }
  return [...out];
}

/** The files a task writes: those its title names, else those its outcome names. */
export function filesWrittenBy(task: Pick<PlanFilesTask, "title" | "outcome">): string[] {
  const named = filesNamedIn(task.title);
  return named.length ? named : filesNamedIn(task.outcome);
}

/**
 * The plan's tasks with the waits the rule adds and the checks it changes (a new list; the tasks
 * given are not changed), the waits added and the checks changed. `onDefaultBranch` says whether
 * a file is on the project's default branch (its folder, for a project without a repository); a
 * file it cannot tell about counts as not there, so the task waits (a wait too many costs time,
 * never a paid run sent back).
 */
export async function waitForPlannedFiles<T extends PlanFilesTask>(
  tasks: readonly T[],
  onDefaultBranch: (path: string) => Promise<boolean>,
): Promise<{ tasks: T[]; added: AddedWait[]; changed: ChangedCheck[] }> {
  const out = tasks.map((t) => ({
    ...t,
    dependsOn: [...t.dependsOn],
    acceptanceCriteria: [...t.acceptanceCriteria],
  }));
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
  const changed: ChangedCheck[] = [];
  for (const task of out) {
    const key = task.key;
    if (!key) continue;
    const own = writes.get(task) as Set<string>;
    const needed = [...new Set(task.acceptanceCriteria.flatMap(filesNeededIn))].filter(
      (f) => !own.has(f),
    );
    for (const file of needed) {
      const makers = out.filter(
        (t): t is typeof t & { key: string } =>
          t !== task && !!t.key && (writes.get(t) as Set<string>).has(file),
      );
      if (!makers.length) continue;
      if (makers.some((m) => m.key === key || waitsFor(key, m.key))) continue;
      if (await there(file)) continue;
      let waits = false;
      for (const maker of makers) {
        if (task.dependsOn.length >= MAX_DEPENDS_ON) break;
        // A wait the other way already exists: this one would make a loop.
        if (waitsFor(maker.key, key)) continue;
        task.dependsOn.push(maker.key);
        added.push({ task: key, after: maker.key, file });
        waits = true;
      }
      if (waits) continue;
      // No wait can bring the file: each criterion that names it says where it comes from.
      const maker = makers[0] as (typeof makers)[number];
      const note = fromAnotherTask(file, maker.title);
      task.acceptanceCriteria = task.acceptanceCriteria.map((c) => {
        if (c.includes(note) || !filesNeededIn(c).includes(file)) return c;
        const criterion = `${c.replace(/[\s.]+$/, "")} ${note}`;
        changed.push({ task: key, after: maker.key, file, criterion });
        return criterion;
      });
    }
  }
  return { tasks: out, added, changed };
}
