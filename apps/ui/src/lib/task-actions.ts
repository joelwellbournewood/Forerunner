import {
  TASK_DISPLAY_FILTERS,
  type TaskDisplay,
  type TaskDisplayKey,
} from "@forerunner/runtime/daemon/api-types";
import {
  cancelWorkKind,
  cancelWorkLine as cancelWorkWords,
  prNumberOf,
} from "@forerunner/runtime/daemon/cancel-words";
import type { TaskAction, TaskView } from "../api/client.ts";

/**
 * The person's actions on a task (design §3.5, core-experience.md; ADR 0102), offered per
 * status in the words of the design, each with its one-line explanation. Mark failed, Send to
 * review, Mark done and Needs me are not among them: they led to states nothing processes.
 * The status itself comes from the daemon (`TaskView.display`, design §2).
 */

/** What a button does: an action the daemon applies, or a form or a link the tab opens. */
export type TaskActionKey =
  | TaskAction
  | "edit"
  | "dependencies"
  | "answer"
  | "open_settings"
  | "take_out"
  | "put_back";

export const ACTIONS: Readonly<Record<TaskActionKey, { label: string; explain: string }>> = {
  // d1109-starts-engine S-9 (ADR 0118): a made-ready task starts no session.
  make_ready: {
    label: "Make ready",
    explain: "Ready to run: the running session takes it if it fits, else your next Start.",
  },
  edit: {
    label: "Edit",
    explain: "Change the wording, priority, budget, review level or specialist.",
  },
  dependencies: {
    label: "Change what it waits for",
    explain: "Pick the tasks that must finish first.",
  },
  pause: { label: "Pause", explain: "No session runs it until you press Resume." },
  resume: {
    label: "Resume",
    explain: "It is ready again: the running session takes it if it fits, else your next Start.",
  },
  stop: {
    label: "Stop",
    explain: "Its run stops now and it is paused; the session goes on with the rest.",
  },
  try_again: {
    label: "Try again",
    explain: "Back to ready; your note goes into the next attempt.",
  },
  answer: { label: "Answer", explain: "Opens its card in the Inbox." },
  // U-111 (W8j-lce-captask-answer): a pause at a limit no answer lifts (this month's cap, the
  // project's budget) has nothing to answer: its card offers Open Settings and Cancel task.
  open_settings: {
    label: "Open Settings",
    explain: "Opens Settings, where you raise the limit that paused it.",
  },
  go_ahead: {
    label: "Go ahead without",
    explain: "Back to ready without your answers: the specialist decides and says what it assumed.",
  },
  redo: {
    label: "Redo",
    explain: "Reopens it; say what is wrong and the next attempt fixes it.",
  },
  reopen: { label: "Reopen", explain: "Brings it back as ready." },
  cancel: { label: "Cancel", explain: "Drops it." },
  // merged-actions, in the owner's words of 2026-11-02: offered on a task whose work is merged.
  take_out: {
    label: "Take this work out",
    explain: "Opens a pull request that takes its changes out of main; you merge it.",
  },
  // On a task whose work was taken out (of the project's folder: `actionExplain`).
  put_back: {
    label: "Put it back",
    explain: "Opens a pull request that brings its changes back; you merge it.",
  },
  // w8h-github-work-rest (W8f-left-2): offered only on a ready task whose same work another
  // Forerunner's merged pull request did (`display.mergedPr`).
  mark_done: {
    label: "Mark done",
    explain: "Closes it as done: the merged pull request did this work, so nothing runs.",
  },
};

/**
 * The actions a status offers, the main one first (design §3.5's table). A task only the
 * person can do ("Me: ask me in the Inbox") has no specialist to go ahead without its answers:
 * it offers Answer and Cancel. A task waiting on its retry card ("Needs your decision: tried 4
 * times", design §2) has no questions to go without: Answer, Try again, Cancel.
 */
export function actionsFor(
  key: TaskDisplayKey,
  task?: Pick<TaskView, "specialist"> & Partial<Pick<TaskView, "display" | "status">>,
): readonly TaskActionKey[] {
  // A task in review whose card waits (its review failed, or a finding is still open): the
  // card's own options move it (Try again there sends it back to work); here Answer opens the
  // card, and Cancel drops it. No review is running, so Cancel stops nothing.
  if (key === "answer" && task?.status === "in_review") return ["answer", "cancel"];
  if (key === "answer" && task?.display?.blocker?.cardKind === "retry")
    return ["answer", "try_again", "cancel"];
  // Accepted work waiting on the person's sign-off (C-21, L-9): the card accepts it or sends it
  // back; a Try again here withdrew the sign-off and ran the accepted work again.
  if (key === "answer" && task?.display?.blocker?.cardKind === "signoff")
    return ["answer", "cancel"];
  // Stopped at its own budget (live walk 2, B2): its card raises the budget; Edit changes it.
  // Could not run (live walk 4): its card tries again; Edit changes what stopped it (who does
  // it). Neither offers Resume, which only started the same stop again.
  const kind = task?.display?.blocker?.cardKind;
  // U-111 (W8j-lce-captask-answer): paused at a limit no answer lifts (`blocker.settings`), its
  // card offers only Open Settings and Cancel task: the row offers the same, never Answer (which
  // opened a card with nothing to answer).
  if (key === "answer" && kind === "budget" && task?.display?.blocker?.settings)
    return ["open_settings", "edit", "cancel"];
  if (key === "answer" && (kind === "budget" || kind === "cannot_run"))
    return ["answer", "edit", "cancel"];
  if (key === "answer" && task?.specialist === WHO_PERSON) return ["answer", "cancel"];
  // Asked again after the person went ahead without answering (live L-3): its card offers no
  // Go ahead without, which only ran the same ask once more; the row offers what the card does.
  if (key === "answer" && task?.display?.blocker?.goAhead === false) return ["answer", "cancel"];
  switch (key) {
    case "draft":
      return ["make_ready", "edit", "cancel"];
    case "ready":
    case "waiting":
    case "docker":
    // w8h-github-words (W8g-ghw2-filter): it waits for GitHub to answer; the next Start tries it.
    case "github":
    // w8f-words-fake (W8h-ghwd-credfilter): it waits for a Claude credential, as before the key.
    case "claude":
      return ["pause", "edit", "dependencies", "cancel"];
    // R0-16 (U-116): it waits for a limit past its 80% line to be raised (or the month to turn):
    // Open Settings first, where the person raises it.
    case "cap":
      return ["open_settings", "pause", "edit", "dependencies", "cancel"];
    case "stuck":
      return ["dependencies", "edit", "cancel"];
    // w8g-github-work (W8f-left-4): another Forerunner's work holds it; no Start runs it now, so
    // no Pause is offered as if it would run.
    case "held":
      // w8h-github-work-rest (W8f-left-2): its same work is merged in another Forerunner's pull
      // request: Mark done closes it here; Edit makes it other work. Nothing waits to merge.
      if (task?.display?.mergedPr !== undefined) return ["mark_done", "edit", "cancel"];
      return ["edit", "dependencies", "cancel"];
    case "running":
      return ["stop", "cancel"];
    // w8f-words-fake (W8h-od3-taskrunning): a session of your other computer that was not seen
    // lately holds it. Stop's line ("Its run stops now") is nothing this computer can do; Cancel
    // drops it here, and that computer's run stops on its own once it sees the move.
    case "gone":
      return ["cancel"];
    case "review":
      return ["cancel"];
    case "answer":
      return ["answer", "go_ahead", "cancel"];
    case "paused":
      return ["resume", "edit", "cancel"];
    case "failed":
      return ["try_again", "edit", "cancel", ...inFolder(task)];
    case "done":
      // merged-actions: a task whose work is in main can be taken out (`display.takeOut`). While
      // its take-out pull request is open, Redo is not offered (R-pin, leftovers7-merge: the
      // redo's new pull request would drop the take-out from the list); the row says it waits.
      // The same while it is put back, and while a task takes it out by hand.
      switch (task?.display?.takeOut?.state) {
        case "open":
        case "putting_back":
        case "by_hand":
          return [];
        case "offered":
          return ["redo", "take_out"];
        case "merged":
          return ["redo", "put_back"];
        case "out":
          return ["redo", ...inFolder(task)];
        default:
          return ["redo"];
      }
    case "cancelled":
      return ["reopen", ...inFolder(task)];
  }
}

/** W1 (ADR 0127): Take this work out, or Put it back, for work done in the project's folder. */
function inFolder(task?: Partial<Pick<TaskView, "display">>): readonly TaskActionKey[] {
  const t = task?.display?.takeOut;
  if (t?.where !== "folder") return [];
  if (t.state === "out") return t.left?.length ? ["take_out", "put_back"] : ["put_back"];
  return t.state === "offered" ? ["take_out"] : [];
}

/**
 * What Cancel does to the work of a task (`cancel-words.ts`): a run or review that goes on
 * stops and what it changed is taken out of the folder, Undo restores it unless the files
 * changed since (phase C, L-6); a pull request already opened stays open; a paused task's work
 * so far is set aside (budget-resume) when its run wrote some (W15-56, said by the daemon: one
 * paused before it wrote anything is only dropped). Null for a task whose Cancel changes no
 * work, and for one whose run or review does not go on in the app (`display.live`, L-7).
 */
export function cancelWorkLine(
  task: Pick<TaskView, "status" | "prUrl" | "display" | "reason">,
): string | null {
  // budget-resume: the daemon says it (`display.cancelWork`: a paused task's work set aside), in
  // the line the read-back and the line after the action use (W6-7: at most 100 characters after "Drops it.").
  if (task.display?.cancelWork) return task.display.cancelWork;
  const display = displayOf(task);
  const key = display.key;
  if (task.display?.live === false) return null;
  const kind = cancelWorkKind({
    running: key === "running",
    liveReview: key === "review",
    // W15-56: a paused task's set-aside is the daemon's to say (`display.cancelWork`, only when
    // its run wrote something); guessed from the card only for a row without the daemon's words.
    paused: !task.display && key === "answer" && display.blocker?.cardKind === "budget",
    pullRequest: !!task.prUrl,
  });
  return kind ? cancelWorkWords(kind, prNumberOf(task.prUrl)) : null;
}

/**
 * An action's one line for this task (P7-21): the drawer's "What you can do", the row's button
 * title and the dialog say the same. Cancel adds what becomes of the task's work (a paused
 * task's, or a ready one's work in progress, is set aside: P7-20), within 100 characters
 * after "Drops it." (`cancel-words.ts`).
 */
export function actionExplain(
  key: TaskActionKey,
  task: Pick<TaskView, "status" | "prUrl" | "display" | "reason"> &
    Partial<Pick<TaskView, "readyClause">>,
): string {
  // w8-l4-leftovers-chat (W8b-left-14): Make ready and Resume say what a ready task meets now,
  // from the daemon (a running session, the person's next Start, the hands-off setting), as the
  // Inbox's options do; before, a fixed line named a running session that did not exist.
  // R0-16 (U-116): a ready task past an 80% line is not paused: it waits for that limit.
  if (key === "open_settings" && task.display?.key === "cap")
    return "Opens Settings, where you raise the limit it waits for.";
  if (task.display?.takeOut?.where === "folder") {
    if (key === "take_out")
      return "Takes its changes out of the folder; what was done since stays, and you can put it back.";
    if (key === "put_back")
      return "Brings its changes back into the folder; what was done since stays.";
  }
  const ready = task.readyClause?.trim();
  if (ready && key === "make_ready") return `Ready to run: ${ready}.`;
  if (ready && key === "resume") return `It is ready again: ${ready}.`;
  const base = ACTIONS[key].explain;
  // fixup-w8-l4-leftovers-chat (W8b-left-14's rest): the other actions that make a task ready say
  // the same, each within the 100 characters of a consequence line (design §5 rule 1); one whose
  // line would be longer keeps its own words, which promise no start.
  const stem = ready ? READY_STEMS[key] : undefined;
  if (stem) {
    const line = `${stem}; ${ready}.`;
    if (line.length <= 100) return line;
  }
  if (key !== "cancel") return base;
  const work = cancelWorkLine(task);
  return work ? `${base} ${work}` : base;
}

/**
 * The actions besides Make ready and Resume that make a task ready, with what each line says
 * before the daemon's `readyClause` (W8b-left-14): "Back to ready; your note goes into the next
 * attempt; it runs at your next Start."
 */
const READY_STEMS: Partial<Record<TaskActionKey, string>> = {
  try_again: "Back to ready; your note goes into the next attempt",
  go_ahead: "The specialist decides and says what it assumed",
  redo: "Reopens it; the next attempt fixes what you say is wrong",
  reopen: "Brings it back as ready",
};

/** The actions that open a form or a page instead of the confirm dialog. */
export const FORM_ACTIONS: readonly TaskActionKey[] = [
  "edit",
  "dependencies",
  "answer",
  "open_settings",
  "take_out",
  "put_back",
];

/**
 * The status in words. The daemon sends it; a view without it (an older daemon, the state
 * service) is worded from the stored status, never shown raw.
 */
export function displayOf(task: Pick<TaskView, "status" | "display" | "reason">): TaskDisplay {
  if (task.display) return task.display;
  const base = { detail: null, agentName: null, since: null, blocker: null };
  switch (task.status) {
    case "draft":
      return { ...base, key: "draft", label: "Draft", tone: "neutral" };
    case "claimed":
    case "in_progress":
      return { ...base, key: "running", label: "Running", tone: "info" };
    case "in_review":
      return { ...base, key: "review", label: "Being reviewed", tone: "info" };
    case "needs_human":
      return { ...base, key: "paused", label: "Paused", tone: "warn" };
    case "failed":
      return { ...base, key: "failed", label: "Failed", tone: "bad" };
    case "done":
      return { ...base, key: "done", label: "Done", tone: "good" };
    case "cancelled":
      return { ...base, key: "cancelled", label: "Cancelled", tone: "neutral" };
    default:
      return { ...base, key: "ready", label: "Ready", tone: "neutral" };
  }
}

/** The Status filter's choices, in the design's words. */
export const STATUS_FILTERS = TASK_DISPLAY_FILTERS;

/** Finished: no cap, no "waits for" edits, no cost limit line. */
export function isFinished(task: Pick<TaskView, "status">): boolean {
  return task.status === "done" || task.status === "cancelled";
}

/**
 * The review levels in words (ADR 0102 point 5); "full" says it needs Docker. Every task is
 * reviewed (ADR 0104): a stored tier 0 is reviewed as the light review and reads as one; the
 * project's own checks are never a level.
 */
export function reviewLevelName(tier: number): string {
  if (tier <= 1) return "Light review";
  if (tier === 2) return "Full review";
  return "Full review and your sign-off";
}

/** The first level that is a full review (the work runs in Docker). */
export const FULL_REVIEW_TIER = 2;

/**
 * Specialists whose work keeps the full review and the person's sign-off (ADR 0104, the owner's
 * decision 4: deploys and data migrations), with what their work is called; the Edit dialog
 * offers them no light review.
 */
export const FULL_REVIEW_SPECIALISTS: ReadonlyMap<string, string> = new Map([
  ["ops-deploy", "A deploy"],
  ["migration-specialist", "A data migration"],
]);

/**
 * The level a select shows for a task: a stored tier 0 is the light review (ADR 0104), and a
 * deploy or a migration is at least the full review.
 */
export function reviewLevelValue(tier: number, specialist?: string | null): number {
  const floor = specialist && FULL_REVIEW_SPECIALISTS.has(specialist) ? FULL_REVIEW_TIER : 1;
  return Math.min(3, Math.max(floor, Math.round(tier)));
}

/** The review level choices with their one-line meaning; Docker's state is said where it matters. */
export function reviewLevelChoices(dockerReady: boolean | null): { tier: number; label: string }[] {
  const docker =
    dockerReady === false
      ? "needs Docker, not running on this computer"
      : "the work runs in Docker, isolated";
  return [
    // C-23: the project's checks and the page's try run for a light review too (ADR 0104); only
    // Docker is what the full review adds.
    {
      tier: 1,
      label: "Light review: the critic reads the work and tries it here; nothing runs in Docker",
    },
    { tier: 2, label: `Full review: ${docker}` },
    { tier: 3, label: `Full review and your sign-off: ${docker}` },
  ];
}

/** "Who does it" choices: the agent's choice, a specialist, or the person. */
export const WHO_AGENT = "";
export const WHO_PERSON = "person";

/**
 * Who does a task, as the Tasks tab's column, its filter and the drawer name it: "Agent's
 * choice", "You", or the specialist in words (W15-43: "writer", never "writer-marketing", the
 * registry's key; `specialistName`).
 */
export function whoName(specialist: string | null | undefined): string {
  if (!specialist) return "Agent's choice";
  if (specialist === WHO_PERSON) return "You";
  return specialistName(specialist) ?? specialist;
}

/**
 * The registry's specialists whose id is not how a person names them, as the session log and
 * the cards name them (`saidByName`, `@forerunner/critic`; `polish-words.test.tsx` holds them
 * equal): "writer-marketing" is "the writer".
 */
const SPECIALIST_WORDS: Readonly<Record<string, string>> = {
  "writer-marketing": "writer",
  "migration-specialist": "migration specialist",
  "data-analyst": "data analyst",
  "ops-deploy": "deployment specialist",
  "science-evaluator": "evaluator",
};

/** A specialist as a sentence names it ("writer", "coder"), or null (later #74). */
export function specialistName(specialist: string | null | undefined): string | null {
  const id = specialist?.trim().toLowerCase();
  if (!id || id === WHO_PERSON) return null;
  return SPECIALIST_WORDS[id] ?? (id.replace(/[-_\s]+/g, " ").trim() || null);
}

/** Minutes since an instant, in words: "just now", "2 min", "1 h 5 min". */
export function elapsed(sinceIso: string | null, nowMs: number): string | null {
  if (!sinceIso) return null;
  const ms = nowMs - Date.parse(sinceIso);
  if (!Number.isFinite(ms)) return null;
  const min = Math.max(0, Math.floor(ms / 60_000));
  if (min < 1) return "just now";
  if (min < 60) return `${min} min`;
  return `${Math.floor(min / 60)} h ${min % 60} min`;
}

/** Three titles and how many more: '"A", "B"', 'and 2 more'. */
function titlesList(titles: readonly string[]): string {
  const named = titles.slice(0, 3).map((t) => `"${t}"`);
  if (named.length === 1) return named[0] ?? "";
  if (titles.length > 3) return `${named.join(", ")} and ${titles.length - 3} more`;
  return `${named.slice(0, -1).join(", ")} and ${named[named.length - 1]}`;
}

/** "2 tasks will be stuck: "A" and "B"." for Cancel (design §3.5). */
export function stuckLine(titles: readonly string[]): string | null {
  if (titles.length === 0) return null;
  const list = titlesList(titles);
  return titles.length === 1
    ? `${list} waits on it and will be stuck.`
    : `${titles.length} tasks will be stuck: ${list}.`;
}

/** What a Redo means for the finished tasks built on the work (ADR 0130), as Chat asks it. */
export function builtOnLine(titles: readonly string[]): string | null {
  if (titles.length === 0) return null;
  return titles.length === 1
    ? `${titlesList(titles)} builds on it and stays as it is until the new work is accepted.`
    : `${titlesList(titles)} build on it and stay as they are until the new work is accepted.`;
}
