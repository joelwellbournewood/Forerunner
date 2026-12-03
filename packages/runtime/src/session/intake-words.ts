/**
 * Sentences of the intake that the UI's fake daemon says too (it must not load the intake
 * itself). d1109-onerepo-link (OR-08).
 */
import { OTHER_COMPUTER, oneLine } from "../loop/status-board-words.ts";

/**
 * A new brief (the New project offer's Add to it, D1) while the project's plan waits in the
 * Inbox: the project by its name and what to do, never the request's id.
 */
export function openPlanSentence(projectName: string): string {
  return `A plan for "${projectName}" waits for your answer. Answer it first.`;
}

/**
 * w8-together (L4i-left-48): a new brief while the project's plan is still being drafted in the
 * background (Add to it answered at once): the same 409 as an open plan, in words that are true.
 */
export function draftingPlanSentence(projectName: string): string {
  return `A plan for "${projectName}" is being drafted; answer it once it waits in your Inbox.`;
}

/**
 * w8-together fix-up (review blocking 3): a plan drafted in the background (Add to it, a new
 * project's plan, Try again) that a Quit cut off. After the restart the project page says it
 * ("Planning failed: Forerunner closed before ...") with Try again, which drafts it from the same
 * brief; before, the page said nothing and the brief was gone.
 */
export const DRAFT_LOST_WORDS = "Forerunner closed before the plan from your brief was drafted.";

/**
 * w8g-journey-tail (W8f-left-41): whose work holds a brief the plan-only planner left out, as the
 * intake reads it from the block's lines the planner's reason quotes (`nothingNewSentence` in
 * intake.ts): the project's own tasks, another Forerunner's announced work (its login; `yours`
 * for a line of this install's own login, the person's other computer), work merged on GitHub.
 */
export interface NothingNewHolders {
  tasks: boolean;
  announced: readonly { login: string; yours?: boolean }[];
  merged: boolean;
}

/** "a", "a or b", "a, b or c". */
function orWords(items: readonly string[]): string {
  if (items.length <= 1) return items[0] ?? "";
  return `${items.slice(0, -1).join(", ")} or ${items[items.length - 1]}`;
}

/** "a", "a and b", "a, b and c". */
function andWords(items: readonly string[]): string {
  if (items.length <= 1) return items[0] ?? "";
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

/**
 * w8f-journey (W8e-left-42), w8g-journey-tail (W8f-left-41): the person's sentence when the
 * plan-only planner left all of the brief out, naming only whose work holds it: "Nothing new to
 * plan: everything this brief asks for is already announced by ada's Forerunner." (the project's
 * own tasks are "in your tasks", merged work "merged on GitHub", a line of the person's own login
 * "announced by your other computer"). Null when no one holds it.
 */
export function nothingNewWords(h: NothingNewHolders): string | null {
  const parts: string[] = [];
  if (h.tasks) parts.push("in your tasks");
  const who: string[] = [];
  for (const a of h.announced) {
    const name = a.yours ? OTHER_COMPUTER : `${oneLine(a.login, 40)}'s Forerunner`;
    if (!who.includes(name)) who.push(name);
  }
  if (who.length) parts.push(`announced by ${andWords(who)}`);
  if (h.merged) parts.push("merged on GitHub");
  if (!parts.length) return null;
  return `Nothing new to plan: everything this brief asks for is already ${orWords(parts)}.`;
}

/**
 * w8i-words-nc (W8g-jt2-guide-only, never cut): the sentence when the planner left all of the
 * brief out and nothing tells whose work holds it (its reason quotes no title of the block, no
 * title matches the brief, and the block named more than one holder): it names no one rather
 * than every holder (before: "already in your tasks, announced by ada's Forerunner or merged on
 * GitHub.", which named holders that held nothing of the brief).
 */
export const NOTHING_NEW_IN_PROJECT =
  "Nothing new to plan: everything this brief asks for is already in the project.";
