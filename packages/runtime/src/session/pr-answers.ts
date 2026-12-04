import {
  isRebaseConflictRequest,
  REBASE_CONFLICT_KEY,
  rebaseConflictAnswer,
} from "@forerunner/capabilities";
import { type Clock, errorMessage, log } from "@forerunner/platform";
import type {
  HumanRequestRow,
  JsonObject,
  JsonValue,
  StateStore,
  TaskRow,
} from "@forerunner/state";
import {
  MERGE_LEFT_OPEN_KEY,
  MERGE_LEFT_OPEN_OPTIONS,
  type ReviewedPrMerge,
} from "../loop/merge.ts";
import { MERGED_THROUGH, redoneMergeCard } from "../loop/merge-mode.ts";
import type { TaskTakeOut } from "../loop/take-out.ts";
import type { PreparePort } from "./prepared-work.ts";
import { answeredTaskIds, prepareAnswer, recordStart } from "./resume-work.ts";
import { dropKeptForRedo } from "./review-pending.ts";

/**
 * The answers of the pull-request cards (U-028), applied from `RuntimeApp.syncApprovals` (the
 * daemon's answer route, `request.answer`, the approvals poll, compose):
 *
 * - a rebase conflict (`PrTaskExecutor`, `@forerunner/capabilities`; the task is
 *   `needs_human`): "I resolved it" and "Drop the branch and retry from scratch" put the task
 *   back to `ready` (the next session plans it; its run reads the outcome on the card and
 *   continues from the person's branch, or starts the branch again from the base), "Cancel the
 *   task" cancels it. A task that is no longer `needs_human` is left alone (`task_moved_on`).
 * - a reviewed PR the merge step left open (`ReviewedPrMerge`; the task is `done`): "I merged
 *   it" records the merge on the task (`reason`), "Leave it open" records the choice.
 * - the card a dependent branch's rebuild filed (R-rebuildcard, leftovers7-merge; its pull
 *   request is still open, so no "I merged it"): "Merge" approves the merge as the Overview's
 *   Merge does (the person's approval, through the merge step: merged now, or by the watcher's
 *   retry once it can), "Redo" makes the done task ready again and starts a session for it, as
 *   every answer that makes a task runnable does (design 3.8), and its next run starts the
 *   branch again from main (`REDO_FROM_BASE_FIELD`, as "Drop the branch and retry from scratch"
 *   does; the open pull request gets the new work); "Leave it open" as above.
 *
 * Each answer is applied once: the card records `applied_at` and the `outcome`, in the same
 * transaction as the task's move. A card filed before it had a key (the same options on a
 * `decision` request with a task) is read the same way. An answer outside the options is
 * recorded as `unrecognized_answer` and changes nothing.
 */
export interface PrAnswersResult {
  resolved: number;
  dropped: number;
  cancelled: number;
  merged: number;
  leftOpen: number;
  /** A rebuild card's Merge (R-rebuildcard). */
  merging: number;
  /** A rebuild card's Redo (R-rebuildcard). */
  redone: number;
  /** L4-github-112: a merged-through card's Take this work out and Keep it. */
  takenOut?: number;
  kept?: number;
  /** Answers that changed nothing: the task moved on, or the answer was not an option. */
  skipped: number;
}

export interface PrAnswersDeps {
  store: StateStore;
  clock: Clock;
  humanId: string;
  /** The principal agent: the actor of the task moves, with the human's id. */
  agentId: string;
  /**
   * The merge step (a rebuild card's Merge): the person's approval, then the merge in order.
   * Absent: the record is approved and queued, and the watcher's retry pass merges it.
   */
  merge?: Pick<ReviewedPrMerge, "approveInOrder" | "mergeApproved">;
  /**
   * Answering prepares work (d1109-starts-engine S-2, ADR 0118): the work the answer made
   * runnable joins the project's running session if it fits, else it waits for the person's next
   * Start; the daemon's `prepareWork`, absent in a one-shot.
   */
  prepare?: PreparePort;
  /**
   * L4-github-112: "Take this work out" on the card of a closed pull request whose change
   * reached main through another (`TaskTakeOut.takeOut`, as the Tasks row's button). Absent: the
   * answer is recorded and the card says to use the Tasks row.
   */
  takeOut?: Pick<TaskTakeOut, "takeOut">;
  /**
   * w8i-redo-minor-a (W8h-ghw3-redomark's sibling): a rebuild card's Redo is the person's Redo
   * of a done task, recorded as the Tasks row's Redo records it (`StatusBoard.markRedone`), so
   * no merged pull request for the same work holds the task again once its reason changes (a
   * failure and Try again, the critic's send-back). Absent in a one-shot.
   */
  redone?: (task: TaskRow) => void;
  /**
   * w8j-carried-rest (W8i-ma-syncpage): the daemon's mark of how far its syncs have read the
   * person's answered decision cards (`answeredCardsWatermark`, one per composed runtime, kept in
   * memory). Absent, or `at` null (the first sync after a start), every answered card is read, so
   * a take-out a crash cut short is still found; after a sync, only the cards written since the
   * newest one seen, less `WATERMARK_MARGIN_MS`, are read.
   */
  since?: AnsweredCardsWatermark;
}

const PAGE = 200;

/** w8j-carried-rest (W8i-ma-syncpage): where the next sync's read of the answered cards starts. */
export interface AnsweredCardsWatermark {
  at: string | null;
}

/** A fresh watermark: the first sync reads every answered card. */
export function answeredCardsWatermark(): AnsweredCardsWatermark {
  return { at: null };
}

/**
 * How far before the newest card seen the next read starts: a card written by a transaction that
 * took its time, or by another computer on the same store whose clock is a little behind, is
 * still read.
 */
export const WATERMARK_MARGIN_MS = 5 * 60_000;

/**
 * The watermark after a sync: the newest write seen less the margin, and never past a card this
 * sync left for the next (an answer whose apply failed, a cut take-out not finished), so that one
 * is read again.
 */
function nextWatermark(newest: string, left: readonly string[]): string {
  let at = new Date(Date.parse(newest) - WATERMARK_MARGIN_MS).toISOString();
  for (const l of left) if (l < at) at = l;
  return at;
}

export async function syncPrAnswers(deps: PrAnswersDeps): Promise<PrAnswersResult> {
  const logger = log("pr-answers");
  const out: PrAnswersResult = {
    resolved: 0,
    dropped: 0,
    cancelled: 0,
    merged: 0,
    leftOpen: 0,
    merging: 0,
    redone: 0,
    skipped: 0,
  };
  // w8i-redo-minor-a (W8i-wnc-takeoutpage): one paged read of the person's answered decision
  // cards gives both the answers not applied yet and the take-outs a crash cut short.
  // w8j-carried-rest (W8i-ma-syncpage): only the cards written since the daemon's watermark.
  const { unapplied, cutShort, newest } = await answeredPrCards(
    deps.store,
    deps.humanId,
    deps.since?.at ?? null,
  );
  /** The `updated_at` of each card this sync leaves for the next one. */
  const left: string[] = [];
  // l4-chat-final (L4h-left-5): a take-out a crash cut short is finished first.
  const finished = await finishTakeOuts(deps, cutShort, left).catch((e: unknown) => {
    logger.warn("take-outs cut short were not looked at", { error: errorMessage(e) });
    for (const row of cutShort) left.push(row.updated_at);
    return 0;
  });
  if (finished) out.takenOut = (out.takenOut ?? 0) + finished;
  for (const row of unapplied) {
    try {
      const outcome = isRebaseConflictRequest(row)
        ? await applyRebaseAnswer(deps, row)
        : await applyMergeAnswer(deps, row);
      if (outcome === "resolved") out.resolved++;
      else if (outcome === "dropped") out.dropped++;
      else if (outcome === "cancelled") out.cancelled++;
      else if (outcome === "merged") out.merged++;
      else if (outcome === "left_open") out.leftOpen++;
      else if (outcome === "merging") out.merging++;
      else if (outcome === "redone") out.redone++;
      else if (outcome === "taken_out") out.takenOut = (out.takenOut ?? 0) + 1;
      else if (outcome === "kept") out.kept = (out.kept ?? 0) + 1;
      else out.skipped++;
    } catch (e) {
      logger.warn("pull request answer not applied", { requestId: row.id, error: errorMessage(e) });
      left.push(row.updated_at);
    }
  }
  if (deps.since && newest) deps.since.at = nextWatermark(newest, left);
  return out;
}

/** Whether a request is a merge-left-open request (its card key, or the options of one filed before the key). */
export function isLeftOpenRequest(
  row: Pick<HumanRequestRow, "kind" | "task_id" | "options" | "change_card">,
): boolean {
  if (row.kind !== "decision" || !row.task_id) return false;
  const key = (row.change_card as JsonObject | null)?.key;
  if (typeof key === "string") return key === MERGE_LEFT_OPEN_KEY;
  return (
    row.options.length === MERGE_LEFT_OPEN_OPTIONS.length &&
    MERGE_LEFT_OPEN_OPTIONS.every((o, i) => row.options[i] === o)
  );
}

/** The answer of a merge-left-open request as one of its options, or null. */
export function leftOpenAnswer(
  answer: JsonValue | null,
): "merged" | "left_open" | "merge" | "redo" | "take_out" | "keep" | null {
  const raw =
    typeof answer === "string"
      ? answer
      : answer && typeof answer === "object" && !Array.isArray(answer)
        ? ((answer as JsonObject).choice ?? (answer as JsonObject).answer)
        : null;
  if (typeof raw !== "string") return null;
  const v = raw.trim().toLowerCase().replace(/\s+/g, " ");
  if (v === "i merged it" || /^(merged|i merged|merged it)$/.test(v)) return "merged";
  if (v === "leave it open" || /^(leave|leave open|keep it open|left open)$/.test(v))
    return "left_open";
  // A rebuild's card (R-rebuildcard).
  if (/^(merge|merge it)$/.test(v)) return "merge";
  if (/^(redo|redo it|redo the task)$/.test(v)) return "redo";
  // L4-github-112: the merged-through card.
  if (/^take (this|the) work out$/.test(v)) return "take_out";
  if (/^keep( it)?$/.test(v)) return "keep";
  return null;
}

/**
 * The human's answered `decision` requests of these two kinds whose answer is not applied yet
 * (`unapplied`), and the merged-through cards whose Take this work out was marked but has no
 * answer yet (`cutShort`, `isCutShortTakeOut`), from one paged read.
 *
 * w8i-redo-minor-a (W8i-wnc-takeoutpage): before, the take-outs were looked for apart: the
 * merged-through merge records (one read, at most 2000, not paged: a cut take-out past them was
 * never finished) and then each such task's answered decision cards, at every sync, so the reads
 * grew with the project's history on top of this one. Now only the rows marked taken out are
 * picked from the page this sync reads anyway.
 *
 * w8j-carried-rest (W8i-ma-syncpage): the read was still every answered decision card the
 * person ever had, at every sync (the approvals poll, each answer). Now it is the cards written
 * at or after `since` (`HumanRequestRepo.answeredDecisions`, in write order, keyset paged), and
 * `newest` is the last write seen, for the next watermark. A card's answer and every mark
 * applied to it write the row, so a card that needs the sync is always among them; `since` null
 * (the first sync after a start, a one-shot) reads them all.
 */
async function answeredPrCards(
  store: StateStore,
  humanId: string,
  since: string | null,
): Promise<{ unapplied: HumanRequestRow[]; cutShort: HumanRequestRow[]; newest: string | null }> {
  // A card written while the pages are read is read again at the end: the last read counts.
  const rows = new Map<string, HumanRequestRow>();
  let after: { updatedAt: string; id: string } | null = null;
  for (;;) {
    const page = await store.humanRequest.answeredDecisions(humanId, {
      since,
      after,
      limit: PAGE,
    });
    for (const row of page) {
      rows.delete(row.id);
      rows.set(row.id, row);
    }
    const last = page.at(-1);
    if (!last || page.length < PAGE) break;
    after = { updatedAt: last.updated_at, id: last.id };
  }
  const found: HumanRequestRow[] = [];
  const cutShort: HumanRequestRow[] = [];
  let newest: string | null = null;
  for (const row of rows.values()) {
    if (newest === null || row.updated_at > newest) newest = row.updated_at;
    if (isCutShortTakeOut(row)) cutShort.push(row);
    if (!isRebaseConflictRequest(row) && !isLeftOpenRequest(row)) continue;
    if ((row.change_card as JsonObject | null)?.applied_at) continue;
    found.push(row);
  }
  // In the order the cards were filed, as before.
  const filed = (a: HumanRequestRow, b: HumanRequestRow) =>
    a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : a.id < b.id ? -1 : 1;
  return { unapplied: found.sort(filed), cutShort: cutShort.sort(filed), newest };
}

/** A merged-through card whose Take this work out is marked (`taken_out`) with no answer yet. */
function isCutShortTakeOut(row: HumanRequestRow): boolean {
  const card = (row.change_card ?? {}) as JsonObject;
  if (!isLeftOpenRequest(row) || card.outcome !== "taken_out" || !card.applied_at) return false;
  return !(typeof card.take_out_result === "string" && card.take_out_result.trim());
}

function markOf(
  row: Pick<HumanRequestRow, "change_card">,
  key: string,
  clock: Pick<Clock, "nowIso">,
  outcome: string,
): JsonObject {
  return {
    ...((row.change_card ?? {}) as JsonObject),
    key,
    applied_at: clock.nowIso(),
    outcome,
  };
}

async function applyRebaseAnswer(deps: PrAnswersDeps, row: HumanRequestRow): Promise<string> {
  const { store, clock } = deps;
  const actor = { agentId: deps.agentId, humanId: deps.humanId };
  const answer = rebaseConflictAnswer(row.answer);
  const task = row.task_id ? await store.task.get(row.task_id) : undefined;
  const skip = async (outcome: string) => {
    await store.humanRequest.patch(row.id, {
      change_card: markOf(row, REBASE_CONFLICT_KEY, clock, outcome),
    });
    return outcome;
  };
  if (!answer) return skip("unrecognized_answer");
  if (task?.status !== "needs_human") return skip("task_moved_on");
  const branch = task.branch ?? "the task branch";
  const outcome = await store.transaction(async (tx) => {
    let outcome: string;
    if (answer === "cancel") {
      await tx.task.transition(
        task.id,
        task.version,
        "cancelled",
        // w8i-redo-minor-b (W8i-ma-reasonids): no request id in the stored reason (the card row holds it).
        `you cancelled the task over the rebase conflict of ${branch}`,
        actor,
      );
      outcome = "cancelled";
    } else if (answer === "resolved") {
      await tx.task.transition(
        task.id,
        task.version,
        "ready",
        `you resolved the rebase conflict of ${branch}; the next run checks the branch and opens its pull request`,
        actor,
      );
      outcome = "resolved";
    } else {
      await tx.task.transition(
        task.id,
        task.version,
        "ready",
        `you dropped ${branch}; the next run starts the branch again from the base and redoes the task`,
        actor,
      );
      outcome = "dropped";
    }
    await tx.humanRequest.patch(row.id, {
      change_card: markOf(row, REBASE_CONFLICT_KEY, clock, outcome),
    });
    return outcome;
  });
  // W15-06 (design §3.8): an answer that makes the task runnable starts (or queues) a session,
  // as every Inbox answer does; before, "I resolved it" and "Drop the branch" left the task
  // Ready with no session (live check 2, F11). Cancel starts nothing.
  if (outcome === "resolved" || outcome === "dropped")
    await recordStart(
      store,
      row.id,
      await prepareAnswer(deps.prepare, {
        by: "person",
        agentId: deps.agentId,
        projectId: task.project_id,
        taskIds: await answeredTaskIds(store, task),
        reason:
          outcome === "resolved"
            ? `you resolved the conflict of "${task.title}"`
            : `you asked to do "${task.title}" again from the base`,
      }),
    );
  return outcome;
}

async function applyMergeAnswer(deps: PrAnswersDeps, row: HumanRequestRow): Promise<string> {
  const { store, clock } = deps;
  const answer = leftOpenAnswer(row.answer);
  const task = row.task_id ? await store.task.get(row.task_id) : undefined;
  const card = (row.change_card ?? {}) as JsonObject;
  const prUrl =
    typeof card.pr_url === "string" ? card.pr_url : (task?.pr_url ?? "the pull request");
  // A rebuild card's own options only on a card that offers them (an old card's "merge" typed
  // as text is not one of its options).
  const offered = (o: string) =>
    row.options.some((x) => typeof x === "string" && x.toLowerCase() === o);
  if (answer === "merge" || answer === "redo") {
    if (!offered(answer)) return markMerge(deps, row, "unrecognized_answer");
    if (!task) return markMerge(deps, row, "task_moved_on");
    return answer === "merge" ? applyRebuildMerge(deps, row, task) : applyRedo(deps, row, task);
  }
  if (answer === "take_out" || answer === "keep") {
    if (!offered(answer === "take_out" ? "take this work out" : "keep it"))
      return markMerge(deps, row, "unrecognized_answer");
    if (!task) return markMerge(deps, row, "task_moved_on");
    if (answer === "keep") return markMerge(deps, row, "kept");
    return applyTakeOut(deps, row, task);
  }
  const outcome = !answer ? "unrecognized_answer" : !task ? "task_moved_on" : answer;
  return store.transaction(async (tx) => {
    // w8i-redo-minor-b (W8i-ma-reasonids): no request id in the stored reason (the card row holds it).
    if (task && answer === "merged") {
      await tx.task.patch(task.id, {
        reason: `merged by you: ${prUrl}`.slice(0, 1000),
        author_human: deps.humanId,
        author_agent: null,
      });
    } else if (task && answer === "left_open") {
      await tx.task.patch(task.id, {
        reason: `left open by you: ${prUrl}`.slice(0, 1000),
        author_human: deps.humanId,
        author_agent: null,
      });
    }
    await tx.humanRequest.patch(row.id, {
      change_card: markOf(row, MERGE_LEFT_OPEN_KEY, clock, outcome),
    });
    return outcome;
  });
}

async function markMerge(
  deps: PrAnswersDeps,
  row: HumanRequestRow,
  outcome: string,
  more: JsonObject = {},
): Promise<string> {
  await deps.store.humanRequest.patch(row.id, {
    change_card: { ...markOf(row, MERGE_LEFT_OPEN_KEY, deps.clock, outcome), ...more },
  });
  return outcome;
}

/**
 * A rebuild card's Merge (R-rebuildcard): what the Overview's Merge does for this pull request,
 * the person's approval through the merge step. The card says what came of it: merged now, or
 * merging once it can (its checks, what it builds on), or the record's sentence.
 */
async function applyRebuildMerge(
  deps: PrAnswersDeps,
  row: HumanRequestRow,
  task: TaskRow,
): Promise<string> {
  const { store } = deps;
  if (task.status !== "done") return markMerge(deps, row, "task_moved_on");
  // L3-github-2: a pull request merged already (on GitHub, before the answer was applied) says
  // so; before, the merge step skipped it and the card read "Merging #42." (live check 3, G7).
  const already = await mergedAlready(store, task);
  if (already) return markMerge(deps, row, "merging", { merge_result: already });
  // Marked first: a second sync while the merge runs does not merge it twice.
  await markMerge(deps, row, "merging");
  const record0 = await store.mergeRecord.forTask(task.id);
  if (deps.merge) {
    const records = await deps.merge.approveInOrder([task], deps.humanId);
    const outcomes = records.length ? await deps.merge.mergeApproved(records, deps.humanId) : [];
    const last = outcomes.at(-1);
    // L4-github-122: merged on GitHub a moment before the step's own call: GitHub's merge.
    if (last?.status === "merged" && last.alreadyMerged && record0?.pr_number)
      return markMerge(deps, row, "merging", {
        merge_result: `#${record0.pr_number} was merged on GitHub already.`,
      });
    if (last?.status === "merged")
      return markMerge(deps, row, "merging", { merge_result: "merged" });
    if (last?.sentence) return markMerge(deps, row, "merging", { merge_result: last.sentence });
    const merged = await mergedAlready(store, task);
    if (merged) return markMerge(deps, row, "merging", { merge_result: merged });
    return "merging";
  }
  const record = await store.mergeRecord.forTask(task.id);
  if (record && record.state !== "merged" && record.state !== "merging")
    await store.mergeRecord.move(record.id, "queued", {
      approval: "person",
      approved_by: deps.humanId,
      sentence: `#${record.pr_number} merges now: you pressed Merge.`,
    });
  return "merging";
}

/**
 * L4-github-112: the merged-through card's Take this work out, as the Tasks row's button does
 * (`TaskTakeOut.takeOut`: a pull request that takes only the task's own change out of main;
 * nothing reaches main until the person merges it). Marked first, so a second sync while it
 * runs opens no second pull request; the card's Answered line is what came of it.
 */
async function applyTakeOut(
  deps: PrAnswersDeps,
  row: HumanRequestRow,
  task: TaskRow,
): Promise<string> {
  const now = takingOutNow(deps.store);
  now.add(row.id);
  try {
    await markMerge(deps, row, "taken_out");
    return markMerge(deps, row, "taken_out", {
      take_out_result: await takeOutSentence(deps, task),
    });
  } finally {
    now.delete(row.id);
  }
}

/** What a Take this work out came to, as the card's Answered line says it. */
async function takeOutSentence(deps: PrAnswersDeps, task: TaskRow): Promise<string> {
  if (!deps.takeOut)
    return `Not taken out here: press Take this work out on the row of "${task.title}" in Tasks.`;
  return (await deps.takeOut.takeOut(task.id)).sentence;
}

/**
 * The cards whose Take this work out a sync through this store runs now (l4-chat-final,
 * L4h-left-5). w8i-carried-minor (W8i-win-takeout): kept per store, not per process: a Forerunner
 * composed again on the same home in one process (a test's restart) skipped a cut take-out while
 * the closed one's last sync still asked it, and the card kept "Taking the work out: the answer
 * comes in a moment." after the restart's sync.
 */
const takingOutByStore = new WeakMap<object, Set<string>>();
function takingOutNow(store: object): Set<string> {
  let now = takingOutByStore.get(store);
  if (!now) {
    now = new Set<string>();
    takingOutByStore.set(store, now);
  }
  return now;
}

/**
 * l4-chat-final (L4h-left-5; the review of l4-chat-carried): a Take this work out that a crash cut
 * between its mark and its answer is finished at the next sync (the daemon's start runs one). Its
 * card read "Taking the work out: the answer comes in a moment." for good, with nothing to settle
 * it. The take-out is asked again (`TaskTakeOut.takeOut` reads the task's merge record first: one
 * already opened answers "is being taken out in #N", a merged one "was taken out in #N"), and the
 * card's Answered line gets that answer. A take-out this process runs now is left to it.
 * w8i-redo-minor-a (W8i-wnc-takeoutpage): `cutShort` are the rows marked taken out with no
 * answer yet, picked from the sync's one paged read of the person's answered decision cards
 * (`answeredPrCards`); only for those is the task's merge record read, and only a task still
 * merged through another's pull request (`MERGED_THROUGH`, the one card that offers Take this
 * work out) is asked again. Before (w8i-words-nc, W8e-left-65), every merged-through merge record
 * was read (at most 2000, not paged: a cut take-out past them was never finished) and then each
 * such task's answered cards, at every sync.
 */
async function finishTakeOuts(
  deps: PrAnswersDeps,
  cutShort: readonly HumanRequestRow[],
  left: string[],
): Promise<number> {
  let finished = 0;
  const now = takingOutNow(deps.store);
  for (const row of cutShort) {
    const card = (row.change_card ?? {}) as JsonObject;
    if (!row.task_id) continue;
    // w8j-carried-rest (W8i-ma-syncpage): one this process runs now is read again next time.
    if (now.has(row.id)) {
      left.push(row.updated_at);
      continue;
    }
    const record = await deps.store.mergeRecord.forTask(row.task_id);
    if (record?.last_outcome !== MERGED_THROUGH) continue;
    const task = await deps.store.task.get(row.task_id);
    if (!task) continue;
    now.add(row.id);
    try {
      const take_out_result = await takeOutSentence(deps, task);
      await deps.store.humanRequest.patch(row.id, {
        change_card: { ...card, take_out_result },
      });
      finished++;
    } catch (e) {
      log("pr-answers").warn("a take-out cut short was not finished", {
        requestId: row.id,
        error: errorMessage(e),
      });
      left.push(row.updated_at);
    } finally {
      now.delete(row.id);
    }
  }
  return finished;
}

/**
 * L3-github-2: "#42 was merged on GitHub already." when the task's merge record says its pull
 * request is merged (seen on GitHub, or merged by Forerunner); null otherwise.
 */
async function mergedAlready(
  store: Pick<StateStore, "mergeRecord">,
  task: TaskRow,
): Promise<string | null> {
  const record = await store.mergeRecord.forTask(task.id);
  if (record?.state !== "merged" || (task.pr_url && record.pr_url !== task.pr_url)) return null;
  return record.last_outcome === "merged_on_host"
    ? `#${record.pr_number} was merged on GitHub already.`
    : `#${record.pr_number} was merged already.`;
}

/**
 * A rebuild card's Redo (R-rebuildcard): the done task is ready again, with the card's sentence
 * as why, and prepared like every answer (d1109-starts-engine S-2, ADR 0118): it joins the
 * project's running session if it fits, else it waits for the person's next Start; the card
 * keeps what became of it (`change_card.start`) for its Done line. Its next run does the task again from main, as the card's line says: the
 * card carries `REDO_FROM_BASE_FIELD`, which `PrTaskExecutor` reads as "Drop the branch and
 * retry from scratch" (the branch starts again from main, the open pull request gets the new
 * work). Before (the review's fix-up), the run resumed the open pull request's branch and
 * rebuilt it again, so the conflict variant stopped at the same conflict with a second card.
 */
async function applyRedo(
  deps: PrAnswersDeps,
  row: HumanRequestRow,
  task: TaskRow,
): Promise<string> {
  const { store } = deps;
  if (task.status !== "done") return markMerge(deps, row, "task_moved_on");
  const actor = { agentId: deps.agentId, humanId: deps.humanId };
  await store.transaction(async (tx) => {
    await tx.task.reopen(
      task.id,
      task.version,
      "ready",
      // w8i-redo-minor-b (W8i-ma-reasonids): no request id in the stored reason (the card row holds it).
      "Redo asked by you on its card",
      actor,
    );
    await tx.humanRequest.patch(row.id, {
      change_card: redoneMergeCard(row.change_card, deps.clock.nowIso()) as JsonObject,
    });
    // w8i-redo-minor-a (W8h-od3-redowindow): the card's Redo does the work again from main, so
    // a result left kept for a review-only pass is dropped, as the Tasks row's Redo drops it.
    await dropKeptForRedo(tx, task.id);
  });
  deps.redone?.(task);
  await recordStart(
    store,
    row.id,
    await prepareAnswer(deps.prepare, {
      by: "person",
      agentId: deps.agentId,
      projectId: task.project_id,
      taskIds: await answeredTaskIds(store, task),
      reason: `Redo of "${task.title}" asked on its card`,
    }),
  );
  return "redone";
}
