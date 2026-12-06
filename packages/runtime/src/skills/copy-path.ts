/**
 * skills-agents (W8j-skfind-copyshared; ADR 0124 amendment 2026-12-05): where a run's skills
 * copy lives in its working folder, apart from every other run's. Two runs of one project
 * without a repository share its workspace folder; each copies its skills into
 * `.forerunner-skills/<its run key>/`, so a writer running beside a coder has none of the
 * coder's files in its copy, and the hooks refuse a path into another run's copy (a read, a
 * write, a listing). No imports: the hooks and the copy share it.
 */

/** The folder every run's copy is under (`SKILLS_DIR` in capabilities; a test holds them equal). */
export const SKILLS_COPY_DIR = ".forerunner-skills";

/** A run's own folder name under `.forerunner-skills`: its run id, safe as one path segment. */
export function runCopyKey(runId: string): string {
  const key = runId.replace(/[^A-Za-z0-9._-]/g, "-").replace(/^\.+/, "");
  return (key || "run").slice(0, 80);
}

/**
 * True when `path` (absolute or relative, either separator) is inside another run's copy:
 * a `.forerunner-skills` segment followed by a run key that is not this run's. The folder
 * itself and this run's own copy are not.
 */
export function inOtherRunsCopy(path: string, runId: string): boolean {
  const parts = path.split(/[\\/]+/);
  const own = runCopyKey(runId);
  for (let i = 0; i < parts.length - 1; i++) {
    if (parts[i] !== SKILLS_COPY_DIR) continue;
    const next = parts[i + 1];
    if (next && next !== "." && next !== own) return true;
  }
  return false;
}
