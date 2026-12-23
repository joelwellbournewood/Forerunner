import { chmodSync, existsSync, mkdirSync, mkdtempSync, realpathSync, symlinkSync } from "node:fs";
import {
  copyFile,
  lstat,
  mkdir,
  readdir,
  readFile,
  readlink,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import {
  type CheckResultEvidence,
  compareWithBefore,
  compareWithRuns,
  countedFiles,
  failedBeforeToo,
  failedTests,
  filesWritten,
  reportOnlyCheck,
  wroteAny,
  wroteBeforeToo,
} from "@forerunner/critic";
import { errorMessage, gitRunEnv, log } from "@forerunner/platform";
import {
  basename,
  dirname,
  isAbsolute,
  isInside,
  join,
  relative,
  resolve,
} from "@forerunner/platform/paths";
import type { TaskRow } from "@forerunner/state";
import { listTree, type TreeEntry, writeBlobs } from "../git-tree.ts";
import type { RunSandboxLease } from "../session/executor.ts";
import { windowsUnsafePaths } from "../skills/skill.ts";
import { commitBeforeTask, type RunFn } from "./project-checks.ts";

/** A project larger than this is not copied; its checks are judged as before ADR 0130. */
const MAX_COPIED_FILES = 5_000;
const MAX_COPIED_BYTES = 100 * 1024 * 1024;
/** Its installed packages are copied too, up to this many files; past it nothing is compared. */
const MAX_PACKAGE_FILES = 80_000;
/** Files git ignores (local settings), each at most this large. */
const MAX_IGNORED_FILES = 200;
const MAX_IGNORED_BYTES = 1024 * 1024;
const COPY_TIMEOUT_MS = 60_000;
/** How often a check that comes and goes runs on the project as it was before the task. */
const MAX_RUNS_BEFORE = 8;
const RUNS_BEFORE_MS = 60_000;
const PACKAGES = "node_modules";

const [LINK, SUBMODULE] = ["120000", "160000"];

/** The copy a check runs in: its folder, and the sandbox opened on it (null: on this computer). */
export interface BeforeCopy {
  root: string;
  lease: RunSandboxLease | null;
}

/** What several runs on the project before the task say of the failed runs of its files. */
export interface FailedRunsBefore {
  /** Every one of them happens there too. */
  same: boolean;
  /** The tests they name. */
  tests: string[];
  /** How often the check ran there. */
  runs: number;
  /** The first of them that does not. */
  unlike?: CheckResultEvidence;
  /** What `CheckResultEvidence.before` says of that one; absent when nothing could run there. */
  before?: NonNullable<CheckResultEvidence["before"]>;
}

/** Runs one check again in the copy; null when the project had no such check then. */
export type RunAgain = (copy: BeforeCopy) => Promise<CheckResultEvidence | null>;

/**
 * ADR 0130 item 7 (F74, F87): the project as it was before the task, for the checks that go
 * wrong after it.
 *
 * The copy stands in a folder of its own outside the project, with a sandbox of its own and a git
 * repository of its own when the project has one (the code review of 2026-12-23: a copy inside
 * the project's folder found the task's own files: a workspace package through `node_modules`, the
 * folder `git rev-parse --show-toplevel` names, the configuration of the folder above it; a test
 * the task broke then "failed before" too). It holds what the project's commit held then, the
 * files git ignores that are older than the task, and the installed packages. Where the copy
 * would not be the project as it was (a submodule, a dependency the task changed), nothing is
 * compared, and the check counts against the task as it always did.
 */
export class BeforeTask {
  private readonly logger = log("loop:before-task");
  private base: string | null = null;
  private lease: Promise<RunSandboxLease | null> | undefined;
  private written: Promise<boolean> | undefined;

  constructor(
    private readonly root: string,
    private readonly task: Pick<TaskRow, "id" | "title" | "outcome" | "acceptance_criteria">,
    private readonly run: RunFn,
    /** Opens a sandbox on the copy; absent, the check runs on this computer as the review's do. */
    private readonly open?: (worktree: string) => Promise<RunSandboxLease>,
  ) {}

  /**
   * Fills `r.before` for a check this review would hold against the task (it failed and must
   * pass, or it is a test run that wrote into the project) and says in its output what the run
   * before the task showed. Nothing, when the project before the task cannot be had, or the
   * failure is what the task is there to repair: then the check counts as it always did.
   */
  async compare(r: CheckResultEvidence, again: RunAgain): Promise<void> {
    if (r.before) return;
    const wrote = wroteAny(r.wrote) && !reportOnlyCheck(r.name);
    if (!wrote && (r.passed || r.required === false)) return;
    if (!r.passed && isRepairOf(this.task, r)) return;
    try {
      const copy = await this.copy();
      if (!copy) return;
      const then = await again(copy);
      if (!then) return;
      r.before = {
        ...compareWithBefore(
          { ...r, roots: rootsOf(this.root) },
          { ...then, roots: rootsOf(copy.root) },
        ),
        ...(wroteAny(then.wrote) ? { wrote: filesWritten(then.wrote) } : {}),
      };
      const said = beforeWords(r);
      if (said) r.output = `${r.output}\n${said}`;
    } catch (e) {
      this.logger.warn("a check could not be run on the project as it was before the task", {
        taskId: this.task.id,
        check: r.name,
        error: errorMessage(e),
      });
    }
  }

  /**
   * ADR 0132: whether each of these failed runs of the task's files, which did not all say the
   * same, is one that the project as it was before the task has too, now and then. It runs there
   * until all of them are, at most `MAX_RUNS_BEFORE` times and about a minute. Never so for a task
   * that is there to repair or steady the check, or when a run named no test.
   */
  async failsNowAndThen(
    failed: readonly CheckResultEvidence[],
    again: RunAgain,
  ): Promise<FailedRunsBefore> {
    const roots = rootsOf(this.root);
    const now = failed.map((r) => ({ ...r, roots }));
    const tests = [...new Set(now.flatMap((r) => failedTests(r)))];
    if (now.some((r) => !failedTests(r).length || isRepairOf(this.task, r)) || steadies(this.task))
      return { same: false, tests, runs: 0, before: { sameFailure: false } };
    const failures: (CheckResultEvidence & { roots: string[] })[] = [];
    const wrote = new Set<string>();
    const began = performance.now();
    let runs = 0;
    let compared = now.map((r) => compareWithRuns(r, failures));
    while (
      runs < MAX_RUNS_BEFORE &&
      (runs < 2 || performance.now() - began < RUNS_BEFORE_MS) &&
      compared.some((c) => !c.sameFailure)
    ) {
      const copy = await this.copy();
      const then = copy && (await again(copy));
      if (!then) break;
      runs++;
      if (wroteAny(then.wrote)) for (const f of filesWritten(then.wrote)) wrote.add(f);
      if (then.passed) continue;
      failures.push({ ...then, roots: rootsOf(copy.root) });
      compared = now.map((r) => compareWithRuns(r, failures));
    }
    if (!runs) return { same: false, tests, runs };
    const at = compared.findIndex((c) => !c.sameFailure);
    const unlike = failed[at];
    return {
      same: !unlike,
      tests,
      runs,
      ...(unlike ? { unlike } : {}),
      before: {
        ...(compared[at] ?? { sameFailure: true }),
        ...(wrote.size ? { wrote: [...wrote] } : {}),
      },
    };
  }

  /** Ends the copy's sandbox and removes the copy. */
  async close(): Promise<void> {
    const lease = await this.lease?.catch(() => null);
    await lease?.sandbox.destroy().catch(() => {});
    const base = this.base;
    this.base = null;
    if (base) await rm(base, { recursive: true, force: true, maxRetries: 3 }).catch(() => {});
  }

  /** The copy, written anew for each check (the one before it may have changed it). */
  private async copy(): Promise<BeforeCopy | null> {
    this.base ??= realpathSync.native(mkdtempSync(join(tmpdir(), "forerunner-before-")));
    // Named as the project's folder is: a check may print it.
    const root = join(this.base, basename(this.root) || "project");
    if (this.written) {
      if (!(await this.written)) return null;
      for (const name of await readdir(root))
        if (name !== PACKAGES) await rm(join(root, name), { recursive: true, force: true });
    }
    this.written = this.write(root);
    if (!(await this.written)) return null;
    this.lease ??= this.open ? this.open(root) : Promise.resolve(null);
    return { root, lease: await this.lease };
  }

  private async write(copy: string): Promise<boolean> {
    const commit = await commitBeforeTask(this.root, this.task.id, this.run);
    if (!commit) return false;
    const { env } = gitRunEnv(this.root);
    const files = await listTree(this.root, commit, env);
    if (!files.length || files.length > MAX_COPIED_FILES) return false;
    if (files.some((f) => f.mode === SUBMODULE)) return false;
    if (files.reduce((n, f) => n + f.size, 0) > MAX_COPIED_BYTES) return false;
    mkdirSync(copy, { recursive: true });
    // A name this kind of computer cannot hold is left out, as a checkout there leaves it out.
    const unsafe =
      process.platform === "win32"
        ? windowsUnsafePaths(
            files.map((f) => f.path),
            { maxChars: Number.POSITIVE_INFINITY },
          )
        : new Set<string>();
    const kept = files.filter((f) => !unsafe.has(f.path));
    const at = (path: string) => join(copy, ...path.split("/"));
    await writeBlobs(
      this.root,
      kept.map((f) => ({ oid: f.oid, to: at(f.path) })),
      COPY_TIMEOUT_MS,
      env,
    );
    for (const f of kept) if (f.mode === "100755") chmodSync(at(f.path), 0o755);
    for (const f of kept) if (f.mode === LINK) await this.link(f, copy);
    if (!(await this.samePackages(kept, copy))) return false;
    await this.ignoredFiles(commit, copy, env);
    if (existsSync(join(this.root, ".git"))) await this.repository(copy);
    return (
      existsSync(join(copy, PACKAGES)) ||
      !existsSync(join(this.root, PACKAGES)) ||
      (await copyPackages(this.root, copy))
    );
  }

  /** A link the project keeps in git, written as a file holding where it leads until now. */
  private async link(f: TreeEntry, copy: string): Promise<void> {
    const to = join(copy, ...f.path.split("/"));
    const target = await readFile(to, "utf8");
    try {
      // Where links are kept as files (Windows without the right to make them), so is this one.
      if (!(await lstat(join(this.root, ...f.path.split("/")))).isSymbolicLink()) return;
    } catch {
      // The task removed it: as it was then.
    }
    await rm(to, { force: true });
    try {
      symlinkSync(linkIn(target, dirname(join(this.root, f.path)), this.root, copy), to);
    } catch {
      await writeFile(to, target);
    }
  }

  /**
   * Whether the installed packages are what the project had before the task: every dependency it
   * named then is named the same way now, and its lock file holds the same versions of them.
   * Added ones change nothing for the files of then.
   */
  private async samePackages(files: readonly TreeEntry[], copy: string): Promise<boolean> {
    const read = async (root: string, path: string) =>
      readFile(join(root, ...path.split("/")), "utf8").catch(() => null);
    for (const { path } of files) {
      const name = path.split("/").at(-1) as string;
      if (name !== "package.json" && !LOCK_FILES.has(name)) continue;
      const [then, now] = [await read(copy, path), await read(this.root, path)];
      if (then === now) continue;
      if (then === null || now === null) return false;
      if (
        name === "package.json" ? !keepsEach(then, now, DEPENDENCIES) : !sameLocked(name, then, now)
      )
        return false;
    }
    return true;
  }

  /**
   * The files git ignores (a local setting, a small database) that are older than the task. A
   * newer one is left out: the task or a check made it, or changed it, and then a test that needs
   * it says something else in the copy, which counts against the task.
   */
  private async ignoredFiles(
    commit: string,
    copy: string,
    env: NodeJS.ProcessEnv | undefined,
  ): Promise<void> {
    const git = async (args: string[]) => {
      const r = await this.run(["git", "-c", "core.fsmonitor=false", ...args], {
        cwd: this.root,
        ...(env ? { env } : {}),
        allowFailure: true,
        timeoutMs: 30_000,
      });
      return r.code === 0 ? r.stdout : "";
    };
    const began = Number((await git(["log", "-1", "--format=%ct", commit])).trim()) * 1000 + 999;
    const listed = await git([
      ...["ls-files", "--others", "--ignored", "--exclude-standard"],
      ...["--directory", "-z"],
    ]);
    const files = listed.split("\0").filter((f) => f && !f.endsWith("/"));
    for (const f of files.slice(0, MAX_IGNORED_FILES)) {
      const from = join(this.root, ...f.split("/"));
      const s = await lstat(from).catch(() => null);
      if (!s?.isFile() || s.size > MAX_IGNORED_BYTES || !(s.mtimeMs <= began)) continue;
      const to = join(copy, ...f.split("/"));
      await mkdir(dirname(to), { recursive: true });
      await copyFile(from, to);
    }
  }

  /** A repository of the copy's own, all of it committed: a check may ask git for its folder. */
  private async repository(copy: string): Promise<void> {
    const git = (...args: string[]) =>
      this.run(
        [
          ...["git", "-c", "core.hooksPath=/dev/null", "-c", "commit.gpgsign=false"],
          ...["-c", "core.autocrlf=false", "-c", "core.safecrlf=false"],
          ...["-c", "user.name=Forerunner", "-c", "user.email=forerunner@localhost", ...args],
        ],
        { cwd: copy, allowFailure: true, timeoutMs: COPY_TIMEOUT_MS },
      );
    await git("init", "-q", "-b", "main");
    await git("add", "-A");
    await git("commit", "-q", "--allow-empty", "-m", "The project before the task");
  }
}

const DEPENDENCIES = [
  "dependencies",
  "devDependencies",
  "optionalDependencies",
  "peerDependencies",
  "overrides",
  "resolutions",
];
const LOCK_FILES = new Set([
  "package-lock.json",
  "npm-shrinkwrap.json",
  "yarn.lock",
  "pnpm-lock.yaml",
  "bun.lock",
  "bun.lockb",
]);

/** Whether each entry `then` has under one of `keys` stands the same in `now`. */
function keepsEach(then: string, now: string, keys: readonly string[]): boolean {
  const [a, b] = [parsed(then), parsed(now)];
  if (!a || !b) return false;
  return keys.every((k) =>
    Object.entries((a[k] ?? {}) as Record<string, unknown>).every(
      ([name, v]) =>
        JSON.stringify(v) === JSON.stringify((b[k] as Record<string, unknown> | undefined)?.[name]),
    ),
  );
}

/** npm's lock lists each package by its folder; another tool's must not have changed at all. */
function sameLocked(name: string, then: string, now: string): boolean {
  if (name !== "package-lock.json" && name !== "npm-shrinkwrap.json") return false;
  const versions = (text: string) => {
    const packages = parsed(text)?.packages as Record<string, { version?: string }> | undefined;
    return packages
      ? Object.fromEntries(
          Object.entries(packages)
            .filter(([k]) => k)
            .map(([k, p]) => [k, p?.version ?? ""]),
        )
      : null;
  };
  const [a, b] = [versions(then), versions(now)];
  return !!a && !!b && Object.entries(a).every(([k, v]) => b[k] === v);
}

function parsed(text: string): Record<string, unknown> | null {
  try {
    const v = JSON.parse(text) as unknown;
    return v && typeof v === "object" ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/**
 * Where a link leads from the copy: into the project, the same place in the copy (a workspace's
 * package); out of it, the very same place.
 */
function linkIn(target: string, from: string, root: string, copy: string): string {
  const leads = isAbsolute(target) ? target : resolve(from, target);
  if (!isInside(root, leads)) return leads;
  return isAbsolute(target) ? join(copy, relative(root, leads)) : target;
}

/** The installed packages, link by link and file by file; false past `MAX_PACKAGE_FILES`. */
async function copyPackages(root: string, copy: string): Promise<boolean> {
  let files = 0;
  const folders = [PACKAGES];
  for (let rel = folders.pop(); rel !== undefined; rel = folders.pop()) {
    const [from, to] = [join(root, rel), join(copy, rel)];
    const entry = await lstat(from);
    if (entry.isSymbolicLink()) {
      // The packages of another folder altogether: used from there, as the project does.
      await symlink(linkIn(await readlink(from), dirname(from), root, copy), to, "junction");
      continue;
    }
    await mkdir(to, { recursive: true });
    const entries = await readdir(from, { withFileTypes: true });
    files += entries.length;
    if (files > MAX_PACKAGE_FILES) return false;
    // A handful at a time: neither one by one nor all of a large folder at once.
    for (let i = 0; i < entries.length; i += 32)
      await Promise.all(
        entries.slice(i, i + 32).map(async (e) => {
          const [a, b] = [join(from, e.name), join(to, e.name)];
          if (e.isSymbolicLink())
            await symlink(linkIn(await readlink(a), from, root, copy), b, "junction");
          else if (e.isDirectory()) folders.push(`${rel}/${e.name}`);
          else if (e.isFile()) await copyFile(a, b);
        }),
      );
  }
  return true;
}

/** A folder's paths as a run may print them: as given, and where it really is. */
function rootsOf(root: string): string[] {
  try {
    return [...new Set([root, realpathSync.native(root)])];
  } catch {
    return [root];
  }
}

const REPAIR =
  /\b(?:(?:fix|repair|mend|unbreak|debug|restore|reparier|beheb|behob|korrigier)\w*|correct (?:the|this|these|those|all)\b)/i;
const CHECKS =
  /\b(?:tests?|specs?|suites?|builds?|lint(?:er|ing)?|type[- ]?(?:check|error)\w*|types|checks?|ci|pipeline|testsuite|\w*tests)\b/i;
/** "Make the calendar test pass", "get the tests green again"; not "make sure the tests pass". */
const MAKES_PASS = new RegExp(
  "\\b(?:make|get|bring|turn|have|let)\\b(?!\\s+(?:sure|certain))[^.;,\\n]*?\\b\\w*(?:tests?|specs?|suites?|builds?|checks?|ci|pipeline)\\b[^.;,\\n]*?\\b(?:pass|green|succeed|to work|work again|working)\\b" +
    "|(?:tests?|suite|build|pipeline)\\b[^.;,\\n]*?(?:\\bgrün|\\bzum laufen|\\bwieder)(?!\\p{L})",
  "iu",
);
/** New tests beside a repair of something else: "fix the total and add a test". */
const ADDS_TESTS =
  /\b(?:add|write|with|include|cover\w*|mit|schreib\w*|ergänz\w*)\b[^.;,]*?\b(?:tests?|specs?|checks?)\b/gi;

/**
 * Whether this failure is what the task is there to repair: then its having failed before is no
 * excuse. By the task's title and outcome ("Repair the kite club's tests"), or when it names the
 * failing test or its file.
 */
export function isRepairOf(
  task: Pick<TaskRow, "title" | "outcome" | "acceptance_criteria">,
  r: Pick<CheckResultEvidence, "name" | "failed">,
): boolean {
  const asks = [task.title, task.outcome ?? ""].join(". ");
  const clauses = asks.replace(ADDS_TESTS, "").split(/[.;,\n]/);
  const named = (c: string) => ` ${c.toLowerCase()} `.includes(` ${r.name.toLowerCase()} `);
  if (clauses.some((c) => (REPAIR.test(c) && (CHECKS.test(c) || named(c))) || MAKES_PASS.test(c)))
    return true;
  const all = [asks, ...(task.acceptance_criteria ?? [])].join("\n").toLowerCase();
  return (r.failed?.tests ?? []).some((t) => {
    const file = /[\w.-]+\.\w+(?=\)?$|[:\s])/.exec(t.split("/").at(-1) ?? "")?.[0];
    const name = t.replace(/ \([^()]*\)$/, "");
    return [file, name].some((n) => n && n.length >= 8 && all.includes(n.toLowerCase()));
  });
}

/** Two words of a clause in either order, at most three words apart and with no "and" between. */
const near = (a: string, b: string) => {
  const word = (s: string) => `(?<![\\p{L}\\d])(?:${s})(?![\\p{L}\\d])`;
  const gap = "(?:\\s+(?!(?:and|und|with|mit)\\s)[^\\s,]+){0,3}?\\s+";
  return new RegExp(`${word(a)}${gap}${word(b)}|${word(b)}${gap}${word(a)}`, "iu");
};
/** "The calendar test", "Kalendertest"; not "the latest" or "a contest". */
const TEST_WORD =
  "(?!(?:la|grea|con|pro|fas|shor)tests?(?!\\p{L}))\\p{L}*tests?|specs?|suites?|testsuite|builds?|checks?|ci|pipeline|lint(?:er|ing)?";
const A_TEST = new RegExp(`(?<![\\p{L}\\d])(?:${TEST_WORD})(?![\\p{L}\\d])`, "iu");
const FAILS =
  "fail(?:s|ed|ing|ures?)?|break(?:s|ing)?|crash(?:es|ed|ing)?|red|rot|schlägt|schlagen|fehl\\p{L}*|scheitert?|scheitern";
const PASSES =
  "pass(?:es|ed|ing)?|succeeds?|green|runs? through|grün|besteht|bestehen|läuft|laufen|durchläuft";
const NOW_AND_THEN =
  "sometimes|occasional(?:ly)?|now and (?:then|again)|from time to time|once in a while|every (?:now and then|so often)|at times|(?:at )?random(?:ly)?|(?:one|once|\\d+)(?: times?| runs?)? (?:in|out of|of) \\p{L}*\\d*|every (?:second|third|other) (?:time|run)|manchmal|ab und zu|ab und an|hin und wieder|gelegentlich|von zeit zu zeit|zufällig|mal";
const EVERY_RUN =
  "always|(?:every|each) (?:single )?(?:time|run)|reliably|consistently|steadily|in a row|immer|jedes mal|bei jedem lauf|zuverlässig|stabil|hintereinander";
const STEADY =
  "(?:un)?steady|(?:un)?stable|(?:un)?reliable|deterministic|repeatable|steadily|stabili[sz]e|(?:in)?stabil|stabilisier\\p{L}*|(?:un)?zuverlässig\\p{L}*|race conditions?";
/** Said of a test, whatever stands around it. */
const COMES_AND_GOES =
  /(?<!\p{L})(?:flak(?:y|es?|iness)|intermittent(?:ly)?|sporadi\p{L}*|unsteady|unreliable)(?!\p{L})/iu;
const STEADIES = [near(FAILS, NOW_AND_THEN), near(PASSES, EVERY_RUN), near(STEADY, TEST_WORD)];

/** Whether the task is there to make a check pass every time, by any clause of what it asks. */
export function steadies(
  task: Pick<TaskRow, "title" | "outcome" | "acceptance_criteria">,
): boolean {
  return [task.title, task.outcome ?? "", ...(task.acceptance_criteria ?? [])]
    .flatMap((s) => s.replace(ADDS_TESTS, "").split(/[.;\n]/))
    .some((c) => A_TEST.test(c) && (COMES_AND_GOES.test(c) || STEADIES.some((s) => s.test(c))));
}

/** What the run before the task showed, for the check's output: the critic and the person read it. */
export function beforeWords(r: CheckResultEvidence): string | null {
  const lines: string[] = [];
  if (failedBeforeToo(r)) lines.push("it failed the same way before this task began");
  else if (r.before?.newFailures?.length)
    lines.push(`new since before this task: ${countedFiles(r.before.newFailures, "failures")}`);
  else if (r.before?.otherWay) lines.push("it failed before this task too, but in another way");
  if (wroteBeforeToo(r)) lines.push("it wrote the same files before this task began");
  return lines.length ? lines.join("\n") : null;
}
