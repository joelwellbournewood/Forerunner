import type {
  HumanRequestRow,
  JsonObject,
  MergeRecordRow,
  ReviewRow,
  RunRow,
  TaskRow,
  TaskStatus,
} from "@forerunner/state";
import { folderWorkNow } from "@forerunner/state/types";
import {
  MERGE_STOPPED_BY_STOP_ALL,
  MERGED_THROUGH,
  type MergeMode,
  mergesAfterLabel,
  mergesAfterSentence,
  OWED_FOLDER_LABEL,
  owedMergeWait,
  throughNumberOf,
} from "../loop/merge-mode.ts";
import { doneElsewhereLabel } from "../loop/status-board-words.ts";
import { SIGNOFF_SPECIALISTS } from "../loop/verification.ts";
import { CREDENTIAL_WAIT_REASON } from "../session/credential-wait.ts";
import {
  GITHUB_WAIT_DETAIL,
  GITHUB_WAIT_LABEL,
  GITHUB_WAIT_REASON,
  keptForPullRequest,
  PR_KEPT_GONE_DETAIL,
  PR_KEPT_GONE_LABEL,
  PR_KEPT_GONE_REASON,
  PR_LIMIT_LABEL,
  PR_WAITS_DETAIL,
  PR_WAITS_LABEL,
  PR_WAITS_THERE_DETAIL,
  PR_WAITS_THERE_LABEL,
  prLimitDetail,
  prLimitThereDetail,
} from "../session/github-wait.ts";
import {
  outerLimitPausedWords,
  pausedBeforeLimit,
  reviewRoomWords,
} from "../session/review-room-words.ts";
import { FULL_REVIEW_TIER } from "../session/sandbox-gate.ts";
import {
  lineLimitWords,
  lineSentence,
  lineSettingsLink,
  type OuterLineLevel,
} from "../session/stop-words.ts";
import type { TaskAction, TaskDisplay } from "./api-types.ts";
import { cancelWorkKind, cancelWorkLine, prNumberOf } from "./cancel-words.ts";
import { outerLimitHold } from "./held-words.ts";
import {
  byHandDetail,
  byHandLabel,
  PARTLY_TAKEN_OUT_LABEL,
  partlyTakenOutDetail,
  TAKEN_OUT_LABEL,
} from "./take-out-words.ts";

/*
 * The words of a task's status and the person's actions on it (design §2 and §3.5,
 * core-experience.md), with no store and nothing that needs Node: the daemon's views, the
 * UI's stand-in daemon (`apps/ui/test/fake-daemon.ts`) and the screens read the same map.
 */

/**
 * The stored statuses each person's action is offered from (design §3.5): the daemon refuses
 * an action the task's status does not offer, whatever a stale screen sends.
 */
export const ACTION_FROM: Readonly<Record<TaskAction, readonly TaskStatus[]>> = {
  make_ready: ["draft"],
  pause: ["ready"],
  resume: ["needs_human"],
  stop: ["claimed", "in_progress"],
  // A task waiting on its retry card (design §2 "Needs your decision") is tried again from the
  // Tasks tab as from the card; the move withdraws the card.
  try_again: ["failed", "needs_human"],
  go_ahead: ["needs_human"],
  cancel: ["draft", "ready", "claimed", "in_progress", "in_review", "needs_human", "failed"],
  reopen: ["cancelled"],
  redo: ["done"],
  // w8h-github-work-rest (W8f-left-2): a ready task whose same work another Forerunner's merged
  // pull request did; the daemon also checks that hold now (`TaskDisplay.mergedPr`).
  mark_done: ["ready"],
};

/**
 * Session events after which a task's status may differ (a run began or ended, the critic
 * took or released it, the session began or ended): `/events` then says the project changed,
 * so the Tasks tab and the header follow the work without a reload (design §3.5). The
 * per-step lines (`task.step`) and what the session heard are not among them.
 */
export function changesTasks(type: string): boolean {
  if (/^(task\.(step|heard|notes)|session\.brief)$/.test(type)) return false;
  return /^(task|session|critic)\./.test(type);
}

/** The buttons' words, for messages about them. */
export const ACTION_WORDS: Readonly<Record<TaskAction, string>> = {
  make_ready: "Make ready",
  pause: "Pause",
  resume: "Resume",
  stop: "Stop",
  try_again: "Try again",
  go_ahead: "Go ahead without",
  cancel: "Cancel",
  reopen: "Reopen",
  redo: "Redo",
  mark_done: "Mark done",
};

/**
 * A task's status in the person's words (design §2, core-experience.md): one map from the
 * stored state, what the task waits for, the Docker sandbox and its open Inbox cards. The
 * Tasks tab's badge and filter, the drawer, the Start dialog and the chat read it; raw states
 * (`needs_human`, `in_progress`, `claimed`, tiers) never reach a person through it.
 */

/** What `taskDisplay` needs beyond the task itself; `loadTaskDisplayContext` reads it. */
export interface TaskDisplayContext {
  /**
   * The project's tasks by id (the ones a task waits for are among them); `depends_on`, where
   * given, lets a done task say which pull requests it merges after (merge-in-app).
   */
  tasks: ReadonlyMap<
    string,
    Pick<TaskRow, "id" | "title" | "status" | "reason"> & Partial<Pick<TaskRow, "depends_on">>
  >;
  /**
   * Open Inbox cards by the task they are about (the oldest first); the card's `change_card`
   * says which kind it is (questions, or a decision after failed tries).
   */
  cards: ReadonlyMap<
    string,
    Pick<HumanRequestRow, "id"> & Partial<Pick<HumanRequestRow, "change_card">>
  >;
  /** Whether the Docker sandbox is ready; null when it was not checked yet. */
  sandboxReady: boolean | null;
  /**
   * R0-16 (U-116, spec I.5): this month's cap or the project's budget whose 80% line the spend
   * has reached now (`RuntimeApp.outerLine`), with its amount in dollars: no session starts a new
   * task, so a ready task says it waits and why ("Waits: this month's cap is past 80%"). Absent
   * or null where the caller does not read it, or while both are under their lines.
   */
  moneyLine?: { level: Exclude<OuterLineLevel, "plan">; capUsdMicro?: number } | null;
  /** ADR 0138: what a task the cloud works on now says (`cloudTaskLabels`), by task id. */
  cloud?: ReadonlyMap<string, string>;
  /**
   * The latest run of each task: when it began, who runs it and whether it still runs (the
   * executor writes its row with `outcome` "running"; a run that ended has its result).
   */
  runs: ReadonlyMap<
    string,
    Pick<RunRow, "created_at" | "specialist"> & Partial<Pick<RunRow, "outcome">>
  >;
  /** Agents' names by id: a running task names its agent, never an id. */
  agentNames: ReadonlyMap<string, string>;
  /**
   * The critic's latest review of each done task (ADR 0104: "Reviewed" or "Reviewed and
   * tried"); absent where the caller does not need it.
   */
  reviews?: ReadonlyMap<string, Pick<ReviewRow, "verdict" | "evidence">>;
  /**
   * F24 (U-104): what the review that accepted each done task left, where it left a point
   * (`acceptedPoints`); absent where the caller does not need it.
   */
  points?: ReadonlyMap<string, AcceptedPoints>;
  /**
   * The merge record of each done task's pull request (merge-in-app, ADR 0111): the row says
   * "Merged", "Accepted · merges once GitHub's checks pass" or "Accepted · waiting for you to merge".
   * Absent where the caller does not read them, or for a task without a pull request: "Done".
   * `pr_number` names the pull requests a person-approved merge waits behind.
   */
  merges?: ReadonlyMap<
    string,
    Pick<MergeRecordRow, "state" | "approval" | "sentence"> &
      Partial<
        Pick<
          MergeRecordRow,
          | "pr_number"
          | "take_out_pr_number"
          | "take_out_pr_url"
          | "take_out_state"
          | "put_back_pr_number"
          | "put_back_pr_url"
          // TM-4: a merge that waits for the task folder's changes (`owedMergeWait`).
          | "rebuild_owed_for"
          | "last_outcome"
          // live-early fixup 2 (W8j-lce-factdates, N3): when it was merged (a merge's day).
          | "merged_at"
        >
      >
  >;
  /**
   * The project's merge mode (`project.settings.merge_mode`): a queued record the person did not
   * approve merges by itself in `after_review` ("Accepted · merging"), else it waits for the
   * click. Absent: "You press Merge", the default.
   */
  mergeMode?: MergeMode;
  /**
   * Whether a review of the task goes on in this app now (the kill switch holds it): a task
   * being reviewed's `live` (L-7). Absent: not said. A running task is not asked: its run goes
   * on wherever it was claimed, and a run on another computer stops on its own once it sees the
   * move (the runner's watch of the task), so a Cancel takes its work out there too.
   */
  live?: (taskId: string) => boolean;
  /**
   * Tasks that hold work in progress a Cancel sets aside (`taskHeldWork`): a ready one whose run
   * paused at a budget and left changed files (P7-20), and one paused at its budget whose run
   * wrote something (W15-56). Absent: none.
   */
  heldWork?: ReadonlySet<string>;
  /**
   * W1 (ADR 0127): the project is worked on in a folder on this computer, with no pull requests:
   * a task whose work is in it (`folder_work`) offers Take this work out, one whose work is out
   * Put it back. Absent: a repository on GitHub.
   */
  inFolder?: boolean;
  /**
   * The project's work waits for a Claude credential (U-078): its reset ("Waits until 15:40,
   * your subscription's limit") or a new key ("Waits for a new API key"), as the row says it,
   * with the line under it. Absent or null: no wait.
   */
  credentialWait?: {
    label: string;
    detail: string;
    /** The project status sentence's head ("Waiting for a new API key"; `credentialWaitRow`). */
    line?: string;
    /** Where a refused credential's replacement is saved ("Save a new key", /setup). */
    save?: { label: string; to: string } | null;
  } | null;
  /**
   * fixup-w8g-start-tail (review blocking 1): accepted tasks whose work the person's other
   * computer kept for GitHub (`keptThereOf`): only a Start there opens their pull requests, so the
   * row says "Accepted · pull request opens on your other computer". Absent: every such task's
   * work is taken as kept here (a reader that does not know this install's device).
   */
  keptThere?: ReadonlySet<string>;
  /**
   * w8f-words-fake (W8h-od3-taskrunning, never cut): the tasks a session of the person's other
   * computer holds while that computer was not seen within the claim's TTL (`goneTasksOf`), with
   * the run bar's words for it: the row reads "On your other computer, last seen at 05:06" (key
   * `gone`), never "Running" or "Being reviewed", which nothing here knows. Absent: none (a
   * reader that does not know this install's device).
   */
  gone?: ReadonlyMap<string, { label: string; detail: string }>;
}

/** A title as a status names it: whole when short, else cut at a word. */
export function shortTitle(title: string, max = 40): string {
  const t = title.replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  return `${(space > max / 2 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

/**
 * Ids a person never reads (UUIDs, `request <id>`, `run:<id>`, `task:<id>`, "(task 01a1…)").
 * A parenthesis is taken out only when an id follows its word (later #94: "(run node --check)"
 * and "(task list)" are words, and stay).
 */
const IDS =
  /\s*\((?:request|run|session|task)[ :]\s*(?:[0-9a-f]{8}[0-9a-f-]*|[0-9a-f]{4,}(?:…|\.{3}))[^)]*\)|\b(?:request|run|session|task)[ :]?[0-9a-f]{8}-[0-9a-f-]{27,}\b|\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;

/**
 * An id after "finding" or "review": the noun stays, the id goes (l4-selftasks-110: "Earlier
 * finding 01a1…: x" read "Earlier finding : x"). A bare id before a mark takes its space with it.
 */
const NOUN_IDS =
  /\b(finding|review)[ :]*[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;
const ID_BEFORE_MARK =
  /\s+[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?=[:;,.])/gi;

/** A text without the ids a person never reads (design §5 rule 3), whitespace folded. */
export function withoutIds(text: string): string {
  return text
    .replace(NOUN_IDS, "$1")
    .replace(ID_BEFORE_MARK, "")
    .replace(IDS, "")
    .replace(/[ \t]+/g, " ")
    .trim();
}

/**
 * "(s)" plurals as the number says (design §5 rule 6): "2 question(s)" reads "2 questions",
 * "1 changed file(s)" reads "1 changed file"; one with no number before it reads plural.
 */
export function plainPlurals(text: string): string {
  return text
    .replace(
      /\b(\d+) ((?:[a-z]+ ){0,2})([a-z]+)\(s\)/gi,
      (_, n: string, between: string, w: string) => `${n} ${between}${n === "1" ? w : `${w}s`}`,
    )
    .replace(/\(s\)/g, "s");
}

/**
 * A session review's finding in plain words: plurals as the number says, and a done count stored
 * before the critic said it with its verb ('1 of the 2 task(s) the session planned or ran are
 * done') as the critic says it now (`recordsDone` in packages/critic/src/session-review.ts).
 * w8j-plain-words (W8i-mb-oldplural): before, an old card read '1 of the 2 tasks ... are done'.
 */
export function reviewFindingWords(text: string): string {
  return plainPlurals(text).replace(
    /\b(\d+) of the (\d+) tasks? the session planned or ran are done\b/g,
    (_m, d: string, n: string) => {
      const done = Number(d);
      const of = Number(n);
      if (of === 0) return "the session planned or ran none";
      if (of === 1)
        return `the one task the session planned or ran ${done === 1 ? "is" : "is not"} done`;
      return `${done} of the ${of} tasks the session planned or ran ${done === 1 ? "is" : "are"} done`;
    },
  );
}

/**
 * A stored reason as one plain line (design §5): no ids, no ladder words, at most `max`
 * characters, cut at a word. The runner's own texts are rewritten where they are known.
 */
export function plainReason(reason: string, max = 100): string {
  let r = reason.replace(IDS, "").replace(/\s+/g, " ").trim();
  // The task's reason ("retry ladder exhausted after 4 failed attempt(s) …") and the retry
  // card's text ('Retry ladder exhausted for "X" after 4 failed attempt(s) …').
  const ladder = /^retry ladder exhausted (?:for ("[^"]*") )?after (\d+) failed attempt/i.exec(r);
  if (ladder) r = ladder[1] ? `${ladder[1]} failed ${ladder[2]} times` : `tried ${ladder[2]} times`;
  r = r
    .replace(/\(ceiling [^)]*\)/gi, "")
    .replace(/\bat (?:haiku|sonnet|opus)\b/gi, "")
    .replace(/:\s*human decides$/i, "")
    .replace(/\[stand-in model\]\s*/gi, "")
    // L-18: a report's markdown ("**Result: the check fails.**", "`README.md`") reads plain.
    .replace(/\*\*|__|`+/g, "")
    .replace(/(^|\s)#{1,6}\s+/g, "$1");
  r = plainPlurals(r).replace(/\s+/g, " ").trim();
  if (r.length <= max) return r;
  const cut = r.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  return `${(space > max / 2 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

/**
 * The reasons the commands store for a change the project's agent made to a task (task.ts,
 * d1109-selftasks-chat SC-12): "Added by the agent: …", "Changed by the agent: …", 'Split from
 * "X" by the agent', 'Split into "A" and "B" by the agent', "Dropped by the agent: same as …",
 * "What it waits for changed by the agent", "Paused / Stopped / Cancelled / Made ready (again) /
 * Marked … by the agent".
 */
const AGENT_CHANGE =
  /^(?:Added|Changed|Paused|Stopped|Cancelled|Dropped|Made ready(?: again)?|Marked [^:"]+|What it waits for changed|Split (?:from|into) .+) by the agent(?::|$)/;

/**
 * d1109-selftasks-chat (SC-8, ADR 0119; the owner, D7: "every change shown"): the task drawer's
 * line when the agent made the task's last change, as one plain sentence ("Added by the agent:
 * nothing checks the links.", 'Split from "Style the page" by the agent.'): no id, at most 200
 * characters. Null for every other reason (the person's own moves, the plan's, the runner's),
 * which the drawer does not show. The daemon's task view and the UI's fake daemon both use it.
 */
export function agentChangeLine(reason: string): string | null {
  if (!AGENT_CHANGE.test(reason.replace(/\s+/g, " ").trim())) return null;
  const r = plainReason(reason, 200);
  return /[.!?…]$/.test(r) ? r : `${r}.`;
}

/**
 * What an open finding still asks for, as the person (and the chat) reads it: the fix the critic
 * named, or what it found when it named none. The critic's code fills an unnamed fix with
 * `NO_ACTION_GIVEN` ("Resolve it and show the evidence") for the retry brief; shown to a person it
 * says nothing to do (l3-small, run L3; live check 3, L3-research-3; the task drawer's Review list
 * and the chat's `# Tasks` line, siblings of `findingView`).
 */
export function findingAsk(f: { required_action: string; description: string }): string {
  const action = f.required_action.trim();
  return action && action !== NO_FIX_NAMED ? action : f.description;
}

/**
 * The critic's `NO_ACTION_GIVEN`, as its words: not imported, since the UI's tests read this
 * module and the critic package brings the state store with it (node:sqlite); a runtime test
 * pins the two equal (conversation-memory.test.ts, 'l3-small, run L3').
 */
export const NO_FIX_NAMED = "Resolve it and show the evidence";

/**
 * The words the critic ends a finding with when it tells the person something the task did not
 * cause (`NOT_CAUSED_BY_TASK` in the critic's measured.ts: a project test that writes into the
 * project when the task touched none of it, a page problem the task's files cannot cause). Not
 * imported, for the reason above; the critic's f24-join.test.ts pins the two equal.
 */
export const NOT_THIS_TASK = " (not caused by this task)";

/** The critic's severities, the more serious higher; a note (info) is no point. */
const SEVERITY_RANK: Readonly<Record<string, number>> = {
  critical: 4,
  high: 3,
  medium: 2,
  low: 1,
  info: 0,
};

/** A finding as `acceptedPoints` reads it: a stored row or a review view's finding. */
export interface PointFinding {
  severity: string;
  description: string;
  status: string;
}

/** What the review that accepted a task left for the person (`acceptedPoints`). */
export interface AcceptedPoints {
  /** Every point, the most serious first, in the critic's words. */
  points: string[];
  /**
   * Its notes (info findings) and what it told without blaming the task ("(not caused by this
   * task)"): counted in "and N more", never listed or on the row.
   */
  notes: number;
}

/** How many points the drawer lists before "and N more in the review". */
export const POINTS_SHOWN = 3;

/**
 * F24 (U-104): what the review that accepted a task left. The critic can accept and still write
 * points down (stored "accepted as it is"); before, the row said "Reviewed" and the drawer
 * nothing, so a missed source or an untried page read like clean work. `newestFirst` is the
 * task's reviews with their findings, the latest first; null unless the latest accepted.
 * Points are its findings of low and above, and the earlier findings this accept closed without
 * naming them fixed (the critic's carry rule, ADR 0028: "accepted as it is" on a review that
 * did not accept, since the last accept), each marked "(from an earlier review)"; the most
 * serious first. Notes (info) are counted, not listed: in the real project's 13 reviews,
 * counting notes made eight of nine rows loud, two of them for a line count and a diff summary.
 * F24 join: a finding the critic told without blaming the task (`NOT_THIS_TASK`, such as part
 * A's low "The check "test" writes into the project's files (not caused by this task)") is
 * counted as a note: the drawer's "See what was checked" already lists what the check wrote,
 * and the row would read "Accepted, with 1 point" on work that did nothing wrong.
 * The daemon's task views and the UI's fake daemon both use it.
 */
export function acceptedPoints(
  newestFirst: readonly { verdict: string; findings: readonly PointFinding[] }[],
): AcceptedPoints | null {
  const [latest, ...earlier] = newestFirst;
  if (latest?.verdict !== "accept") return null;
  const rank = (f: PointFinding) => SEVERITY_RANK[f.severity] ?? 1;
  const carried: PointFinding[] = [];
  for (const r of earlier) {
    if (r.verdict === "accept") break;
    for (const f of r.findings) if (f.status === "wontfix") carried.push(f);
  }
  const own = latest.findings.filter((f) => f.status !== "resolved");
  const isPoint = (f: PointFinding) => rank(f) > 0 && !f.description.endsWith(NOT_THIS_TASK);
  const points = [
    ...carried.map((f) => ({ f, earlier: true })),
    ...own.filter(isPoint).map((f) => ({ f, earlier: false })),
  ]
    .map((p, i) => ({ ...p, i }))
    .sort((a, b) => rank(b.f) - rank(a.f) || a.i - b.i)
    .map(({ f, earlier: was }) => {
      const text = plainReason(f.description, 160);
      return was ? `${text} (from an earlier review)` : text;
    });
  return { points, notes: own.filter((f) => !isPoint(f)).length };
}

/** The row's line under "Reviewed": "Accepted, with 2 points from the critic". */
export function pointsLine(n: number): string {
  return `Accepted, with ${n} point${n === 1 ? "" : "s"} from the critic`;
}

/** The drawer's link after the points it lists: "and 2 more in the review". */
export function pointsMore(n: number): string {
  return `and ${n} more in the review`;
}

/**
 * The drawer's points and its "and N more" from `acceptedPoints`: at most `POINTS_SHOWN`
 * points; the rest and the notes counted. Empty when the review left no point.
 */
export function drawerPoints(got: AcceptedPoints | null): {
  points?: string[];
  pointsMore?: string;
} {
  if (!got || got.points.length === 0) return {};
  const shown = got.points.slice(0, POINTS_SHOWN);
  const rest = got.points.length - shown.length + got.notes;
  return { points: shown, ...(rest > 0 ? { pointsMore: pointsMore(rest) } : {}) };
}

/**
 * A card's step that lists a finding without the placeholder fix: "[high] x -> Resolve it and
 * show the evidence" and the critic's retry card's "[high] x: Resolve it and show the evidence"
 * read "[high] x" (l3-small, run L3, L3-research-3). Steps are stored when the card is filed, so
 * a card filed before this reads the same after an update.
 */
export function withoutNoActionGiven(step: string): string {
  const tail = ` ${NO_FIX_NAMED}`;
  for (const sep of [" ->", ":"])
    if (step.endsWith(`${sep}${tail}`)) return step.slice(0, -`${sep}${tail}`.length).trimEnd();
  return step;
}

/**
 * Which kind of card holds a task (design §2, §3.8): `retry`, the decision after its tries
 * (Try again, Mark done anyway, Cancel task: the critic's retry card, a failed run, a blocked or
 * failed review); `signoff`, the person's sign-off on accepted work (a deploy, a migration:
 * Accept the work, Send it back, Cancel task); `questions`, anything that asks the person
 * (answer it, or go ahead without).
 */
export function cardKindOf(
  card: { change_card?: unknown } | undefined,
): "retry" | "signoff" | "questions" | "budget" | "cannot_run" {
  const c = card?.change_card;
  const key =
    c && typeof c === "object" && !Array.isArray(c) ? (c as { key?: unknown }).key : undefined;
  // A task stopped at its own budget (live walk 2, B2): Raise the budget or Cancel task.
  if (key === "task:budget_stop") return "budget";
  // A task a run left waiting without asking anything (live walk 4): Try again or Cancel task.
  if (key === "task:cannot_run") return "cannot_run";
  // C-21, L-9: a sign-off card (`reason: "verdict"`) is no retry card: before, its row read
  // "Needs your decision" with "try again, mark it done anyway" and offered Try again, which
  // withdrew the sign-off and ran accepted work again.
  if (key === "critic:signoff" && (c as { reason?: unknown }).reason === "verdict")
    return "signoff";
  return key === "critic:signoff" || key === "findings:blocked" || key === "critic:review_failed"
    ? "retry"
    : "questions";
}

/** A sign-off task's row and drawer (C-21): its card's own choices, in the row's words. */
const SIGNOFF_LABEL = "Needs your sign-off";
const SIGNOFF_DETAIL = "Its card is in the Inbox: accept the work, send it back, or cancel it.";

/**
 * A done task whose pull request waits for the person's Merge (merge-in-app): the row's words,
 * which the project's done line counts (C-58).
 */
export const WAITING_FOR_YOUR_MERGE = "Accepted · waiting for you to merge";

/** W15-68: the merge record's outcome while its merge waits for GitHub to answer. */
const HOST_UNREACHABLE = "unreachable";

/**
 * W15-55: a done task's label for a merge record left to the person whose Overview row says
 * more than "waits for you to merge" (no Merge, or Merge with a warning), by its outcome; the
 * record's sentence is the line under it.
 */
export const LEFT_TO_YOU_LABELS: Readonly<Record<string, string>> = {
  closed: "Accepted · pull request closed",
  rebuild_conflict: "Accepted · could not be rebuilt",
  head_moved: "Accepted · changed after the review",
  rebuilt_without: "Accepted · rebuilt: look before you merge",
  rebuilt_changed: "Accepted · rebuilt: look before you merge",
  checks_failed: "Accepted · a check failed",
  blocked_by_rules: "Accepted · merge it on GitHub",
  merge_commits_off: "Accepted · merge it on GitHub",
};

/**
 * W15B-12: whether a done task's label says its accepted work waits on the person in some other
 * way than a plain Merge (`WAITING_FOR_YOUR_MERGE`): its task's folder (`OWED_FOLDER_LABEL`), a
 * conflict with the base, or an outcome left to the person (`LEFT_TO_YOU_LABELS`: a closed pull
 * request, one that could not be rebuilt, ...). The project's Done line counts them as needing
 * the person, never as waiting to be merged.
 */
export function needsYouAfterAccept(label: string): boolean {
  return (
    label === OWED_FOLDER_LABEL ||
    /^Accepted · conflicts with /.test(label) ||
    Object.values(LEFT_TO_YOU_LABELS).includes(label)
  );
}

/**
 * A task's status while its budget card is open (ADR 0112): paused at the limit the card names
 * (`change_card.source`; a card a session's budget filed before budget-resume says "session_budget").
 */
export function budgetPauseLabel(source: unknown): string {
  switch (source) {
    case "session_budget":
    case "session":
      return "Paused at the session's budget";
    case "project":
      return "Paused at the project's budget";
    case "month":
      return "Paused at this month's cap";
    case "plan":
      return "Paused at your Claude subscription's share";
    default:
      return "Paused at its budget";
  }
}

/**
 * What a paused task's row says next (budget-resume, design §2 "status · one line"): its card
 * offers Continue or Cancel; at a limit no bigger budget lifts (the month's cap, the project's
 * budget, the subscription's share) it is ready again once that limit is raised in Settings or
 * resets (`wakeBudgetWaits`; room alone never wakes it), and runs at the person's next Start.
 */
export function budgetPauseDetail(source: unknown): string {
  // W14-6 (polish-words): a project's budget never resets; only raising it lets the task on.
  // d1109-starts-engine (S-3, S-12; ADR 0118 amending 0112): a raise or a reset makes it ready
  // for the person's next Start; nothing starts by itself.
  if (source === "project")
    return "Ready again once you raise the project's budget, for your next Start; or cancel it.";
  // d1109-oversize-pause (OP-0, "continue next time"): a pause at a session's budget or at its
  // specialist's limit per run is taken by the next Start in its turn (`continuesAtStart`).
  if (source === "session" || source === "session_budget" || source === "specialist_limit")
    return "Your next Start goes on with it, or Continue in the Inbox.";
  return source === "month" || source === "plan"
    ? "Ready again once that limit is raised or resets, for your next Start; or cancel it."
    : "Continue or cancel in the Inbox.";
}

/**
 * w8h-github-words (W8g-ghw2-nextclause): the start of a done task's label while only its review
 * waits for room ("Review waits for room in its budget"); Next says that in a sentence of its own
 * (`reviewWaitsNext`), never the label as a clause.
 */
export const REVIEW_WAITS_LABEL_START = "Review waits for ";

/**
 * Next's line for a task whose work is done and whose review waits for room, from its label:
 * '"Write the footer" is done; its review waits for room in its budget.', as the session's result
 * says it; null for any other label.
 */
export function reviewWaitsNext(title: string, label: string): string | null {
  if (!label.startsWith(REVIEW_WAITS_LABEL_START)) return null;
  return `"${shortTitle(title, 60)}" is done; its review waits for ${label.slice(REVIEW_WAITS_LABEL_START.length)}.`;
}

/**
 * d1109-oversize-pause: a paused task's label and line from its whole card. L3-left-3: a run that
 * heard the wrap-up paused before its limit ran out, as its card, its session's line, the result
 * and chat say it ("paused before its budget of $0.40 ran out"), so the row says "Paused
 * before its budget ran out" (before: "Paused at its budget" beside them). OP-4: after a pause that
 * got no further the row asks, and never says it goes on by itself.
 */
export function budgetPauseLabelOf(card: unknown): string {
  const c = (card ?? {}) as Record<string, unknown>;
  // C2-left-1 (run C3): a pause that got no further reads as its card does, wherever it stopped.
  if (c.no_progress === true) return "Paused again without getting further";
  // L4-money-111: the work is done and only its review waits (before: "Paused at its budget").
  if (c.review_waits === true) {
    const where = reviewRoomWords(c.source).replace(/^room/, "");
    return `${REVIEW_WAITS_LABEL_START}room${where.replace(/ this session's/, " the session's")}`;
  }
  // fixup-w8-l4-leftovers (L4i-left-28): under an outer limit a hard stop with some of it left
  // paused before it ran out too, as its card says (before: "Paused at the project's budget").
  const outer = outerLimitPausedWords(c.source);
  if (outer && pausedBeforeLimit(c)) return capitalFirst(outer);
  if (c.stopped_by === "wrap_up" && c.review_waits !== true)
    switch (c.source) {
      case "session":
      case "session_budget":
        return "Paused before the session's budget ran out";
      case "task_budget":
        return "Paused before its budget ran out";
      case "specialist_limit":
        return "Paused before its limit per run ran out";
      // L4-money-103: a run capped at what was left of an outer limit wrapped up inside it
      // (`budgetPauseLabel` says the same for a hard stop there, fixup-w8-l4-leftovers).
      default:
        break;
    }
  return budgetPauseLabel(c.source);
}

/**
 * U-111 (W8j-lce-captask-answer): the Settings link of a card for a limit no answer lifts (this
 * month's cap, the project's budget, the subscription's share: `outerLimitHold`), which offers
 * only Open Settings and Cancel task; the Tasks tab offers it as Open Settings, never Answer.
 * Nothing for a card that asks (the task's own budget, the question after a pause that got no
 * further).
 */
function settingsOf(card: unknown): { settings?: string } {
  const c = card && typeof card === "object" && !Array.isArray(card) ? card : null;
  const hold = outerLimitHold(c as JsonObject | null, () => null);
  return hold ? { settings: hold.to } : {};
}

/** The line under a paused task's label (`budgetPauseDetail`), from its whole card (OP-4). */
export function budgetPauseDetailOf(card: unknown): string {
  const c = (card ?? {}) as Record<string, unknown>;
  if (c.no_progress === true) return "Its card in the Inbox asks what to do differently.";
  // C4b-left-6 (d1109-cred-screens): the work is done and only its review waits for room: the
  // row and the drawer say so as its card does (before: only "Paused at its budget").
  if (c.review_waits === true) return "The work is done; its review waits for room in the budget.";
  return budgetPauseDetail(c.source);
}

function cardKey(card: { change_card?: unknown }): unknown {
  const c = card.change_card;
  return c && typeof c === "object" && !Array.isArray(c) ? (c as { key?: unknown }).key : undefined;
}

/** The project's Docker card (`sandbox.not_ready`, one per project). */
export function isDockerCard(card: { change_card?: unknown }): boolean {
  return cardKey(card) === "sandbox.not_ready";
}

/**
 * The offer of a repository for a project without one (`RepoProposals`, key `repo:create:<id>`):
 * a yes or no the person gives when they like, which holds no work (tasks run in the project's
 * folder meanwhile).
 */
export function isRepositoryOffer(card: { change_card?: unknown }): boolean {
  const key = cardKey(card);
  return typeof key === "string" && key.startsWith("repo:create:");
}

/**
 * Whether an open card holds its task on the Tasks tab ("Needs your answer", "Needs your
 * decision") and counts as a question in the project's status line. The Docker card
 * (`sandbox.not_ready`, one per project, naming its task for Cancel task) asks nothing of the
 * task: the row reads "Waiting for Docker", or "Paused by you" with Resume when the person
 * paused it. Before, a paused task with that card read "Needs your answer" and lost its Resume.
 * The repository offer holds nothing either (C-60, merged-actions): before, a finished folder
 * project read "Waiting for you: 1 question" on Home because of it.
 */
export function holdsTask(card: { change_card?: unknown }): boolean {
  return !isDockerCard(card) && !isRepositoryOffer(card);
}

/**
 * A merged task's row (merge-in-app's "Merged"), with "Take this work out" (merged-actions, the
 * owner's decision of 2026-11-02): offered while its work is in main; "Taken out in #9 (waiting
 * for you to merge)" while the pull request that takes it out waits; "Taken out in #9" once that
 * one is merged, with Put it back; "Being put back in #12 (waiting for you to merge)" while that
 * waits. A take-out pull request closed without merging offers it again.
 */
function mergedDisplay(
  merge: Partial<
    Pick<
      MergeRecordRow,
      | "take_out_pr_number"
      | "take_out_pr_url"
      | "take_out_state"
      | "put_back_pr_number"
      | "put_back_pr_url"
      | "last_outcome"
      | "sentence"
    >
  >,
): TaskDisplay {
  const back = merge.put_back_pr_number;
  if (back)
    return display("done", `Being put back in #${back} (waiting for you to merge)`, "neutral", {
      takeOut: { state: "putting_back", number: back, url: merge.put_back_pr_url ?? null },
    });
  const number = merge.take_out_pr_number ?? null;
  const url = merge.take_out_pr_url ?? null;
  if (number && merge.take_out_state === "open")
    return display("done", `Taken out in #${number} (waiting for you to merge)`, "good", {
      takeOut: { state: "open", number, url },
    });
  if (number && merge.take_out_state === "merged")
    return display("done", `Taken out in #${number}`, "neutral", {
      takeOut: { state: "merged", number, url },
    });
  // L4-github-112: its pull request was closed, but its change reached main through another
  // ("#46 was closed, but its change reached main through #48."), with Take this work out.
  if (merge.last_outcome === MERGED_THROUGH) {
    const through = throughNumberOf({
      last_outcome: merge.last_outcome,
      sentence: merge.sentence ?? "",
    });
    return display("done", through ? `Merged through #${through}` : "Merged", "good", {
      detail: merge.sentence?.trim() || null,
      takeOut: { state: "offered", number: null, url: null },
    });
  }
  return display("done", "Merged", "good", {
    takeOut: { state: "offered", number: null, url: null },
  });
}

/** True when a person paused the task (Pause or Stop) and no card asks anything about it. */
export function isPausedByPerson(
  task: Pick<TaskRow, "status" | "author_human" | "author_agent">,
  hasOpenCard: boolean,
): boolean {
  return task.status === "needs_human" && !hasOpenCard && !!task.author_human && !task.author_agent;
}

function display(
  key: TaskDisplay["key"],
  label: string,
  tone: TaskDisplay["tone"],
  extra: Partial<Omit<TaskDisplay, "key" | "label" | "tone">> = {},
): TaskDisplay {
  return {
    key,
    label,
    tone,
    detail: extra.detail ?? null,
    agentName: extra.agentName ?? null,
    since: extra.since ?? null,
    blocker: extra.blocker ?? null,
    ...(extra.live !== undefined ? { live: extra.live } : {}),
    ...(extra.cancelWork ? { cancelWork: extra.cancelWork } : {}),
    ...(extra.takeOut ? { takeOut: extra.takeOut } : {}),
  };
}

/** What Cancel does to the task's work now, as the dialog says it (budget-resume, C-37). */
function cancelWorkOf(
  task: Pick<TaskRow, "pr_url">,
  state: { running?: boolean; liveReview?: boolean; paused?: boolean },
): string | undefined {
  const kind = cancelWorkKind({
    running: !!state.running,
    liveReview: !!state.liveReview,
    paused: !!state.paused,
    pullRequest: !!task.pr_url,
  });
  return kind ? cancelWorkLine(kind, prNumberOf(task.pr_url)) : undefined;
}

/**
 * The open pull requests a done task's merge waits behind (merge-in-app): every task it builds on,
 * near or far, whose work is not merged yet (`after`, in the order they merge, as the Overview's
 * `first`), and those of them that wait for their checks (`waitingOn`).
 */
function mergesBehind(
  task: Pick<TaskRow, "depends_on">,
  ctx: TaskDisplayContext,
): { after: number[]; waitingOn: number[] } {
  const after: number[] = [];
  const waitingOn: number[] = [];
  const seen = new Set<string>();
  const walk = (t: Partial<Pick<TaskRow, "depends_on">>) => {
    for (const id of t.depends_on ?? []) {
      if (seen.has(id)) continue;
      seen.add(id);
      const dep = ctx.tasks.get(id);
      const record = ctx.merges?.get(id);
      if (!dep || !record?.pr_number || record.state === "merged") continue;
      walk(dep);
      if (!after.includes(record.pr_number)) after.push(record.pr_number);
      if (record.state === "waiting_checks") waitingOn.push(record.pr_number);
    }
  };
  walk(task);
  return { after, waitingOn };
}

/**
 * TM-4 (leftovers7-tailmerge): a done task whose merge waits for the changes left in its
 * folder (`owedMergeWait`) says so with the way out, as the Overview's row does; null otherwise.
 * Before, it read "Accepted · merging" with no reason for as long as the folder held them.
 */
function owedFolderWait(merge: Parameters<typeof owedMergeWait>[0]): TaskDisplay | null {
  const sentence = owedMergeWait(merge);
  return sentence ? display("done", OWED_FOLDER_LABEL, "warn", { detail: sentence }) : null;
}

/**
 * w8f-words-fake (W8h-od3-taskrunning): a task a gone computer's session holds (`ctx.gone`), in
 * the run bar's words. No agent, no "since" and no Cancel line about a run that stops: nothing
 * here runs it.
 */
function goneDisplay(words: { label: string; detail: string } | undefined): TaskDisplay {
  return display("gone", words?.label ?? "", "warn", { detail: words?.detail ?? null });
}

/** Whether the task that took a work out by hand is through: merged, or its pull request closed. */
function byHandEnded(id: string, ctx: TaskDisplayContext): boolean {
  const state = ctx.merges?.get(id);
  return state?.state === "merged" || state?.last_outcome === "closed";
}

export function taskDisplay(task: TaskRow, ctx: TaskDisplayContext): TaskDisplay {
  const d = statusDisplay(task, ctx);
  if (!["done", "failed", "cancelled"].includes(task.status)) return d;
  const byHand = task.taken_out_by ? ctx.tasks.get(task.taken_out_by) : undefined;
  const folder = !!ctx.inFolder && !task.pr_url && !!task.folder_work;
  // An agent takes its work out by hand: nothing else is offered for it meanwhile.
  if (
    byHand &&
    (folder || d.takeOut?.state === "offered") &&
    byHand.status !== "cancelled" &&
    (byHand.status !== "done" || (!folder && !byHandEnded(byHand.id, ctx)))
  )
    return {
      ...d,
      label: byHandLabel(d.label),
      detail: byHandDetail(byHand.title ?? ""),
      takeOut: {
        state: "by_hand",
        number: null,
        url: null,
        ...(folder ? { where: "folder" } : {}),
      },
    };
  // W1 (ADR 0127): the work of a task that ended is in the project's folder, or out of it.
  if (!folder) return d;
  const work = folderWorkNow(task, byHand as Pick<TaskRow, "folder_work" | "status"> | undefined);
  const out = work === "out";
  const left = out && work === task.folder_work ? (task.folder_left ?? []) : [];
  return {
    ...d,
    ...(out && task.status === "done"
      ? left.length
        ? { label: PARTLY_TAKEN_OUT_LABEL, tone: "warn", detail: partlyTakenOutDetail(left) }
        : { label: TAKEN_OUT_LABEL, tone: "neutral" }
      : {}),
    takeOut: {
      state: out ? "out" : "offered",
      number: null,
      url: null,
      where: "folder",
      ...(left.length ? { left } : {}),
    },
  };
}

function statusDisplay(task: TaskRow, ctx: TaskDisplayContext): TaskDisplay {
  const card = ctx.cards.get(task.id);
  const inCloud = ctx.cloud?.get(task.id);
  if (inCloud && task.status === "ready") return display("held", inCloud, "neutral");
  switch (task.status) {
    case "draft":
      return display("draft", "Draft", "neutral", {
        detail: "No session picks it up until you make it ready.",
      });
    case "cancelled":
      return display("cancelled", "Cancelled", "neutral");
    case "done": {
      if (/accepted without review/i.test(task.reason))
        return display("done", "Done: accepted without review", "good");
      // w8h-github-work-rest (W8f-left-2): closed by the person's Mark done because another
      // Forerunner's merged pull request did the same work: "Done in bob's merged pull request #7".
      const elsewhere = doneElsewhereLabel(task.reason);
      if (elsewhere) return display("done", elsewhere, "good");
      // w8g-github-work (W8f-left-1): accepted, its work kept on this computer until GitHub
      // answers and takes its pull request (a rework's too: its open pull request lacks it).
      // fixup-w8g-start-tail (review blocking 1): kept by the person's other computer, whose
      // Start opens it; this one's cannot, so the row never says "kept on this computer".
      // live-early fixup 3 (W8j-stf-sourcewords): GitHub's rate limit refused its pull request:
      // the row says the limit and when it lifts (the reason's words), never "once GitHub
      // answers".
      const kept = keptForPullRequest(task.reason);
      if (kept?.lifts)
        return ctx.keptThere?.has(task.id)
          ? display("done", PR_WAITS_THERE_LABEL, "good", {
              detail: prLimitThereDetail(kept.lifts),
            })
          : display("done", PR_LIMIT_LABEL, "good", { detail: prLimitDetail(kept.lifts) });
      if (kept)
        return ctx.keptThere?.has(task.id)
          ? display("done", PR_WAITS_THERE_LABEL, "good", { detail: PR_WAITS_THERE_DETAIL })
          : display("done", PR_WAITS_LABEL, "good", { detail: PR_WAITS_DETAIL });
      // w8g-start-tail (W8g-sm2-holdgone): that kept work is not on this computer any more, so
      // no pull request opens; the row says so once, in place of the promise.
      if (task.reason === PR_KEPT_GONE_REASON)
        return display("done", PR_KEPT_GONE_LABEL, "warn", { detail: PR_KEPT_GONE_DETAIL });
      // merge-in-app: a task whose pull request has a merge record says whether its work is in
      // main (before, "Done" whether or not anything was merged, and nothing said which).
      const merge = ctx.merges?.get(task.id);
      if (!merge) return display("done", "Done", "good");
      const waits = owedFolderWait(merge);
      if (waits) return waits;
      const sentence = merge.sentence.trim();
      const detail =
        sentence && !/press Merge on the Overview\.?$/.test(sentence) ? sentence : null;
      switch (merge.state) {
        case "merged":
          return mergedDisplay(merge);
        case "waiting_checks":
          // W15-68: a merge that waits because GitHub did not answer says so, not checks.
          if (merge.last_outcome === HOST_UNREACHABLE)
            return display("done", "Accepted · merges once GitHub answers", "good", { detail });
          // live-early fixup 2 (W8j-stf-sourcewords): GitHub's rate limit held the merge.
          if (merge.last_outcome === "rate_limited")
            return display("done", "Accepted · merges once GitHub's limit lifts", "good", {
              detail,
            });
          // F19 fixup: Stop all stopped the merge while it waited on GitHub.
          if (merge.last_outcome === MERGE_STOPPED_BY_STOP_ALL)
            return display("done", "Accepted · merges once you allow sessions again", "good", {
              detail,
            });
          return display("done", "Accepted · merges once GitHub's checks pass", "good");
        case "merging":
          return display("done", "Accepted · merging", "good");
        case "queued": {
          // An accept whose merge has not run yet: the automatic mode merges it by itself, as
          // the Overview's row says ("merging"); "You press Merge" leaves it for the click
          // (R-queuedwords, leftovers7-merge: before, every mode read "waiting for you").
          if (merge.approval !== "person")
            return ctx.mergeMode === "after_review" && sentence
              ? display("done", "Accepted · waits for the work it builds on", "good", { detail })
              : ctx.mergeMode === "after_review"
                ? display("done", "Accepted · merging", "good")
                : display("done", WAITING_FOR_YOUR_MERGE, "good");
          // The person's Merge, waiting its turn behind pull requests whose checks still run
          // (review, 2026-11-08: "Accepted · merging" for as long as those checks ran).
          const behind = mergesBehind(task, ctx);
          return behind.waitingOn.length && merge.pr_number
            ? display("done", mergesAfterLabel(behind.after), "good", {
                detail: mergesAfterSentence(merge.pr_number, behind.after, behind.waitingOn),
              })
            : display("done", "Accepted · merging", "good");
        }
        default: {
          // W14-5: a pull request that stopped merging cleanly (the conflict notice) says so; its
          // record's sentence names the branch it conflicts with and what to do.
          if (merge.last_outcome === "conflict") {
            const base = / conflicts with ([^\s:]+)/.exec(sentence)?.[1] ?? "main";
            return display("done", `Accepted · conflicts with ${base}`, "warn", { detail });
          }
          // W15-55: one label per outcome, as the Overview's row says it (design §2: one map);
          // before, every other outcome read "waiting for you to merge" (live check 2, F1).
          const said = LEFT_TO_YOU_LABELS[merge.last_outcome ?? ""];
          if (said) return display("done", said, "warn", { detail });
          return display("done", WAITING_FOR_YOUR_MERGE, "good", { detail });
        }
      }
    }
    case "failed": {
      const why = plainReason(task.reason);
      return display("failed", why ? `Failed: ${why}` : "Failed", "bad", {
        ...(card
          ? {
              detail: "Its card is in the Inbox.",
              blocker: {
                kind: "card",
                taskId: null,
                requestId: card.id,
                title: null,
                cardKind: cardKindOf(card),
              },
            }
          : {}),
      });
    }
    case "in_review":
      // w8f-words-fake (W8h-od3-taskrunning): reviewed by a session of the other computer that
      // was not seen lately: nothing here knows the critic still checks it.
      if (!card && ctx.gone?.has(task.id)) return goneDisplay(ctx.gone.get(task.id));
      // A review that ended without a verdict the work can follow (it failed, U-045, or an
      // earlier finding is still open) waits on its card: no critic is checking the work, and
      // only the card moves it (phase C review: it read "Being reviewed", and Cancel promised
      // to stop a review that was not running).
      if (card && cardKindOf(card) === "signoff")
        return display("answer", SIGNOFF_LABEL, "warn", {
          detail: SIGNOFF_DETAIL,
          blocker: {
            kind: "card",
            taskId: null,
            requestId: card.id,
            title: null,
            cardKind: "signoff",
          },
        });
      if (card && cardKindOf(card) === "retry")
        return display("answer", "Needs your decision", "warn", {
          detail: "Its card is in the Inbox: try again, mark it done anyway, or cancel it.",
          blocker: {
            kind: "card",
            taskId: null,
            requestId: card.id,
            title: null,
            cardKind: "retry",
          },
        });
      return display("review", "Being reviewed", "info", {
        detail: "The critic is checking the work.",
        ...(ctx.live ? { live: ctx.live(task.id) } : {}),
        ...(ctx.live?.(task.id) ? { cancelWork: cancelWorkOf(task, { liveReview: true }) } : {}),
      });
    case "claimed":
    case "in_progress": {
      // w8f-words-fake (W8h-od3-taskrunning, never cut): held by a session of the other computer
      // that was not seen within the claim's TTL: when it was last seen, never "Running" (the
      // bench's Tasks row read "Running · Agent, just now" under a bar that said "last seen").
      if (ctx.gone?.has(task.id)) return goneDisplay(ctx.gone.get(task.id));
      const run = ctx.runs.get(task.id);
      const agentName = task.claimed_by ? (ctx.agentNames.get(task.claimed_by) ?? null) : null;
      return display("running", "Running", "info", {
        agentName,
        // fixup2 live-early (W8j-lce-factdates sweep): the minutes on the row ("Running · Alice,
        // 12 min") count from the run in flight. Before, a task claimed before its run's row
        // was written counted from the task row's `updated_at` (every claim renewal, cost
        // booking or edit reset it to "just now"), and one whose latest run had ended (an
        // earlier failed try, the critic's review before a send-back) from that old run.
        // Without a run in flight it says no time, never a wrong one.
        since: run?.outcome === "running" ? run.created_at : null,
        ...(run?.specialist ? { detail: `The ${run.specialist} is working on it.` } : {}),
        cancelWork: cancelWorkOf(task, { running: true }),
      });
    }
    case "needs_human": {
      if (card && cardKindOf(card) === "budget")
        // Live walk 2 (B2): it read "Paused" with no card; the card asks to raise the budget.
        // C-36: a session's budget that stopped it twice says so. ADR 0112: every other stop at
        // a budget is a pause, named by the limit that stopped it.
        return display("answer", budgetPauseLabelOf(card.change_card), "warn", {
          detail: budgetPauseDetailOf(card.change_card),
          // W15-56: only when its run wrote something (`taskHeldWork`); a task paused before
          // any step wrote a file is only dropped ("Drops it.").
          ...(ctx.heldWork?.has(task.id)
            ? { cancelWork: cancelWorkOf(task, { paused: true }) }
            : {}),
          blocker: {
            kind: "card",
            taskId: null,
            requestId: card.id,
            title: null,
            cardKind: "budget",
            // U-111 (W8j-lce-captask-answer): a limit no answer lifts names the card's own
            // Settings link, so the row offers Open Settings, not Answer.
            ...settingsOf(card.change_card),
          },
        });
      if (card && cardKindOf(card) === "cannot_run")
        // Live walk 4: it read "Paused" with "Press Resume", and Resume only started the same
        // refusal again; its card says why and offers Try again once that is fixed.
        return display("answer", "Needs your decision: it could not run", "warn", {
          detail: "Its card is in the Inbox: fix what stopped it and try again, or cancel it.",
          blocker: {
            kind: "card",
            taskId: null,
            requestId: card.id,
            title: null,
            cardKind: "cannot_run",
          },
        });
      // C-21, L-9: accepted work waiting on the person's sign-off reads as its card does (Accept
      // the work, Send it back, Cancel task); the row offers Answer and Cancel.
      if (card && cardKindOf(card) === "signoff")
        return display("answer", SIGNOFF_LABEL, "warn", {
          detail: SIGNOFF_DETAIL,
          blocker: {
            kind: "card",
            taskId: null,
            requestId: card.id,
            title: null,
            cardKind: "signoff",
          },
        });
      if (card && cardKindOf(card) === "retry") {
        // Design §5 "Task row": "Needs your decision: tried 4 times [Answer]".
        const tried = /^tried \d+ times$/.test(plainReason(task.reason))
          ? `: ${plainReason(task.reason)}`
          : "";
        return display("answer", `Needs your decision${tried}`, "warn", {
          detail: "Its card is in the Inbox: try again, mark it done anyway, or cancel it.",
          blocker: {
            kind: "card",
            taskId: null,
            requestId: card.id,
            title: null,
            cardKind: "retry",
          },
        });
      }
      if (card) {
        // A questions card filed after the person went ahead without answering offers no Go
        // ahead without again (live L-3); the row offers what the card offers.
        const asked = card.change_card as { go_ahead?: unknown } | null | undefined;
        return display("answer", "Needs your answer", "warn", {
          detail: "Its card is in the Inbox.",
          blocker: {
            kind: "card",
            taskId: null,
            requestId: card.id,
            title: null,
            cardKind: "questions",
            ...(asked && typeof asked === "object" && asked.go_ahead === false
              ? { goAhead: false }
              : {}),
          },
        });
      }
      if (isPausedByPerson(task, false))
        return display("paused", "Paused by you", "neutral", {
          detail: "No session runs it until you press Resume.",
        });
      const why = plainReason(task.reason);
      return display("paused", "Paused", "warn", {
        detail: why
          ? `${why}. Press Resume to let a session run it.`
          : "Press Resume to let a session run it.",
      });
    }
    case "ready": {
      const notDone = task.depends_on
        .map((id) => ({ id, dep: ctx.tasks.get(id) }))
        .filter(({ dep }) => dep?.status !== "done");
      const stuck = notDone.find(
        ({ dep }) => !dep || dep.status === "failed" || dep.status === "cancelled",
      );
      if (stuck) {
        const title = stuck.dep ? shortTitle(stuck.dep.title) : null;
        const what = !stuck.dep
          ? "a task it waits for no longer exists"
          : stuck.dep.status === "failed"
            ? `"${title}" failed`
            : `"${title}" was cancelled`;
        return display("stuck", `Stuck: ${what}`, "bad", {
          detail: "No session runs it until that task is done or you change what it waits for.",
          blocker: {
            kind: "task",
            taskId: stuck.id,
            requestId: null,
            title: stuck.dep?.title ?? null,
          },
        });
      }
      const first = notDone[0];
      if (first?.dep) {
        const more = notDone.length > 1 ? ` and ${notDone.length - 1} more` : "";
        return display(
          "waiting",
          `Waiting for "${shortTitle(first.dep.title)}"${more}`,
          "neutral",
          {
            detail: "It runs once that is done.",
            blocker: { kind: "task", taskId: first.id, requestId: null, title: first.dep.title },
          },
        );
      }
      if (task.risk_tier >= FULL_REVIEW_TIER && ctx.sandboxReady === false)
        return display("docker", "Waiting for Docker", "warn", {
          // A consequence line: at most 100 characters (design §5 rule 1). A deploy or a data
          // migration keeps the full review (ADR 0104, the owner's decision 4): no light-review
          // way out is suggested for it.
          detail: SIGNOFF_SPECIALISTS.has(task.specialist ?? "")
            ? "A deploy or a migration keeps the full review, which needs Docker. Set it up in Settings."
            : "Full review needs Docker, not running on this computer. Set it up, or edit to a light review.",
          blocker: { kind: "docker", taskId: null, requestId: null, title: null },
        });
      // U-078: no Claude credential that may run it can now; at the credential's reset, or once
      // a new key is saved, the person's session goes on, else it runs at the next Start (S-10;
      // never "Failed: no billing source").
      // Only a task that waited says so (the leftovers of wave 7): under "Wait" a task whose
      // first choice can serve runs, so the project's wait is not every ready task's.
      // w8g-github-work (W8f-left-1): it could not begin because GitHub did not answer.
      // w8h-github-words (W8g-ghw2-filter): its own key, so the Status filter lists it as
      // "Waiting for GitHub", never under "Waiting for a task".
      if (task.reason === GITHUB_WAIT_REASON)
        return display("github", GITHUB_WAIT_LABEL, "warn", { detail: GITHUB_WAIT_DETAIL });
      // w8f-words-fake (W8h-ghwd-credfilter): its own key, so the Status filter lists it as
      // "Waiting for Claude", never under "Waiting for a task".
      if (ctx.credentialWait && task.reason === CREDENTIAL_WAIT_REASON)
        return display("claude", ctx.credentialWait.label, "warn", {
          detail: ctx.credentialWait.detail,
        });
      // R0-16 (U-116, spec I.5): past 80% of this month's cap or the project's budget no session
      // starts a new task; the row says so and what lets it start (Open Settings), as the
      // session's result does. Before, it said "Ready" while no Start would run it.
      if (ctx.moneyLine)
        return display("cap", `Waits: ${lineLimitWords(ctx.moneyLine.level)} is past 80%`, "warn", {
          detail: lineSentence(ctx.moneyLine.level, ctx.moneyLine.capUsdMicro),
          ...(ctx.heldWork?.has(task.id)
            ? { cancelWork: cancelWorkOf(task, { paused: true }) }
            : {}),
          // Open Settings goes where the limit is raised (the project's budget is under Other
          // settings, as its budget card links it).
          blocker: {
            kind: "limit",
            taskId: null,
            requestId: null,
            title: null,
            settings: lineSettingsLink(ctx.moneyLine.level),
          },
        });
      // P7-20: work in progress from a paused run is set aside by a Cancel (before: "Drops it.").
      return display(
        "ready",
        "Ready",
        "neutral",
        ctx.heldWork?.has(task.id) ? { cancelWork: cancelWorkOf(task, { paused: true }) } : {},
      );
    }
  }
}

/**
 * The order a session runs the project's tasks in (design §3.5 "rows in run order"): a task
 * after every task it waits for, and among those free to go, higher priority first, then the
 * older first. Stable whatever the statuses, so rows do not jump while work runs. A cycle (the
 * daemon refuses new ones) falls back to priority order for the tasks on it.
 */
export function runOrder<T extends Pick<TaskRow, "id" | "depends_on" | "priority" | "created_at">>(
  tasks: readonly T[],
): T[] {
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const rank = (a: T, b: T) =>
    b.priority - a.priority || a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id);
  const waitsFor = new Map(
    tasks.map((t) => [t.id, new Set(t.depends_on.filter((d) => byId.has(d) && d !== t.id))]),
  );
  const out: T[] = [];
  const placed = new Set<string>();
  while (out.length < tasks.length) {
    const free = tasks
      .filter((t) => !placed.has(t.id))
      .filter((t) => [...(waitsFor.get(t.id) ?? [])].every((d) => placed.has(d)))
      .sort(rank);
    const next = free[0] ?? tasks.filter((t) => !placed.has(t.id)).sort(rank)[0];
    if (!next) break;
    out.push(next);
    placed.add(next.id);
  }
  return out;
}

const capitalFirst = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
