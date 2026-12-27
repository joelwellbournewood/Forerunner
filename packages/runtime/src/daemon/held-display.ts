/**
 * w8g-github-work (W8f-left-4, never cut: a false sentence the person reads): a ready task that
 * another Forerunner's work holds (`heldByOthersWhy`, read from the status board's last good read,
 * no GitHub call) says so on its Tasks row and in its drawer, in Next's own words, with no "it runs
 * at your next Start" and no Pause offered as if it would run. Before, its row read "Ready" with
 * Pause and Cancel while every Start left it (`projectTaskViews` built every row with
 * `taskDisplay` alone). Computed when shown, so the drawer never keeps a stale sentence once the
 * reader no longer sees the other's pull request waiting.
 *
 * Browser-safe (the fake daemon builds the same rows): words only.
 */
import {
  needsFilesOf,
  OTHER_COMPUTER,
  prOwnerWords,
  SAME_WORK_REASON,
  sameWorkMergedLabel,
  sameWorkMergedLine,
  sameWorkWaitsLine,
  waitsForMergeLine,
} from "../loop/status-board-words.ts";
import type { TaskDisplay } from "./api-types.ts";
import type { HeldByOther } from "./held-by-others.ts";
import { heldWords } from "./project-status.ts";
import { shortTitle } from "./task-words.ts";

/**
 * The row's label: who holds it, in a few words (exact text). fixup-w8f-feed-tail (W8e-left-60's
 * sibling): the person's other computer's work (`yours`): "Waits for your other computer's pull
 * request #3", "Waits while your other computer works on it".
 */
export function heldLabel(why: HeldByOther): string {
  // w8h-github-work-rest (W8f-left-2): the same work is merged: "Done in bob's merged pull
  // request #7".
  if (why.why === "same_work_merged" && why.number !== undefined)
    return sameWorkMergedLabel({ ...why, number: why.number });
  const login = shortTitle(why.login, 40);
  if (why.why === "working") {
    if (login && why.planned)
      return `Planned first by ${why.yours ? OTHER_COMPUTER : `${login}'s Forerunner`}`;
    if (login && why.yours) return `Waits while ${OTHER_COMPUTER} works on it`;
    return login ? `Waits while ${login}'s Forerunner works on it` : "Waits for another Forerunner";
  }
  // w8i-redo-minor-a (W8i-rw-heldbyempty): your other computer's pull request is known without
  // a login kept, as Next and the drawer say it.
  return (login || why.yours) && why.number !== undefined
    ? `Waits for ${prOwnerWords(why)} pull request #${why.number}`
    : "Waits for another Forerunner's pull request";
}

/** The drawer's line: Next's sentence for the task (exact text). */
export function heldSentence(title: string, why: HeldByOther): string {
  if (why.why === "working") return heldWords(title, why.login, why.yours === true, why.planned);
  if (why.why === "same_work_merged" && why.number !== undefined)
    return sameWorkMergedLine(title, { ...why, number: why.number });
  return why.why === "same_work" ? sameWorkWaitsLine(title, why) : waitsForMergeLine(title, why);
}

/** A ready task's display while another Forerunner's work holds it (key `held`). */
export function heldDisplay(title: string, why: HeldByOther, base: TaskDisplay): TaskDisplay {
  return {
    ...base,
    key: "held",
    label: heldLabel(why),
    tone: "neutral",
    detail: heldSentence(title, why),
    blocker: null,
    // W8f-left-2: the merged pull request that did its same work: the row offers Mark done.
    ...(why.why === "same_work_merged" && why.number !== undefined ? { mergedPr: why.number } : {}),
  };
}

/**
 * w8f-feed-tail (W8g-ghw2-lapsed): the wait a ready task keeps on itself (its reason) while
 * GitHub cannot be read, as the runner keeps it (W8f-left-3): the same work, or files only
 * another Forerunner's pull request has; null for any other task. Said without a login or a
 * number (the last read no longer names that pull request).
 */
export function keptWaitOf(task: {
  status: string;
  claimed_by?: string | null;
  reason?: string | null;
}): HeldByOther | null {
  if (task.status !== "ready" || task.claimed_by) return null;
  if (task.reason === SAME_WORK_REASON) return { login: "", why: "same_work" };
  if (needsFilesOf(task.reason).length) return { login: "", why: "needs_files" };
  return null;
}
