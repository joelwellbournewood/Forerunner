import { DEFAULT_CHF_PER_USD } from "@forerunner/billing";
import {
  isSessionReviewRequest,
  loadSessionReviewData,
  SESSION_REVIEW_KEY,
  sessionChecks,
  sessionReviewAnswer,
} from "@forerunner/critic";
import { type Clock, errorMessage, log } from "@forerunner/platform";
import type { FindingRow, HumanRequestRow, JsonObject, StateStore } from "@forerunner/state";
import { chfMicroWords } from "../money-words.ts";

/**
 * The answers of session review requests (spec H.6; U-033), applied from
 * `RuntimeApp.syncApprovals`. The critic files the request for the session's owner when the
 * review needs them (`fileSessionReviewRequest`, `@forerunner/critic`):
 *
 *   "Acknowledge" -> the review's open findings are marked `wontfix` (seen; the session is over
 *       and has nothing left to fix); the request closes.
 *   "Correct the summary" -> one correction is appended to the session's summary from the
 *       records as they are now (done tasks over everything the session planned or ran, the
 *       spend), so the Sessions screen, the digest and the next session's diff read the true
 *       numbers; the summary findings are resolved, the others marked `wontfix`.
 *
 * Each answer is applied once (`applied_at` and the `outcome` on the card, in the same
 * transaction as its writes). A request filed with the old options ("acknowledge", "cancel")
 * is read the same way, "cancel" as an acknowledgement: nothing is left to cancel after a
 * session ended. An answer outside the options is recorded `unrecognized_answer`.
 */
export interface SessionReviewSyncResult {
  acknowledged: number;
  corrected: number;
  skipped: number;
}

const PAGE = 200;

export interface SessionReviewAnswerDeps {
  store: StateStore;
  clock: Clock;
  humanId: string;
  /**
   * w8i-redo-minor-b (W8i-ma-reviewusd, design section 5 rule 7): the day's rate (CHF per USD),
   * for the figures the ledger did not convert (the session's own counter, a summary's dollar
   * claim). Absent: the default rate.
   */
  chfPerUsd?: () => number;
}

export async function syncSessionReviewAnswers(
  deps: SessionReviewAnswerDeps,
): Promise<SessionReviewSyncResult> {
  const logger = log("session-review-answers");
  const out: SessionReviewSyncResult = { acknowledged: 0, corrected: 0, skipped: 0 };
  for (const row of await unapplied(deps.store, deps.humanId)) {
    try {
      const outcome = await apply(deps, row);
      if (outcome === "acknowledged") out.acknowledged++;
      else if (outcome === "corrected") out.corrected++;
      else out.skipped++;
    } catch (e) {
      logger.warn("session review answer not applied", {
        requestId: row.id,
        error: errorMessage(e),
      });
    }
  }
  return out;
}

async function unapplied(store: StateStore, humanId: string): Promise<HumanRequestRow[]> {
  const found: HumanRequestRow[] = [];
  for (let offset = 0; ; offset += PAGE) {
    const page = await store.humanRequest.list(
      { kind: "approval", human_id: humanId, status: "answered", blocking: false } as never,
      {
        orderBy: [
          { column: "created_at", direction: "asc" },
          { column: "id", direction: "asc" },
        ],
        limit: PAGE,
        offset,
      },
    );
    for (const row of page) {
      if (!isSessionReviewRequest(row)) continue;
      if ((row.change_card as JsonObject | null)?.applied_at) continue;
      found.push(row);
    }
    if (page.length < PAGE) return found;
  }
}

/** The findings the request is about: the card's, else the session's latest review's. */
async function findingsOf(store: StateStore, row: HumanRequestRow): Promise<FindingRow[]> {
  const card = (row.change_card ?? {}) as JsonObject;
  let reviewId = typeof card.review_id === "string" ? card.review_id : null;
  if (!reviewId && row.session_id) {
    const reviews = await store.review.list({ session_id: row.session_id } as never, {
      orderBy: [{ column: "created_at", direction: "desc" }],
      limit: 20,
    });
    reviewId = reviews.find((r) => r.task_id === null)?.id ?? null;
  }
  return reviewId ? store.finding.forReview(reviewId) : [];
}

/**
 * The person reads CHF (U-074; design section 5 rule 7), two decimals. A figure the records hold
 * only in USD is said at the day's rate (w8i-redo-minor-b, W8i-ma-reviewusd: before, 'the summary
 * said 2 done and a cost of USD 0.00').
 */
// A01 (W8j-lce-reviewround): whole centimes toward zero, as every money line (ADR 0008);
// before, `toFixed(2)` said 449,999 micro-CHF as CHF 0.45. A01 fix-up 2: an amount above zero
// under a centime reads "less than CHF 0.01" (`moneyWords`), never "it spent CHF 0.00".
const chf = (micro: number): string => chfMicroWords(micro);

async function apply(deps: SessionReviewAnswerDeps, row: HumanRequestRow): Promise<string> {
  const { store, clock } = deps;
  const answer = sessionReviewAnswer(row.answer);
  const mark = (tx: StateStore, outcome: string) =>
    tx.humanRequest.patch(row.id, {
      change_card: {
        ...((row.change_card ?? {}) as JsonObject),
        key: SESSION_REVIEW_KEY,
        applied_at: clock.nowIso(),
        outcome,
      },
    });
  if (!answer || !row.session_id) {
    await mark(store, "unrecognized_answer");
    return "unrecognized_answer";
  }
  const sessionId = row.session_id;
  const findings = (await findingsOf(store, row)).filter((f) => f.status === "open");
  let correction: string | null = null;
  if (answer === "correct") {
    const day = deps.chfPerUsd?.();
    const data = await loadSessionReviewData(store, sessionId);
    const checks = sessionChecks({ ...data, ...(day && day > 0 ? { chfPerUsd: day } : {}) });
    const m = checks.metrics;
    // The ledger's own conversion where it booked the spend, else the day's rate, as the
    // review's findings say it.
    const rate =
      data.ledgerUsdMicro && data.ledgerChfMicro
        ? data.ledgerChfMicro / data.ledgerUsdMicro
        : day && day > 0
          ? day
          : DEFAULT_CHF_PER_USD;
    const atRate = (usdMicro: number): string => chf(Math.round(usdMicro * rate));
    const said = [
      m.claimedDone !== null ? `${m.claimedDone} done` : null,
      m.claimedCostChfMicro !== null
        ? `a cost of ${chf(m.claimedCostChfMicro)}`
        : m.claimedCostUsdMicro !== null
          ? `a cost of ${atRate(m.claimedCostUsdMicro)}`
          : null,
    ].filter((x): x is string => x !== null);
    const spent = m.actualChfMicro !== null ? chf(m.actualChfMicro) : atRate(m.actualUsdMicro);
    // w8i-redo-minor-a (W8i-fd-requestid): no request id in words the person reads (design
    // section 5); the card itself records that this answer was applied (`applied_at`).
    correction = `Corrected after the session review: by the records, ${m.doneTasks} of the tasks the session planned or ran ${m.doneTasks === 1 ? "is" : "are"} done (${m.plannedDoneTasks} of ${m.plannedTasks} planned) and it spent ${spent}${said.length ? `; the summary said ${said.join(" and ")}` : ""}.`;
  }
  return store.transaction(async (tx) => {
    if (correction) {
      const session = await tx.session.mustGet(sessionId);
      await tx.session.patch(session.id, {
        summary: `${session.summary.trim()} ${correction}`.trim(),
      });
    }
    for (const f of findings) {
      const fresh = await tx.finding.mustGet(f.id);
      if (fresh.status !== "open") continue;
      if (correction && /^summary\b/i.test(fresh.description))
        await tx.finding.resolve(fresh.id, fresh.version, null);
      else await tx.finding.wontfix(fresh.id, fresh.version);
    }
    const outcome = answer === "correct" ? "corrected" : "acknowledged";
    await mark(tx, outcome);
    return outcome;
  });
}
