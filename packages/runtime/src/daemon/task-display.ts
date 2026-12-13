import { type BillingSource, type BillingSourceKind, nextMonthStartIso } from "@forerunner/billing";
import {
  type FolderWrites,
  folderWritesFiles,
  folderWritesSummary,
  wroteAny,
} from "@forerunner/critic";
import { isAbsolute } from "@forerunner/platform";
import type {
  EventRow,
  FindingRow,
  HumanRequestRow,
  JsonValue,
  MergeRecordRow,
  ReviewRow,
  RunRow,
  StateStore,
  TaskRow,
} from "@forerunner/state";
import { helperEntry } from "../helpers/entry.ts";
import { mergeModeOf } from "../loop/merge-mode.ts";
import { chfMicroWords } from "../money-words.ts";
import {
  type CredentialWaitWords,
  continuationGoesOnAt,
  refusedCredentialWords,
  waitRowWords,
} from "../session/credential-wait.ts";
import { TASK_FILES_EVENT } from "../session/peers.ts";
import { elsewhereOf, goneComputerSentence, goneComputerStatus } from "../session/recovery.ts";
import { keptThereOf } from "../session/review-pending.ts";
import {
  outerLimitPassedOfHandoff,
  stopLimitWords,
  stopReasonOfHandoff,
} from "../session/stop-words.ts";
import { planUsageOf, waitingOf } from "../wiring/billing-pick.ts";
import type { TaskCheck, TaskDetailView, TaskReviewEvidence, TaskView } from "./api-types.ts";
import { drawerRunLine } from "./credential-policy-view.ts";
import { chfOf, verdictWords } from "./event-lines.ts";
import {
  type AcceptedPoints,
  acceptedPoints,
  drawerPoints,
  findingAsk,
  holdsTask,
  plainPlurals,
  plainReason,
  pointsLine,
  type TaskDisplayContext,
} from "./task-words.ts";

export * from "./task-words.ts";

/** As `views.money` (not imported: views reads this module through the project's health). */
function money(usdMicro: number, chfPerUsd: number) {
  return { usdMicro, chfMicro: Math.round(usdMicro * chfPerUsd) };
}

/**
 * As `views.bookedRates` (not imported, as `money`): each session's booked rate, its ledger's
 * CHF over its USD; a session with nothing booked reads at `chfPerUsd`.
 */
async function sessionRatesOf(
  store: StateStore,
  sessionIds: readonly (string | null)[],
  chfPerUsd: number,
): Promise<(sessionId: string | null) => number> {
  const ids = [...new Set(sessionIds.filter((id): id is string => !!id))];
  const sums = new Map<string, { usd: number; chf: number }>();
  for (const s of ids.length
    ? await store.costLedger.sumsBySessionAndSource(ids).catch(() => [])
    : []) {
    const cur = sums.get(s.sessionId) ?? { usd: 0, chf: 0 };
    cur.usd += s.usd_micro;
    cur.chf += s.chf_micro;
    sums.set(s.sessionId, cur);
  }
  return (id) => {
    const sum = id ? sums.get(id) : undefined;
    return sum && sum.usd > 0 && sum.chf > 0 ? sum.chf / sum.usd : chfPerUsd;
  };
}

/**
 * Reads what `taskDisplay` needs for the tasks of one project. fixup-w8g-start-tail (review
 * blocking 1): with `here` (this install's device), work the person's other computer kept for
 * GitHub reads as kept there (`keptThere`); without it, as kept here (as before).
 * w8f-words-fake (W8h-od3-taskrunning): with `here`, a task a session of the other computer
 * holds while that computer was not seen lately reads when it was last seen (`gone`).
 */
export async function loadTaskDisplayContext(
  store: StateStore,
  projectTasks: readonly TaskRow[],
  sandboxReady: boolean | null,
  here?: TaskDisplayHere,
): Promise<TaskDisplayContext> {
  const tasks = new Map(projectTasks.map((t) => [t.id, t]));
  // A task waits for tasks of its own project; one from elsewhere (an old row) is read too.
  for (const t of projectTasks)
    for (const d of t.depends_on)
      if (!tasks.has(d)) {
        const row = await store.task.get(d);
        if (row) tasks.set(d, row);
      }
  const projectId = projectTasks[0]?.project_id;
  const cards = new Map<string, HumanRequestRow>();
  if (projectId) {
    const open = await store.humanRequest.list({ status: "open", project_id: projectId } as never, {
      orderBy: [{ column: "created_at" }, { column: "id" }],
      limit: 1000,
    });
    for (const r of open)
      if (r.task_id && !cards.has(r.task_id) && holdsTask(r)) cards.set(r.task_id, r);
  }
  const runs = new Map<string, RunRow>();
  const agentNames = new Map<string, string>();
  // P7-20: a ready task whose last work run paused at a budget (Continue, or a Reopen after a
  // cancel) holds that work in progress: its Cancel sets it aside, and the dialog says so. Only
  // when that run left work (the session's `task.files` for it): a run paused before it wrote
  // anything holds none, and the line would promise a set-aside that never comes (the review of
  // polish-words: the bench's CHF 0.004 guide wrote no file, and its cancel set nothing aside).
  // W15-56: a task paused at its budget (needs_human with its card) holds work only when its run
  // wrote some: one paused before any step wrote a file has nothing a Cancel sets aside, and its
  // row, drawer and card say "Drops it." (before: "Its work so far is set aside ...").
  const heldWork = new Set<string>();
  for (const t of projectTasks) {
    if (t.status !== "ready" && t.status !== "needs_human") continue;
    if (await taskHeldWork(store, t)) heldWork.add(t.id);
  }
  for (const t of projectTasks) {
    if (t.status !== "claimed" && t.status !== "in_progress") continue;
    // helpers-core (HL-9): the run in flight is the specialist's, never its helper's row (written
    // after it): before, the row said "The coder-helper is working on it." with the helper's
    // minutes, and no minutes once the helper had ended while the coder still ran.
    const latest = (
      await store.run.list({ task_id: t.id } as never, {
        orderBy: [{ column: "created_at", direction: "desc" }],
        limit: LATEST_RUNS_READ,
      })
    ).find((r) => !r.parent_run_id);
    if (latest) runs.set(t.id, latest);
    if (t.claimed_by && !agentNames.has(t.claimed_by)) {
      const agent = await store.agent.get(t.claimed_by);
      if (agent) agentNames.set(agent.id, agent.name);
    }
  }
  // ADR 0104: a done task says how it was checked ("Reviewed", "Reviewed and tried").
  const reviews = new Map<string, Pick<ReviewRow, "verdict" | "evidence">>();
  const points = new Map<string, AcceptedPoints>();
  // merge-in-app: whether a done task's work is in main ("Merged", "Accepted · waiting for you
  // to merge"), from its merge record for the pull request it has now.
  const merges = new Map<string, MergeRecordRow>();
  for (const t of projectTasks) {
    if (t.status !== "done") continue;
    const latest = await store.review.latestForTask(t.id);
    if (latest) reviews.set(t.id, latest);
    // F24 (U-104): the row says what the accepting review left.
    const got = latest?.verdict === "accept" ? await acceptedPointsOf(store, t.id) : null;
    if (got?.points.length) points.set(t.id, got);
    if (!t.pr_url) continue;
    const record = await store.mergeRecord.forTask(t.id).catch(() => undefined);
    if (record && record.pr_url === t.pr_url) merges.set(t.id, record);
  }
  const credentialWait = projectId ? await credentialWaitRow(store, projectId) : null;
  // C-37: a project linked to the person's own folder (its first repo is a path on this
  // computer) keeps what a cancelled run wrote: the Cancel dialog says so.
  const project = projectId ? await store.project.get(projectId) : undefined;
  const linked = project?.repos[0]?.trim();
  const keptThere = here ? await keptThereOf(store, projectTasks, here.deviceId) : null;
  const gone = here ? await goneTasksOf(store, projectTasks, here) : null;
  return {
    tasks,
    cards,
    sandboxReady,
    runs,
    agentNames,
    reviews,
    ...(points.size ? { points } : {}),
    merges,
    ...(heldWork.size ? { heldWork } : {}),
    // R-queuedwords: a queued accept merges by itself in the automatic mode.
    ...(project ? { mergeMode: mergeModeOf(project.settings) } : {}),
    ...(credentialWait ? { credentialWait } : {}),
    ...(linked && isAbsolute(linked) ? { ownFolder: true } : {}),
    ...(keptThere?.size ? { keptThere } : {}),
    ...(gone?.size ? { gone } : {}),
  };
}

/**
 * Where the reader is (`loadTaskDisplayContext`'s `here`): this install's device, and for the
 * words of a gone computer's task now and the person's zone (absent: the store's clock, and the
 * zone of the person whose agent runs that session).
 */
export interface TaskDisplayHere {
  deviceId: string | null;
  nowMs?: number;
  timezone?: string | undefined;
}

/**
 * w8f-words-fake (W8h-od3-taskrunning, never cut; W8f-left-8's rule): the project's tasks a
 * working session of the person's other computer holds (its latest run is that session's) while
 * that computer was not seen within the claim's TTL (`elsewhereOf`), with the run bar's words:
 * "On your other computer, last seen at 05:06" and the sentence Stop on it answers. Before, such
 * a task read "Running" on its row, its drawer, the Overview's Next, a session page's "Tasks in
 * this session" and chat's task list, under a bar that said when that computer was last seen.
 * Reads nothing but the store; a task this computer runs, or one of a computer seen lately, is
 * not among them.
 */
export async function goneTasksOf(
  store: StateStore,
  projectTasks: readonly TaskRow[],
  here: TaskDisplayHere,
): Promise<Map<string, { label: string; detail: string }>> {
  const out = new Map<string, { label: string; detail: string }>();
  const held = projectTasks.filter((t) =>
    ["claimed", "in_progress", "in_review"].includes(t.status),
  );
  const projectId = held[0]?.project_id;
  if (!projectId) return out;
  const nowMs = here.nowMs ?? store.clock.now();
  const working = await store.session
    .list({ project_id: projectId, status: ["planned", "running", "paused"] } as never, {
      limit: 50,
    })
    .catch(() => []);
  const goneSessions = new Map<string, { label: string; detail: string }>();
  for (const s of working) {
    const seen = await elsewhereOf(store, s, { deviceId: here.deviceId, nowMs }).catch(() => null);
    if (!seen?.gone) continue;
    const timezone = here.timezone ?? (await zoneOfAgent(store, s.agent_id));
    const clock = { timezone, nowMs };
    goneSessions.set(s.id, {
      label: goneComputerStatus(seen, clock),
      detail: goneComputerSentence(seen, clock),
    });
  }
  if (!goneSessions.size) return out;
  for (const t of held) {
    const latest = await store.run.list({ task_id: t.id } as never, {
      orderBy: [{ column: "created_at", direction: "desc" }],
      limit: 1,
    });
    const words = latest[0] ? goneSessions.get(latest[0].session_id) : undefined;
    if (words) out.set(t.id, words);
  }
  return out;
}

/** The time zone of the person whose agent runs a session (the words' clock); UTC unknown. */
async function zoneOfAgent(store: StateStore, agentId: string): Promise<string | undefined> {
  const agent = await store.agent.get(agentId).catch(() => undefined);
  if (!agent) return undefined;
  return (await store.human.get(agent.owner_human_id).catch(() => undefined))?.timezone;
}

/**
 * Whether the task holds work in progress that a Cancel sets aside (P7-20, W15-56): its last work
 * run (not the critic's) left changed files, and for a ready task that run paused at a budget (a
 * Continue, or a Reopen after a cancel). A task paused at its budget (`needs_human`) holds what
 * its last run wrote, the run that paused or one whose review waits for room. A run that wrote
 * nothing holds none. False for any other status.
 */
export async function taskHeldWork(
  store: StateStore,
  task: Pick<TaskRow, "id" | "status">,
): Promise<boolean> {
  if (task.status !== "ready" && task.status !== "needs_human") return false;
  const latest = (
    await store.run.list({ task_id: task.id } as never, {
      orderBy: [{ column: "created_at", direction: "desc" }],
      limit: LATEST_RUNS_READ,
    })
  ).find((r) => isWorkRun(r));
  if (!latest) return false;
  if (
    task.status === "ready" &&
    latest.outcome !== "paused" &&
    latest.outcome !== "budget_exceeded"
  )
    return false;
  return runLeftFiles(store, latest, task.id);
}

/**
 * Whether `run` of the task left changed files (P7-20): the runner reports them as its session's
 * `task.files` event after the run ends, a paused run's included (its work in progress, in the
 * task's worktree or the project's folder). A run that wrote nothing reports none.
 */
async function runLeftFiles(
  store: StateStore,
  run: Pick<RunRow, "session_id" | "created_at">,
  taskId: string,
): Promise<boolean> {
  for (const e of await store.event.list(run.session_id, 0, 10_000)) {
    if (e.type !== TASK_FILES_EVENT || e.created_at < run.created_at) continue;
    const p = (e.payload ?? {}) as { taskId?: unknown; files?: unknown };
    if (p.taskId === taskId && Array.isArray(p.files) && p.files.length > 0) return true;
  }
  return false;
}

/**
 * What the project's ready tasks wait for, when they wait for a Claude credential (U-078): the
 * source that keeps the project in its `limits.waiting` and still cannot serve (it rests, or its
 * refusal stands), worded for the row in the person's time zone. Null once it can serve: the
 * scheduler starts the session within a tick.
 */
export async function credentialWaitRow(
  store: StateStore,
  projectId: string,
): Promise<CredentialWaitWords | null> {
  const rows = await store.billingSource.list({}, { limit: 100 }).catch(() => []);
  const now = store.clock.now();
  for (const row of rows) {
    const entry = waitingOf(row.limits).find((w) => w.projectId === projectId);
    if (!entry) continue;
    const limits = row.limits as { restingUntil?: unknown; refusedAt?: unknown };
    const until =
      typeof limits.restingUntil === "string" && Date.parse(limits.restingUntil) > now
        ? limits.restingUntil
        : null;
    const refused = typeof limits.refusedAt === "string";
    // d1109-cred-screens (CS-5): the subscription's share and a key's monthly cap are stops too
    // (ADR 0120): until the month's start, read as the router reads them.
    const monthStop =
      !until && !refused ? await monthStopOf(store, row as never, now).catch(() => null) : null;
    if (!until && !refused && !monthStop) continue;
    const human = await store.human.get(row.human_id).catch(() => undefined);
    // d1109-cred-engine CE-7: under 'ask' while the one card for this stop is open, the row says
    // the work waits for the person's answer.
    const asking = (row.limits as { asking?: { requestId?: unknown; answer?: unknown } }).asking;
    const askOpen =
      !refused &&
      !!asking &&
      asking.answer !== "wait" &&
      typeof asking.requestId === "string" &&
      (await store.humanRequest.get(asking.requestId).catch(() => undefined))?.status === "open";
    // S-10: the person's waiting session goes on when their quiet hours end, if they hold it
    // past the reset (a continuation; a Start the person kept is never held: they chose the time).
    const goesOnAt =
      entry.kept?.by === "continuation" && !refused
        ? continuationGoesOnAt(human, until)
        : undefined;
    return waitRowWords(
      {
        reason: refused ? "refused" : (monthStop?.reason ?? "limit"),
        sourceId: row.id,
        kind: row.kind as BillingSourceKind,
        until: until ?? monthStop?.until ?? null,
        ...(askOpen ? { ask: true } : {}),
        // l4-cred-screens (L4-creds-16): the one credential that can do the waiting work here
        // says why the work waits for it (kept on the wait, after a restart too).
        ...(entry.needs?.length ? { needs: entry.needs } : {}),
      },
      {
        ...(human?.timezone ? { timezone: human.timezone } : {}),
        nowMs: now,
        // S-10: the person's session waits to go on (a kept continuation or start).
        goesOn: !!entry.kept,
        ...(goesOnAt ? { goesOnAt } : {}),
        ...(entry.kept?.by === "person" ? { startKept: true } : {}),
        // CS-5: the row's Answer opens the one ask card.
        ...(askOpen && typeof asking?.requestId === "string"
          ? { askCardId: asking.requestId }
          : {}),
      },
    );
  }
  return null;
}

/**
 * d1109-cred-screens (CS-5): a month's stop of a source now, as the router reads it (`stopOf`):
 * the subscription at the share Forerunner may use, or a key at a monthly cap it was given; until
 * the next month's start (UTC). Null otherwise.
 */
export async function monthStopOf(
  store: StateStore,
  row: BillingSource,
  nowMs: number,
): Promise<{ reason: "share" | "key_month"; until: string } | null> {
  const usage = await planUsageOf(store, store.clock, row);
  if (row.kind === "subscription" && usage.share !== null && usage.share >= usage.cap)
    return { reason: "share", until: nextMonthStartIso(nowMs) };
  const cap = (row.limits as { monthlyUsdMicro?: unknown }).monthlyUsdMicro;
  if (typeof cap === "number" && usage.monthUsdMicro >= cap)
    return { reason: "key_month", until: nextMonthStartIso(nowMs) };
  return null;
}

/** The `verification` record a review keeps in its evidence (ADR 0104), or null. */
export function verificationIn(evidence: readonly JsonValue[] | null | undefined): {
  checks: { name: string; passed: boolean; output: string; wrote?: FolderWrites }[];
  tried: {
    kind: "page" | "command" | "server";
    what: string;
    target: string;
    ok: boolean;
    output: string;
    screenshots: { label: string; file: string }[];
  }[];
  notChecked: string[];
} | null {
  for (const e of evidence ?? []) {
    if (!e || typeof e !== "object" || Array.isArray(e) || !("verification" in e)) continue;
    const v = e.verification as Record<string, unknown> | null;
    if (!v || typeof v !== "object") continue;
    const list = (x: unknown): Record<string, unknown>[] =>
      Array.isArray(x)
        ? x.filter((i): i is Record<string, unknown> => !!i && typeof i === "object")
        : [];
    const str = (x: unknown) => (typeof x === "string" ? x : "");
    return {
      checks: list(v.checks).map((c) => {
        const wrote = writesIn(c.wrote);
        return {
          name: str(c.name),
          passed: c.passed === true,
          output: str(c.output),
          ...(wrote ? { wrote } : {}),
        };
      }),
      tried: list(v.tried).map((t) => ({
        // ADR 0110: a try kept before it had no kind; those were pages.
        kind: t.kind === "command" || t.kind === "server" ? t.kind : ("page" as const),
        what: str(t.what),
        target: str(t.target),
        ok: t.ok === true,
        output: str(t.output),
        screenshots: list(t.screenshots).map((s) => ({ label: str(s.label), file: str(s.file) })),
      })),
      notChecked: (Array.isArray(v.notChecked) ? v.notChecked : []).filter(
        (n): n is string => typeof n === "string",
      ),
    };
  }
  return null;
}

/** The files a check's run wrote (U-104), as the record keeps them, or undefined. */
function writesIn(x: unknown): FolderWrites | undefined {
  if (!x || typeof x !== "object" || Array.isArray(x)) return undefined;
  const w = x as Record<string, unknown>;
  const files = (y: unknown) =>
    Array.isArray(y) ? y.filter((f): f is string => typeof f === "string") : [];
  const out: FolderWrites = {
    changed: files(w.changed),
    sameContent: files(w.sameContent),
    created: files(w.created),
  };
  for (const k of ["deleted", "notPutBack", "leftInPlace"] as const) {
    const list = files(w[k]);
    if (list.length) out[k] = list;
  }
  return wroteAny(out) ? out : undefined;
}

/**
 * How a done task was checked (ADR 0104): "Reviewed and tried" when the critic reviewed it and a
 * page of it was tried, "Reviewed" when the critic reviewed it; null when it is not done, was
 * closed without a review, or no review exists (a task closed before ADR 0104).
 */
export function taskCheck(
  task: Pick<TaskRow, "status" | "reason">,
  review: Pick<ReviewRow, "evidence"> | null | undefined,
  points?: AcceptedPoints | null,
): TaskCheck | null {
  if (task.status !== "done" || !review || /accepted without review/i.test(task.reason))
    return null;
  const tried = (verificationIn(review.evidence)?.tried.length ?? 0) > 0;
  // F24 (U-104): what the accepting review left, said under "Reviewed".
  const n = points?.points.length ?? 0;
  return {
    label: tried ? "Reviewed and tried" : "Reviewed",
    tried,
    ...(n > 0 ? { pointsLine: pointsLine(n) } : {}),
  };
}

/**
 * F24 (U-104): what the review that accepted a task left (`acceptedPoints`), from its reviews
 * the latest first and their findings. Reads back to the last accept before it, where the
 * earlier findings it closed without naming them fixed are.
 */
export async function acceptedPointsOf(
  store: StateStore,
  taskId: string,
): Promise<AcceptedPoints | null> {
  const reviews = await store.review.forTask(taskId, {
    orderBy: [
      { column: "created_at", direction: "desc" },
      { column: "id", direction: "desc" },
    ],
  });
  if (reviews[0]?.verdict !== "accept") return null;
  const read: { verdict: string; findings: FindingRow[] }[] = [];
  for (const [i, r] of reviews.entries()) {
    if (i > 0 && r.verdict === "accept") break;
    read.push({ verdict: r.verdict, findings: await store.finding.forReview(r.id) });
  }
  return acceptedPoints(read);
}

/** The review's evidence for the drawer (ADR 0104), or undefined for a review without one. */
function reviewEvidence(review: Pick<ReviewRow, "evidence">): TaskReviewEvidence | undefined {
  const v = verificationIn(review.evidence);
  if (!v) return undefined;
  return {
    checks: v.checks.map(({ wrote, ...c }) => ({
      ...c,
      output: c.output.slice(0, 2000),
      // U-104: the files the check's run wrote in the project, every one, with what became of it.
      ...(wrote
        ? { wrote: { summary: folderWritesSummary(wrote), files: folderWritesFiles(wrote) } }
        : {}),
    })),
    tried: v.tried,
    notChecked: v.notChecked,
  };
}

/** The critic's last verdict on the task, as a sentence for the drawer. */
export function reviewSentence(verdict: string): string {
  switch (verdict) {
    case "accept":
    case "pass":
      return "The critic accepted it.";
    case "revise":
      return "The critic sent it back for changes.";
    case "escalate":
      return "The critic sent it back for another try.";
    case "human":
      return "The critic asked you to decide.";
    default:
      return `The critic's verdict: ${verdictWords(verdict)}.`;
  }
}

/**
 * A run's outcome label in words; `sourceKind` is the kind of credential the run was billed to
 * (a refused one is named as the person set it up, W15-78).
 */
export function runOutcomeWords(outcome: string, sourceKind?: string | null): string {
  switch (outcome) {
    case "running":
      return "Running";
    case "success":
    case "done":
    case "completed":
      return "Finished";
    case "needs_human":
      return "Asked you";
    case "killed":
    case "stopped":
      return "Stopped";
    case "timeout":
      return "Ran out of time";
    case "usage_limit":
      return "Stopped at the usage limit";
    // The leftovers of wave 7: a run (or a review) Anthropic's refusal of the credential stopped
    // is no failed run; the task went back to ready and waits for a new one.
    case "credential_refused":
      return `Stopped: Anthropic refused ${refusedCredentialWords(sourceKind)}`;
    // ADR 0112: a run that wrapped up with work left, and one a budget stopped.
    case "paused":
      return "Paused";
    case "budget_exceeded":
      return "Stopped at a budget";
    case "error":
    case "failed":
      return "Failed";
    default:
      return outcome ? outcome.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase()) : "—";
  }
}

/**
 * How many of a task's newest Run rows a "latest work run" read looks through: its reviews and
 * up to `HELPERS_PER_RUN` helper rows per run come after the run they belong to.
 */
const LATEST_RUNS_READ = 12;

/** The critic's run rows of a task are its reviews (`specialist: "critic"`, views.runMode). */
const REVIEW_SPECIALIST = "critic";

/** A specialist's own run of the task (not the critic's review, not a sub-run). */
function isWorkRun(r: Pick<RunRow, "specialist" | "parent_run_id">): boolean {
  return r.specialist !== REVIEW_SPECIALIST && !r.parent_run_id;
}

/**
 * What a run of the task is in the drawer: a specialist's own run, the critic's review, or a
 * helper one of them asked (helpers-core HL-9, ADR 0125: its row has a `parent_run_id`).
 */
export function runKind(
  r: Pick<RunRow, "specialist" | "parent_run_id">,
): "work" | "review" | "helper" {
  if (r.parent_run_id) return "helper";
  return r.specialist === REVIEW_SPECIALIST ? "review" : "work";
}

interface RunReport {
  report: string | null;
  /** The whole report when `report` was cut. */
  fullReport?: string;
  files: string[];
}

/**
 * Each specialist run's report and files from its session's log. The runner writes, per run of
 * the task, `task.files` (when it changed files) and then `task.finished`; neither names the
 * run, so a report goes to the latest run of the task begun at or before it that has none yet.
 * A run that never reported (its session ended under it) is passed over when a later run began
 * before the report; a report from before any run began (the run never started) has no run.
 * `work` is the session's specialist runs of the task, oldest first.
 */
export function pairReports(
  work: readonly Pick<RunRow, "id" | "created_at">[],
  events: readonly Pick<EventRow, "seq" | "type" | "payload" | "created_at">[],
  taskId: string,
): Map<string, RunReport> {
  const finished: { at: string; report: RunReport }[] = [];
  let files: string[] = [];
  for (const e of [...events].sort((x, y) => x.seq - y.seq)) {
    const p = (e.payload ?? {}) as {
      taskId?: unknown;
      summary?: unknown;
      report?: unknown;
      files?: unknown;
    };
    if (p.taskId !== taskId) continue;
    if (e.type === TASK_FILES_EVENT && Array.isArray(p.files)) {
      files = p.files.filter((x): x is string => typeof x === "string");
    } else if (e.type === "task.finished") {
      // A paused run (ADR 0112) carries its own report beside its sentence: both are shown.
      const said =
        typeof p.summary === "string" && typeof p.report === "string" && p.report.trim()
          ? `${p.summary}\n\n${p.report}`
          : p.summary;
      const report = typeof said === "string" ? reportText(said) : null;
      const whole = typeof said === "string" ? reportText(said, FULL_REPORT_LINES) : null;
      finished.push({
        at: e.created_at,
        report: { report, ...(whole && whole !== report ? { fullReport: whole } : {}), files },
      });
      files = [];
    }
  }
  const out = new Map<string, RunReport>();
  let r = 0;
  for (const f of finished) {
    // A run with no report of its own: a later run began before this report.
    for (let next = work[r + 1]; next && next.created_at < f.at; next = work[r + 1]) r++;
    const run = work[r];
    if (!run || run.created_at > f.at) continue;
    out.set(run.id, f.report);
    r++;
  }
  return out;
}

/** The lines of a run's whole report the drawer keeps behind "The whole report". */
const FULL_REPORT_LINES = 80;

/** A report as the drawer shows it: plain text, at most `lines` lines. */
function reportText(text: string, lines = 6): string | null {
  // A run stopped from outside (Stop, Cancel, Stop all) reports only the driver's words.
  if (/^\s*run stopped by its caller\.?\s*$/i.test(text)) return "The run was stopped.";
  const t = plainPlurals(text)
    .replace(/\*\*/g, "")
    .replace(/\[stand-in model\]\s*/gi, "")
    .split(/\r?\n/)
    .map((l) => l.trimEnd())
    .filter((l) => l.trim().length > 0);
  if (!t.length) return null;
  return t.length > lines ? `${t.slice(0, lines).join("\n")}\n…` : t.join("\n");
}

/** Run outcomes of a run stopped from outside (Stop now, Stop all, Quit, a cancel). */
const STOPPED_OUTCOMES = new Set(["killed", "stopped"]);
/**
 * A critic's run stopped before the critic decided (C-41), in plain words: never "verdict"
 * (design §2, §5 rule 6).
 */
const REVIEW_STOPPED = "Review stopped";
const REVIEW_STOPPED_SENTENCE = "The review stopped before the critic decided";

/**
 * Who or what stopped a review before its verdict, in words (C-41): the cancel of the task, or
 * how its session ended (`handoff.stop_reason`). Before, the drawer said "Review by the critic ·
 * Stopped" and nothing else.
 */
export function reviewStopWords(
  task: Pick<TaskRow, "status">,
  sessionStop: string | null,
  /**
   * w8-l4-leftovers-chat (W8b-left-10): the session's spend reached its outer limit
   * (`outerLimitPassedOfHandoff`): it stopped at the limit, as the badge, the rows and the result
   * say then (L4i-left-28); otherwise it ended before the limit ran out.
   */
  limitPassed = false,
): string {
  if (task.status === "cancelled") return "you cancelled the task";
  switch (sessionStop) {
    case "you":
      return "you stopped the session";
    case "stop_all":
      return "Stop all stopped the session";
    case "quit":
      return "Forerunner was closed";
    case "interrupted":
      return "Forerunner closed while it ran";
    case "budget_exceeded":
    case "budget_finish_current":
      return "the session's budget was used";
    case "timeout":
      return "the session ran out of time";
    default: {
      // A pause at the month's cap, the project's budget or the subscription's share ended the
      // session (ADR 0112): the review stopped there, not at the session's own budget.
      const limit = stopLimitWords(sessionStop);
      // L4i-left-28: the session ended before the limit ran out, unless its spend reached it.
      if (!limit) return "it was stopped";
      return limitPassed
        ? `the session stopped at ${limit}`
        : `the session ended before ${limit} ran out`;
    }
  }
}

/** One page a run read or could not read, as the task drawer lists it (`runWebSources`). */
type DrawerWebSource = {
  url: string;
  title: string | null;
  refused: string | null;
  byHelper?: true;
  /** F8: the character a part of a long page was read from, when not its start. */
  offset?: number;
};

/**
 * The web pages a run read and those it could not read (ADR 0107, C-72), from its Run row's
 * `webSources` artifact (`webSourceArtifact`): the address it asked for, the page's title, why
 * one was not read, in words, and where a part of a long page started (F8). Nothing of the
 * page's text.
 */
export function runWebSources(
  artifacts: readonly JsonValue[] | null | undefined,
): DrawerWebSource[] {
  const out: DrawerWebSource[] = [];
  for (const a of artifacts ?? []) {
    if (!a || typeof a !== "object" || Array.isArray(a)) continue;
    const list = (a as { webSources?: unknown }).webSources;
    if (!Array.isArray(list)) continue;
    for (const s of list) {
      if (!s || typeof s !== "object" || Array.isArray(s)) continue;
      const o = s as Record<string, unknown>;
      if (typeof o.url !== "string" || !o.url) continue;
      out.push({
        url: o.url,
        title: typeof o.title === "string" && o.title.trim() ? o.title.trim() : null,
        // Shown in brackets after the address: without its closing full stop.
        refused:
          typeof o.error === "string" && o.error
            ? plainReason(o.error, 160).replace(/[.\s]+$/, "")
            : null,
        // helpers-visible (HL-16): a page its helper read, said "(read by its helper)".
        ...(o.via === "helper" ? { byHelper: true as const } : {}),
        // F8: a later part of a long page ("from character 12,000" in the drawer).
        ...(typeof o.offset === "number" && Number.isInteger(o.offset) && o.offset > 0 && !o.error
          ? { offset: o.offset }
          : {}),
      });
    }
  }
  return out;
}

/**
 * The task drawer (design §3.5, `GET /tasks/:id`): what it asks for, what it waits for and what
 * waits on it, its runs with the report or error and the files each changed, the critic's last
 * review in words and its open Inbox cards. `views` are the project's task views (each with
 * its status in words), for the tasks it waits for.
 */
export async function taskDetail(
  store: StateStore,
  view: TaskView,
  task: TaskRow,
  views: readonly TaskView[],
  chfPerUsd: number,
): Promise<TaskDetailView> {
  const byId = new Map(views.map((v) => [v.id, v]));
  const waitsOn = task.depends_on.map((id) => {
    const dep = byId.get(id);
    return {
      taskId: id,
      title: dep?.title ?? null,
      status: dep ? (dep.display?.label ?? dep.status) : "No longer exists",
      done: dep?.status === "done",
    };
  });
  const waitedOnBy = views
    .filter((v) => v.dependsOn.includes(task.id) && v.status !== "done" && v.status !== "cancelled")
    .map((v) => ({ taskId: v.id, title: v.title }));
  const runRows = await store.run.list({ task_id: task.id } as never, {
    orderBy: [{ column: "created_at", direction: "desc" }],
    limit: 20,
  });
  // The report and the files of each specialist run are in its session's log (task.files,
  // then task.finished, once per run); the critic's runs of the task are its reviews, which
  // report nothing there.
  const reports = new Map<string, RunReport>();
  for (const sessionId of new Set(runRows.map((r) => r.session_id))) {
    const work = runRows
      .filter((r) => r.session_id === sessionId && isWorkRun(r))
      .sort((x, y) => x.created_at.localeCompare(y.created_at) || x.id.localeCompare(y.id));
    if (!work.length) continue;
    const events = await store.event.list(sessionId, 0, 5000);
    for (const [runId, report] of pairReports(work, events, task.id)) reports.set(runId, report);
  }
  // Why a review stopped before its verdict (C-41): who stopped its session, or the cancel.
  const stopReasons = new Map<string, { reason: string | null; passed: boolean }>();
  for (const r of runRows)
    if (
      runKind(r) === "review" &&
      STOPPED_OUTCOMES.has(r.outcome) &&
      !stopReasons.has(r.session_id)
    ) {
      const handoff = (await store.session.get(r.session_id))?.handoff;
      // W8b-left-10: and whether its spend reached the limit, as the badge reads it.
      stopReasons.set(r.session_id, {
        reason: stopReasonOfHandoff(handoff),
        passed: outerLimitPassedOfHandoff(handoff),
      });
    }
  // W15-78: a run Anthropic's refusal stopped names what was refused (its credential's kind).
  const refusedKinds = new Map<string, string | null>();
  for (const r of runRows)
    if (r.outcome === "credential_refused" && r.billing_source_id && !refusedKinds.has(r.id))
      refusedKinds.set(
        r.id,
        (await store.billingSource.get(r.billing_source_id).catch(() => undefined))?.kind ?? null,
      );
  // C5-left-1, CS-6 (d1109-cred-screens): a run the policy moved to another credential says so
  // ('On your API key after your subscription's limit · CHF 0.43'), from its Run row's
  // `switchedFrom` and the kind of the source it ran on.
  const switchedRuns = runRows.filter((r) => switchedFromOf(r.artifacts) !== null);
  const sourceKinds = new Map<string, string>();
  if (switchedRuns.length)
    for (const src of await store.billingSource.list({} as never, { limit: 100 }).catch(() => []))
      sourceKinds.set(src.id, src.kind);
  // sk-carried-nc (W8j-mg4-loglines; ADR 0008 point 2): a run's cost reads at the rate its
  // session's money was booked at (the ledger's CHF over its USD), so it never moves when the
  // rate does; a session with nothing booked reads at today's.
  const rateOf = await sessionRatesOf(
    store,
    runRows.map((r) => r.session_id),
    chfPerUsd,
  );
  const runs = runRows.map((r) => {
    const got = reports.get(r.id);
    const from = switchedFromOf(r.artifacts);
    const to = r.billing_source_id ? sourceKinds.get(r.billing_source_id) : undefined;
    const switchLine =
      from && to
        ? drawerRunLine(
            to,
            from,
            chfMicroWords(money(r.cost_usd_micro, rateOf(r.session_id)).chfMicro),
          )
        : null;
    // helpers-core (HL-9): a helper's row is none of the task's work runs and no review; before,
    // the drawer named it "Review by the critic" and, stopped, "Review stopped".
    const kind = runKind(r);
    const stoppedReview = kind === "review" && STOPPED_OUTCOMES.has(r.outcome);
    const web = runWebSources(r.artifacts);
    return {
      id: r.id,
      kind,
      specialist: r.specialist,
      startedAt: r.created_at,
      durationMs: r.duration_ms,
      cost: money(r.cost_usd_micro, rateOf(r.session_id)),
      outcome: stoppedReview
        ? REVIEW_STOPPED
        : runOutcomeWords(r.outcome, refusedKinds.get(r.id) ?? null),
      report: stoppedReview
        ? `${REVIEW_STOPPED_SENTENCE}: ${reviewStopWords(
            task,
            stopReasons.get(r.session_id)?.reason ?? null,
            stopReasons.get(r.session_id)?.passed === true,
          )}.`
        : (got?.report ?? null),
      ...(got?.fullReport ? { fullReport: got.fullReport } : {}),
      files: got?.files ?? [],
      sessionId: r.session_id,
      ...(web.length ? { webSources: web } : {}),
      ...(switchLine ? { switchLine } : {}),
    };
  });
  const latest = await store.review.latestForTask(task.id);
  const open = latest ? await store.finding.openFor(task.id) : [];
  // F24 (U-104): the points the accepting review left, on a task its review closed.
  const points =
    latest?.verdict === "accept" && taskCheck(task, latest)
      ? await acceptedPointsOf(store, task.id)
      : null;
  const review = latest
    ? {
        id: latest.id,
        verdict: reviewSentence(latest.verdict),
        summary: reportText(latest.summary, 4) ?? "",
        // Each thing the critic still asks for once, however many reviews raised it; what it
        // found when it named no fix, never the placeholder (`findingAsk`, L3-research-3).
        open: [...new Set(open.map((f) => plainReason(findingAsk(f), 160)))],
        check: taskCheck(task, latest, points),
        ...drawerPoints(points),
        ...(reviewEvidence(latest) ? { evidence: reviewEvidence(latest) } : {}),
      }
    : null;
  const requests = await store.humanRequest.list({ task_id: task.id, status: "open" } as never, {
    limit: 20,
  });
  const cards = requests.map((r) => ({
    requestId: r.id,
    question: plainReason(r.why.split(/\r?\n/)[0] ?? r.why, 160),
  }));
  // helpers-visible (HL-11): the helpers its runs asked, oldest first, from their rows.
  const helpers = runRows
    .filter((r) => runKind(r) === "helper")
    .sort((x, y) => x.created_at.localeCompare(y.created_at) || x.id.localeCompare(y.id))
    .map((r) =>
      helperEntry(
        r,
        runRows.find((p) => p.id === r.parent_run_id)?.outcome ?? null,
        money(r.cost_usd_micro, rateOf(r.session_id)),
        (u) => chfOf(u, rateOf(r.session_id)),
      ),
    );
  return {
    task: view,
    waitsOn,
    waitedOnBy,
    runs,
    review,
    cards,
    ...(helpers.length ? { helpers } : {}),
  };
}

/** C5-left-1 (CE-11): the stopped credential a Run row's `switchedFrom` artifact names. */
export function switchedFromOf(
  artifacts: unknown,
): { kind: string; reason: "limit" | "refused" | "share" | "key_month" } | null {
  for (const a of Array.isArray(artifacts) ? artifacts : []) {
    const sw = (a as { switchedFrom?: { kind?: unknown; stop?: unknown } } | null)?.switchedFrom;
    if (!sw || typeof sw.kind !== "string") continue;
    const stop = sw.stop;
    return {
      kind: sw.kind,
      reason:
        stop === "refused" || stop === "share" || stop === "key_month" ? stop : ("limit" as const),
    };
  }
  return null;
}
