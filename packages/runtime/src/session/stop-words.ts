import { usdWords } from "@forerunner/billing";
import { type StopBy, stopByOf } from "../enforcement/killswitch.ts";
import type { BudgetStopSource } from "./budget-pause.ts";
import { CREDENTIAL_WAIT_STOP, HANDOVER_CLAUDE_STOP } from "./credential-wait.ts";

/**
 * How a session ended, in the person's words (core-experience design §3.7, §4.9). Stop now,
 * Stop all and Quit all end the runs through the kill switch; before, every one of them read
 * "killed", "Kill switch: one session stopped" and left the task with the reason "kill switch",
 * so a person could not tell their own Stop from a crash or a quit. The place that asks for
 * the stop names whose it is (`KillSwitch.stop`'s `by`: the session page's Stop now, the
 * header's and the tray's Stop all, Quit, the chat's and the phone's stops); the runner and
 * the claim release read it from the abort and turn it into a stop reason, the task's reason
 * and the session's status line here. The reason's own words are never matched: the header
 * sends "stop all from the UI", the chat "human <id> via chat", the phone "remote stop from
 * device <id>", and each of them read as an error while only fixed strings were recognised.
 */

/** The kill switch reason of the session page's Stop now (`POST /sessions/:id/stop`). */
export const STOP_NOW_REASON = "stopped by you";
/** The kill switch reason of Stop all (`POST /kill` without a reason of its own). */
export const STOP_ALL_REASON = "kill switch from the app";
/** The kill switch reason of Quit (`POST /shutdown`). */
export const QUIT_REASON = "Forerunner quit";

/** Who ended a session from outside its run: the kill switch's `by`. */
export type PersonStop = StopBy;

/** The person's stop an abort names (the kill switch's `by`), or null for any other abort. */
export function personStopOf(reason: unknown): PersonStop | null {
  return stopByOf(reason);
}

/** The reason a task gets when its run is stopped this way (it goes back to ready). */
export function taskReasonForStop(stop: PersonStop): string {
  switch (stop) {
    case "you":
      return "Stopped by you";
    case "quit":
      return "Forerunner was closed";
    default:
      return "Stopped: Stop all";
  }
}

/** The stop reason a session that stopped after its current task carries. */
export const STOPPED_AFTER_TASK = "stopped_after_task";

/**
 * The stop reasons of a session ended by a task's pause at an outer limit (ADR 0112, review of
 * budget-stop): this month's cap, the project's budget, the subscription's share. Before, the
 * session took `budget_exceeded` and said "Stopped: the budget is used" and "The session's
 * budget is used." while its own budget was 1% spent, and the notification advised a larger
 * session budget, which the month's cap refuses. A stop at the session's own budget keeps
 * `budget_exceeded`.
 */
export const MONTH_CAP_STOP = "budget_month";
export const PROJECT_BUDGET_STOP = "budget_project";
export const PLAN_SHARE_STOP = "budget_plan";
const OUTER_LIMIT_STOPS: ReadonlySet<string> = new Set([
  MONTH_CAP_STOP,
  PROJECT_BUDGET_STOP,
  PLAN_SHARE_STOP,
]);

/** The session's stop reason for a pause at this limit (`BudgetStop.source`). */
export function budgetStopReasonOf(source: BudgetStopSource): string {
  switch (source) {
    case "month":
      return MONTH_CAP_STOP;
    case "project":
      return PROJECT_BUDGET_STOP;
    case "plan":
      return PLAN_SHARE_STOP;
    default:
      return "budget_exceeded";
  }
}

/**
 * R0-16 (U-116, spec I.5, ADR 0112 amended): the stop reasons of a session that finished its
 * current task and started no new one because this month's spend, the project's spend or the
 * subscription's share passed 80% of its limit. Before, that line was a warning event nobody
 * read: the runner took its next task, and the session ended "Done". The session's own 80% line
 * keeps `budget_finish_current`. None of these is a budget stop (`isBudgetStopReason`): no task
 * paused, the session ended cleanly between tasks.
 */
export const MONTH_LINE_STOP = "budget_month_line";
export const PROJECT_LINE_STOP = "budget_project_line";
export const PLAN_LINE_STOP = "budget_plan_line";

/** The outer limits that have an 80% line a session meets between tasks. */
export type OuterLineLevel = "month" | "project" | "plan";

/** The session's stop reason for the 80% line of this limit. */
export function lineStopReasonOf(level: OuterLineLevel): string {
  return level === "month"
    ? MONTH_LINE_STOP
    : level === "project"
      ? PROJECT_LINE_STOP
      : PLAN_LINE_STOP;
}

/** The limit a stop at an 80% line names, or null for any other stop. */
export function lineLevelOf(stopReason: string | null | undefined): OuterLineLevel | null {
  switch (stopReason) {
    case MONTH_LINE_STOP:
      return "month";
    case PROJECT_LINE_STOP:
      return "project";
    case PLAN_LINE_STOP:
      return "plan";
    default:
      return null;
  }
}

/**
 * The limit whose 80% line was passed, with its amount when known ("this month's cap of $1.00", "the project's budget of $1.00", "your Claude subscription's share").
 */
export function lineLimitWords(level: OuterLineLevel, capUsdMicro?: number): string {
  const of =
    typeof capUsdMicro === "number" && capUsdMicro > 0 ? ` of ${usdWords(capUsdMicro)}` : "";
  return level === "month"
    ? `this month's cap${of}`
    : level === "project"
      ? `the project's budget${of}`
      : "your Claude subscription's share";
}

/**
 * What lets work start again past an 80% line. Nothing starts by itself there: the tasks the line
 * kept from starting are plain ready rows (no card, no wake), and they run at the person's next
 * Start once the limit is raised or, for this month's cap, the month turns. A project's budget
 * counts all of the project's spending, with no month (`CapChecker`'s project measure), so only
 * a raise lifts its line. The subscription's share is the month's, against its
 * allowance (Settings -> Claude subscription allowance), and a new session does not know it is
 * past its line until a call of its own meets it, so its words say what the person does: press
 * Start next month, or raise that allowance first. Review of fix/s4-eighty (must-fix 2): before,
 * they borrowed the 100% stop's "it goes on once your subscription's usage resets" (`goOnAfter`),
 * true there of a paused card, and promised a restart that never came. Every limit's sentence
 * stays within the 120 characters the Inbox Update keeps of it (`sessionUpdateLine`).
 */
export function lineWayOut(level: OuterLineLevel): string {
  return level === "month"
    ? "raise it in Settings, or wait for next month"
    : level === "project"
      ? "raise it in Settings"
      : "press Start next month, or raise its allowance first";
}

/**
 * Where the limit past its line is raised: Settings for this month's cap, Other settings for the
 * project's budget (as its budget card links it, P7-19). The subscription's share has no row to
 * link from (its line is seen only in a run's calls).
 */
export function lineSettingsLink(level: Exclude<OuterLineLevel, "plan">): string {
  return level === "project" ? "/settings#other-settings" : "/settings";
}

/**
 * One sentence for every place that says the line (the task row's detail, the session's result,
 * the Inbox Update): "No new task starts past 80% of this month's cap of $1.00: raise it in
 * Settings, or wait for next month." `ended`: said of a session that ended there ("started").
 */
export function lineSentence(level: OuterLineLevel, capUsdMicro?: number, ended = false): string {
  return `No new task ${ended ? "started" : "starts"} past 80% of ${lineLimitWords(level, capUsdMicro)}: ${lineWayOut(level)}.`;
}

/**
 * The session log's line where an 80% line kept tasks from starting, once per session: '"Write
 * the second page" did not start: no new task starts past 80% of this month's cap of $1.00;
 * raise it in Settings, or wait for next month.' The month's and the project's amounts are the
 * caps checker's, as the result's stop line says them.
 */
export function outerLineLogText(
  line: { level: OuterLineLevel; capUsdMicro: number },
  titles: readonly string[],
): string {
  const quoted = titles.map((t) => `"${t}"`);
  const names =
    quoted.length <= 1
      ? (quoted[0] ?? "The next task")
      : quoted.length <= 3
        ? `${quoted.slice(0, -1).join(", ")} and ${quoted[quoted.length - 1]}`
        : `${quoted.slice(0, 3).join(", ")} and ${quoted.length - 3} more`;
  const cap = line.level === "plan" || !(line.capUsdMicro > 0) ? undefined : line.capUsdMicro;
  return `${names} did not start: no new task starts past 80% of ${lineLimitWords(line.level, cap)}; ${lineWayOut(line.level)}.`;
}

/** The badge of a session that ended at an 80% line ("Stopped at 80% of this month's cap"). */
export function lineStatusText(level: OuterLineLevel): string {
  return `Stopped at 80% of ${lineLimitWords(level)}`;
}

/** Whether a session ended at a budget: its own (`budget_exceeded`) or an outer limit's. */
export function isBudgetStopReason(stopReason: string | null | undefined): boolean {
  return stopReason === "budget_exceeded" || (!!stopReason && OUTER_LIMIT_STOPS.has(stopReason));
}

/**
 * The outer limit a session's stop names, short ("this month's cap of $0.23", "your Claude
 * subscription's share"), or null for any other stop. `capUsdMicro`: the limit's amount, when
 * known (the subscription's share has none in dollars).
 */
export function stopLimitWords(
  stopReason: string | null | undefined,
  capUsdMicro?: number,
): string | null {
  const of =
    typeof capUsdMicro === "number" && capUsdMicro > 0 ? ` of ${usdWords(capUsdMicro)}` : "";
  switch (stopReason) {
    case MONTH_CAP_STOP:
      return `this month's cap${of}`;
    case PROJECT_BUDGET_STOP:
      return `the project's budget${of}`;
    case PLAN_SHARE_STOP:
      return "your Claude subscription's share";
    default:
      return null;
  }
}

/**
 * The session's status in words (the session page's badge, the header chip, the Sessions list's
 * row): "Working", "Done", "Stopped by you", "Interrupted: Forerunner closed", ... One map for
 * every place (d1109-sessions, ADR 0116): a stop reason past the three live statuses is an
 * ended session's, so it is said in words that stay true later (design §5 rule 4): "Stopped to
 * wait for a Claude credential" (it read "Waiting for a Claude credential" after the credential
 * was back), "Ended with a plan for you to approve" (it read "Waiting for you: approve the plan"
 * after the plan was approved).
 */
export function sessionStatusText(
  status: string,
  stopReason: string | null | undefined,
  /**
   * fixup-w8-l4-leftovers (L4i-left-28): the session's own spend reached the outer limit it ended
   * at (`outerLimitPassed`): only then "Stopped at the project's budget" (a call billed more than
   * it was checked for); else it ended before the limit ran out.
   */
  limitPassed = false,
): string {
  if (status === "running") return "Working";
  if (status === "paused") return "Stopping after this task";
  if (status === "planned") return "Starting";
  switch (stopReason) {
    case "interrupted":
      return "Interrupted: Forerunner closed";
    case "you":
      return "Stopped by you";
    case STOPPED_AFTER_TASK:
    case "stopped_by_message":
      return "Stopped after the task, as asked";
    case "stop_all":
      return "Stopped: Stop all";
    case "quit":
      return "Stopped: Forerunner was closed";
    case "budget_exceeded":
    case "budget_finish_current":
      return "Stopped: the budget is used";
    // R0-16 (U-116): the session finished its task and started no new one past an 80% line.
    case MONTH_LINE_STOP:
    case PROJECT_LINE_STOP:
    case PLAN_LINE_STOP:
      return lineStatusText(lineLevelOf(stopReason) ?? "month");
    // w8-l4-leftovers (L4i-left-28): the task paused before the limit, which is never passed
    // (its room was too small for what came next): before, "Stopped at the project's budget"
    // read as all of it spent while part of it was left.
    case MONTH_CAP_STOP:
    case PROJECT_BUDGET_STOP:
    case PLAN_SHARE_STOP:
      return limitPassed
        ? `Stopped at ${stopLimitWords(stopReason)}`
        : `Ended before ${stopLimitWords(stopReason)} ran out`;
    case "timeout":
      return "Stopped: the time limit was reached";
    case "plan_awaiting_approval":
      return "Ended with a plan for you to approve";
    case "nothing_runnable":
      return "Ended: nothing could run";
    // w8j-plain-words (W8j-rvst-nothingran): a Start that found every task done (it waited for
    // the session that did the last one). Its result says "Nothing was left to run."; before,
    // the badge beside it said "Ended: nothing could run", the words kept for open tasks that
    // cannot run, as if something were wrong.
    case NOTHING_LEFT_END:
      return "Ended: nothing was left to run";
    // w8h-words-redo (W8g-sm2-badge): the result line says why (GitHub still did not answer).
    case KEPT_PR_STILL_WAITS_END:
      return "Ended";
    // U-078: no Claude credential could serve its work then; the result says when it goes on.
    case CREDENTIAL_WAIT_STOP:
      return "Stopped to wait for a Claude credential";
    // w8h-start-tests (fix-up): the handover test's session waits for nothing (its job ends the
    // test); before, it read "Stopped to wait for a Claude credential".
    case HANDOVER_CLAUDE_STOP:
      return "Stopped when Claude was not available";
    default:
      break;
  }
  if (status === "completed") return "Done";
  if (status === "failed") return "Failed";
  return "Stopped";
}

/**
 * A planning call's status in words (the plan from a brief, ADR 0055; d1109-sessions): its row
 * is a session of its own, and before it read "Done" or "Failed" beside "intake: Quote page
 * (completed)". "Drafting the plan" while the call runs, "Plan drafted" once the plan was
 * filed, "Planning failed" when it ended without one, as the project's status says it.
 */
export function planningStatusText(status: string): string {
  if (status === "running" || status === "planned" || status === "paused")
    return "Drafting the plan";
  if (status === "completed") return "Plan drafted";
  return "Planning failed";
}

/**
 * How many tasks a finished session left waiting for the person (`handoff.blocked`: the tasks
 * that need an answer or failed, each with its card). A session that "completed" with those is
 * not simply "Done" (wave 1 handoff).
 */
export function blockedOfHandoff(handoff: unknown): EndedWaits {
  if (!handoff || typeof handoff !== "object" || Array.isArray(handoff))
    return { needYou: 0, paused: 0 };
  const ids = (k: "blocked" | "paused") => {
    const v = (handoff as Record<string, unknown>)[k];
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  };
  const paused = new Set(ids("paused"));
  const reviews = reviewWaitIds(handoff);
  const blocked = ids("blocked");
  const waiting = blocked.filter((id) => paused.has(id));
  const reviewWaits = waiting.filter((id) => reviews.has(id)).length;
  return {
    needYou: blocked.filter((id) => !paused.has(id)).length,
    paused: waiting.length - reviewWaits,
    ...(reviewWaits ? { reviewWaits } : {}),
  };
}

/**
 * fixup-w8-l4-leftovers (L4i-left-31): the paused tasks of a session whose work is done and only
 * whose review waits for room: `handoff.review_waits` (written since w8-l4-leftovers) and, for a
 * row written before it, the outcome's paused tasks marked `reviewWaits` (L4-money-111), so an
 * older session's badge says it the same way.
 */
export function reviewWaitIds(handoff: unknown): Set<string> {
  const out = new Set<string>();
  if (!handoff || typeof handoff !== "object" || Array.isArray(handoff)) return out;
  const h = handoff as { review_waits?: unknown; outcome?: { paused?: unknown } | null };
  if (Array.isArray(h.review_waits))
    for (const id of h.review_waits) if (typeof id === "string") out.add(id);
  const paused = h.outcome && typeof h.outcome === "object" ? h.outcome.paused : undefined;
  if (Array.isArray(paused))
    for (const t of paused)
      if (t && typeof t === "object" && (t as { reviewWaits?: unknown }).reviewWaits === true) {
        const id = (t as { id?: unknown }).id;
        if (typeof id === "string") out.add(id);
      }
  return out;
}

/** "1 review waits for room", "2 reviews wait for room" (L4i-left-31: one wording). */
export function reviewWaitsWords(n: number): string {
  return `${n} ${n === 1 ? "review waits" : "reviews wait"} for room`;
}

/**
 * What a finished session left waiting (W15B-10): the tasks that need the person (a card that
 * asks, a failed task) and those paused at a budget (`handoff.paused`), said apart as the log's
 * end line says them ("Session over: 2 paused.").
 */
export interface EndedWaits {
  needYou: number;
  paused: number;
  /**
   * w8-l4-leftovers (L4i-left-31): paused tasks whose work is done and only whose review waits
   * for room (`handoff.review_waits`), said as their rows say it, never as "paused".
   */
  reviewWaits?: number;
}

/**
 * "Ended: 1 task needs you" for a session that finished with tasks waiting for the person;
 * "Ended: 2 paused" for tasks paused at a budget, "Ended: 1 task needs you, 2 paused" with both
 * (W15B-10: before, a paused task counted as needing the person, "Ended: 3 tasks need you",
 * beside the log's "Session over: 3 paused."). A bare number counts them all as needing you.
 */
export function endedStatusText(
  status: string,
  stopReason: string | null,
  waits: number | EndedWaits,
  /** fixup-w8-l4-leftovers (L4i-left-28): `sessionStatusText`'s `limitPassed`. */
  limitPassed = false,
): string {
  const text = sessionStatusText(status, stopReason, limitPassed);
  const {
    needYou,
    paused,
    reviewWaits = 0,
  } = typeof waits === "number" ? { needYou: waits, paused: 0 } : waits;
  if (status !== "completed" || needYou + paused + reviewWaits === 0 || text !== "Done")
    return text;
  const parts = [
    needYou ? `${needYou} ${needYou === 1 ? "task needs" : "tasks need"} you` : null,
    paused ? `${paused} paused` : null,
    reviewWaits ? reviewWaitsWords(reviewWaits) : null,
  ].filter(Boolean);
  return `Ended: ${parts.join(", ")}`;
}

/**
 * l4-starts-sessions (L4-money-213): the Sessions row's own end words for a session that ended
 * with tasks that needed the person (its counts say "2 needed you") while some of them still
 * wait now: "1 still needs you", "2 still need you, 1 paused" (before: "Ended: 1 task needs you"
 * beside "2 needed you", two counts for one thing). The session page's badge keeps
 * `endedStatusText` (L-21); null when nothing needs the person now (the row then reads as
 * `endedStatusText` says, "Done" when nothing waits).
 */
export function stillWaitsText(waits: EndedWaits): string | null {
  if (waits.needYou <= 0) return null;
  const still = `${waits.needYou} still ${waits.needYou === 1 ? "needs" : "need"} you`;
  // fixup-w8-l4-leftovers (L4i-left-31): a review that waits is said as its row says it.
  return [
    still,
    waits.paused ? `${waits.paused} paused` : null,
    waits.reviewWaits ? reviewWaitsWords(waits.reviewWaits) : null,
  ]
    .filter(Boolean)
    .join(", ");
}

/**
 * fixup-w8-l4-leftovers (L4i-left-28): whether a session that ended at an outer limit spent all of
 * it (its outcome's `spentUsdMicro` against `stopCapUsdMicro`, the limit's amount): a call billed
 * more than it was checked for can take a run past it. Without both figures: not passed.
 */
export function outerLimitPassed(
  o:
    | { spentUsdMicro?: unknown; stopCapUsdMicro?: unknown; stopUsedUsdMicro?: unknown }
    | null
    | undefined,
): boolean {
  // F128 (ADR 0131): what the whole month or project had spent, when the session kept it; a cap
  // lowered while it worked was passed while the session's own spend stayed far below it.
  const spent = o?.stopUsedUsdMicro ?? o?.spentUsdMicro;
  const cap = o?.stopCapUsdMicro;
  return typeof spent === "number" && typeof cap === "number" && cap > 0 && spent >= cap;
}

/** `outerLimitPassed` of a session row's handoff (its `outcome`). */
export function outerLimitPassedOfHandoff(handoff: unknown): boolean {
  if (!handoff || typeof handoff !== "object" || Array.isArray(handoff)) return false;
  const o = (handoff as { outcome?: unknown }).outcome;
  return o && typeof o === "object" ? outerLimitPassed(o as Record<string, unknown>) : false;
}

/** `handoff.stop_reason` of a session row, or null. */
export function stopReasonOfHandoff(handoff: unknown): string | null {
  if (!handoff || typeof handoff !== "object" || Array.isArray(handoff)) return null;
  const r = (handoff as { stop_reason?: unknown }).stop_reason;
  return typeof r === "string" ? r : null;
}

/**
 * w8h-words-redo (W8g-sm2-badge): the end, for its words only, of a Start whose only work was
 * opening work kept for GitHub while GitHub still did not answer (the runner's
 * `nothing_runnable` with `pullRequestsWaiting`). Its result line says it once ("GitHub still
 * did not answer: the pull request of "X" opens at your next Start once it does."), so the badge
 * says "Ended" and the log's end line "Session over."; before, both said "nothing could run"
 * beside it. Never stored: the stop reason stays `nothing_runnable` for every rule that reads it.
 */
export const KEPT_PR_STILL_WAITS_END = "kept_pr_still_waits";

/**
 * w8j-plain-words (W8j-rvst-nothingran): the end, for its words only, of a Start that found
 * every task of its project done (the runner's `nothing_runnable` with no open task left; its
 * outcome's `nothingLeft`). Its badge and the log's end line say "Ended: nothing was left to
 * run", as its result says "Nothing was left to run."; "nothing could run" stays for a project
 * with open tasks that cannot run. Never stored: the stop reason stays `nothing_runnable`.
 */
export const NOTHING_LEFT_END = "nothing_left";

/**
 * The stop reason as an ended session's words read it (`KEPT_PR_STILL_WAITS_END` for that end,
 * `NOTHING_LEFT_END` for a Start that found every task done).
 */
export function endWordsReason(
  stopReason: string | null,
  keptPrWaits: number,
  nothingLeft = false,
): string | null {
  if (stopReason !== "nothing_runnable") return stopReason;
  if (keptPrWaits > 0) return KEPT_PR_STILL_WAITS_END;
  return nothingLeft ? NOTHING_LEFT_END : stopReason;
}

/** `endWordsReason` of a stored session (its handoff's outcome lists the kept work that waits). */
export function endWordsReasonOfHandoff(handoff: unknown): string | null {
  const outcome = (
    handoff as { outcome?: { pullRequestsWaiting?: unknown; nothingLeft?: unknown } } | null
  )?.outcome;
  const waits = outcome?.pullRequestsWaiting;
  return endWordsReason(
    stopReasonOfHandoff(handoff),
    Array.isArray(waits) ? waits.length : 0,
    outcome?.nothingLeft === true,
  );
}
