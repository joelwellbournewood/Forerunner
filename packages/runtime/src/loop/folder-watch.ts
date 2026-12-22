import { existsSync, lstatSync, readdirSync, type Stats } from "node:fs";
import { chmod, lstat, mkdir, readFile, realpath, rm, unlink, writeFile } from "node:fs/promises";
import { type FolderWrites, folderWritesLines } from "@forerunner/critic";
import {
  dirname,
  errorMessage,
  gitRunEnv,
  hasGitFolder,
  isInside,
  join,
  log,
  type RunOptions,
  type RunResult,
  run,
} from "@forerunner/platform";

/**
 * Keeps the task's folder as the work left it while the review runs the project's checks in it
 * (C-3; U-104 part A, F24). `cargo test` writes Cargo.lock, `go test` can rewrite go.mod, and a
 * test can regenerate the project's own files: in the owner's kite club project the generator's
 * test rewrote kite/events.js and nine calendar files while another test read them, and the
 * wrong time planted in a committed file was overwritten by every run. Around each check the
 * watch measures what the run wrote and puts the work back:
 *
 * - files of the work whose content the run changed (or deleted) are put back from the copy
 *   kept before the run, so the critic reads the committed work, never the run's output;
 * - files rewritten with the same bytes are told apart from changed ones (git status cannot:
 *   it misses a same-content rewrite, so git is used only to leave out ignored paths);
 * - new files are removed when proven new (a build's output is left in place);
 * - a file the first look at the folder could not see (past its 5000 files, deeper than six
 *   folders, a dot path, a git-ignored path) is never removed: the old look deleted a person's
 *   file once a check's deletion pulled it into the look after the run;
 * - links are never followed (the fixup of U-104 part A): the look takes no link for a file and
 *   walks into no linked folder, nothing is removed or written through a link, and a file or
 *   folder of the work the run replaced with a link gets the link removed and the work written
 *   back in its place. A check is the agent's code; in the container it runs confined, but the
 *   watch puts the work back on the person's computer, so a link the check made must never
 *   choose what the watch deletes or writes (a link "loop -> ." once had the watch delete the
 *   committed work, and a link to a file outside had it write the work's bytes there).
 *
 * At most two git subprocesses per check: one listing the ignored paths before the run, one
 * asking about the new files after it (only when there are new files).
 */

/** How many files of the work the look at the folder takes in. */
export const WATCHED_FILES = 5000;
/** How many folders deep it looks. */
const WATCHED_DEPTH = 6;
/** A file larger than this is not kept (a change to it is told, not put back). */
const KEPT_FILE_BYTES = 1024 * 1024;
/** All the kept copies of one review together. */
const KEPT_TOTAL_BYTES = 64 * 1024 * 1024;
/** What the note says when the first look stopped at `WATCHED_FILES` and the run wrote files. */
export const UNWATCHED_NOTE = `the project has more than ${WATCHED_FILES} files, so the review did not look for new files the run made; any are left in place`;
/** What a test run may rewrite at the folder's root: put back, told, but not the run's finding. */
const TOOLCHAIN_FILES = new Set(["go.mod", "go.sum", "Cargo.lock", "Cargo.toml"]);
/** Files read at once while the copy is kept. */
const READ_BATCH = 64;

type GitRun = (argv: readonly string[], opts: RunOptions) => Promise<RunResult>;
/**
 * The folder's git config is the task's to write: a `core.fsmonitor` command named there would
 * run on this computer at every look git takes at the work tree (U-108 round 2).
 * `diff.ignoreSubmodules=all` (U-114, ADR 0126 item 2) changes nothing for the watch's
 * `ls-files` and `check-ignore` today: neither looks into a repository the run made inside the
 * folder (`folder-git-fsmonitor.test.ts`). It is there so that a `status` or `diff` added here
 * later does not either, as Forerunner's other git in the folder does not.
 */
const NO_FOLDER_MONITOR = [
  "-c",
  "core.fsmonitor=false",
  "-c",
  "diff.ignoreSubmodules=all",
] as const;

export interface HoldOptions {
  /** Who wrote, in the note's words. Default "the test run". */
  subject?: string;
  /** Remove the files the run created (a test run's output). A build's are left. Default true. */
  removeCreated?: boolean;
}

export interface Released {
  /** What the run wrote of the work, the toolchain's own files left out; undefined when nothing. */
  wrote?: FolderWrites;
  /** The note for the check's output, every file named or counted; null when nothing. */
  note: string | null;
}

export interface HeldFolder {
  /** Puts the work back and says what the run wrote. */
  release(): Promise<Released>;
}

interface Seen {
  /** size:mtime, to tell a file the run did not touch at once. */
  sig: string;
  mode: number;
}

/** What one look at the folder saw. */
interface Look {
  /** The files of the work it took in. */
  files: Map<string, Seen>;
  /** The paths it met but did not take (unreadable, a link, not a regular file, ignored). */
  met: Set<string>;
  /** It stopped at `WATCHED_FILES`. */
  truncated: boolean;
}

/** The ignored paths git lists: files, and folders ending with "/". */
interface Ignored {
  files: Set<string>;
  dirs: string[];
}

/**
 * One watch per review: the copies of the files are kept across its checks (read once, again
 * only when a file changed), so the second check of a review reads almost nothing.
 */
export class FolderWatch {
  private readonly kept = new Map<string, { sig: string; bytes: Buffer }>();
  private keptBytes = 0;
  private readonly logger = log("loop:folder-watch");

  constructor(
    readonly root: string,
    private readonly git: GitRun = run,
  ) {}

  async hold(opts: HoldOptions = {}): Promise<HeldFolder> {
    const root = this.root;
    const ignored = await this.ignoredPaths();
    const before = look(root, ignored, WATCHED_FILES);
    await this.keep(before.files);
    return {
      release: () => this.release(before, ignored, opts),
    };
  }

  private async release(
    before: Look,
    ignored: Ignored | null,
    opts: HoldOptions,
  ): Promise<Released> {
    const root = this.root;
    const changed: string[] = [];
    const sameContent: string[] = [];
    const deleted: string[] = [];
    const notPutBack: string[] = [];
    const folders = new Map<string, FolderState>();
    for (const [f, was] of before.files) {
      const abs = abspath(root, f);
      const copy = this.kept.get(f);
      const kept = copy && copy.sig === was.sig ? copy.bytes : null;
      // A folder of the path the run replaced: by a link (removed, the folder made again) or by
      // a file (told, never removed).
      const folder = await this.foldersOf(f, folders);
      if (folder === "unreadable") continue; // not to be read: nothing to tell
      if (folder === "blocked") {
        changed.push(f);
        deleted.push(f);
        notPutBack.push(f);
        continue;
      }
      const now = await entryOf(abs);
      if (now === "unreadable") continue; // there, but not to be read: nothing to tell
      if (now !== "gone" && now.isFile() && sigOf(now) === was.sig) continue;
      if (now !== "gone" && !now.isFile() && !now.isSymbolicLink()) {
        // A folder (or another kind of entry) where the file was: told, never removed.
        changed.push(f);
        notPutBack.push(f);
        continue;
      }
      if (now === "gone") {
        changed.push(f);
        deleted.push(f);
        if (!kept || !(await this.putBack(f, kept, was.mode))) notPutBack.push(f);
        continue;
      }
      if (now.isSymbolicLink()) {
        // The file replaced by a link: the link goes, the work's file comes back in its place.
        changed.push(f);
        if (!kept || !(await this.putBack(f, kept, was.mode))) notPutBack.push(f);
        continue;
      }
      if (!kept) {
        // Too large to keep: changed, and told so, never guessed.
        changed.push(f);
        notPutBack.push(f);
        continue;
      }
      let current: Buffer | null = null;
      try {
        current = now.size === kept.length ? await readFile(abs) : null;
      } catch {
        current = null;
      }
      if (current?.equals(kept)) {
        sameContent.push(f);
        this.kept.set(f, { sig: sigOf(now), bytes: kept });
        continue;
      }
      changed.push(f);
      if (!(await this.putBack(f, kept, was.mode))) notPutBack.push(f);
    }

    // New files: only when the first look saw the whole folder, so a file it never reached is
    // never taken for one the run wrote.
    const created: string[] = [];
    const leftInPlace: string[] = [];
    if (!before.truncated) {
      const after = look(root, ignored, WATCHED_FILES, before.files);
      // A path the first look met but did not take (a link, a file it could not read) is no new
      // file either.
      const fresh = await this.notIgnored(
        [...after.files.keys()].filter((f) => !before.files.has(f) && !before.met.has(f)),
      );
      const realRoot = await realpath(root).catch(() => null);
      for (const f of fresh) {
        created.push(f);
        if (opts.removeCreated === false) {
          leftInPlace.push(f);
          continue;
        }
        const abs = abspath(root, f);
        try {
          // Only a file of its own, in a folder of the project (never one reached by a link).
          const st = await lstat(abs);
          const inside = realRoot !== null && isInside(realRoot, await realpath(dirname(abs)));
          if (!st.isFile() || !inside) {
            leftInPlace.push(f);
            continue;
          }
          await rm(abs, { force: true });
          if (existsSync(abs)) leftInPlace.push(f);
        } catch {
          // a file the sandbox's user owns: named, not removed
          leftInPlace.push(f);
        }
      }
    }

    const all: FolderWrites = sorted({
      changed,
      sameContent,
      created,
      deleted,
      notPutBack,
      leftInPlace,
    });
    // The note tells everything but a toolchain file's same-content rewrite; the finding's lists
    // leave the toolchain's files out (a test run that rewrites go.mod is no test's fault).
    const toolchain = (f: string) => TOOLCHAIN_FILES.has(f);
    const told = filterWrites(all, (f, list) => !(list === "sameContent" && toolchain(f)));
    const lines = folderWritesLines(told, opts.subject ?? "the test run");
    // Said only with a run that wrote into the project: a run that wrote nothing the review saw
    // gets no sentence about files at all (the fixup of U-104 part A: every check of a large
    // project said "new files the run wrote were not removed", also when it wrote none).
    if (before.truncated && lines.length) lines.push(UNWATCHED_NOTE);
    const work = filterWrites(all, (f) => !toolchain(f));
    const wroteSomething = work.changed.length || work.sameContent.length || work.created.length;
    return {
      ...(wroteSomething ? { wrote: work } : {}),
      note: lines.length ? lines.join("\n") : null,
    };
  }

  /**
   * The folders `rel` lies in, from the root down: "ok" when each is a folder of its own or
   * missing (writing the file back makes it). A folder the run replaced with a link loses the
   * link (the link only, never what it points at), so the work is written back in a folder of
   * its own; one replaced with a file is "blocked" (told, never removed); "unreadable" when the
   * folder cannot be looked at (nothing to tell).
   */
  private async foldersOf(rel: string, seen: Map<string, FolderState>): Promise<FolderState> {
    const parts = rel.split("/").slice(0, -1);
    for (let i = 1; i <= parts.length; i++) {
      const folder = parts.slice(0, i).join("/");
      let state = seen.get(folder);
      if (!state) {
        const abs = abspath(this.root, folder);
        const e = await entryOf(abs);
        if (e === "gone") state = "missing";
        else if (e === "unreadable") state = "unreadable";
        else if (e.isDirectory()) state = "ok";
        else if (e.isSymbolicLink()) {
          try {
            await unlink(abs);
            state = "missing";
          } catch (err) {
            this.logger.warn("a link the check put in place of a folder could not be removed", {
              folder,
              error: errorMessage(err),
            });
            state = "blocked";
          }
        } else state = "blocked";
        seen.set(folder, state);
      }
      if (state === "blocked" || state === "unreadable") return state;
      // Below a missing folder every folder is missing too: writing the file back makes them.
      if (state === "missing") return "ok";
    }
    return "ok";
  }

  /**
   * Writes a file back as it was; false when it could not be. Never through a link: a link the
   * run left at the path is removed first and the file is written in its place, and the mode is
   * set only on the file written.
   */
  private async putBack(f: string, bytes: Buffer, mode: number): Promise<boolean> {
    const abs = abspath(this.root, f);
    try {
      await mkdir(dirname(abs), { recursive: true });
      let there = await entryOf(abs);
      if (there !== "gone" && there !== "unreadable" && there.isSymbolicLink()) {
        await unlink(abs);
        there = "gone";
      }
      if (there === "unreadable" || (there !== "gone" && !there.isFile())) return false;
      try {
        // "wx" when nothing is there: it never follows a link made in the meantime.
        await writeFile(abs, bytes, { flag: there === "gone" ? "wx" : "w" });
      } catch (e) {
        // A file the container's user now owns: replaced (the folder is the person's).
        if (!/EACCES|EPERM/.test(errorMessage(e))) throw e;
        await unlink(abs);
        await writeFile(abs, bytes, { flag: "wx" });
      }
      const now = await lstat(abs);
      if (!now.isFile()) return false;
      await chmod(abs, mode & 0o7777).catch(() => undefined);
      this.kept.set(f, { sig: sigOf(await lstat(abs)), bytes });
      return true;
    } catch (e) {
      this.logger.warn("a file the check changed could not be put back", {
        file: f,
        error: errorMessage(e),
      });
      return false;
    }
  }

  /** Keeps a copy of each file of the work not kept yet (or changed since), within the caps. */
  private async keep(files: Map<string, Seen>): Promise<void> {
    const todo = [...files].filter(([f, s]) => this.kept.get(f)?.sig !== s.sig);
    for (let i = 0; i < todo.length; i += READ_BATCH) {
      await Promise.all(
        todo.slice(i, i + READ_BATCH).map(async ([f, s]) => {
          const size = Number(s.sig.split(":")[0]);
          if (size > KEPT_FILE_BYTES) return;
          const old = this.kept.get(f);
          if (this.keptBytes - (old?.bytes.length ?? 0) + size > KEPT_TOTAL_BYTES) return;
          try {
            const bytes = await readFile(abspath(this.root, f));
            this.keptBytes += bytes.length - (old?.bytes.length ?? 0);
            this.kept.set(f, { sig: s.sig, bytes });
          } catch {
            // unreadable: a change to it is told, not put back
          }
        }),
      );
    }
  }

  /** The paths git ignores in the folder, or null when it is no git folder (all is work). */
  private async ignoredPaths(): Promise<Ignored | null> {
    if (!hasGitFolder(this.root)) return null;
    try {
      const r = await this.git(
        [
          "git",
          ...NO_FOLDER_MONITOR,
          "ls-files",
          "-z",
          "--others",
          "--ignored",
          "--exclude-standard",
          "--directory",
        ],
        {
          cwd: this.root,
          ...gitRunEnv(this.root),
          allowFailure: true,
          timeoutMs: 60_000,
          maxOutputBytes: 16 * 1024 * 1024,
        },
      );
      if (r.code !== 0 || r.truncated) return null;
      const files = new Set<string>();
      const dirs: string[] = [];
      for (const p of r.stdout.split("\0")) {
        if (!p) continue;
        if (p.endsWith("/")) dirs.push(p);
        else files.add(p);
      }
      return { files, dirs };
    } catch {
      return null;
    }
  }

  /** The new files git does not ignore (all of them in a folder that is no git folder). */
  private async notIgnored(files: string[]): Promise<string[]> {
    if (!files.length || !hasGitFolder(this.root)) return files;
    try {
      const r = await this.git(["git", ...NO_FOLDER_MONITOR, "check-ignore", "-z", "--stdin"], {
        cwd: this.root,
        ...gitRunEnv(this.root),
        allowFailure: true,
        timeoutMs: 60_000,
        input: `${files.join("\0")}\0`,
        maxOutputBytes: 16 * 1024 * 1024,
      });
      // 0: some are ignored, 1: none is.
      if (r.code !== 0 && r.code !== 1) return files;
      const out = new Set(r.stdout.split("\0").filter(Boolean));
      return files.filter((f) => !out.has(f));
    } catch {
      return files;
    }
  }
}

/**
 * Holds the folder for one check with a watch of its own (a review shares one `FolderWatch`
 * across its checks instead).
 */
export async function holdFolder(root: string, opts: HoldOptions = {}): Promise<HeldFolder> {
  return new FolderWatch(root).hold(opts);
}

function abspath(root: string, rel: string): string {
  return join(root, ...rel.split("/"));
}

function sigOf(st: { size: number; mtimeMs: number }): string {
  return `${st.size}:${st.mtimeMs}`;
}

/** A folder of a file's path, as putting the file back finds it. */
type FolderState = "ok" | "missing" | "blocked" | "unreadable";

/** The entry at a path, never followed if it is a link; "gone" when there is none. */
async function entryOf(abs: string): Promise<Stats | "gone" | "unreadable"> {
  try {
    return await lstat(abs);
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    return code === "ENOENT" || code === "ENOTDIR" ? "gone" : "unreadable";
  }
}

/**
 * The folder's files of the work, in sorted order, up to `max`: dot paths, dependencies,
 * caches and git-ignored paths are not the work. With `known`, the files already known do not
 * count toward `max` (the look after the run counts only new files).
 */
function look(root: string, ignored: Ignored | null, max: number, known?: Map<string, Seen>): Look {
  const files = new Map<string, Seen>();
  const met = new Set<string>();
  let fresh = 0;
  let truncated = false;
  const skip = (rel: string, isDir: boolean) => {
    if (!ignored) return false;
    if (isDir) return ignored.dirs.includes(`${rel}/`);
    return ignored.files.has(rel) || ignored.dirs.some((d) => rel.startsWith(d));
  };
  const walk = (dir: string, prefix: string, depth: number): void => {
    let entries: string[];
    try {
      entries = readdirSync(dir).sort();
    } catch {
      return;
    }
    for (const e of entries) {
      if (truncated) return;
      // Dot folders (.git, .venv, the try's own), dependencies and caches are not the work.
      if (e === "node_modules" || e === "__pycache__" || e.startsWith(".")) continue;
      const p = join(dir, e);
      const rel = `${prefix}${e}`;
      let st: Stats;
      try {
        // Never followed: a link is met, not taken, and a linked folder is not walked into.
        st = lstatSync(p);
      } catch {
        met.add(rel);
        continue;
      }
      if (st.isSymbolicLink()) {
        met.add(rel);
        continue;
      }
      if (st.isDirectory()) {
        if (depth < WATCHED_DEPTH && !skip(rel, true)) walk(p, `${rel}/`, depth + 1);
        continue;
      }
      if (!st.isFile() || skip(rel, false)) {
        met.add(rel);
        continue;
      }
      const isNew = !known?.has(rel);
      if (isNew && (known ? fresh : files.size) >= max) {
        truncated = true;
        return;
      }
      if (isNew) fresh += 1;
      files.set(rel, { sig: sigOf(st), mode: st.mode });
    }
  };
  walk(root, "", 0);
  return { files, met, truncated };
}

type WritesList = "changed" | "sameContent" | "created" | "deleted" | "notPutBack" | "leftInPlace";

function sorted(w: Required<FolderWrites>): FolderWrites {
  return filterWrites(w, () => true);
}

/** The lists with only the files `keep` keeps, sorted; empty optional lists left out. */
function filterWrites(
  w: FolderWrites,
  keep: (file: string, list: WritesList) => boolean,
): FolderWrites {
  const pick = (list: WritesList) => (w[list] ?? []).filter((f) => keep(f, list)).sort();
  const out: FolderWrites = {
    changed: pick("changed"),
    sameContent: pick("sameContent"),
    created: pick("created"),
  };
  for (const list of ["deleted", "notPutBack", "leftInPlace"] as const) {
    const files = pick(list);
    if (files.length) out[list] = files;
  }
  return out;
}
