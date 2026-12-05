/**
 * w8f-start-money (W8e-left-9): a start kept for later that the month's cap refused when its
 * time came. The wake drops the kept start (no session, no money) and records here, on the
 * project's `summary_cache`, the fact: when it was due, whose start it was and the budget it
 * would have run with. The project's line and the Overview's Next say it did not start and why
 * until the next session of the project starts. Persisted, so a restart says the same.
 *
 * fixup-w8f-start-money (the review of w8f-start-money, design §5 rule 4 "True now. Computed when
 * written or shown"): only the fact is stored; the words are computed when shown, from what is
 * left of the month's cap at that moment (`startMissedNow`). Before, the words were written once
 * at the reset and kept saying "this month's cap has CHF 2.40 left" after the person raised the
 * cap, and after the month turned.
 */
import { formatChf as formatChfMicro } from "@forerunner/billing";
import { ForerunnerError } from "@forerunner/platform";
import type { JsonObject, ProjectRow, StateStore } from "@forerunner/state";
import { startMissedWords } from "../daemon/start-words.ts";
import { clockTime } from "./credential-wait.ts";

/** The key on `project.summary_cache` of a kept start the month's cap refused. */
export const START_MISSED_KEY = "start_missed";

export interface StartMissed {
  /** When the start was due (ISO). */
  at: string;
  /** The person's session waiting to go on (else a Start kept for the reset). */
  continuation: boolean;
  /** The budget it would have run with, which the month's cap refused (USD micro). */
  budgetUsdMicro: number;
}

/** A project's kept start the month's cap refused, read-only; null when none. */
export function startMissedOf(
  project: Pick<ProjectRow, "summary_cache"> | null | undefined,
): StartMissed | null {
  const raw = (project?.summary_cache as JsonObject | undefined)?.[START_MISSED_KEY];
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const { at, continuation, budgetUsdMicro } = raw as Record<string, unknown>;
  return typeof at === "string" &&
    typeof budgetUsdMicro === "number" &&
    Number.isFinite(budgetUsdMicro)
    ? { at, continuation: continuation === true, budgetUsdMicro }
    : null;
}

/**
 * The words of a missed start now (exact text in `startMissedWords`): with what is left of the
 * month's cap now below its budget, the line and Next name the figure left now; once the budget
 * fits (the cap was raised, or the month turned), no line, and Next keeps the missed fact with
 * no figure. `leftUsdMicro` null: no cap now, so it fits.
 */
export function startMissedNow(
  missed: StartMissed,
  o: {
    leftUsdMicro: number | null;
    /** sk-carried-nc (W8j-mg4-loglines): the CHF left as booked (`monthLeftMoney`), when read. */
    leftChfMicro?: number | null;
    chfPerUsd: number;
    timezone: string | undefined;
    nowMs: number;
    formatChf: (usdMicro: number) => string;
  },
): { status: string | null; next: string } {
  const short = o.leftUsdMicro !== null && missed.budgetUsdMicro > o.leftUsdMicro;
  return startMissedWords({
    continuation: missed.continuation,
    at: clockTime(missed.at, o.timezone, o.nowMs),
    leftChf:
      short && o.leftUsdMicro !== null
        ? typeof o.leftChfMicro === "number"
          ? formatChfMicro(o.leftChfMicro)
          : o.formatChf(o.leftUsdMicro)
        : null,
    budgetChf: o.formatChf(missed.budgetUsdMicro),
  });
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
