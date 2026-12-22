import { createHash } from "node:crypto";
import {
  appendFileSync,
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import {
  basename,
  COMMAND_CACHE_PATTERNS,
  dirname,
  errorMessage,
  extname,
  ForerunnerError,
  gitFolderOf,
  historyOutside,
  isInside,
  join,
  linkOnTheWay,
  log,
  resolve,
  treePathUnder,
} from "@forerunner/platform";
import type { GitOps } from "./git.ts";

/**
 * "Local only" (the owner's decision of 2026-11-02, ADR 0113): one folder inside a repository
 * project's copy on this computer whose files never leave it. The copy's `.git/info/exclude`
 * keeps it out of git; each task's run gets it inside its worktree (the Docker sandbox mounts
 * only the worktree), copied in before the run and back after it by the rules below; and every
 * push of a task branch checks in code that the branch tracks nothing under it (`GitOps.push`'s
 * `neverPush`), because `git add -f` gets past an exclude.
 *
 * The project's folder itself is a folder of its own at the copy in and again at the copy back
 * (`plainFolder`: no link, no junction, no other folder's name; U-113, review of 8d3b8014), and a
 * repository that tracks a folder or a link of its name in any capitals (`local only` is that
 * folder on Windows and macOS) gets none (`sameFolderName`, `GitOps.trackedUnder`).
 *
 * Copy in: every regular file of the project's folder, never through a link (a link or a
 * Windows junction is skipped with a log line), never a path that resolves outside the folder.
 * A marker in the worktree's `.git` records the copy in (the folder and a hash of each file)
 * before the run starts, so a crash between the copy in and the copy back is recovered at the
 * next run or the daemon's start.
 *
 * Copy back: only the files the run changed or added; a file deleted in the run stays in the
 * project's folder (nothing is lost). A file the person changed in the project's folder since
 * the copy in keeps the person's version, and the agent's is kept beside it as
 * `<name> (from <task title>)<ext>` (the owner question of U-037, built as option (a)); the
 * task's result says so in one sentence. Links are never followed on the way back either. The
 * worktree's copy is removed afterwards, so the review (the critic's diff and files, the
 * project's checks, the page try) never sees it.
 */
export const LOCAL_ONLY_DIR = "Local only";

/** The one line the Files tab shows with the folder (design §3.10). */
export const LOCAL_ONLY_LINE =
  "Stays on this computer. Agents can read and change it, and use what it says in work that goes to GitHub.";

/**
 * The sentence for a repository that already has files under `Local only/`: Forerunner makes no
 * such folder there (its files are the repository's, uploaded like any other).
 */
export const LOCAL_ONLY_TRACKED_LINE =
  "No Local only folder here: this repository already has a folder of that name.";

/**
 * The sentence for a copy whose `Local only` is a link (U-113, review of 8d3b8014): no run gets
 * it, and nothing is written through it. Settling the copy makes the folder again once the link
 * is gone (every poll of the default branch's head settles it).
 */
export const LOCAL_ONLY_LINKED_LINE =
  'No Local only folder here: "Local only" in this copy is a link, and Forerunner writes no file through a link. Remove the link and Forerunner makes the folder again.';

/**
 * Forerunner's own folder of a review's try (`loop/try-plan.ts` `TRY_FOLDER`: samples, a server
 * driver, a build folder). It is never committed or pushed either (W6-26): a daemon that died
 * in the middle of a review left it for the next commit.
 */
export const TRY_DIR = ".forerunner-try";

/**
 * skills-find (SK-8; ADR 0124 amendment 2026-12-05): a run's skills copied into its worktree so
 * their scripts can run there (`packages/runtime/src/skills/copy-in.ts`). Removed when the run
 * ends; never committed or pushed either.
 */
export const SKILLS_DIR = ".forerunner-skills";

/** The folders no task branch carries to the host (`GitOpsOptions.neverPush`). */
export const NEVER_PUSHED: readonly string[] = [LOCAL_ONLY_DIR, TRY_DIR, SKILLS_DIR];

/** Forerunner's own never-pushed folders: every one but Local only (a repository may track that). */
export const FORERUNNER_OWN_DIRS: readonly string[] = [TRY_DIR, SKILLS_DIR];

/** Where the copy in is recorded, inside the worktree's `.git` (never in the work). */
export const LOCAL_ONLY_MARKER = "forerunner-local-only.json";

const logger = log("local-only");

/**
 * The `.git` folder of a clone, never through a link (U-114, ADR 0126 item 3: a run's command can
 * put a link there, and Forerunner's note and exclude lines would go where it points); null when
 * there is none, or when it is a link or a `gitdir:` file.
 */
function gitDirOf(dir: string): string | null {
  // W1 (ADR 0127): the history of a person's own folder is kept outside it, whatever `.git` the
  // folder has of its own.
  const g = gitFolderOf(dir);
  try {
    return lstatSync(g).isDirectory() ? g : null;
  } catch {
    return null;
  }
}

/** U-114: why Forerunner writes nothing into the git of a folder whose `.git` is not its own. */
export function gitNotOwnFolderSentence(dir: string): string {
  return `The .git in ${dir} is not a folder of its own (a link, or a file naming another git folder); Forerunner writes nothing through it.`;
}

/**
 * U-114: the `info/exclude` file of `gitDir`, which Forerunner adds its lines to; refused when a
 * link is on the way (`.git/info` or `.git/info/exclude` a run's command made one), so nothing
 * goes where it points.
 */
function excludeFileOf(dir: string, gitDir: string): string {
  const file = join(gitDir, "info", "exclude");
  const at = linkOnTheWay(gitDir, file);
  if (at !== null)
    throw new ForerunnerError(
      "path_not_allowed",
      `The .git in ${dir} has a link at ${at}; Forerunner writes nothing through it.`,
    );
  return file;
}

/**
 * U-114 (ADR 0126 item 3): throws `path_not_allowed` when `dir` has a `.git` that is not a folder
 * of its own (a link, a `gitdir:` file), before any git command of Forerunner's runs there: git
 * would follow it, and so would Forerunner's own writes. No `.git` at all is no refusal.
 */
export function refuseForeignGit(dir: string): void {
  if (historyOutside(dir)) return;
  const g = join(dir, ".git");
  let st: ReturnType<typeof lstatSync>;
  try {
    st = lstatSync(g);
  } catch {
    return;
  }
  if (!st.isDirectory())
    throw new ForerunnerError("path_not_allowed", gitNotOwnFolderSentence(dir));
}

/**
 * The git folder whose `info/exclude` git reads for the work at `dir`: its `.git` folder, or for
 * a linked worktree (a `.git` file, `gitdir: <path>`) its repository's common folder, where git
 * reads `info/` for every worktree (skills-agents, W8j-skfind-gitexclude). Null with no git. Only
 * `linkedWorktree` (a run's skills copy in a person's own folder) follows a `.git` file; any other
 * `.git` that is not a folder of its own, a link included, is refused (U-114): Forerunner's task
 * folders, copies and project folders are its own clones, and a run's command can plant one.
 */
function excludeGitDirOf(dir: string, linkedWorktree = false): string | null {
  const own = gitDirOf(dir);
  // W1 (ADR 0127): a folder with its history outside is the person's: before that history is made
  // there is nothing to keep out of, and their own `.git` is never written.
  if (own || historyOutside(dir)) return own;
  const file = join(dir, ".git");
  let st: ReturnType<typeof lstatSync>;
  try {
    st = lstatSync(file);
  } catch {
    return null;
  }
  if (!linkedWorktree || !st.isFile())
    throw new ForerunnerError("path_not_allowed", gitNotOwnFolderSentence(dir));
  try {
    const m = /^gitdir:\s*(.+?)\s*$/m.exec(readFileSync(file, "utf8"));
    if (!m?.[1]) return null;
    const linked = resolve(dir, m[1]);
    const common = join(linked, "commondir");
    const dirOf = existsSync(common)
      ? resolve(linked, readFileSync(common, "utf8").trim())
      : linked;
    return statSync(dirOf).isDirectory() ? dirOf : null;
  } catch {
    return null;
  }
}

/**
 * The folders in `folders` kept out of git in the clone at `dir`, through its
 * `.git/info/exclude` (whatever `.gitignore` the project has, and without changing it): `git
 * add -A` then never stages them. Idempotent; false when the clone has no git. A linked
 * worktree's lines go in its repository's `info/exclude`, which git reads there.
 *
 * With `dropOthers` (a task's worktree), Forerunner's line for a never-pushed folder that is not
 * in `folders` any more is removed (R-exclude, leftovers7-merge): a reused task worktree kept
 * '/Local only/' after the repository started tracking a folder of that name, so new files the
 * agent wrote there were silently left out of its commit. Without it (this computer's copy,
 * where the person's own files in that folder must stay out of git) lines are only added.
 * Lines the clone's owner wrote are kept as they are.
 */
export function excludeNeverPushed(
  dir: string,
  folders: readonly string[] = NEVER_PUSHED,
  opts: { dropOthers?: boolean; linkedWorktree?: boolean } = {},
): boolean {
  const gitDir = excludeGitDirOf(dir, opts.linkedWorktree);
  if (!gitDir) return false;
  const file = excludeFileOf(dir, gitDir);
  mkdirSync(dirname(file), { recursive: true });
  const had = existsSync(file) ? readFileSync(file, "utf8") : "";
  const wanted = new Set(folders.map((f) => `/${f}/`));
  const stale = new Set(
    opts.dropOthers ? NEVER_PUSHED.map((f) => `/${f}/`).filter((l) => !wanted.has(l)) : [],
  );
  const kept = had.split(/\r?\n/).filter((l) => !stale.has(l.trim()));
  const keptText = kept.join("\n");
  if (keptText !== had) writeFileSync(file, keptText, "utf8");
  const lines = new Set(kept.map((l) => l.trim()));
  const missing = [...wanted].filter((l) => !lines.has(l));
  if (!missing.length) return true;
  const head = keptText && !keptText.endsWith("\n") ? "\n" : "";
  appendFileSync(
    file,
    `${head}# Forerunner: never committed or uploaded (Local only, a review's try).\n${missing.join("\n")}\n`,
    "utf8",
  );
  return true;
}

/** The comment above the cache lines in a clone's `.git/info/exclude`. */
export const COMMAND_CACHES_EXCLUDE_HEAD =
  "# Forerunner: caches a command leaves (tests, type checks, the OS), never committed by a task.";

/**
 * The caches a command leaves (`COMMAND_CACHE_PATTERNS`: `__pycache__/`, `*.py[cod]`,
 * `.pytest_cache/`, ...) kept out of git in a clone Forerunner commits in, through its
 * `.git/info/exclude` (live-early, W8j-lce-pycache-repo: a task's `git add -A` took the coder's
 * `tests/__pycache__/*.pyc` into both pull requests of a plan). Never the person's `.gitignore`:
 * the repository's files stay as they are, and a file the repository already tracks is still
 * committed when it changes. Idempotent (only missing lines are added, lines the clone's owner
 * wrote are kept); false when the clone has no git. For a clone or a folder Forerunner commits
 * in, never this computer's copy of a repository, which is the person's own.
 */
export function excludeCommandCaches(
  dir: string,
  opts: { linkedWorktree?: boolean } = {},
): boolean {
  const gitDir = excludeGitDirOf(dir, opts.linkedWorktree);
  if (!gitDir) return false;
  const file = excludeFileOf(dir, gitDir);
  mkdirSync(dirname(file), { recursive: true });
  const had = existsSync(file) ? readFileSync(file, "utf8") : "";
  const lines = new Set(had.split(/\r?\n/).map((l) => l.trim()));
  const missing = COMMAND_CACHE_PATTERNS.filter((l) => !lines.has(l));
  if (!missing.length) return true;
  const head = had && !had.endsWith("\n") ? "\n" : "";
  const comment = lines.has(COMMAND_CACHES_EXCLUDE_HEAD) ? "" : `${COMMAND_CACHES_EXCLUDE_HEAD}\n`;
  appendFileSync(file, `${head}${comment}${missing.join("\n")}\n`, "utf8");
  return true;
}

/**
 * Whether two names of a folder at the top of a tree name one folder on every computer Forerunner
 * runs on: equal once capitals are folded, as Windows (NTFS) and macOS (APFS by default) read a
 * name, so `local only` there is `Local only` (U-113, review of 8d3b8014). Folding both ways
 * (lower, then upper) also folds the letters that fold to an ASCII one (the Kelvin sign to "k").
 */
export function sameFolderName(a: string, b: string): boolean {
  const fold = (s: string) => s.normalize("NFC").toLowerCase().toUpperCase();
  return fold(a) === fold(b);
}

/**
 * The paths under the folders, relative and with forward slashes (`Local only/a.txt`): a path
 * whose first name is one of `folders` in any capitals (`sameFolderName`), or is that name. The
 * folders are names at the top of the tree.
 */
export function underNeverPushed(paths: readonly string[], folders = NEVER_PUSHED): string[] {
  return paths.filter((p) => {
    const slash = p.indexOf("/");
    const first = slash < 0 ? p : p.slice(0, slash);
    return folders.some((f) => sameFolderName(first, f));
  });
}

/** Why a push was refused: the branch tracks a path that never leaves this computer. */
export const NEVER_PUSHED_CAUSE = "never_pushed";

/**
 * A task's branch as a person may read it (C-59, polish-words; design §5.3, no ids): without the
 * task-id part `taskBranchName` puts first, "fr/1a2b3c4d-write-the-guide" reads
 * "write-the-guide". The stored name keeps it, so two tasks of one title keep two branches.
 */
export function branchWords(branch: string): string {
  return branch.replace(/^fr\/[0-9a-f]{8}-/i, "") || branch;
}

/** The refusal's sentence (design §5.8: what went wrong and what to do). */
export function neverPushedWords(branch: string, paths: readonly string[]): string {
  const first = paths[0] ?? LOCAL_ONLY_DIR;
  const more = paths.length > 1 ? ` and ${paths.length - 1} more` : "";
  const what = first.startsWith(`${TRY_DIR}/`)
    ? "Forerunner's own files of a review"
    : first.startsWith(`${SKILLS_DIR}/`)
      ? "Forerunner's copy of a run's skills"
      : "files of Local only, which never leave this computer";
  return `Forerunner did not upload the branch ${branchWords(branch)}: it holds "${first}"${more}, ${what}. Press Try again to redo the work without them.`;
}

/** Whether an error is the push guard's refusal (`neverPushedWords`). */
export function isNeverPushed(e: unknown): boolean {
  return (
    e instanceof ForerunnerError &&
    (e.details as { cause?: unknown } | undefined)?.cause === NEVER_PUSHED_CAUSE
  );
}

function hashOf(file: string): string {
  return createHash("sha256").update(readFileSync(file)).digest("hex");
}

/**
 * Whether `abs` is a folder of its own (U-113, review of 8d3b8014): a folder, not a link or a
 * junction (one to `lstat`), whose real path is its parent's real path with its own name. On a
 * disk that folds capitals (Windows, macOS) a link a repository tracks as `local only` answers to
 * `Local only`: `lstat` sees the link, and a folder of another name shows in its real path. The
 * person's Local only files are read from and written back to such a folder only; a folder
 * above it may be a link (macOS' /var is one), which is not a write through a link of the tree.
 */
export function plainFolder(abs: string): boolean {
  try {
    const st = lstatSync(abs);
    if (st.isSymbolicLink() || !st.isDirectory()) return false;
    return realpathSync.native(abs) === join(realpathSync.native(dirname(abs)), basename(abs));
  } catch {
    return false;
  }
}

/**
 * The regular files under `root`, by relative path with forward slashes, never through a link:
 * a link (a Windows junction is one to `lstat`) is skipped and named in `skipped`, and so is a
 * path whose real location is outside `root`. A `root` that is itself a link holds nothing.
 */
export function regularFilesUnder(root: string): { files: Map<string, string>; skipped: string[] } {
  const files = new Map<string, string>();
  const skipped: string[] = [];
  let rootReal: string;
  try {
    const st = lstatSync(root);
    if (st.isSymbolicLink() || !st.isDirectory()) {
      if (st.isSymbolicLink()) skipped.push(".");
      return { files, skipped };
    }
    rootReal = realpathSync(root);
  } catch {
    return { files, skipped };
  }
  const walk = (dir: string, prefix: string, depth: number) => {
    let names: string[];
    try {
      names = readdirSync(dir).sort();
    } catch {
      return;
    }
    for (const name of names) {
      const full = join(dir, name);
      const rel = prefix ? `${prefix}/${name}` : name;
      let st: ReturnType<typeof lstatSync>;
      try {
        st = lstatSync(full);
      } catch {
        continue;
      }
      if (st.isSymbolicLink()) {
        skipped.push(rel);
        continue;
      }
      if (st.isDirectory()) {
        if (depth < 32) walk(full, rel, depth + 1);
        continue;
      }
      if (!st.isFile()) {
        skipped.push(rel);
        continue;
      }
      try {
        // A folder swapped for a link between the listing and the read lands outside: refused.
        if (!isInside(rootReal, realpathSync(full))) {
          skipped.push(rel);
          continue;
        }
      } catch {
        continue;
      }
      files.set(rel, full);
    }
  };
  walk(root, "", 0);
  return { files, skipped };
}

/** The copy in, as the marker records it. */
interface CopyInMarker {
  /** The project's Local only folder the files came from and go back to. */
  source: string;
  taskTitle: string;
  /** `copying` until every file is in the worktree; `in` while the run may change them. */
  state: "copying" | "in";
  /** Each file's hash at the copy in (the project's version, which the worktree got). */
  files: Record<string, string>;
  at: string;
}

function markerFile(worktree: string): string | null {
  const gitDir = gitDirOf(worktree);
  return gitDir ? join(gitDir, LOCAL_ONLY_MARKER) : null;
}

function readMarker(worktree: string): CopyInMarker | null {
  const file = markerFile(worktree);
  if (!file || !existsSync(file)) return null;
  try {
    const m = JSON.parse(readFileSync(file, "utf8")) as CopyInMarker;
    return typeof m.source === "string" && m.files && typeof m.files === "object" ? m : null;
  } catch {
    return null;
  }
}

function writeMarker(worktree: string, m: CopyInMarker): void {
  const file = markerFile(worktree);
  if (!file) throw new ForerunnerError("not_found", `not a git worktree: ${worktree}`);
  // U-114: a name a run's command left at `<marker>.tmp` (a link to a file of the person's) is
  // removed, never written through; `wx` makes the file new.
  const tmp = `${file}.tmp`;
  rmSync(tmp, { recursive: true, force: true });
  writeFileSync(tmp, JSON.stringify(m), { encoding: "utf8", flag: "wx" });
  renameSync(tmp, file);
}

function dropMarker(worktree: string): void {
  const file = markerFile(worktree);
  if (file) rmSync(file, { force: true });
}

/** Whether the worktree holds a copy in that was never copied back (a crash, a kill). */
export function hasLocalOnlyCopy(worktree: string): boolean {
  return readMarker(worktree) !== null;
}

export interface LocalOnlyCopyIn {
  /** The files copied into the worktree's Local only folder. */
  files: number;
  /** Links and paths outside the folder that were not copied. */
  skipped: string[];
}

/**
 * The project's Local only folder (`source`) copied into `<worktree>/Local only` before a run,
 * with the marker written first (`copying`, then `in`). A worktree copy left from before (a run
 * that never copied back) must be recovered first (`copyLocalOnlyBack`); this replaces it. A
 * `source` that is not a folder of its own (`plainFolder`: a link, a junction, another folder's
 * name) is refused with `path_not_allowed` before anything is written, so no marker names it
 * and nothing is copied back through it (U-113, review of 8d3b8014).
 */
export function copyLocalOnlyIn(opts: {
  source: string;
  worktree: string;
  taskTitle: string;
  now: string;
}): LocalOnlyCopyIn {
  const { source, worktree } = opts;
  if (!plainFolder(source))
    throw new ForerunnerError(
      "path_not_allowed",
      `the project's Local only folder is a link or not a folder of its own; nothing copied in: ${source}`,
    );
  const dest = join(worktree, LOCAL_ONLY_DIR);
  const { files, skipped } = regularFilesUnder(source);
  for (const s of skipped)
    logger.info("Local only: a link or an outside path was not copied into the run", {
      path: `${LOCAL_ONLY_DIR}/${s}`,
    });
  const hashes: Record<string, string> = {};
  for (const [rel, abs] of files) hashes[rel] = hashOf(abs);
  const marker: CopyInMarker = {
    source,
    taskTitle: opts.taskTitle,
    state: "copying",
    files: hashes,
    at: opts.now,
  };
  writeMarker(worktree, marker);
  rmSync(dest, { recursive: true, force: true });
  mkdirSync(dest, { recursive: true });
  let copied = 0;
  for (const [rel, abs] of files) {
    const to = join(dest, ...rel.split("/"));
    mkdirSync(dirname(to), { recursive: true });
    copyFileSync(abs, to);
    // A file that changed while it was copied: the worktree has what was copied.
    hashes[rel] = hashOf(to);
    copied++;
  }
  writeMarker(worktree, { ...marker, state: "in", files: hashes });
  return { files: copied, skipped };
}

/** A file the person changed during the run: theirs stayed, the agent's is beside it. */
export interface KeptBeside {
  /** `notes.txt`, relative to the Local only folder. */
  path: string;
  /** `notes (from Write the notes).txt`, relative to the Local only folder. */
  beside: string;
}

export interface LocalOnlyCopyBack {
  /** The files written back into the project's Local only folder. */
  written: string[];
  /** The person's changes kept, with the agent's version beside each. */
  kept: KeptBeside[];
  /** Links and paths outside the folder that were not copied back. */
  skipped: string[];
  /** The task title the marker recorded (the beside names carry it). */
  taskTitle: string;
  /**
   * U-114: the sentence for the task's result when nothing was copied back because the marker
   * named another folder than the project's own Local only folder (`localOnlyRefusedSentence`).
   */
  refused?: string;
}

/** The start of the sentence a task's result carries when Local only was not copied back. */
export const LOCAL_ONLY_NOT_COPIED_BACK = "Local only was not copied back after this run";

/**
 * U-114 (ADR 0126 item 3): why a run's Local only copy was not copied back. `expected` is the
 * project's own Local only folder, null when it has none on this computer now.
 */
export function localOnlyRefusedSentence(expected: string | null): string {
  const why =
    expected === null
      ? "this project has no Local only folder on this computer now"
      : "Forerunner's note in the task's git folder names another folder than this project's Local only";
  return `${LOCAL_ONLY_NOT_COPIED_BACK}: ${why}, so nothing was written outside the task's folder and the run's changes to Local only files were not kept.`;
}

/** `<task title>` as a part of a file name on Windows and Linux: no `<>:"/\|?*`, at most 50. */
function titlePart(title: string): string {
  const cleaned = title
    // biome-ignore lint/suspicious/noControlCharactersInRegex: control characters name no file
    .replace(/[<>:"/\\|?*\u0000-\u001f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 50)
    .replace(/[.\s]+$/, "");
  return cleaned || "a task";
}

/**
 * `notes (from Write the notes).txt`, or `... 2.txt` when that name is taken. A folder holds
 * finitely many names, so the count ends (no clock: AGENTS.md keeps `Date.now` in platform).
 */
export function besideName(name: string, taskTitle: string, taken: (n: string) => boolean): string {
  const ext = extname(name);
  const stem = ext ? name.slice(0, -ext.length) : name;
  const base = `${stem} (from ${titlePart(taskTitle)})`;
  for (let i = 1; ; i++) {
    const n = `${base}${i === 1 ? "" : ` ${i}`}${ext}`;
    if (!taken(n)) return n;
  }
}

/**
 * `notes (yours).txt`, `data (yours)` for a folder, or `notes (yours 2).txt` when the name is
 * taken: the name a file or folder of the person's gets when the repository's would replace it.
 */
export function yoursName(name: string, folder: boolean, taken: (n: string) => boolean): string {
  const ext = folder ? "" : extname(name);
  const stem = ext ? name.slice(0, -ext.length) : name;
  for (let i = 1; ; i++) {
    const n = `${stem} (yours${i === 1 ? "" : ` ${i}`})${ext}`;
    if (!taken(n)) return n;
  }
}

/** A file or folder of the person's moved out of the way of the repository's. */
export interface KeptYours {
  /** Where it was, relative to the copy with forward slashes: `Local only/notes.txt`. */
  path: string;
  /** Where it is now: `Local only/notes (yours).txt`. */
  kept: string;
}

/**
 * Before a checkout of `ref` in this computer's copy of a repository (review of merged-copy,
 * ADR 0113): every file or folder of the person's under `Local only/` that a file `ref` tracks
 * would replace is renamed `<name> (yours)<ext>` first. git replaces ignored files without a
 * word, and the person's Local only files are ignored ones: a repository that started tracking
 * `Local only/notes.txt` (a collaborator's commit on GitHub) took the person's own notes.txt.
 * A path the copy's HEAD tracks is the repository's own and is left to git (a change the person
 * made to one stops the checkout). Links are moved as links, never followed. A tracked path
 * that would lead out of the copy on this computer is skipped (`treePathUnder`: a ".", ".." or
 * empty name, ".git", and on Windows a name with a backslash or a ":", which Windows reads as a
 * folder break or a drive): git refuses to check it out anyway, and the walk must never leave
 * the copy. Each name is checked to be inside the copy again right before it is looked at and
 * moved. The checkout then runs with `keepIgnored`, so anything still in the way stops it
 * instead of being lost.
 */
export async function keepLocalOnlyFromCheckout(
  git: GitOps,
  dir: string,
  ref: string,
): Promise<KeptYours[]> {
  const incoming = (await git.trackedUnder(ref, [LOCAL_ONLY_DIR])) ?? [];
  if (!incoming.length) return [];
  const own = new Set((await git.trackedUnder("HEAD", [LOCAL_ONLY_DIR])) ?? []);
  const ownUnder = (q: string) => [...own].some((p) => p.startsWith(`${q}/`));
  const wanted = (q: string) => incoming.some((p) => p === q || p.startsWith(`${q}/`));
  const kept: KeptYours[] = [];
  for (const path of incoming) {
    // A name git refuses in any checkout (".", "..", ".git", empty: a hostile remote can still
    // serve such a tree), or one that is a folder break or a drive on Windows ("..\notes.txt":
    // GitHub takes a backslash): nothing of the person's is in its way, and walking it would
    // lead out of the copy and rename a file or folder beside it.
    if (!treePathUnder(dir, path)) continue;
    const parts = path.split("/");
    for (let i = 1; i <= parts.length; i++) {
      const q = parts.slice(0, i).join("/");
      const abs = treePathUnder(dir, q);
      if (!abs) break;
      let st: ReturnType<typeof lstatSync>;
      try {
        st = lstatSync(abs);
      } catch {
        break; // nothing of the person's on the way
      }
      // The repository's own file here: git replaces it (or stops on the person's change).
      if (own.has(q)) break;
      const folder = st.isDirectory() && !st.isSymbolicLink();
      // A folder the repository's file goes into: look further down.
      if (i < parts.length && folder) continue;
      // A folder that holds files of the repository's: the checkout stops if it would lose one.
      if (folder && ownUnder(q)) break;
      const parent = parts.slice(0, i - 1).join("/");
      const name = yoursName(parts[i - 1] as string, folder, (n) => {
        const rel = parent ? `${parent}/${n}` : n;
        return wanted(rel) || existsSync(join(dir, ...rel.split("/")));
      });
      const to = parent ? `${parent}/${name}` : name;
      const toAbs = treePathUnder(dir, to);
      if (!toAbs) break;
      renameSync(abs, toAbs);
      // The folder itself out of the way (the repository tracks a file named "Local only"):
      // its new name stays out of git too.
      if (i === 1) excludeNeverPushed(dir, [to]);
      kept.push({ path: q, kept: to });
      logger.info("Local only: a file of the person's kept out of the repository's way", {
        path: q,
        kept: to,
      });
      break;
    }
  }
  return kept;
}

/**
 * After the checkout: a kept file the repository's now matches byte for byte is removed (the
 * person shared it as it was), so only real differences stay beside. Returns what is left. A
 * pair whose path would lead out of the copy (`treePathUnder`) is never compared or removed.
 */
export function dropKeptSame(dir: string, kept: readonly KeptYours[]): KeptYours[] {
  return kept.filter((k) => {
    const was = treePathUnder(dir, k.path);
    const now = treePathUnder(dir, k.kept);
    if (!was || !now) return true;
    try {
      const a = lstatSync(was);
      const b = lstatSync(now);
      if (!a.isFile() || !b.isFile() || a.size !== b.size) return true;
      if (!readFileSync(was).equals(readFileSync(now))) return true;
      rmSync(now, { force: true });
      return false;
    } catch {
      return true;
    }
  });
}

/**
 * The sentence for a repository that started tracking a folder named Local only after the copy
 * made one, while the person's own files are still in it: they stay on this computer (never
 * staged, never uploaded), and the ones the repository's would have replaced carry "(yours)".
 * `kept` names them relative to the folder (`notes (yours).txt`).
 */
export function localOnlyTakenLine(kept: readonly string[]): string {
  const head = "No Local only folder here any more: this repository now has a folder of that name.";
  if (!kept.length) return `${head} Your files in it stay on this computer.`;
  const which =
    kept.length === 1
      ? `the one named like the repository's is now ${namesText(kept)}`
      : `the ones named like the repository's are now ${namesText(kept)}`;
  return `${head} Your files in it stay on this computer; ${which}.`;
}

/**
 * The file at `rel` under `root` when every folder on the way is a real folder inside `root`
 * (no link, no junction); null when a part of the way is a link, or is not a folder.
 */
function safeTarget(root: string, rel: string): string | null {
  const parts = rel.split("/");
  let dir = root;
  let rootReal: string;
  try {
    rootReal = realpathSync(root);
  } catch {
    return null;
  }
  for (const part of parts.slice(0, -1)) {
    dir = join(dir, part);
    try {
      const st = lstatSync(dir);
      if (st.isSymbolicLink() || !st.isDirectory()) return null;
    } catch {
      // A folder the person removed during the run: made again below.
      return join(root, ...parts);
    }
  }
  try {
    if (!isInside(rootReal, realpathSync(dir))) return null;
  } catch {
    return null;
  }
  return join(root, ...parts);
}

/** The hash of a regular file at `file`, null when there is none; "link" for a link. */
function currentHash(file: string): string | null {
  try {
    const st = lstatSync(file);
    if (st.isSymbolicLink()) return "link";
    if (!st.isFile()) return "other";
    return hashOf(file);
  } catch {
    return null;
  }
}

/** Write `from` to `to` through a temporary file beside it, so a crash leaves either file whole. */
function writeWhole(from: string, to: string): void {
  mkdirSync(dirname(to), { recursive: true });
  const tmp = `${to}.forerunner-tmp`;
  copyFileSync(from, tmp);
  renameSync(tmp, to);
}

/**
 * The run's changes copied back into the project's Local only folder by the rules above, then
 * the worktree's copy and the marker removed. Null when the worktree holds no copy in. A copy
 * in that never finished (`copying`) only has its partial copy removed: no run used it.
 *
 * U-114 (ADR 0126 item 3): the marker is in the folder's `.git`, which a run's command can
 * write, so the folder it names is checked against `expectedSource`, the project's own Local only
 * folder as Forerunner finds it now (null: none). Another folder, a path through a link to the
 * same one, or none expected: nothing is written anywhere, the copy and the marker are removed,
 * and `refused` says so.
 */
export function copyLocalOnlyBack(
  worktree: string,
  expectedSource: string | null,
): LocalOnlyCopyBack | null {
  const marker = readMarker(worktree);
  if (!marker) return null;
  const local = join(worktree, LOCAL_ONLY_DIR);
  const out: LocalOnlyCopyBack = {
    written: [],
    kept: [],
    skipped: [],
    taskTitle: marker.taskTitle,
  };
  if (expectedSource === null || resolve(marker.source) !== resolve(expectedSource)) {
    logger.warn(
      "Local only: the note names another folder than the project's; nothing copied back",
      {
        expected: expectedSource !== null,
      },
    );
    out.refused = localOnlyRefusedSentence(expectedSource);
    rmSync(local, { recursive: true, force: true });
    dropMarker(worktree);
    return out;
  }
  if (marker.state === "in") {
    const { files, skipped } = regularFilesUnder(local);
    out.skipped = skipped;
    for (const s of skipped)
      logger.info("Local only: a link or an outside path was not copied back", {
        path: `${LOCAL_ONLY_DIR}/${s}`,
      });
    // U-113 (review of 8d3b8014): the project's folder itself is still a folder of its own. A
    // refresh of the copy during the run can put a link in its place (a tracked `local only` on
    // a disk that folds capitals), and safeTarget checks only the folders below it.
    const sourceOk = plainFolder(marker.source);
    if (!sourceOk)
      logger.warn("Local only: the project's folder is a link now, or gone; nothing copied back", {
        files: files.size,
      });
    for (const [rel, abs] of files) {
      const agent = hashOf(abs);
      const atCopyIn = marker.files[rel] ?? null;
      if (agent === atCopyIn) continue; // not changed in the run
      const target = sourceOk ? safeTarget(marker.source, rel) : null;
      if (!target) {
        out.skipped.push(rel);
        if (sourceOk)
          logger.info("Local only: a path through a link in the project's folder was not written", {
            path: `${LOCAL_ONLY_DIR}/${rel}`,
          });
        continue;
      }
      const person = currentHash(target);
      // Already there (a copy back a crash interrupted wrote it): nothing to do.
      if (person === agent) continue;
      try {
        if (person === atCopyIn) {
          writeWhole(abs, target);
          out.written.push(rel);
          continue;
        }
      } catch (e) {
        logger.warn("Local only: a file could not be replaced; the agent's is kept beside it", {
          path: `${LOCAL_ONLY_DIR}/${rel}`,
          error: errorMessage(e),
        });
      }
      // The person changed it (or made, removed or locked it) since the copy in: theirs stays.
      const dir = dirname(target);
      const name = besideName(basename(target), marker.taskTitle, (n) => existsSync(join(dir, n)));
      try {
        writeWhole(abs, join(dir, name));
        const relDir = rel.includes("/") ? rel.slice(0, rel.lastIndexOf("/") + 1) : "";
        out.kept.push({ path: rel, beside: `${relDir}${name}` });
      } catch (e) {
        out.skipped.push(rel);
        logger.warn("Local only: the agent's version could not be kept", {
          path: `${LOCAL_ONLY_DIR}/${rel}`,
          error: errorMessage(e),
        });
      }
    }
  }
  rmSync(local, { recursive: true, force: true });
  dropMarker(worktree);
  return out;
}

/** Up to three names in quotes, then "and N more" (design §5 rule 5). */
function namesText(names: readonly string[]): string {
  const q = names.map((n) => `"${n}"`);
  const shown = q.slice(0, 3);
  const more = q.length - shown.length;
  const list =
    shown.length <= 1
      ? (shown[0] ?? "")
      : `${shown.slice(0, -1).join(", ")} and ${shown[shown.length - 1]}`;
  return more > 0 ? `${list} and ${more} more` : list;
}

/**
 * The one sentence a task's result carries when the person changed Local only files during its
 * run (design §5: names, not paths to internals); null when nothing was kept beside.
 */
export function keptBesideSentence(back: LocalOnlyCopyBack | null): string | null {
  if (!back?.kept.length) return null;
  if (back.kept.length === 1) {
    const k = back.kept[0] as KeptBeside;
    return `You changed "${k.path}" in Local only during this run, so your version stays and the agent's is beside it as "${k.beside}".`;
  }
  return `You changed ${namesText(back.kept.map((k) => k.path))} in Local only during this run, so your versions stay and the agent's are beside them, each named "(from ${titlePart(back.taskTitle)})".`;
}

/**
 * At the daemon's start: every worktree under `worktreeRoot` that holds a copy in (the app was
 * closed or crashed during a run) is copied back by the same rules. Returns how many were.
 * `expectedFor` names the project's own Local only folder for a worktree (by its folder's name;
 * null: no task or project by that name, or no Local only folder now), and a marker that names
 * another is refused (U-114, `copyLocalOnlyBack`: the copy and the marker are removed, and a log
 * line says so). When `expectedFor` itself fails, the worktree is left as it is, for the next
 * start.
 */
export async function recoverLocalOnlyCopies(
  worktreeRoot: string,
  expectedFor: (worktreeName: string) => Promise<string | null>,
): Promise<number> {
  let names: string[];
  try {
    names = readdirSync(worktreeRoot);
  } catch {
    return 0;
  }
  let n = 0;
  for (const name of names) {
    const dir = join(worktreeRoot, name);
    try {
      if (!hasLocalOnlyCopy(dir)) continue;
      const back = copyLocalOnlyBack(dir, await expectedFor(name));
      if (back?.refused) {
        logger.warn("Local only: a run's copy not copied back at the start", {
          worktree: name,
          why: back.refused,
        });
        continue;
      }
      n++;
      logger.info("Local only: a run's copy recovered at the start", {
        worktree: name,
        written: back?.written.length ?? 0,
        keptBeside: back?.kept.length ?? 0,
      });
    } catch (e) {
      logger.warn("Local only: a run's copy not recovered", {
        worktree: name,
        error: errorMessage(e),
      });
    }
  }
  return n;
}
