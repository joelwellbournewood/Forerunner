/**
 * w8f-start-money (wave 8): the one start check's own sentences, in a module of words only, so
 * the UI's fake daemon says them exactly as the daemon does (the start check itself reads the
 * store and cannot be loaded beside the UI).
 */
import {
  OTHER_COMPUTER,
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

/** W8e-left-94: a ready task another Forerunner's work holds, and why (the runner's rule). */
export interface HeldStartTask {
  title: string;
  login: string;
  why: "working" | "same_work" | "needs_files";
  /** The other Forerunner's pull request it waits for (`same_work`, `needs_files`). */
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
    return first.why === "same_work"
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
  return {
    status: `Not started at ${o.at}: this month's cap has ${o.leftChf} left`,
    next: `${head}: this month's cap has ${o.leftChf} left, below its ${o.budgetChf} budget.`,
  };
}
