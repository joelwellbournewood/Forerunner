import { lstat, readFile, readlink, realpath, stat } from "node:fs/promises";
import {
  dirname,
  type FolderWriteRefusal,
  ForerunnerError,
  fromPosix,
  inGitFolder,
  isAbsolute,
  isInside,
  join,
  normalizeNewlines,
  relative,
  resolve,
  toPosix,
  writeFileInFolder,
} from "@forerunner/platform";

/**
 * Path containment shared by every sandbox adapter: a relative path from a tool or a caller
 * must stay inside the worktree.
 *
 * Two checks exist because the host-side file helpers of the container and process sandboxes
 * operate on a directory that model-controlled code can change at the same time:
 *
 * - `containPath` is lexical: absolute paths, drive letters, UNC prefixes and any ".." that
 *   climbs out are refused with `path_not_allowed`. It is enough for a cwd that is resolved
 *   inside the container's own mount namespace and for the in-memory fake.
 * - `containPathReal` additionally walks the path on disk and refuses any symlink (or junction
 *   on Windows) that leaves the real worktree root, so a `ln -s /home/user link` planted by a
 *   sandboxed command or committed in a cloned repository cannot turn `readFile("link/x")`
 *   or `writeFile("link/x")` into host access. Every host-side read, write and exists check
 *   goes through it.
 */
export interface ContainedPath {
  /** Absolute host path. After `containPathReal` this is the real (symlink-resolved) path. */
  host: string;
  /** Forward-slash path relative to the worktree ("" for the root). */
  rel: string;
}

/** Longest chain of symlinks followed before the walk gives up (matches the kernel's limit). */
const MAX_SYMLINK_DEPTH = 40;

export function containPath(worktree: string, relPath: string): ContainedPath {
  const raw = relPath ?? "";
  if (raw.includes("\0")) throw refuse(raw, "contains NUL");
  const native = fromPosix(raw);
  if (isAbsolute(native) || /^[A-Za-z]:/.test(raw) || /^[\\/]{2}/.test(raw)) {
    throw refuse(raw, "absolute paths are not allowed; use a path relative to the worktree");
  }
  const root = resolve(worktree);
  const host = resolve(join(root, native));
  if (!isInside(root, host)) throw refuse(raw, "escapes the worktree");
  const rel = toPosix(relative(root, host));
  return { host, rel: rel === "." ? "" : rel };
}

/**
 * Lexical containment followed by a symlink-aware walk on disk. The returned `host` is the
 * real path to use for I/O: every existing component has been checked with `lstat`, every
 * symlink resolved and re-checked against the real worktree root, and the walk stops at the
 * first component that does not exist yet (nothing below it can be a link). A dangling link
 * is resolved lexically against its own directory and checked the same way, so a write
 * through it cannot land outside either.
 */
export async function containPathReal(worktree: string, relPath: string): Promise<ContainedPath> {
  const lex = containPath(worktree, relPath);
  const root = resolve(worktree);
  let realRoot: string;
  try {
    realRoot = await realpath(root);
  } catch (e) {
    throw new ForerunnerError("not_found", `worktree does not exist: ${root}`, { cause: e });
  }
  const parts = lex.rel === "" ? [] : lex.rel.split("/");
  const host = await walk(realRoot, realRoot, parts, relPath, 0);
  return { host, rel: lex.rel };
}

async function walk(
  realRoot: string,
  start: string,
  parts: string[],
  raw: string,
  depth: number,
): Promise<string> {
  let cur = start;
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i] ?? "";
    const next = join(cur, part);
    const st = await lstat(next).catch(() => null);
    if (!st) {
      // Nothing beyond this point exists, so nothing beyond it can be a link.
      return join(next, ...parts.slice(i + 1));
    }
    if (!st.isSymbolicLink()) {
      cur = next;
      continue;
    }
    if (depth >= MAX_SYMLINK_DEPTH) throw refuse(raw, "too many levels of symbolic links");
    const sofar = parts.slice(0, i + 1).join("/");
    let target = await realpath(next).catch(() => null);
    if (target === null) {
      // Dangling link: resolve its text against its own directory, then walk that lexically
      // contained path from the root so links inside it are checked too.
      const text = await readlink(next).catch(() => null);
      if (text === null) throw refuse(raw, `symlink ${sofar} cannot be read`);
      const lexical = resolve(dirname(next), fromPosix(text));
      if (!isInside(realRoot, lexical)) throw refuse(raw, `symlink ${sofar} leaves the worktree`);
      const relParts = toPosix(relative(realRoot, lexical));
      target = await walk(
        realRoot,
        realRoot,
        relParts === "" ? [] : relParts.split("/"),
        raw,
        depth + 1,
      );
    }
    if (!isInside(realRoot, target)) throw refuse(raw, `symlink ${sofar} leaves the worktree`);
    cur = target;
  }
  return cur;
}

/** Read a text file inside the worktree (symlink-aware containment). */
export async function readWorktreeFile(worktree: string, relPath: string): Promise<string> {
  const { host } = await containPathReal(worktree, relPath);
  try {
    return await readFile(host, "utf8");
  } catch (e) {
    throw new ForerunnerError("not_found", `file not found in worktree: ${relPath}`, { cause: e });
  }
}

/**
 * Refuses a write to `relPath` that lands in a git folder of `worktree` (`inGitFolder`: git's
 * folder in any spelling git reads as it, ".." resolved, through a link). U-114: the host-side
 * writer is steered by what a run left (a try's sample goes under `.forerunner-try`, which a run
 * can make a link to `.git`), and git reads its folder on this computer at Forerunner's next
 * command there.
 */
export function refuseGitFolderWrite(worktree: string, relPath: string): void {
  if (inGitFolder(worktree, containPath(worktree, relPath).host)) {
    throw refuse(relPath, "inside a git folder, which is read-only for a run");
  }
}

/** Why `writeWorktreeFile`'s walk refused, in the words of `refuse` (`sandbox path refused (...)`). */
const WRITE_REFUSED: Record<FolderWriteRefusal, string> = {
  git: "inside a git folder, which is read-only for a run",
  special: "not a plain file: a named pipe, a socket or a device",
  // U-114 follow-up: the walk gave up (a loop of links, or folders that kept changing under it);
  // a plain error before, passed on as it was.
  loop: "the folders on the way to it kept changing while it was being written, or the links on the way lead round in a loop; nothing was written",
  outside: "escapes the worktree",
};

/**
 * Write a text file inside the worktree with LF endings, creating parents. Checked first
 * (`containPathReal`, `refuseGitFolderWrite`), then written by `writeFileInFolder`, which walks
 * the path one name at a time and reads each link itself: on Linux it holds each folder on the
 * way open, so a link planted between the checks and the write cannot carry it out of the
 * worktree or into a git folder (U-114 review); elsewhere it is the same walk by path, with
 * O_NOFOLLOW on the file where the OS has it (macOS). Never into a git folder (U-114), and only
 * into a plain file: a named pipe a run left at the path (the try's driver goes to a fixed one)
 * is refused at once, where the write used to wait for a reader with the daemon's whole event
 * loop (U-114 review, round 2). A way the walk gives up on (a loop of links, or folders on it
 * that kept changing while it wrote) is refused too, "sandbox path refused (the folders on the
 * way to it kept changing ...)", where it was the walk's plain error before (U-114 follow-up).
 */
export async function writeWorktreeFile(
  worktree: string,
  relPath: string,
  content: string,
): Promise<void> {
  await containPathReal(worktree, relPath);
  refuseGitFolderWrite(worktree, relPath);
  writeFileInFolder(
    resolve(worktree),
    containPath(worktree, relPath).host,
    normalizeNewlines(content),
    {
      mode: 0o644,
      refuse: (reason) => refuse(relPath, WRITE_REFUSED[reason]),
    },
  );
}

/** True when the path exists inside the worktree; throws `path_not_allowed` for escapes. */
export async function worktreeFileExists(worktree: string, relPath: string): Promise<boolean> {
  const { host } = await containPathReal(worktree, relPath);
  return (await stat(host).catch(() => null)) !== null;
}

function refuse(p: string, why: string): ForerunnerError {
  return new ForerunnerError("path_not_allowed", `sandbox path refused (${why}): ${p}`, {
    details: { path: p },
  });
}
