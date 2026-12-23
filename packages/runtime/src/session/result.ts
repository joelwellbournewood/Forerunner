import { aboutUsd, formatUsd, usdWords, usdWordsFirst } from "@forerunner/billing";
import type { StateStore, TaskRow, WaitingTask } from "@forerunner/state";
import { leftOutSentence, waitsForNextSessionSentence } from "../daemon/oversize-words.ts";
import { plainReason } from "../daemon/task-words.ts";
import {
  type HeldByPullRequest,
  heldByPullRequestsLine,
  heldStillWaitsLine,
  OTHER_COMPUTER,
} from "../loop/status-board-words.ts";
import { forerunnerOf } from "../loop/status-read.ts";
import {
  githubWaitResultLine,
  prLimitResultLines,
  prOpenedResultLine,
  prStillWaitsResultLine,
  prWaitsResultLine,
} from "./github-wait.ts";
import { keptHereSentence, namesOf } from "./recovery.ts";
import {
  lineLevelOf,
  lineSentence,
  MONTH_CAP_STOP,
  outerLimitPassed,
  PLAN_SHARE_STOP,
  PROJECT_BUDGET_STOP,
  stopLimitWords,
} from "./stop-words.ts";

/**
 * A session's result in the person's words (core-experience design §5, "Session result"):
 * at most three lines, what needs the person first, then what happened, then what is next and
 * the money, task names in quotes, dollars, no zero counts, computed at the end from the tasks as
 * they stand then. Before, it was one paragraph of about fifteen templates that opened with a
 * waiting list captured before the work ran (tasks done minutes earlier read "(ready)"), ended
 * with six zero counts and gave the budget in another currency; the same paragraph went to the session page,
 * the Overview, an Inbox message and the notification.
 */

/** One task as the result names it. */
export interface NamedTask {
  id: string;
  title: string;
}

/**
 * A ready task a session left to another Forerunner (`by`, its GitHub login). fixup-w8f-feed-nc
 * (blocking 1): `why` and `number` when it waits for that Forerunner's pull request rather than
 * its work (W8e-left-6 the same work, W8e-left-43 files only that pull request has), so the
 * result says Next's sentence; absent for a fresh Working on now line, as before.
 */
export type LeftToOther = NamedTask & {
  by: string;
  /** w8h-github-work-rest (W8f-left-2): `same_work_merged`, pull request `number` did it and is merged. */
  why?: "same_work" | "needs_files" | "same_work_merged";
  number?: number;
  /**
   * fixup-w8f-feed-tail (W8e-left-60's sibling): `by` is this install's own login: the person's
   * other computer (said "your other computer"). Absent in an outcome kept before it.
   */
  yours?: boolean;
  /**
   * w8i-redo-minor-a (W8i-rw-holdrepeat): an earlier session of the project said this hold with
   * the same line and nothing of the task's came in between (the runner's `heldRepeat`): the
   * result and the Update leave it out (`leftToOthersLines`); Next and the task's row keep it.
   */
  saidBefore?: true;
};

/**
 * What the last session did, for the Overview and Chat (`summary_cache.last_session.outcome`):
 * the lists behind the result's lines, so a screen can link each task instead of parsing text.
 */
export interface LastSessionOutcome {
  done: NamedTask[];
  failed: (NamedTask & { reason: string })[];
  needsYou: NamedTask[];
  /** Ready tasks the session did not get to (the budget, a stop), or that became ready late. */
  leftOver: NamedTask[];
  /**
   * U-111 (W8j-lce-stopkept-words): those of `leftOver` whose finished work is kept for its
   * review (`reviewWaitsFor`: Stop now cut the review or the push), with the pull request their
   * push opened. The next Start only reviews them, so the result says so (`keptHereSentence`),
   * never "ready to continue". Absent when none (and in results written before).
   */
  reviewKept?: (NamedTask & { prUrl: string | null })[];
  /**
   * w8-github-feed (W8c-left-7): ready tasks left to another Forerunner, whose announcement on
   * GitHub covers them (`by`, its GitHub login): they wait while it works on them, and the next
   * Start leaves them too while its line is fresh. Never in `leftOver`.
   */
  leftToOthers?: LeftToOther[];
  /**
   * w8g-github-work (W8f-left-1; review B4): ready tasks that could not begin because GitHub did
   * not answer: said with the session log's own line (`githubWaitLine`), never "ready to
   * continue"; several in one sentence (`githubWaitResultLine`). Never in `leftOver`.
   */
  waitsForGitHub?: NamedTask[];
  /**
   * w8g-start-money (W8g-ghw-B3): accepted work kept on this computer whose pull request the
   * session's start opened once GitHub answered (`number`, null when unknown), said with the
   * log's own line (`prOpenedLine`; several in one sentence, `prOpenedResultLine`); absent when
   * none.
   */
  pullRequestsOpened?: (NamedTask & { number: number | null })[];
  /**
   * W8g-ghw-B3: such work the start found GitHub still not answering for (`prStillWaitsLine`;
   * several in one sentence, `prStillWaitsResultLine`). live-early fixup 3 (W8j-stf-sourcewords):
   * with `limit` (GitHub's limit as `limitClause` said it, in the owner's zone) when GitHub's rate
   * limit refused it, at the start or at its accept in this session: said as the log says it
   * (`prLimitLine`; several, `prLimitResultLines`), never "GitHub still did not answer".
   */
  pullRequestsWaiting?: (NamedTask & { limit?: string })[];
  /**
   * w8j-plain-words (W8j-rvst-nothingran): a Start that ran nothing because every task of its
   * project was done (`nothing_runnable` with no open task): its badge and end line say "Ended:
   * nothing was left to run" (`NOTHING_LEFT_END`, stop-words.ts), as its result says it.
   */
  nothingLeft?: boolean;
  /**
   * w8h-github-words (W8g-ghw2-lastresult): done tasks of this session whose work is kept on this
   * computer until GitHub takes its pull request (`PR_WAITS_REASON`), said in Next's words
   * (`prWaitsNext`; several in one sentence, `prWaitsResultLine`); absent when none.
   * live-early fixup 4 (W8j-stf-sourcewords): also those whose pull request waits for GitHub's
   * limit to lift (`keptForPullRequest`): each counts as waiting ("Nothing left." is not said),
   * and is said by its limit line (`pullRequestsWaiting` with `limit`), never again here.
   */
  prWaits?: NamedTask[];
  /**
   * Tasks that wait on another one that is not done, with what they wait on; `waitsOnIds` the
   * ids of those tasks (fixup-l4-selftasks-chat: the result names which wait on a decision; an
   * outcome kept before it has none and is matched by title).
   */
  waiting: (NamedTask & { waitsOn: string[]; waitsOnIds?: string[] })[];
  /** Full-review tasks waiting for the Docker sandbox. */
  waitingForDocker: NamedTask[];
  stopReason: string;
  /**
   * The amount of the outer limit a pause ended the session at (`budget_month`,
   * `budget_project`, ADR 0112), in dollars: the result's "Ended before this month's cap of $0.23 ran out."
   */
  stopCapUsdMicro?: number;
  /** F128 (ADR 0131): what the whole month or project had spent when that limit ended it. */
  stopUsedUsdMicro?: number;
  /** That limit was higher when the session began: its own steps did not pass it. */
  stopLimitLowered?: boolean;
  /**
   * The work waits for a Claude credential (U-078): the sentence, as the session ended on it
   * ("Waits until 15:40 (your subscription's limit) and starts by itself.", "Waits for a new
   * API key: save one in Settings.").
   */
  credentialWait?: string;
  /**
   * Tasks paused at a budget (budget-resume, ADR 0112 amended), each with the limit in words
   * ("its budget of $0.40"): their card offers Continue or Cancel. `waits`: a limit no
   * Continue lifts (the project's budget, this month's cap, the subscription's share), whose card
   * offers only Cancel and where the task goes on by itself once the limit is raised or resets.
   * Not in `needsYou`.
   */
  paused?: PausedTask[];
  /**
   * Tasks the person cancelled while the session ran or reviewed them (W15-59): a session whose
   * only task they cancelled said only its cost ("$0.01.").
   */
  cancelled?: NamedTask[];
  /**
   * l4-starts-sessions (L4-money-214): tasks the person paused (the Tasks tab's Pause or Stop)
   * while the session ran them, still paused by them at its end: no card, needing nobody (design
   * §2 "Paused by you"), so not in `needsYou`. A session whose only task they paused said only its
   * cost ("$0.01."), as W15-59's cancel did.
   */
  pausedByYou?: NamedTask[];
  /**
   * w8i-redo-minor-b (W8i-tc-failedresult): the session ended on an error (its row `failed`, the
   * log's "session failed"), not because its work was done or a limit or a person stopped it.
   * Absent otherwise, and on an outcome kept before.
   */
  endedOnError?: true;
  spentUsdMicro: number;
}

/** What the result is computed from: the session's lists and the project as it stands now. */
export interface ResultFacts {
  outcome: LastSessionOutcome;
  inReview: NamedTask[];
  /**
   * Ready tasks left out because they did not fit the work budget, with their estimate and why
   * (D4: `after_large`, it came after a task larger than the session, `after` its title, which
   * used the rest of it (d1109-oversize-pause, OP-0); `no_room`, too little was left for a task
   * larger than the session; `after_others` or absent, it did not fit after the others).
   */
  leftOutForBudget: (NamedTask & {
    estimateUsdMicro: number;
    reason?: "after_others" | "after_large" | "no_room";
    after?: string;
  })[];
  /**
   * d1109-starts-engine (S-7): work made ready while the session ran that asked to join and did
   * not fit what the session promised (option C), still ready at its end: "Left for your next
   * Start: "D" (about $0.50)."
   */
  leftForNextStart?: (NamedTask & {
    estimateUsdMicro: number;
    /**
     * d1109-selftasks-run (D7): the step it waits for, when a step the agent added before it did
     * not fit and took it out of the promise ("and "Publish", which waits for it").
     */
    waitsFor?: string;
  })[];
  /**
   * d1109-selftasks-run (ADR 0119): what the agent changed in its own task list during the
   * session, in order ("split", "added", "dropped", "reworded", "reordered"), by title.
   */
  tasksChanged?: TaskChangeFact[];
  /** The session's cap, in dollars (the "this session's $0.90 was used" line). */
  sessionCapUsdMicro: number;
  /**
   * What the session's tasks could spend (its cap less the review reserve), in dollars, when the plan
   * left tasks out for it (W6-23: "more than this session's work budget of $0.32").
   */
  workBudgetUsdMicro?: number;
  /**
   * l4-money-pause, run L4 (L4-money-102): what was left of that work budget when the session
   * ended, as its budget counts it ('"B" (about $0.06) waits for your next session: "X" left $0.03 of this one.'); absent, the work budget less the session's spend.
   */
  workLeftUsdMicro?: number;
  /** Open tasks of the project after the session (not done, not cancelled). */
  openTasks: number;
  /**
   * live-early fixup 4 (W8j-stf-sourcewords): done tasks of the project whose pull request still
   * waits to open after the session (`keptPullRequestsWaiting`: for GitHub to answer or for its
   * limit to lift), this session's or an earlier one's, here or on the other computer. "Nothing
   * left." is not said while one waits. Absent: none counted (only `prWaits` then).
   */
  prsWaitingToOpen?: number;
  /** Reviewed pull requests the session merged, and those it left open for the person. */
  mergedPrs?: number;
  openPrs?: number;
  /**
   * Reviewed pull requests that merge by themselves later (merge-in-app), apart (W15-70): those
   * whose checks still run (`checks_pending`), and those GitHub did not answer about
   * (`unreachable`, tried again). One line named both before.
   */
  checksPendingPrs?: number;
  /** W4 (ADR 0130): those that merge once what they build on is merged (`waits`). */
  behindPrs?: number;
  unansweredPrs?: number;
  /**
   * live-early fixup 2 (W8j-stf-sourcewords): those GitHub's rate limit held (`rate_limited`,
   * tried again), said as GitHub's limit, never as GitHub not answering.
   */
  limitedPrs?: number;
}

/** One change the agent made to its own task list in a session (ADR 0119). */
export interface TaskChangeFact {
  kind: "split" | "added" | "dropped" | "reworded" | "reordered";
  title: string;
}

/**
 * S-7's "Left for your next Start" (d1109-starts-engine), with D7's case (d1109-selftasks-run): a
 * promised task that waits for a step the agent added, which did not fit, is named after that
 * step as the task "which waits for it", without an estimate of its own: 'Left for your next
 * Start: "Check the links" (about $0.20) and "Publish", which waits for it.'
 */
export function leftForNextStartLine(
  next: readonly (NamedTask & { estimateUsdMicro: number; waitsFor?: string })[],
): string {
  const steps = next.filter((t) => !t.waitsFor || !next.some((s) => s.title === t.waitsFor));
  const parts = steps.slice(0, 3).map((t) => {
    const after = next.filter((w) => w.waitsFor === t.title);
    const est = `"${t.title}" (${aboutUsd(t.estimateUsdMicro)})`;
    if (!after.length) return est;
    const names = namesOf(after.map((w) => w.title));
    return `${est} and ${names}, which ${after.length === 1 ? "waits" : "wait"} for it`;
  });
  const more = steps.length > 3 ? ` and ${steps.length - 3} more` : "";
  return `Left for your next Start: ${parts.join(", ")}${more}.`;
}

/** A change's words in the result line: 'split "Style the page"', 'added "Check the links"'. */
function changeWords(c: TaskChangeFact): string {
  // An edit can change only the priority or what done looks like, so it reads 'edited', never
  // 'reworded' (review of d1109-selftasks-chat). The stored kind stays 'reworded'.
  return `${c.kind === "reworded" ? "edited" : c.kind} "${c.title}"`;
}

/**
 * The session result's line when the agent changed its own tasks (ADR 0119, design §3.7):
 * 'Changed 2 tasks: split "Style the page"; added "Check the links".', three named at most, then
 * 'and N more'.
 */
export function tasksChangedLine(changes: readonly TaskChangeFact[]): string | null {
  if (!changes.length) return null;
  const named = changes.slice(0, 3).map(changeWords).join("; ");
  const more = changes.length > 3 ? ` and ${changes.length - 3} more` : "";
  return `Changed ${changes.length} ${plural(changes.length, "task", "tasks")}: ${named}${more}.`;
}

/** How a check ended, for its Details line. */
export type TaskCheckEnd =
  /** `noted`: l4-selftasks-103, the first line the check left out, as a clause (`quotedPhrase`). */
  | { kind: "no_change"; noted?: string }
  | { kind: "changed"; count: number }
  | { kind: "suggested"; count: number }
  | { kind: "unreadable" }
  | { kind: "failed" };

/**
 * The Details line of one check (ADR 0119 point 3): 'Checked the task list after "Create the
 * page": no change ($0.03).'; 'Checked the task list: …' when it ran at the session's first
 * boundary on notes kept from before.
 */
export function taskCheckedLine(
  after: string | null,
  end: TaskCheckEnd,
  costUsdMicro: number,
): string {
  const what =
    end.kind === "no_change"
      ? end.noted
        ? `no change; ${end.noted}`
        : "no change"
      : end.kind === "changed"
        ? `changed ${end.count} ${plural(end.count, "task", "tasks")}`
        : end.kind === "suggested"
          ? `suggested ${end.count} ${plural(end.count, "change", "changes")} in the Inbox`
          : end.kind === "unreadable"
            ? "its reply could not be read, so nothing changed"
            : "the call did not answer, so nothing changed";
  const money = usdWords(costUsdMicro);
  return `Checked the task list${after ? ` after "${after}"` : ""}: ${what} (${money}).`;
}

/**
 * l4-selftasks-104: what a check's fence and the commands refused, as one Details line ('Left
 * out (and 1 more): adding "Write thanks.html": "Write book.html" was not added.'), the
 * words chat's `fixLeftOut` says; null when nothing was refused. Before, the refusals were only
 * in the event's payload and the person never read them.
 */
export function taskCheckLeftOutLine(
  refused: readonly { what: string; reason: string }[],
): string | null {
  const [one] = refused;
  if (!one) return null;
  const more = refused.length > 1 ? ` (and ${refused.length - 1} more)` : "";
  return `Left out${more}: ${one.what.replace(/[.\s]+$/, "")}: ${one.reason.replace(/[.\s]+$/, "")}.`;
}

/** The reviewed pull requests a session left for the person's Merge (its result, its Update). */
export function leftToMergeSentence(prs: number): string {
  return `This session left ${prs} reviewed ${plural(prs, "pull request", "pull requests")} for you to merge.`;
}

/** Merge outcomes that merge by themselves later (merge-in-app): not left for the person. */
export const MERGE_WAITS: ReadonlySet<string> = new Set([
  "checks_pending",
  "waits",
  "unreachable",
  // live-early fixup 2 (W8j-stf-sourcewords): GitHub's rate limit held it; tried again too.
  "rate_limited",
]);

/** The status words a waiting task's dependency is named with. */
function stateWords(status: string | null): string {
  switch (status) {
    case null:
      return "which does not exist";
    case "failed":
      return "which failed";
    case "cancelled":
      return "which was cancelled";
    case "needs_human":
      return "which needs you";
    default:
      return "which is not done yet";
  }
}

/** Names a reason can start with; they keep their capital ("failed: Claude did not answer"). */
const NAME_FIRST = /^(Claude|Forerunner|Docker|GitHub|Git|Node|Anthropic|Cloudflare)\b/;
/**
 * The sentence with its first letter lowercased, to follow a colon; a name ("Claude") or an
 * abbreviation ("HTTP 500") keeps its capital.
 */
const lowerFirst = (s: string) =>
  !s || NAME_FIRST.test(s) || /^[A-Z]{2}/.test(s) ? s : s.charAt(0).toLowerCase() + s.slice(1);
const noDot = (s: string) => s.trim().replace(/[.\s]+$/, "");
const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);
const titlesOf = (l: readonly NamedTask[]) => l.map((t) => t.title);

/**
 * The result's sentences for the tasks the session left for someone else: another Forerunner's
 * (or the person's other computer's) work, and GitHub when a task could not begin. The Inbox
 * Update carries them after what the session did (`sessionUpdateLine`'s `alsoSay`).
 */
export function leftBehindSentences(
  o: Pick<LastSessionOutcome, "leftToOthers" | "waitsForGitHub">,
): string[] {
  return [
    // W8c-left-7: the tasks left to another Forerunner wait while it works on them (before:
    // '... are ready to continue.', which the next Start did not do while its line was fresh).
    ...leftToOthersLines(o.leftToOthers ?? []),
    // W8f-left-1 (review B4): a task that could not begin waits for GitHub, in the log's words;
    // w8h-github-words (fixup): several in one sentence, at most three named.
    ...(o.waitsForGitHub?.length ? [githubWaitResultLine(titlesOf(o.waitsForGitHub))] : []),
  ];
}

/**
 * w8-github-feed (W8c-left-7; exact text): '"X" waits while ada's Forerunner works on it.' /
 * '"X" and "Y" wait while ada's Forerunner works on them.', one line per other Forerunner.
 * fixup-w8f-feed-nc (blocking 1): a task that waits for another Forerunner's pull request gets
 * Next's own sentence: '"X" waits for bob's pull request #7, which does the same work.' / '"X"
 * waits for ada's pull request #5 to be merged.' (before, "works on it", which was false: that
 * Forerunner's pull request only waits for its Merge). w8i-redo-words (W8h-ghwd-lefttoothers):
 * two or more of one kind are one sentence naming up to three, then "and N more"
 * (`heldByPullRequestsLine`; before, one sentence per task: five made 364 characters).
 */
export function leftToOthersLines(list: readonly LeftToOther[]): string[] {
  // w8i-redo-minor-a (W8i-rw-holdrepeat): a hold an earlier session said, unchanged, is said
  // once: by that session's result and Update (before, again by each Start that met it).
  const { byLogin, waits } = holdGroups(list.filter((t) => !t.saidBefore));
  return [
    ...[...byLogin].map(
      ([by, tasks]) =>
        `${namesOf(titlesOf(tasks))} ${plural(tasks.length, "waits", "wait")} while ${by === OTHER_COMPUTER ? OTHER_COMPUTER : forerunnerOf(by || "another person")} works on ${tasks.length === 1 ? "it" : "them"}.`,
    ),
    ...[...waits].map(([kind, tasks]) => heldByPullRequestsLine(kind, tasks)),
  ];
}

/**
 * w8i-redo-minor-b (W8i-ma-holdthin): the holds an earlier session already said (`saidBefore`),
 * short, for a result that has nothing else to say (`sessionResultLines`, "nothing could run"):
 * '"X" still waits for you to mark it done in Tasks.', '"X" still waits for bob's pull request
 * #7.', '"X" still waits while ada's Forerunner works on it.'. Next and the task's row say the
 * whole line. Before, such a Start read "Nothing ran." (or "Nothing could run: no task is
 * ready.") beside Next's line.
 */
export function stillWaitsLines(list: readonly LeftToOther[]): string[] {
  const { byLogin, waits } = holdGroups(list.filter((t) => t.saidBefore));
  return [
    ...[...byLogin].map(
      ([by, tasks]) =>
        `${namesOf(titlesOf(tasks))} still ${plural(tasks.length, "waits", "wait")} while ${by === OTHER_COMPUTER ? OTHER_COMPUTER : forerunnerOf(by || "another person")} works on ${tasks.length === 1 ? "it" : "them"}.`,
    ),
    ...[...waits].map(([kind, tasks]) => heldStillWaitsLine(kind, tasks)),
  ];
}

/** The tasks left to others, by holder (a plain hold) and by kind of pull request wait. */
function holdGroups(list: readonly LeftToOther[]): {
  byLogin: Map<string, NamedTask[]>;
  waits: Map<NonNullable<LeftToOther["why"]>, HeldByPullRequest[]>;
} {
  // fixup-w8f-feed-tail (W8e-left-60's sibling): the person's other computer (`yours`) is one
  // holder of its own, "your other computer" (a GitHub login holds no space, so never equals it).
  const byLogin = new Map<string, NamedTask[]>();
  const waits = new Map<NonNullable<LeftToOther["why"]>, HeldByPullRequest[]>();
  for (const t of list) {
    // W8f-left-3: a kept wait with no number (GitHub could not be read, the line lapsed)
    // is said in words without it, never as the other "works on it".
    if (t.why) {
      // W8f-left-2: the same work merged by another Forerunner: the person marks it done (a
      // merged pull request GitHub gave no number for is said as the wait for a merge).
      const kind = t.why === "same_work_merged" && t.number === undefined ? "needs_files" : t.why;
      const held: HeldByPullRequest = {
        title: t.title,
        login: t.by,
        ...(t.number !== undefined ? { number: t.number } : {}),
        yours: t.yours === true,
      };
      waits.set(kind, [...(waits.get(kind) ?? []), held]);
      continue;
    }
    const by = t.yours && t.by ? OTHER_COMPUTER : t.by;
    byLogin.set(by, [...(byLogin.get(by) ?? []), t]);
  }
  return { byLogin, waits };
}

/** The figures of a stop at an outer limit, as a session's outcome keeps them (`stopWords`). */
export interface StopFigures {
  /** The limit's amount. */
  stopCapUsdMicro?: number;
  /** What this session spent. */
  spentUsdMicro?: number;
  /** What the whole month or project had spent, all sessions together. */
  stopUsedUsdMicro?: number;
  /** The limit was higher when the session began. */
  stopLimitLowered?: boolean;
}

/**
 * F128 (ADR 0131): how a limit came to be passed, after "Stopped at this month's cap of $0.65":
 * ", $0.04 over it: a step already running was still paid", or, when this session's steps are not
 * the reason (the limit was lowered below what was spent, or passed before it began), ": $5.00 is
 * spent already". Nothing under a cent.
 */
function overLimitWords(o: StopFigures): string {
  const { stopCapUsdMicro: cap = 0, stopUsedUsdMicro: used = 0 } = o;
  const over = used - cap;
  if (cap <= 0 || over < 10_000) return "";
  return o.stopLimitLowered || used - (o.spentUsdMicro ?? 0) >= cap
    ? `: ${usdWords(used)} is spent already`
    : `, ${usdWords(over)} over it: a step already running was still paid`;
}

/**
 * ADR 0132: a session whose budget no first step fits. Its result said "The session's budget is
 * used." beside "Nothing was spent".
 */
export const TOO_SMALL_TO_START = "Nothing was spent: its budget was too small for a first step.";

/**
 * How the session ended, in words, or "" when it simply ran out of work. A pause at an outer
 * limit names it, with its amount when known (`capUsdMicro`, ADR 0112).
 */
export function stopWords(stopReason: string, o: StopFigures = {}): string {
  const capUsdMicro = o.stopCapUsdMicro;
  // fixup-w8-l4-leftovers (L4i-left-28): "Stopped at" only when the session's spend reached the
  // limit (a call billed more than it was checked for), as its badge says (`outerLimitPassed`).
  const passed = outerLimitPassed(o);
  const over = passed ? overLimitWords(o) : "";
  // R0-16 (U-116): the session finished its task and started no new one past an 80% line.
  const line = lineLevelOf(stopReason);
  if (line) return lineSentence(line, capUsdMicro, true);
  switch (stopReason) {
    // w8-l4-leftovers (L4i-left-28): the session ended before the limit ran out (a run under it
    // is capped at what is left); before, "Stopped at the project's budget of $0.06. $0.04." read as all of it spent while part of it was left.
    case MONTH_CAP_STOP:
    case PROJECT_BUDGET_STOP:
      return passed
        ? `Stopped at ${stopLimitWords(stopReason, capUsdMicro)}${over}.`
        : `Ended before ${stopLimitWords(stopReason, capUsdMicro)} ran out.`;
    case PLAN_SHARE_STOP:
      return "Ended before the share of your Claude subscription that Forerunner may use ran out.";
    case "you":
      return "Stopped by you.";
    case "quit":
      return "Stopped: Forerunner was closed.";
    case "stop_all":
      return "Stopped: Stop all.";
    case "stopped_by_message":
    case "stopped_after_task":
      return "Stopped after the task, as asked.";
    case "budget_exceeded":
    case "budget_finish_current":
      return o.spentUsdMicro === 0 ? TOO_SMALL_TO_START : "The session's budget is used.";
    case "timeout":
      return "The session's time limit was reached.";
    default:
      return "";
  }
}

/**
 * What an open Inbox card already says (design §4.3, §5.10: the person hears once): the tasks
 * a card holds, whether the project's Docker card is open, and whether the plan waits on its
 * card. Each card was notified when it was filed.
 */
export interface ToldByCards {
  /** Ids of the tasks an open card is about (`holdsTask`). */
  tasks?: ReadonlySet<string>;
  /** The project's Docker card ("sandbox.not_ready") is open. */
  docker?: boolean;
  /** The plan waits for approval on its own card. */
  plan?: boolean;
  /**
   * l4-cred-engine L4-creds-3: the person has an open card for the credential stop the session's
   * wait names (Anthropic refused it, or the ask card of that stop), which was notified when it
   * was filed and tells the wait: the result's credential line is no news of its own.
   */
  credential?: boolean;
}

/**
 * One sentence builder of the result (`RESULT_LINE_BUILDERS`): the sentences it adds to line 1
 * (what needs the person or waits), line 2 (what happened) or line 3 (what is next, how it
 * ended, the money). `f` is the facts; `o` the outcome as this reader sees it (with `told`, what
 * an open card already says is left out).
 */
export interface ResultLineBuilder {
  /** A name for tests and the maintainer doc. */
  name: string;
  line: 1 | 2 | 3;
  build(f: ResultFacts, o: LastSessionOutcome, told: ToldByCards | undefined): string[];
}

/**
 * The result's sentences in order (U-078 made it a list so each area adds its own builder and
 * changes no other's; later areas append theirs where the order says): what waits for a reset, a
 * key or the person first; then what happened (what was merged and what waits to merge); then
 * how it ended, what is left, and the cost last.
 */
export const RESULT_LINE_BUILDERS: ResultLineBuilder[] = [
  {
    // U-078: the work waits for a Claude credential, and says when it starts by itself.
    name: "credential wait",
    line: 1,
    // L4-creds-3: an open card of the stop tells it (the session page keeps the whole result).
    build: (_f, o, told) => (o.credentialWait && !told?.credential ? [o.credentialWait] : []),
  },
  {
    name: "plan approval",
    line: 1,
    build: (_f, o, told) =>
      o.stopReason === "plan_awaiting_approval" && !told?.plan
        ? ["The plan waits for your approval in the Inbox; nothing ran."]
        : [],
  },
  {
    name: "needs you",
    line: 1,
    build: (_f, o) => (o.needsYou.length ? [needsYouSentence(titlesOf(o.needsYou))] : []),
  },
  {
    name: "failed",
    line: 1,
    build: (_f, o) => {
      if (o.failed.length === 1 && o.failed[0]) {
        const f0 = o.failed[0];
        // The stored reason may carry a run id or "(s)" (writing rules §5: neither is shown).
        // L-18 (polish-words): plain (no markdown) and cut at a word, as the Tasks row reads it.
        const reason = plainReason(f0.reason, 160).replace(/\s*\(\s*\)/g, "");
        const said = lowerFirst(noDot(reason)) || "no reason given";
        // W15-52: a reason cut at a word ends in its "…", never "….".
        return [`"${f0.title}" failed: ${said}${said.endsWith("…") ? "" : "."}`];
      }
      return o.failed.length > 1 ? [`${namesOf(titlesOf(o.failed))} failed.`] : [];
    },
  },
  {
    // fixup-l4-selftasks-chat (L4-selftasks-130, live check 4): what waits on a task that needs
    // the person or failed is said right after it ('"B" waits on it.'), never three sentences
    // later as "1 task waits on it."; with two such tasks it names the one it waits on.
    name: "waits on what needs you",
    line: 1,
    build: (_f, o) => waitsOnBlockerSentences(o),
  },
  {
    name: "waiting for Docker",
    line: 1,
    build: (_f, o) =>
      o.waitingForDocker.length
        ? [`Waiting for Docker: ${namesOf(titlesOf(o.waitingForDocker))}.`]
        : [],
  },
  {
    name: "done",
    line: 2,
    build: (_f, o) =>
      o.done.length
        ? [
            `Did ${o.done.length} ${plural(o.done.length, "task", "tasks")}: ${namesOf(titlesOf(o.done))}.`,
          ]
        : [],
  },
  {
    // d1109-selftasks-run (ADR 0119): what the agent changed in its own task list.
    name: "tasks changed",
    line: 2,
    build: (f) => {
      const line = tasksChangedLine(f.tasksChanged ?? []);
      return line ? [line] : [];
    },
  },
  {
    // W15-59: a session whose only work the person cancelled says so, not only its cost;
    // l4-starts-sessions (L4-money-214): the same for what they paused while it ran, in one
    // sentence with a cancel ('You cancelled "A" and paused "B"; nothing else ran.').
    name: "cancelled by you",
    line: 2,
    build: (f, o) => {
      const gone = o.cancelled ?? [];
      const paused = o.pausedByYou ?? [];
      const did =
        o.done.length ||
        o.failed.length ||
        o.needsYou.length ||
        (o.paused?.length ?? 0) ||
        f.inReview.length ||
        f.mergedPrs;
      if (did || (!gone.length && !paused.length)) return [];
      const what = [
        gone.length ? `cancelled ${namesOf(titlesOf(gone))}` : null,
        paused.length ? `paused ${namesOf(titlesOf(paused))}` : null,
      ].filter(Boolean);
      return [`You ${what.join(" and ")}; nothing else ran.`];
    },
  },
  {
    name: "in review",
    line: 2,
    build: (f) =>
      f.inReview.length
        ? [
            `${namesOf(titlesOf(f.inReview))} ${plural(f.inReview.length, "waits", "wait")} for review.`,
          ]
        : [],
  },
  {
    name: "merged",
    line: 2,
    build: (f) =>
      f.mergedPrs
        ? [`Merged ${f.mergedPrs} ${plural(f.mergedPrs, "pull request", "pull requests")}.`]
        : [],
  },
  {
    // w8g-start-money (W8g-ghw-B3): what the start did with work kept for GitHub, in the log's
    // words: its pull request opened, or GitHub still did not answer.
    name: "kept pull requests",
    line: 2,
    // w8h-github-words (fixup, review blocking 1): each kind is one sentence that names up to
    // three tasks, then "and N more" (design section 5 rule 5); one task keeps the log's line.
    build: (_f, o) => {
      const opened = o.pullRequestsOpened ?? [];
      // live-early fixup 3: GitHub's limit is said as its limit and when it lifts.
      const limited = (o.pullRequestsWaiting ?? []).flatMap((t) =>
        typeof t.limit === "string" && t.limit
          ? [{ id: t.id, title: t.title, limit: t.limit }]
          : [],
      );
      const still = (o.pullRequestsWaiting ?? []).filter((t) => !t.limit);
      // live-early fixup 4 (W8j-stf-sourcewords, design section 5 rule 9): a done task whose
      // pull request waits for GitHub's limit is in `prWaits` too (it waits to open), and its
      // limit line above already says it: never also "once GitHub answers".
      const saidByLimit = new Set(limited.map((t) => t.id));
      const waits = (o.prWaits ?? []).filter((t) => !saidByLimit.has(t.id));
      return [
        ...(opened.length ? [prOpenedResultLine(opened)] : []),
        ...(limited.length ? prLimitResultLines(limited) : []),
        ...(still.length ? [prStillWaitsResultLine(titlesOf(still))] : []),
        // w8h-github-words (W8g-ghw2-lastresult): the tasks this session did whose pull requests
        // wait for GitHub, in Next's words (before: 'Did 1 task: "X". Nothing left.' with no wait).
        ...(waits.length ? [prWaitsResultLine(titlesOf(waits))] : []),
      ];
    },
  },
  {
    // A wait for Docker is the reason nothing ran, whether or not its card already said so.
    name: "nothing could run",
    line: 2,
    build: (f, o) => {
      // W8g-ghw-B3: a Start that only opened (or tried to open) kept work's pull request is
      // said by its own line above, not as "Nothing could run: no task is ready.".
      const did =
        o.done.length ||
        f.inReview.length ||
        f.mergedPrs ||
        o.pullRequestsOpened?.length ||
        o.pullRequestsWaiting?.length;
      if (did || o.stopReason !== "nothing_runnable" || f.outcome.waitingForDocker.length)
        return [];
      // D4 (d1109-oversize-start): a task whose estimate alone is more than the session's work
      // budget is no reason nothing ran any more: the session takes it with what is left (its
      // log says "Took ..."). Before (W6-23): 'Nothing could run: "X" needs about $1.20, more
      // than this session's work budget of $0.32. Start a session with a larger budget.'
      const w = o.waiting[0];
      if (w) return [`Nothing could run: "${w.title}" waits on ${w.waitsOn.join(" and ")}.`];
      // w8i-redo-minor-b (W8i-ma-holdthin): a ready task held by a hold an earlier session said
      // is no "no task is ready": it still waits, short (Next says the whole line).
      const still = stillWaitsLines(o.leftToOthers ?? []);
      if (still.length) return still;
      // w8j-start-truth (W8i-mb-alldone): a Start that found every task done (it waited for the
      // session that did the last one) says that in one sentence; the header's "Done: all 2
      // tasks." says the rest. Before: "Nothing could run: no task is ready." beside it.
      return [f.openTasks === 0 ? NOTHING_LEFT_TO_RUN : "Nothing could run: no task is ready."];
    },
  },
  {
    name: "how it ended",
    line: 3,
    build: (f, o) => {
      // w8i-redo-minor-b (W8i-tc-failedresult, design section 5 rule 8): a session that ended on
      // an error says so, and what to do; before, one that failed before its first task read only
      // '"X" is ready to continue.', as if it had simply not got to it.
      if (o.endedOnError) return [endedOnErrorSentence(f, o)];
      const stop = stopWords(o.stopReason, o);
      return stop ? [stop] : [];
    },
  },
  {
    name: "left for next time",
    line: 3,
    build: (f, o) => {
      // D4: a task larger than the session's work budget that waits for the next session says
      // why in its own sentence (too little left after the tasks before it).
      const larger = f.leftOutForBudget.filter((t) => t.reason === "no_room");
      const work = f.workBudgetUsdMicro ?? 0;
      const why = larger.slice(0, 3).map((t) =>
        leftOutSentence("no_room", {
          title: t.title,
          estimate: { usdMicro: t.estimateUsdMicro, text: formatUsd(t.estimateUsdMicro) },
          workBudget: { usdMicro: work, text: formatUsd(work) },
        }),
      );
      // d1109-oversize-pause (OP-0): the tasks that came after a larger task that used the rest
      // of the session, named once per larger task: '"B" waits for your next session: "Build
      // the shop" used the rest of this one.'
      // l4-money-pause, run L4 (L4-money-102): with what the larger task left of the work budget
      // and the one task's estimate, never "used the rest" while the spend is under it.
      const behind = new Map<string, (typeof f.leftOutForBudget)[number][]>();
      for (const t of f.leftOutForBudget)
        if (t.reason === "after_large" && t.after)
          behind.set(t.after, [...(behind.get(t.after) ?? []), t]);
      const leftUsd = Math.max(0, f.workLeftUsdMicro ?? work - o.spentUsdMicro);
      const usd = (n: number) => ({ usdMicro: n, text: formatUsd(n) });
      const after = [...behind].map(([big, tasks]) =>
        waitsForNextSessionSentence(
          tasks.map((t) => t.title),
          big,
          work > 0
            ? {
                left: usd(leftUsd),
                ...(tasks[0] ? { estimate: usd(tasks[0].estimateUsdMicro) } : {}),
              }
            : undefined,
        ),
      );
      why.push(...after);
      // S-7: work that asked to join and did not fit the session's promise.
      const next = f.leftForNextStart ?? [];
      if (next.length) why.push(leftForNextStartLine(next));
      const fitting = f.leftOutForBudget.filter(
        (t) => !larger.includes(t) && !(t.reason === "after_large" && t.after),
      );
      // A session that ran nothing used no budget: "Nothing could run" says why (W6-23).
      if (fitting.length && o.stopReason !== "nothing_runnable") {
        const named = fitting
          .slice(0, 3)
          .map((t) => `"${t.title}" (${aboutUsd(t.estimateUsdMicro)})`)
          .join(", ");
        const more = fitting.length > 3 ? ` and ${fitting.length - 3} more` : "";
        // w8-l4-leftovers (L4i-left-30, the 'budget used' sibling of L4-money-102): "was used"
        // only when the session's own budget ended it or its work budget has less than a cent
        // left; a larger task's pause (or an outer limit) that ended it with room left says why
        // the task was left out when the session was planned.
        const used =
          o.stopReason === "budget_exceeded" ||
          o.stopReason === "budget_finish_current" ||
          (work > 0 && leftUsd < 5_000);
        const one = fitting.length === 1 && !more;
        return [
          used
            ? `Left for next time: ${named}${more}; this session's ${usdWords(f.sessionCapUsdMicro)} was used.`
            : `Left for next time: ${named}${more}; ${one ? "it" : "they"} did not fit this session's work budget after the tasks before ${one ? "it" : "them"}.`,
          ...why,
          // w8i-words-nc (W8h-wr7-leftboth): a task left for someone's pull request or for GitHub
          // is said too (before, this branch returned first, so the Last result and the Update
          // said nothing of it).
          ...leftBehindSentences(o),
        ];
      }
      const others = leftBehindSentences(o);
      if (why.length) return [...why, ...others];
      // Ready tasks that wait for a credential are said by the wait's sentence, not as ready
      // to continue (U-078: they start by themselves).
      if (o.leftOver.length && !o.credentialWait) {
        // U-111 (W8j-lce-stopkept-words): a task whose finished work is kept for its review says
        // so, as a restart's Update does; the rest are ready to continue.
        const kept = (o.reviewKept ?? []).filter((k) => o.leftOver.some((t) => t.id === k.id));
        // ADR 0132: nor is one that waits for Docker, which the first line says.
        const docker = new Set(f.outcome.waitingForDocker.map((t) => t.id));
        const rest = o.leftOver.filter(
          (t) => !docker.has(t.id) && !kept.some((k) => k.id === t.id),
        );
        // R0-16 (U-116): past an 80% line they wait for the raise the line before names, so
        // they are said not started, never "ready to continue".
        const notStarted = lineLevelOf(o.stopReason) !== null;
        return [
          ...(rest.length
            ? [
                notStarted
                  ? `${namesOf(titlesOf(rest))} did not start.`
                  : `${namesOf(titlesOf(rest))} ${plural(rest.length, "is", "are")} ready to continue.`,
              ]
            : []),
          ...(kept.length
            ? [keptHereSentence(kept.map((k) => ({ title: k.title, pr_url: k.prUrl })))]
            : []),
          ...others,
        ];
      }
      return others;
    },
  },
  {
    // The session's own reviewed PRs left open, said as what this session did: the Overview's
    // "Waiting for you to merge" lists every PR that waits now (earlier sessions', Forerunner's
    // docs), and "1 reviewed pull request waits" stood next to a list of 3 there and stayed
    // after a merge on GitHub (review, 2026-11-02). w8i-redo-minor-a (W8h-wr7-gistscope): it
    // says it is this session's count, so it does not read as disagreeing with the header's,
    // which counts the project's ("2 pull requests wait ..." beside "Left 1 reviewed pull request
    // for you to merge." after a Start that only opened a kept pull request).
    name: "left to merge",
    line: 3,
    build: (f) => (f.openPrs ? [leftToMergeSentence(f.openPrs)] : []),
  },
  {
    // merge-in-app: what merges by itself once GitHub's checks pass is not left for the person
    // (before: "Left 1 reviewed pull request for you to merge" for one the retry then merged).
    // W15-70: the checks that still run and a GitHub that did not answer are said apart (P7-5
    // named both in one line, "once GitHub's checks pass or GitHub answers").
    name: "merges by itself later",
    line: 3,
    build: (f) => [
      ...(f.checksPendingPrs
        ? [
            f.checksPendingPrs === 1
              ? "1 reviewed pull request merges by itself once GitHub's checks pass."
              : `${f.checksPendingPrs} reviewed pull requests merge by themselves once GitHub's checks pass.`,
          ]
        : []),
      ...(f.behindPrs
        ? [
            f.behindPrs === 1
              ? "1 reviewed pull request merges by itself once the work it builds on is merged."
              : `${f.behindPrs} reviewed pull requests merge by themselves once the work they build on is merged.`,
          ]
        : []),
      ...(f.unansweredPrs
        ? [
            f.unansweredPrs === 1
              ? "1 reviewed pull request merges once GitHub answers; Forerunner tries again."
              : `${f.unansweredPrs} reviewed pull requests merge once GitHub answers; Forerunner tries again.`,
          ]
        : []),
      ...(f.limitedPrs
        ? [
            f.limitedPrs === 1
              ? "1 reviewed pull request merges once GitHub's limit lifts; Forerunner tries again."
              : `${f.limitedPrs} reviewed pull requests merge once GitHub's limit lifts; Forerunner tries again.`,
          ]
        : []),
    ],
  },
  {
    name: "waiting on other tasks",
    line: 3,
    // L4-selftasks-130: only what waits on no task line 1 names (a task waiting on a ready one
    // left for next time is no task waiting on the decision).
    build: (_f, o) => {
      const blockers = blockersOf(o);
      const blocked = o.waiting.filter((w) => !blockers.some((b) => waitsOnTask(w, b))).length;
      return blocked
        ? [`${blocked} ${plural(blocked, "task waits", "tasks wait")} on other tasks.`]
        : [];
    },
  },
  {
    name: "nothing left",
    line: 3,
    // W8g-ghw2-lastresult: not while a done task's pull request still waits to open. live-early
    // fixup 4 (W8j-stf-sourcewords): any done task's, an earlier session's too (a Start whose
    // kept pull request GitHub's limit refused said "Nothing left." beside that limit's line).
    build: (f, o) =>
      f.openTasks === 0 && o.done.length && !o.prWaits?.length && !f.prsWaitingToOpen
        ? ["Nothing left."]
        : [],
  },
  {
    name: "cost",
    line: 3,
    // W14-6: a spend under a cent reads "Less than $0.01.", never "$0.00."
    // l4-cred-screens (L4-creds-26, C6L-8): a session that ended to wait and spent nothing says
    // no money (design §5 rule 5: before, "Waits until 15:40 (...). $0.00.").
    // w8-carried-tail (W8d-left-20): nor does any other session that spent nothing, whatever it
    // ended on (before, a session that only held a task read '"X" needs your decision (Inbox).
    // $0.00.'); one with nothing else to say reads "Nothing ran." (`sessionResultLines`).
    build: (_f, o) => (o.spentUsdMicro <= 0 ? [] : [`${usdWordsFirst(o.spentUsdMicro)}.`]),
  },
  {
    // budget-resume: a task paused at a budget, by the limit its card names; its card is the
    // one place for the decision (an Update leaves it out, `told`).
    name: "paused",
    line: 1,
    build: (_f, o, told) => pausedSentences(o.paused ?? [], told),
  },
];

/**
 * How a task paused at a limit no Continue lifts goes on (W14-6, polish-words): a project's
 * budget never resets, so only raising it lets the task go on; a month's cap or the
 * subscription's share also reset.
 */
function goesOnByItself(limit: string): string {
  // d1109-starts-engine (S-3, S-12; ADR 0118 amending 0112): a raised or reset limit makes it
  // ready again; it runs at the next Start (nothing starts by itself).
  return /^the project's budget\b/.test(limit)
    ? "it is ready again once you raise that budget, for your next Start."
    : "it is ready again once that limit is raised or resets, for your next Start.";
}

/**
 * A task paused at a budget, as the result names it (`LastSessionOutcome.paused`); `before`: its
 * run heard the wrap-up and paused before the limit ran out (L3-research-2), as its log line says.
 */
export type PausedTask = NamedTask & {
  limit: string;
  waits?: boolean;
  before?: boolean;
  /**
   * d1109-oversize-pause (OP-7, from its card's `kept_checks`): the names of the project's checks
   * that fail on its kept work; absent when none ran or all passed.
   */
  checksFail?: string[];
  /** OP-7 (its card's `no_progress`): it paused again without getting further. */
  noProgress?: boolean;
  /** L4-money-111 (its card's `review_waits`): the work is done; only its review waits. */
  reviewWaits?: boolean;
};

/**
 * fixup-w8-l4-leftovers (L4i-left-28): whether a paused task paused before its limit ran out, as
 * its card's `pausedBeforeLimit` decided when the session ended (`before`: its run heard the
 * wrap-up, or it stopped under an outer limit with some of it left). Before, a hard stop under
 * the project's budget read '"X" paused at the project's budget of $0.06' beside "Ended before
 * the project's budget of $0.06 ran out." with half of it unspent. One rule for the result,
 * the session's task rows and the Sessions row (`session-list.ts`).
 */
export function pausedBefore(t: Pick<PausedTask, "before" | "reviewWaits">): boolean {
  return t.reviewWaits !== true && t.before === true;
}

/** "test", "test and lint", "test, lint and 1 more": at most two check names. */
function checkNames(names: readonly string[]): string {
  return names.length > 2
    ? `${names.slice(0, 2).join(", ")} and ${names.length - 2} more`
    : names.join(" and ");
}

/**
 * '"Write the guide" paused at its budget of $0.40: continue or cancel it in the Inbox.'; two
 * or more: '"A" and "B" paused at a budget: continue or cancel them in the Inbox.'. At a limit no
 * Continue lifts (`waits`) it says how the task goes on, as its card does: '"X" paused at the
 * project's budget of $0.01: it goes on by itself once that limit is raised or resets.' (the
 * fixup's bench walk: it said "continue" to a card that offers only Cancel); a mix points to
 * the cards.
 */
export function pausedSentences(paused: readonly PausedTask[], told?: ToldByCards): string[] {
  const shown = paused.filter((t) => !told?.tasks?.has(t.id));
  const one = shown[0];
  if (!one) return [];
  const waiting = shown.filter((t) => t.waits).length;
  // L3-research-2: a run that heard the wrap-up paused before its limit ran out, as the log's
  // line for it says ("paused before its budget of $0.15 ran out: it spent $0.09"); "paused
  // at its budget of $0.15" beside it read as all of it spent.
  // L4-money-111: a task whose review waits for room is done, not paused at its budget.
  const how = one.reviewWaits
    ? `is done; its review waits for room in ${one.limit}`
    : pausedBefore(one)
      ? `paused before ${one.limit} ran out`
      : `paused at ${one.limit}`;
  if (shown.length === 1) {
    // d1109-oversize-pause (OP-7): a pause that got no further asks; never "goes on by itself".
    if (one.noProgress)
      return [`"${one.title}" paused again without getting further: answer its card in the Inbox.`];
    // OP-7: the project's check that fails on its kept work is said with the pause.
    const fails = one.checksFail?.length
      ? `, and the project's ${checkNames(one.checksFail)} ${one.checksFail.length === 1 ? "fails" : "fail"} on its work`
      : "";
    return [
      one.waits
        ? `"${one.title}" ${how}${fails}: ${goesOnByItself(one.limit)}`
        : `"${one.title}" ${how}${fails}: continue or cancel it in the Inbox.`,
    ];
  }
  const names = namesOf(titlesOf(shown));
  // fixup-w8-l4-leftovers (L4i-left-28): before a limit ran out when each of them did.
  if (waiting === shown.length)
    return [
      shown.every(pausedBefore)
        ? `${names} paused before a limit ran out: they are ready again once it is raised or resets.`
        : `${names} paused at a limit: they are ready again once it is raised or resets.`,
    ];
  if (waiting > 0) return [`${names} paused at a budget: see their cards in the Inbox.`];
  return [`${names} paused at a budget: continue or cancel them in the Inbox.`];
}

/**
 * The result's lines (at most three). With `told`, what an open card already says is left out:
 * the news the session-end notification and the Inbox Update carry (the session page and the
 * Overview keep the whole result).
 */
export function sessionResultLines(f: ResultFacts, told?: ToldByCards): string[] {
  const o: LastSessionOutcome = told
    ? {
        ...f.outcome,
        needsYou: f.outcome.needsYou.filter((t) => !told.tasks?.has(t.id)),
        failed: f.outcome.failed.filter((t) => !told.tasks?.has(t.id)),
        waitingForDocker: told.docker ? [] : f.outcome.waitingForDocker,
      }
    : f.outcome;
  const byLine: Record<1 | 2 | 3, string[]> = { 1: [], 2: [], 3: [] };
  for (const b of RESULT_LINE_BUILDERS) byLine[b.line].push(...b.build(f, o, told));
  const lines = [byLine[1], byLine[2], byLine[3]]
    .filter((sentences) => sentences.length > 0)
    .map((sentences) => sentences.join(" "))
    .slice(0, 3);
  // w8-carried-tail (W8d-left-20): the whole result of a session that did nothing and spent
  // nothing is one sentence, never empty and never "$0.00." (no news for an Update: `told`).
  // w8i-tests-carried (W8e-left-74): a last resort no daemon path is known to reach: a session
  // that ends on an error before its first task says so and its leftover line ('The session
  // stopped on an error before its first task: ... "X" is ready to continue.', the real-daemon
  // case; W8i-tc-failedresult), one that found nothing to run "Nothing could run: ...". It stays so a
  // result is never empty; the user guide no longer promises it.
  if (lines.length || told) return lines;
  // w8i-redo-minor-b (W8i-ma-holdthin): a Start whose only news is holds an earlier session
  // already said says the task still waits, short, not "Nothing ran." beside Next's line. An
  // Update (`told`) still says nothing of it.
  const still = stillWaitsLines(f.outcome.leftToOthers ?? []);
  return still.length ? [still.join(" ")] : [NOTHING_RAN];
}

/** The result of a session that did nothing and spent nothing (W8d-left-20; see above). */
export const NOTHING_RAN = "Nothing ran.";

/**
 * w8j-start-truth (W8i-mb-alldone): the result of a Start that found every task of its project
 * done or cancelled (one sentence; the project's Done line is said once, by the header).
 */
export const NOTHING_LEFT_TO_RUN = "Nothing was left to run.";

/**
 * w8i-redo-minor-b (W8i-tc-failedresult): how a session that ended on an error says it, with what
 * the person can do: its ready tasks run again at the next Start ("before its first task" when it
 * ran none).
 */
export function endedOnErrorSentence(f: ResultFacts, o: LastSessionOutcome): string {
  const ran =
    o.done.length +
    o.failed.length +
    o.needsYou.length +
    f.inReview.length +
    (o.paused?.length ?? 0) +
    (o.cancelled?.length ?? 0) +
    (o.pausedByYou?.length ?? 0);
  return ran
    ? "The session stopped on an error: press Start to try again."
    : "The session stopped on an error before its first task: press Start to try again.";
}

/** The tasks a result names as needing the person or failed: what other tasks may wait on. */
function blockersOf(o: LastSessionOutcome): NamedTask[] {
  return [...o.needsYou, ...o.failed];
}

/** Whether a waiting task waits on `t` (by id; an outcome kept before `waitsOnIds`, by title). */
function waitsOnTask(w: LastSessionOutcome["waiting"][number], t: NamedTask): boolean {
  if (w.waitsOnIds) return w.waitsOnIds.includes(t.id);
  const named = `"${t.title}"`;
  return w.waitsOn.some((s) => s === named || s.startsWith(`${named},`));
}

/**
 * L4-selftasks-130: the sentences for the tasks that wait on one the result says needs the person
 * or failed, right after it on line 1: '"Write styles.css" waits on it.' when one task blocks;
 * with two or more, each group names the ones it waits on ('"C" waits on "A".'), never "it".
 */
export function waitsOnBlockerSentences(o: LastSessionOutcome): string[] {
  const blockers = blockersOf(o);
  if (!blockers.length) return [];
  const groups = new Map<string, { on: string[]; waiters: string[] }>();
  for (const w of o.waiting) {
    const on = blockers.filter((b) => waitsOnTask(w, b));
    if (!on.length) continue;
    const key = on.map((b) => b.id).join("\u0000");
    const g = groups.get(key) ?? { on: titlesOf(on), waiters: [] };
    g.waiters.push(w.title);
    groups.set(key, g);
  }
  return [...groups.values()].map(
    (g) =>
      `${namesOf(g.waiters)} ${plural(g.waiters.length, "waits", "wait")} on ${
        blockers.length === 1 ? "it" : namesOf(g.on)
      }.`,
  );
}

/**
 * The result's sentence for the tasks that wait on the person's decision: '"Style the page in
 * styles.css" needs your decision (Inbox).' A card in the Needs you list says the same (design
 * §5.10: one place per fact), so the Update removes this exact sentence.
 */
export function needsYouSentence(titles: readonly string[]): string {
  return `${namesOf(titles)} ${plural(titles.length, "needs", "need")} your decision (Inbox).`;
}

/**
 * Money, how the session ended and what waits: not news on their own in an Update. A spend
 * under a cent reads "Less than $0.01." (`moneyWordsFirst`, W14-6): money too (the review
 * of polish-words: the Update read "Guides: Less than $0.01." and nothing else).
 */
const NOT_NEWS =
  /^(?:(?:(?:Less than )?\$\d+\.\d{2}\.|Nothing ran\.|Stopped by you\.|Stopped: [^.]+\.|Stopped after the task, as asked\.|\d+ tasks? waits? on (?:it|other tasks)\.|You (?:cancelled|paused) .+?; nothing else ran\.)\s*)+$/;

/**
 * Whether a result line is news on its own (design §3.8, §5.10): more than money, how the
 * session ended and what waits. The Update and the session-end notification go only for news.
 */
export function isNewsLine(line: string): boolean {
  const l = line.trim();
  return l.length > 0 && !NOT_NEWS.test(l);
}

/** The longest gist an Update carries before it is cut at a word. */
const UPDATE_GIST_MAX = 160;

/**
 * A gist longer than `max` cut at a word with "…"; a cut inside a quoted name closes the quote
 * ('… and "Style the page in…"'), so the line never reads as a broken fragment.
 */
function cutGist(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text
    .slice(0, max - 2)
    .replace(/\s+\S*$/, "")
    .replace(/[\s,;:.]+$/, "");
  const open = (cut.match(/"/g) ?? []).length % 2 === 1;
  return open ? `${cut}…"` : `${cut}…`;
}

/**
 * The one-line Update the Inbox gets for a session (design §3.8): the project and the gist, or
 * null when there is no news. A decision that waits is the card's to say, not the Update's
 * (`needsYou`: the titles of the tasks the result says need the person, whose sentence is
 * removed as written, so a title with a dot or a quote in it is never cut; the runner passes
 * the lines without what any open card says, `sessionResultLines(f, told)`), and a session
 * that did nothing but what a card or the person's own stop says posts nothing: the card is
 * the one place for its news (design §4.3, §5.10). Before: "<Project>: $0.00." after the
 * person stopped its only task (wave 1), and "<Project>: the session ended without finishing a
 * task." right under the card it did not name (phase E, C-32).
 */
export function sessionUpdateLine(
  projectName: string | null,
  lines: readonly string[],
  needsYou: readonly string[],
  /**
   * d1109-selftasks-run (ADR 0119, design §3.8 "one line per session"): the agent's changes to
   * its own tasks, counted in the one Update ('Quote page: did 3 tasks; changed 2 tasks.').
   */
  changed: readonly TaskChangeFact[] = [],
  /**
   * w8h-words-redo (W8g-feed2-inbox): sentences the one line carries after the gist when the
   * result says them on another line (`leftBehindSentences`: the task left for another
   * Forerunner's pull request, or waiting for GitHub). Before, a session that did a task had
   * the Update 'Team site: did 1 task: "A".' and no word of the task it left.
   */
  alsoSay: readonly string[] = [],
): string | null {
  const card = needsYou.length ? needsYouSentence(needsYou) : null;
  const changedLine = tasksChangedLine(changed);
  // L4-selftasks-130: the clause that follows the card's sentence ('"B" waits on it.') goes with it.
  const cardWithClause = card
    ? new RegExp(
        `${escapeRegExp(card)}(?:\\s+(?:(?:"[^"]*"|\\d+ more)(?:, | and )?)+ waits? on it\\.)?`,
        "g",
      )
    : null;
  const withoutCard = (l: string) =>
    (cardWithClause ? l.replace(cardWithClause, " ") : l)
      .split(changedLine ?? "\u0000")
      .join(" ")
      .replace(/\s{2,}/g, " ")
      .trim();
  const head = lines.map(withoutCard).find(isNewsLine);
  const count = changed.length
    ? `changed ${changed.length} ${plural(changed.length, "task", "tasks")}`
    : null;
  if (!head) return count && projectName ? `${projectName}: ${count}.` : count ? `${count}.` : null;
  let gist = cutGist(head, UPDATE_GIST_MAX);
  if (count) {
    const did = /^Did (\d+) (tasks?)(?::[\s\S]*)?\.$/.exec(head.split(/(?<=\.)\s/)[0] ?? "");
    gist = did
      ? `Did ${did[1]} ${did[2]}; ${count}.`
      : `${cutGist(head, UPDATE_GIST_MAX - 30)} ${count.charAt(0).toUpperCase()}${count.slice(1)}.`;
  }
  // What the session left for others, when the gist does not say it already: kept whole where it
  // fits (the gist is cut first), so the one line never drops the task that waits.
  const left = alsoSay
    .map((s) => s.trim())
    .filter((s) => s && !gist.includes(s) && lines.some((l) => l.includes(s)));
  if (left.length) {
    // The first may shorten the gist; one after it stands only where both are whole, so the line
    // never ends in half a sentence ('... "B" waits for GitHub. This session left…').
    let said = left[0] ?? "";
    for (const s of left.slice(1))
      if (gist.length + said.length + s.length + 2 <= UPDATE_GIST_MAX) said = `${said} ${s}`;
    const tail = cutGist(said, UPDATE_GIST_MAX - 40);
    gist = `${cutGist(gist, Math.max(40, UPDATE_GIST_MAX - tail.length - 1))} ${tail}`;
  }
  return projectName ? `${projectName}: ${lowerFirstIfDid(gist)}` : gist;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function lowerFirstIfDid(s: string): string {
  return /^(Did|Nothing) /.test(s) ? lowerFirst(s) : s;
}

/**
 * The end state of a session's project, read now (writing rules §5.4: true now): the rows of
 * the tasks the session touched, the ready tasks left and the ones that wait on another.
 */
export async function collectEndState(
  store: StateStore,
  projectId: string | null,
  ids: Iterable<string>,
): Promise<{
  rows: Map<string, TaskRow>;
  readyNow: TaskRow[];
  waitingNow: WaitingTask[];
  openTasks: number;
  all: TaskRow[];
}> {
  const rows = new Map<string, TaskRow>();
  for (const id of new Set(ids)) {
    const r = await store.task.get(id);
    if (r) rows.set(id, r);
  }
  if (!projectId) return { rows, readyNow: [], waitingNow: [], openTasks: 0, all: [] };
  const all = await store.task.forProject(projectId, {}, { limit: 10_000 });
  return {
    rows,
    readyNow: await store.task.readyTasks(projectId, { limit: 100 }),
    waitingNow: await store.task.waitingTasks(projectId),
    openTasks: all.filter((t) => t.status !== "done" && t.status !== "cancelled").length,
    all,
  };
}

/**
 * Done means done (design §4.13): a milestone whose tasks are all done or cancelled (one done
 * at least) is closed, and the project's stage follows its tasks: "done" when every task is done
 * or cancelled, "build" once work was done on a project still at "planning" or "idea". Before,
 * nothing in the runtime moved a milestone or the stage, so a finished project read "planning"
 * for ever. Returns the stage now.
 */
export async function closeFinishedWork(
  store: StateStore,
  project: { id: string; stage: string },
  all: readonly TaskRow[],
  agentId: string,
): Promise<string> {
  const finished = (ts: readonly TaskRow[]) =>
    ts.length > 0 &&
    ts.every((t) => t.status === "done" || t.status === "cancelled") &&
    ts.some((t) => t.status === "done");
  for (const m of await store.milestone.forProject(project.id)) {
    if (m.status === "done" || m.status === "cancelled") continue;
    if (!finished(all.filter((t) => t.milestone_id === m.id))) continue;
    await store.milestone.change(m.id, m.version, { status: "done" }, "all its tasks are done", {
      agentId,
    });
  }
  const stage = finished(all)
    ? "done"
    : ["idea", "planning"].includes(project.stage) && all.some((t) => t.status === "done")
      ? "build"
      : project.stage;
  return stage;
}

/** A waiting task as the outcome names it: its dependencies in words. */
export function waitingOf(w: WaitingTask): NamedTask & { waitsOn: string[]; waitsOnIds: string[] } {
  return {
    id: w.task.id,
    title: w.task.title,
    waitsOnIds: w.waitsOn.map((d) => d.id),
    waitsOn: w.waitsOn.map((d) =>
      d.title === null ? "a task that does not exist" : `"${d.title}", ${stateWords(d.status)}`,
    ),
  };
}
