/**
 * Files a command leaves behind (live-early, W8j-lce-pycache-repo). On a GitHub project both
 * pull requests of a plan carried `tests/__pycache__/*.pyc` that the coder's pytest left, and
 * the critic accepted them: a task's clone kept only Forerunner's own folders out of `git add
 * -A`, no command ran with Python's bytecode cache off, and no review rule looked for caches.
 *
 * One list, three uses:
 * - `COMMAND_CACHE_PATTERNS`: the lines a clone Forerunner commits in keeps out of git through
 *   its own `.git/info/exclude` (`excludeCommandCaches` in `@forerunner/capabilities`), never
 *   through the person's `.gitignore`;
 * - `COMMAND_ENV`: what every command a run starts gets (the process sandbox, the container
 *   sandbox, Claude Code's own Bash), so Python writes no `__pycache__` to begin with;
 * - `commandCachesIn`: the critic's finding for a change that still holds one (`git add -f`, a
 *   repository whose `.gitignore` lets one in).
 *
 * Caches only: an install folder (`node_modules/`, `.venv/`) is the project's call, since some
 * repositories track one; a project without a repository gets those too in the `.gitignore`
 * Forerunner writes into its own folder (`WORKSPACE_GITIGNORE`).
 */

/** The `.git/info/exclude` lines: caches a test, a type check or the OS leaves. */
export const COMMAND_CACHE_PATTERNS: readonly string[] = [
  "__pycache__/",
  "*.py[cod]",
  ".pytest_cache/",
  ".mypy_cache/",
  ".ruff_cache/",
  ".DS_Store",
  "Thumbs.db",
];

/** The environment every command of a run gets: Python writes no bytecode cache. */
export const COMMAND_ENV: Readonly<Record<string, string>> = { PYTHONDONTWRITEBYTECODE: "1" };

const CACHE_FOLDERS = new Set(["__pycache__", ".pytest_cache", ".mypy_cache", ".ruff_cache"]);
const CACHE_FILE = /(\.py[cod]$)|(^\.DS_Store$)|(^Thumbs\.db$)/;

/** Whether a path (repository-relative, either slash) is a cache a command left. */
export function isCommandCache(path: string): boolean {
  const parts = path.replace(/\\/g, "/").split("/").filter(Boolean);
  const name = parts.at(-1) ?? "";
  return parts.slice(0, -1).some((p) => CACHE_FOLDERS.has(p)) || CACHE_FILE.test(name);
}

/** The paths that are caches a command left, in their order. */
export function commandCachesIn(paths: readonly string[]): string[] {
  return paths.filter(isCommandCache);
}
