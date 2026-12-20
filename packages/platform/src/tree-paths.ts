import {
  closeSync,
  constants,
  existsSync,
  fstatSync,
  ftruncateSync,
  lstatSync,
  mkdirSync,
  openSync,
  readlinkSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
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

/** The code points git's `next_hfs_char` skips, as HFS+ does in a name. */
const HFS_IGNORED = /[\u200c-\u200f\u202a-\u202e\u206a-\u206f\ufeff]/gu;

/**
 * A name git reads as its own folder on every computer: ".git" in any capitals, followed by any
 * dots and spaces (Windows drops them, so ".git." is ".git"), or Windows' short name "git~1"
 * likewise; and either of them followed by ":" and anything after it, an NTFS stream of the
 * same folder (".git::$INDEX_ALLOCATION" opens ".git" itself on Windows, CVE-2019-1352), as
 * git's own `is_ntfs_dotgit` reads it. Git refuses all of them in a checkout and in `git add`
 * on Linux and macOS too (core.protectNTFS is on everywhere), so they lead into git's folder
 * wherever a copy goes. Windows can give ".git" another short name ("git~2") when "git~1" is
 * taken; with Windows' rules the callers refuse those too. The code points an HFS+ disk ignores
 * in a name (zero width joiners, direction marks, U+FEFF; git's `is_hfs_dotgit`, CVE-2014-9390)
 * are left out first, as that disk does: ".g\u200cit" opens ".git" there. Git refuses those
 * names on macOS (core.protectHFS); Forerunner refuses them on every computer.
 */
export function isGitFolderName(name: string): boolean {
  return /^(?:\.git|git~1)[. ]*(?::.*)?$/i.test(name.replace(HFS_IGNORED, ""));
}

/** `isGitFolderName`, and with Windows' rules any short name "git~N", with a stream too. */
function gitFolderName(name: string, windows: boolean): boolean {
  return isGitFolderName(name) || (windows && /^git~\d+[. ]*(?::.*)?$/i.test(name));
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

/**
 * Why `writeFileInFolder` refused: git's folder on the way, a way out of the folder, a name
 * that is not a plain file (a named pipe, a socket or a device a run left there), or a way it
 * gave up on (`loop`: a loop of links on it, more links than the walk follows, or names on it
 * that kept changing while it was walked, as a command of the run that keeps exchanging a
 * folder with a link does).
 */
export type FolderWriteRefusal = "git" | "outside" | "special" | "loop";

export interface FolderWriteOptions {
  /** The new file's mode, less the umask (default 0o666, as `writeFileSync`). */
  mode?: number;
  /** The error a refusal throws; `rel` is the path as asked, relative to the folder. */
  refuse?: (reason: FolderWriteRefusal, rel: string) => Error;
  /**
   * Test seam: false walks by path, as on macOS and Windows; default: through `/proc/self/fd`
   * where this computer has it (Linux).
   */
  anchored?: boolean;
}

/**
 * The names left once a ".." at `root` and the names after it come back into `root` by its real
 * place (`..`, `<root's name>`, `sub` from `root` leaves `sub`), read by their text alone: they
 * are outside `root`, so nothing there is opened or followed. Null when they never come back in.
 */
function backIn(root: string, pending: readonly string[]): string[] | null {
  let at = path.dirname(root);
  for (let i = 0; i < pending.length; i++) {
    const name = pending[i] as string;
    if (name === ".") continue;
    at = name === ".." ? path.dirname(at) : path.join(at, name);
    // One name at a time, the walk is back in only through `root` itself.
    if (at === root) return pending.slice(i + 1);
  }
  return null;
}

const PROC_FD = "/proc/self/fd";
let procFd: boolean | undefined;

/** Whether a folder held open can be named as `/proc/self/fd/<n>` here (Linux). */
function canAnchor(): boolean {
  procFd ??= process.platform === "linux" && existsSync(PROC_FD);
  return procFd;
}

/** A folder of the walk: the name its entries are reached through, and its descriptor. */
interface Held {
  at: string;
  fd?: number;
}

function errno(e: unknown): string | undefined {
  return (e as NodeJS.ErrnoException | null)?.code;
}

/**
 * Writes `data` to `abs` under `root` (made or replaced, folders on the way made), where every
 * check says it lands, even while another process changes the folder (U-114 review: a command
 * of the run, left running in its container, swapped a link on the way between the work's
 * folder and `.git` while `write_file` checked and then wrote, and the write went into
 * `.git/config`). The path is walked one name at a time from `root`: a name that is git's own
 * folder (`isGitFolderName`) is refused, ".." never climbs above `root`, and a link is read
 * here and its text walked the same way (an absolute one only when it names a place in
 * `root`), never followed by the kernel. On Linux each name is opened inside the folder opened
 * before it (`/proc/self/fd/<n>/<name>`, with `O_NOFOLLOW`), so a link swapped in after a name
 * was read is not followed: the file opened is in the folder the walk holds, and its place is
 * checked once more through its own descriptor before anything is written. Elsewhere (macOS,
 * Windows) the walk goes by path, the same rules with a check and then a write: a swap between
 * them can still win there (docs/status/BLOCKERS.md, U-114). The file is opened without
 * waiting (`O_NONBLOCK`) and written only when it is a plain file: a named pipe a run left at
 * the path (`mkfifo`) is refused at once, where the open used to wait for a reader and stop the
 * daemon's whole event loop with it (U-114 review, round 2). Refused writes throw
 * `opts.refuse(reason, rel)`, and so does a way the walk gives up on (`"loop"`: too many links
 * on it, or names that kept changing under it; before the U-114 follow-up a plain `Error` with
 * code ELOOP, which the writers passed on as it was). Other failures (a file where a folder
 * goes) throw the file system's error.
 */
export function writeFileInFolder(
  root: string,
  abs: string,
  data: string | Uint8Array,
  opts: FolderWriteOptions = {},
): void {
  const refuse =
    opts.refuse ??
    ((reason: FolderWriteRefusal, p: string) =>
      new Error(
        reason === "git"
          ? gitFolderRefusal(p)
          : reason === "special"
            ? `${p} is not a plain file`
            : reason === "loop"
              ? pathLoopRefusal(p)
              : `${p} is not inside the folder it is written in`,
      ));
  const rootAbs = path.resolve(root);
  const asked = path.relative(rootAbs, path.resolve(abs));
  if (!strictlyInside(rootAbs, abs)) throw refuse("outside", asked);
  let rootReal = rootAbs;
  try {
    rootReal = realpathSync(rootAbs);
  } catch {
    // A folder not there yet: the walk's first open says so.
  }
  const windows = windowsRules(path);
  const anchored = opts.anchored ?? canAnchor();
  const held: Held[] = [];
  const enter = (at: string): Held => {
    if (!anchored) return { at };
    const fd = openSync(at, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
    return { at: `${PROC_FD}/${fd}`, fd };
  };
  const leave = (h: Held | undefined) => {
    if (h?.fd !== undefined) closeSync(h.fd);
  };
  const pending = namesOf(asked, path);
  // A name read again (it changed between two looks) and a link followed both count, so a
  // process that keeps changing the folder ends the write as a loop of links ends the kernel's;
  // each folder made on the way counts once more. The end is a refusal like the others
  // (`"loop"`), so the caller tells the run what happened (U-114 follow-up).
  let turns = 0;
  let room = MAX_LINKS + pending.length;
  const count = () => {
    if (++turns > room) throw refuse("loop", asked);
  };
  const again = (name: string) => {
    count();
    pending.unshift(name);
  };
  try {
    held.push(enter(rootReal));
    while (pending.length) {
      const name = pending.shift() as string;
      if (name === ".") continue;
      if (name === "..") {
        if (held.length === 1) {
          // Out of the folder, unless the names after it come straight back in by the folder's
          // own name (a link `../<folder>/sub` in it, as the kernel reads one from the folder's
          // real place; U-114 review, round 3): those are read by their text alone, never opened.
          const back = backIn(rootReal, pending);
          if (back === null) throw refuse("outside", asked);
          pending.splice(0, pending.length, ...back);
          continue;
        }
        leave(held.pop());
        continue;
      }
      if (gitFolderName(name, windows)) throw refuse("git", asked);
      const here = path.join((held[held.length - 1] as Held).at, name);
      const last = pending.every((n) => n === ".");
      let st: ReturnType<typeof lstatSync> | null = null;
      try {
        st = lstatSync(here);
      } catch (e) {
        if (errno(e) !== "ENOENT") throw e;
      }
      if (st?.isSymbolicLink()) {
        // A link: its text is walked here, from the folder it is in (an absolute one from
        // `root`, when it names a place there), never by the kernel.
        let text: string;
        try {
          text = readlinkSync(here);
        } catch {
          again(name);
          continue;
        }
        count();
        if (path.isAbsolute(text)) {
          const target = path.resolve(text);
          // The folder itself, or a place in it (a link to the folder by its full path leads
          // into it, as a link "." does).
          const base = [rootReal, rootAbs].find(
            (r) => path.relative(r, target) === "" || strictlyInside(r, target),
          );
          if (base === undefined) throw refuse("outside", asked);
          while (held.length > 1) leave(held.pop());
          pending.unshift(...namesOf(path.relative(base, target), path));
        } else {
          pending.unshift(...namesOf(text, path));
        }
        continue;
      }
      if (!last) {
        if (st === null) {
          try {
            mkdirSync(here);
          } catch (e) {
            if (errno(e) !== "EEXIST") throw e;
          }
          room++;
          again(name);
          continue;
        }
        if (!st.isDirectory()) {
          throw Object.assign(new Error(`${name} is not a folder, on the way to ${asked}`), {
            code: "ENOTDIR",
          });
        }
        try {
          held.push(enter(here));
        } catch (e) {
          // It changed since it was read (a link now, or gone): read it again.
          if (errno(e) !== "ENOTDIR" && errno(e) !== "ENOENT") throw e;
          again(name);
        }
        continue;
      }
      let fd: number;
      try {
        fd = openSync(
          here,
          constants.O_WRONLY |
            constants.O_CREAT |
            (constants.O_NONBLOCK ?? 0) |
            (anchored ? 0 : constants.O_TRUNC) |
            (constants.O_NOFOLLOW ?? 0),
          opts.mode ?? 0o666,
        );
      } catch (e) {
        // A named pipe nothing reads (or a socket): not waited on, refused.
        if (errno(e) === "ENXIO") throw refuse("special", asked);
        // A link now, where none was a moment ago: read it again.
        if (errno(e) !== "ELOOP") throw e;
        again(name);
        continue;
      }
      try {
        // A named pipe something reads, or a device: never written.
        if (!fstatSync(fd).isFile()) throw refuse("special", asked);
        if (anchored) {
          // Where the opened file is, read from its own descriptor: inside the folder, in no
          // git folder. Nothing is cut or written before this says so.
          const real = readlinkSync(`${PROC_FD}/${fd}`);
          if (!strictlyInside(rootReal, real)) throw refuse("outside", asked);
          if (namesOf(path.relative(rootReal, real), path).some((n) => gitFolderName(n, windows)))
            throw refuse("git", asked);
          ftruncateSync(fd, 0);
        }
        writeFileSync(fd, data);
      } finally {
        closeSync(fd);
      }
      return;
    }
    throw refuse("outside", asked);
  } finally {
    while (held.length) leave(held.pop());
  }
}

/**
 * What a run is told when `writeFileInFolder` gave up on the way to `p` (`refuse("loop")`): the
 * folders on it kept changing while it wrote, or its links loop. "Forerunner did not write
 * `sub/config`: the folders on the way to it kept changing while it was being written, or the
 * links on the way lead round in a loop. Stop any command that keeps changing them, or write
 * the file by a path without links, then try again." No file was opened for writing (a folder
 * the walk made on the way stays).
 */
export function pathLoopRefusal(p: string): string {
  return `Forerunner did not write ${codeSpan(p)}: the folders on the way to it kept changing while it was being written, or the links on the way lead round in a loop. Stop any command that keeps changing them, or write the file by a path without links, then try again.`;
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
