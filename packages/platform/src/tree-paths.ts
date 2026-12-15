import { lstatSync, readlinkSync, realpathSync } from "node:fs";
import path from "node:path";
import { windowsCannotName } from "./windows-names.ts";

/**
 * Where a path from a repository's tree may be written on this computer. A tree is data from
 * whoever can push to the repository, or from any server that serves it: its names can hold
 * "..", ".", ".git", a backslash or a ":" (GitHub refuses ".." and ".git" on a push, but takes a
 * backslash), and its links can point anywhere. Git checks every name before it writes a file
 * and never writes through a link it checked out; Forerunner's own writes into a copy of a
 * repository (a doc, a marker, a file a branch carries, a file of the person's moved out of the
 * way) check the same here, right before the file system is touched, so no tree can make the
 * app write, rename or remove anything outside the folder it belongs to. No process here.
 */

/** The path rules of a computer: node's own (`path`), or `path.win32` / `path.posix` in a test. */
export type PathRules = path.PlatformPath;

/** Windows' rules apply (a backslash and ":" lead elsewhere there). */
function windowsRules(rules: PathRules): boolean {
  return rules.sep === "\\";
}

/**
 * A name git reads as its own folder on every computer: ".git" in any capitals, followed by any
 * dots and spaces (Windows drops them, so ".git." is ".git"), or Windows' short name "git~1"
 * likewise. Git refuses all of them in a checkout and in `git add` on Linux and macOS too
 * (core.protectNTFS is on everywhere), so they lead into git's folder wherever a copy goes.
 * Windows can give ".git" another short name ("git~2") when "git~1" is taken; with Windows'
 * rules the callers refuse those too.
 */
export function isGitFolderName(name: string): boolean {
  return /^(?:\.git|git~1)[. ]*$/i.test(name);
}

/** `isGitFolderName`, and with Windows' rules any short name "git~N". */
function gitFolderName(name: string, windows: boolean): boolean {
  return isGitFolderName(name) || (windows && /^git~\d+$/i.test(name));
}

/**
 * One name of a tree path that cannot stay a name under the folder: empty, "." or "..", git's
 * own folder (`isGitFolderName`, which git refuses in any checkout), and with Windows' rules any
 * name Windows cannot hold (a backslash, which Windows reads as a folder break; ":", a drive or
 * a stream; a trailing dot or space, which Windows drops) and any short name "git~N".
 */
function nameLeavesItsFolder(name: string, windows: boolean): boolean {
  if (name === "" || name === "." || name === "..") return true;
  if (gitFolderName(name, windows)) return true;
  if (windows && windowsCannotName(name)) return true;
  return false;
}

/**
 * True when `child` is strictly inside `parent` under `rules` once both are resolved: not
 * `parent` itself, not above it, not on another drive. Capitals are folded with Windows' rules.
 */
export function strictlyInside(parent: string, child: string, rules: PathRules = path): boolean {
  let rel = rules.relative(rules.resolve(parent), rules.resolve(child));
  if (windowsRules(rules)) rel = rel.toLowerCase();
  if (rel === "" || rel === ".." || rules.isAbsolute(rel)) return false;
  return !rel.startsWith(`..${rules.sep}`);
}

/**
 * Where `treePath` (a path of a repository's tree, names between "/" as git lists them) lands
 * under `dir` with `rules`; null when it would land anywhere else: a name `nameLeavesItsFolder`
 * refuses, or a joined path that is not strictly inside `dir` once resolved. On Linux and macOS
 * a backslash or a ":" is an ordinary character of a name, as git there keeps it.
 */
export function treePathUnder(
  dir: string,
  treePath: string,
  rules: PathRules = path,
): string | null {
  const windows = windowsRules(rules);
  const names = treePath.split("/");
  if (names.some((n) => nameLeavesItsFolder(n, windows))) return null;
  const abs = rules.join(dir, ...names);
  return strictlyInside(dir, abs, rules) ? abs : null;
}

/**
 * The first name on the way from `dir` down to `abs` that a write cannot go through, relative to
 * `dir` with "/"; null when there is none. That is a link (a Windows junction is one to
 * `lstat`): a write, a rename or a removal through it would land wherever it points, and git
 * never writes beyond a link it checked out, nor does Forerunner. Above `abs` it is also a name
 * that is not a folder (a file where a folder goes, as Git for Windows checks out a link without
 * the right to make one). `abs` itself counts as on the way. Names that do not exist yet end the
 * walk: what makes them makes real folders. `abs` not strictly inside `dir` is refused as a
 * whole ("." is returned).
 */
export function linkOnTheWay(dir: string, abs: string): string | null {
  if (!strictlyInside(dir, abs)) return ".";
  const names = path.relative(path.resolve(dir), path.resolve(abs)).split(path.sep);
  let at = path.resolve(dir);
  for (let i = 0; i < names.length; i++) {
    at = path.join(at, names[i] as string);
    let st: ReturnType<typeof lstatSync>;
    try {
      st = lstatSync(at);
    } catch {
      return null;
    }
    if (st.isSymbolicLink() || (i < names.length - 1 && !st.isDirectory()))
      return names.slice(0, i + 1).join("/");
  }
  return null;
}

/**
 * Where a file of a repository's tree may be written (made, replaced or removed) under `dir`:
 * `treePathUnder`, and nothing on the way a write cannot go through (`linkOnTheWay`). Null when
 * either refuses; the caller leaves that file out and says so (`notWrittenSentence`).
 */
export function writableTreePath(dir: string, treePath: string): string | null {
  const abs = treePathUnder(dir, treePath);
  return abs && linkOnTheWay(dir, abs) === null ? abs : null;
}

/** The names of a relative path: "/" and "\\" with Windows' rules, "/" otherwise. */
function namesOf(rel: string, rules: PathRules): string[] {
  return rel.split(windowsRules(rules) ? /[\\/]+/ : "/").filter((n) => n !== "");
}

/** Longest chain of links `whereAWriteLands` follows (the kernel's own limit). */
const MAX_LINKS = 40;

/**
 * Where a write to `abs` lands on this computer: every link on the way followed (a dangling one
 * by its text, as the write would make its target), ".." taken where the walk stands, as the
 * file system takes it. Null after `MAX_LINKS` links (a loop): nothing can be written there.
 */
function whereAWriteLands(abs: string): string | null {
  const windows = windowsRules(path);
  const split = (p: string) => p.split(windows ? /[\\/]+/ : "/").filter((n) => n !== "");
  const start = path.resolve(abs);
  let at = path.parse(start).root;
  const pending = split(start.slice(at.length));
  let links = 0;
  while (pending.length) {
    const name = pending.shift() as string;
    if (name === ".") continue;
    if (name === "..") {
      at = path.dirname(at);
      continue;
    }
    const next = path.join(at, name);
    let link = false;
    try {
      link = lstatSync(next).isSymbolicLink();
    } catch {
      return path.join(next, ...pending);
    }
    if (!link) {
      at = next;
      continue;
    }
    if (++links > MAX_LINKS) return null;
    let text: string;
    try {
      text = readlinkSync(next);
    } catch {
      return null;
    }
    if (path.isAbsolute(text)) at = path.parse(path.resolve(text)).root;
    const root = path.isAbsolute(text) ? path.parse(text).root : "";
    pending.unshift(...split(text.slice(root.length)));
  }
  return at;
}

/**
 * True when a write to `abs` would land in a git folder under `root`: a name between them is
 * git's own folder (`isGitFolderName`; with Windows' rules any "git~N" too), in `abs` as
 * written with ".." resolved, or, on this computer (`rules` is `path`), once the links on the
 * way are followed (a dangling one by its text). A chain of links too long to follow counts as
 * in. A run writes the files of its work, never its folder's git: a config, a hook or a marker
 * there runs or writes as the person at Forerunner's next git command in the folder, outside
 * every sandbox (U-114). Reading the folder's git stays the caller's to allow.
 */
export function inGitFolder(root: string, abs: string, rules: PathRules = path): boolean {
  const windows = windowsRules(rules);
  const named = (rel: string) => namesOf(rel, rules).some((n) => gitFolderName(n, windows));
  if (named(rules.relative(rules.resolve(root), rules.resolve(abs)))) return true;
  if (rules !== path) return false;
  const lands = whereAWriteLands(abs);
  if (lands === null) return true;
  let realRoot: string;
  try {
    realRoot = realpathSync(root);
  } catch {
    realRoot = path.resolve(root);
  }
  return named(path.relative(realRoot, lands));
}

/** The words every `gitFolderRefusal` opens with (`isGitFolderRefusal` reads them). */
const GIT_FOLDER_READ_ONLY = "A git folder (.git) is read-only for a run";

/**
 * What a run is told when it asks to write into a git folder (`inGitFolder`), so the next step
 * writes the work's files instead: "A git folder (.git) is read-only for a run: nothing was
 * written to `.git/config`. Write the work's own files instead; git status, git diff and git
 * log still read it." The words come before the path, so a reason cut to its first 200
 * characters (the audit row's) still says it.
 */
export function gitFolderRefusal(p: string): string {
  return `${GIT_FOLDER_READ_ONLY}: nothing was written to ${codeSpan(p)}. Write the work's own files instead; git status, git diff and git log still read it.`;
}

/**
 * Whether a hook's refusal reason (with or without its "path_not_allowed: " code) is a
 * `gitFolderRefusal`, so the person's line says why it was refused ("git's own files are
 * read-only for a task"), not "outside the project's folder".
 */
export function isGitFolderRefusal(reason: string | null | undefined): boolean {
  return (reason ?? "").replace(/^[a-z_]+: /, "").startsWith(GIT_FOLDER_READ_ONLY);
}

/** `text` as a markdown code span, whatever backticks it holds. */
function codeSpan(text: string): string {
  const runs = text.match(/`+/g) ?? [];
  const fence = "`".repeat(Math.max(0, ...runs.map((r) => r.length)) + 1);
  const pad = text.startsWith("`") || text.endsWith("`") ? " " : "";
  return `${fence}${pad}${text}${pad}${fence}`;
}

/**
 * The sentence for the files of a tree a writer left out (`writableTreePath` refused them), as
 * markdown for a pull request or its comment: at most five names, each as code, so a name can
 * carry no link or formatting. "Not written: `a/../../x.txt` and `notes/x.md`. Forerunner writes
 * no file outside the repository's folder, into its .git folder, through a link, or where the
 * repository has a file in place of a folder." The last reason is `linkOnTheWay`'s plain file
 * above the path (a tree's file `docs` where a doc goes into `docs/`; review of 8d3b8014).
 */
export function notWrittenSentence(paths: readonly string[]): string {
  const shown = paths.slice(0, 5).map(codeSpan);
  const more = paths.length - shown.length;
  const list =
    more > 0
      ? `${shown.join(", ")} and ${more} more`
      : shown.length <= 1
        ? (shown[0] ?? "")
        : `${shown.slice(0, -1).join(", ")} and ${shown[shown.length - 1]}`;
  return `Not written: ${list}. Forerunner writes no file outside the repository's folder, into its .git folder, through a link, or where the repository has a file in place of a folder.`;
}
