/**
 * helpers-core (ADR 0125): the limits of a specialist's helpers, in one place. The owner's
 * question HQ-1 asks whether to keep the two money defaults (option (a) of HQ-1 and HQ-2, the
 * session lead's default until the owner answers): a helper may spend at most a quarter of what
 * its parent's run has left when it starts, and a run may start at most four. The parent always
 * keeps at least three quarters of what it had at each start, so four helpers take at most about
 * 68% of a run's room (1 - 0.75^4) in the worst case.
 */

/** A helper's cap: this share of what its parent's run has left (after the task's review room). */
export const HELPER_SHARE = 0.25;

/** At most this many helpers per run (`helper_limit` after). */
export const HELPERS_PER_RUN = 4;

/** A helper's wall clock: it ends at this, whatever its parent's run has left. */
export const HELPER_TIMEOUT_MS = 15 * 60 * 1000;

/**
 * The parent's run keeps this much of its own time when a helper starts: a helper's timeout is
 * the smaller of `HELPER_TIMEOUT_MS` and what the parent has left less this margin, so a helper
 * never outlives its parent's token.
 */
export const HELPER_MARGIN_MS = 5 * 60 * 1000;

/**
 * Ignored dependency folders (node_modules and the like) are copied into a helper's copy only
 * when the helper may run commands, and only under this size in all (plain copies, never links);
 * above it they are left out and the brief says so. Copy-on-write cloning is the cut line's item.
 */
export const HELPER_DEPENDENCY_CAP_BYTES = 2 * 1024 * 1024 * 1024;

/** The helper's result kept on its Run row (`helper_result`), at most this many characters. */
export const HELPER_RESULT_MAX_CHARS = 20_000;

/** The folder under the worktrees root that holds every run's helpers' copies. */
export const HELPERS_DIR = "helpers";

/** The folder under the worktrees root that holds Forerunner's own git data for each copy. */
export const HELPERS_GIT_DIR = "helpers-git";
