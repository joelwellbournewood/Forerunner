/**
 * What Cancel does to a task's work, in the person's words (budget-resume; W6-7, C-37), one
 * place for the Tasks tab's dialog, the line after the action, the chat's read-back and the fake
 * daemon. Each dialog line follows "Drops it." within design §5.1's 100 characters.
 *
 * - `run` / `review`: a run or review that goes on here stops, and what it changed is taken out
 *   of the folder it ran in (ADR 0105); Undo restores it unless the same files changed since
 *   (L-6). Before: 139 and 142 characters (W6-7).
 * - `pull_request`: a pull request already opened stays open; nothing is taken out. L3-github-10
 *   (live check 3, G5): the line names it and what to do ("#43 stays open on GitHub: close it
 *   there if you do not want it."); before, "its pull request stays open", with no number and
 *   no next step, and no list in the app named it once the task was cancelled.
 * - `paused`: a task paused at a budget: its work in progress (a commit of its own) is set aside,
 *   and Undo brings it back; in a project's folder only while no later task built on it.
 */
export type CancelWorkKind = "run" | "review" | "pull_request" | "review_pull_request" | "paused";

/** The number of a pull request from its URL ("…/pull/43"), or null. */
export function prNumberOf(url: string | null | undefined): number | null {
  const m = /\/pulls?\/(\d+)/.exec(url ?? "");
  return m ? Number(m[1]) : null;
}

/** "#43 stays open on GitHub: close it there if you do not want it." (L3-github-10). */
function staysOpen(pr: number | null | undefined): string {
  return `${pr ? `#${pr}` : "its pull request"} stays open on GitHub: close it there if you do not want it.`;
}

/**
 * The dialog's line after "Drops it." (and the chat read-back's). `pr`: the task's pull request
 * number, named in the line of a task that has one (L3-github-10).
 */
export function cancelWorkLine(kind: CancelWorkKind, pr?: number | null): string {
  switch (kind) {
    case "run":
      return "Its run stops and its changes are removed; Undo restores them unless the files changed.";
    case "review":
      return "Its review stops and its changes are removed; Undo restores them unless the files changed.";
    case "pull_request":
      return `Its run stops now; ${staysOpen(pr)}`;
    case "review_pull_request":
      return `Its review stops now; ${staysOpen(pr)}`;
    case "paused":
      return "Its work so far is set aside unless a later task built on it; Undo brings it back.";
  }
}

/**
 * The line after the action, after 'Cancelled "X": ' (lower case first): what became of the
 * work. `kept` (a paused task's work another task built on): why its files stay.
 */
export function cancelledWorkWords(
  kind: CancelWorkKind,
  kept?: string | null,
  pr?: number | null,
  /** Some of it was set aside, and `kept` says why the rest stays. */
  partly?: boolean,
): string {
  switch (kind) {
    case "run":
      return "its run stopped and its changes are removed; Undo restores them unless the files changed.";
    case "review":
      return "its review stopped and its changes are removed; Undo restores them unless the files changed.";
    case "pull_request":
      return `its run stopped; ${staysOpen(pr)}`;
    case "review_pull_request":
      return `its review stopped; ${staysOpen(pr)}`;
    case "paused":
      if (kept && partly)
        return `its work so far is set aside; Undo brings it back. Some of it stays: ${kept}.`;
      return kept
        ? `its files stay in the folder: ${kept}. Take this work out removes them.`
        : "its work so far is set aside; Undo brings it back.";
  }
}

/**
 * Which of them a Cancel means for a task now: `running` (a run goes on, wherever), `liveReview`
 * (a review goes on in this app), `paused` (it waits on its budget card), and whether it has a
 * pull request. Null: nothing happens to any work (a ready task, a review no one runs).
 */
export function cancelWorkKind(t: {
  running: boolean;
  liveReview: boolean;
  paused: boolean;
  pullRequest: boolean;
}): CancelWorkKind | null {
  if (t.running) return t.pullRequest ? "pull_request" : "run";
  if (t.liveReview) return t.pullRequest ? "review_pull_request" : "review";
  if (t.paused) return "paused";
  return null;
}
