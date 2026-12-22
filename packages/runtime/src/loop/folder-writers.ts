import { createHash, randomUUID } from "node:crypto";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { lstat, readdir, readFile } from "node:fs/promises";
import type {
  ChangedByOthers,
  FolderSteps,
  SeenChange,
  SeenVersion,
} from "@forerunner/capabilities";
import { currentPlatform, isAbsolute, isInside, join, resolve } from "@forerunner/platform";

/**
 * Who changed a file in a folder the person works in too (W1, ADR 0127). A project can be worked
 * on in the person's own folder, so while a task runs the person may save a file of theirs there,
 * or the very page the agent is changing. What they changed is not the task's work: the review
 * must not judge it, and a cancel or Take this work out must not take it away.
 *
 * Every model call and every step of a run passes the enforcement hooks on both drivers. The
 * folder is looked at when a step that can write begins and when it has ended: what is different
 * between two steps is someone else's, what is different after a step is the task's. A step that
 * writes one file (Write, Edit) names it, so only that file is read; around a command, which can
 * write anywhere, every file's size and times are. A command left running in the background, and
 * a step that never reported its end, count as going on until the run is over.
 *
 * What is seen is kept on disk as well (`keep`), with a copy of each version, so a run the app
 * died in is told apart from what the person did afterwards (`recover`).
 */

/** A file above this size is not copied: a change of it is the task's, or theirs, as a whole. */
const READ_MAX_BYTES = 5 * 1024 * 1024;
/** More files than this changed by one command are the task's, and are not copied either. */
const COPIES_PER_LOOK = 2_000;
/** How often a run says that it goes on (`alive`), and how old that may be when the app dies. */
const ALIVE_MS = 5_000;
/** Folders a command fills with files that are no one's work. */
const NOT_LOOKED_INTO = new Set([
  ".git",
  "node_modules",
  ".venv",
  "venv",
  "__pycache__",
  ".pytest_cache",
]);

/** A version of a file: the name of its copy, null (not there), undefined (not known). */
type Version = string | null | undefined;

interface Seen {
  file: string;
  /** What someone else made of it, from which version to which. */
  changes: { from: Version; to: string | null }[];
  /** As the first step that named it found it (undefined: no step did), and its place in `changes`. */
  first?: Version;
  firstAt?: number;
  last: Version;
  byTask: boolean;
  /** Too big to copy, or one of very many: no lines to tell apart. */
  whole: boolean;
  /** Steps that write it, going on now. */
  writing: number;
}

interface Saved {
  files: Seen[];
  commands: number;
  unseen: string[];
}

interface Watched {
  dir: string;
  /** The same with every link and short name on the way followed: a step may name it so. */
  real: string;
  keep: string;
  leaveOut: ReadonlySet<string>;
  /** A model call or a step of the run came by here: what no step wrote is not the run's. */
  hooked: boolean;
  list: Map<string, string>;
  seen: Map<string, Seen>;
  commands: number;
  /** Files a command changed, by what the folder's list says. */
  unseen: Set<string>;
  alive: NodeJS.Timeout;
  /** One look at a time. */
  turn: Promise<unknown>;
}

const anyCase = () => currentPlatform() === "windows" || currentPlatform() === "macos";
/** A file's key: Windows and macOS name one file in any case. */
const keyOf = (path: string): string => (anyCase() ? path.toLowerCase() : path);

export class FolderWriters implements FolderSteps {
  private readonly folders = new Map<string, Watched>();

  async begin(dir: string, keep: string, leaveOut: readonly string[]): Promise<void> {
    mkdirSync(keep, { recursive: true });
    const alive = join(keep, "alive");
    writeFileSync(alive, "");
    const timer = setInterval(() => {
      const now = new Date();
      try {
        utimesSync(alive, now, now);
      } catch {
        // The next one says it.
      }
    }, ALIVE_MS);
    timer.unref();
    const w: Watched = {
      ...{
        dir: resolve(dir),
        real: realpathSync(dir),
        keep,
        leaveOut: new Set(leaveOut),
        hooked: false,
      },
      ...{ list: new Map(), seen: new Map(), commands: 0, unseen: new Set() },
      ...{ alive: timer, turn: Promise.resolve() },
    };
    w.list = await listOf(w);
    clearInterval(this.folders.get(keyOf(w.dir))?.alive);
    this.folders.set(keyOf(w.dir), w);
    this.save(w);
  }

  /** A model call or a step of a run in `cwd`: its hooks see everything it does. */
  passed(cwd: string | undefined): void {
    const w = cwd ? this.watched(cwd) : null;
    if (w) w.hooked = true;
  }

  /**
   * A step that can write begins in `cwd`; call the returned function when it has ended. `writes`:
   * the files it writes and nothing else; absent for a command, which can write anywhere.
   */
  async step(
    cwd: string,
    writes?: readonly string[],
    opts: { staysOpen?: boolean } = {},
  ): Promise<() => Promise<void>> {
    const w = this.watched(cwd);
    if (!w) return async () => undefined;
    w.hooked = true;
    if (!writes) {
      await this.inTurn(w, async () => {
        await this.look(w, w.commands ? "task" : "person");
        w.commands++;
      });
      return () =>
        this.inTurn(w, async () => {
          await this.look(w, "task");
          if (!opts.staysOpen) w.commands--;
        });
    }
    const files = writes
      .map((p) => (isAbsolute(p) ? resolve(p) : resolve(cwd, p)))
      .flatMap((abs) => relativeTo(w.dir, abs) ?? relativeTo(w.real, abs) ?? []);
    await this.inTurn(w, async () => {
      for (const f of files) {
        const known = w.seen.has(keyOf(f));
        // Beside a command that goes on, no one can say who changed it.
        const same = !known && (await statOf(w.dir, f)) === (w.list.get(f) ?? null);
        const s = await this.note(w, f, w.commands || same ? "unknown" : "person");
        if (!known) Object.assign(s, { first: s.last, firstAt: s.changes.length });
        s.writing++;
      }
    });
    return () =>
      this.inTurn(w, async () => {
        for (const f of files) {
          const s = await this.note(w, f, "task");
          s.writing = Math.max(0, s.writing - 1);
        }
      });
  }

  async end(dir: string, files: readonly string[]): Promise<ChangedByOthers> {
    const w = this.folders.get(keyOf(resolve(dir)));
    if (!w) return nothing();
    clearInterval(w.alive);
    await this.inTurn(w, () => this.look(w, w.commands ? "task" : "person"));
    this.folders.delete(keyOf(w.dir));
    // No step of it was seen at all: everything is the run's.
    return w.hooked ? told(w, files) : nothing();
  }

  async recover(dir: string, keep: string, files: readonly string[]): Promise<ChangedByOthers> {
    let saved: Saved = { files: [], commands: 0, unseen: [] };
    let alive = 0;
    try {
      saved = JSON.parse(readFileSync(join(keep, "seen.json"), "utf8")) as Saved;
      alive = lstatSync(join(keep, "alive")).mtimeMs + ALIVE_MS;
    } catch {
      // Nothing was kept: the run had not begun a step.
    }
    const w = {
      dir: resolve(dir),
      keep,
      seen: new Map(saved.files.map((s) => [keyOf(s.file), s])),
      unseen: new Set(saved.unseen),
      commands: saved.commands,
    } as Watched;
    // Since the last look: a command that went on when the app died wrote it, or a step did, if
    // it was written before that; the person did, if after.
    const names = new Map([...files, ...saved.files.map((s) => s.file)].map((f) => [keyOf(f), f]));
    for (const f of names.values()) {
      const at = changedAt(join(w.dir, ...f.split("/")));
      const going = w.commands > 0 || (w.seen.get(keyOf(f))?.writing ?? 0) > 0;
      const s = w.seen.get(keyOf(f));
      if (s) s.writing = 0;
      await this.note(w, f, going && at !== null && at <= alive ? "task" : "person");
    }
    return told(w, files);
  }

  private watched(cwd: string): Watched | null {
    const at = resolve(cwd);
    for (const w of this.folders.values())
      if (keyOf(w.dir) === keyOf(at) || isInside(keyOf(w.dir), keyOf(at))) return w;
    return null;
  }

  private inTurn<T>(w: Watched, fn: () => Promise<T>): Promise<T> {
    const next = w.turn.then(fn).finally(() => this.save(w));
    w.turn = next.catch(() => undefined);
    return next;
  }

  private save(w: Watched): void {
    const file = join(w.keep, "seen.json");
    const saved: Saved = {
      files: [...w.seen.values()],
      commands: w.commands,
      unseen: [...w.unseen],
    };
    try {
      writeFileSync(`${file}.tmp`, JSON.stringify(saved));
      renameSync(`${file}.tmp`, file);
    } catch {
      // Only a run the app dies in reads it.
    }
  }

  /** Every file that is different since the last look is `who`'s. */
  private async look(w: Watched, who: "task" | "person"): Promise<void> {
    const now = await listOf(w);
    const other: string[] = [];
    for (const [f, st] of now) if (w.list.get(f) !== st) other.push(f);
    for (const f of w.list.keys()) if (!now.has(f)) other.push(f);
    for (const [i, f] of other.entries()) {
      const before = w.list.has(f);
      const s = await this.note(w, f, who, i < COPIES_PER_LOOK);
      if (who === "task" && s.byTask && before && s.first === undefined) w.unseen.add(f);
    }
    w.list = now;
  }

  /**
   * The file as it is now, compared with how it was last seen. `unknown`: whoever changed it, no
   * one is named.
   */
  private async note(
    w: Watched,
    file: string,
    who: "task" | "person" | "unknown",
    copy = true,
  ): Promise<Seen> {
    const key = keyOf(file);
    const known = w.seen.get(key);
    const now = await this.version(w, file, copy);
    const s: Seen = known ?? {
      ...{ file, changes: [], last: undefined, byTask: false, whole: false, writing: 0 },
    };
    w.seen.set(key, s);
    if (known && now !== undefined && now === known.last) return s;
    const task = who === "task" || (who === "person" && s.writing > 0);
    if (now === undefined) s.whole = true;
    if (task) s.byTask = true;
    else if (who === "person" && now !== undefined)
      s.changes.push({ from: known ? known.last : undefined, to: now });
    s.last = now;
    return s;
  }

  /** The file's version now, its copy kept; undefined when it is no file to copy. */
  private async version(w: Watched, file: string, copy: boolean): Promise<Version> {
    const abs = join(w.dir, ...file.split("/"));
    try {
      const st = await lstat(abs);
      if (!st.isFile() || st.size > READ_MAX_BYTES) return undefined;
      const bytes = await readFile(abs);
      const name = createHash("sha256").update(bytes).digest("hex");
      const kept = join(w.keep, name);
      if (!existsSync(kept)) {
        if (!copy) return undefined;
        const temp = join(w.keep, `${randomUUID()}.tmp`);
        writeFileSync(temp, bytes);
        renameSync(temp, kept);
      }
      return name;
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      return code === "ENOENT" || code === "ENOTDIR" ? null : undefined;
    }
  }
}

const nothing = (): ChangedByOthers => ({ files: [], shared: [], hidden: [], unseen: [] });

/** What was seen, as the executor takes it: of `files`, what someone other than the run changed. */
function told(w: Watched, files: readonly string[]): ChangedByOthers {
  const out = nothing();
  const copyOf = (v: Version): SeenVersion => (v ? join(w.keep, v) : v);
  const changesOf = (s: Seen, after = 0): SeenChange[] =>
    s.changes.slice(after).map((c) => ({ from: copyOf(c.from), to: c.to && join(w.keep, c.to) }));
  const listed = new Set(files.map(keyOf));
  for (const file of files) {
    const s = w.seen.get(keyOf(file));
    // Not seen to change: in a folder that is not looked into, which only commands fill.
    if (!s) continue;
    if (!s.byTask && s.writing === 0) out.files.push(file);
    else if (!s.whole && s.changes.length) out.shared.push({ file, changes: changesOf(s) });
  }
  for (const s of w.seen.values()) {
    if (listed.has(keyOf(s.file)) || !s.byTask || s.first === s.last) continue;
    if (s.first !== undefined && !s.whole)
      out.hidden.push({
        file: s.file,
        first: copyOf(s.first) ?? null,
        changes: changesOf(s, s.firstAt),
      });
    else if (w.unseen.has(s.file)) out.unseen.push(s.file);
  }
  return out;
}

/** Every file of the folder with its size and times, but in folders no one's work is in. */
async function listOf(w: Pick<Watched, "dir" | "leaveOut">): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const read = async (rel: string): Promise<void> => {
    const entries = await readdir(join(w.dir, ...rel.split("/").filter(Boolean)), {
      withFileTypes: true,
    }).catch(() => []);
    await Promise.all(
      entries.map(async (e) => {
        const path = rel ? `${rel}/${e.name}` : e.name;
        if (e.isDirectory()) {
          if (!NOT_LOOKED_INTO.has(e.name) && !w.leaveOut.has(path)) await read(path);
          return;
        }
        const st = await statOf(w.dir, path);
        if (st) out.set(path, st);
      }),
    );
  };
  await read("");
  return out;
}

/** A file's size and times (a copy or a rename changes the last one); null when not there. */
async function statOf(dir: string, path: string): Promise<string | null> {
  const st = await lstat(join(dir, ...path.split("/"))).catch(() => null);
  return st && `${st.size}:${st.mtimeMs}:${st.ctimeMs}`;
}

/** `abs` from `dir`, with "/" on every computer; null when it is not in it. */
function relativeTo(dir: string, abs: string): string | null {
  if (!isInside(keyOf(dir), keyOf(abs))) return null;
  return abs.slice(dir.length).replaceAll("\\", "/").replace(/^\/+/, "");
}

/** When the file was last changed in any way, a copy or a rename of an old one included. */
function changedAt(abs: string): number | null {
  const st = lstatSync(abs, { throwIfNoEntry: false });
  return st ? Math.max(st.mtimeMs, st.ctimeMs) : null;
}
