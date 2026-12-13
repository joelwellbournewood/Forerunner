import { existsSync, readdirSync, statSync } from "node:fs";
import { chmod, mkdir, readFile, rm, stat, unlink, writeFile } from "node:fs/promises";
import { type FolderWrites, folderWritesLines } from "@forerunner/critic";
import {
  dirname,
  errorMessage,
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
 *   file once a check's deletion pulled it into the look after the run.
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
/** What a test run may rewrite at the folder's root: put back, told, but not the run's finding. */
const TOOLCHAIN_FILES = new Set(["go.mod", "go.sum", "Cargo.lock", "Cargo.toml"]);
/** Files read at once while the copy is kept. */
const READ_BATCH = 64;

type GitRun = (argv: readonly string[], opts: RunOptions) => Promise<RunResult>;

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
  /** The paths it met but did not take (unreadable, not a regular file, ignored). */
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
    for (const [f, was] of before.files) {
      const abs = abspath(root, f);
      let now: Awaited<ReturnType<typeof stat>> | null = null;
      try {
        now = await stat(abs);
      } catch {
        now = null;
      }
      if (now && sigOf(now) === was.sig) continue;
      const copy = this.kept.get(f);
      const kept = copy && copy.sig === was.sig ? copy.bytes : null;
      if (now && !now.isFile()) {
        // A folder (or another kind of entry) where the file was: told, never removed.
        changed.push(f);
        notPutBack.push(f);
        continue;
      }
      if (!now) {
        if (existsSync(abs)) continue; // there after all (unreadable): nothing to tell
        changed.push(f);
        deleted.push(f);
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
    let unseenNote: string | null = null;
    if (before.truncated) {
      unseenNote = `the review looked at the first ${WATCHED_FILES} files of the project only: new files the run wrote were not removed`;
    } else {
      const after = look(root, ignored, WATCHED_FILES, before.files);
      // A path the first look met but did not take (a link it could not follow, a file it
      // could not read) is no new file either.
      const fresh = await this.notIgnored(
        [...after.files.keys()].filter((f) => !before.files.has(f) && !before.met.has(f)),
      );
      for (const f of fresh) {
        created.push(f);
        if (opts.removeCreated === false) {
          leftInPlace.push(f);
          continue;
        }
        try {
          await rm(abspath(root, f), { force: true });
          if (existsSync(abspath(root, f))) leftInPlace.push(f);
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
    if (unseenNote) lines.push(unseenNote);
    const work = filterWrites(all, (f) => !toolchain(f));
    const wroteSomething = work.changed.length || work.sameContent.length || work.created.length;
    return {
      ...(wroteSomething ? { wrote: work } : {}),
      note: lines.length ? lines.join("\n") : null,
    };
  }

  /** Writes a file back as it was; false when it could not be. */
  private async putBack(f: string, bytes: Buffer, mode: number): Promise<boolean> {
    const abs = abspath(this.root, f);
    try {
      await mkdir(dirname(abs), { recursive: true });
      try {
        await writeFile(abs, bytes);
      } catch (e) {
        // A file the container's user now owns: replaced (the folder is the person's).
        if (!/EACCES|EPERM/.test(errorMessage(e))) throw e;
        await unlink(abs);
        await writeFile(abs, bytes);
      }
      await chmod(abs, mode & 0o7777).catch(() => undefined);
      const now = await stat(abs);
      this.kept.set(f, { sig: sigOf(now), bytes });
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
    if (!existsSync(join(this.root, ".git"))) return null;
    try {
      const r = await this.git(
        ["git", "ls-files", "-z", "--others", "--ignored", "--exclude-standard", "--directory"],
        { cwd: this.root, allowFailure: true, timeoutMs: 60_000, maxOutputBytes: 16 * 1024 * 1024 },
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
    if (!files.length || !existsSync(join(this.root, ".git"))) return files;
    try {
      const r = await this.git(["git", "check-ignore", "-z", "--stdin"], {
        cwd: this.root,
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
      let st: ReturnType<typeof statSync>;
      try {
        st = statSync(p);
      } catch {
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
