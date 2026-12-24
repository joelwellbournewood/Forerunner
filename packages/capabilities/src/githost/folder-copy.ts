import { constants, existsSync, type Stats } from "node:fs";
import { copyFile, lstat, mkdir, readdir, readlink, symlink, utimes } from "node:fs/promises";
import { dirname, join } from "@forerunner/platform";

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

/** `from`'s files in the new folder `to`; one that is gone or in use meanwhile is left out. */
export async function copyFolder(from: string, to: string): Promise<boolean> {
  const list = await listOf(from, { files: COPY_MAX_FILES, bytes: COPY_MAX_BYTES });
  if (!list) return false;
  await mkdir(to, { recursive: true });
  const files = list.filter((e) => !e.st.isDirectory());
  for (const e of list) if (e.st.isDirectory()) await mkdir(join(to, e.path), { recursive: true });
  let at = 0;
  const next = async () => {
    for (let e = files[at++]; e; e = files[at++]) {
      const dest = join(to, e.path);
      const src = join(from, e.path);
      try {
        if (e.st.isSymbolicLink()) await symlink(await readlink(src), dest);
        else {
          // Shares the bytes on a disk that can, so a big folder costs next to nothing.
          await copyFile(src, dest, constants.COPYFILE_FICLONE);
          await utimes(dest, e.st.atime, e.st.mtime);
        }
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === "ENOSPC") throw err;
      }
    }
  };
  await Promise.all(Array.from({ length: 8 }, next));
  return true;
}

/** A file or folder of the copy that the folder does not have goes there; false: it has one. */
export async function bringNew(from: string, to: string): Promise<boolean> {
  if (existsSync(to)) return false;
  const st = await lstat(from).catch(() => null);
  if (!st) return true;
  await mkdir(dirname(to), { recursive: true });
  if (st.isDirectory()) return copyFolder(from, to);
  await copyFile(from, to, constants.COPYFILE_EXCL);
  return true;
}
