import { execFile } from "node:child_process";
import { copyFile, lstat, mkdir, readdir, rm, writeFile } from "node:fs/promises";
import { NEVER_PUSHED } from "@forerunner/capabilities";
import {
  COMMAND_CACHE_PATTERNS,
  dirname,
  errorMessage,
  gitEnvOf,
  hasGitFolder,
  isInside,
  join,
} from "@forerunner/platform";
import { HELPER_DEPENDENCY_CAP_BYTES, HELPERS_DIR, HELPERS_GIT_DIR } from "./limits.ts";

/**
 * helpers-core (HL-5, ADR 0125): a helper's own copy of its parent's working state. A standalone
 * folder of plain files, never a linked worktree and never a clone with `.git` inside it:
 *
 * - the file list is read without writing anything (`git ls-files -z --cached --others
 *   --exclude-standard`, no index write); a tracked file missing from the folder is the parent's
 *   deletion and stays out; the never-pushed folders (Local only, Forerunner's own) and every
 *   run's skills copy stay out; a folder without git is walked by the same rules;
 * - every file is copied as a plain file; a link is never followed or made, neither the file
 *   itself nor a folder on its way (a tracked path under a folder the parent replaced with a link
 *   to elsewhere stays out), and a link the helper makes in its copy never reaches its patch;
 * - its git data is a fresh repository Forerunner makes outside the copy, at
 *   `<worktrees>/helpers-git/<helper run>`, outside the helper's and the parent's tokens and never
 *   mounted, with one "snapshot" commit; nothing of the parent's `.git` is written, shared or
 *   linked;
 * - Forerunner's own git steps there run with the system and global config off, hooks pointed at
 *   an empty folder, the file system monitor off, no external diff or text conversion, and the
 *   git data's own `info/attributes` (which outranks every `.gitattributes`) unsetting filters,
 *   diff drivers and line-end conversion for every path, so no file the helper wrote (a
 *   `.gitattributes` naming a filter, a planted `.git` file, a nested repository) and no filter a
 *   config names can make a command run on this computer (helpers-visible, check2);
 * - the caches a command leaves are kept out of the patch (`COMMAND_CACHE_PATTERNS` in the git
 *   data's own `info/exclude`, as `excludeCommandCaches` does for a task's clone).
 *
 * The snapshot is taken from inside the parent's run, which holds its folder's lock for the
 * whole run; no second lock is taken (the lock is not re-entrant).
 */

/** Where a run's helpers' copies and their git data live, under the worktrees root. */
export function helpersRootOf(worktreesRoot: string): { copies: string; gitData: string } {
  return {
    copies: join(worktreesRoot, HELPERS_DIR),
    gitData: join(worktreesRoot, HELPERS_GIT_DIR),
  };
}

/** The parent run's own helpers folder: what its token gains when it may ask for helpers. */
export function parentHelpersFolder(helpersRoot: string, parentRunId: string): string {
  return join(helpersRoot, safeSegment(parentRunId));
}

/** Folders a dependency install leaves, copied only for a helper that may run commands. */
export const DEPENDENCY_DIRS: readonly string[] = [
  "node_modules",
  ".venv",
  "venv",
  "vendor",
  ".bundle",
  "target",
];

/**
 * helpers-visible (check2): the git data's own `info/attributes`, which outranks every
 * `.gitattributes` in the copy: no filter (a clean or process command), no diff driver (a
 * textconv or diff command), no ident, encoding or line-end conversion for any path. The snapshot
 * and the patch are the files' bytes.
 */
export const HELPER_GIT_ATTRIBUTES = "* !filter !diff !ident !working-tree-encoding !text !eol\n";

/** Folders never copied into a helper's copy (git data, skills copies of any run). */
const NEVER_COPIED = new Set([".git", ".forerunner-skills"]);

export interface HelperCopy {
  /** The helper's working folder (its only path). */
  dir: string;
  /** Forerunner's own git data for it, outside every token and mount. */
  gitDir: string;
  /** When the snapshot was taken (ISO). */
  snapshotAt: string;
  /** The files copied. */
  files: number;
  /** Dependency folders left out (over the cap, or the helper runs no command). */
  leftOut: string[];
}

export interface MakeCopyInput {
  /** The parent's working folder (its worktree, the project's folder, or its own SDK folder). */
  source: string;
  /** `<worktrees>/helpers` and `<worktrees>/helpers-git`. */
  root: { copies: string; gitData: string };
  parentRunId: string;
  helperRunId: string;
  /** Whether the helper may run commands (its dependency folders are copied then). */
  commands: boolean;
  nowIso: string;
  /** Test seam: the dependency cap. */
  dependencyCapBytes?: number;
}

/** The environment of Forerunner's own git steps on a copy: no config but the given one. */
export function isolatedGitEnv(emptyConfig: string): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const [k, v] of Object.entries(process.env)) {
    // Any variable that points git somewhere else (GIT_DIR, GIT_WORK_TREE, GIT_CONFIG_*, ...)
    // stays out: the steps below name every place themselves.
    if (!k.toUpperCase().startsWith("GIT_")) env[k] = v;
  }
  env.GIT_CONFIG_NOSYSTEM = "1";
  env.GIT_CONFIG_GLOBAL = emptyConfig;
  env.GIT_TERMINAL_PROMPT = "0";
  env.GIT_OPTIONAL_LOCKS = "0";
  return env;
}

/** The `-c` options every step carries: hooks in an empty folder, no monitor, long paths. */
function safeConfig(emptyHooks: string): string[] {
  return [
    "-c",
    `core.hooksPath=${emptyHooks}`,
    "-c",
    "core.fsmonitor=false",
    "-c",
    "core.longpaths=true",
    "-c",
    "core.autocrlf=false",
    "-c",
    "core.symlinks=false",
    "-c",
    "diff.external=",
    "-c",
    "user.name=Forerunner",
    "-c",
    "user.email=helper@forerunner.invalid",
    "-c",
    "commit.gpgsign=false",
  ];
}

function git(
  args: string[],
  opts: { cwd: string; env: NodeJS.ProcessEnv; maxBuffer?: number },
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    execFile(
      "git",
      args,
      {
        cwd: opts.cwd,
        env: opts.env,
        encoding: "buffer",
        maxBuffer: opts.maxBuffer ?? 256 * 1024 * 1024,
        windowsHide: true,
      },
      (err, stdout, stderr) => {
        if (err) {
          const why = Buffer.isBuffer(stderr) ? stderr.toString("utf8").trim() : "";
          reject(
            new Error(
              `git ${args.find((a) => !a.startsWith("-")) ?? ""} failed: ${why || err.message}`,
            ),
          );
        } else resolve(stdout as Buffer);
      },
    );
  });
}

/** The ids are the runtime's own; this keeps one path segment whatever they hold. */
function safeSegment(id: string): string {
  return id.replace(/[^A-Za-z0-9._-]/g, "_");
}

/** Whether a relative posix path is one the copy keeps. */
function kept(rel: string): boolean {
  const parts = rel.split("/");
  if (parts.some((p) => p === "" || p === "." || p === "..")) return false;
  if (NEVER_COPIED.has(parts[0] as string) || parts.some((p) => p === ".git")) return false;
  if (NEVER_PUSHED.some((f) => rel === f || rel.startsWith(`${f}/`))) return false;
  return true;
}

/** The parent's files, read without writing: the git list, or a walk where there is no git. */
async function listFiles(source: string, env: NodeJS.ProcessEnv, hooks: string): Promise<string[]> {
  const hasGit = hasGitFolder(source);
  if (hasGit) {
    const out = await git(
      [...safeConfig(hooks), "ls-files", "-z", "--cached", "--others", "--exclude-standard"],
      { cwd: source, env: { ...env, ...gitEnvOf(source) } },
    );
    return [...new Set(out.toString("utf8").split("\0").filter(Boolean))];
  }
  const files: string[] = [];
  const walk = async (dir: string, rel: string) => {
    for (const e of await readdir(dir, { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) {
        // A dependency folder is the dependency step's (copied only for commands, capped).
        if (!kept(r) || DEPENDENCY_DIRS.includes(e.name)) continue;
        await walk(join(dir, e.name), r);
      } else if (e.isFile()) files.push(r);
    }
  };
  await walk(source, "");
  return files;
}

/** Ignored dependency folders at the top of the source, with their size (plain files only). */
async function dependencyFolders(
  source: string,
): Promise<{ rel: string; bytes: number; files: string[] }[]> {
  const out: { rel: string; bytes: number; files: string[] }[] = [];
  for (const name of DEPENDENCY_DIRS) {
    const at = join(source, name);
    let st: Awaited<ReturnType<typeof lstat>>;
    try {
      st = await lstat(at);
    } catch {
      continue;
    }
    if (!st.isDirectory()) continue;
    const files: string[] = [];
    let bytes = 0;
    const walk = async (dir: string, rel: string) => {
      for (const e of await readdir(dir, { withFileTypes: true })) {
        const r = `${rel}/${e.name}`;
        if (e.isDirectory()) await walk(join(dir, e.name), r);
        else if (e.isFile()) {
          files.push(r);
          bytes += (await lstat(join(dir, e.name))).size;
        }
      }
    };
    await walk(at, name);
    out.push({ rel: name, bytes, files });
  }
  return out;
}

/**
 * Whether every folder between the source and a relative file is a plain folder, not a link
 * (helpers-visible, review of helpers-core: a tracked `sub/a.txt` whose `sub` the parent replaced
 * with a link to a folder outside its own was copied from there). Each folder is looked at once
 * per copy.
 */
async function plainFoldersOnTheWay(
  source: string,
  rel: string,
  seen: Map<string, boolean>,
): Promise<boolean> {
  const parts = rel.split("/").slice(0, -1);
  for (let i = 1; i <= parts.length; i++) {
    const folder = parts.slice(0, i).join("/");
    let plain = seen.get(folder);
    if (plain === undefined) {
      plain = await lstat(join(source, ...parts.slice(0, i))).then(
        (st) => st.isDirectory() && !st.isSymbolicLink(),
        () => false,
      );
      seen.set(folder, plain);
    }
    if (!plain) return false;
  }
  return true;
}

/**
 * Copy one relative file as a plain file; a link, a file under a folder that is a link, or a
 * missing file (a deletion) is left out.
 */
async function copyOne(
  source: string,
  dir: string,
  rel: string,
  seen: Map<string, boolean>,
): Promise<boolean> {
  const from = join(source, ...rel.split("/"));
  const to = join(dir, ...rel.split("/"));
  if (!isInside(source, from) || !isInside(dir, to)) return false;
  if (!(await plainFoldersOnTheWay(source, rel, seen))) return false;
  let st: Awaited<ReturnType<typeof lstat>>;
  try {
    st = await lstat(from);
  } catch {
    return false;
  }
  if (!st.isFile()) return false;
  await mkdir(dirname(to), { recursive: true });
  await copyFile(from, to);
  return true;
}

/** The git step's fixed parts for a copy: its own git data and work tree, nothing else. */
function stepArgs(gitDir: string, dir: string, hooks: string): string[] {
  return [`--git-dir=${gitDir}`, `--work-tree=${dir}`, ...safeConfig(hooks)];
}

/** The empty config file and hooks folder the steps use, inside the git data. */
function isolation(gitDir: string): { emptyConfig: string; emptyHooks: string } {
  return {
    emptyConfig: join(gitDir, "forerunner-empty.gitconfig"),
    emptyHooks: join(gitDir, "forerunner-no-hooks"),
  };
}

/** HL-5: make the helper's copy and its snapshot. On any failure nothing is left behind. */
export async function makeHelperCopy(input: MakeCopyInput): Promise<HelperCopy> {
  const dir = join(
    input.root.copies,
    safeSegment(input.parentRunId),
    safeSegment(input.helperRunId),
  );
  const gitDir = join(input.root.gitData, safeSegment(input.helperRunId));
  const { emptyConfig, emptyHooks } = isolation(gitDir);
  try {
    await rm(dir, { recursive: true, force: true });
    await rm(gitDir, { recursive: true, force: true });
    await mkdir(dir, { recursive: true });
    await mkdir(emptyHooks, { recursive: true });
    await writeFile(emptyConfig, "");
    const env = isolatedGitEnv(emptyConfig);
    const listed = (await listFiles(input.source, env, emptyHooks)).filter(kept);
    let files = 0;
    const seen = new Map<string, boolean>();
    for (const rel of listed) if (await copyOne(input.source, dir, rel, seen)) files++;
    // HL-5 (4): dependency folders only for a helper that runs commands, under the cap.
    const leftOut: string[] = [];
    if (input.commands) {
      const cap = input.dependencyCapBytes ?? HELPER_DEPENDENCY_CAP_BYTES;
      let used = 0;
      for (const d of await dependencyFolders(input.source)) {
        if (listed.some((r) => r.startsWith(`${d.rel}/`))) continue;
        if (used + d.bytes > cap) {
          leftOut.push(d.rel);
          continue;
        }
        used += d.bytes;
        for (const rel of d.files) if (await copyOne(input.source, dir, rel, seen)) files++;
      }
    }
    await git(["init", "--quiet", `--separate-git-dir=${gitDir}`, "--template=", dir], {
      cwd: input.root.copies,
      env,
    }).catch(async () => {
      // An older git without --template=: a plain init of the git data alone.
      await git([`--git-dir=${gitDir}`, "init", "--quiet"], { cwd: input.root.copies, env });
    });
    // `--separate-git-dir` leaves a `.git` file in the copy pointing at the git data: it goes, so
    // nothing in the helper's folder names Forerunner's git data.
    await rm(join(dir, ".git"), { force: true });
    await mkdir(join(gitDir, "info"), { recursive: true });
    await writeFile(join(gitDir, "info", "exclude"), `${COMMAND_CACHE_PATTERNS.join("\n")}\n`);
    await writeFile(join(gitDir, "info", "attributes"), HELPER_GIT_ATTRIBUTES);
    await mkdir(emptyHooks, { recursive: true });
    await writeFile(emptyConfig, "");
    const step = stepArgs(gitDir, dir, emptyHooks);
    await git([...step, "add", "-A", "--", "."], { cwd: dir, env });
    await git([...step, "commit", "--quiet", "--allow-empty", "--no-verify", "-m", "snapshot"], {
      cwd: dir,
      env,
    });
    return { dir, gitDir, snapshotAt: input.nowIso, files, leftOut };
  } catch (e) {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
    await rm(gitDir, { recursive: true, force: true }).catch(() => undefined);
    throw new Error(`the helper's copy could not be made: ${errorMessage(e)}`);
  }
}

/**
 * HL-5 (6): the helper's draft, as the diff of its copy against the snapshot. Run with the
 * hooks, the monitor, external diffs, text conversion and every filter off, so nothing the
 * helper planted runs; a link or a nested repository it made is never in it (`resetLinks`).
 * Empty when it changed nothing.
 */
export async function helperPatch(copy: Pick<HelperCopy, "dir" | "gitDir">): Promise<string> {
  const { emptyConfig, emptyHooks } = isolation(copy.gitDir);
  await mkdir(emptyHooks, { recursive: true });
  await writeFile(emptyConfig, "");
  // Written again: whatever filter or diff driver any config names, no path has one (check2).
  await mkdir(join(copy.gitDir, "info"), { recursive: true });
  await writeFile(join(copy.gitDir, "info", "attributes"), HELPER_GIT_ATTRIBUTES);
  const env = isolatedGitEnv(emptyConfig);
  const step = stepArgs(copy.gitDir, copy.dir, emptyHooks);
  await git([...step, "add", "-A", "--", "."], { cwd: copy.dir, env });
  await resetLinks(step, copy.dir, env);
  const out = await git(
    [...step, "diff", "--cached", "--no-ext-diff", "--no-textconv", "--no-color", "HEAD"],
    { cwd: copy.dir, env },
  );
  return out.toString("utf8");
}

/**
 * helpers-visible (check2, never cut): the index entries a link or a nested repository the
 * helper made in its copy would add (modes 120000 and 160000) go back to the snapshot's, so the
 * patch never carries a link (one could point anywhere on this computer once applied) or a
 * nested repository: a new one is left out, and a file the helper replaced with one reads as
 * unchanged.
 */
async function resetLinks(step: string[], cwd: string, env: NodeJS.ProcessEnv): Promise<void> {
  const entries = (await git([...step, "ls-files", "-s", "-z"], { cwd, env }))
    .toString("utf8")
    .split("\0")
    .filter(Boolean);
  const links = entries.flatMap((e) => {
    const tab = e.indexOf("\t");
    return tab > 0 && /^(120000|160000) /.test(e) ? [e.slice(tab + 1)] : [];
  });
  for (let i = 0; i < links.length; i += 100)
    await git(
      [...step, "--literal-pathspecs", "reset", "-q", "HEAD", "--", ...links.slice(i, i + 100)],
      {
        cwd,
        env,
      },
    );
}

/** The copy and its git data go when the helper ends (and the parent's folder once empty). */
export async function removeHelperCopy(copy: Pick<HelperCopy, "dir" | "gitDir">): Promise<void> {
  await rm(copy.dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  await rm(copy.gitDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  const parent = dirname(copy.dir);
  try {
    if ((await readdir(parent)).length === 0) await rm(parent, { recursive: true, force: true });
  } catch {
    // already gone
  }
}

/** At start-up: every helper's copy and git data a crash left behind goes. */
export async function sweepHelperCopies(root: {
  copies: string;
  gitData: string;
}): Promise<number> {
  let gone = 0;
  for (const at of [root.copies, root.gitData]) {
    let names: string[];
    try {
      names = await readdir(at);
    } catch {
      continue;
    }
    for (const n of names) {
      await rm(join(at, n), { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }).catch(
        () => undefined,
      );
      gone++;
    }
  }
  return gone;
}
