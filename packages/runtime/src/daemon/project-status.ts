import type {
  HumanRequestRow,
  JsonObject,
  SessionRow,
  StateStore,
  TaskRow,
} from "@forerunner/state";
import {
  doneThereWords,
  OTHER_COMPUTER,
  sameWorkMergedLine,
  sameWorkWaitsLine,
  waitsForMergeLine,
} from "../loop/status-board-words.ts";
import { atWorkNow } from "../session/at-work.ts";
import { waitHeadWords } from "../session/credential-wait.ts";
import {
  GITHUB_WAIT_REASON,
  githubWaitNext,
  keptForPullRequest,
  PR_LIMIT_LABEL,
  PR_WAITS_LABEL,
  PR_WAITS_THERE_LABEL,
  prLimitNext,
  prLimitThereNext,
  prWaitsNext,
  prWaitsThereNext,
} from "../session/github-wait.ts";
import type { ProjectCard, TaskDisplay } from "./api-types.ts";
import type { HeldByOther } from "./held-by-others.ts";
import { outerLimitHold } from "./held-words.ts";
import { TAKEN_OUT_LABEL } from "./take-out-words.ts";
import { TASK_PROPOSAL_KEY } from "./task-proposal-words.ts";
import {
  cardKindOf,
  holdsTask,
  needsYouAfterAccept,
  reviewWaitsNext,
  shortTitle,
  WAITING_FOR_YOUR_MERGE,
} from "./task-words.ts";

/**
 * A project's state in one sentence (design §2, "Project status"), the line the project header,
 * its Overview and its row on Home show instead of the stage, health, status and autonomy
 * badges. Computed when shown, from the tasks as they are now (§5 rule 4), first match wins:
 *
 * 1. "Waiting for you: approve the plan" / "Waiting for you: 2 questions" / "Waiting for you:
 *    1 sign-off and 1 paused task" (the cards' kinds, linking the oldest card)
 * 2. "Working on "Style the page" (3 of 7 done)"; what waits to start (d1109-run-visible V-3):
 *    "Waiting until 15:40 (your subscription's limit), then it goes on" [Cancel] (the person's
 *    session waiting to go on), "Starts at 15:40 (your subscription's limit)" [Cancel] (a Start
 *    kept for the reset), "Starts after your quiet hours" (a held hands-off start), 'Starts after
 *    the session on "Garden site"' (a person start waiting behind another project's session)
 * 3. "Stuck: "Style the page" failed; 4 tasks wait on it" / "Waiting for Docker: 1 task"
 * 4. "Ready: 3 tasks wait for your Start" [Continue] (D6: only the person's Start starts work)
 * 5. "Drafting the plan…" / "Planning failed: <short reason>" [Try again] / "You rejected the
 *    plan. Nothing from it was written." [Draft a new plan]; without Claude the button is
 *    Connect Claude
 * 6. "Done: all 7 tasks." [Open your files]; a repository project: "Done: all 6 tasks. 6 pull
 *    requests wait for you to merge." [Open Overview]; with the docs pull request, "6 pull
 *    requests and the docs one wait for you to merge."; "; 2 taken out" when some were taken out
 *    and the line has room (later #53/#54, C-58: the folder's path, with the project's id in it,
 *    was in the sentence; the Overview and Files show it); a mix too long for one line counts
 *    only what waits for the person and says what has not opened apart ("3 pull requests wait
 *    for you; 1 pull request opens later.", W8i-ma-donecount), the docs ones said apart there
 *    too ("3 pull requests and the docs one wait for you.", W8j-st-docsform)
 *
 * The pure part (`projectStatusLine`) takes what was read; `projectFacts` reads it.
 */

export type ProjectStatusLine = NonNullable<ProjectCard["statusLine"]>;
export type ProjectWorking = NonNullable<ProjectCard["working"]>;

/** The plan from the brief, as the intake says (`IntakeService.status`). */
export type PlanState =
  | "none"
  | "drafting"
  | "pending"
  | "approved"
  | "rejected"
  | "failed"
  | "waiting"
  | "skipped"
  /** w8f-journey (W8e-left-42): the latest brief added nothing new; the line says the usual. */
  | "nothing_new"
  | null;

export interface ProjectStatusInput {
  /** ADR 0138: the cloud works on the project now, in short ("In the cloud: 1 of 3 tasks done"). */
  inCloud?: string | null;
  projectId: string;
  /** Every task of the project. */
  tasks: readonly Pick<TaskRow, "id" | "title" | "status" | "depends_on">[];
  /** Each task's status in words (design §2), by task id. */
  displays: ReadonlyMap<string, TaskDisplay>;
  /** The project's open Inbox cards for the person, oldest first. */
  cards: readonly Pick<HumanRequestRow, "id" | "task_id" | "change_card">[];
  /**
   * W8a-left-8: the docs pull requests the Overview's last listing offered with Merge (the same
   * rows its "Waiting for you to merge" group shows; never another Forerunner's or a listed one).
   */
  docsWaiting?: number;
  /**
   * fixup-w8-feed-tail (W8d-left-9): the ready tasks another Forerunner's fresh line holds, task
   * id to its login (`heldByOthers`, from the status board's last read): a Start skips them while
   * the line is fresh, so the Ready line does not count them.
   */
  heldByOthers?: ReadonlyMap<string, string>;
  /**
   * w8f-feed-nc (W8e-left-6, -43): why each of `heldByOthers` is held (`heldByOthersWhy`); a
   * task held for another Forerunner's pull request names that pull request. Absent: the words
   * of a fresh Working on now line, as before.
   */
  heldWhy?: ReadonlyMap<string, HeldByOther>;
  /** The plan from the brief; `pending` waits for approval in the Inbox. */
  plan: PlanState;
  /** Why planning failed, in words (`summary_cache.intake.error`). */
  planError?: string | null;
  /**
   * The plan from the brief waits for a Claude credential (`plan: "waiting"`, U-078): the status
   * sentence's words ("Planning waits for a new API key") and, for a refusal, where a new one is
   * saved. Waiting is no failure: no Try again, which cannot work while it waits.
   */
  planWait?: { short: string; save: { label: string; to: string } | null } | null;
  /**
   * The project's ready tasks wait for a Claude credential (U-078, the rows' `credentialWait`):
   * the sentence's head ("Waiting for a new API key", "Waiting until 15:40 (your subscription's
   * limit)") and, for a refusal, where a new one is saved.
   */
  credentialWait?: {
    label: string;
    line?: string;
    save?: { label: string; to: string } | null;
    /** d1109-cred-screens (CS-5): the tasks wait for the person's answer on the ask card. */
    ask?: boolean;
  } | null;
  /**
   * W15-67: no ready task can run now because its credential rests or was refused, kept or not
   * (`RuntimeApp.billing.waits.now`, the Start check's sentence and its link): the ready line
   * names the wait and its time. Null: a ready task would run.
   */
  credentialWaitNow?: {
    text: string;
    save: { label: string; to: string } | null;
    startable?: boolean;
    /**
     * d1109-starts-engine S-10: a Start the person pressed while the credential was out is kept
     * for its reset: "Starts at 15:40 (your subscription's limit)", the line's head.
     */
    startsAt?: string;
    /**
     * l4-cred-screens (L4-creds-26, C6L-8): under "ask" with the other credential able to run,
     * the stop in a few words ("your subscription is at its limit until 02:51"): the line says
     * Start asks first (the Start dialog offers Use API key), not that nothing runs.
     */
    askFirst?: string;
  } | null;
  /**
   * Whether a Claude credential is in force now (the intake can call the model); null when not
   * known. Without one, Try again cannot work, so the button is Connect Claude.
   */
  hasModel?: boolean | null;
  /** Stop all is on (the kill switch is frozen): no session starts until it is lifted. */
  stopped?: boolean | null;
  /** The session working on the project now, if one runs. */
  working: ProjectWorking | null;
  /**
   * l4-starts-sessions (L4-money-208, D8): what that session does now in the run indicator's
   * words (`RunningView.what` of its entry: 'the coder works on "Create index.html"', 'the critic
   * checks "X"', 'picks the next task'), so the line says the bar's fact in the bar's words. None
   * (an older daemon, a read before the bar has it): 'Working on "X"'.
   */
  workingWhat?: string | null;
  /** The project's folder (its workspace, or the linked folder or repository checkout). */
  folder: string | null;
  /**
   * d1109-onerepo-join (OJ-06): the project was closed into another by Make one project: its
   * sentence ('Joined into "Site" on 9 Nov.') with Open it, before every other rule (nothing of
   * it runs; its sessions, changes and costs stay readable).
   */
  joinedInto?: { text: string; projectId: string } | null;
  /**
   * d1109-run-visible (V-3): what waits to start for the project, said on its line after the
   * working rule: the person's own session waiting to go on after its credential wait (the
   * wait's words, "Waiting until 15:40 (your subscription's limit)"; a refusal's with where a new
   * key is saved), a Start kept for the reset ("Starts at 15:40 (your subscription's limit)"),
   * a hands-off start quiet hours hold, a person start waiting behind another project's session.
   */
  startsWait?: StartsWait | null;
}

/** What waits to start for a project (`ProjectStatusInput.startsWait`). */
export type StartsWait =
  | { kind: "continuation"; head: string; save?: { label: string; to: string } | null }
  | { kind: "kept_start"; head: string }
  /** w8f-start-money (W8e-left-9): a kept start the month's cap refused at its time. */
  | { kind: "missed"; head: string }
  | { kind: "held" }
  /**
   * l4-cred-screens (L4a-left-4): `goesOn`, the person's own session that waited for its
   * credential goes on after the other project's session ("Goes on after ..."), not a new start.
   */
  | { kind: "queued"; behind: string; goesOn?: boolean };

/** Cancel on a wait that goes on or starts by itself (POST /projects/:id/continuation/cancel). */
const CANCEL_WAIT = { kind: "cancel", label: "Cancel", to: null } as const;
/** l4-starts-sessions (L4-money-209): Cancel on a person's start that waits in line. */
export const QUEUED_CANCEL_EXPLAIN =
  "Cancel: it does not start after that session; its tasks wait for your Start.";

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The plural of a card word that is not its word with an "s" (W15-77). */
const CARD_WORD_PLURALS: Readonly<Record<string, string>> = {
  "change to confirm": "changes to confirm",
};

/** What a card asks of the person, in a word the status line counts (L-13a). */
function cardWord(card: { change_card?: unknown }): string {
  const cc = card.change_card as { key?: unknown; command?: unknown } | null | undefined;
  const key = cc?.key;
  // W15-77: a change waiting for a yes (the registry's card: a command, no card key) is a
  // change to confirm; it read "1 question" (live check 2, an undo left on Changes).
  if (typeof cc?.command === "string" && cc.command && key === undefined)
    return "change to confirm";
  // l4-selftasks-112 (b): the agent's suggested changes to the tasks are a suggestion (live
  // check 4: "Waiting for you: 1 question" when it was the only card).
  if (key === TASK_PROPOSAL_KEY) return "suggestion";
  switch (cardKindOf(card)) {
    case "signoff":
      return "sign-off";
    case "budget":
      return "paused task";
    case "questions":
      return typeof key === "string" && key.startsWith("merge:") ? "pull request" : "question";
    default:
      return "decision";
  }
}

function docsPrWords(docsPrs: number): { docsWith: string; docsAlone: string } {
  return {
    docsWith: docsPrs === 1 ? "the docs one" : `the ${docsPrs} docs ones`,
    docsAlone: docsPrs === 1 ? "the docs pull request" : `${docsPrs} docs pull requests`,
  };
}

/**
 * What waits for the person's Merge, tasks' and docs pull requests in one clause: "1 pull request
 * and the docs one wait for you to merge"; empty when nothing does (the header, the Inbox).
 */
export function mergeWaitsWords(taskPrs: number, docsPrs: number): string {
  const { docsWith, docsAlone } = docsPrWords(docsPrs);
  if (taskPrs && docsPrs)
    return `${plural(taskPrs, "pull request")} and ${docsWith} wait for you to merge`;
  if (taskPrs)
    return `${plural(taskPrs, "pull request waits", "pull requests wait")} for you to merge`;
  return docsPrs ? `${docsAlone} ${docsPrs === 1 ? "waits" : "wait"} for you to merge` : "";
}

/**
 * "2 questions", "1 sign-off and 1 paused task", "2 decisions, 1 question and 1 paused task",
 * "2 decisions, 1 question, 1 sign-off and 2 more" (L-13a: before, every card was counted as a
 * question, a sign-off and a budget card too); the kinds in the order of their oldest card, up
 * to three named (design §5.5; the review of polish-words: a third kind read "and 1 more").
 */
function cardKindsWords(cards: readonly { change_card?: unknown }[]): string {
  const counts = new Map<string, number>();
  for (const c of cards) {
    const w = cardWord(c);
    counts.set(w, (counts.get(w) ?? 0) + 1);
  }
  const parts = [...counts.entries()].map(([w, n]) => plural(n, w, CARD_WORD_PLURALS[w]));
  if (parts.length <= 1) return parts.join("");
  if (parts.length <= 3) return `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`;
  const rest = [...counts.values()].slice(3).reduce((a, b) => a + b, 0);
  return `${parts.slice(0, 3).join(", ")} and ${rest} more`;
}

/** Status sentence length (design §5 rule 1). */
const STATUS_MAX = 80;

/**
 * The run indicator's `what` as a status sentence with the count after it: its first letter up
 * ('The coder works on "Create index.html" (0 of 7 done)'); a quoted title too long for the
 * line is shortened at a word inside its quotes, so the count and the closing quote stay.
 */
function withProgress(what: string, progress: string): string {
  const head = `${what.charAt(0).toUpperCase()}${what.slice(1)}`;
  if (head.length + progress.length <= STATUS_MAX) return `${head}${progress}`;
  const quoted = /"([^"]+)"/.exec(head);
  if (quoted?.[1]) {
    const room = STATUS_MAX - progress.length - (head.length - quoted[1].length);
    if (room >= 12)
      return `${head.replace(quoted[0], `"${shortTitle(quoted[1], room)}"`)}${progress}`;
  }
  return `${fitStatus(head.slice(0, STATUS_MAX - progress.length))}${progress}`;
}

/** A status sentence within `STATUS_MAX`, cut at a word (a long project or task name). */
function fitStatus(text: string): string {
  if (text.length <= STATUS_MAX) return text;
  const cut = text.slice(0, STATUS_MAX - 1);
  const space = cut.lastIndexOf(" ");
  return `${(space > STATUS_MAX / 2 ? cut.slice(0, space) : cut).trimEnd()}…`;
}
const PLAN_FAILED = "Planning failed";
/** Connect Claude: the setup assistant, as the header's no-key bar opens it (design §3.1). */
const CONNECT_CLAUDE = { kind: "link", label: "Connect Claude", to: "/setup" } as const;

/**
 * The intake's reasons (`intakeFailureWords`, `INTAKE_NEEDS_A_MODEL`, the lost "Change the
 * plan" draft) as a few words after "Planning failed: " (design §2 item 5, §5.1: the sentence
 * stays within 80 characters; the project page's plan banner keeps the reason in full).
 * `noModel` marks the reasons that are a missing Claude credential.
 */
const PLAN_FAILURE_SHORT: readonly { match: RegExp; short: string; noModel?: true }[] = [
  {
    match: /needs a Claude key or subscription|No Claude key or subscription|No Claude credential/i,
    short: "Claude is not connected",
    noModel: true,
  },
  { match: /^Claude did not answer/i, short: "Claude did not answer" },
  { match: /^Claude was busy/i, short: "Claude was busy" },
  { match: /^Claude could not be reached/i, short: "Claude could not be reached" },
  {
    match: /took longer than its time limit|did not finish the plan in time/i,
    short: "it took too long",
  },
  { match: /used up the budget/i, short: "it used up its budget" },
  { match: /used all the steps/i, short: "it ran out of steps" },
  { match: /was stopped before it finished/i, short: "it was stopped" },
  // The intake's reader words (fix/intake-live): a reply that is no plan, or a plan without a part.
  {
    match: /^Claude's plan could not be read|^Claude's answer had no plan/i,
    short: "Claude's answer was not a plan",
  },
  { match: /^Claude's plan was missing/i, short: "Claude's plan was incomplete" },
  { match: /Forerunner closed before it was done/i, short: "Forerunner closed before it was done" },
];

/**
 * "Planning failed: <a few words>" with the button that unblocks it: Connect Claude while no
 * credential is in force (the retry route refuses then), otherwise Try again (the intake's
 * retry, `POST /projects/:id/intake/retry`). A reason nobody worded is its first sentence, cut
 * at a word.
 */
function planFailedLine(
  error: string | null | undefined,
  hasModel: boolean | null | undefined,
): ProjectStatusLine {
  // "The run failed: " is how a task run's reason starts; here "Planning failed" says it.
  const said = (error ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^The run failed:\s*/i, "");
  const known = said ? PLAN_FAILURE_SHORT.find((r) => r.match.test(said)) : undefined;
  let reason: string;
  if (known?.noModel) reason = hasModel === true ? "Claude was not connected" : known.short;
  else if (known) reason = known.short;
  else if (hasModel === false) reason = "Claude is not connected";
  else {
    const first = (said.split(/(?<=[.!?])\s/)[0] ?? "").replace(/[.!?…]+$/, "");
    const room = STATUS_MAX - PLAN_FAILED.length - 2;
    reason = first.length > room ? `${first.slice(0, room - 1).replace(/\s+\S*$/, "")}…` : first;
  }
  return {
    kind: "planning_failed",
    text: reason ? `${PLAN_FAILED}: ${reason}` : PLAN_FAILED,
    action:
      hasModel === false ? { ...CONNECT_CLAUDE } : { kind: "retry", label: "Try again", to: null },
  };
}

/**
 * w8i-words-nc (W8h-wr7-ghwaitline): the project's line when every task left could not begin
 * because GitHub did not answer: "1 task runs at your next Start once GitHub answers", true while
 * GitHub is away and after it answers again (the task's row says the same, `GITHUB_WAIT_DETAIL`).
 */
export function githubWaitStatus(count: number): string {
  return count === 1
    ? "1 task runs at your next Start once GitHub answers"
    : `${count} tasks run at your next Start once GitHub answers`;
}

/** "3 of 7 done": tasks not cancelled, and the ones done. */
export function progressOf(tasks: readonly Pick<TaskRow, "status">[]): {
  done: number;
  total: number;
} {
  const counted = tasks.filter((t) => t.status !== "cancelled");
  return { done: counted.filter((t) => t.status === "done").length, total: counted.length };
}

export function projectStatusLine(input: ProjectStatusInput): ProjectStatusLine {
  const tasksTab = `/projects/${encodeURIComponent(input.projectId)}/tasks`;
  const { done, total } = progressOf(input.tasks);
  const byId = new Map(input.tasks.map((t) => [t.id, t]));
  const keyOf = (t: { id: string }) => input.displays.get(t.id)?.key;

  // OJ-06: a project closed into another reads where its work is, with Open it.
  if (input.joinedInto)
    return {
      kind: "joined",
      text: input.joinedInto.text,
      action: {
        kind: "link",
        label: "Open it",
        to: `/projects/${encodeURIComponent(input.joinedInto.projectId)}/summary`,
      },
    };

  // 1. What needs the person first (design §5 rule 2). The Docker card asks nothing of a task:
  // it is "Waiting for Docker" below.
  if (input.plan === "pending")
    return {
      kind: "waiting",
      text: "Waiting for you: approve the plan",
      action: { kind: "link", label: "Open", to: "/inbox" },
    };
  const asking = input.cards.filter((c) => holdsTask(c));
  if (asking.length > 0) {
    const only = asking.length === 1 ? asking[0] : undefined;
    const task = only?.task_id ? byId.get(only.task_id) : undefined;
    // W8b-left-21 (L4i-left-29): a task paused at a limit no answer lifts (the project's budget,
    // this month's cap, the share): the header says the limit and what changes it with Open
    // Settings, as the Start dialog does (`heldBlocker`); before, "Waiting for you" with Answer
    // led to a card whose only option was Cancel task. The hold follows the card's own words.
    const hold = only ? outerLimitHold(only.change_card as JsonObject | null, () => null) : null;
    if (task && hold) {
      // fixup-w8-github-feed (design §5 rule 1): one sentence of at most 80 characters, the
      // title fitted to the room left ('Waiting for you: raise the project's budget for "X"').
      const raise = hold.raise.replace(/ in Settings$/, "").replace(/^R/, "r");
      const head = `Waiting for you: ${raise} for `;
      const room = Math.max(12, STATUS_MAX - head.length - 2);
      return {
        kind: "waiting",
        text: fitStatus(`${head}"${shortTitle(task.title, room)}"`),
        action: { kind: "link", label: "Open Settings", to: hold.to },
      };
    }
    // later #55: Answer opens the oldest card, as Home's Needs you rows do (`/inbox#card-<id>`).
    const oldest = asking[0];
    return {
      kind: "waiting",
      text: task
        ? `Waiting for you: "${shortTitle(task.title)}"`
        : `Waiting for you: ${cardKindsWords(asking)}`,
      action: {
        kind: "link",
        label: "Answer",
        to: oldest ? `/inbox#card-${encodeURIComponent(oldest.id)}` : "/inbox",
      },
    };
  }

  // d1109-cred-screens (CS-5): the tasks wait for the person's answer on the one ask card ("Use
  // your API key until 15:40?"): what needs the person comes first, with Answer opening it.
  const asked = input.credentialWait?.ask
    ? input.tasks.filter(
        (t) =>
          keyOf(t) === "claude" && input.displays.get(t.id)?.label === input.credentialWait?.label,
      )
    : [];
  if (asked.length > 0 && input.credentialWait?.line)
    return {
      kind: "waiting",
      text: input.credentialWait.line,
      action: input.credentialWait.save
        ? { kind: "link", label: input.credentialWait.save.label, to: input.credentialWait.save.to }
        : { kind: "link", label: "Answer", to: "/inbox" },
    };

  // 2. A session works on it now: the bar's words with the count (L4-money-208; live check 4
  // read 'Working on "X"' beside the bar's 'the coder works on "X"').
  if (input.inCloud) return { kind: "working", text: fitStatus(input.inCloud), action: null };
  if (input.working) {
    const progress = total > 0 ? ` (${done} of ${total} done)` : "";
    const what = input.workingWhat?.trim();
    return {
      kind: "working",
      text: what
        ? withProgress(what, progress)
        : input.working.taskTitle
          ? `Working on "${shortTitle(input.working.taskTitle)}"${progress}`
          : `Working${progress}`,
      action: {
        kind: "link",
        // w8h-own-devices-rest: a session whose computer was not seen lately is not said to run.
        label: input.working.elsewhere === "gone" ? "Open the session" : "Open running session",
        to: `/sessions/${encodeURIComponent(input.working.sessionId)}`,
      },
    };
  }

  // 2b. What waits to start (d1109-run-visible V-3; D6, the owner: "the user clearly states when a
  // session will run"): the person's own session going on, a kept Start, a held hands-off start
  // or a person start behind another project's session, each said with when, Cancel where it
  // starts by itself.
  const sw = input.startsWait;
  if (sw?.kind === "continuation")
    return {
      // A refusal needs the person (a new key); a limit needs nothing but time.
      kind: sw.save ? "waiting" : "paused",
      text: fitStatus(`${sw.head}, then it goes on`),
      // l4-starts-sessions (L4-money-208, D8: one place per fact): the run indicator's entry
      // (the bar on every page, Working now) carries the wait's Cancel with its explanation;
      // the line keeps the fact only (live check 4 showed one wait three times, three Cancels).
      action: sw.save ? { kind: "link", label: sw.save.label, to: sw.save.to } : null,
    };
  if (sw?.kind === "kept_start")
    return { kind: "paused", text: fitStatus(sw.head), action: { ...CANCEL_WAIT } };
  if (sw?.kind === "queued")
    return {
      kind: "paused",
      text: fitStatus(
        `${sw.goesOn ? "Goes on" : "Starts"} after the session on "${shortTitle(sw.behind, 40)}"`,
      ),
      // l4-starts-sessions (L4-money-209): the start that waits in line is the person's own;
      // Cancel drops it (the bar names it only as ' · then <project>').
      action: { ...CANCEL_WAIT, explain: QUEUED_CANCEL_EXPLAIN },
    };
  if (sw?.kind === "held")
    return { kind: "paused", text: "Starts after your quiet hours", action: null };

  // 3. Stuck: a task that failed or was cancelled holds others back; or Docker is not ready.
  const stuck = input.tasks.filter((t) => keyOf(t) === "stuck");
  if (stuck.length > 0) {
    const holderId = input.displays.get(stuck[0]?.id ?? "")?.blocker?.taskId ?? null;
    const holder = holderId ? byId.get(holderId) : undefined;
    const behind = holderId
      ? stuck.filter((t) => t.depends_on.includes(holderId)).length
      : stuck.length;
    const what = holder
      ? `"${shortTitle(holder.title)}" ${holder.status === "cancelled" ? "was cancelled" : "failed"}`
      : "a task it waits for is gone";
    return {
      kind: "stuck",
      text: `Stuck: ${what}; ${plural(behind, "task waits", "tasks wait")} on it`,
      action: { kind: "link", label: "Open Tasks", to: tasksTab },
    };
  }
  const docker = input.tasks.filter((t) => keyOf(t) === "docker");
  if (docker.length > 0)
    return {
      kind: "docker",
      text: `Waiting for Docker: ${plural(docker.length, "task")}`,
      action: { kind: "link", label: "Set up Docker", to: "/settings#sandbox" },
    };
  // U-078: the tasks wait for a Claude credential, as their rows say: a refused one needs the
  // person (Save a new key), a limit needs nothing (they start by themselves at its reset).
  // Before, the line fell through to "0 of 2 done [Open Tasks]".
  const head = input.credentialWait?.line;
  const credential = head
    ? input.tasks.filter(
        (t) =>
          keyOf(t) === "claude" && input.displays.get(t.id)?.label === input.credentialWait?.label,
      )
    : [];
  if (head && credential.length > 0) {
    const save = input.credentialWait?.save ?? null;
    return {
      kind: save ? "waiting" : "paused",
      text: `${head}: ${plural(credential.length, "task")}`,
      action: save ? { kind: "link", label: save.label, to: save.to } : null,
    };
  }

  // w8g-start-money (W8f-left-26): a kept start the month's cap refused at its time, after Stuck,
  // Docker and a credential's wait (one place per fact: the missed fact stays first in Next),
  // with what to do and Open Settings (design section 5 rule 8). Before, it outranked them all
  // with no action.
  if (sw?.kind === "missed")
    return {
      kind: "paused",
      text: fitStatus(sw.head),
      action: { kind: "link", label: "Open Settings", to: "/settings" },
    };

  // R0-16 (U-116, spec I.5): past 80% of this month's cap or the project's budget no session
  // starts a new task: the line says what the ready tasks wait for, with Open Settings, as their
  // rows do. Before, it read "Ready: 1 task waits for your Start" while a Start ran nothing.
  const capped = input.tasks.filter((t) => keyOf(t) === "cap");
  if (capped[0]) {
    const shown = input.displays.get(capped[0].id);
    const limit = (shown?.label ?? "").replace(/^Waits: /, "");
    return {
      kind: "paused",
      text: fitStatus(
        `${plural(capped.length, "task waits", "tasks wait")}${limit ? `: ${limit}` : ""}`,
      ),
      action: { kind: "link", label: "Open Settings", to: shown?.blocker?.settings ?? "/settings" },
    };
  }

  // 4. Work that can run now. Continue opens the Start dialog, so the line offers it only when
  // the dialog would start (`start-blocked.ts`): without Claude it is Connect Claude, and with
  // Stop all on the header's stopped bar has Allow sessions again (design §5 rule 4: true now;
  // later #62, #49: before, "Ready to continue [Continue]" led to a disabled Start).
  const readyAll = input.tasks.filter((t) => keyOf(t) === "ready");
  // fixup-w8-feed-tail (W8d-left-9): a ready task another Forerunner's fresh line holds waits
  // while it works on it; a Start would skip it, so it is not among those that wait for one.
  const heldBy = input.heldByOthers ?? new Map<string, string>();
  const ready = readyAll.filter((t) => !heldBy.has(t.id));
  if (ready.length === 0 && readyAll.length > 0) {
    // fixup-w8f-feed-tail (W8e-left-60's sibling): the person's other computer is named so.
    const logins = [
      ...new Set(readyAll.map((t) => holderOf(heldBy.get(t.id) ?? "", input.heldWhy?.get(t.id)))),
    ];
    // w8f-feed-nc (W8e-left-6, -43): a task held for another Forerunner's pull request waits
    // for that pull request, not while that Forerunner works.
    const why = readyAll.map((t) => input.heldWhy?.get(t.id)).filter((h): h is HeldByOther => !!h);
    // w8h-github-work-rest (W8f-left-2): every one of them is done in another Forerunner's merged
    // pull request: no Start runs them; the line says what the person does.
    if (why.length === readyAll.length && why.every((h) => h.why === "same_work_merged")) {
      const prs = [...new Set(why.map((h) => h.number))];
      const one = readyAll.length === 1;
      return {
        kind: "ready",
        text: fitStatus(
          logins.length === 1 && prs.length === 1
            ? `${plural(readyAll.length, "task")} ${one ? "is" : "are"} done ${doneThereWords({ ...(why[0] as HeldByOther), number: prs[0] ?? 0 })}: mark ${one ? "it" : "them"} done`
            : `${plural(readyAll.length, "task")} ${one ? "is" : "are"} done ${prs.every(Boolean) ? "in merged pull requests" : "on another computer"}: mark ${one ? "it" : "them"} done`,
        ),
        action: null,
      };
    }
    if (why.length === readyAll.length && why.some((h) => h.why !== "working")) {
      const prs = [...new Set(why.map((h) => h.number))];
      const waits = plural(readyAll.length, "task waits", "tasks wait");
      // w8f-feed-tail (W8g-ghw2-lapsed): a kept wait while GitHub cannot be read has no login
      // and no number: "another Forerunner's pull request", as Next says it.
      const unnamed = why.some((h) => !h.login || h.number === undefined);
      return {
        kind: "ready",
        text: fitStatus(
          unnamed && why.every((h) => h.why !== "working")
            ? readyAll.length === 1
              ? `Ready: ${waits} for another Forerunner's pull request`
              : `Ready: ${waits} for other Forerunners' pull requests`
            : logins.length === 1 && prs.length === 1 && why.every((h) => h.why !== "working")
              ? `Ready: ${waits} for ${logins[0]}'s pull request #${prs[0]}`
              : `Ready: ${waits} for ${logins.length === 1 && logins[0] ? holderForerunner(logins[0]) : "other Forerunners"}`,
        ),
        action: null,
      };
    }
    if (why.length === readyAll.length && why.some((h) => h.planned)) {
      const by = logins.length === 1 ? holderForerunner(logins[0] ?? "") : "other Forerunners";
      const left = plural(readyAll.length, "task is left", "tasks are left");
      return {
        ...{ kind: "ready", action: null },
        text: fitStatus(`Ready: ${left} to ${by}, planned there first`),
      };
    }
    const who =
      logins.length === 1 ? `${holderForerunner(logins[0] ?? "")} works` : "other Forerunners work";
    return {
      kind: "ready",
      text: fitStatus(
        `Ready: ${plural(readyAll.length, "task waits", "tasks wait")} while ${who} on ${readyAll.length === 1 ? "it" : "them"}`,
      ),
      action: null,
    };
  }
  if (ready.length > 0) {
    const n = plural(ready.length, "task");
    if (input.hasModel === false)
      return {
        kind: "ready",
        text: `Ready: ${n}. Claude is not connected.`,
        action: { ...CONNECT_CLAUDE },
      };
    if (input.stopped === true)
      return { kind: "ready", text: `Ready: ${n}. Sessions are stopped.`, action: null };
    // W15-67: the only credential rests (or was refused), so nothing runs before its reset (or
    // a new key): the line names the wait and its time. Continue stays where Start still keeps
    // the wait (`startable`); a refusal links to where a new one is saved; a kept wait starts
    // by itself. Before: "Ready to continue: 1 task ready" said nothing of the wait.
    const wait = input.credentialWaitNow;
    // S-10: the person's Start is kept for the reset: the line says when it starts.
    if (wait?.startsAt) return { kind: "ready", text: `${wait.startsAt}: ${n}`, action: null };
    // l4-cred-screens (L4-creds-26): "Ready: 2 tasks; your subscription is at its limit until
    // 02:51; Start asks first"; past the length, the ask and its time alone.
    if (wait?.askFirst) {
      const full = `Ready: ${n}; ${wait.askFirst}; Start asks first`;
      const until = /until (.+)$/.exec(wait.askFirst)?.[1] ?? "";
      return {
        kind: "ready",
        text:
          full.length <= STATUS_MAX
            ? full
            : fitStatus(`Ready: ${n}; Start asks about your API key until ${until}`),
        action: { kind: "start", label: "Continue", to: null },
      };
    }
    if (wait)
      return {
        kind: "ready",
        text: `Ready: ${n}; ${waitHeadWords(wait.text)}`,
        action: wait.startable
          ? { kind: "start", label: "Continue", to: null }
          : wait.save
            ? { kind: "link", label: wait.save.label, to: wait.save.to }
            : null,
      };
    // d1109-run-visible (V-3, rewording w15-words' "Ready to continue: 3 tasks ready"): only the
    // person's Start starts work (D6), so the line says what the work waits for.
    return {
      kind: "ready",
      text: `Ready: ${plural(ready.length, "task waits", "tasks wait")} for your Start`,
      action: { kind: "start", label: "Continue", to: null },
    };
  }
  // w8h-words-redo (W8h-ghwd-allwait): nothing can run because tasks could not begin while GitHub
  // did not answer: the line says what they wait for, as their rows do ("Waiting for GitHub"),
  // with Open Tasks. Before: "0 of 2 done" with no word of GitHub.
  // w8i-words-nc (W8h-wr7-ghwaitline, never cut): in words that stay true once GitHub answers
  // again, as the header's kept pull requests do (W8h-wf6-headeropens): they run at the person's
  // next Start, never by themselves. Before: "Waiting for GitHub: 1 task" until the next Start,
  // also after GitHub answered.
  const github = input.tasks.filter((t) => keyOf(t) === "github");
  if (github.length > 0)
    return {
      kind: "waiting",
      text: githubWaitStatus(github.length),
      action: { kind: "link", label: "Open Tasks", to: tasksTab },
    };

  // 5. The plan from the brief.
  if (input.plan === "drafting" && total === 0)
    return { kind: "planning", text: "Drafting the plan…", action: null };
  if (input.plan === "failed" && total === 0)
    return planFailedLine(input.planError, input.hasModel);
  // U-078: planning waits for a Claude credential (a refusal or a limit), and is drafted by
  // itself once one serves; a refusal links to where a new one is saved.
  if (input.plan === "waiting" && total === 0) {
    const save = input.planWait?.save ?? null;
    return {
      kind: save ? "waiting" : "planning",
      text: input.planWait?.short ?? "Planning waits for a Claude credential",
      action: save ? { kind: "link", label: save.label, to: save.to } : null,
    };
  }
  // Design §3.3: "You rejected the plan. Nothing from it was written. [Draft a new plan]" (U-107:
  // the standard docs a first plan's rejection adds are not from it).
  if (input.plan === "rejected" && total === 0)
    return {
      kind: "planning_failed",
      text: "You rejected the plan. Nothing from it was written.",
      action:
        input.hasModel === false
          ? { ...CONNECT_CLAUDE }
          : { kind: "retry", label: "Draft a new plan", to: null },
    };

  // 6. Done. The folder's path stays on the Overview and in Files (later #53: with the project's
  // id in it, it pushed Start session onto a second line); a repository project says what
  // waits for the person's Merge (C-58), and how many were taken out (the owner question's
  // recommendation (b), built meanwhile: taken-out tasks still count as done).
  if (total > 0 && done === total) {
    const labels = input.tasks.map((t) => input.displays.get(t.id)?.label ?? "");
    // w8i-redo-minor-a (W8h-wr7-doneline): a take-out whose pull request waits for the person's
    // Merge ("Taken out in #9 (waiting for you to merge)") is counted with the pull requests that
    // wait for Merge, as the Overview lists it; only one that is merged counts as taken out.
    // Before, it counted as taken out and nothing waited, by the line.
    const takenOut = labels.filter(
      (l) => l === TAKEN_OUT_LABEL || /^Taken out in #\d+$/.test(l),
    ).length;
    const takeOutPrs = labels.filter((l) =>
      /^(Taken out|Being put back) in #\d+ \(/.test(l),
    ).length;
    // W8a-left-8: one rule for the header and the Overview's group: the task pull requests and
    // the docs pull requests that wait for the person's Merge (before: tasks only, so the header
    // said 5 while the group listed 6 with the plan's docs pull request).
    // w8h-words-redo (W8h-wf6-prcount, never cut): the task pull requests are counted and the
    // docs ones said apart, so the header counts what the Last result counts ("Left 1 reviewed
    // pull request for you to merge"). Before: "Done: all 1 task. 2 pull requests wait for you to
    // merge." beside it, the docs pull request in the 2 and nowhere named. w8i-redo-minor-a
    // (W8h-wr7-gistscope): the Last result's count is the session's ("This session left 1 ..."),
    // so a project whose earlier sessions left more reads both counts as what they are.
    const taskPrs = labels.filter((l) => l === WAITING_FOR_YOUR_MERGE).length + takeOutPrs;
    const docsPrs = input.docsWaiting ?? 0;
    // W15B-12: accepted work that waits on the person in another way (its folder, a conflict, a
    // closed pull request, one that could not be rebuilt, a failed check) counts too, said as
    // needing the person on the Overview, never as waiting to be merged. Before: "Done: all 2
    // tasks." while #3 waited for a commit in its folder.
    const needYou = labels.filter(needsYouAfterAccept).length;
    // w8f-words-fake (W8h-ghwd-header, never cut): accepted work whose pull request has not
    // opened yet (kept here until GitHub answers, or on the person's other computer) is never
    // counted as waiting to be merged; the same line says when it opens. Before, the header said
    // "Done: all 2 tasks. 1 pull request waits for you to merge." and nothing of the other.
    const opensHere = labels.filter((l) => l === PR_WAITS_LABEL).length;
    const opensThere = labels.filter((l) => l === PR_WAITS_THERE_LABEL).length;
    // live-early fixup 3 (W8j-stf-sourcewords): those GitHub's rate limit refused open once it
    // lifts (its row and Next say when), never "once GitHub answers".
    const opensAfterLimit = labels.filter((l) => l === PR_LIMIT_LABEL).length;
    // w8i-redo-minor-a (W8h-wr7-doneline, design section 5 rule 3): every count with its noun.
    // Before, after a pull-request count: "..., and 1 opens ...", "..., and 2 need you ...".
    const opens = (n: number, where: string) =>
      n ? `${plural(n, "pull request opens", "pull requests open")} ${where}` : "";
    // fixup-w8h-words-redo (W8h-wf6-prcount, review blocking): the tasks' and the docs pull
    // requests in one clause, so the plain line stays within 80 characters (design §5 rule 1):
    // "1 pull request and the docs one wait for you to merge"; alone, "The docs pull request
    // waits for you to merge." Before: "1 pull request waits for you to merge, and the docs pull
    // request too." (87 characters with its head).
    const { docsWith, docsAlone } = docsPrWords(docsPrs);
    const waits = mergeWaitsWords(taskPrs, docsPrs);
    const others = needYou
      ? `${plural(needYou, "task needs", "tasks need")} you on the Overview`
      : "";
    // w8h-words-redo (W8h-wf6-headeropens, never cut): the same words as Next and the drawer.
    // Once GitHub answers, the kept pull request opens only at the person's next Start; before,
    // "1 opens once GitHub answers" copied the row label and promised it would open by itself.
    const unopened = [
      opens(opensHere, "at your next Start once GitHub answers"),
      opens(opensAfterLimit, "at your next Start once GitHub's limit lifts"),
      opens(opensThere, "on your other computer"),
    ].filter(Boolean);
    const parts = [waits, others, ...unopened].filter(Boolean);
    const joined = parts.length
      ? parts.length > 1
        ? `${parts.slice(0, -1).join(", ")}, and ${parts.at(-1)}`
        : (parts[0] ?? "")
      : "";
    const sentence = (s: string) => (s ? ` ${s.charAt(0).toUpperCase()}${s.slice(1)}.` : "");
    const merges = sentence(joined);
    // w8i-redo-minor-a (W8h-wr7-doneline, design section 5 rule 1): a line that would pass 80
    // characters says one count sentence, every pull request and every task that waits for the
    // person; the Overview names each. Before: up to about 140 characters ("Done: all 2 tasks. 1
    // pull request and the docs one wait for you to merge, and 1 opens at your next Start once
    // GitHub answers.").
    // w8j-start-truth (W8i-ma-donecount, never cut: a count that is not true): the count
    // sentence counts only what waits for the person, the pull requests the Overview lists under
    // "Waiting for you to merge" and the tasks that need them there; a pull request that has not
    // opened yet waits for no one and is said apart ("1 pull request opens later") while the line
    // has room, else left to the Overview's Next, which says when it opens. Before: "Done: all 4
    // tasks. 4 pull requests wait for you on the Overview." beside a group that listed 3.
    // w8j-plain-words (W8j-st-docsform): the docs pull requests are said apart here too, in the
    // full form's words ("1 pull request and the docs one wait for you; ..."). Before, this short
    // form folded them into the count ("2 pull requests wait for you; 1 pull request opens
    // later.") while the full form beside a GitHub that had opened everything said "1 pull
    // request and the docs one wait for you to merge.": one fact, two forms.
    const waitPrs = taskPrs + docsPrs;
    const unopenedAll = opensHere + opensThere + opensAfterLimit;
    const counts = [
      taskPrs ? plural(taskPrs, "pull request") : "",
      docsPrs ? (taskPrs ? docsWith : docsAlone) : "",
      needYou ? plural(needYou, "task") : "",
    ].filter(Boolean);
    const one = counts.length === 1 && waitPrs + needYou === 1;
    const countsSaid =
      counts.length > 1
        ? `${counts.slice(0, -1).join(", ")} and ${counts.at(-1)}`
        : counts.join("");
    const waitFor = (where: string) =>
      counts.length ? `${countsSaid} ${one ? "waits" : "wait"} for you${where}` : "";
    const later = unopenedAll
      ? `${plural(unopenedAll, "pull request opens", "pull requests open")} later`
      : "";
    const shorts = (
      later
        ? counts.length
          ? [
              `${waitFor(" on the Overview")}; ${later}`,
              `${waitFor("")}; ${later}`,
              waitFor(" on the Overview"),
              waitFor(""),
            ]
          : [`${later}; the Overview says when`, later]
        : [waitFor(" on the Overview"), waitFor("")]
    ).map(sentence);
    const head = `Done: ${total === 1 ? "" : "all "}${plural(total, "task")}`;
    const taken = takenOut ? `; ${takenOut} taken out` : "";
    // fixup-w8h-words-redo: the taken-out count (the person's own Take this work out, said on
    // each such task's row) is said while the line has room; what waits for the person stays.
    const text =
      [
        `${head}${taken}.${merges}`,
        `${head}.${merges}`,
        ...shorts.flatMap((short) => [`${head}${taken}.${short}`, `${head}.${short}`]),
      ].find((t) => t.length <= STATUS_MAX) ?? `${head}.${shorts.at(-1) ?? ""}`;
    return {
      kind: "done",
      text,
      action: merges
        ? {
            kind: "link",
            label: "Open Overview",
            to: `/projects/${encodeURIComponent(input.projectId)}`,
          }
        : input.folder
          ? {
              kind: "link",
              label: "Open your files",
              to: `/projects/${encodeURIComponent(input.projectId)}/files`,
            }
          : null,
    };
  }

  if (total === 0)
    return {
      kind: "empty",
      text: "No tasks yet",
      action: { kind: "link", label: "Open Tasks", to: tasksTab },
    };
  // What is left cannot run by itself: drafts, tasks paused, or tasks waiting on those.
  const paused = input.tasks.filter((t) => keyOf(t) === "paused");
  if (paused[0])
    return {
      kind: "paused",
      text: `Paused: "${shortTitle(paused[0].title)}"${paused.length > 1 ? ` and ${paused.length - 1} more` : ""}`,
      action: { kind: "link", label: "Open Tasks", to: tasksTab },
    };
  const drafts = input.tasks.filter((t) => keyOf(t) === "draft").length;
  if (drafts > 0)
    return {
      kind: "paused",
      text: `${done} of ${total} done; ${plural(drafts, "draft")} to make ready`,
      action: { kind: "link", label: "Open Tasks", to: tasksTab },
    };
  return {
    kind: "paused",
    text: `${done} of ${total} done`,
    action: { kind: "link", label: "Open Tasks", to: tasksTab },
  };
}

/** How many lines the Overview's "Next" shows (design §3.4: max 3 lines). */
export const NEXT_LINES = 3;
const NEXT_RANK: Record<TaskDisplay["key"], number> = {
  running: 0,
  review: 1,
  ready: 2,
  answer: 3,
  waiting: 4,
  stuck: 5,
  docker: 6,
  paused: 7,
  failed: 8,
  draft: 9,
  done: 10,
  cancelled: 11,
  // w8g-github-work (W8f-left-4): with the ready ones, as Next said it before the key existed.
  held: 2,
  // w8h-github-words (W8g-ghw2-filter): where it was as "waiting", before the key existed.
  github: 4,
  // w8f-words-fake (W8h-od3-taskrunning): where it was as "running", before the key existed.
  gone: 0,
  // w8f-words-fake (W8h-ghwd-credfilter): where it was as "waiting", before the key existed.
  claude: 4,
  // R0-16 (U-116): with the ready ones, as Next said it before the key existed.
  cap: 2,
};

/**
 * Next's line for accepted work whose pull request waits: for GitHub to answer, or (live-early
 * fixup 3) for GitHub's limit to lift (`lifts`, the phrase of its reason); here, or on the
 * person's other computer (`there`).
 */
function prWaitsNextLine(title: string, there: boolean, lifts: string | null): string {
  if (lifts) return there ? prLimitThereNext(title, lifts) : prLimitNext(title, lifts);
  return there ? prWaitsThereNext(title) : prWaitsNext(title);
}

/**
 * Design §3.4 "Next", computed when shown (§5 rule 4): the open tasks (given in run order) with
 * their status in words, what runs now first, then what can run, then what waits; at most three
 * lines, then "and N more".
 */
export function overviewNext(
  items: readonly {
    /**
     * w8g-github-work (W8f-left-1): with its reason and pull request, so a task that waits for
     * GitHub (it could not begin, or its accepted work's pull request waits) is said in Next.
     */
    task: Pick<TaskRow, "title" | "status"> & Partial<Pick<TaskRow, "reason" | "pr_url">>;
    display: TaskDisplay;
    /** W8d-left-9: the login of the Forerunner whose fresh line holds this ready task. */
    heldBy?: string | null;
    /** W8e-left-6, -43: why it is held, when it waits for another Forerunner's pull request. */
    heldWhy?: HeldByOther | null;
  }[],
): string[] {
  // W8f-left-1: an accepted task whose pull request waits for GitHub is still open work.
  // live-early fixup 3: or for GitHub's limit to lift (`keptForPullRequest`).
  const prWaits = (task: (typeof items)[number]["task"]) =>
    task.status === "done" && keptForPullRequest(task.reason) !== null;
  const open = items
    .filter(({ task }) => (task.status !== "done" || prWaits(task)) && task.status !== "cancelled")
    .sort((a, b) => NEXT_RANK[a.display.key] - NEXT_RANK[b.display.key]);
  const lines = open.slice(0, NEXT_LINES).map(({ task, display, heldBy, heldWhy }) =>
    // W8f-left-1: a task that waits for GitHub, in the log's words. fixup-w8g-start-tail: one
    // the person's other computer kept opens at a Start there (its row says so).
    prWaits(task)
      ? prWaitsNextLine(
          shortTitle(task.title, 60),
          display.label === PR_WAITS_THERE_LABEL,
          keptForPullRequest(task.reason)?.lifts ?? null,
        )
      : task.status === "ready" && task.reason === GITHUB_WAIT_REASON
        ? githubWaitNext(shortTitle(task.title, 60))
        : // fixup-w8-feed-tail (W8d-left-9): before, '"X": Ready', inviting a Start that skips it.
          // w8f-feed-nc (W8e-left-6, -43): one held for another Forerunner's pull request names it.
          heldWhy &&
            heldWhy.why !== "working" &&
            (display.key === "ready" || display.key === "held")
          ? heldWhy.why === "same_work_merged" && heldWhy.number !== undefined
            ? // w8h-github-work-rest (W8f-left-2): the same work is merged; the person marks it done.
              sameWorkMergedLine(task.title, { ...heldWhy, number: heldWhy.number })
            : heldWhy.why === "same_work"
              ? sameWorkWaitsLine(task.title, heldWhy)
              : waitsForMergeLine(task.title, heldWhy)
          : heldBy && (display.key === "ready" || display.key === "held")
            ? heldWords(task.title, heldBy, heldWhy?.yours === true, heldWhy?.planned)
            : // w8h-github-words (W8g-ghw2-nextclause): a done task's review that waits for
              // room has a sentence of its own (before: '"X": Review waits for room in its
              // budget', the row's label as a clause).
              (reviewWaitsNext(task.title, display.label) ??
              `"${shortTitle(task.title, 60)}": ${display.label}`),
  );
  if (open.length > NEXT_LINES) lines.push(`and ${open.length - NEXT_LINES} more`);
  return lines;
}

/**
 * W8d-left-9: a ready task another Forerunner's fresh line holds, in the Overview's Next.
 * fixup-w8f-feed-tail (W8e-left-60's sibling): the person's other computer's work (`yours`):
 * '"X" waits while your other computer works on it.'
 */
export function heldWords(title: string, login: string, yours = false, planned = false): string {
  // ADR 0137: nobody works on it yet, but the other one planned it before this one did.
  if (planned)
    return `"${shortTitle(title, 60)}" is left to ${yours ? OTHER_COMPUTER : `${login}'s Forerunner`}, which planned it first.`;
  return `"${shortTitle(title, 60)}" waits while ${yours ? OTHER_COMPUTER : `${login}'s Forerunner`} works on it.`;
}

/**
 * fixup-w8f-feed-tail (W8e-left-60's sibling): who holds a task, as the Ready line names them:
 * `OTHER_COMPUTER` for the person's other computer, else its login ("" for a kept wait). A GitHub
 * login holds no space, so a login never equals `OTHER_COMPUTER`; "your other computer's pull
 * request #3" and "ada's pull request #3" are both `${holder}'s`.
 */
function holderOf(login: string, why: HeldByOther | undefined): string {
  return why?.yours && login ? OTHER_COMPUTER : login;
}

/** "your other computer" or "ada's Forerunner" (a holder from `holderOf`). */
function holderForerunner(holder: string): string {
  return holder === OTHER_COMPUTER ? OTHER_COMPUTER : `${holder}'s Forerunner`;
}

/** The session row the intake drafts a plan in (`session/intake.ts`: `plan.intake`). */
export function isIntakeSession(s: Pick<SessionRow, "plan">): boolean {
  const plan = s.plan as unknown;
  return !!plan && typeof plan === "object" && !Array.isArray(plan) && "intake" in plan;
}

/** Session states in which a session is working (or about to). */
export const WORKING_SESSION = new Set(["planned", "running", "paused"]);

/**
 * The session working on the project now: its id, its agent, the task in flight (from its
 * last `task.started` without a `task.finished` after it) and when it began. Null when none.
 */
export async function workingOn(
  store: StateStore,
  projectId: string,
): Promise<ProjectWorking | null> {
  const rows: SessionRow[] = [];
  for (const status of WORKING_SESSION)
    rows.push(
      ...(await store.session.list({ project_id: projectId, status } as never, {
        orderBy: [{ column: "created_at", direction: "desc" }],
        limit: 5,
      })),
    );
  // The plan from the brief is drafted in a session row of its own (`plan.intake`): that is
  // "Drafting the plan…", not work on the project's tasks (bench walk: the header said "Alice is
  // working on Quote page" with Stop all while the plan was being drafted).
  const s = rows
    .filter((r) => r.summary !== "conversation" && !isIntakeSession(r))
    .sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
  if (!s) return null;
  const agentName = (await store.agent.get(s.agent_id))?.name ?? null;
  const [running] = await atWorkNow((types, limit) => store.event.ofTypes(s.id, types, { limit }));
  return {
    sessionId: s.id,
    agentName,
    taskId: running?.taskId ?? null,
    taskTitle: running?.title ?? null,
    since: s.started_at ?? s.created_at,
  };
}

/** The task ids a session's handoff left waiting for the person (`handoff.blocked`). */
export function blockedTaskIds(handoff: unknown): string[] {
  if (!handoff || typeof handoff !== "object" || Array.isArray(handoff)) return [];
  const b = (handoff as { blocked?: unknown }).blocked;
  return Array.isArray(b) ? b.filter((x): x is string => typeof x === "string") : [];
}

/** Display keys of a task that still waits for the person as the session left it. */
const STILL_WAITS_ON_PERSON = new Set<TaskDisplay["key"]>(["answer", "failed"]);

/**
 * 'Since then: "Write the README" is done.' for each task the last session left waiting for
 * the person that has moved on, at most three, then "and N more" (C-54). A task still waiting
 * (its card open, still failed) or gone says nothing: the summary already says it.
 */
export function sinceLines<T extends Pick<TaskRow, "id" | "title">>(
  blocked: readonly string[],
  tasks: ReadonlyMap<string, T>,
  displayOf: (t: T) => TaskDisplay,
): string[] {
  const moved: string[] = [];
  for (const id of new Set(blocked)) {
    const t = tasks.get(id);
    if (!t) continue;
    const d = displayOf(t);
    if (STILL_WAITS_ON_PERSON.has(d.key)) continue;
    const label = d.label.charAt(0).toLowerCase() + d.label.slice(1);
    moved.push(`Since then: "${shortTitle(t.title, 60)}" is ${label}.`);
  }
  return moved.length > NEXT_LINES
    ? [...moved.slice(0, NEXT_LINES), `and ${moved.length - NEXT_LINES} more`]
    : moved;
}
