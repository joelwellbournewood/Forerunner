import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

/**
 * Where Forerunner keeps the history of a folder that is the person's own (W1, ADR 0127).
 *
 * A project can work directly in a folder the person chose. Forerunner still needs a history of
 * it: the review reads what a run changed, and a task can be undone. In a folder Forerunner made
 * that history is the folder's own `.git`. In the person's folder it must not be: with no git
 * there Forerunner would leave one behind, and with the person's git there its snapshots would
 * land in their commits and their staging area. So the history of such a folder is a git folder
 * in Forerunner's own data, and git is told both places on every call (`GIT_DIR` and
 * `GIT_WORK_TREE`). Git never adds a `.git` at the top of the work tree, so the person's own is
 * neither read nor written.
 *
 * Every place that runs git in a project's folder asks here (`gitFolderOf`, `gitEnvOf`). A folder
 * nobody named has its `.git`, as before. The names live in memory: whoever hands a person's
 * folder to a run or a review names it first (`keepHistoryOutside`), at each start again.
 */
const outside = new Map<string, string>();

function keyOf(folder: string): string {
  const p = path.normalize(path.resolve(folder)).replace(/(?<=.)[\\/]+$/, "");
  return process.platform === "win32" ? p.toLowerCase() : p;
}

/** From now on, the history of `folder` is the git folder `gitDir` (never inside `folder`). */
export function keepHistoryOutside(folder: string, gitDir: string): void {
  const rel = path.relative(path.resolve(folder), path.resolve(gitDir));
  if (!path.isAbsolute(rel) && rel.split(/[\\/]/)[0] !== "..")
    throw new Error(`the history of ${folder} cannot be kept inside it`);
  outside.set(keyOf(folder), path.resolve(gitDir));
}

/** The git folder outside `folder` that holds its history; null when it has its own `.git`. */
export function historyOutside(folder: string): string | null {
  return outside.get(keyOf(folder)) ?? null;
}

/** The git folder Forerunner uses for `folder`: the one outside it, else its `.git`. */
export function gitFolderOf(folder: string): string {
  return historyOutside(folder) ?? path.join(folder, ".git");
}

/** Whether Forerunner has a git history for `folder` yet. */
export function hasGitFolder(folder: string): boolean {
  return existsSync(gitFolderOf(folder));
}

/** What a git command run in `folder` needs in its environment; empty for a folder with its own `.git`. */
export function gitEnvOf(folder: string): { GIT_DIR?: string; GIT_WORK_TREE?: string } {
  const gitDir = historyOutside(folder);
  return gitDir ? { GIT_DIR: gitDir, GIT_WORK_TREE: path.resolve(folder) } : {};
}

/**
 * The `env` option of a git command run in `folder` (spread into the run's options): the process's
 * own variables and `gitEnvOf`, or nothing, so a folder with its own `.git` runs as before.
 */
export function gitRunEnv(folder: string): { env?: NodeJS.ProcessEnv } {
  return historyOutside(folder) ? { env: { ...process.env, ...gitEnvOf(folder) } } : {};
}

/**
 * A folder of Forerunner's own that a run or a review keeps in the person's folder for a while
 * (`name`, removed afterwards) is hidden from git of their own by a `.gitignore` inside it: the
 * exclude line Forerunner writes goes into its own history, so without this their git shows the
 * files as new, and a `git add -A` of theirs would take them. Nothing in a folder Forerunner made.
 */
export function hideFromPersonsGit(folder: string, name: string): void {
  if (!historyOutside(folder)) return;
  mkdirSync(path.join(folder, name), { recursive: true });
  writeFileSync(path.join(folder, name, ".gitignore"), "*\n");
}
