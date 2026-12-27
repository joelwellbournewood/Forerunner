import { createHash, randomUUID } from "node:crypto";
import {
  appendFileSync,
  chmodSync,
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readlinkSync,
  renameSync,
  rmdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import {
  dirname,
  gitFolderOf,
  historyOutside,
  isInside,
  join,
  linkOnTheWay,
  resolve,
  safeSegment,
  toPosix,
} from "@forerunner/platform";
import { GitOps, HISTORY_MAX_FILE_BYTES, type StoredFile } from "./git.ts";
import {
  acceptedRef,
  BESIDE_REFS,
  besideRef,
  DID_REFS,
  didAsideRefs,
  didRefs,
  firstSnapshotRef,
  outRef,
  RUNNING_REFS,
  runningRef,
  SNAPSHOT_REFS,
  setAsideRef,
  setAsideWipRef,
  snapshotRef,
  wipRef,
} from "./task-refs.ts";

/**
 * A task's work in a project's folder (W1, ADR 0127), which the person works in too. One rule
 * holds for everything here: Forerunner changes a file in the folder only when it moves work of
 * a task, only a file that work changed, and only while the file is as Forerunner last saw it.
 * What the person did meanwhile, in that very second too, stays.
 *
 * - A run's change is kept as a commit of its own (`did/<task>/<n>`): its parent is the folder with
 *   everything that is not the task's (what the person changed during the run included), its tree
 *   the same with the task's work. The review reads that commit, never the live folder.
 * - Taking work out, putting it back, a cancel and its Undo are one step (`move`): each changed
 *   file goes from how the change left it to how it was before. A file changed since has only this
 *   change taken out of it, line by line; where the same lines changed, the file stays.
 * - Nothing here runs `git reset --hard`, `git checkout` or `git apply` in the folder.
 */

/** One file of a change: as it was and as the change left it (null: not there). */
export interface FileChange {
  path: string;
  from: StoredFile | null;
  to: StoredFile | null;
  /** A file the task made and the person changed too: never removed with the task's work. */
  mixed?: boolean;
}

/**
 * Why a file stayed as it is: the same `lines` changed since; the task `made` it and it changed
 * since; it is `gone` (removed since); it is too `big` to keep a copy of; anything `else` (a link
 * or another file is in its place).
 */
export type StaysBecause = "lines" | "made" | "gone" | "big" | "else";
export interface StayedFile {
  file: string;
  why: StaysBecause;
  /** The other version, written beside it under this name. */
  beside: string | null;
  /** The later tasks that changed the same file (their ids), when their work is in the folder. */
  by: string[];
}

/** A task's work in the project's folder: there (`in`), or taken out by the person (`out`). */
export type FolderWorkState = "in" | "out";

/** What "Take this work out" (or "Put it back") did in the project's folder. */
export type FolderWorkMoved =
  | {
      result: "moved";
      files: string[];
      kept: StayedFile[];
      /** The tasks whose work came later and changed some of the same files (their ids). */
      later: string[];
      /** Folders the task's commands made that the history does not cover ("node_modules"). */
      left: string[];
    }
  /** `busy`: another task works in the folder now (`TaskTakeOut` names it). */
  | { result: "nothing" | "busy" }
  /** A file could not be written (open in another program); the folder is as it was. */
  | { result: "stuck"; file: string | null };

/** A version of a file: the path of a copy, null (not there), undefined (as the run found it). */
export type SeenVersion = string | null | undefined;
export interface SeenChange {
  from: SeenVersion;
  to: string | null;
}
/** What someone other than the run changed in a folder while it worked there (`FolderSteps`). */
export interface ChangedByOthers {
  /** Changed by someone else alone. */
  files: string[];
  /** Changed by the run and by someone else, with each change that is not the run's. */
  shared: { file: string; changes: SeenChange[] }[];
  /** Written by the run's steps and not among the files git listed: `.gitignore` names them. */
  hidden: { file: string; first: string | null; changes: SeenChange[] }[];
  /** Changed by a command of the run and not listed either: nothing holds how they were. */
  unseen: string[];
}

/** Who changes what in a project's folder while a run works in it (`FolderWriters`, runtime). */
export interface FolderSteps {
  /** A run begins in `dir`; `keep` is a folder of Forerunner's for copies; `leaveOut`: ignored. */
  begin(dir: string, keep: string, leaveOut: readonly string[]): Promise<void>;
  /** The run is over: of `files`, which changed since it began, what someone else changed. */
  end(dir: string, files: readonly string[]): Promise<ChangedByOthers>;
  /** The same for a run the app died in, from what it left in `keep`. */
  recover(dir: string, keep: string, files: readonly string[]): Promise<ChangedByOthers>;
}

/** A run in the folder, from `startRun` to `endRun`. */
export interface FolderRun {
  taskId: string;
  title: string;
  /** The folder as the run found it, as a tree. */
  start: string;
  /** The same without the task's own work no review has read, and the commit that holds it. */
  base: string;
  head: string;
  /** That earlier work of the task (its commit); null when there is none, or it is in `base`. */
  folded: string | null;
  keep: string;
  ignored: ReadonlySet<string> | null;
  startedMs: number;
}

export interface RunChanges {
  /** The files of the task's change; empty: it changed nothing. */
  files: string[];
  /** Files the person changed meanwhile, and those they changed with the task. */
  others: string[];
  shared: string[];
  /** Files the run changed that nothing holds a copy of (too big, or ignored). */
  uncovered: string[];
  /** What git leaves out and was not there before the run: a build's folder, a cache. */
  made: string[];
}

/** The last line of a run's commit: what its tree cannot say. */
interface DidNote {
  mixed?: string[];
  left?: string[];
  /** Of a work that was taken out: the files that still hold some of it. */
  stays?: string[];
}
const NOTE = "Forerunner: ";

/** Of a run that worked in a copy of the folder (ADR 0136), as `besideRef` keeps it. */
interface BesideNote {
  /** Its snapshot; a later run of the task has another one, and saw everything. */
  at: string;
  /** The runs whose work came into the folder meanwhile: this one did not build on them. */
  unseen: string[];
  /** Files it made too, as they already were in the folder: they are its work as well. */
  too: string[];
}
/** In a copy's history: the runs whose work it had. */
const HAD = "forerunner-had";

/** A file's bytes and its git mode. */
export interface Held {
  mode: string;
  bytes: Buffer;
  /** The permissions on disk, kept when the file is written again. */
  perm?: number;
}
const isFile = (f: { mode: string } | null): boolean => !!f && f.mode.startsWith("100");
const sameHeld = (a: Held | null, b: Held | null): boolean =>
  a && b ? a.mode === b.mode && a.bytes.equals(b.bytes) : a === b;
const sameStored = (a: StoredFile | null | undefined, b: StoredFile | null | undefined): boolean =>
  a && b ? a.sha === b.sha && a.mode === b.mode : !a && !b;
/** The name git gives these bytes when nothing converts them. */
const nameOf = (bytes: Buffer): string =>
  createHash("sha1").update(`blob ${bytes.length}\0`).update(bytes).digest("hex");

/** `changes` that remove work, but for a file another task made as well. */
const leaving = (changes: readonly FileChange[], too: ReadonlyMap<string, unknown>): FileChange[] =>
  changes.map((c) => (!c.to && too.has(c.path) ? { ...c, mixed: true } : c));

/** The runs going on now, by folder: one that is not here and left its mark was cut short. */
const running = new Map<string, string>();

/** A write that did not work, and the file it was for. */
export class NotWritten extends Error {
  constructor(
    readonly file: string,
    cause: unknown,
  ) {
    super(`${file} could not be written`, { cause });
  }
}

/**
 * The name a version of `path` gets beside it: `index (before Add a footer).html`. Only what
 * every computer's file names can hold.
 */
export function versionName(path: string, words: string, n = 1): string {
  const slash = path.lastIndexOf("/") + 1;
  const dot = path.lastIndexOf(".");
  const end = dot > slash ? dot : path.length;
  const plain = words
    .replace(/[\\/:*?"<>|\p{Cc}]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 60)
    .trim();
  return `${path.slice(0, end)} (${plain}${n > 1 ? ` ${n}` : ""})${path.slice(end)}`;
}

export class FolderWork extends GitOps {
  private get dir(): string {
    return this.opts.cwd;
  }
  protected abs(path: string): string {
    return join(this.dir, ...path.split("/"));
  }
  /** Copies of what a run's steps found and left, while it goes on (`FolderSteps`). */
  private keepOf(taskId: string): string {
    return join(gitFolderOf(this.dir), "forerunner-run", safeSegment(taskId));
  }

  // --- trees and changes ------------------------------------------------------------------

  /** The folder as it is now, as a tree in the history. Nothing in the folder changes. */
  async tree(): Promise<string> {
    await this.addAll();
    return this.must(await this.git(["write-tree"]), "write-tree").stdout.trim();
  }

  protected async treeOf(rev: string): Promise<string> {
    return this.must(
      await this.git(["rev-parse", "--verify", `${rev}^{tree}`]),
      "rev-parse",
    ).stdout.trim();
  }

  /** `tree` with these files as given (null: not in it). */
  protected async treeWith(
    tree: string,
    files: ReadonlyMap<string, StoredFile | null>,
  ): Promise<string> {
    if (!files.size) return tree;
    return this.withIndex(async (env) => {
      this.must(await this.git(["read-tree", tree], { env }), "read-tree");
      await this.setEntries(files, env);
      return this.must(await this.git(["write-tree"], { env }), "write-tree").stdout.trim();
    });
  }

  protected async withIndex<T>(fn: (env: { GIT_INDEX_FILE: string }) => Promise<T>): Promise<T> {
    const env = { GIT_INDEX_FILE: join(tmpdir(), `forerunner-index-${randomUUID()}`) };
    try {
      return await fn(env);
    } finally {
      rmSync(env.GIT_INDEX_FILE, { force: true });
    }
  }

  /** What is different between two trees or commits; a repository inside is left out unless asked for. */
  async changes(from: string, to: string, withRepositories = false): Promise<FileChange[]> {
    const raw = this.must(
      await this.git(["diff-tree", "-r", "-z", "--raw", "--no-renames", from, to], {
        maxOutputBytes: 256 * 1024 * 1024,
      }),
      "diff-tree",
    ).stdout.split("\0");
    const out: FileChange[] = [];
    for (let i = 0; i + 1 < raw.length; i += 2) {
      const [was = "", then = "", a = "", b = ""] = (raw[i] as string).slice(1).split(" ");
      if (!withRepositories && (was === "160000" || then === "160000")) continue;
      const file = (mode: string, sha: string) => (/^0+$/.test(sha) ? null : { mode, sha });
      out.push({ path: raw[i + 1] as string, from: file(was, a), to: file(then, b) });
    }
    return out;
  }

  protected async filesOf(
    tree: string,
    names: ReadonlySet<string>,
  ): Promise<Map<string, StoredFile>> {
    return this.entries(["ls-tree", "-r", "-z", "--full-tree", tree], names);
  }

  protected async commitOf(tree: string, parent: string | null, message: string): Promise<string> {
    return this.must(
      await this.git(["commit-tree", tree, ...(parent ? ["-p", parent] : []), "-m", message]),
      "commit-tree",
    ).stdout.trim();
  }

  private async noteOf(sha: string): Promise<DidNote & Partial<BesideNote>> {
    const body = this.must(await this.git(["log", "-1", "--format=%B", sha]), "log").stdout;
    const line = body.split("\n").findLast((l) => l.startsWith(NOTE));
    try {
      return line ? JSON.parse(line.slice(NOTE.length)) : {};
    } catch {
      return {};
    }
  }

  /** A run's change of the task, as `did/<task>/<n>` keeps it. */
  protected async changeOf(sha: string): Promise<FileChange[]> {
    const mixed = new Set((await this.noteOf(sha)).mixed);
    return (await this.changes(`${sha}~1`, sha)).map((c) =>
      mixed.has(c.path) ? { ...c, mixed: true } : c,
    );
  }

  /** The runs of a task whose work is kept under `prefix`, newest first. */
  protected async runsOf(prefix: string): Promise<{ ref: string; sha: string; n: number }[]> {
    return (await this.refsUnder(prefix))
      .map((r) => ({ ...r, n: Number(r.ref.slice(prefix.length)) }))
      .sort((a, b) => b.n - a.n);
  }

  // --- the bytes of files -------------------------------------------------------------------

  /** The file as it is in the folder now. */
  private here(path: string): Held | null | "big" | "else" {
    const abs = this.abs(path);
    try {
      const st = lstatSync(abs, { throwIfNoEntry: false });
      if (!st) return null;
      if (st.isSymbolicLink()) return { mode: "120000", bytes: Buffer.from(readlinkSync(abs)) };
      if (!st.isFile()) return "else";
      if (st.size > HISTORY_MAX_FILE_BYTES) return "big";
      const runs = process.platform !== "win32" && (st.mode & 0o100) !== 0;
      return { mode: runs ? "100755" : "100644", bytes: readFileSync(abs), perm: st.mode & 0o7777 };
    } catch {
      return "else";
    }
  }

  private async storeHeld(path: string, held: Held): Promise<StoredFile> {
    const plain = held.mode === "120000";
    if (!plain) return { mode: held.mode, sha: await this.store(path, held.bytes) };
    const file = join(tmpdir(), `forerunner-content-${randomUUID()}`);
    writeFileSync(file, held.bytes);
    try {
      const args = ["hash-object", "-w", "--no-filters", file];
      return { mode: held.mode, sha: this.must(await this.git(args), "hash-object").stdout.trim() };
    } finally {
      rmSync(file, { force: true });
    }
  }

  /** Whether the file in the folder is what the history holds as `f`. */
  private async is(path: string, held: Held, f: StoredFile): Promise<boolean> {
    if (nameOf(held.bytes) === f.sha) return true;
    // In the history of the person's own folder nothing is converted (`prepareOutsideHistory`).
    if (!isFile(held) || !isFile(f) || historyOutside(this.dir)) return false;
    return (await this.store(path, held.bytes)) === f.sha;
  }

  /**
   * `part` with each change someone else made after it; where both changed a line, theirs.
   * `apart`: `part` without the last change, when that is on lines of the run's own.
   */
  private async withTheirs(
    part: Buffer | null,
    changes: readonly { from: Buffer | null; to: Buffer | null }[],
  ): Promise<{ part: Buffer | null; apart: Buffer | null }> {
    let out = part;
    let apart: Buffer | null = null;
    for (const { from, to } of changes) {
      apart = null;
      if (!to || !out || !from || out.equals(from)) {
        out = to;
        continue;
      }
      const both = await this.merged(from, to, out);
      if (both) {
        out = both;
        continue;
      }
      apart = out;
      const temp = mkdtempSync(join(tmpdir(), "forerunner-theirs-"));
      try {
        const files = [out, from, to].map((b, i) => {
          const f = join(temp, String(i));
          writeFileSync(f, b);
          return f;
        });
        // Written into the first by git. One it cannot merge (a picture) is theirs as a whole.
        const r = await this.git(["merge-file", "-q", "--theirs", ...files]);
        out = r.code === 0 ? readFileSync(files[0] as string) : to;
      } finally {
        rmSync(temp, { recursive: true, force: true });
      }
    }
    return { part: out, apart };
  }

  // --- a run --------------------------------------------------------------------------------

  /**
   * A run of `task` begins: the folder as it is goes into the history as "Workspace before ...",
   * without the task's own work that no review has read yet (`wipRef`), so what this run is
   * reviewed by is that work and its own. `prepare` came first (`PrTaskExecutor.inWorkspace`).
   */
  async startRun(
    task: { id: string; title: string },
    steps: FolderSteps | undefined,
  ): Promise<FolderRun> {
    const start = await this.tree();
    let base = start;
    const refs = new Map<string, string | null>();
    const names = [wipRef(task.id), outRef(task.id), firstSnapshotRef(task.id)];
    const had = await this.refsNamed(names);
    let folded = had.get(wipRef(task.id)) ?? null;
    if (folded) {
      const without = had.has(outRef(task.id)) ? null : await this.without(start, folded);
      if (without) base = without;
      else {
        folded = null;
        refs.set(wipRef(task.id), null);
      }
    }
    let head = await this.resolveRef("HEAD");
    if (!head || (await this.treeOf(head)) !== base) {
      const note = folded
        ? "\n\nThe task's own work so far is kept out of this snapshot: its review reads the whole work."
        : "";
      const subject = `Workspace before "${task.title}"`;
      head = await this.commitOf(base, head, `${subject}${note}`);
      refs.set("HEAD", head);
    }
    refs.set(snapshotRef(task.id), head);
    if (!had.has(firstSnapshotRef(task.id))) refs.set(firstSnapshotRef(task.id), head);
    const mark = await this.commitOf(start, head, `Running: "${task.title}"\n\n${folded ?? ""}`);
    refs.set(runningRef(task.id), mark);
    await this.setRefs(refs);
    running.set(resolve(this.dir), task.id);
    const keep = this.keepOf(task.id);
    rmSync(keep, { recursive: true, force: true });
    mkdirSync(keep, { recursive: true });
    const ignored = await this.ignoredHere();
    await steps?.begin(
      this.dir,
      keep,
      ignored.filter((p) => p.endsWith("/")).map((p) => p.slice(0, -1)),
    );
    const startedMs = Date.now();
    return {
      ...{ taskId: task.id, title: task.title, start, base, head, folded, keep, startedMs },
      ignored: new Set(ignored),
    };
  }

  /** What git leaves out of the history here, each folder as one name ending in "/". */
  private async ignoredHere(): Promise<string[]> {
    const r = await this.git(
      ["ls-files", "-z", "--others", "--ignored", "--exclude-standard", "--directory"],
      { maxOutputBytes: 256 * 1024 * 1024 },
    );
    return r.code === 0 ? r.stdout.split("\0").filter(Boolean) : [];
  }

  /**
   * The run is over, however it ended: its change goes into the history, apart from what the
   * person changed meanwhile. `reviewed`: the work goes to its review; otherwise (a pause, a stop,
   * a failure) the task's next run is reviewed by it too.
   */
  async endRun(
    run: FolderRun,
    steps: FolderSteps | undefined,
    opts: { reviewed: boolean; message?: string; cutShort?: boolean },
  ): Promise<RunChanges> {
    let ended = false;
    try {
      let now = await this.tree();
      const names = (await this.changes(run.start, now)).map((c) => c.path);
      const by = steps
        ? await (opts.cutShort
            ? steps.recover(this.dir, run.keep, names)
            : steps.end(this.dir, names))
        : { files: [], shared: [], hidden: [], unseen: [] };
      let { start, base } = run;
      // What git lists is covered already: these are the files `.gitignore` names, or too big.
      const listed = new Map<string, StoredFile>();
      const more = new Set([...by.hidden.map((h) => h.file), ...by.unseen]);
      if (more.size)
        for (const t of [start, now]) for (const e of await this.filesOf(t, more)) listed.set(...e);
      by.hidden = by.hidden.filter((h) => !listed.has(h.file));
      by.unseen = by.unseen.filter((f) => !listed.has(f));
      if (by.hidden.length) {
        // Files `.gitignore` names that the run's steps wrote: in the history from here on, with
        // what they held before, so Take this work out covers them.
        const first = new Map<string, StoredFile | null>();
        for (const h of by.hidden)
          first.set(
            h.file,
            h.first
              ? { mode: "100644", sha: await this.store(h.file, readFileSync(h.first)) }
              : null,
          );
        start = await this.treeWith(start, first);
        base = await this.treeWith(base, first);
        const add = by.hidden.map((h) => h.file).filter((f) => existsSync(this.abs(f)));
        if (add.length)
          this.must(
            await this.git(["add", "-f", "--", ...add.map((f) => `:(literal)${f}`)]),
            "add",
          );
        now = this.must(await this.git(["write-tree"]), "write-tree").stdout.trim();
      }
      const kept = await this.setApart(run, { start, base, now }, by);
      let parent = run.head;
      if (kept.theirs !== base || base !== run.base) {
        parent = await this.commitOf(
          kept.theirs,
          run.head,
          kept.theirs === base ? `Kept for "${run.title}"` : `Changed by you during "${run.title}"`,
        );
        if ((await this.headSha()) === run.head) await this.setRef("HEAD", parent);
      }
      const files = (await this.changes(kept.theirs, kept.tree)).map((c) => c.path);
      const runs = await this.runsOf(didRefs(run.taskId));
      const refs = new Map<string, string | null>();
      let did: string | null = null;
      if (files.length) {
        // A run after its work was taken out starts anew: that work is not in the folder.
        const anew = await this.hasRef(outRef(run.taskId));
        if (anew) {
          for (const r of runs) refs.set(r.ref, null);
          refs.set(outRef(run.taskId), null).set(acceptedRef(run.taskId), null);
        }
        const left = run.ignored
          ? (await this.ignoredHere()).filter((p) => p.endsWith("/") && !run.ignored?.has(p))
          : [];
        const note: DidNote = {
          ...(kept.mixed.length ? { mixed: kept.mixed } : {}),
          ...(left.length ? { left: left.map((p) => p.slice(0, -1)).slice(0, 20) } : {}),
        };
        const message = opts.message ?? `Done: "${run.title}"`;
        did = await this.commitOf(
          kept.tree,
          parent,
          Object.keys(note).length ? `${message}\n\n${NOTE}${JSON.stringify(note)}` : message,
        );
        const n = Math.max(0, ...runs.map((r) => r.n)) + 1;
        refs.set(`${didRefs(run.taskId)}${n}`, did);
      }
      // This run's change holds the earlier one it went on with (or undid it).
      if (run.folded) for (const r of runs) if (r.sha === run.folded) refs.set(r.ref, null);
      refs.set(wipRef(run.taskId), opts.reviewed ? null : did).set(runningRef(run.taskId), null);
      await this.setRefs(refs);
      ended = true;
      return {
        files,
        others: by.files,
        shared: by.shared.map((s) => s.file).filter((f) => kept.parts.has(f)),
        uncovered: [...new Set([...by.unseen, ...(await this.bigSince(run.startedMs))])].sort(),
        made: run.ignored
          ? (await this.ignoredHere())
              .filter((p) => !run.ignored?.has(p))
              .map((p) => (p.endsWith("/") ? p.slice(0, -1) : p))
          : [],
      };
    } finally {
      if (running.get(resolve(this.dir)) === run.taskId) running.delete(resolve(this.dir));
      // One that failed keeps its mark: `settle` tries once more, from the copies kept.
      if (ended || opts.cutShort) {
        if (!ended) await this.setRef(runningRef(run.taskId), null);
        rmSync(run.keep, { recursive: true, force: true });
      }
    }
  }

  /** The files too big for the history that were written since `ms`. */
  private async bigSince(ms: number): Promise<string[]> {
    return (await this.tooBig()).filter((p) => {
      const st = lstatSync(this.abs(p), { throwIfNoEntry: false });
      return !!st && Math.max(st.mtimeMs, st.ctimeMs) >= ms;
    });
  }

  /**
   * The folder without the run's work (`theirs`) and with it (`tree`). `theirs` is how the run
   * found the folder with each change of the person's made in it; on the very lines the run had
   * changed too, theirs counts. A file the task made is its work, whatever the person changed in
   * it since: `tree` has it as the task left it, and `mixed` names it, so it is never removed.
   */
  private async setApart(
    run: FolderRun,
    t: { start: string; base: string; now: string },
    by: ChangedByOthers,
  ): Promise<{ theirs: string; tree: string; mixed: string[]; parts: Set<string> }> {
    const list: { file: string; changes: SeenChange[] | null }[] = [
      ...by.files.map((file) => ({ file, changes: null })),
      ...by.shared,
      ...by.hidden.filter((h) => h.changes.length),
    ];
    const carried = run.folded ? ((await this.noteOf(run.folded)).mixed ?? []) : [];
    const names = new Set([...list.map((l) => l.file), ...carried]);
    if (!names.size) return { theirs: t.base, tree: t.now, mixed: [], parts: new Set() };
    const [start, base, now] = await Promise.all([
      this.filesOf(t.start, names),
      this.filesOf(t.base, names),
      this.filesOf(t.now, names),
    ]);
    const mixed = new Set(carried.filter((f) => now.has(f) && !base.has(f)));
    const parts = new Set<string>();
    const theirs = new Map<string, StoredFile | null>();
    const tree = new Map<string, StoredFile | null>();
    const read = async (path: string, f: StoredFile | undefined): Promise<Buffer | null> =>
      f ? ((await this.contents(new Map([[path, f]]))).get(path)?.bytes ?? null) : null;
    for (const { file, changes } of list) {
      const [s, b, n] = [start.get(file), base.get(file), now.get(file)];
      if (changes === null && sameStored(s, b)) {
        theirs.set(file, n ?? null);
        continue;
      }
      const seen = changes ?? [{ from: undefined, to: n ? "" : null }];
      const last = seen.at(-1) as SeenChange;
      const first = seen[0]?.from;
      const madeByTask = !b && (first === undefined ? !!s : first !== null);
      if (madeByTask && last.from !== null) {
        if (!n) continue;
        parts.add(file);
        mixed.add(file);
        const theirLast =
          changes === null ||
          (last.to !== null && (await this.is(file, { ...n, bytes: readFileSync(last.to) }, n)));
        if (theirLast)
          tree.set(
            file,
            last.from === undefined
              ? (s ?? null)
              : { mode: n.mode, sha: await this.store(file, readFileSync(last.from)) },
          );
        continue;
      }
      // A link, or a repository in its place, has no lines to tell apart.
      if ([s, b, n].some((f) => f && !isFile(f))) continue;
      const bytes = async (v: SeenVersion) =>
        v === undefined ? read(file, s) : v === null ? null : v ? readFileSync(v) : read(file, n);
      const steps: { from: Buffer | null; to: Buffer | null }[] = [];
      for (const c of seen) steps.push({ from: await bytes(c.from), to: await bytes(c.to) });
      const { part, apart } = await this.withTheirs(await read(file, b), steps);
      const stored = async (bytes: Buffer) => ({
        mode: (b ?? n)?.mode ?? "100644",
        sha: await this.store(file, bytes),
      });
      const left = steps.at(-1)?.from;
      const as = part ? await stored(part) : null;
      if (apart && left && n && as?.sha === n.sha) {
        // They wrote over all the run had changed: the file as the run left it is its work, and
        // theirs a change made since, so taking the work out says that it stays, and why.
        parts.add(file);
        tree.set(file, { mode: n.mode, sha: await this.store(file, left) });
        const before = await stored(apart);
        if (before.sha !== b?.sha) theirs.set(file, before);
        continue;
      }
      if (as?.sha === b?.sha) continue;
      theirs.set(file, as);
      parts.add(file);
    }
    return {
      theirs: await this.treeWith(t.base, theirs),
      tree: await this.treeWith(t.now, tree),
      mixed: [...mixed].sort(),
      parts,
    };
  }

  /** `tree` without the change of `did`; null where something else changed the same lines. */
  protected async without(tree: string, did: string): Promise<string | null> {
    const changes = await this.changeOf(did);
    const now = await this.filesOf(tree, new Set(changes.map((c) => c.path)));
    const out = new Map<string, StoredFile | null>();
    for (const c of changes) {
      const n = now.get(c.path) ?? null;
      if (sameStored(n, c.from) && !c.mixed) continue;
      if (sameStored(n, c.to) || c.mixed) out.set(c.path, c.from);
      else if (n && isFile(n) && isFile(c.from) && isFile(c.to)) {
        const read = async (f: StoredFile | null) =>
          (await this.contents(new Map([[c.path, f as StoredFile]]))).get(c.path)?.bytes as Buffer;
        const as = await this.merged(await read(c.to), await read(c.from), await read(n));
        if (!as) return null;
        out.set(c.path, { mode: n.mode, sha: await this.store(c.path, as) });
      } else return null;
    }
    return this.treeWith(tree, out);
  }

  // --- moving work --------------------------------------------------------------------------

  private get moveDir(): string {
    return join(gitFolderOf(this.dir), "forerunner-move");
  }

  /**
   * Make these changes in the folder, one after the other: each file goes from `from` to `to`
   * (see the module comment). Every write is noted first, with what it replaces, so one that
   * fails, or the app dying meanwhile, is undone (`undoMove`): then the files Forerunner wrote are
   * as they were, unless someone changed them since.
   */
  protected async move(
    changes: readonly FileChange[],
    besideWords: string | null,
    dry = false,
  ): Promise<{ moved: Map<string, { was: Held | null; now: Held | null }>; kept: StayedFile[] }> {
    const of = (pick: (c: FileChange) => StoredFile | null) =>
      changes.map((c, i) => [`${i}/${c.path}`, pick(c)] as const).filter((e) => e[1] !== null);
    // Each version under a name of its own: one path can be in several runs' changes.
    const from = await this.versions(of((c) => c.from) as [string, StoredFile][], changes);
    const to = await this.versions(of((c) => c.to) as [string, StoredFile][], changes);
    const moved = new Map<string, { was: Held | null; now: Held | null }>();
    const kept = new Map<string, StayedFile>();
    // `dry`: what it would do, with nothing written; a file is then as it would have left it.
    const hereNow = (path: string) =>
      dry && moved.has(path) ? (moved.get(path)?.now ?? null) : this.here(path);
    if (!dry) {
      rmSync(this.moveDir, { recursive: true, force: true });
      mkdirSync(this.moveDir, { recursive: true });
    }
    let n = 0;
    const write = (path: string, was: Held | null, now: Held | null): boolean => {
      if (dry) return true;
      try {
        return this.writeHere(path, was, now, n++);
      } catch (e) {
        throw new NotWritten(path, e);
      }
    };
    const stay = async (path: string, why: StaysBecause, other: Held | null) => {
      const beside = other && besideWords ? this.besideFor(path, besideWords, other) : null;
      if (beside?.free) write(beside.name, null, other);
      kept.set(path, { file: path, why, beside: beside?.name ?? null, by: [] });
    };
    for (const [i, c] of changes.entries()) {
      const { path } = c;
      const [f, t] = [from.get(`${i}/${path}`) ?? null, to.get(`${i}/${path}`) ?? null];
      if (path.includes("/") && linkOnTheWay(this.dir, dirname(this.abs(path))) !== null) {
        await stay(path, "else", null);
        continue;
      }
      for (let tries = 0; ; tries++) {
        const here = tries < 5 ? hereNow(path) : "else";
        if (here === "big" || here === "else") {
          await stay(path, here, null);
          break;
        }
        // The task only made it executable (or no longer): the same bytes are not yet its work.
        const mode = !!here && !!c.from && !!c.to && c.from.mode !== c.to.mode;
        if (here ? c.to && (await this.is(path, here, c.to)) : !c.to)
          if (!mode || here?.mode === c.to?.mode || process.platform === "win32") break;
        const asLeft = here ? !!c.from && (await this.is(path, here, c.from)) : !c.from;
        let next: Held | null = t;
        if (c.mixed || (!asLeft && !t)) {
          await stay(path, "made", null);
          break;
        }
        if (!asLeft) {
          if (!here) {
            await stay(path, "gone", null);
            break;
          }
          const both = f && t && isFile(here) && isFile(f) && isFile(t);
          const bytes = both ? await this.merged(f.bytes, t.bytes, here.bytes) : null;
          if (!bytes) {
            await stay(path, both ? "lines" : "else", t);
            break;
          }
          if (bytes.equals(here.bytes)) break;
          next = { mode: here.mode, bytes };
        }
        // Someone saved the file since it was read: look again.
        if (!write(path, here, next)) continue;
        moved.set(path, {
          was: moved.has(path) ? (moved.get(path)?.was ?? null) : here,
          now: next,
        });
        break;
      }
    }
    for (const [path, m] of moved) if (sameHeld(m.was, m.now)) moved.delete(path);
    return { moved, kept: [...kept.values()] };
  }

  /** `contents`, for versions named `<i>/<path>`: converted as `<path>` is. */
  private async versions(
    files: readonly [string, StoredFile][],
    changes: readonly FileChange[],
  ): Promise<Map<string, Held>> {
    const out = new Map<string, Held>();
    let left = files.map(([key, f]) => ({
      key,
      path: changes[Number.parseInt(key, 10)]?.path ?? "",
      f,
    }));
    while (left.length) {
      const round = new Map<string, (typeof left)[number]>();
      for (const l of left) if (!round.has(l.path)) round.set(l.path, l);
      const got = await this.contents(new Map([...round].map(([p, l]) => [p, l.f])));
      for (const [p, l] of round) out.set(l.key, got.get(p) as Held);
      left = left.filter((l) => round.get(l.path) !== l);
    }
    return out;
  }

  /** The name for another version of `path` beside it, and whether nothing is there yet. */
  private besideFor(path: string, words: string, other: Held): { name: string; free: boolean } {
    for (let n = 1; n < 100; n++) {
      const name = versionName(path, words, n);
      const there = this.here(name);
      if (there === null) return { name, free: true };
      if (typeof there === "object" && there.bytes.equals(other.bytes))
        return { name, free: false };
    }
    return { name: versionName(path, words), free: false };
  }

  /**
   * Write one file (`now` null: remove it) while it is still as `was` says; false: it is not. The
   * new version is made beside it and takes its place in one step, so no one ever reads half of it.
   */
  protected writeHere(path: string, was: Held | null, now: Held | null, n: number): boolean {
    const abs = this.abs(path);
    const still = () => {
      const here = this.here(path);
      return typeof here !== "string" && sameHeld(here, was);
    };
    if (!still()) return false;
    const temp = now ? join(dirname(abs), `.forerunner-${randomUUID().slice(0, 8)}.tmp`) : null;
    if (was) writeFileSync(join(this.moveDir, `${n}.was`), was.bytes);
    appendFileSync(
      join(this.moveDir, "log"),
      `${JSON.stringify({
        n,
        path,
        was: was && { mode: was.mode, perm: was.perm },
        now: now && { mode: now.mode, sha: nameOf(now.bytes) },
        temp,
      })}\n`,
    );
    if (!now || !temp) {
      if (!still()) return false;
      rmSync(abs, { force: true });
      this.removeEmptyAbove(abs);
      return true;
    }
    mkdirSync(dirname(abs), { recursive: true });
    try {
      if (now.mode === "120000") symlinkSync(now.bytes.toString(), temp);
      else {
        writeFileSync(temp, now.bytes);
        const runs = now.mode === "100755";
        const perm = was?.perm ?? now.perm;
        if (perm !== undefined) chmodSync(temp, runs ? perm | 0o111 : perm & ~0o111);
        else if (runs) chmodSync(temp, 0o755);
      }
      if (!still()) return false;
      renameSync(temp, abs);
      return true;
    } finally {
      rmSync(temp, { force: true });
    }
  }

  /** The folders a removed file leaves empty, up to the project's folder. */
  private removeEmptyAbove(abs: string): void {
    for (let d = dirname(abs); d !== this.dir && isInside(this.dir, d); d = dirname(d)) {
      try {
        rmdirSync(d);
      } catch {
        return;
      }
    }
  }

  /** What a move that did not end wrote is as it was before, but where someone changed it since. */
  protected undoMove(): void {
    const log = join(this.moveDir, "log");
    if (existsSync(log)) {
      const lines = readFileSync(log, "utf8").split("\n").filter(Boolean);
      for (const line of lines.reverse()) {
        let e: {
          n: number;
          path: string;
          was: { mode: string; perm?: number } | null;
          now: { mode: string; sha: string } | null;
          temp: string | null;
        };
        try {
          e = JSON.parse(line);
        } catch {
          continue;
        }
        if (e.temp) rmSync(e.temp, { force: true });
        const here = this.here(e.path);
        if (typeof here === "string") continue;
        if (here ? !e.now || nameOf(here.bytes) !== e.now.sha : !!e.now) continue;
        const abs = this.abs(e.path);
        if (!e.was) {
          rmSync(abs, { force: true });
          this.removeEmptyAbove(abs);
          continue;
        }
        mkdirSync(dirname(abs), { recursive: true });
        const was = join(this.moveDir, `${e.n}.was`);
        if (e.was.mode === "120000") {
          rmSync(abs, { force: true });
          symlinkSync(readFileSync(was, "utf8"), abs);
        } else {
          copyFileSync(was, abs);
          if (e.was.perm !== undefined) chmodSync(abs, e.was.perm);
        }
      }
    }
    rmSync(this.moveDir, { recursive: true, force: true });
  }

  /**
   * A move that made its changes is recorded: from here on it is done, and the app dying now only
   * leaves the rest of these refs to `settle`.
   */
  protected async record(refs: [string, string | null][]): Promise<void> {
    const done = join(this.moveDir, "done");
    writeFileSync(`${done}.tmp`, JSON.stringify(refs));
    renameSync(`${done}.tmp`, done);
    await this.endMove(refs);
  }
  private async endMove(refs: [string, string | null][]): Promise<void> {
    await this.setRefs(refs);
    rmSync(this.moveDir, { recursive: true, force: true });
    // Git's own list follows the folder, so `git status` there names no file that is gone. A
    // file in use can stop it, and the next run's snapshot does it again.
    await this.addAll().catch(() => undefined);
  }

  /** The files a move changed, as a commit: its parent as they were, itself as they are now. */
  private async keepMoved(
    moved: ReadonlyMap<string, { was: Held | null; now: Held | null }>,
    message: string,
  ): Promise<string> {
    const side = async (pick: (m: { was: Held | null; now: Held | null }) => Held | null) => {
      const files = new Map<string, StoredFile>();
      for (const [path, m] of moved) {
        const held = pick(m);
        if (held) files.set(path, await this.storeHeld(path, held));
      }
      return this.withIndex(async (env) => {
        await this.setEntries(files, env);
        return this.must(await this.git(["write-tree"], { env }), "write-tree").stdout.trim();
      });
    };
    const was = await this.commitOf(await side((m) => m.was), null, `Before: ${message}`);
    return this.commitOf(await side((m) => m.now), was, message);
  }

  // --- a run beside another one (ADR 0136) --------------------------------------------------

  /** A history of its own for this copy of `folder`, which finds the folder's versions too. */
  async startCopyOf(folder: FolderWork): Promise<void> {
    const [mine, theirs] = [gitFolderOf(this.dir), gitFolderOf(folder.dir)];
    await this.init("main");
    mkdirSync(join(mine, "info"), { recursive: true });
    for (const name of ["exclude", "attributes"])
      if (existsSync(join(theirs, "info", name)))
        copyFileSync(join(theirs, "info", name), join(mine, "info", name));
    writeFileSync(
      join(mine, "objects", "info", "alternates"),
      `${toPosix(join(theirs, "objects"))}\n`,
    );
    const had = (await folder.refsUnder(DID_REFS)).map((r) => r.sha);
    writeFileSync(join(mine, HAD), had.join("\n"));
  }

  /**
   * What the newest run of `task` in `copy` did goes into this folder, all of it or nothing: where
   * the person or another task changed the same lines since the copy was made, nothing is changed
   * and `clash` names the files. It is kept as if the run had worked here.
   */
  async bringIn(
    task: { id: string; title: string },
    copy: FolderWork,
    opts: { reviewed: boolean },
  ): Promise<
    { result: "in" | "clash"; files: string[] } | { result: "stuck"; file: string | null }
  > {
    const run = (await copy.runsOf(didRefs(task.id)))[0];
    if (!run) return { result: "in", files: [] };
    this.must(
      await this.git(["fetch", "-q", "--no-tags", gitFolderOf(copy.dir), run.ref]),
      "fetch",
    );
    const changes = await this.changeOf(run.sha);
    const clash = (files: readonly string[]) => ({ result: "clash" as const, files: [...files] });
    const looked = await this.move(changes, null, true);
    if (looked.kept.length) return clash(looked.kept.map((k) => k.file));
    const before = await this.tree();
    const r = await this.tryMove(changes, null);
    if ("stuck" in r) return { result: "stuck", file: r.stuck };
    if (r.kept.length) {
      this.undoMove();
      return clash(r.kept.map((k) => k.file));
    }
    // It is here already: the app died after it came in, before the copy was removed.
    const earlier = await this.runsOf(didRefs(task.id));
    if (!r.moved.size && changes.length && earlier.length) {
      await this.record([]);
      return { result: "in", files: [] };
    }
    // Parent: the folder just before, a file `.gitignore` names included; tree: with the work.
    const side = async (tree: string, pick: "was" | "now") => {
      const files = new Map<string, StoredFile | null>();
      for (const [path, m] of r.moved) {
        const held = m[pick];
        files.set(path, held ? await this.storeHeld(path, held) : null);
      }
      return this.treeWith(tree, files);
    };
    const was = await side(before, "was");
    let head = await this.resolveRef("HEAD");
    if (!head || (await this.treeOf(head)) !== was)
      head = await this.commitOf(was, head, `Workspace before "${task.title}"`);
    const files = [...r.moved.keys()].sort();
    const message = this.must(await this.git(["log", "-1", "--format=%B", run.sha]), "log").stdout;
    const did = files.length
      ? await this.commitOf(await side(was, "now"), head, message.trim())
      : null;
    const n = Math.max(0, ...earlier.map((x) => x.n)) + 1;
    const hadFile = join(gitFolderOf(copy.dir), HAD);
    const had = new Set(existsSync(hadFile) ? readFileSync(hadFile, "utf8").split("\n") : []);
    const note: BesideNote = {
      at: head,
      unseen: (await this.refsUnder(DID_REFS)).map((x) => x.sha).filter((sha) => !had.has(sha)),
      too: changes.filter((c) => !c.from && !r.moved.has(c.path)).map((c) => c.path),
    };
    const beside =
      note.unseen.length || note.too.length
        ? await this.commitOf(
            was,
            null,
            `Beside: "${task.title}"\n\n${NOTE}${JSON.stringify(note)}`,
          )
        : null;
    await this.record([
      [besideRef(task.id), beside],
      ["HEAD", head],
      [snapshotRef(task.id), head],
      ...((await this.hasRef(firstSnapshotRef(task.id)))
        ? []
        : [[firstSnapshotRef(task.id), head] as [string, string]]),
      ...(did ? [[`${didRefs(task.id)}${n}`, did] as [string, string]] : []),
      [wipRef(task.id), opts.reviewed ? null : did],
    ]);
    const hidden = files.filter((f) => existsSync(this.abs(f)));
    if (hidden.length) await this.git(["add", "-f", "--", ...hidden.map((f) => `:(literal)${f}`)]);
    return { result: "in", files };
  }

  /** The files this history holds now, a repository inside the folder and what is too big left out. */
  async held(): Promise<Set<string>> {
    const list = this.must(
      await this.git(["ls-files", "-z", "--stage"], { maxOutputBytes: 512 * 1024 * 1024 }),
      "ls-files",
    ).stdout.split("\0");
    const out = new Set<string>();
    for (const l of list) if (l && !l.startsWith("160000 ")) out.add(l.slice(l.indexOf("\t") + 1));
    for (const f of await this.tooBig()) out.delete(f);
    return out;
  }

  /** The files of the task's newest run. */
  async lastFiles(taskId: string): Promise<string[]> {
    const run = (await this.runsOf(didRefs(taskId)))[0];
    return run ? (await this.changeOf(run.sha)).map((c) => c.path) : [];
  }

  /** Whether some run of the task worked in this folder, whatever became of its work. */
  async workedHere(taskId: string): Promise<boolean> {
    const names = [wipRef(taskId), outRef(taskId), setAsideRef(taskId), snapshotRef(taskId)];
    return (
      (await this.refsNamed(names)).size > 0 || (await this.runsOf(didRefs(taskId))).length > 0
    );
  }

  /**
   * What the app left half done when it died in this folder is ended: a move is undone (or its
   * refs written, when its files were all moved), and a run's work is kept as a stopped run's is.
   * Returns the tasks whose work is in the folder since, with the files. Called first by
   * everything that works here, with the folder held.
   */
  async settle(steps: FolderSteps | undefined): Promise<{ taskId: string; files: string[] }[]> {
    this.dropLeftLock();
    if (existsSync(this.moveDir)) {
      const done = join(this.moveDir, "done");
      if (existsSync(done)) await this.endMove(JSON.parse(readFileSync(done, "utf8")));
      else this.undoMove();
    }
    const out: { taskId: string; files: string[] }[] = [];
    if (!(await this.hasCommits())) return out;
    for (const r of await this.refsUnder(RUNNING_REFS)) {
      const taskId = r.ref.slice(RUNNING_REFS.length);
      if (running.get(resolve(this.dir)) === taskId) continue;
      const lines = this.must(await this.git(["log", "-1", "--format=%B", r.sha]), "log")
        .stdout.split("\n")
        .map((l) => l.trim());
      const head = (await this.resolveRef(`${r.sha}~1`)) as string;
      const run: FolderRun = {
        taskId,
        title: /^Running: "(.*)"$/.exec(lines[0] ?? "")?.[1] ?? "a task",
        start: await this.treeOf(r.sha),
        base: await this.treeOf(head),
        head,
        folded: lines.find((l) => /^[0-9a-f]{40,64}$/.test(l)) ?? null,
        keep: this.keepOf(taskId),
        ignored: null,
        startedMs: Date.now(),
      };
      const { files } = await this.endRun(run, steps, {
        reviewed: false,
        cutShort: true,
        message: `Cut short: "${run.title}"`,
      });
      if (files.length) out.push({ taskId, files });
    }
    return out;
  }

  /**
   * A git that was killed leaves its lock, and every later one would stop at it. Only of the
   * history outside the folder, which nobody else's git works in, and never one of just now.
   */
  dropLeftLock(): void {
    if (!historyOutside(this.dir)) return;
    const lock = join(gitFolderOf(this.dir), "index.lock");
    const st = lstatSync(lock, { throwIfNoEntry: false });
    if (st && Date.now() - st.mtimeMs > 60_000) rmSync(lock, { force: true });
  }

  /** The tasks that ran in the folder after `did` was made, or run there now (their ids). */
  private async ranAfter(taskId: string, did: string): Promise<string[]> {
    const now = running.get(resolve(this.dir));
    const out = new Set<string>(now && now !== taskId ? [now] : []);
    const before = await this.resolveRef(`${did}~1`);
    const beside = await this.besideNotes();
    for (const s of await this.refsUnder(SNAPSHOT_REFS)) {
      const other = s.ref.slice(SNAPSHOT_REFS.length);
      if (other === taskId || s.sha === before) continue;
      const note = beside.get(other);
      if (note?.at === s.sha && note.unseen.includes(did)) continue;
      if (await this.isAncestor(`${did}~1`, s.sha)) out.add(other);
    }
    return [...out];
  }

  /** What the runs beside another one did not see, by task. */
  private async besideNotes(): Promise<Map<string, BesideNote>> {
    const out = new Map<string, BesideNote>();
    for (const r of await this.refsUnder(BESIDE_REFS))
      out.set(r.ref.slice(BESIDE_REFS.length), (await this.noteOf(r.sha)) as BesideNote);
    return out;
  }

  /** The files other tasks whose work is in the folder made too, with those tasks. */
  private async madeByOthersToo(taskId: string): Promise<Map<string, string[]>> {
    const out = new Map<string, string[]>();
    for (const [other, note] of await this.besideNotes()) {
      if (other === taskId || !(note.too?.length && (await this.workState(other)) === "in"))
        continue;
      for (const f of note.too) out.set(f, [...(out.get(f) ?? []), other]);
    }
    return out;
  }

  /** The tasks whose work in the folder came after `did` and changed files, by file. */
  private async laterOn(taskId: string, did: string): Promise<Map<string, string[]>> {
    const out = new Map<string, string[]>();
    for (const c of await this.changesUnder(DID_REFS)) {
      const other = c.ref.slice(DID_REFS.length).split("/")[0] as string;
      if (other === taskId || (await this.hasRef(outRef(other)))) continue;
      if (!(await this.isAncestor(`${did}~1`, `${c.sha}~1`))) continue;
      for (const f of c.files) {
        const has = out.get(f) ?? [];
        if (!has.includes(other)) out.set(f, [...has, other]);
      }
    }
    return out;
  }

  /**
   * Of the later tasks `by` that changed the file of `mine` (what takes the work out), the ones
   * after which it no longer comes out by itself: they, and not the person, changed the same lines.
   */
  private async onSameLines(mine: readonly FileChange[], by: readonly string[]): Promise<string[]> {
    const out: string[] = [];
    const bytesAt = async (path: string, f: StoredFile | null | undefined) =>
      f && isFile(f)
        ? ((await this.contents(new Map([[path, f]]))).get(path)?.bytes ?? null)
        : null;
    const comesOut = async (path: string, rev: string): Promise<boolean> => {
      let at = await bytesAt(path, (await this.filesOf(rev, new Set([path]))).get(path));
      for (const c of mine) {
        const [from, to] = [await bytesAt(path, c.from), await bytesAt(path, c.to)];
        if (at && from && at.equals(from)) at = to;
        else at = at && from && to ? await this.merged(from, to, at) : null;
      }
      return at !== null;
    };
    for (const id of by) {
      const runs = await this.runsOf(didRefs(id));
      for (const { sha } of runs) {
        const path = mine[0]?.path as string;
        if (!(await comesOut(path, sha)) && (await comesOut(path, `${sha}~1`))) {
          out.push(id);
          break;
        }
      }
    }
    return out;
  }

  /** The move, or null (and the file) when one could not be written: then nothing changed. */
  private async tryMove(
    changes: readonly FileChange[],
    besideWords: string | null,
    dry = false,
  ): Promise<Awaited<ReturnType<FolderWork["move"]>> | { stuck: string }> {
    try {
      return await this.move(changes, besideWords, dry);
    } catch (e) {
      if (!(e instanceof NotWritten)) throw e;
      this.undoMove();
      return { stuck: e.file };
    }
  }
  private static back(changes: readonly FileChange[]): FileChange[] {
    return changes.map((c) => ({ ...c, from: c.to, to: c.from }));
  }

  /**
   * "Take this work out": what the task's runs changed goes, newest first. A file where later work
   * changed the same lines stays, with no copy beside it (the walk of 2026-12-23: "index (before
   * Tools page).html" stood among the person's own files); once that work is out, taking it out
   * again takes the rest. `dry`: what it would do, with nothing changed.
   */
  async takeOut(
    task: { id: string; title: string },
    { dry = false }: { dry?: boolean } = {},
  ): Promise<FolderWorkMoved> {
    const runs = await this.runsOf(didRefs(task.id));
    const out = await this.resolveRef(outRef(task.id));
    const stays = out ? await this.stillIn(task.id) : [];
    if (!runs.length || (out && !stays.length)) return { result: "nothing" };
    const changes: FileChange[] = [];
    const left = new Set<string>();
    for (const r of runs) {
      changes.push(
        ...FolderWork.back(await this.changeOf(r.sha)).filter(
          (c) => !out || stays.includes(c.path),
        ),
      );
      for (const l of out ? [] : ((await this.noteOf(r.sha)).left ?? []))
        if (existsSync(this.abs(l))) left.add(l);
    }
    const too = await this.madeByOthersToo(task.id);
    const r = await this.tryMove(leaving(changes, too), null, dry);
    if ("stuck" in r) return { result: "stuck", file: r.stuck };
    const on = await this.laterOn(task.id, runs.at(-1)?.sha as string);
    const files = [...r.moved.keys()].sort();
    const later = new Set(files.flatMap((f) => on.get(f) ?? []));
    const kept: StayedFile[] = [];
    for (const k of r.kept) {
      const by = [...new Set([...(on.get(k.file) ?? []), ...(too.get(k.file) ?? [])])];
      const mine = changes.filter((c) => c.path === k.file);
      kept.push({ ...k, by: k.why === "lines" ? await this.onSameLines(mine, by) : by });
    }
    const done: FolderWorkMoved = {
      result: "moved",
      files,
      kept,
      later: [...later],
      left: [...left].sort(),
    };
    if (dry) return done;
    // What it did in a file that is gone since is out with the file.
    const still = kept.filter((k) => k.why !== "gone").map((k) => k.file);
    if (files.length || (out && still.length < stays.length)) {
      const all = new Map(r.moved);
      // With what went before: Put it back brings back all of it.
      if (out)
        for (const c of await this.changes(`${out}~1`, out)) {
          const held = async (f: StoredFile | null) =>
            f ? ((await this.contents(new Map([[c.path, f]]))).get(c.path) ?? null) : null;
          all.set(c.path, {
            was: await held(c.from),
            now: r.moved.has(c.path) ? (r.moved.get(c.path)?.now ?? null) : await held(c.to),
          });
        }
      const note = still.length ? `\n\n${NOTE}${JSON.stringify({ stays: still })}` : "";
      await this.record([
        [outRef(task.id), await this.keepMoved(all, `Taken out: "${task.title}"${note}`)],
      ]);
    }
    // The person undid all of it by hand already: nothing is left to offer.
    else await this.record(kept.length || out ? [] : runs.map((x) => [x.ref, null]));
    return done;
  }

  /** The files that still hold some of a work that was taken out. */
  async stillIn(taskId: string): Promise<string[]> {
    const out = await this.resolveRef(outRef(taskId));
    return out ? ((await this.noteOf(out)).stays ?? []) : [];
  }

  /** "Put it back": what `takeOut` changed goes back, with what was done since kept. */
  async putBack(task: { id: string; title: string }): Promise<FolderWorkMoved> {
    const out = await this.resolveRef(outRef(task.id));
    if (!out) return { result: "nothing" };
    const changes = FolderWork.back(await this.changes(`${out}~1`, out));
    const r = await this.tryMove(changes, `with ${task.title}`);
    if ("stuck" in r) return { result: "stuck", file: r.stuck };
    const files = [...r.moved.keys()].sort();
    // Nothing of it fits any more: it stays out, and can be tried again.
    await this.record(files.length || !r.kept.length ? [[outRef(task.id), null]] : []);
    return { result: "moved", files, kept: r.kept, later: [], left: [] };
  }

  /**
   * A cancel: the work of the task that nobody accepted goes out of the folder, newest run first,
   * until one that another task ran after (`after`: its id). Undo brings back exactly that.
   */
  async setWorkAside(task: {
    id: string;
    title: string;
  }): Promise<{ files: string[]; kept: StayedFile[]; after: string | null; stuck: string | null }> {
    const accepted = await this.resolveRef(acceptedRef(task.id));
    const all = (await this.hasRef(outRef(task.id))) ? [] : await this.runsOf(didRefs(task.id));
    const at = all.findIndex((r) => r.sha === accepted);
    const runs: typeof all = [];
    let after: string | null = null;
    for (const r of at < 0 ? all : all.slice(0, at)) {
      after = (await this.ranAfter(task.id, r.sha))[0] ?? null;
      if (after) break;
      runs.push(r);
    }
    const none = { files: [], kept: [], after, stuck: null };
    if (!runs.length) return none;
    const changes: FileChange[] = [];
    for (const r of runs) changes.push(...FolderWork.back(await this.changeOf(r.sha)));
    const too = await this.madeByOthersToo(task.id);
    const r = await this.tryMove(leaving(changes, too), null);
    if ("stuck" in r) return { ...none, stuck: r.stuck };
    const files = [...r.moved.keys()].sort();
    const kept = r.kept.filter((k) => k.why !== "gone");
    const refs: [string, string | null][] = [
      [
        setAsideRef(task.id),
        files.length
          ? await this.keepMoved(r.moved, `Set aside: "${task.title}" was cancelled`)
          : null,
      ],
    ];
    if (files.length || !kept.length) {
      const wip = await this.resolveRef(wipRef(task.id));
      refs.push([setAsideWipRef(task.id), wip], [wipRef(task.id), null]);
      for (const x of runs) {
        refs.push([`${didAsideRefs(task.id)}${x.n}`, x.sha]);
        // One with a file that stayed can still be taken out.
        if (!kept.length) refs.push([x.ref, null]);
      }
    }
    await this.record(refs);
    return { ...none, files, kept };
  }

  /** Undo of a cancel: what `setWorkAside` took out goes back. */
  async bringWorkBack(task: { id: string; title: string }): Promise<FolderWorkMoved> {
    const aside = await this.resolveRef(setAsideRef(task.id));
    if (!aside) return { result: "nothing" };
    const changes = FolderWork.back(await this.changes(`${aside}~1`, aside));
    const r = await this.tryMove(changes, `with ${task.title}`);
    if ("stuck" in r) return { result: "stuck", file: r.stuck };
    const files = [...r.moved.keys()].sort();
    if (!files.length && r.kept.length) {
      await this.record([]);
      return { result: "moved", files, kept: r.kept, later: [], left: [] };
    }
    const refs: [string, string | null][] = [
      [setAsideRef(task.id), null],
      [wipRef(task.id), await this.resolveRef(setAsideWipRef(task.id))],
      [setAsideWipRef(task.id), null],
    ];
    for (const x of await this.runsOf(didAsideRefs(task.id)))
      refs.push([`${didRefs(task.id)}${x.n}`, x.sha], [x.ref, null]);
    await this.record(refs);
    return { result: "moved", files, kept: r.kept, later: [], left: [] };
  }

  /** Whether some work of the task is in the folder (`folder_work`). */
  async workState(taskId: string): Promise<FolderWorkState | null> {
    if (await this.hasRef(outRef(taskId))) return "out";
    return (await this.refsUnder(didRefs(taskId))).length ? "in" : null;
  }

  /** The person redoes a done task: its work up to now was accepted, and a cancel leaves it. */
  async acceptWork(taskId: string): Promise<void> {
    const last = (await this.runsOf(didRefs(taskId)))[0];
    if (last) await this.setRef(acceptedRef(taskId), last.sha);
  }
}
