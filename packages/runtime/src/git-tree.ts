import { execFile, spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { promisify } from "node:util";
import { dirname } from "@forerunner/platform/paths";
import { walkOrder } from "./skills/skill.ts";

const run = promisify(execFile);

/**
 * A commit's files written without a checkout: git lists the tree and hands over each blob as
 * stored, and the files are written here. Nothing of the repository's or the folder's own git
 * settings runs (a filter, a monitor, a hook), and a name one system refuses cannot fail the
 * whole read. Used for a trusted source of skills (`skills/source-git.ts`) and for a project as
 * it was before a task (`loop/before-task.ts`).
 */

/** One entry of a commit's tree. */
export interface TreeEntry {
  mode: string;
  oid: string;
  size: number;
  /** Posix, from the repository's top. */
  path: string;
}

/** A regular file (not a link, not a submodule). */
export const isRegular = (mode: string) => mode === "100644" || mode === "100755";

/**
 * Every file of `rev`'s tree (`git ls-tree -r -z -l`, read raw), in walk order. `env`: for a
 * folder whose history is kept outside it (`gitRunEnv`).
 */
export async function listTree(
  cwd: string,
  rev: string,
  env?: NodeJS.ProcessEnv,
): Promise<TreeEntry[]> {
  const r = await run("git", ["-c", "core.autocrlf=false", "ls-tree", "-r", "-z", "-l", rev], {
    cwd,
    ...(env ? { env } : {}),
    windowsHide: true,
    maxBuffer: 64 * 1024 * 1024,
  });
  const out: TreeEntry[] = [];
  for (const raw of String(r.stdout).split("\0")) {
    if (!raw) continue;
    const tab = raw.indexOf("\t");
    const [mode = "", , oid = "", size = "0"] = raw.slice(0, tab).split(/\s+/);
    out.push({ mode, oid, size: Number(size) || 0, path: raw.slice(tab + 1) });
  }
  return out.sort((a, b) => walkOrder(a.path, b.path));
}

/**
 * Write each blob, as stored, to its file: one `git cat-file --batch` for all of them (one git
 * process, not one per file). Rejects when git stops early, answers with something not a blob, or
 * runs past `timeoutMs`.
 */
export function writeBlobs(
  cwd: string,
  files: readonly { oid: string; to: string }[],
  timeoutMs: number,
  env?: NodeJS.ProcessEnv,
): Promise<void> {
  if (files.length === 0) return Promise.resolve();
  return new Promise<void>((resolve, reject) => {
    const child = spawn("git", ["cat-file", "--batch"], {
      cwd,
      ...(env ? { env } : {}),
      windowsHide: true,
    });
    let done = 0;
    let need: number | null = null;
    let chunks: Buffer[] = [];
    let have = 0;
    let stderr = "";
    let failed = false;
    const fail = (e: Error) => {
      if (failed) return;
      failed = true;
      clearTimeout(timer);
      child.kill();
      reject(e);
    };
    const timer = setTimeout(() => fail(new Error("git cat-file timed out")), timeoutMs);
    const joined = (): Buffer => {
      const b = chunks.length === 1 ? (chunks[0] as Buffer) : Buffer.concat(chunks, have);
      chunks = [b];
      return b;
    };
    const keep = (b: Buffer) => {
      chunks = [b];
      have = b.length;
    };
    const pump = () => {
      while (!failed && done < files.length) {
        if (need === null) {
          const b = joined();
          const nl = b.indexOf(10);
          if (nl < 0) return;
          const header = b.subarray(0, nl).toString("utf8");
          keep(b.subarray(nl + 1));
          const m = /^[0-9a-f]+ blob (\d+)$/.exec(header);
          if (!m) return fail(new Error(`git cat-file answered: ${header}`));
          need = Number(m[1]);
        }
        if (have < need + 1) return;
        const b = joined();
        const file = files[done] as { oid: string; to: string };
        mkdirSync(dirname(file.to), { recursive: true });
        writeFileSync(file.to, b.subarray(0, need));
        keep(b.subarray(need + 1));
        need = null;
        done += 1;
      }
    };
    child.stdout.on("data", (chunk: Buffer) => {
      chunks.push(chunk);
      have += chunk.length;
      try {
        pump();
      } catch (e) {
        fail(e instanceof Error ? e : new Error(String(e)));
      }
    });
    child.stderr.on("data", (d: Buffer) => {
      stderr += d.toString("utf8");
    });
    child.on("error", (e) => fail(e));
    child.on("close", () => {
      clearTimeout(timer);
      if (failed) return;
      if (done === files.length) resolve();
      else fail(new Error(`git cat-file stopped: ${stderr.trim()}`));
    });
    child.stdin.on("error", () => undefined);
    child.stdin.end(files.map((f) => `${f.oid}\n`).join(""));
  });
}
