import { errorMessage, ForerunnerError, log } from "@forerunner/platform";
import type { JsonObject, ProjectRow, StateStore, TaskRow } from "@forerunner/state";

import { canonicalSpecialistName } from "../registry/specialist-names.ts";
import { GITHUB_WAIT_REASON } from "./github-wait.ts";
import type { AdmitContext, AdmitOutcome, LiveSessions, PrepareBy } from "./live-sessions.ts";
import { startForPerson } from "./resume-work.ts";
import type { StartOutcome, StartRequest } from "./triggers.ts";

export type { PrepareBy } from "./live-sessions.ts";

/**
 * Prepared work (d1109-starts-engine S-2, ADR 0118; the owner, 2026-11-09: "the user clearly
 * states when a session will run, such that they could maybe queue up tasks and then change
 * things and then also give some text context into the chat ... and only then run a session").
 *
 * Every action that makes a task runnable without the person pressing Start (an Inbox answer, a
 * Tasks-row action, chat's change of a task, a raised or reset limit, a late approval, a
 * credential back for work outside the person's session) prepares the work here, in one place:
 * it joins the session of its project that runs now if it fits that session's promise (option C,
 * `LiveSessions`), else it waits for the person's next Start, said in one line. A session starts
 * from here only when the project's "Start a session by itself" is on (`by: "hands_off"`, S-5),
 * never for work the agent prepared (D7). Nothing of a card's or a chat's text reaches a prompt
 * from here.
 */

/** What became of prepared work (stored on an answered card as `change_card.start`). */
export type PrepareOutcome =
  | AdmitOutcome
  /** Nothing runs it now: the person's next Start does. */
  | "waits_start"
  /** The person's own session waits to go on (S-10): it takes the task then if it fits. */
  | "waits_continuation"
  /** Stop all is on: nothing starts until the person allows sessions again. */
  | "stopped_all"
  /** The hands-off setting started a session for it (S-5). */
  | "started"
  /** The hands-off setting's session waits behind the one that runs. */
  | "queued"
  /** The hands-off setting's session waits for the end of the person's quiet hours. */
  | "deferred"
  /** No task of the project can run now (nothing to say). */
  | "nothing_to_run"
  /**
   * ADR 0132: the person's Approve and start still waits for the plan's other questions
   * (`StartOwed`); it starts with the last answer.
   */
  | "waits_answers"
  /** The start the person gave with the plan was refused by the one start check (`refused`). */
  | "refused"
  /** The hands-off setting's start failed: it runs at the next Start. */
  | "failed";

export interface PrepareRequest {
  agentId: string;
  projectId: string | null;
  /** The tasks prepared; absent: whatever of the project can run now (a task closed as done). */
  taskIds?: readonly string[];
  /** Why, for the logs (never a prompt). */
  reason: string;
  by: PrepareBy;
  /**
   * ADR 0132: the person's own task whose questions were answered just now. Nothing else uses the
   * start they gave with the plan it is in.
   */
  answered?: string;
  /** D7's relation to the session's promise (`AdmitContext`). */
  context?: AdmitContext;
}

export interface PrepareResult {
  outcome: PrepareOutcome;
  /** The one line that says what happens next, or null when there is nothing to say. */
  line: string | null;
  /** Set when the hands-off setting asked for the start (its words say so). */
  startedBy?: "hands_off";
  /** Why the start check refused the start the person gave with the plan (`refused`). */
  refused?: string;
}

/** The daemon's `prepareWork` over its scheduler, registry and settings (compose builds it). */
export type PreparePort = (req: PrepareRequest) => Promise<PrepareResult | null>;

export interface PrepareDeps {
  store: StateStore;
  live?: Pick<LiveSessions, "forProject">;
  /** The scheduler's `requestStart` (a hands-off start only). */
  start?: (req: StartRequest) => Promise<{ id: string; result: StartOutcome }>;
  /** The person's own start (the start check, then the scheduler): a start they are owed. */
  startOwed?: (req: StartRequest) => Promise<unknown>;
  /** Stop all is on for the agent. */
  frozen?: (agentId: string) => boolean;
  /** A session of this project already asked for or running in the scheduler (no handle yet). */
  startedFor?: (agentId: string, projectId: string) => boolean;
  /** The person's own session waits to go on for this project (S-10). */
  continuationWaits?: (projectId: string) => Promise<boolean>;
  now: () => string;
}

/** The project's "When work is ready": start a session by itself (S-5), off unless set. */
export function startsByItself(project: Pick<ProjectRow, "settings"> | null | undefined): boolean {
  return (project?.settings as JsonObject | undefined)?.start_by_itself === true;
}

/** A task planned for the person is no work for a session (live L-11). */
function sessionWork(task: Pick<TaskRow, "specialist">): boolean {
  return !task.specialist || canonicalSpecialistName(task.specialist) !== "person";
}

/** The tasks of the project a session could run now (ready, nothing they wait on unfinished). */
async function runnableNow(
  store: StateStore,
  projectId: string,
  taskIds: readonly string[] | undefined,
): Promise<TaskRow[]> {
  const ready = (await store.task.readyTasks(projectId, { limit: 100 })).filter(sessionWork);
  return taskIds ? ready.filter((t) => taskIds.includes(t.id)) : ready;
}

/**
 * fixup-w8f-chat-tail (the review of W8g-sm2-preview): the named tasks a session could run once a
 * move makes them ready, read before the move, by `runnableNow`'s rule over their own rows
 * whatever their status now: of the project, not planned for the person, and every task they
 * wait for done. `afterWaits` reads them as if what they wait for were done (the "when" of a
 * dependency change's line, commands' `dependenciesNextLine`: "It runs after it is done, ...").
 */
async function runnableOnceReady(
  store: StateStore,
  projectId: string,
  taskIds: readonly string[],
  afterWaits: boolean,
): Promise<string[]> {
  const out: string[] = [];
  for (const id of taskIds) {
    const row = await store.task.get(id);
    if (!row || row.project_id !== projectId || !sessionWork(row)) continue;
    if (!afterWaits) {
      const waits = await Promise.all(row.depends_on.map((d) => store.task.get(d)));
      if (!waits.every((d) => d?.status === "done")) continue;
    }
    out.push(row.id);
  }
  return out;
}

/**
 * w8g-start-money (W8g-ghw2-handsoff): whether "Start a session by itself" counts a ready task as
 * work a session starts for. A task that could not begin because GitHub did not answer
 * (`GITHUB_WAIT_REASON`) runs at the person's next Start once GitHub answers, as its row says;
 * a session the setting started for it alone only waited for GitHub again. The kept hands-off
 * start's sweep (compose) reads the same rule.
 */
export function startsByItselfFor(task: Pick<TaskRow, "reason">): boolean {
  return task.reason !== GITHUB_WAIT_REASON;
}

/**
 * One outcome for several tasks a session answered for at once: "joined" only when every one
 * joined (C3-left-3: one that joined made the line say so for all); some joined and some not,
 * the room rule's words, which are true of each.
 */
export function summarize(answers: Map<string, AdmitOutcome>): AdmitOutcome {
  const all = [...answers.values()];
  if (all.length > 0 && all.every((a) => a === "joined")) return "joined";
  if (all.length > 0 && all.every((a) => a === "stopping")) return "stopping";
  // L4-money-203: tasks too large for the session (and the ones it stopped taking) never join.
  if (all.includes("too_large") && all.every((a) => a === "too_large" || a === "stopping"))
    return "too_large";
  return all.includes("joined") || all.includes("no_room") ? "no_room" : "stopping";
}

/**
 * Prepare work (S-2): it joins the project's running session if it fits (option C), else it
 * waits for the person's next Start; with "Start a session by itself" on (and work the person or
 * the system prepared, never the agent's own) a session starts for it (`hands_off`), held by
 * quiet hours and kept on the project when it cannot start now (`keepStartPending`). Never
 * throws: a failure is logged and said as `failed` ("it runs at your next Start").
 */
export async function prepareWork(
  deps: PrepareDeps,
  req: PrepareRequest,
): Promise<PrepareResult | null> {
  if (!req.projectId) return null;
  const { store } = deps;
  try {
    // ADR 0132: the last answer uses the start given with the plan, for all of the plan's work
    // that can run, whatever becomes of it; the next start is the person's next press.
    const { answered } = req;
    const owed = answered
      ? (await startsOwed(store, await store.project.get(req.projectId))).find((o) =>
          o.tasks.includes(answered),
        )
      : undefined;
    const start =
      !!owed &&
      !owed.questions.length &&
      (await dropStartsOwed(store, req.projectId, [owed]).catch(() => false));
    const runnableRows = await runnableNow(
      store,
      req.projectId,
      start && owed ? [...new Set([...(req.taskIds ?? []), ...owed.tasks])] : req.taskIds,
    );
    const runnable = runnableRows.map((t) => t.id);
    if (runnable.length === 0) return { outcome: "nothing_to_run", line: null };
    const handle = deps.live?.forProject(req.projectId);
    if (handle) {
      const outcome = summarize(await handle.admit(runnable, req.by, req.context));
      return { outcome, line: preparedLine(outcome) };
    }
    // A session of the project was asked for and has not registered yet (it plans now): its
    // plan or its next look takes the task if it fits.
    if (deps.startedFor?.(req.agentId, req.projectId))
      return { outcome: "no_room", line: preparedLine("no_room") };
    if (await deps.continuationWaits?.(req.projectId))
      return { outcome: "waits_continuation", line: preparedLine("waits_continuation") };
    const project = await store.project.get(req.projectId);
    // With "Start a session by itself" on, what this answer made ready needs no other answer.
    if (owed?.questions.length && !startsByItself(project))
      return { outcome: "waits_answers", line: preparedLine("waits_answers") };
    if (start && owed && deps.startOwed) {
      if (deps.frozen?.(req.agentId))
        return { outcome: "stopped_all", line: preparedLine("stopped_all") };
      const became = await startForPerson(store, deps.startOwed, {
        agentId: req.agentId,
        projectId: req.projectId,
        reason: "you approved the plan, and its questions are answered",
        // The plan's own work, its later steps too: another ready task waits for its Start.
        taskIds: owed.tasks,
      });
      if (became && typeof became === "object")
        return {
          ...became,
          line: `Ready, but no session started. ${became.refused}`,
        };
      if (became) return { outcome: became, line: preparedLine(became) };
    }
    if (!startsByItself(project) || req.by === "agent" || !deps.start)
      return { outcome: "waits_start", line: preparedLine("waits_start") };
    if (deps.frozen?.(req.agentId))
      return { outcome: "stopped_all", line: preparedLine("stopped_all") };
    // W8g-ghw2-handsoff: what waits for GitHub is the person's next Start's, not the setting's.
    // w8f-chat-tail (W8g-sm2-preview): named tasks say so, as chat's read-back (`previewWork`).
    if (!runnableRows.some(startsByItselfFor))
      return {
        outcome: "waits_start",
        line: req.taskIds?.length ? GITHUB_WAIT_PREPARED : preparedLine("waits_start"),
      };
    const entry = await deps.start({
      agentId: req.agentId,
      projectId: req.projectId,
      trigger: "message",
      by: "hands_off",
      reason: req.reason,
    });
    // A start that waits (quiet hours, another session) is kept on the project, so it is asked
    // again after a restart too (S-5); the sweep clears it once it starts.
    if (entry.result !== "started")
      await keepStartPending(store, req.projectId, {
        since: deps.now(),
        why: entry.result,
      }).catch(() => undefined);
    return {
      outcome: entry.result,
      line: preparedLine(entry.result, "hands_off"),
      startedBy: "hands_off",
    };
  } catch (e) {
    log("prepared-work").warn("prepared work not placed", {
      projectId: req.projectId,
      error: errorMessage(e),
    });
    return { outcome: "failed", line: preparedLine("failed") };
  }
}

/**
 * w8f-chat-tail (W8g-sm2-preview): the line of prepared work that only waits for GitHub (every
 * task it names could not begin because GitHub did not answer, `GITHUB_WAIT_REASON`): nothing
 * starts by itself for it, and it runs at the person's next Start once GitHub answers (the words
 * of its Tasks row, `GITHUB_WAIT_DETAIL`).
 */
export const GITHUB_WAIT_PREPARED = "Ready: it runs at your next Start once GitHub answers.";

/**
 * w8f-chat-tail (W8g-sm2-preview): the read-back's line where the Yes would start a session by
 * the hands-off setting: said before anything started, so "starts" (the Yes then says "A session
 * started for it ...", `preparedLine("started", "hands_off")`).
 */
export const HANDS_OFF_STARTS_PREVIEW =
  "A session starts for it (this project starts by itself when work is ready).";

/** Whether every task named that is ready now waits for GitHub (and at least one is named). */
async function onlyGitHubWaits(
  store: StateStore,
  projectId: string,
  taskIds: readonly string[] | undefined,
): Promise<boolean> {
  if (!taskIds?.length) return false;
  const rows = await runnableNow(store, projectId, taskIds);
  return rows.length > 0 && !rows.some(startsByItselfFor);
}

/**
 * What prepared work would do now, read-only (chat's read-back of a move, S-9): nothing is
 * admitted and nothing starts. A running session answers with the room rule's words, since the
 * room is decided at the move. w8f-chat-tail (W8g-sm2-preview): the same steps as `prepareWork`
 * in the same order, read from the same rows and facts: with "Start a session by itself" on,
 * Stop all says sessions are stopped, named tasks that only wait for GitHub say they run at the
 * next Start once GitHub answers, quiet hours say after them (`quietNow`) and a session of
 * another project says after the current one (`runningOther`); else "A session starts for it
 * ..." (`HANDS_OFF_STARTS_PREVIEW`, before anything started). Before, the hands-off line ("A
 * session started for it ...", in the past) whatever held the start, so a read-back could promise
 * a start that the Yes did not make. The caller passes the `by` the Yes runs with (chat's move on
 * the person's own words runs as the person: task.ts `previewBy`). fixup-w8f-chat-tail: the first
 * step too, read before the move: named tasks no session could run once ready (a task they wait
 * for is not done, or they are planned for the person) answer null, as the Yes says no line.
 */
export async function previewWork(
  deps: Pick<
    PreparedContextDeps,
    "store" | "live" | "startedFor" | "continuationWaits" | "frozen" | "runningOther" | "quietNow"
  >,
  req: Pick<PrepareRequest, "agentId" | "projectId" | "by" | "taskIds"> & {
    /** Read the named tasks as if what they wait for were done (`runnableOnceReady`). */
    afterWaits?: boolean;
  },
): Promise<string | null> {
  if (!req.projectId) return null;
  // fixup-w8f-chat-tail: `prepareWork`'s first step, read before the move. When no named task
  // could run once it is ready (it waits for an unfinished task, or it is planned for the
  // person), the Yes prepares nothing and says no line ("nothing_to_run"), so the read-back says
  // none either. Before, it said "A session starts for it ..." with the hands-off setting on, or
  // "It runs at your next Start.", for a task no session runs.
  const named = req.taskIds?.length
    ? await runnableOnceReady(deps.store, req.projectId, req.taskIds, req.afterWaits === true)
    : undefined;
  if (named && named.length === 0) return null;
  // l4-starts-carried (L4g-left-2): the running session answers for the tasks moved with the
  // admit's own rule, read-only: a task larger than its whole work budget runs at the next Start
  // (L4-money-203's line), one it stopped taking too; before, always the room rule's words.
  const handle = deps.live?.forProject(req.projectId);
  if (handle?.preview && named?.length) {
    const answers = await handle.preview(named);
    if (answers.size > 0) return preparedLine(summarize(answers));
  }
  if (handle || deps.startedFor?.(req.agentId, req.projectId)) return preparedLine("no_room");
  if (await deps.continuationWaits?.(req.projectId)) return preparedLine("waits_continuation");
  const project = await deps.store.project.get(req.projectId);
  if (!startsByItself(project) || req.by === "agent") return preparedLine("waits_start");
  if (deps.frozen?.(req.agentId)) return preparedLine("stopped_all");
  if (await onlyGitHubWaits(deps.store, req.projectId, named)) return GITHUB_WAIT_PREPARED;
  if (await deps.quietNow?.().catch(() => false)) return preparedLine("deferred", "hands_off");
  if (deps.runningOther?.(req.agentId, req.projectId)) return preparedLine("queued", "hands_off");
  return HANDS_OFF_STARTS_PREVIEW;
}

/**
 * The one line an action that prepared work says next (design §5: one sentence, at most 100
 * characters, true now). "by itself" only where the hands-off setting makes it true (S-12).
 */
export function preparedLine(outcome: PrepareOutcome, by?: "hands_off"): string | null {
  switch (outcome) {
    case "joined":
      return "It joins the session that is running.";
    case "no_room":
      return "Ready: it joins this session if budget is left after its own tasks, else your next Start.";
    case "too_large":
      return "Ready: it is larger than this session's budget, so it runs at your next Start.";
    case "stopping":
    case "waits_start":
      return "Ready: it runs at your next Start.";
    case "waits_continuation":
      return "Ready: it joins your session when it goes on, if it fits, else your next Start.";
    case "stopped_all":
      return "Ready: sessions are stopped; it runs at your next Start once you allow them again.";
    case "started":
      return by === "hands_off"
        ? "A session started for it (this project starts by itself when work is ready)."
        : "A session started.";
    case "queued":
      return by === "hands_off"
        ? "A session starts for it after the current one (this project starts by itself)."
        : "It runs after the current session.";
    case "deferred":
      return "Ready: it runs after your quiet hours.";
    case "waits_answers":
      return "Ready: it starts once you answer the plan's other questions.";
    case "refused":
    case "failed":
      return "Ready: the session did not start; it runs at your next Start.";
    case "nothing_to_run":
      return null;
  }
}

/**
 * The same, as the clause a card's Done line ends with ("Trying "X" again: it runs at your next
 * Start."): the line without its "Ready: " and full stop, lower-case.
 */
export function preparedClause(outcome: unknown, by?: unknown): string | null {
  if (typeof outcome !== "string") return null;
  const line = preparedLine(
    outcome as PrepareOutcome,
    by === "hands_off" ? "hands_off" : undefined,
  );
  if (!line) return null;
  const bare = line.replace(/^Ready: /, "").replace(/\.$/, "");
  return bare.charAt(0).toLowerCase() + bare.slice(1);
}

/** Whether a stored `change_card.start` is a prepared outcome (not an old start's). */
export function isPreparedOutcome(outcome: unknown): outcome is PrepareOutcome {
  return (
    outcome === "joined" ||
    outcome === "no_room" ||
    outcome === "too_large" ||
    outcome === "stopping" ||
    outcome === "waits_start" ||
    outcome === "waits_continuation" ||
    outcome === "waits_answers" ||
    outcome === "stopped_all"
  );
}

/**
 * What an option that prepares work says will happen (a card's explain, read when the card is
 * shown, S-9): a running session of the project takes it if it fits; the person's own session
 * that waits to go on takes it then; with "Start a session by itself" on a session starts for it
 * (after the current one, after the quiet hours, never while sessions are stopped); else the
 * person's next Start runs it. The same steps, in the same order, as `prepareWork`'s, so pressing
 * the option does what its explain said (`preparedContextOf` reads them).
 */
export interface PreparedContext {
  /** A session of the card's project runs now, or one of another project does. */
  running?: "this_project" | "other" | null;
  /** ADR 0138: the cloud works on the project now, and no session starts here meanwhile. */
  inCloud?: boolean;
  /** The project's "When work is ready: Start a session by itself" is on. */
  startsByItself?: boolean;
  /** The person's own session waits to go on for this project (S-10). */
  continuationWaits?: boolean;
  /** Stop all is on: the hands-off setting starts nothing. */
  stopped?: boolean;
  /** The person's quiet hours hold a start they did not press now. */
  quiet?: boolean;
  /**
   * w8i-words-nc (W8h-ct8-explainwaits, never cut): the titles of the tasks the action's own task
   * waits for that are not done, read with the task (the Tasks row, the card's task). Made ready,
   * it runs only once they are: no session takes it before, and the hands-off setting starts
   * none for it (`runnableNow`), so the explain says that instead of what the project meets.
   */
  waitsOn?: readonly string[];
  /**
   * ADR 0132: the plans the person approved and started whose work waits on their answers: of
   * each, its questions not answered yet, by task. The last answer starts the work.
   */
  startsOwed?: readonly (readonly string[])[];
}

/**
 * w8i-words-nc (W8h-ct8-explainwaits): the titles of `task`'s dependencies that are not done, from
 * the project's rows (a dependency no row holds is not named).
 */
export function undoneDependencies(
  task: Pick<TaskRow, "depends_on">,
  rows: ReadonlyMap<string, Pick<TaskRow, "title" | "status">>,
): string[] {
  return task.depends_on
    .map((id) => rows.get(id))
    .filter((d): d is Pick<TaskRow, "title" | "status"> => !!d && d.status !== "done")
    .map((d) => d.title);
}

/** A title as a status names it: whole when short, else cut at a word (task-words' rule). */
function shortTitle(title: string, max: number): string {
  const t = title.replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  return `${(space > max / 2 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

/** The clause an option's explain ends with ("...; it runs at your next Start."). */
export function preparedExplain(ctx: PreparedContext = {}): string {
  // W8h-ct8-explainwaits: the task's own waits first: nothing runs it before they are done.
  const waits = ctx.waitsOn ?? [];
  if (waits.length === 1) return `it runs once "${shortTitle(waits[0] ?? "", 40)}" is done`;
  if (waits.length === 2)
    return `it runs once "${shortTitle(waits[0] ?? "", 30)}" and "${shortTitle(waits[1] ?? "", 30)}" are done`;
  if (waits.length > 2) return "it runs once the tasks it waits for are done";
  if (ctx.inCloud) return "it can start here once the cloud has ended";
  if (ctx.running === "this_project") return "it joins the running session if it fits";
  if (ctx.continuationWaits) return "it joins your session when it goes on, if it fits";
  if (ctx.startsByItself) {
    if (ctx.stopped) return "it runs at your next Start once you allow sessions again";
    if (ctx.quiet) return "a session starts for it after your quiet hours";
    return ctx.running === "other"
      ? "a session starts for it after the current one"
      : "a session starts for it by itself";
  }
  return "it runs at your next Start";
}

/** What `preparedContextOf` reads beyond `PrepareDeps`. */
export interface PreparedContextDeps
  extends Pick<PrepareDeps, "store" | "live" | "startedFor" | "continuationWaits" | "frozen"> {
  /** ADR 0138: why no session starts here while the cloud has the project. */
  cloudHolds?: (projectId: string) => string | null;
  /** A session of another project of the agent runs or was asked for now. */
  runningOther?: (agentId: string, projectId: string) => boolean;
  /** The person's quiet hours hold a start they did not press now (read fresh). */
  quietNow?: () => Promise<boolean>;
}

/**
 * What prepared work of this project would meet now, read-only (S-9: a card's explain is read
 * when the card is shown, design §5 rule 4): the facts `prepareWork` decides by, nothing admitted
 * and nothing started.
 */
export async function preparedContextOf(
  deps: PreparedContextDeps,
  req: { agentId: string; projectId: string },
): Promise<PreparedContext> {
  const own =
    !!deps.live?.forProject(req.projectId) || !!deps.startedFor?.(req.agentId, req.projectId);
  const running: PreparedContext["running"] = own
    ? "this_project"
    : deps.runningOther?.(req.agentId, req.projectId)
      ? "other"
      : null;
  const project = await deps.store.project.get(req.projectId).catch(() => undefined);
  const byItself = startsByItself(project);
  const waits = !own && !!(await deps.continuationWaits?.(req.projectId).catch(() => false));
  const quiet = byItself && !!(await deps.quietNow?.().catch(() => false));
  const owed = own || waits ? [] : await startsOwed(deps.store, project).catch(() => []);
  return {
    running,
    ...(deps.cloudHolds?.(req.projectId) ? { inCloud: true } : {}),
    ...(owed.length ? { startsOwed: owed.map((o) => o.questions) } : {}),
    ...(owed.length && deps.frozen?.(req.agentId) ? { stopped: true } : {}),
    ...(byItself ? { startsByItself: true } : {}),
    ...(waits ? { continuationWaits: true } : {}),
    ...(byItself && deps.frozen?.(req.agentId) ? { stopped: true } : {}),
    ...(quiet ? { quiet: true } : {}),
  };
}

// ---------------------------------------------------------------------------------------
// A hands-off start that could not start now (S-5): kept on the project (`summary_cache`).

/** The key on `project.summary_cache` of a hands-off start that waits. */
export const START_PENDING_KEY = "start_pending";

export interface StartPending {
  /** When it was kept (ISO). */
  since: string;
  /** Why it waits: quiet hours (`deferred`) or another session (`queued`). */
  why: string;
}

/** The kept hands-off start of a project, read-only (C4's Make one project reads it). */
export function startPendingOf(
  project: Pick<ProjectRow, "summary_cache"> | null | undefined,
): StartPending | null {
  const cache = project?.summary_cache as JsonObject | undefined;
  const raw = cache?.[START_PENDING_KEY];
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const { since, why } = raw as Record<string, unknown>;
  return typeof since === "string" ? { since, why: typeof why === "string" ? why : "" } : null;
}

/** Change `summary_cache` with the version check (a write another beat is read again). */
async function changeCache(
  store: Pick<StateStore, "project">,
  projectId: string,
  change: (cache: JsonObject) => JsonObject | null,
): Promise<boolean> {
  for (let attempt = 1; attempt <= 8; attempt++) {
    const row = await store.project.get(projectId);
    if (!row) return false;
    const next = change({ ...((row.summary_cache ?? {}) as JsonObject) });
    if (next === null) return false;
    try {
      await store.project.update(row.id, row.version, { summary_cache: next });
      return true;
    } catch (e) {
      if (e instanceof ForerunnerError && e.code === "version_conflict") continue;
      throw e;
    }
  }
  return false;
}

/** Keep a hands-off start that waits (one per project; a newer one keeps the first `since`). */
export async function keepStartPending(
  store: Pick<StateStore, "project">,
  projectId: string,
  pending: StartPending,
): Promise<void> {
  await changeCache(store, projectId, (cache) =>
    startPendingOf({ summary_cache: cache })
      ? null
      : { ...cache, [START_PENDING_KEY]: { ...pending } },
  );
}

/** Drop a project's kept hands-off start (it started, or Stop all or the person dropped it). */
export async function dropStartPending(
  store: Pick<StateStore, "project">,
  projectId: string,
): Promise<void> {
  await changeCache(store, projectId, (cache) => {
    if (!(START_PENDING_KEY in cache)) return null;
    const { [START_PENDING_KEY]: _gone, ...rest } = cache;
    return rest;
  });
}

// ---------------------------------------------------------------------------------------
// The start a person gave with a plan whose work waits on their answers (ADR 0132), kept on the
// project (`summary_cache`) until the last answer.

/** The key on `project.summary_cache` of the starts the person gave and is still owed. */
export const STARTS_OWED_KEY = "starts_owed";

export interface StartOwed {
  /** When the plan was approved (ISO). */
  since: string;
  /** The plan's tasks: its questions, whose last answer brings the start, and its work. */
  tasks: string[];
}

/** The starts owed on a project, one for each plan that waits for answers, read-only. */
export function startsOwedOf(
  project: Pick<ProjectRow, "summary_cache"> | null | undefined,
): StartOwed[] {
  const raw = (project?.summary_cache as JsonObject | undefined)?.[STARTS_OWED_KEY];
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((o) => {
    if (!o || typeof o !== "object" || Array.isArray(o)) return [];
    const { since, tasks } = o as Record<string, unknown>;
    return typeof since === "string" && Array.isArray(tasks)
      ? [{ since, tasks: tasks.filter((t): t is string => typeof t === "string") }]
      : [];
  });
}

const asCache = (owed: readonly StartOwed[]) =>
  owed.map(({ since, tasks }) => ({ since, tasks: [...tasks] }));

/** The starts owed, each with its plan's questions that are still open. */
async function startsOwed(
  store: Pick<StateStore, "task">,
  project: Pick<ProjectRow, "summary_cache"> | null | undefined,
): Promise<(StartOwed & { questions: string[] })[]> {
  return Promise.all(
    startsOwedOf(project).map(async (owed) => ({
      ...owed,
      questions: await openQuestions(store, owed.tasks),
    })),
  );
}

async function openQuestions(
  store: Pick<StateStore, "task">,
  tasks: readonly string[],
): Promise<string[]> {
  const rows = await Promise.all(tasks.map((id) => store.task.get(id)));
  return rows.flatMap((t) =>
    t && !sessionWork(t) && t.status !== "done" && t.status !== "cancelled" ? [t.id] : [],
  );
}

/**
 * Keep the start of an approved plan none of whose work can run before the person's answers.
 * Before (the installed app, 2026-12-23) the plan's card said "the work starts once you answer
 * its questions", and after the answers it said "runs at your next Start" and nothing ran.
 * Nothing is kept for a plan with no question open.
 */
export async function keepStartOwed(
  store: Pick<StateStore, "project" | "task">,
  projectId: string,
  owed: StartOwed,
): Promise<boolean> {
  if (!(await openQuestions(store, owed.tasks)).length) return false;
  return changeCache(store, projectId, (cache) => ({
    ...cache,
    [STARTS_OWED_KEY]: asCache([...startsOwedOf({ summary_cache: cache }), owed]),
  }));
}

/**
 * Drop these starts owed on a project, or all of them (Stop all). True for the one caller that
 * found one there.
 */
export async function dropStartsOwed(
  store: Pick<StateStore, "project">,
  projectId: string,
  which?: readonly StartOwed[],
): Promise<boolean> {
  const gone = which && new Set(which.map((o) => o.tasks.join(" ")));
  return changeCache(store, projectId, (cache) => {
    const there = startsOwedOf({ summary_cache: cache });
    const left = gone ? there.filter((o) => !gone.has(o.tasks.join(" "))) : [];
    if (left.length === there.length) return null;
    const { [STARTS_OWED_KEY]: _all, ...rest } = cache;
    return left.length ? { ...rest, [STARTS_OWED_KEY]: asCache(left) } : rest;
  });
}

/**
 * Drop the starts of plans with no question open any more: the person cancelled the last one or
 * closed it elsewhere, or a session starts now. A start is an answer's to use; one whose
 * questions are still open stays, as its card says.
 */
export async function settleStartsOwed(
  store: Pick<StateStore, "project" | "task">,
  projectId: string,
): Promise<void> {
  const over = (await startsOwed(store, await store.project.get(projectId))).filter(
    (o) => !o.questions.length,
  );
  if (over.length) await dropStartsOwed(store, projectId, over);
}

/**
 * A person's start (S-1): Start, Approve and start, Continue on a budget card, Use API key. The
 * same scheduler request, with who asked, so quiet hours never hold it.
 */
export function personStart<T>(
  start: (req: StartRequest) => Promise<T>,
  req: Omit<StartRequest, "by">,
): Promise<T> {
  return start({ ...req, by: "person" });
}
