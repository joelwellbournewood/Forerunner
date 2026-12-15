import { lstatSync } from "node:fs";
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
 * One name of a tree path that cannot stay a name under the folder: empty, "." or "..", ".git"
 * in any capitals (git's own folder, which git refuses in any checkout), and with Windows' rules
 * any name Windows cannot hold (a backslash, which Windows reads as a folder break; ":", a
 * drive or a stream; a trailing dot or space, which Windows drops, so ".git." is ".git") and
 * the short name "git~1" Windows can give ".git".
 */
function nameLeavesItsFolder(name: string, windows: boolean): boolean {
  if (name === "" || name === "." || name === "..") return true;
  if (name.toLowerCase() === ".git") return true;
  if (windows && (windowsCannotName(name) || /^git~\d+$/i.test(name))) return true;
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
