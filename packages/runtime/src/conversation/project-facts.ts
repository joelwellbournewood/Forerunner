import type {
  ChangeLogRow,
  HumanRequestRow,
  MergeRecordRow,
  ProjectRow,
  SessionRow,
  StateStore,
  TaskRow,
} from "@forerunner/state";
import { TASK_DISPLAY_FILTERS } from "../daemon/api-types.ts";
import { requestWords } from "../daemon/request-words.ts";
import { resultAfterWait } from "../daemon/run-indicator.ts";
import { sandboxCardMove, sandboxCardTaskId } from "../daemon/sandbox-wiring.ts";
import { outcomeOfHandoff } from "../daemon/session-list.ts";
import {
  findingAsk,
  loadTaskDisplayContext,
  plainReason,
  reviewSentence,
  runOrder,
  taskDisplay,
} from "../daemon/task-display.ts";
import { POINTS_SHOWN } from "../daemon/task-words.ts";
import {
  MERGED_THROUGH,
  type MergeMode,
  mergeModeOf,
  throughNumberOf,
} from "../loop/merge-mode.ts";
import { type AtWork, foldAtWork } from "../session/at-work.ts";
import { plannedTogether, sideBySideOf, sideBySideWords } from "../session/beside.ts";
import type { IntakeState } from "../session/intake.ts";
import { usdWords } from "../session/money-words.ts";
import { elsewhereOf, goneComputerWhat } from "../session/recovery.ts";
import { type LastSessionOutcome, stopWords } from "../session/result.ts";
import { repositoryOfLink } from "../sources/locators.ts";
import {
  ANSWER_CARD_KEYS,
  blockedFindingsAnswer,
  budgetStopAnswer,
  cannotRunAnswer,
  personQuestionsAnswer,
  signoffAnswer,
} from "../wiring/request-answers.ts";

/**
 * What the chat knows about a project on every turn (design §3.9, core-experience.md): the
 * project's tasks with their status in the person's words (§2), what each waits for and why it
 * failed; the last session's result by name; the open cards in full; what runs now; where the
 * files are. Before (the 2026-11-01 walks), the chat got the first 160 characters of a stale
 * summary, open requests cut at 80 characters and no task list, so "what failed and why?" and
 * "what is left?" could not be answered. These blocks go into the turn's volatile part (they
 * change with the work), never into the cached system prefix.
 *
 * The texts are for the model: task titles in quotes, statuses in words, no internal ids except
 * a card's short reference, which the `request_answer` tool needs and the person never sees.
 */

/** Tasks listed by name in a turn's context at most; the rest are counted. */
export const CONTEXT_TASKS_MAX = 40;

/** The `en-GB` formatter of one zone, or null when the platform does not know the zone. */
function dayFormatter(timeZone: string): Intl.DateTimeFormat | null {
  try {
    return new Intl.DateTimeFormat("en-GB", {
      timeZone,
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });
  } catch {
    return null;
  }
}

/**
 * The person's own day and time for the chat's `# Now` (d1109-chat-guard, ADR 0114, D3-6):
 * "Monday 9 November 2026, 23:30 (Europe/Zurich)", from `human.timezone`, beside the UTC `now`
 * the facts already carry. "Yesterday", "last week" and "on Monday" are the person's days:
 * before, the facts gave only the UTC timestamp and the stored zone was unused. A zone the
 * platform does not know is read as UTC and named so. The line goes into the turn's volatile
 * part, so the cached prefix does not move.
 */
export function todayLine(timeZone: string, nowMs: number): string {
  const zone = timeZone.trim();
  const fmt = (zone && dayFormatter(zone)) || dayFormatter("UTC");
  const named = zone && dayFormatter(zone) ? zone : "UTC";
  const parts = Object.fromEntries(
    (fmt as Intl.DateTimeFormat).formatToParts(new Date(nowMs)).map((p) => [p.type, p.value]),
  );
  return `${parts.weekday} ${parts.day} ${parts.month} ${parts.year}, ${parts.hour}:${parts.minute} (${named})`;
}

const quote = (s: string) => `"${s.replace(/\s+/g, " ").trim()}"`;

/**
 * live-early (W8j-lce-factdates): a day as the facts give it, "27 Oct", in the person's zone (a
 * zone the platform does not know is read as UTC), or "" for a time that does not parse. The
 * facts' past lines carry it so the answer can name when something happened: before, 7 of 10
 * right answers about the past had no day (live check on 7fd4024d, as in live check 4).
 */
export function factMinute(iso: string, timeZone = "UTC"): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return "";
  const of = (zone: string) =>
    new Intl.DateTimeFormat("en-GB", { timeZone: zone, hour: "2-digit", minute: "2-digit" });
  let fmt: Intl.DateTimeFormat;
  try {
    fmt = of(timeZone.trim() || "UTC");
  } catch {
    fmt = of("UTC");
  }
  return `${factDay(iso, timeZone)}, ${fmt.format(new Date(ms))}`;
}
export function factDay(iso: string | null | undefined, timeZone = "UTC"): string {
  const ms = Date.parse(iso ?? "");
  if (!Number.isFinite(ms)) return "";
  const of = (zone: string) => {
    try {
      return new Intl.DateTimeFormat("en-GB", { timeZone: zone, day: "numeric", month: "short" });
    } catch {
      return null;
    }
  };
  const fmt = of(timeZone.trim() || "UTC") ?? (of("UTC") as Intl.DateTimeFormat);
  return fmt.format(new Date(ms)).replace(/\.$/, "");
}

/**
 * A badge's words as a status in the facts (live-early W8j-lce-quotedstatus): "status: accepted,
 * waiting for you to merge". Before, "Accepted · waiting for you to merge" stood right after the
 * quoted title, and the live model wrote 'The "Accepted" FAQ task'. A label that opens with a
 * title in quotes keeps it.
 */
export function statusWords(label: string): string {
  const said = label.replace(/\s+·\s+/g, ", ").trim();
  return said.startsWith('"') ? said : said.charAt(0).toLowerCase() + said.slice(1);
}

/** The count words of each Tasks tab group (`stateCounts`). */
const COUNT_WORDS: Readonly<Record<string, string>> = {
  running: "running",
  review: "being reviewed",
  answer: "need your answer",
  ready: "ready to run",
  waiting: "waiting for a task",
  stuck: "stuck",
  docker: "waiting for Docker",
  paused: "paused",
  failed: "failed",
  draft: "draft",
  cancelled: "cancelled",
  held: "waiting for another Forerunner",
  github: "waiting for GitHub",
  gone: "on your other computer, not seen lately",
  claude: "waiting for Claude",
};

/** The Tasks tab's words for a finished task whose pull request waits for the person. */
const WAITS_FOR_MERGE = /waiting for (?:you to merge|your merge)/i;

/**
 * Each state's count as the Tasks tab groups them, in its Status filter's order, the done ones
 * together as the tab counts them: "4 done (1 waiting for you to merge, 1 merged), 9 ready to
 * run". Before, "2 done and 1 merged" stood beside a tab that said 4 done (F-state, ADR 0129).
 */
export function stateCounts(shown: readonly { key: string; label: string }[]): string {
  const order = TASK_DISPLAY_FILTERS.map((f) => f.key as string);
  const tally = (words: readonly string[]) =>
    [...new Set(words)].map((w) => ({ w, n: words.filter((x) => x === w).length }));
  const groups = [...new Set(shown.map((d) => d.key))].sort((a, b) => {
    const at = (k: string) => (order.includes(k) ? order.indexOf(k) : order.length);
    return at(a) - at(b);
  });
  return groups
    .flatMap((key) => {
      const own = shown.filter((d) => d.key === key);
      if (key !== "done")
        return tally(own.map((d) => COUNT_WORDS[key] ?? statusWords(d.label))).map(
          ({ w, n }) => `${n} ${w}`,
        );
      // What a done task still waits for, or that it is merged; "done" alone says nothing more.
      const parts = tally(
        own.map((d) =>
          statusWords(d.label.replace(/^Accepted\s+·\s+/, ""))
            .replace(/[,:(].*$/, "")
            .trim(),
        ),
      ).filter(({ w }) => w !== "done");
      return [
        `${own.length} done${parts.length ? ` (${parts.map(({ w, n }) => `${n} ${w}`).join(", ")})` : ""}`,
      ];
    })
    .join(", ");
}

/**
 * Each task's earlier titles (task.update's renames in the change log, newest 1,000 changes), by
 * task id: what recall's task hits, task_get and (l4-chat-answers) the facts' task lines name.
 */
export async function earlierTitlesOf(
  store: Pick<StateStore, "changeLog">,
  projectId: string,
): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  for (const [id, renames] of renamesIn(await changesOf(store, projectId)))
    out.set(
      id,
      renames.map((r) => r.title),
    );
  return out;
}

/** The project's newest 1,000 changes, newest first: what the renames and the days are read from. */
function changesOf(
  store: Pick<StateStore, "changeLog">,
  projectId: string,
): Promise<ChangeLogRow[]> {
  return store.changeLog.forProject(projectId, { limit: 1000 });
}

/** Each task's renames (the earlier title and when it changed), newest first. */
function renamesIn(changes: readonly ChangeLogRow[]): Map<string, { title: string; at: string }[]> {
  const out = new Map<string, { title: string; at: string }[]>();
  for (const r of changes) {
    const before = r.before as { task_id?: unknown; title?: unknown } | null;
    const after = r.after as { title?: unknown } | null;
    if (!before || typeof before.task_id !== "string" || typeof before.title !== "string") continue;
    if (
      typeof after?.title !== "string" ||
      after.title === before.title ||
      r.undo_state === "undone"
    )
      continue;
    const list = out.get(before.task_id) ?? [];
    if (!list.some((x) => x.title === before.title))
      list.push({ title: before.title, at: r.created_at });
    out.set(before.task_id, list);
  }
  return out;
}

/** The statuses a task line names a day for, and the list of a session's result that names each. */
const DAY_LISTS = { done: "done", failed: "failed", cancelled: "cancelled" } as const;
type DayStatus = keyof typeof DAY_LISTS;
const isDayStatus = (s: string): s is DayStatus => Object.hasOwn(DAY_LISTS, s);

/** Sessions read for the days at most, newest first. */
const DAY_SESSIONS_MAX = 500;

/** The status moves one change made: each task it moved, the status it left and the one it reached. */
function statusMoves(r: ChangeLogRow): { taskId: string; from: string; to: string }[] {
  const befores = Array.isArray(r.before) ? r.before : [r.before];
  const afters = Array.isArray(r.after) ? r.after : [r.after];
  const out: { taskId: string; from: string; to: string }[] = [];
  befores.forEach((b, i) => {
    const before = (b && typeof b === "object" && !Array.isArray(b) ? b : {}) as {
      task_id?: unknown;
      status?: unknown;
    };
    const a = afters[i];
    const after = (a && typeof a === "object" && !Array.isArray(a) ? a : {}) as {
      task_id?: unknown;
      status?: unknown;
    };
    const taskId = typeof before.task_id === "string" ? before.task_id : after.task_id;
    if (typeof taskId !== "string") return;
    if (typeof before.status !== "string" || typeof after.status !== "string") return;
    if (before.status !== after.status) out.push({ taskId, from: before.status, to: after.status });
  });
  return out;
}

/** An Undo's own row (it puts back what its change moved; the change itself is marked undone). */
const isUndoRow = (r: ChangeLogRow): boolean =>
  r.commands.some((c) => !!c && typeof c === "object" && (c as { name?: unknown }).name === "undo");

/** Answered cards read for the days at most, newest first. */
const DAY_CARDS_MAX = 1000;

/**
 * Where an answered Inbox card moved its task, read with the card's own reader (the one its
 * producer acts on): Cancel task cancels it, Mark done anyway (a retry card's accept) marks it
 * done, and Try again, Send it back, Continue or the person's answers put it back to work (`out`).
 * Null for a card that moves no task this way. fixup-live-early (the bench walk of B3): these
 * answers leave no row in Changes and no session, so a task cancelled from its card had no day.
 * live-early fixup 2 (W8j-lce-factdates, N4): the Docker card's Cancel task too
 * (`sandboxCardMove`, the reader `syncAnswers` applies it with); before, it was not read, and a
 * task cancelled from it had no day.
 */
function cardMove(r: HumanRequestRow): DayStatus | "out" | null {
  const card = r.change_card;
  const key =
    card && typeof card === "object" && !Array.isArray(card)
      ? (card as { key?: unknown }).key
      : undefined;
  if (typeof key !== "string") return null;
  const sandbox = sandboxCardMove(r);
  if (sandbox) return sandbox;
  const k = ANSWER_CARD_KEYS;
  if (key === k.signoff) {
    const a = signoffAnswer(r.answer);
    return a === "accept" ? "done" : a === "cancel" ? "cancelled" : a === "revise" ? "out" : null;
  }
  if (key === k.blockedFindings || key === k.reviewFailed) {
    const a = blockedFindingsAnswer(r.answer);
    return a === "accept" ? "done" : a === "cancel" ? "cancelled" : a === "rework" ? "out" : null;
  }
  if (key === k.budgetStop) {
    const a = budgetStopAnswer(r.answer);
    return a === "cancel" ? "cancelled" : a === "continue" ? "out" : null;
  }
  if (key === k.cannotRun) {
    const a = cannotRunAnswer(r.answer);
    return a === "cancel" ? "cancelled" : a === "retry" ? "out" : null;
  }
  if (key.startsWith(k.personQuestionsPrefix)) {
    const a = personQuestionsAnswer(r.answer);
    return a?.kind === "cancel" ? "cancelled" : a ? "out" : null;
  }
  return null;
}

/**
 * fixup-live-early (review B3): when each done, failed or cancelled task reached the status it
 * has now, by task id, from the records of that move: a change in Changes that moved it there (a
 * cancel, a Mark done, an agent's move through a command; never one undone, never an Undo's own
 * row), the result of a session that names it done, failed or cancelled (the session's end) and
 * an Inbox card whose answer moved it there (Cancel task, Mark done anyway: when it was answered;
 * `cardMove`). The newest such record is the day, unless a later change or card answer moved it
 * out of that status (a Try again, a Redo): its record is then of an earlier time it had that
 * status, and no day is said. A task written in its status and never changed since reached it
 * when it was written. Before, the day was the row's last change (`updated_at`), which a rename,
 * a wait set in the drawer or a claim released moves: the CSS task that failed on 27 Oct read
 * "failed 11 Nov" once renamed on 11 Nov. With no record there is no day, never a wrong one.
 */
async function reachedStatusAt(
  store: Pick<StateStore, "session" | "humanRequest">,
  projectId: string,
  rows: readonly TaskRow[],
  changes: readonly ChangeLogRow[],
): Promise<Map<string, string>> {
  const status = new Map<string, DayStatus>();
  for (const t of rows) if (isDayStatus(t.status)) status.set(t.id, t.status);
  const out = new Map<string, string>();
  if (!status.size) return out;
  const reached = new Map<string, string>();
  const left = new Map<string, string>();
  const newest = (m: Map<string, string>, id: string, at: string) => {
    const was = m.get(id);
    if (!was || at > was) m.set(id, at);
  };
  for (const r of changes) {
    if (r.undo_state === "undone" || isUndoRow(r)) continue;
    for (const m of statusMoves(r)) {
      const now = status.get(m.taskId);
      if (now && m.to === now) newest(reached, m.taskId, r.created_at);
      else if (now && m.from === now) newest(left, m.taskId, r.created_at);
    }
  }
  for (const s of await store.session.forProject(projectId, { limit: DAY_SESSIONS_MAX })) {
    if (!s.ended_at) continue;
    const outcome = outcomeOfHandoff(s.handoff);
    for (const st of Object.keys(DAY_LISTS) as DayStatus[]) {
      // A session written before its result was kept names only the tasks it did, by id.
      const listed: unknown[] = outcome
        ? ((outcome[DAY_LISTS[st]] as unknown[] | undefined) ?? [])
        : st === "done"
          ? handoffDoneIds(s.handoff)
          : [];
      for (const t of listed) {
        const id = typeof t === "string" ? t : (t as { id?: unknown } | null)?.id;
        if (typeof id === "string" && status.get(id) === st) newest(reached, id, s.ended_at);
      }
    }
  }
  const cards = await store.humanRequest.list(
    { project_id: projectId, status: "answered" },
    { orderBy: "answered_at desc", limit: DAY_CARDS_MAX },
  );
  for (const r of cards) {
    // A card's task: its `task_id`; a Docker card of one task written without it names it in
    // its own list (N4: the reader `syncAnswers` cancels with).
    const taskId = sandboxCardTaskId(r);
    const now = taskId ? status.get(taskId) : undefined;
    if (!taskId || !now || !r.answered_at) continue;
    const move = cardMove(r);
    if (move === now) newest(reached, taskId, r.answered_at);
    else if (move === "out") newest(left, taskId, r.answered_at);
  }
  for (const t of rows) {
    if (!status.has(t.id)) continue;
    const at = reached.get(t.id) ?? (t.version === 1 ? t.created_at : undefined);
    const gone = left.get(t.id);
    if (at && !(gone && gone > at)) out.set(t.id, at);
  }
  return out;
}

/**
 * live-early fixup 2 (W8j-lce-factdates, N2): the day each task's present state happened, by task
 * id, for every reader that dates a task to the person or the model (the facts' task lines,
 * recall's task hits): a merged task's merge (its merge record's `merged_at`, N3: GitHub's
 * `merged_at` where it was read, else when Forerunner recorded the merge), any other done, failed
 * or cancelled task's move there (`reachedStatusAt`). A task absent from the map has no record of
 * that day (a record merged before migration 15), and no day is said for it; never a row's last
 * change (`updated_at`: a take-out asked or closed, a rebuild owed, a rename moved it).
 */
export async function taskDaysOf(
  store: Pick<StateStore, "session" | "humanRequest">,
  projectId: string,
  rows: readonly TaskRow[],
  changes: readonly ChangeLogRow[],
  merges:
    | ReadonlyMap<
        string,
        Pick<MergeRecordRow, "state"> & Partial<Pick<MergeRecordRow, "merged_at">>
      >
    | undefined,
): Promise<Map<string, string>> {
  const reached = await reachedStatusAt(store, projectId, rows, changes);
  const out = new Map<string, string>();
  for (const t of rows) {
    const m = merges?.get(t.id);
    // A merged task's day is its merge's (the task row changed when it was accepted), or none
    // when the record does not say when: never the accept's day nor a later write's.
    const day = m?.state === "merged" ? (m.merged_at ?? undefined) : reached.get(t.id);
    if (day) out.set(t.id, day);
  }
  return out;
}

/** The ids an older session row lists as done (`handoff.done`), before its result was kept. */
function handoffDoneIds(handoff: unknown): string[] {
  if (!handoff || typeof handoff !== "object" || Array.isArray(handoff)) return [];
  const v = (handoff as { done?: unknown }).done;
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
}

/** One task's line: title, status in words, what it waits for, why it failed or stopped, the critic. */
async function taskLine(
  store: Pick<StateStore, "review" | "finding">,
  t: TaskRow,
  label: string,
  taskOf: (id: string) => Pick<TaskRow, "title" | "status"> | undefined,
  earlier: readonly { title: string; at: string }[] = [],
  timeZone = "UTC",
  /**
   * When it reached its state (`reachedStatusAt`; a merged task's merge), or null when no record
   * says it: never the row's last change.
   */
  at: string | null = null,
  /** What it cost, its reviews included, and what the review that accepted it left. */
  more: { spentUsdMicro?: number; points?: readonly string[] } = {},
): Promise<string> {
  // l4-chat-answers (L4-chat-101): a renamed task names its earlier title, so "what happened to
  // the README task?" is answered from the facts after "Write the README" became "Write the
  // guide" (live check 4: "There is no README task"). live-early (W8j-lce-factdates): with the
  // day it was renamed.
  const renamed = earlier[0] ? factDay(earlier[0].at, timeZone) : "";
  const was = earlier.length
    ? ` (earlier ${earlier
        .slice(0, 2)
        .map((e) => quote(e.title))
        .join(", ")}${renamed ? `, renamed ${renamed}` : ""})`
    : "";
  // live-early (W8j-lce-quotedstatus): the status after "status:", never right after the title.
  const parts = [`- ${quote(t.title)}${was}: status: ${statusWords(label)}`];
  // live-early (W8j-lce-factdates): the day a task failed, was cancelled, accepted or merged.
  const day = factDay(at, timeZone);
  if (day && t.status === "failed") parts.push(`failed ${day}`);
  else if (day && t.status === "cancelled") parts.push(`cancelled ${day}`);
  else if (day && t.status === "done")
    parts.push(`${/^merged\b/i.test(label) ? "merged" : "finished"} ${day}`);
  // live-early (W8j-lce-leftstale): a wait that is met is said as met. Before, every open task
  // read 'waits for "X"' after X was done, and chat said the CHANGELOG task "waits for the README
  // line to be merged" while the Tasks tab said Ready.
  if (t.status !== "done" && t.status !== "cancelled") {
    const deps = t.depends_on
      .map((id) => taskOf(id))
      .filter((x): x is Pick<TaskRow, "title" | "status"> => !!x);
    const open = deps.filter((d) => d.status !== "done" && d.status !== "cancelled");
    const met = deps.filter((d) => d.status === "done");
    // The status may already name it ("waiting for "X""): said once.
    const said = open.map((d) => quote(d.title));
    if (said.length && !said.every((q) => label.includes(q)))
      parts.push(`waits for ${said.join(", ")}`);
    if (met.length)
      parts.push(
        `its wait for ${met.map((d) => quote(d.title)).join(", ")} is met (${met.length > 1 ? "they are" : "it is"} done)`,
      );
  }
  if (["failed", "needs_human"].includes(t.status) && t.reason.trim()) {
    const why = plainReason(t.reason, 300);
    if (why && !label.includes(why)) parts.push(`reason: ${why}`);
  }
  if (t.specialist)
    parts.push(t.specialist === "person" ? "done by you" : `by the ${t.specialist}`);
  if (t.attempt > 0 && !["draft", "ready"].includes(t.status)) {
    const review = await store.review.latestForTask(t.id);
    if (review) parts.push(`critic: ${reviewSentence(review.verdict).replace(/\.$/, "")}`);
    // A review can accept and still leave points; without them chat said there were none.
    if (more.points?.length)
      parts.push(
        `points it left: ${more.points
          .slice(0, POINTS_SHOWN)
          .map((p) => p.replace(/[.\s]+$/, ""))
          .join(" / ")}`,
      );
    // What the critic still asks for, in its words: the "why" behind a send-back or a failure.
    if (t.status !== "done") {
      const open = review ? await store.finding.openFor(t.id) : [];
      // What it found when it named no fix, never the placeholder (`findingAsk`, L3-research-3).
      const asked = open[0] ? plainReason(findingAsk(open[0]), 200) : "";
      if (asked) parts.push(`still asked for: ${asked}`);
    }
  }
  if (t.budget_usd_micro > 0) parts.push(`its own budget: ${usdWords(t.budget_usd_micro)}`);
  if (more.spentUsdMicro) parts.push(`cost: ${usdWords(more.spentUsdMicro)}`);
  return parts.join("; ");
}

/**
 * `# Tasks`: every task of the project in run order (at most `max` by name), each with its
 * status as the person sees it. A project with none says `empty` ("(no tasks yet)" by default;
 * `emptyTasksLine` while the plan from the brief is not approved).
 */
export async function tasksBlock(
  store: StateStore,
  projectId: string,
  opts: {
    sandboxReady?: boolean | null;
    max?: number;
    heading?: string;
    empty?: string;
    /**
     * fixup-w8g-start-tail: this install's device, so a pull request the person's other
     * computer kept reads as the Tasks row says it there ("opens on your other computer").
     */
    here?: { deviceId: string | null } | undefined;
    /** live-early (W8j-lce-factdates): the person's zone, for the days on past lines. */
    timezone?: string | undefined;
    /** Filled with the titles whose pull request waits for the person's Merge. */
    mergesWaiting?: string[];
  } = {},
): Promise<string> {
  const rows = await store.task.forProject(projectId, {}, { limit: 10_000 });
  if (!rows.length) return `${opts.heading ?? "# Tasks"}\n${opts.empty ?? "(no tasks yet)"}`;
  const ctx = await loadTaskDisplayContext(store, rows, opts.sandboxReady ?? null, opts.here);
  const ordered = runOrder(rows);
  const byId = new Map(rows.map((t) => [t.id, t]));
  const changes = await changesOf(store, projectId);
  const earlier = renamesIn(changes);
  const days = await taskDaysOf(store, projectId, rows, changes, ctx.merges);
  const spent = new Map(
    (await store.costLedger.byTaskOf(projectId)).map((b) => [b.key, b.usd_micro]),
  );
  const max = opts.max ?? CONTEXT_TASKS_MAX;
  const shown = new Map(ordered.map((t) => [t.id, taskDisplay(t, ctx)]));
  for (const t of ordered)
    if (WAITS_FOR_MERGE.test(shown.get(t.id)?.label ?? "")) opts.mergesWaiting?.push(t.title);
  const lines: string[] = [];
  for (const t of ordered.slice(0, max))
    lines.push(
      await taskLine(
        store,
        t,
        shown.get(t.id)?.label ?? "",
        (id) => byId.get(id),
        earlier.get(t.id),
        opts.timezone,
        // A merged task's day is its merge's; any other's is when it reached its status
        // (fixup-live-early, review B3; `taskDaysOf`).
        days.get(t.id) ?? null,
        { spentUsdMicro: spent.get(t.id) ?? 0, points: ctx.points?.get(t.id)?.points ?? [] },
      ),
    );
  // live-early (W8j-lce-readycount): the counts as the Tasks tab groups them, so they add up to
  // the tab's total; and the figure Home and the Overview show, which leaves cancelled tasks out.
  const all = [...shown.values()];
  const cancelled = all.filter((d) => d.key === "cancelled").length;
  const done = all.filter((d) => d.key === "done").length;
  const head = `${opts.heading ?? "# Tasks"} (run order; ${all.length} in all: ${stateCounts(all)}${
    cancelled
      ? `; Home and the Overview say "${done} of ${all.length - cancelled} done", without the cancelled ${cancelled === 1 ? "one" : "ones"}`
      : ""
  })`;
  const more = ordered.length > max ? [`(and ${ordered.length - max} more not listed)`] : [];
  // ADR 0136: which of the waiting tasks the app will run at the same time.
  const project = await store.project.get(projectId);
  const atOnce = sideBySideOf(project?.settings);
  const together = plannedTogether(
    ordered.filter((t) => t.status === "ready" || t.status === "draft"),
    atOnce,
  )
    .filter((ids) => ids.length > 1)
    .slice(0, 10)
    .map((ids) => ids.map((id) => quote(byId.get(id)?.title ?? "")).join(" and "));
  const beside = together.length
    ? [`Planned to run at the same time (${sideBySideWords(atOnce)}): ${together.join("; ")}.`]
    : [];
  return [head, ...lines, ...more, ...beside].join("\n");
}

function outcomeOf(project: ProjectRow): {
  summary?: string;
  endedAt?: string;
  outcome?: LastSessionOutcome;
  nextSteps: string[];
} {
  const cache = (project.summary_cache ?? {}) as {
    last_session?: { summary?: unknown; ended_at?: unknown; outcome?: unknown };
    next_steps?: unknown;
  };
  const last = cache.last_session;
  const outcome =
    last?.outcome && typeof last.outcome === "object"
      ? (last.outcome as LastSessionOutcome)
      : undefined;
  return {
    ...(typeof last?.summary === "string" ? { summary: last.summary } : {}),
    ...(typeof last?.ended_at === "string" ? { endedAt: last.ended_at } : {}),
    ...(outcome ? { outcome } : {}),
    nextSteps: Array.isArray(cache.next_steps)
      ? cache.next_steps.filter((s): s is string => typeof s === "string")
      : [],
  };
}

const names = (l: readonly { title: string }[] | undefined) => (l ?? []).map((t) => quote(t.title));

/**
 * `# Last session` with its result as it holds now (l4-chat-answers, L4-chat-103): the stored
 * result read through `resultAfterWait`, as the Overview, the session page and the Inbox read it,
 * so after Cancel the chat model is never told "...; then your session goes on." (live check 4,
 * L4-creds-8: chat's facts and "summary" still said it after the person cancelled the wait).
 */
export async function lastSessionNow(
  store: StateStore,
  project: ProjectRow,
  /**
   * fixup-w8g-start-tail: this install's device (`resultAfterWait`'s `here`); live-early
   * (W8j-lce-factdates): with the person's zone, the day the header names.
   */
  here?: { deviceId: string | null; timezone?: string | undefined },
): Promise<string> {
  const cache = (project.summary_cache ?? {}) as {
    last_session?: { summary?: unknown; ended_at?: unknown };
  };
  const stored = cache.last_session?.summary;
  const zone = here?.timezone;
  if (typeof stored !== "string" || !stored) return lastSessionBlock(project, zone);
  const since =
    typeof cache.last_session?.ended_at === "string" ? cache.last_session.ended_at : null;
  const now = await resultAfterWait(store, project.id, since, stored, here).catch(() => stored);
  if (now === stored) return lastSessionBlock(project, zone);
  const shown = {
    ...project,
    summary_cache: {
      ...(project.summary_cache as object),
      last_session: { ...(cache.last_session as object), summary: now },
    },
  } as ProjectRow;
  return lastSessionBlock(shown, zone);
}

/**
 * `# Last session`: the result the person saw (at most three lines, written by the engine) and
 * its lists by name: what was done, what failed and why, what needs the person, what is left.
 * Empty before the project's first session. The chat reads it through `lastSessionNow`.
 */
export function lastSessionBlock(project: ProjectRow, timeZone = "UTC"): string {
  const o = outcomeOf(project);
  // Before the first session: what is planned next (the intake writes it), if anything.
  if (!o.summary && !o.outcome)
    return o.nextSteps.length ? `# Next\nNext: ${o.nextSteps.map(quote).join(", ")}` : "";
  // live-early (W8j-lce-factdates): the day it ended in the person's zone, as the other past
  // lines name it (before, the UTC timestamp, a day off near midnight in Zurich).
  const ended = factDay(o.endedAt, timeZone);
  const lines = [`# Last session${ended ? ` (ended ${ended})` : ""}`];
  if (o.summary) lines.push(`Result: ${o.summary.replace(/\s*\n\s*/g, " ").trim()}`);
  const out = o.outcome;
  if (out) {
    if (out.done?.length) lines.push(`Done: ${names(out.done).join(", ")}`);
    for (const f of out.failed ?? [])
      lines.push(`Failed: ${quote(f.title)}${f.reason ? `: ${plainReason(f.reason, 300)}` : ""}`);
    if (out.needsYou?.length) lines.push(`Needs the person: ${names(out.needsYou).join(", ")}`);
    // budget-resume: paused at a budget, its card offers Continue or Cancel; a run that heard the
    // wrap-up paused before the limit ran out, as the Result line says (L3-research-2).
    // l4-chat-carried (L4c-left-5, L4-money-111's sibling): a task whose work is done and whose
    // review waits for room is no pause at its budget, as the Result line and its card say.
    for (const p of out.paused ?? [])
      lines.push(
        p.reviewWaits
          ? `Review waits: ${quote(p.title)} is done; its review waits for room in ${p.limit}`
          : p.before
            ? `Paused: ${quote(p.title)} before ${p.limit} ran out`
            : `Paused: ${quote(p.title)} at ${p.limit}`,
      );
    if (out.leftOver?.length) lines.push(`Not reached: ${names(out.leftOver).join(", ")}`);
    if (out.waitingForDocker?.length)
      lines.push(`Waiting for Docker: ${names(out.waitingForDocker).join(", ")}`);
    // In words (design §5.6; phase E: before, the raw reason, "Ended because: plan awaiting
    // approval"); a session that simply ran out of work says nothing more.
    const ended = out.stopReason ? stopWords(out.stopReason, out) : "";
    if (ended) lines.push(`How it ended: ${ended}`);
    if (typeof out.spentUsdMicro === "number" && out.spentUsdMicro > 0)
      // A01 fix-up 2: above zero under a cent "less than $0.01", never "$0.00".
      lines.push(`Spent: ${usdWords(out.spentUsdMicro)}`);
  }
  if (o.nextSteps.length) lines.push(`Next: ${o.nextSteps.map(quote).join(", ")}`);
  return lines.join("\n");
}

/**
 * `# Working now`: the agent's running session on this project (or any, when no project is
 * given): its task in flight with the specialist, since when, and how far the plan is.
 * w8h-own-devices-rest (W8g-od2-sessionpage): with `here` (this computer's device and the
 * person's zone), a session another of the person's devices runs says where it runs and that this
 * computer cannot stop it; one whose computer was not seen within the claim's TTL says when it
 * was last seen and is never said to run (exact text tested). Before, chat was told "is running"
 * for a gone computer's session.
 */
export async function workingNowBlock(
  store: StateStore,
  agentId: string,
  projectId: string | null,
  now: number,
  here?: { deviceId: string | null; timezone?: string | undefined },
): Promise<string> {
  const running = (await store.session.active(agentId)).filter(
    (s: SessionRow) =>
      s.summary !== "conversation" &&
      (s.status === "running" || s.status === "paused") &&
      (!projectId || s.project_id === projectId),
  );
  // live-early (W8j-lce-leftstale): with none running on the project, the block says so and how
  // the last one ended. Before it said nothing, so the history's "the session stops after the
  // task it is on" stayed the newest word after the session had ended.
  if (!running.length) {
    const project = projectId ? await store.project.get(projectId) : undefined;
    if (!project) return "";
    const o = outcomeOf(project);
    const how = o.outcome?.stopReason ? stopWords(o.outcome.stopReason, o.outcome) : "";
    const day = factDay(o.endedAt, here?.timezone);
    return [
      "# Working now",
      `- No session is running on ${project.name}.${day ? ` The last one ended ${day}.` : ""}${how ? ` ${how.replace(/([^.])$/, "$1.")}` : ""}`,
    ].join("\n");
  }
  const lines = ["# Working now"];
  for (const s of running.slice(0, 3)) {
    const project = s.project_id ? await store.project.get(s.project_id) : undefined;
    const events = await store.event.list(
      s.id,
      Math.max(0, (await store.event.latestSeq(s.id)) - 400),
      400,
    );
    const atWork = events.reduce(foldAtWork, [] as readonly AtWork[]);
    const started = Date.parse(s.started_at ?? s.created_at);
    const minutes = Number.isFinite(started)
      ? Math.max(0, Math.round((now - started) / 60_000))
      : null;
    const where = project ? ` on ${project.name}` : "";
    const task = atWork.length
      ? `: ${atWork.map((t) => `${quote(t.title)}${t.specialist ? ` (the ${t.specialist})` : ""}`).join(" and, at the same time, ")}`
      : ": between tasks";
    const spent = usdWords(s.spent_usd_micro);
    const seen = here
      ? await elsewhereOf(store, s, { deviceId: here.deviceId, nowMs: now }).catch(() => null)
      : null;
    if (seen?.gone) {
      lines.push(
        `- A session${where} is ${goneComputerWhat(seen, { timezone: here?.timezone, nowMs: now })}${task}; nothing here knows that it still works, and this computer cannot stop it.`,
      );
      continue;
    }
    const place = seen
      ? ` on ${seen.where === "cloud" ? "your cloud runner" : "your other computer"}`
      : "";
    lines.push(
      `- A session${where} is ${s.status === "paused" ? "finishing its task, then it stops" : "running"}${place}${task}; started ${minutes === null ? "recently" : `${minutes} min ago`}, ${s.steps} steps, ${spent} spent.${seen ? " This computer cannot stop it." : ""}`,
    );
  }
  return lines.join("\n");
}

/**
 * A card in full for the model: project, task, the question, the specialist's reason and the
 * options the Inbox offers (W15-30: before, the stored options alone, "Cancel the task", while
 * the Inbox offered Send answers, Go ahead without and Cancel task, and no reason). A card of
 * another project (`otherProject`) says "this project" as the card's project: live, "for this
 * project" in a Static hosts card read as the project being talked about.
 */
export function cardLine(
  r: Pick<
    HumanRequestRow,
    "kind" | "why" | "options" | "steps" | "change_card" | "status" | "answer"
  >,
  projectName: string | null,
  taskTitle: string | null,
  opts: { otherProject?: boolean } = {},
): string {
  const where = [projectName, taskTitle ? quote(taskTitle) : null].filter(Boolean).join(", ");
  const card = (r.change_card ?? {}) as { key?: unknown; context?: unknown; ask?: unknown };
  // A change waiting for a yes says its question, as the Inbox titles it (W15-34: an undo's
  // `why` is the setting's name alone, "web pages research may read for Reading rules").
  const asked = typeof card.ask === "string" && card.ask.trim() ? card.ask : r.why;
  const said = plainReason(asked.replace(/\s*\n\s*/g, " "), 600);
  const why = /[.!?…"]$/.test(said) ? said : `${said}.`;
  const key = card.key;
  const steps =
    typeof key === "string" && key.startsWith("person_questions:") && r.steps.length
      ? ` Questions: ${r.steps.map((s) => plainReason(String(s), 200)).join(" | ")}.`
      : "";
  // Why the specialist asks, in its words, as the Inbox card's body quotes it (L-12).
  const context =
    typeof card.context === "string"
      ? plainReason(card.context.replace(/^[\s:;,.\-–—*]+/, "").replace(/"/g, "'"), 300)
      : "";
  const reason = context ? ` The specialist said: "${context}"` : "";
  const words = requestWords(r, { projectName, taskTitle });
  const labels = [
    ...(words.reply === "form" ? ["Send answers"] : []),
    ...words.choices.map((c) => c.label),
  ];
  const offered = labels.length ? labels : r.options.map(String);
  const options = offered.length ? ` Options: ${offered.join(" / ")}.` : "";
  const line = `${why}${steps}${reason}${options}`;
  const own =
    opts.otherProject && projectName
      ? line.replace(
          /\b(t)his project\b/gi,
          (_m, t: string) => `${t === "T" ? "The" : "the"} ${projectName} project`,
        )
      : line;
  return `${where ? `[${where}] ` : ""}${own}`;
}

/** Where the plan from the brief stands, as the chat is told it (`IntakeService.status`). */
export interface PlanState {
  state: IntakeState;
  /** Why planning failed, in words (`intakeFailureWords`), for `failed`. */
  error: string | null;
  /** What planning waits for, for `waiting` (U-078): the project page's sentence. */
  wait?: { text: string; reason: string } | null;
  /** w8f-journey (W8e-left-42): the sentence of `nothing_new` (`nothingNewSentence`). */
  note?: string | null;
}

/**
 * `# Plan from the brief` (design §3.3, §3.9): the plan the intake drafts from the brief, while
 * it is drafted, waits in the Inbox, failed or was rejected; empty once it is approved (the
 * tasks speak for themselves) or when none was asked for. Before (the live run of 2026-11-01)
 * the chat got only "(no tasks yet)" and answered a person whose planning had failed "The
 * Quote page project has no tasks yet… I can add tasks…", with no word of the failure or of
 * Try again.
 */
export function planBlock(plan: PlanState): string {
  const line = planLine(plan);
  return line ? `# Plan from the brief\n${line}` : "";
}

function planLine({ state, error, wait, note }: PlanState): string {
  switch (state) {
    // w8f-journey (W8e-left-42): the latest brief added nothing new; no failure, no Try again.
    case "nothing_new":
      return (
        note ?? "Nothing new to plan: the latest brief adds nothing the project does not hold."
      );
    // U-078: no failure and nothing to press; the plan is drafted by itself once the
    // credential serves (a refused one, once the person saves a new one in Settings).
    case "waiting":
      return `${wait?.text ?? "Planning waits for a Claude credential."} There is no Try again: ${
        wait?.reason === "refused"
          ? "once the person saves a new one, the plan is drafted by itself."
          : "the plan is drafted by itself then."
      }`;
    case "drafting":
      return "The plan from your brief is being drafted.";
    case "pending":
      return "The plan from your brief waits for your approval in the Inbox.";
    case "failed": {
      const cause = (error ?? "")
        .replace(/\s+/g, " ")
        .trim()
        .replace(/[.\s]+$/, "");
      // A cause that says Try again itself (a lost "Change the plan" draft, a usage limit) is
      // not followed by the same sentence: only where the button is.
      const where = /\btry again\b/i.test(cause)
        ? "The Try again button is on the project page."
        : "The person can press Try again on the project page.";
      return `Planning failed${cause ? `: ${cause}` : ""}. ${where}`;
    }
    case "rejected":
      return "The person rejected the plan; nothing from it was written. They can press Draft a new plan on the project page.";
    default:
      return "";
  }
}

/**
 * What an empty `# Tasks` list says while the plan from the brief is not approved: why it is
 * empty, in the plan's terms. Before, it said "(no tasks yet)" next to the plan block, and the
 * live run's reply echoed exactly that ("no tasks yet… I can add tasks…"); the reply rules
 * alone kept the model from it (the review of 2026-11-02).
 */
export function emptyTasksLine(plan: PlanState | null): string {
  switch (plan?.state) {
    case "drafting":
    case "pending":
      return "(none yet: the plan from the brief writes them once it is approved)";
    case "failed":
      return "(none yet: planning failed, so nothing was written)";
    case "waiting":
      return "(none yet: planning waits for a Claude credential, so nothing was written)";
    case "rejected":
      // F18 round 4 (U-107): a rejection writes none of the plan's tasks, but on a repository
      // Forerunner still opens a docs pull request, so "nothing was written" was not true.
      return "(none yet: the plan was rejected, so none of its tasks were written)";
    default:
      return "(no tasks yet)";
  }
}

/** A done task's pull request, as the files block and files_list name it. */
export interface TaskPullRequest {
  title: string;
  url: string;
}

/** What `filesBlock` says about a repository project (`repositoryFacts`). */
export interface RepositoryFacts {
  fullName: string;
  /**
   * Done tasks whose merge waits for the person, each with its merge record's sentence (why it
   * waits and what to do: "#4 waits for you to merge it: press Merge on the Overview.").
   */
  waiting: (TaskPullRequest & { sentence: string })[];
  /** Done tasks whose merge goes on by itself (after a Merge, under way, waiting for checks). */
  merging: (TaskPullRequest & { sentence: string })[];
  /** Done tasks whose pull request was merged. */
  merged: TaskPullRequest[];
  /**
   * L4e-left-6 (l4-github-carried): done tasks whose pull request was closed on GitHub while its
   * change reached main through another's merge (`MERGED_THROUGH`), with that one's number when
   * known; never listed as merged. Absent: none (facts built before this field).
   */
  mergedThrough?: (TaskPullRequest & { through: number | null })[];
  /** Done tasks whose pull request was closed without merging. */
  closed: TaskPullRequest[];
  /** Done tasks with a pull request and no merge record (accepted before ADR 0111): no state. */
  unknown: TaskPullRequest[];
  /**
   * L3-github-10: cancelled tasks whose pull request Forerunner left open on GitHub (ADR 0105
   * point 4), not seen closed or merged on their record; before, no fact named them. Absent:
   * none (facts built before this field).
   */
  cancelled?: TaskPullRequest[];
  /**
   * U-105 (F15): Forerunner's docs pull requests the header counts as waiting for Merge (the
   * Overview's last listing, `ProjectPullRequests.docsFacts`): they have no task and no merge
   * record. Absent: none known.
   */
  docsWaiting?: (TaskPullRequest & { number: number })[];
  /**
   * U-105 (F15): pull requests merged as they are with the app's Merge (the project's docs, a
   * take-out), with when: no merge record keeps them. Absent: none known.
   */
  mergedAsIs?: (TaskPullRequest & {
    number: number;
    kind: "docs" | "take_out" | "put_back";
    at: string;
  })[];
}

/** "#4" for a pull request in a sentence. */
const prName = (n: number) => `#${n}`;

/** The done tasks of a project that have a pull request, in run order. */
export async function donePullRequests(
  store: Pick<StateStore, "task">,
  projectId: string,
): Promise<(TaskPullRequest & { taskId: string })[]> {
  const tasks = await store.task.list({ project_id: projectId } as never, { limit: 2000 });
  return runOrder(tasks)
    .filter((t) => t.status === "done" && !!t.pr_url)
    .map((t) => ({ taskId: t.id, title: t.title, url: t.pr_url ?? "" }));
}

/**
 * L3-github-10: the cancelled tasks of a project that have a pull request, in run order (a
 * cancel leaves its pull request open on GitHub, ADR 0105 point 4).
 */
export async function cancelledPullRequests(
  store: Pick<StateStore, "task">,
  projectId: string,
): Promise<(TaskPullRequest & { taskId: string })[]> {
  const tasks = await store.task.list({ project_id: projectId } as never, { limit: 2000 });
  return runOrder(tasks)
    .filter((t) => t.status === "cancelled" && !!t.pr_url)
    .map((t) => ({ taskId: t.id, title: t.title, url: t.pr_url ?? "" }));
}

/**
 * The repository a project is linked to ("owner/name"), or null for a folder project: a local
 * folder (spec A.4), in any system's form, is not a repository on a host (`repositoryOfLink`,
 * U-115).
 */
export function repositoryNameOf(project: Pick<ProjectRow, "repos">): string | null {
  const ref = repositoryOfLink(project.repos[0]);
  return ref ? `${ref.owner}/${ref.name}` : null;
}

/**
 * A repository project's name and where each done task's merge stands, from the app's own merge
 * records (d1109-chat-guard, ADR 0114: Merge and the watcher keep them, within the watcher's
 * minute), never from GitHub, so a chat turn's first word waits on nothing. Before (7d6b34a)
 * every turn asked GitHub for the open pull requests first (L-17) and waited for its answer or
 * its timeout, whatever was asked. A done task without a record (one accepted before ADR 0111)
 * is listed without a state; files_list asks the host when it is called.
 */
export async function repositoryFacts(
  store: Pick<StateStore, "task" | "mergeRecord">,
  project: Pick<ProjectRow, "id" | "repos"> & Partial<Pick<ProjectRow, "settings">>,
): Promise<RepositoryFacts | null> {
  const fullName = repositoryNameOf(project);
  if (!fullName) return null;
  const cancelled: TaskPullRequest[] = [];
  const facts: RepositoryFacts = {
    fullName,
    waiting: [],
    merging: [],
    merged: [],
    closed: [],
    unknown: [],
    cancelled,
  };
  // L3-github-10: a cancelled task's pull request, unless its record saw it merged or closed.
  for (const pr of await cancelledPullRequests(store, project.id)) {
    const record = await store.mergeRecord.forTask(pr.taskId);
    const item = { title: pr.title, url: pr.url };
    if (record?.pr_url === pr.url && record.state === "merged") facts.merged.push(item);
    else if (record?.pr_url === pr.url && record.last_outcome === "closed") facts.closed.push(item);
    else cancelled.push(item);
  }
  const mode = mergeModeOf(project.settings);
  for (const pr of await donePullRequests(store, project.id)) {
    const record = await store.mergeRecord.forTask(pr.taskId);
    const item = { title: pr.title, url: pr.url };
    if (
      record?.pr_url === pr.url &&
      record.state === "merged" &&
      record.last_outcome === MERGED_THROUGH
    ) {
      facts.mergedThrough = [
        ...(facts.mergedThrough ?? []),
        { ...item, through: throughNumberOf(record) },
      ];
      continue;
    }
    const stand = mergeStandOf(record, pr.url, mode);
    if (!stand) facts.unknown.push(item);
    else if (stand.kind === "merged" || stand.kind === "closed") facts[stand.kind].push(item);
    else facts[stand.kind].push({ ...item, sentence: stand.sentence });
  }
  return facts;
}

/** Where a done task's merge stands (`mergeStandOf`). */
export type MergeStand =
  | { kind: "merged" }
  | { kind: "closed" }
  | { kind: "waiting"; sentence: string }
  | { kind: "merging"; sentence: string };

/**
 * Where a done task's merge stands, from its merge record (ADR 0111), as the chat's `# Your
 * files` says it: merged, closed without merging, waiting for the person's Merge, or merging by
 * itself, the last two with the record's sentence (the merge gate's when it has none). Null when
 * the record is not for the pull request the task has now (none, or an older one a redo
 * replaced): nothing is known of that one, as the Tasks row (`loadTaskDisplayContext`) reads it.
 * The one classification of a done task's merge in the chat: `repositoryFacts` and recall's
 * tasks kind both read it (fixup of d1109-chat-recall: recall said "waits for your Merge" for a
 * pull request closed without merging while the same turn's facts said it was closed; design §5
 * rules 9 and 10).
 */
export function mergeStandOf(
  record:
    | Pick<
        MergeRecordRow,
        "pr_url" | "pr_number" | "state" | "approval" | "sentence" | "last_outcome"
      >
    | undefined,
  prUrl: string | null | undefined,
  mode: MergeMode,
): MergeStand | null {
  if (!record || !prUrl || record.pr_url !== prUrl) return null;
  const said = record.sentence.trim();
  const name = prName(record.pr_number);
  if (record.state === "merged") return { kind: "merged" };
  if (record.state === "left_to_you" && record.last_outcome === "closed") return { kind: "closed" };
  if (record.state === "left_to_you")
    return { kind: "waiting", sentence: said || `${name} waits for you to merge it.` };
  if (record.state === "queued" && record.approval === "none" && mode === "you")
    // Accepted, and "You press Merge" leaves it for the click (the merge gate's sentence).
    return {
      kind: "waiting",
      sentence: said || `${name} waits for you to merge it: press Merge on the Overview.`,
    };
  return {
    kind: "merging",
    sentence:
      said ||
      (record.state === "waiting_checks"
        ? `${name} merges once GitHub's checks pass.`
        : `${name} is being merged.`),
  };
}

/** Up to ten '"Title" url' items, then "and N more" (design §5 rule 5). */
export function prList(prs: readonly TaskPullRequest[]): string {
  return `${prs
    .slice(0, 10)
    .map((p) => `"${p.title}" ${p.url}`)
    .join("; ")}${prs.length > 10 ? ` and ${prs.length - 10} more` : ""}`;
}

/**
 * U-105 (F15): the lines that name the pull requests no task and no merge record speaks for: the
 * docs ones the header counts as waiting for Merge ("and the docs one"), and those merged as they
 * are with the app's Merge (the project's docs, a take-out), each with the day it merged in the
 * person's zone. `# Your files` and files_list both say them. Live (10 Dec 2026) the docs pull
 * request #65 was merged with Merge, and two minutes later the chat said "Nothing has been merged
 * yet today": no fact named it.
 */
export function docsLines(
  repository: Pick<RepositoryFacts, "docsWaiting" | "mergedAsIs">,
  timeZone = "UTC",
): { waiting: string[]; merged: string[] } {
  const mergedUrls = new Set((repository.mergedAsIs ?? []).map((m) => m.url));
  const docsWaiting = (repository.docsWaiting ?? []).filter((d) => !mergedUrls.has(d.url));
  const waiting = docsWaiting.length
    ? [
        `Waiting for your Merge (the project's docs, no task): ${prList(docsWaiting)}: press Merge on the Overview.`,
      ]
    : [];
  const merged: string[] = [];
  const asIs = (repository.mergedAsIs ?? []).slice(-10);
  for (const [kind, what] of [
    ["docs", "the project's docs, no task"],
    ["take_out", "takes a task's work out of main"],
    ["put_back", "puts a task's work back in main"],
  ] as const) {
    const these = asIs.filter((m) => m.kind === kind);
    if (these.length)
      merged.push(
        `Merged (${what}): ${these
          .map((m) => {
            const day = factDay(m.at, timeZone);
            return `"${m.title}" ${m.url}${day ? `, merged ${day}` : ""}`;
          })
          .join("; ")}`,
      );
  }
  return { waiting, merged };
}

/** ADR 0135: how the folder and its GitHub repository stand (`FolderGitHub.view`). */
export interface InStepFacts {
  repository: { fullName: string };
  state: string;
  reason: string | null;
  at: string | null;
  paused: string | null;
  stays: { file: string; side: "folder" | "github"; why: string }[];
  waiting: string[];
  asked: string[];
  pull: { number: number; url: string; note: string | null } | null;
}

function inStepLines(v: InStepFacts | null | undefined, timeZone: string): string[] {
  if (!v) return [];
  const list = (files: readonly string[]) =>
    `${files.slice(0, 8).join(", ")}${files.length > 8 ? ` and ${files.length - 8} more` : ""}`;
  return [
    `It is kept in step with ${v.repository.fullName} on GitHub: the work happens in the folder; accepted work and what the person saves go to GitHub by themselves, and what is new on GitHub comes into the folder. There is no pull request per task.`,
    v.at
      ? `Last in step: ${factMinute(v.at, timeZone)}.${v.reason ? ` Now: ${v.reason}` : ""}`
      : `Not in step yet.${v.reason ? ` ${v.reason}` : ""}`,
    v.paused ?? "",
    v.waiting.length ? `Goes to GitHub once its task's work is accepted: ${list(v.waiting)}` : "",
    v.asked.length
      ? `Changed on both sides; the Inbox asks which version counts: ${list(v.asked)}`
      : "",
    v.pull
      ? `The folder's changes wait in pull request #${v.pull.number} on GitHub: ${v.pull.url}${v.pull.note ? ` (${v.pull.note})` : ""}`
      : "",
    ...(["folder", "github"] as const).map((side) => {
      const files = v.stays.filter((s) => s.side === side);
      return files.length
        ? `Stays ${side === "folder" ? "in the folder only" : "on GitHub only"}: ${list(files.map((f) => `${f.file} (${f.why})`))}`
        : "";
    }),
  ].filter(Boolean);
}

/**
 * `# Your files`: where the project's files are. A folder project: its folder. A repository
 * project (ADR 0106): the repository, this computer's copy of the default branch, then where
 * each done task's merge stands from the app's merge records (d1109-chat-guard): the merges that
 * wait for the person with the record's sentence, those going on by themselves, those merged or
 * closed, and the pull requests no record speaks for. Before (live, 2026-11-01) the chat said
 * "the files are in the project folder you already set up" with no folder named; until
 * d1109-chat-guard it told the model "the person merges it on GitHub", while Merge is in the
 * app (D3-8).
 */
export function filesBlock(
  folder: string | null,
  repository?: RepositoryFacts | null,
  timeZone = "UTC",
  inStep?: InStepFacts | null,
): string {
  if (!repository)
    return folder
      ? [`# Your files\nThe project's folder: ${folder}`, ...inStepLines(inStep, timeZone)].join(
          "\n",
        )
      : "";
  const lines = [
    "# Your files",
    `The repository: ${repository.fullName}. Each task's work is a pull request there; it is on the default branch once it is merged.`,
  ];
  if (folder) lines.push(`This computer's copy of the default branch: ${folder}`);
  for (const p of repository.waiting.slice(0, 10))
    lines.push(`Waiting for your Merge: "${p.title}": ${p.sentence}`);
  if (repository.waiting.length > 10)
    lines.push(`And ${repository.waiting.length - 10} more waiting for your Merge.`);
  for (const p of repository.merging.slice(0, 10))
    lines.push(`Merging by itself: "${p.title}": ${p.sentence}`);
  if (repository.merging.length > 10)
    lines.push(`And ${repository.merging.length - 10} more merging by themselves.`);
  const docs = docsLines(repository, timeZone);
  // U-105 (F15): the docs pull requests the header counts ("and the docs one") before the merges.
  lines.push(...docs.waiting);
  if (repository.merged.length) lines.push(`Merged: ${prList(repository.merged)}`);
  lines.push(...docs.merged);
  // L4e-left-6: closed on GitHub, its change on main all the same through another's merge.
  for (const p of (repository.mergedThrough ?? []).slice(0, 10))
    lines.push(
      `Closed, but its change reached main${p.through ? ` through #${p.through}` : ""}: "${p.title}" ${p.url}`,
    );
  if (repository.closed.length) lines.push(`Closed without merging: ${prList(repository.closed)}`);
  if (repository.unknown.length)
    lines.push(`Pull requests of finished tasks: ${prList(repository.unknown)}`);
  // L3-github-10: what a cancel left open on GitHub, for the person to close there.
  if (repository.cancelled?.length)
    lines.push(
      `Left open on GitHub when their task was cancelled (the person closes them with Close on the Overview or on GitHub, if not wanted): ${prList(repository.cancelled)}`,
    );
  return lines.join("\n");
}
