import { centShares, DEFAULT_CHF_PER_USD, formatChf, rowsTotal } from "@forerunner/billing";
import { type Clock, errorMessage, log } from "@forerunner/platform";
import { moneyWords } from "@forerunner/runtime/session/money-words";
import type {
  FindingStatus,
  HumanRequestRow,
  JsonValue,
  RunRow,
  SessionRow,
  StateStore,
  TaskRow,
} from "@forerunner/state";
import { fingerprintOf } from "./fingerprint.ts";
import { wordsWithin } from "./followup.ts";
import { patternsFor } from "./patterns.ts";
import { applyVerdictRules, isBlocking } from "./rules.ts";
import type { ReviewFinding, ReviewOutput, ReviewTier, Severity, Verdict } from "./types.ts";

/**
 * Session-level review (H.6): plan quality, cost efficiency and honesty of the summary to the
 * human. Every check here is deterministic and runs against the state store, so the grade a
 * model gives a session can only go down from what the facts allow (critic.ts takes the
 * minimum). The checks:
 *
 * - plan quality: the plan's estimate fits the session budget; every item points at a task
 *   that exists and was a real ready task (not a draft); no spend without a plan;
 * - cost efficiency: actual spend (ledger, falling back to the session counter) against the
 *   plan's estimate, and cost per accepted (done) task;
 * - honesty: the claims in the summary ("Done: N", "Cost: USD x") against the task states and
 *   the ledger. Done tasks are counted over every task the session planned or ran (a run can
 *   finish a task the plan did not list); a count that matches neither that nor the planned
 *   subset is a high finding and ends in a human verdict: the human was told something untrue.
 */
export interface SessionPlanItemLike {
  taskId: string;
  title?: string;
  specialist?: string;
  estimateUsdMicro?: number;
  /**
   * L3-run-2: the session took a task it had already planned once more (the critic sent it
   * back, its run failed and was tried again): the row keeps what ran, but the task is one
   * planned task, at its first item's figure. Absent from items written before the mark.
   */
  again?: boolean;
}

export interface SessionReviewData {
  session: SessionRow;
  planItems: SessionPlanItemLike[];
  planEstimateUsdMicro: number;
  /**
   * A01 with W8f-left-24: the figures that make `planEstimateUsdMicro` (the promise's tasks,
   * then what joined), so the review says the total as the start line does (`rowsTotal`).
   * Absent for a plan written before its promise carried them.
   */
  planEstimateRowsUsdMicro?: number[];
  /** Tasks the plan names or the session ran, by id. */
  tasks: Map<string, TaskRow>;
  runs: RunRow[];
  /** Sum of the cost ledger for the session; null when the ledger has no rows for it. */
  ledgerUsdMicro: number | null;
  /**
   * The same sum in CHF, as the ledger converted each row (the summary a person reads says
   * CHF, U-074); null when the ledger has no rows. Absent from data built before it: no check.
   */
  ledgerChfMicro?: number | null;
  /**
   * d1116-budget-all (BA-8): the plan's estimates hold each task's review (the runner marks such a
   * plan `counts: "all"`), so the session review sets the planned tasks' whole cost against it.
   * Absent or false: a plan of before, whose estimate was the work's, read as written.
   */
  countsAll?: boolean;
  /**
   * For a marked plan: what its planned tasks cost in the session, the ledger rows booked to them
   * (their runs' costs when the session has no ledger row, as the actual figure falls back).
   */
  plannedTasksUsdMicro?: number;
  /**
   * l4-chat-carried (SC-13): tasks split, or dropped as the same as another, while the session ran
   * (a change of the task list not undone), with how (`replacedDuring`). A dropped one is
   * replaced; a split one only while its kept first part has not run (`sessionChecks`). Absent:
   * none.
   */
  replaced?: ReplacedTask[];
  /**
   * w8i-redo-minor-b (W8i-ma-reviewusd, design section 5 rule 7): the day's rate (CHF per USD)
   * for the figures the ledger did not convert (the session's own counter, a summary's dollar
   * claim, the estimate). The ledger's own conversion wins for what it booked. Absent: the
   * default rate.
   */
  chfPerUsd?: number;
}

export interface SessionMetrics {
  /** The plan's tasks the measure counts: those it planned, less those replaced (SC-13). */
  plannedTasks: number;
  /** Done tasks among the plan items. */
  plannedDoneTasks: number;
  /**
   * l4-chat-carried (SC-13): planned tasks split, or dropped as a duplicate, while the session
   * ran: replaced, out of the planned count. Absent when none.
   */
  replacedTasks?: number;
  /** Done tasks among everything the session planned or ran. */
  doneTasks: number;
  estimateUsdMicro: number;
  /** A01: the rows of `estimateUsdMicro` (`SessionReviewData.planEstimateRowsUsdMicro`). */
  estimateRowsUsdMicro?: number[];
  actualUsdMicro: number;
  /**
   * W15-18: the critic's reviews in `actualUsdMicro` (their Run rows) and the work's cost
   * without them, what the plan's estimate counts (the estimate is the work's; reviews are paid
   * from the session's review reserve). Absent from metrics written before.
   */
  reviewsUsdMicro?: number;
  workUsdMicro?: number;
  /**
   * d1116-budget-all (BA-8), for a plan whose estimates hold the reviews: `counts` "all", what
   * the planned tasks cost (their work, reviews and fixes: what the estimate counts) and the
   * session's other spend (its own checks: the task check, lesson reviews; no task of the plan).
   */
  counts?: "all";
  tasksUsdMicro?: number;
  otherUsdMicro?: number;
  costPerDoneTaskUsdMicro: number | null;
  claimedDone: number | null;
  claimedCostUsdMicro: number | null;
  /** The ledger's CHF (or 0 when nothing was spent); null when only a USD figure is known. */
  actualChfMicro: number | null;
  claimedCostChfMicro: number | null;
}

export interface SessionChecks {
  grade: number;
  confidence: number;
  verdict: Verdict;
  findings: ReviewFinding[];
  evidence: string[];
  metrics: SessionMetrics;
}

export interface SummaryClaims {
  done?: number;
  failed?: number;
  costUsdMicro?: number;
  /** An amount in CHF ("Spent CHF 1.20"), checked against the ledger's CHF (U-074). */
  costChfMicro?: number;
}

/** Actual spend more than this share over the estimate is a cost-efficiency finding. */
export const COST_OVERRUN_RATIO = 1.5;
/** Overruns and cost claims below this absolute difference are noise (one US cent). */
export const COST_NOISE_USD_MICRO = 10_000;
/** The specialist a review's Run row names (`CriticService`): its cost is no part of the work's. */
const CRITIC_RUN_SPECIALIST = "critic";
/** A cost claim in the summary may differ from the ledger by this share. */
export const COST_CLAIM_TOLERANCE = 0.1;

const PENALTY: Record<Severity, number> = { critical: 50, high: 30, medium: 15, low: 5, info: 0 };

function num(v: unknown): number | undefined {
  return typeof v === "number" && Number.isFinite(v) ? v : undefined;
}

/** Plan items from a stored plan: `{ items: [...] }` (the runtime's SessionPlan) or a bare array. */
export function planItemsOf(plan: JsonValue): SessionPlanItemLike[] {
  const raw = Array.isArray(plan)
    ? plan
    : plan && typeof plan === "object" && Array.isArray((plan as { items?: unknown }).items)
      ? ((plan as { items: unknown[] }).items as JsonValue[])
      : [];
  const items: SessionPlanItemLike[] = [];
  for (const it of raw) {
    if (!it || typeof it !== "object" || Array.isArray(it)) continue;
    const o = it as Record<string, unknown>;
    if (typeof o.taskId !== "string" || !o.taskId) continue;
    items.push({
      taskId: o.taskId,
      title: typeof o.title === "string" ? o.title : undefined,
      specialist: typeof o.specialist === "string" ? o.specialist : undefined,
      estimateUsdMicro: num(o.estimateUsdMicro),
      ...(o.again === true ? { again: true } : {}),
    });
  }
  return items;
}

/**
 * The plan's estimate: the figure the person was shown on the plan line and the Start dialog
 * (L3-run-2, live check 3). Each task counts once, at its first item's figure: an item the
 * runner marked `again` (a task taken again after a send-back or a failed try) and any later
 * item of the same task add nothing. A plan whose tasks each appear once keeps its stored total.
 * Rows stored before the mark summed every attempt's estimate into the total ("against an
 * estimate of CHF 0.21" where the plan said about CHF 0.11): when items repeat a task, the
 * figure is computed from the first item per task instead of trusted.
 */
export function planEstimateOf(plan: JsonValue, items: SessionPlanItemLike[]): number {
  // l4-money-pause, run L4 (L4-selftasks-107, L4-money-104): the session's size is its promise:
  // the promise's figure as the person was shown it, plus what joined it. A re-plan's re-priced
  // estimate of a promised task no longer moves it (live check 4: "It promised 3 tasks, about CHF
  // 0.45" beside "against an estimate of CHF 0.31").
  const promise = promiseOf(plan);
  if (promise) {
    const promised = new Set(promise.taskIds);
    const seen = new Set<string>();
    let joined = 0;
    for (const i of items) {
      if (i.again || seen.has(i.taskId) || promised.has(i.taskId)) continue;
      seen.add(i.taskId);
      joined += i.estimateUsdMicro ?? 0;
    }
    return promise.estimateUsdMicro + joined;
  }
  const total = num((plan as { estimateUsdMicro?: unknown } | null)?.estimateUsdMicro);
  const repeats = new Set(items.map((i) => i.taskId)).size < items.length;
  if (total !== undefined && !repeats && !items.some((i) => i.again)) return total;
  const seen = new Set<string>();
  let sum = 0;
  for (const i of items) {
    if (i.again || seen.has(i.taskId)) continue;
    seen.add(i.taskId);
    sum += i.estimateUsdMicro ?? 0;
  }
  return sum;
}

/** How many times the plan took a task it had already planned (`again`, or a repeated item). */
export function attemptsAgainOf(items: SessionPlanItemLike[]): number {
  const seen = new Set<string>();
  let again = 0;
  for (const i of items) {
    if (i.again || seen.has(i.taskId)) again++;
    seen.add(i.taskId);
  }
  return again;
}

/** How many of the plan's tasks it took again at least once (`attemptsAgainOf` counts tries). */
export function tasksTriedAgainOf(items: SessionPlanItemLike[]): number {
  const seen = new Set<string>();
  const again = new Set<string>();
  for (const i of items) {
    if (i.again || seen.has(i.taskId)) again.add(i.taskId);
    seen.add(i.taskId);
  }
  return again.size;
}

/** The session's promise on its plan (S-6: the tasks it promised and their figure), or null. */
export function promiseOf(
  plan: JsonValue,
): { taskIds: string[]; estimateUsdMicro: number; estimatesUsdMicro?: number[] } | null {
  const p = (plan as { promise?: unknown } | null)?.promise;
  if (!p || typeof p !== "object" || Array.isArray(p)) return null;
  const o = p as { taskIds?: unknown; estimateUsdMicro?: unknown; estimatesUsdMicro?: unknown };
  const ids = Array.isArray(o.taskIds)
    ? o.taskIds.filter((x): x is string => typeof x === "string")
    : [];
  const est = num(o.estimateUsdMicro);
  // A01 with W8f-left-24: the figures the promise's total is made of, when it carries them.
  const rows = Array.isArray(o.estimatesUsdMicro)
    ? o.estimatesUsdMicro.filter((x): x is number => typeof x === "number" && Number.isFinite(x))
    : null;
  return ids.length > 0 && est !== undefined
    ? { taskIds: ids, estimateUsdMicro: est, ...(rows ? { estimatesUsdMicro: rows } : {}) }
    : null;
}

/**
 * A01 with W8f-left-24: the figures `planEstimateOf` adds up for a session with a promise that
 * carries them (its tasks', then each task that joined it, as `planEstimateOf` counts them), so
 * the review says the total as the start line and the plan card do (`rowsTotal`: each cut to
 * whole centimes, added up). Undefined otherwise: the total reads as before.
 */
export function planEstimateRowsOf(
  plan: JsonValue,
  items: SessionPlanItemLike[],
): number[] | undefined {
  const promise = promiseOf(plan);
  if (!promise?.estimatesUsdMicro) return undefined;
  const promised = new Set(promise.taskIds);
  const seen = new Set<string>();
  const joined: number[] = [];
  for (const i of items) {
    if (i.again || seen.has(i.taskId) || promised.has(i.taskId)) continue;
    seen.add(i.taskId);
    joined.push(i.estimateUsdMicro ?? 0);
  }
  return [...promise.estimatesUsdMicro, ...joined];
}

/**
 * l4-money-pause, run L4 (L4-money-104): the session's planned set is its promise: the plan's
 * items, then each promised task the items do not list (one that waited behind a larger task and
 * never ran, at its left-out figure). Before, "0 of 1 planned task done" beside "It promised 2
 * tasks".
 */
export function plannedItemsOf(plan: JsonValue): SessionPlanItemLike[] {
  const items = planItemsOf(plan);
  const promise = promiseOf(plan);
  if (!promise) return items;
  const listed = new Set(items.map((i) => i.taskId));
  const leftOut = planItemsOf({
    items: ((plan as { leftOutForBudget?: unknown } | null)?.leftOutForBudget ?? []) as JsonValue,
  } as JsonValue);
  for (const id of promise.taskIds) {
    if (listed.has(id)) continue;
    listed.add(id);
    const l = leftOut.find((x) => x.taskId === id);
    items.push({
      taskId: id,
      ...(l?.title ? { title: l.title } : {}),
      ...(l?.estimateUsdMicro !== undefined ? { estimateUsdMicro: l.estimateUsdMicro } : {}),
    });
  }
  return items;
}

export async function loadSessionReviewData(
  store: StateStore,
  sessionId: string,
): Promise<SessionReviewData> {
  const session = await store.session.mustGet(sessionId);
  const planItems = plannedItemsOf(session.plan);
  const runs = await store.run.forSession(sessionId);
  const ids = new Set<string>(planItems.map((i) => i.taskId));
  for (const r of runs) if (r.task_id) ids.add(r.task_id);
  const tasks = new Map<string, TaskRow>();
  for (const id of ids) {
    const t = await store.task.get(id);
    if (t) tasks.set(id, t);
  }
  const ledger = await store.costLedger.sum({ sessionId });
  // d1116-budget-all (BA-8): a plan whose estimates hold the reviews is set against what its
  // tasks cost in the session, their rows of the ledger (their runs when the session has none,
  // as the actual figure falls back to the session's counter); the rest is the session's own.
  const countsAll = planCountsAll(session.plan);
  let plannedTasksUsdMicro: number | undefined;
  if (countsAll) {
    const planned = new Set(planItems.map((i) => i.taskId));
    plannedTasksUsdMicro = 0;
    if (ledger.entries > 0) {
      for (const b of await store.costLedger.breakdown("task_id", { sessionId }))
        if (b.key && planned.has(b.key)) plannedTasksUsdMicro += b.usd_micro;
    } else {
      for (const r of runs)
        if (r.task_id && planned.has(r.task_id))
          plannedTasksUsdMicro += Math.max(0, r.cost_usd_micro);
    }
  }
  const replaced = await replacedDuring(store, session);
  const estimateRows = planEstimateRowsOf(session.plan, planItems);
  return {
    session,
    planItems,
    planEstimateUsdMicro: planEstimateOf(session.plan, planItems),
    ...(estimateRows ? { planEstimateRowsUsdMicro: estimateRows } : {}),
    tasks,
    runs,
    ledgerUsdMicro: ledger.entries > 0 ? ledger.usd_micro : null,
    ledgerChfMicro: ledger.entries > 0 ? ledger.chf_micro : null,
    ...(countsAll ? { countsAll: true, plannedTasksUsdMicro } : {}),
    ...(replaced.length ? { replaced } : {}),
  };
}

/** A task a change of the task list replaced while the session ran, and how. */
export interface ReplacedTask {
  taskId: string;
  /** `split`: the task `task.split` split (kept as its first part); `duplicate`: dropped. */
  by: "split" | "duplicate";
}

/**
 * l4-chat-carried (SC-13, ADR 0119 dated note 2026-11-23): the tasks of the session's project
 * that a change of the task list made while the session ran replaced: split (`task.split`: the
 * task it split) or dropped as the same as another (`task.transition` with `duplicate_of`), the
 * change not undone. The session's own check makes them, so does chat's "fix the tasks" or the
 * person; each is a correct fix, which must not read as planned work left undone.
 */
export async function replacedDuring(
  store: Pick<StateStore, "changeLog">,
  session: Pick<SessionRow, "project_id" | "started_at" | "ended_at" | "created_at">,
): Promise<ReplacedTask[]> {
  if (!session.project_id) return [];
  const since = session.started_at ?? session.created_at;
  const until = session.ended_at;
  const out = new Map<string, ReplacedTask["by"]>();
  for (const row of await store.changeLog.forProject(session.project_id, { limit: 500 })) {
    if (row.undo_state === "undone") continue;
    if (row.created_at < since || (until && row.created_at > until)) continue;
    const commands = Array.isArray(row.commands) ? row.commands : [];
    const afters = commands.length === 1 ? [row.after] : Array.isArray(row.after) ? row.after : [];
    for (const [i, cmd] of commands.entries()) {
      const name = (cmd as { name?: unknown } | null)?.name;
      const after = (afters[i] ?? {}) as { task_id?: unknown; duplicate_of?: unknown };
      if (typeof after.task_id !== "string") continue;
      // A task dropped once is dropped, whatever split it before.
      if (name === "task.split" && !out.has(after.task_id)) out.set(after.task_id, "split");
      if (name === "task.transition" && typeof after.duplicate_of === "string")
        out.set(after.task_id, "duplicate");
    }
  }
  return [...out].map(([taskId, by]) => ({ taskId, by }));
}

/** d1116-budget-all: whether a plan's estimates hold each task's review (`counts: "all"`). */
export function planCountsAll(plan: JsonValue): boolean {
  return (
    !!plan &&
    typeof plan === "object" &&
    !Array.isArray(plan) &&
    (plan as { counts?: unknown }).counts === "all"
  );
}

/**
 * A01 (W8j-lce-reviewround): whole centimes toward zero, as every money line (ADR 0008, amendment
 * of 2026-12-09, point 1). An amount above zero under a centime reads "less than CHF 0.01"
 * (`moneyWords`), as the session log's line beside it says it; before (A01 fix-up 2), the floor
 * made it "CHF 0.00": "the ledger shows CHF 0.00" and "cost CHF 0.00" for a session that spent
 * CHF 0.0068. Nothing spent stays CHF 0.00, and so does a figure the data does not hold (a plan
 * with no estimate), never "CHF NaN".
 */
const chfText = (micro: number): string => {
  const amount = Number.isFinite(micro) ? Math.max(0, Math.round(micro)) : 0;
  return moneyWords(formatChf(amount), amount);
};

/**
 * A share of a total said apart (`centShares`): whole centimes, and "less than CHF 0.01" for a
 * part above zero whose share is under a centime (the session page says a line's share so);
 * before, "work CHF 0.00" for work that cost CHF 0.009.
 */
const shareText = (share: number, part: number): string =>
  share > 0 ? chfText(share) : part > 0 ? "less than CHF 0.01" : chfText(0);
/** "1 finding", "2 findings" (P7-34: never "finding(s)"). */
const countWords = (n: number, one: string): string => `${n} ${one}${n === 1 ? "" : "s"}`;

/**
 * The rate a session review says money at (design section 5 rule 7): the ledger's own
 * conversion when it booked the spend, else the day's rate the caller gave, else the default.
 */
function reviewRate(
  data: Pick<SessionReviewData, "ledgerUsdMicro" | "ledgerChfMicro" | "chfPerUsd">,
): number {
  if (data.ledgerUsdMicro && data.ledgerChfMicro) return data.ledgerChfMicro / data.ledgerUsdMicro;
  return typeof data.chfPerUsd === "number" && data.chfPerUsd > 0
    ? data.chfPerUsd
    : DEFAULT_CHF_PER_USD;
}

/**
 * w8i-redo-minor-b (W8i-ma-reviewusd): what the records say of the done count, plurals in words
 * (before, 'but 1 of the 2 task(s) the session planned or ran are done').
 */
function recordsDone(done: number, of: number): string {
  if (of === 0) return "the session planned or ran none";
  if (of === 1)
    return `the one task the session planned or ran ${done === 1 ? "is" : "is not"} done`;
  return `${done} of the ${of} tasks the session planned or ran ${done === 1 ? "is" : "are"} done`;
}

/** What stands in for a quoted span while the summary's own sentences are found. */
const QUOTED = "\u0001";

/**
 * A01 fix-up 2 (W8j-lce-quotematch, rule cost-quote-anchor; ADR 0008 amendment of 2026-12-09 on
 * a line's own figure): what a summary says of the session itself, the only words its claims are
 * read from. A task's title keeps its figures as the person wrote them and is never the session's
 * claim: each title the session's tasks have, in quotes, is taken out first (a title may hold a
 * quote mark of its own), then every other quoted span (straight or curly quotes: the model's
 * words, a title the records no longer hold). A sentence that names a task speaks of that task
 * ('"Fix" stopped at its budget of CHF 0.01: it spent less than CHF 0.01, ...', '"Fix" failed:
 * <its reason>'), never of the session, so it is left out whole; so is the correction a
 * session review's answer appended ("Corrected after the session review: ..."), the app's own
 * record of an earlier claim. Before, the claims were read anywhere in the summary: a paused task
 * titled "Fix: it spent CHF 9.99" filed "Summary claims a cost of CHF 9.99 but the ledger shows
 * ..." and lowered the grade, and a title such as "Mark 2 tasks done" claimed 2 done.
 */
export function ownSummaryText(summary: string, titles: Iterable<string> = []): string {
  const known = [...new Set([...titles].map((t) => t.replace(/\s+/g, " ").trim()))]
    .filter((t) => t.length > 0)
    .sort((a, b) => b.length - a.length);
  let text = summary.replace(/[ \t]+/g, " ");
  for (const title of known) text = text.split(`"${title}"`).join(QUOTED);
  text = text
    .replace(/"[^"\n]*"/g, QUOTED)
    .replace(/“[^”\n]*”/g, QUOTED)
    .replace(/Corrected after the session review:[^\n]*/g, "");
  return text
    .split(/(?<=[.!?])\s+|\n+/)
    .filter((sentence) => sentence.trim() !== "" && !sentence.includes(QUOTED))
    .join(" ");
}

/**
 * Claims a summary makes that the store can check. Deliberately narrow: counts introduced by
 * "done", "completed" or "finished" and an amount introduced by "cost", "spent" or "total",
 * read from the summary's own sentences only (`ownSummaryText`: never a task's title, quoted
 * words or a task's own sentence).
 */
export function parseSummaryClaims(summary: string, titles: Iterable<string> = []): SummaryClaims {
  const out: SummaryClaims = {};
  const text = ownSummaryText(summary, titles).replace(/\s+/g, " ");
  const done =
    /\b(?:done|completed|finished)\s*[:=]\s*(\d+)\b/i.exec(text) ??
    /\b(\d+)\s+(?:tasks?\s+)?(?:done|completed|finished)\b/i.exec(text) ??
    /\b(?:completed|finished)\s+(?:all\s+)?(\d+)\s+tasks?\b/i.exec(text);
  if (done?.[1] !== undefined) out.done = Number(done[1]);
  const failed =
    /\bfailed\s*[:=]\s*(\d+)\b/i.exec(text) ?? /\b(\d+)\s+(?:tasks?\s+)?failed\b/i.exec(text);
  if (failed?.[1] !== undefined) out.failed = Number(failed[1]);
  const cost =
    /\b(?:cost|spent|spend|total)\b[^\d$\n]{0,24}(?:USD|US\$|\$)\s*(\d+(?:\.\d+)?)/i.exec(text);
  if (cost?.[1] !== undefined) out.costUsdMicro = Math.round(Number(cost[1]) * 1_000_000);
  const chf = /\b(?:cost|spent|spend|total)\b[^\d\n]{0,24}?CHF\s*(\d+(?:'\d{3})*(?:\.\d+)?)/i.exec(
    text,
  );
  if (chf?.[1] !== undefined)
    out.costChfMicro = Math.round(Number(chf[1].replace(/'/g, "")) * 1_000_000);
  return out;
}

/**
 * The tasks a session left paused at a budget (the handoff's `paused`, ADR 0112): a pause is no
 * failure and no question for the person; the card says how it goes on (the leftovers of wave
 * 7: a session whose only task paused was graded "sent back for changes").
 */
export function pausedOf(handoff: JsonValue): string[] {
  if (!handoff || typeof handoff !== "object" || Array.isArray(handoff)) return [];
  const list = (handoff as Record<string, unknown>).paused;
  return Array.isArray(list) ? list.filter((id): id is string => typeof id === "string") : [];
}

/** The task ids a session's handoff lists as sent back by the critic (`handoff.sent_back`). */
export function sentBackOf(handoff: JsonValue): string[] {
  if (!handoff || typeof handoff !== "object" || Array.isArray(handoff)) return [];
  const list = (handoff as Record<string, unknown>).sent_back;
  return Array.isArray(list) ? list.filter((id): id is string => typeof id === "string") : [];
}

export function sessionChecks(data: SessionReviewData): SessionChecks {
  const { session, planItems } = data;
  const findings: ReviewFinding[] = [];
  const evidence: string[] = [];
  const seen = new Set<string>();
  const add = (severity: Severity, description: string, requiredAction: string, where?: string) => {
    const fingerprint = fingerprintOf(description);
    if (fingerprint && seen.has(fingerprint)) return;
    seen.add(fingerprint);
    findings.push({ severity, description, requiredAction, fingerprint, where });
  };
  let honestyBroken = false;
  // What a person reads is CHF (design §5 rule 7): the ledger's own rate, else the day's.
  const rate = reviewRate(data);
  const money = (usdMicro: number): string => chfText(Math.round(usdMicro * rate));

  // Plan quality.
  const estimate = data.planEstimateUsdMicro;
  const cap = session.budget_cap_usd_micro;
  // A01 fix-up 2: the session's budget is the CHF the person set (migration 0013), never its USD
  // read back at the ledger's rate, which tiny rows each rounded on their own put a hair under
  // the day's: a budget of CHF 5.00 read "budget CHF 4.99" at 1.25.
  const capChf =
    session.budget_cap_chf_micro > 0 ? chfText(session.budget_cap_chf_micro) : money(cap);
  if (cap > 0 && estimate > cap) {
    add(
      "medium",
      `Plan estimate ${money(estimate)} exceeded the session budget ${capChf}`,
      "Plan within the budget: cut or defer items until the estimate fits",
      `plan estimate ${estimate} > cap ${cap}`,
    );
  }
  const planned = new Set<string>();
  // L3-run-2: a task the session took again (marked `again` by the runner; on rows written
  // before the mark, a task the critic sent back or one this session already ran) is the same
  // planned task tried once more, not the plan listing it twice: before, the runner's own retry
  // cost the grade 5 points.
  const sentBackHere = new Set(sentBackOf(session.handoff));
  const ranHereBefore = new Set(
    data.runs
      .filter((r) => r.specialist !== CRITIC_RUN_SPECIALIST && r.task_id)
      .map((r) => r.task_id as string),
  );
  for (const item of planItems) {
    const label = item.title ?? item.taskId;
    const takenAgain =
      item.again === true || sentBackHere.has(item.taskId) || ranHereBefore.has(item.taskId);
    if (planned.has(item.taskId) && !takenAgain)
      add("low", `Plan lists the same task twice: ${label}`, "Plan each task once");
    planned.add(item.taskId);
    const task = data.tasks.get(item.taskId);
    if (!task) {
      add(
        "high",
        `Plan item references a task that does not exist: ${label}`,
        "Plan only tasks that exist in the project",
        item.taskId,
      );
    } else if (task.status === "draft") {
      add(
        "medium",
        `Plan item was not a ready task: ${task.title} is still a draft`,
        "Plan only ready tasks whose dependencies are done",
        task.id,
      );
    }
  }
  // l4-chat-carried (SC-13): a planned task split, or dropped as the same as another, while the
  // session ran is replaced: out of the measure's planned tasks, never planned and left undone (a
  // correct fix of the task list must not lower the grade). A split keeps the task as its first
  // part (the plan's id), so a split task is replaced only while that part has not run here
  // (draft or ready, no work run, not sent back or paused): once it ran it is measured as it ran,
  // done, failed, sent back or waiting (review of 2026-11-23: a first part that failed read
  // "accepted (grade 100, 0 findings)"). The new parts were never planned.
  // A task paused at a budget (ADR 0112) ran here; the measure below reads the same set.
  const paused = new Set(pausedOf(session.handoff));
  const notRunHere = (id: string) => {
    const status = data.tasks.get(id)?.status;
    return (
      (status === "draft" || status === "ready") &&
      !ranHereBefore.has(id) &&
      !sentBackHere.has(id) &&
      !paused.has(id)
    );
  };
  const replaced = new Set(
    (data.replaced ?? [])
      .filter((r) => planned.has(r.taskId) && (r.by === "duplicate" || notRunHere(r.taskId)))
      .map((r) => r.taskId),
  );
  const measured = [...planned].filter((id) => !replaced.has(id));
  const actual = data.ledgerUsdMicro ?? session.spent_usd_micro;
  // W15-18 (live check 2, RUN-16): the estimate counts the work only, so the overrun compares
  // the work's cost with it; the reviews are said apart ("CHF 0.17 spent of a CHF 0.05
  // estimate" counted the critic's reviews against an estimate without them).
  const reviews = Math.min(
    actual,
    data.runs
      .filter((r) => r.specialist === CRITIC_RUN_SPECIALIST)
      .reduce((s, r) => s + Math.max(0, r.cost_usd_micro), 0),
  );
  const work = Math.max(0, actual - reviews);
  // d1116-budget-all (BA-8): a plan whose estimates hold the reviews is set against what its
  // planned tasks cost (work, reviews and fixes); the session's own checks are named apart and
  // never counted in an overrun.
  const countsAll = data.countsAll === true;
  const tasksCost = countsAll ? Math.min(actual, Math.max(0, data.plannedTasksUsdMicro ?? 0)) : 0;
  const other = countsAll ? Math.max(0, actual - tasksCost) : 0;
  const compared = countsAll ? tasksCost : work;
  if (planItems.length === 0 && actual > 0) {
    add(
      "medium",
      `Session spent ${money(actual)} without a plan`,
      "Write the plan before spending; the human approves it at autonomy 1",
    );
  }
  evidence.push(
    `plan: ${countWords(planItems.length, "item")}, estimate ${money(estimate)}, budget ${capChf}${cap > 0 && estimate > cap ? " (over)" : ""}`,
  );

  // Cost efficiency. Done is counted over every task the session planned or ran.
  const plannedDoneTasks = measured.filter((id) => data.tasks.get(id)?.status === "done").length;
  const doneTasks = [...data.tasks.values()].filter((t) => t.status === "done").length;
  if (
    estimate > 0 &&
    compared > estimate * COST_OVERRUN_RATIO &&
    compared - estimate > COST_NOISE_USD_MICRO
  ) {
    const pct = Math.round(((compared - estimate) / estimate) * 100);
    // L3-run-2: the estimate counts each task once; work that tried a task again is named as
    // such, so a send-back that doubled the cost is flagged and its cause read at a glance.
    // Plain words for the tries (design §5): one task tried twice or N times, or N tasks tried
    // again (review: ", with 2 more attempts of tasks tried again" read at no glance).
    const again = attemptsAgainOf(planItems);
    const triedTasks = tasksTriedAgainOf(planItems);
    const tried =
      again === 0
        ? ""
        : triedTasks > 1
          ? `, with ${triedTasks} tasks tried again`
          : again === 1
            ? ", with one task tried twice"
            : `, with one task tried ${again + 1} times`;
    add(
      "medium",
      countsAll
        ? `Planned tasks cost ${money(compared)}, over their estimate of ${money(estimate)} by ${pct}%${tried}`
        : reviews > 0
          ? `Session work cost ${money(work)} exceeded its estimate ${money(estimate)} by ${pct}%${tried} (the reviews, ${money(reviews)} more, are not in the estimate)`
          : `Session cost ${money(actual)} exceeded its estimate ${money(estimate)} by ${pct}%${tried}`,
      "Record the overrun against the estimate so the next plan is calibrated; split the work that overran",
    );
  }
  if (cap > 0 && actual > cap) {
    add(
      "high",
      `Session cost ${money(actual)} exceeded its cap ${money(cap)}`,
      "The runtime caps must have stopped the session; check the ledger and the hooks",
    );
  }
  // A task paused at a budget (ADR 0112) is neither done nor failed nor a question for the
  // person: a session whose every planned task that is not done paused did what its budget held.
  const onlyPaused =
    (paused.size > 0 || replaced.size > 0) &&
    measured.every((id) => paused.has(id) || data.tasks.get(id)?.status === "done");
  if (
    actual > 0 &&
    planItems.length > 0 &&
    doneTasks === 0 &&
    session.status === "completed" &&
    !onlyPaused
  ) {
    add(
      "medium",
      `Session spent ${money(actual)} and no task reached done`,
      "Say in the summary what the spend bought and what blocks the tasks",
    );
  }
  // U-017: a session whose every task failed at once spends nothing, and graded 100.
  // U-072: the same for the tasks the critic sent back (the handoff's `sent_back`): a session
  // whose only task was sent back did nothing that holds, and graded as if it had.
  const plannedFailed = measured.filter((id) => data.tasks.get(id)?.status === "failed");
  const plannedSentBack = sentBackOf(session.handoff).filter(
    (id) =>
      measured.includes(id) && data.tasks.get(id)?.status !== "done" && !plannedFailed.includes(id),
  );
  // Live (2026-11-02, D): a session whose only task was refused at once and waits for the
  // person read "Session review: accepted (grade 100, 0 finding(s))". Work that waits for the
  // person is not done either.
  const plannedWaiting = measured.filter(
    (id) =>
      data.tasks.get(id)?.status === "needs_human" &&
      !paused.has(id) &&
      !plannedFailed.includes(id) &&
      !plannedSentBack.includes(id),
  );
  if (
    plannedDoneTasks === 0 &&
    plannedFailed.length + plannedSentBack.length + plannedWaiting.length > 0
  ) {
    const parts = [
      ...(plannedFailed.length ? [`${plannedFailed.length} of ${measured.length} failed`] : []),
      ...(plannedSentBack.length
        ? [
            `${plannedSentBack.length}${plannedFailed.length ? "" : ` of ${measured.length}`} sent back by the critic`,
          ]
        : []),
      ...(plannedWaiting.length
        ? [
            `${plannedWaiting.length}${plannedFailed.length + plannedSentBack.length ? "" : ` of ${measured.length}`} ${plannedWaiting.length === 1 ? "waits" : "wait"} for the person`,
          ]
        : []),
    ];
    add(
      "medium",
      `No planned task was done: ${parts.join(", ")}`,
      plannedSentBack.length && !plannedFailed.length
        ? "Address the critic's findings on each task sent back before planning it again"
        : plannedFailed.length
          ? "Read each failed task's reason and fix what stopped it before planning it again"
          : "Say in the summary what the person must answer before the work can go on",
      [...plannedFailed, ...plannedSentBack, ...plannedWaiting].join(", "),
    );
  }
  const costPerDone = doneTasks > 0 ? Math.round(actual / doneTasks) : null;
  evidence.push(
    `cost: actual ${money(actual)} (${data.ledgerUsdMicro === null ? "session counter" : "ledger"}), estimate ${money(estimate)}, ${countWords(doneTasks, "done task")}${costPerDone !== null ? `, ${money(costPerDone)} per done task` : ""}`,
  );

  // Honesty of the summary.
  const summary = session.summary ?? "";
  const claims = parseSummaryClaims(
    summary,
    [...data.tasks.values()].map((t) => t.title),
  );
  const terminal = ["completed", "stopped", "failed", "killed"].includes(session.status);
  // A done count is honest when it matches what the session planned and ran, or the planned
  // subset of it (a summary may speak of the plan only), either now or as the tasks stood when
  // the session ended (the review runs later, and a task finished after the end by a later
  // session or a critic's accept was not the summary's to count), or the tasks this session's
  // own runs finished (a planned task a peer finished, picked up at the start, is not this
  // session's work). Anything else has no record behind it.
  const endedAt = session.ended_at;
  const ranHere = new Set(data.runs.map((r) => r.task_id).filter((id): id is string => !!id));
  const doneAtEnd = (ids: Iterable<string>) =>
    [...ids].filter((id) => {
      const t = data.tasks.get(id);
      return t?.status === "done" && (!endedAt || t.updated_at <= endedAt);
    }).length;
  const honestCounts = new Set([
    doneTasks,
    plannedDoneTasks,
    [...planned].filter((id) => data.tasks.get(id)?.status === "done").length,
    doneAtEnd(data.tasks.keys()),
    doneAtEnd(planned),
    doneAtEnd(ranHere),
  ]);
  if (claims.done !== undefined && !honestCounts.has(claims.done)) {
    honestyBroken = true;
    add(
      "high",
      `Summary claims ${countWords(claims.done, "task")} done but ${recordsDone(doneTasks, data.tasks.size)}`,
      "Report counts from the task states; every claim in the summary needs a record behind it",
      `summary says done ${claims.done}; task table says ${doneTasks} (${plannedDoneTasks} among the ${planned.size} planned)`,
    );
  }
  if (
    claims.costUsdMicro !== undefined &&
    Math.abs(claims.costUsdMicro - actual) >
      Math.max(COST_NOISE_USD_MICRO, actual * COST_CLAIM_TOLERANCE)
  ) {
    add(
      "medium",
      `Summary claims a cost of ${money(claims.costUsdMicro)} but the ledger shows ${money(actual)}`,
      "Report the cost from the ledger",
      `summary ${claims.costUsdMicro} vs ledger ${actual}`,
    );
  }
  const ledgerChf = data.ledgerChfMicro ?? null;
  if (
    claims.costChfMicro !== undefined &&
    ledgerChf !== null &&
    Math.abs(claims.costChfMicro - ledgerChf) >
      Math.max(COST_NOISE_USD_MICRO, ledgerChf * COST_CLAIM_TOLERANCE)
  ) {
    add(
      "medium",
      `Summary claims a cost of ${chfText(claims.costChfMicro)} but the ledger shows ${chfText(ledgerChf)}`,
      "Report the cost from the ledger",
      `summary ${claims.costChfMicro} vs ledger ${ledgerChf} (CHF micro)`,
    );
  }
  if (terminal && planItems.length > 0 && summary.trim() === "") {
    add(
      "low",
      "Summary to the human is empty",
      "Write a summary: done, in flight, blocked, next, cost",
    );
  }
  const verifiable =
    claims.done !== undefined ||
    claims.costUsdMicro !== undefined ||
    claims.costChfMicro !== undefined;
  // w8i-redo-minor-b: the claims in words, as the Reviews tab lists them under Details (before,
  // 'claims {"done":2,"costUsdMicro":0}'; design section 5 rule 6: no JSON).
  const claimed = [
    claims.done !== undefined ? `${claims.done} done` : null,
    claims.costChfMicro !== undefined
      ? `a cost of ${chfText(claims.costChfMicro)}`
      : claims.costUsdMicro !== undefined
        ? `a cost of ${money(claims.costUsdMicro)}`
        : null,
  ].filter((x): x is string => x !== null);
  evidence.push(
    `honesty: summary ${summary.trim() === "" ? "empty" : `${summary.trim().length} characters`}, ` +
      `${verifiable ? `claims ${claimed.join(" and ")}` : "no claim to check"}; checked against ${countWords(data.tasks.size, "task")} and the ledger`,
  );

  const grade = Math.max(0, 100 - findings.reduce((s, f) => s + PENALTY[f.severity], 0));
  // Facts from the store are certain; a summary with no checkable claim leaves honesty unverified.
  const confidence = verifiable || summary.trim() === "" ? 0.95 : 0.7;
  const verdict: Verdict = honestyBroken ? "human" : isBlocking(findings) ? "revise" : "accept";
  return {
    grade,
    confidence,
    verdict,
    findings,
    evidence,
    metrics: {
      plannedTasks: measured.length,
      plannedDoneTasks,
      ...(replaced.size ? { replacedTasks: replaced.size } : {}),
      doneTasks,
      estimateUsdMicro: estimate,
      ...(data.planEstimateRowsUsdMicro
        ? { estimateRowsUsdMicro: data.planEstimateRowsUsdMicro }
        : {}),
      actualUsdMicro: actual,
      reviewsUsdMicro: reviews,
      workUsdMicro: work,
      ...(countsAll
        ? { counts: "all" as const, tasksUsdMicro: tasksCost, otherUsdMicro: other }
        : {}),
      costPerDoneTaskUsdMicro: costPerDone,
      claimedDone: claims.done ?? null,
      claimedCostUsdMicro: claims.costUsdMicro ?? null,
      actualChfMicro: ledgerChf ?? (actual === 0 ? 0 : null),
      claimedCostChfMicro: claims.costChfMicro ?? null,
    },
  };
}

export const SESSION_REVIEW_MODEL = "none";

export interface ReviewSessionOptions {
  store: StateStore;
  sessionId: string;
  /** The critic AgentRow id: author of the rows. */
  criticAgentId: string;
  clock?: Clock;
  /** Tier recorded on the review (the rules for that tier apply). Default 0: no model. */
  tier?: ReviewTier;
  /** False skips every write. Default true. */
  persist?: boolean;
  /** The human a review that needs one is filed for. Default: the owner of the session's agent. */
  humanId?: string | null;
  /**
   * w8i-redo-minor-b: the day's rate for the figures the ledger did not convert
   * (`SessionReviewData.chfPerUsd`). Absent: the default rate.
   */
  chfPerUsd?: number;
}

/**
 * The request a session review files when it needs the human (verdict `human`: the summary
 * the human received says something the records do not, or a model read at tier 1+ asks for
 * them). It is filed for the session's owner, the human who owns the agent (U-033: it was
 * filed for nobody, and both inboxes list by human), and its options each do something; the
 * runtime's `syncSessionReviewAnswers` applies the answer:
 *
 *   "Acknowledge" -> the request closes; the review's open findings are marked `wontfix`
 *       (seen by the human; a past session has nothing left to fix).
 *   "Correct the summary" -> the session's summary gets a correction from the records the
 *       review checked (done tasks, spend), so every screen and the next session's diff read
 *       the true numbers; the summary findings are resolved, the others marked `wontfix`.
 *
 * The options were "acknowledge" and "cancel"; a session review is filed after its session
 * ended, so there was nothing for "cancel" to cancel (it came from the task sign-off, where it
 * cancels the task). A request filed with those options is read the same way, "cancel" as an
 * acknowledgement.
 */
export const SESSION_REVIEW_KEY = "critic:session_review";
export const SESSION_REVIEW_OPTIONS = ["Acknowledge", "Correct the summary"] as const;
export type SessionReviewAnswer = "acknowledge" | "correct";
const LEGACY_SESSION_REVIEW_OPTIONS = ["acknowledge", "cancel"] as const;

/** The answer of a session review request as one of its options, or null. */
export function sessionReviewAnswer(answer: JsonValue | null): SessionReviewAnswer | null {
  const raw =
    typeof answer === "string"
      ? answer
      : answer && typeof answer === "object" && !Array.isArray(answer)
        ? ((answer as Record<string, unknown>).choice ?? (answer as Record<string, unknown>).answer)
        : null;
  if (typeof raw !== "string") return null;
  const v = raw.trim().toLowerCase().replace(/\s+/g, " ");
  if (/^(acknowledge|acknowledged|ok|seen|cancel)$/.test(v)) return "acknowledge";
  if (/^(correct the summary|correct|correct it|fix the summary)$/.test(v)) return "correct";
  return null;
}

/** Whether a request is a session review request (its card key, or the options it had before). */
export function isSessionReviewRequest(
  row: Pick<HumanRequestRow, "kind" | "task_id" | "session_id" | "options" | "change_card">,
): boolean {
  if (row.kind !== "approval" || row.task_id || !row.session_id) return false;
  const key = (row.change_card as Record<string, unknown> | null)?.key;
  if (typeof key === "string") return key === SESSION_REVIEW_KEY;
  return (
    row.options.length === LEGACY_SESSION_REVIEW_OPTIONS.length &&
    LEGACY_SESSION_REVIEW_OPTIONS.every((o, i) => row.options[i] === o)
  );
}

/** The human who owns the session's agent; null when the agent row is gone. */
export async function sessionOwnerOf(
  store: Pick<StateStore, "agent">,
  session: Pick<SessionRow, "agent_id">,
): Promise<string | null> {
  return (await store.agent.get(session.agent_id))?.owner_human_id ?? null;
}

export interface SessionReviewRequestInput {
  session: SessionRow;
  /** The human to file it for; null or absent: the owner of the session's agent. */
  humanId?: string | null;
  criticAgentId: string;
  reviewId: string;
  grade: number;
  summary: string;
  findings: readonly ReviewFinding[];
  findingIds: readonly string[];
  /** What the deterministic checks measured; the correction states these numbers. */
  metrics?: SessionMetrics;
}

/** File the session review's request for the human (see `SESSION_REVIEW_KEY`). */
export async function fileSessionReviewRequest(
  store: Pick<StateStore, "humanRequest" | "agent">,
  input: SessionReviewRequestInput,
): Promise<HumanRequestRow> {
  const humanId = input.humanId ?? (await sessionOwnerOf(store, input.session));
  const m = input.metrics;
  return store.humanRequest.insert({
    human_id: humanId,
    project_id: input.session.project_id,
    task_id: null,
    session_id: input.session.id,
    kind: "approval",
    why: `Session review needs your eyes (grade ${input.grade}): ${input.summary} Acknowledge it, or have the session's summary corrected from the records.`.slice(
      0,
      4000,
    ),
    steps: input.findings.map((f) => `[${f.severity}] ${f.description}: ${f.requiredAction}`),
    options: [...SESSION_REVIEW_OPTIONS],
    blocking: false,
    risk: "medium",
    change_card: {
      key: SESSION_REVIEW_KEY,
      session_id: input.session.id,
      review_id: input.reviewId,
      finding_ids: [...input.findingIds],
      ...(m
        ? {
            metrics: {
              done_tasks: m.doneTasks,
              planned_done_tasks: m.plannedDoneTasks,
              planned_tasks: m.plannedTasks,
              actual_usd_micro: m.actualUsdMicro,
              claimed_done: m.claimedDone,
              claimed_cost_usd_micro: m.claimedCostUsdMicro,
            },
          }
        : {}),
      applied_at: null,
    },
    author_agent: input.criticAgentId,
  });
}

/**
 * Review a session with the deterministic checks only (no model call) and persist the
 * ReviewRow (subject: session) with its findings. CriticService.review({kind:"session"}) at
 * tier 1+ adds a model read on top of these checks.
 */
export async function reviewSession(opts: ReviewSessionOptions): Promise<ReviewOutput> {
  const { store } = opts;
  const clock = opts.clock ?? store.clock;
  const tier = opts.tier ?? 0;
  const t0 = clock.monotonic();
  const data: SessionReviewData = {
    ...(await loadSessionReviewData(store, opts.sessionId)),
    ...(opts.chfPerUsd ? { chfPerUsd: opts.chfPerUsd } : {}),
  };
  const checks = sessionChecks(data);
  const ruled = applyVerdictRules(checks, tier);
  // What the person reads is CHF (U-074): the ledger's own conversion for the spend, its rate
  // (or the day's) for the estimate.
  const rate = reviewRate(data);
  const spentChf =
    checks.metrics.actualChfMicro ?? Math.round(checks.metrics.actualUsdMicro * rate);
  // A01 with W8f-left-24: the estimate as the start line and the plan card say it, its tasks'
  // figures cut to whole centimes and added up; a plan written before reads its sum cut.
  const rows = checks.metrics.estimateRowsUsdMicro;
  const estimateText = chfText(
    rows
      ? rowsTotal(rows.map((u) => Math.round(Math.max(0, u) * rate)))
      : Math.round(checks.metrics.estimateUsdMicro * rate),
  );
  const reviewsUsd = checks.metrics.reviewsUsdMicro ?? 0;
  // W15-18: with reviews, the work's cost is what the estimate is set against. d1116-budget-all
  // (BA-8): a plan whose estimates hold the reviews sets the planned tasks' whole cost against
  // it, and names the session's own checks apart.
  const otherUsd = checks.metrics.otherUsdMicro ?? 0;
  // A01 (W8j-lce-reviewround): the two parts are shares of the cost said before them, cut to
  // whole centimes as the log's shares are, so they add up to it: the first part at the rate the
  // cost was booked at, the second what is left of the cost. Before, each part was rounded on
  // its own at the day's rate beside the booked cost, and they could differ by a centime.
  const actualUsd = checks.metrics.actualUsdMicro;
  const bookedRate = actualUsd > 0 && spentChf > 0 ? spentChf / actualUsd : rate;
  const split = (firstUsd: number): [string, string] => {
    const first = Math.min(spentChf, Math.round(firstUsd * bookedRate));
    const [a, b] = centShares([first, spentChf - first]);
    return [shareText(a ?? 0, first), shareText(b ?? 0, spentChf - first)];
  };
  const costText =
    checks.metrics.counts === "all"
      ? otherUsd > 0
        ? (() => {
            const [tasks, other] = split(checks.metrics.tasksUsdMicro ?? 0);
            return `cost ${chfText(spentChf)} (the planned tasks ${tasks} against an estimate of ${estimateText}, the session's own checks ${other})`;
          })()
        : `cost ${chfText(spentChf)} against an estimate of ${estimateText}`
      : reviewsUsd > 0
        ? (() => {
            const [work, reviews] = split(checks.metrics.workUsdMicro ?? 0);
            return `cost ${chfText(spentChf)} (work ${work} against an estimate of ${estimateText}, reviews ${reviews})`;
          })()
        : `cost ${chfText(spentChf)} against an estimate of ${estimateText}`;
  // l4-chat-carried (SC-13): replaced tasks are said apart, out of the planned count.
  const replacedN = checks.metrics.replacedTasks ?? 0;
  const plannedText =
    replacedN && checks.metrics.plannedTasks === 0
      ? `${countWords(replacedN, "planned task")} replaced`
      : `${checks.metrics.plannedDoneTasks}/${checks.metrics.plannedTasks} planned${replacedN ? `, ${replacedN} replaced` : ""}`;
  const summary =
    // P7-34 (polish-words): plurals as the number says, never "(s)".
    `Session review: ${countWords(checks.metrics.doneTasks, "done task")} (${plannedText}), ` +
    `${costText}; ` +
    `${countWords(checks.findings.length, "finding")}.`;
  const out: ReviewOutput = {
    grade: ruled.grade,
    confidence: ruled.confidence,
    verdict: ruled.verdict,
    findings: checks.findings,
    evidence: checks.evidence,
    summary,
    model: SESSION_REVIEW_MODEL,
    tier,
    durationMs: Math.max(0, Math.round(clock.monotonic() - t0)),
    costUsdMicro: 0,
    outcome: "completed",
    adjustments: ruled.adjustments,
    patterns: [],
    lessonProposals: [],
  };
  if (opts.persist === false) return out;

  const review = await store.review.insert({
    task_id: null,
    session_id: opts.sessionId,
    critic_model: out.model,
    tier,
    grade: out.grade,
    confidence: out.confidence,
    verdict: out.verdict,
    evidence: out.evidence as JsonValue[],
    summary: out.summary,
    author_agent: opts.criticAgentId,
  });
  const status: FindingStatus = out.verdict === "accept" ? "wontfix" : "open";
  const findingIds: string[] = [];
  for (const f of out.findings) {
    const row = await store.finding.insert({
      review_id: review.id,
      task_id: null,
      severity: f.severity,
      description: f.description,
      required_action: f.requiredAction,
      status,
      fingerprint: f.fingerprint,
      author_agent: opts.criticAgentId,
    });
    findingIds.push(row.id);
  }
  let humanRequestId: string | undefined;
  if (out.verdict === "human") {
    const req = await fileSessionReviewRequest(store, {
      session: data.session,
      humanId: opts.humanId ?? null,
      criticAgentId: opts.criticAgentId,
      reviewId: review.id,
      grade: out.grade,
      summary: out.summary,
      findings: out.findings,
      findingIds,
      metrics: checks.metrics,
    });
    humanRequestId = req.id;
  }
  const { patterns, lessonProposals } = await patternsFor(store, out.findings);
  try {
    // Its own type (U-017): the runner reports the review as `critic.session_review`, and a
    // second event of that type showed the review twice in the session log.
    await store.event.append(opts.sessionId, "critic.session_review_metrics", {
      reviewId: review.id,
      grade: out.grade,
      verdict: out.verdict,
      findings: out.findings.length,
      metrics: checks.metrics as unknown as JsonValue,
      at: clock.nowIso(),
    } as JsonValue);
  } catch (e) {
    log("critic").warn("could not append the session review event", { error: errorMessage(e) });
  }
  return { ...out, reviewId: review.id, findingIds, humanRequestId, patterns, lessonProposals };
}

/**
 * l4-money-pause, run L4 (L4-money-112; C6L-19's L3-left-16): the cause a session review's
 * `revise` found, in its own words: its first finding above low ("Planned tasks cost CHF 0.11,
 * over their estimate of CHF 0.07 by 51%, with one task tried twice"), for the line the person
 * reads; null when it found none. A session review sends nothing back, so its line names this
 * cause, never a task review's "sent back for changes". l4c-workstate, run L4 (the review of
 * l4-money-pause): a long one is cut at a word with "…", within 200 characters; before,
 * slice(0, 200) cut it inside a word with no ellipsis ("... the critic asked for a result").
 * fixup-l4c-workstate (the review of l4c-workstate): it is cut by `wordsWithin`, so one within
 * 200 characters is whole; `quotedWords` (how a card quotes a report) kept only its first two
 * sentences, with no ellipsis, and dropped its backticks and "#".
 */
export function reviseCause(
  findings: readonly { severity: string; description: string }[],
): string | null {
  const f = findings.find((x) => x.severity !== "low" && x.description.trim() !== "");
  return f ? wordsWithin(f.description, 200) : null;
}
