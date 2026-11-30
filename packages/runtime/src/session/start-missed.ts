/**
 * w8f-start-money (W8e-left-9): a start kept for later that the month's cap refused when its
 * time came. The wake drops the kept start (no session, no money) and records here, on the
 * project's `summary_cache`, what the project's line and the Overview's Next say until the next
 * session of the project starts: that it did not start and why. Before, the wake's own path left
 * the kept start in place and the project kept saying "A session of X starts at 15:00." after
 * 15:00. Persisted, so a restart says the same.
 */
import { ForerunnerError } from "@forerunner/platform";
import type { JsonObject, ProjectRow, StateStore } from "@forerunner/state";

/** The key on `project.summary_cache` of a kept start the month's cap refused. */
export const START_MISSED_KEY = "start_missed";

export interface StartMissed {
  /** When the start was due (ISO). */
  at: string;
  /** The project's status line (at most 80 characters). */
  status: string;
  /** The first line of the Overview's Next, one sentence. */
  next: string;
}

/**
 * The words of a kept start (or the person's session waiting to go on) the month's cap refused at
 * its time, exact text: `at` is the clock time in the person's zone, the figures as `formatChf`
 * writes them.
 */
export function startMissedWords(o: {
  continuation: boolean;
  at: string;
  leftChf: string;
  budgetChf: string;
}): Pick<StartMissed, "status" | "next"> {
  return {
    status: `Not started at ${o.at}: this month's cap has ${o.leftChf} left`,
    next: o.continuation
      ? `Your session did not go on at ${o.at}: this month's cap has ${o.leftChf} left, less than its ${o.budgetChf} budget.`
      : `Your Start at ${o.at} did not run: this month's cap has ${o.leftChf} left, less than its ${o.budgetChf} budget.`,
  };
}

/** A project's kept start the month's cap refused, read-only; null when none. */
export function startMissedOf(
  project: Pick<ProjectRow, "summary_cache"> | null | undefined,
): StartMissed | null {
  const raw = (project?.summary_cache as JsonObject | undefined)?.[START_MISSED_KEY];
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const { at, status, next } = raw as Record<string, unknown>;
  return typeof at === "string" && typeof status === "string" && typeof next === "string"
    ? { at, status, next }
    : null;
}

/** Change `summary_cache` with the version check (a write another beat is read again). */
async function changeCache(
  store: Pick<StateStore, "project">,
  projectId: string,
  change: (cache: JsonObject) => JsonObject | null,
): Promise<void> {
  for (let attempt = 1; attempt <= 8; attempt++) {
    const row = await store.project.get(projectId);
    if (!row) return;
    const next = change({ ...((row.summary_cache ?? {}) as JsonObject) });
    if (next === null) return;
    try {
      await store.project.update(row.id, row.version, { summary_cache: next });
      return;
    } catch (e) {
      if (e instanceof ForerunnerError && e.code === "version_conflict") continue;
      throw e;
    }
  }
}

/** Record a kept start the month's cap refused (the newest one is said). */
export async function noteStartMissed(
  store: Pick<StateStore, "project">,
  projectId: string,
  missed: StartMissed,
): Promise<void> {
  await changeCache(store, projectId, (cache) => ({
    ...cache,
    [START_MISSED_KEY]: { ...missed } as unknown as JsonObject,
  }));
}

/** The next session of the project started: its words are no longer said. */
export async function dropStartMissed(
  store: Pick<StateStore, "project">,
  projectId: string,
): Promise<void> {
  await changeCache(store, projectId, (cache) => {
    if (!(START_MISSED_KEY in cache)) return null;
    const { [START_MISSED_KEY]: _gone, ...rest } = cache;
    return rest;
  });
}
