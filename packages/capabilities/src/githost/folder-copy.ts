import { randomUUID } from "node:crypto";
import { constants, type Stats } from "node:fs";
import {
  copyFile,
  lstat,
  mkdir,
  open,
  readdir,
  readlink,
  rename,
  rm,
  rmdir,
  symlink,
  utimes,
} from "node:fs/promises";
import {
  dirname,
  isAbsolute,
  isInside,
  join,
  linkOnTheWay,
  relative,
  resolve,
} from "@forerunner/platform";

/**
 * A copy of a project's folder for a task that works beside another one (ADR 0136): the files as
 * they are now, those `.gitignore` names too, so a check finds what is installed there. Its git
 * history stays outside it (`keepHistoryOutside`), as the folder's own does.
 */

/** Above these a copy would take longer than it saves: tasks there run one after the other. */
export const COPY_MAX_FILES = 20_000;
export const COPY_MAX_BYTES = 500 * 1024 * 1024;

interface Entry {
  path: string;
  st: Stats;
}

/** Everything in the folder, folders before what is in them; null when it is too much to copy. */
async function listOf(
  root: string,
  max: { files: number; bytes: number },
): Promise<Entry[] | null> {
  const out: Entry[] = [];
  const todo = [""];
  let bytes = 0;
  for (let dir = todo.pop(); dir !== undefined; dir = todo.pop()) {
    for (const name of await readdir(join(root, dir)).catch(() => [])) {
      const path = dir ? `${dir}/${name}` : name;
      const st = await lstat(join(root, path)).catch(() => null);
      if (!st || !(st.isFile() || st.isDirectory() || st.isSymbolicLink())) continue;
      out.push({ path, st });
      if (st.isFile()) bytes += st.size;
      if (out.length > max.files || bytes > max.bytes) return null;
      if (st.isDirectory()) todo.push(path);
    }
  }
  return out;
}

export async function copyFits(
  dir: string,
  max = { files: COPY_MAX_FILES, bytes: COPY_MAX_BYTES },
): Promise<boolean> {
  return (await listOf(dir, max)) !== null;
}

/** What a file was: enough to see that somebody changed it since, without reading it. */
type Mark = string;
/** Each file of the folder when the copy was made, as it was there and as it is in the copy. */
export type CopyMarks = Record<string, [folder: Mark, copy: Mark]>;

const markOf = (st: Stats, link: string | null): Mark =>
  link !== null ? `link ${link}` : st.isDirectory() ? "folder" : `${st.size} ${st.mtimeMs}`;

async function markAt(abs: string): Promise<Mark | null> {
  const st = await lstat(abs).catch(() => null);
  return st && markOf(st, st.isSymbolicLink() ? await readlink(abs).catch(() => "") : null);
}

/** A link's target: one with a full path into `from` goes to the same place in `to`. */
function targetIn(target: string, from: string, to: string): string {
  const at = resolve(target);
  if (!isAbsolute(target) || !(at === resolve(from) || isInside(from, at))) return target;
  return join(to, relative(from, at));
}

async function eachOf<T>(list: readonly T[], fn: (item: T) => Promise<void>): Promise<void> {
  let at = 0;
  const next = async () => {
    while (at < list.length) await fn(list[at++] as T);
  };
  await Promise.all(Array.from({ length: 8 }, next));
}

/**
 * `from`'s files in the new folder `to`, with the marks that tell later what changed on either
 * side; one that is gone or in use meanwhile is left out. Null: it is too much to copy.
 */
export async function copyFolder(from: string, to: string): Promise<CopyMarks | null> {
  const list = await listOf(from, { files: COPY_MAX_FILES, bytes: COPY_MAX_BYTES });
  if (!list) return null;
  await mkdir(to, { recursive: true });
  for (const e of list) if (e.st.isDirectory()) await mkdir(join(to, e.path), { recursive: true });
  const marks: CopyMarks = {};
  await eachOf(
    list.filter((e) => !e.st.isDirectory()),
    async (e) => {
      const [src, dest] = [join(from, e.path), join(to, e.path)];
      try {
        const was = (await markAt(src)) as Mark;
        if (e.st.isSymbolicLink()) await symlink(targetIn(await readlink(src), from, to), dest);
        else {
          // Shares the bytes on a disk that can, so a big folder costs next to nothing.
          await copyFile(src, dest, constants.COPYFILE_FICLONE);
          await utimes(dest, e.st.atime, e.st.mtime);
        }
        marks[e.path] = [was, (await markAt(dest)) as Mark];
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === "ENOSPC") throw err;
      }
    },
  );
  return marks;
}

/** What a task changed in its copy that the history there does not hold. */
export interface OutsideHistory {
  /** Made or changed. */
  written: string[];
  gone: string[];
  /**
   * New Python environments: their files name the copy's place, so they work nowhere else. Not
   * brought back; the next command that needs one makes it again.
   */
  leftOut: string[];
}

/** `covered`: the files the history holds; `skip`: names at the top that are not the project's. */
export async function changedOutside(
  copy: string,
  marks: CopyMarks,
  covered: ReadonlySet<string>,
  skip: readonly string[],
): Promise<OutsideHistory> {
  const all = (await listOf(copy, { files: Infinity, bytes: Infinity })) ?? [];
  const mine = (path: string) => !covered.has(path) && !skip.includes(path.split("/")[0] as string);
  const files = all.filter((e) => !e.st.isDirectory());
  const there = new Set(files.map((e) => e.path));
  const leftOut = files
    .filter((e) => e.path.endsWith("/pyvenv.cfg") && !marks[e.path] && mine(e.path))
    .map((e) => dirname(e.path));
  const written: string[] = [];
  await eachOf(
    files.filter((e) => mine(e.path) && !leftOut.some((d) => e.path.startsWith(`${d}/`))),
    async (e) => {
      if ((await markAt(join(copy, e.path))) !== marks[e.path]?.[1]) written.push(e.path);
    },
  );
  return {
    written: written.sort(),
    gone: Object.keys(marks).filter((p) => mine(p) && !there.has(p)),
    leftOut: leftOut.sort(),
  };
}

async function sameFile(a: string, b: string): Promise<boolean> {
  const [x, y] = [await markAt(a), await markAt(b)];
  if (!x || !y || x === "folder" || y === "folder") return x === y;
  if (x.startsWith("link ") || y.startsWith("link ")) return x === y;
  if (x.split(" ")[0] !== y.split(" ")[0]) return false;
  const [p, q] = [await open(a), await open(b)];
  try {
    const [m, n] = [Buffer.alloc(1 << 20), Buffer.alloc(1 << 20)];
    for (;;) {
      const [i, j] = [(await p.read(m, 0, m.length)).bytesRead, (await q.read(n)).bytesRead];
      if (i !== j || !m.subarray(0, i).equals(n.subarray(0, j))) return false;
      if (!i) return true;
    }
  } finally {
    await p.close();
    await q.close();
  }
}

/** Those of `paths` that somebody else changed in the folder since the copy was made. */
export async function changedThere(
  copy: string,
  folder: string,
  marks: CopyMarks,
  paths: readonly string[],
): Promise<string[]> {
  const out: string[] = [];
  await eachOf(paths, async (path) => {
    const under = path.includes("/") && linkOnTheWay(folder, dirname(join(folder, path)));
    const now = under ? "link" : await markAt(join(folder, path));
    if (now === (marks[path]?.[0] ?? null)) return;
    if (!(await sameFile(join(copy, path), join(folder, path)))) out.push(path);
  });
  return out.sort();
}

/** These changes of the copy, in the folder; the ones that could not be written are returned. */
export async function bringOutside(
  copy: string,
  folder: string,
  what: { written: readonly string[]; gone: readonly string[] },
): Promise<string[]> {
  const failed: string[] = [];
  await eachOf(what.written, async (path) => {
    const [src, dest] = [join(copy, path), join(folder, path)];
    const temp = join(dirname(dest), `.forerunner-${randomUUID().slice(0, 8)}.tmp`);
    try {
      await mkdir(dirname(dest), { recursive: true });
      const st = await lstat(src);
      if (st.isSymbolicLink()) await symlink(targetIn(await readlink(src), copy, folder), temp);
      else await copyFile(src, temp, constants.COPYFILE_FICLONE);
      await rename(temp, dest);
    } catch {
      await rm(temp, { force: true }).catch(() => undefined);
      failed.push(path);
    }
  });
  for (const path of what.gone) {
    try {
      await rm(join(folder, path), { force: true });
      for (let d = dirname(path); d && d !== "."; d = dirname(d)) await rmdir(join(folder, d));
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      if (code !== "ENOTEMPTY" && code !== "EEXIST" && code !== "ENOENT") failed.push(path);
    }
  }
  return failed.sort();
}
