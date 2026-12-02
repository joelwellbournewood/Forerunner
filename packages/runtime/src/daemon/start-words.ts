/**
 * w8f-start-money (wave 8): the one start check's own sentences, in a module of words only, so
 * the UI's fake daemon says them exactly as the daemon does (the start check itself reads the
 * store and cannot be loaded beside the UI).
 */
import {
  OTHER_COMPUTER,
  sameWorkMergedLine,
  sameWorkWaitsLine,
  waitsForMergeLine,
} from "../loop/status-board-words.ts";
import { heldWords } from "./project-status.ts";
import { shortTitle } from "./task-words.ts";

/**
 * W8e-left-8 (the session lead's decision (b) of 2026-11-30, ADR 0118 amended 2026-11-30): what a
 * start that names no budget is told before it starts, when its project's session budget is above
 * what is left of the month's cap (exact text; the left part as `formatChf` writes it).
 */
export function monthPauseSentence(leftChf: string): string {
  return `This month's cap has ${leftChf} left: the work pauses there until you raise the cap or the month ends.`;
}

/**
 * fixup-w8f-start-money (rule 8 sibling of W8e-left-8): a start that names no budget and is KEPT
 * for a credential's reset ("Start at 15:40") is measured at its time against the project's
 * session budget (`moneyRefusal`), so it does not pause at the cap: it starts then only if the
 * cap covers that budget. What its answer says instead of `monthPauseSentence` (exact text).
 */
export function monthKeptSentence(budgetChf: string, leftChf: string): string {
  return `It starts then only if this month's cap has its ${budgetChf} budget left (${leftChf} now).`;
}

/**
 * w8g-start-money (W8f-left-25): the stopped bar's sentence BEFORE Continue where it stopped, for
 * a stopped project whose start Continue keeps for a Claude credential's reset (`when`: "at
 * 09:30", "on 1 Dec", the Start button's own words) while what is left of the month's cap is
 * below its session budget: the kept answer's words ("A session of X starts at 09:30.") with the
 * condition `monthKeptSentence` says once it is kept (exact text). Before, the bar said nothing
 * for it and the person learned it only after the reset, from the missed line.
 *
 * w8g-start-tail (W8g-sm2-monthkept, never cut): it says what Continue does ("Continue starts
 * Atlas at 09:30 if this month's cap has CHF 5.00 left (CHF 2.40 now)."): Allow sessions again,
 * beside it, starts nothing. One consequence line of at most 100 characters (design section 5
 * rule 1): a name that does not fit is cut at a word; with no room for twelve characters of it the
 * line names none ("Continue starts at Tue 1 Dec, 09:30 if ..."). Before: "A session of Atlas starts
 * at 09:30 only if this month's cap has its CHF 5.00 budget left (CHF 2.40 now).", a start stated
 * as a fact before the press, 104 characters and over 120 with a long name or a day.
 */
export function monthKeptAtSentence(
  projectName: string,
  when: string,
  budgetChf: string,
  leftChf: string,
): string {
  const say = (name: string | null) =>
    `Continue starts ${name ? `${name} ` : ""}${when} if this month's cap has ${budgetChf} left (${leftChf} now).`;
  const name = projectName.replace(/\s+/g, " ").trim();
  const full = say(name);
  if (full.length <= MONTH_KEPT_MAX) return full;
  const room = MONTH_KEPT_MAX - (full.length - name.length);
  return room >= 12 ? say(shortTitle(name, room)) : say(null);
}

/** Design section 5 rule 1: a consequence line is at most 100 characters. */
const MONTH_KEPT_MAX = 100;

/** W8e-left-94: a ready task another Forerunner's work holds, and why (the runner's rule). */
export interface HeldStartTask {
  title: string;
  login: string;
  why: "working" | "same_work" | "needs_files" | "same_work_merged";
  /**
   * The other Forerunner's pull request it waits for (`same_work`, `needs_files`), or the merged
   * one that did its same work (`same_work_merged`, W8f-left-2).
   */
  number?: number;
  /** fixup-w8f-feed-tail: the holder is the person's other computer (`HeldByOther.yours`). */
  yours?: boolean;
}

/**
 * W8e-left-94: the Start dialog's blocker when every task that could run is held by another
 * Forerunner's work, in one sentence in the Overview's Next words: one task as Next says it
 * ('"Write the about page in about.md" waits while ada's Forerunner works on it.', or '... waits
 * for ada's pull request #5 to be merged.'); several as the Ready line counts them ('"A" and 1
 * more wait while ada's Forerunner works on them.').
 */
export function heldByOthersSentence(held: readonly HeldStartTask[]): string {
  const [first] = held;
  if (!first) return "Nothing can run: no task is ready.";
  if (held.length === 1)
    // w8h-github-work-rest (W8f-left-2): the same work merged by another Forerunner.
    return first.why === "same_work_merged" && first.number !== undefined
      ? sameWorkMergedLine(first.title, { ...first, number: first.number })
      : first.why === "same_work"
        ? sameWorkWaitsLine(first.title, first)
        : first.why === "needs_files"
          ? waitsForMergeLine(first.title, first)
          : heldWords(first.title, first.login, first.yours === true);
  // fixup-w8f-feed-tail (W8e-left-60's sibling): the person's other computer is named so (a
  // GitHub login holds no space, so it never equals OTHER_COMPUTER).
  const logins = [...new Set(held.map((h) => (h.yours && h.login ? OTHER_COMPUTER : h.login)))];
  // w8f-feed-tail (W8g-ghw2-lapsed): a kept wait while GitHub cannot be read names no login.
  const who =
    logins.length === 1 && logins[0]
      ? logins[0] === OTHER_COMPUTER
        ? OTHER_COMPUTER
        : `${logins[0]}'s Forerunner`
      : "other Forerunners";
  const head = `"${shortTitle(first.title, 60)}" and ${held.length - 1} more`;
  return held.every((h) => h.why === "working")
    ? `${head} wait while ${who} ${logins.length === 1 ? "works" : "work"} on them.`
    : `${head} wait for ${who}.`;
}

/**
 * w8f-start-money (W8e-left-9), fixup-w8f-start-money: what the project's line and the Overview's
 * Next say of a kept start (or the person's session waiting to go on) the month's cap refused at
 * its time `at` (a clock time in the person's zone), computed when shown. `leftChf`: what is left
 * of the month's cap NOW while that is still below its budget (`budgetChf`); null once the budget
 * fits (the cap was raised, or the month turned): no line then, and Next keeps the missed fact
 * with no figure.
 */
export function startMissedWords(o: {
  continuation: boolean;
  at: string;
  leftChf: string | null;
  budgetChf: string;
}): { status: string | null; next: string } {
  const head = o.continuation
    ? `Your session did not go on at ${o.at}`
    : `Your Start at ${o.at} did not run`;
  if (o.leftChf === null)
    return { status: null, next: `${head}: the month's cap had too little left then.` };
  // w8g-start-money (W8f-left-26): the line says what to do (design section 5 rule 8), with the
  // project line's Open Settings, within 80 characters also with a day in the time ("Sat 31 Oct,
  // 10:02"); the figure is said once, in Next. Before: "Not started at 10:02: this month's cap
  // has CHF 2.40 left", with no action.
  return {
    status: `Not started at ${o.at}: raise this month's cap in Settings`,
    next: `${head}: this month's cap has ${o.leftChf} left, below its ${o.budgetChf} budget.`,
  };
}
