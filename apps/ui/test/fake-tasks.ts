import type {
  HumanRequestView,
  ReviewView,
  TaskAction,
  TaskDetailView,
  TaskReviewEvidence,
  TaskView,
} from "@forerunner/runtime/daemon/api-types";
import {
  cancelledWorkWords,
  cancelWorkKind,
  cancelWorkLine,
  prNumberOf,
} from "@forerunner/runtime/daemon/cancel-words";
import { redoWhileTakingOutSentence } from "@forerunner/runtime/daemon/take-out-words";
import {
  ACTION_FROM,
  ACTION_WORDS,
  type AcceptedPoints,
  acceptedPoints,
  agentChangeLine,
  drawerPoints,
  pointsLine,
  runOrder,
  taskDisplay,
} from "@forerunner/runtime/daemon/task-words";
import { helperEntry } from "@forerunner/runtime/helpers/entry";
import { PRIORITY_VALUES } from "@forerunner/runtime/priority";

/** The daemon's task row and status, as `task-words` reads them (the UI has no state package). */
type TaskRow = Parameters<typeof taskDisplay>[0];
type TaskStatus = TaskRow["status"];

/**
 * The fake daemon's Tasks (design §3.5), worded by the daemon's own `task-words` module so the
 * badge, the filter and the actions the screens show are the real daemon's. What the fake keeps
 * beyond a `TaskView`: who paused a task (the daemon reads the row's author) and the order the
 * tasks were added (the daemon's `created_at`).
 */
export interface FakeTaskMeta {
  /** Tasks a person paused or stopped (the daemon: `author_human` on a `needs_human` row). */
  pausedByPerson: Set<string>;
  /** The order tasks were added, for the run order's "older first". */
  added: Map<string, number>;
  /**
   * Tasks in review whose review does not go on in the app (the daemon asks its kill switch,
   * `display.live`; L-7): a task left in review by a quit, another computer's review. A test
   * adds them; every other task in review has its review going.
   */
  notLive: Set<string>;
  /**
   * Projects whose work waits for a Claude credential (U-078), with the row's words as the
   * daemon's `credentialWaitRow` gives them ("Waits until 16:40 (your API key's limit)"). A test
   * sets them; the daemon reads them from the billing sources' `limits.waiting`.
   */
  credentialWaits: Map<
    string,
    {
      label: string;
      detail: string;
      /** The status sentence's head ("Waiting for a new API key"; `waitRowWords`). */
      line?: string;
      /** A refusal's link to where a new key is saved; null or absent at a limit. */
      save?: { label: string; to: string } | null;
    }
  >;
  /** W1 (ADR 0127): the projects worked on in a folder on this computer. A test adds them. */
  inFolder: Set<string>;
  /** The tasks whose work is in that folder, or taken out of it (`task.folder_work`). */
  folderWork: Map<string, "in" | "out">;
  /** The task that takes a task's work out by hand (`task.taken_out_by`), by that task. */
  byHand: Map<string, string>;
  /** The files that still hold some of a work that is out (`task.folder_left`). */
  folderLeft: Map<string, string[]>;
  /**
   * The merge record of a done task's pull request, by task (merge-in-app's words and
   * merged-actions' "Take this work out", as the daemon's `TaskDisplayContext.merges`). A test
   * sets one; a task without one reads "Done".
   */
  merges?: Map<
    string,
    {
      state: "queued" | "merging" | "waiting_checks" | "merged" | "left_to_you";
      approval: "none" | "mode" | "person";
      sentence: string;
      pr_number?: number;
      take_out_pr_number?: number | null;
      take_out_pr_url?: string | null;
      take_out_state?: string | null;
      put_back_pr_number?: number | null;
      put_back_pr_url?: string | null;
      /** The last attempt's outcome: "conflict" for a pull request that conflicts (W14-5). */
      last_outcome?: string | null;
    }
  >;
  /**
   * Tasks holding work in progress a Cancel sets aside (the daemon's `taskHeldWork` reads the
   * task's last run): a ready one whose run paused at a budget (polish-words, P7-20) and one
   * paused at its budget whose run wrote something (W15-56). A test adds them.
   */
  heldWork?: Set<string>;
  /**
   * R0-16 (U-116): projects whose spend is past 80% of this month's cap or their budget, as the
   * daemon's `TaskDisplayContext.moneyLine` reads it (`RuntimeApp.outerLine`): their ready tasks
   * wait ("Waits: this month's cap is past 80%") and the status line says so. A test sets one.
   */
  moneyLines?: Map<string, { level: "month" | "project"; capUsdMicro?: number }>;
}

export function createTaskMeta(tasks: readonly TaskView[]): FakeTaskMeta {
  return {
    pausedByPerson: new Set(),
    added: new Map(tasks.map((t, i) => [t.id, i])),
    notLive: new Set(),
    credentialWaits: new Map(),
    inFolder: new Set(),
    folderWork: new Map(),
    byHand: new Map(),
    folderLeft: new Map(),
    merges: new Map(),
    heldWork: new Set(),
    moneyLines: new Map(),
  };
}

/** A view as the row `task-words` reads. */
function rowOf(t: TaskView, meta: FakeTaskMeta): TaskRow {
  const added = meta.added.get(t.id) ?? meta.added.size;
  const paused = meta.pausedByPerson.has(t.id);
  return {
    id: t.id,
    project_id: t.projectId,
    milestone_id: t.milestoneId,
    title: t.title,
    outcome: t.outcome,
    acceptance_criteria: t.acceptanceCriteria,
    risk_tier: t.riskTier,
    status: t.status as TaskStatus,
    priority: PRIORITY_VALUES[t.priority],
    claimed_by: t.claimedBy,
    claim_expires: t.claimExpires,
    depends_on: t.dependsOn,
    builds_on: t.buildsOn,
    budget_usd_micro: t.budget.usdMicro,
    est_cost_usd_micro: t.estimate.usdMicro,
    actual_cost_usd_micro: t.actual.usdMicro,
    owner_agent_id: null,
    specialist: t.specialist,
    attempt: t.attempt,
    pr_url: t.prUrl,
    branch: t.branch,
    reason: t.reason,
    claimed_device: null,
    // The fake keeps a planned skill list beside the row (`state.taskSkills`); the row's own
    // words never read it.
    skills: null,
    skills_seen: null,
    folder_work: meta.folderWork.get(t.id) ?? null,
    folder_left: meta.folderLeft.get(t.id) ?? null,
    taken_out_by: meta.byHand.get(t.id) ?? null,
    files: null,
    created_at: new Date(Date.UTC(2026, 0, 1) + added * 1000).toISOString(),
    updated_at: t.updatedAt,
    author_agent: paused ? null : "agent_alice",
    author_human: paused ? "human_alice" : null,
    version: t.version,
  };
}

/** The project's tasks as `GET /projects/:id/tasks` answers them: run order, with `display`. */
export function projectTaskViews(
  all: readonly TaskView[],
  projectId: string,
  requests: readonly HumanRequestView[],
  sandboxReady: boolean,
  meta: FakeTaskMeta,
  /**
   * w8f-words-fake (W8h-od3-taskrunning): the tasks a gone computer's session holds, with the
   * daemon's words (`TaskDisplayContext.gone`, built from the fake's `goneElsewhere`).
   */
  gone?: ReadonlyMap<string, { label: string; detail: string }>,
  /**
   * fixup2 live-early (W8j-lce-factdates sweep): the fake's runs, as the daemon's
   * `TaskDisplayContext.runs` reads them: each task's latest run, its start and whether it is in
   * flight (a run the drawer lists as "Running"). A running task's minutes count from that run
   * only; without one they say nothing, as the daemon's.
   */
  runs?: readonly {
    taskId: string | null;
    specialist: string;
    createdAt: string;
    outcome: string;
  }[],
): TaskView[] {
  const mine = all.filter((t) => t.projectId === projectId);
  const rows = mine.map((t) => rowOf(t, meta));
  // As the daemon: the card's kind (questions, or a retry decision) comes from its change card.
  const cards = new Map<string, { id: string; change_card: never }>();
  for (const r of requests)
    if (r.status === "open" && r.taskId && !cards.has(r.taskId))
      cards.set(r.taskId, { id: r.id, change_card: (r.changeCard ?? null) as never });
  const ctx = {
    tasks: new Map(all.map((t) => [t.id, rowOf(t, meta)])),
    cards,
    sandboxReady,
    runs: latestRuns(runs ?? []),
    agentNames: new Map([["agent_alice", "Alice"]]),
    live: (taskId: string) => !meta.notLive.has(taskId),
    credentialWait: meta.credentialWaits.get(projectId) ?? null,
    ...(meta.inFolder.has(projectId) ? { inFolder: true } : {}),
    ...(meta.merges?.size ? { merges: meta.merges } : {}),
    ...(meta.heldWork?.size ? { heldWork: meta.heldWork } : {}),
    ...(gone?.size ? { gone } : {}),
    moneyLine: meta.moneyLines?.get(projectId) ?? null,
  };
  const byId = new Map(mine.map((t) => [t.id, t]));
  return runOrder(rows).map((row, i) => {
    // As the daemon's taskView (d1109-selftasks-chat, SC-8): the agent's change, for the drawer.
    const agentChange = agentChangeLine(row.reason);
    return {
      ...(byId.get(row.id) as TaskView),
      display: taskDisplay(row, ctx),
      runOrder: i,
      ...(agentChange ? { agentChange } : {}),
    };
  });
}

/**
 * The status a person's action leads to, or a refusal in the daemon's words with the details its
 * refusal carries (w8i-redo-minor-b, W8h-ghw3-fakecode: the route answers them as the daemon's
 * error mapping does).
 */
export function actionTarget(
  task: TaskView,
  action: TaskAction,
): { to: TaskStatus } | { refused: string; details: Record<string, unknown> } {
  if (!ACTION_FROM[action].includes(task.status as TaskStatus))
    return {
      refused: `"${task.title}" is ${task.display?.label ?? task.status}: ${ACTION_WORDS[action]} is not offered for it.`,
      details: { taskId: task.id, action, task, reason: "not_offered" },
    };
  // As the daemon's task.reopen (R-pin): no Redo while the task's work is being taken out.
  const takeOut = task.display?.takeOut;
  if (action === "redo" && takeOut?.state === "open" && takeOut.number)
    return {
      refused: redoWhileTakingOutSentence(task.title, takeOut.number),
      details: { taskId: task.id, takeOut: takeOut.number, reason: "taking_out" },
    };
  // As the daemon's task.resume: a task only the person can do has nobody to go ahead.
  if (action === "go_ahead" && task.specialist === "person")
    return {
      refused: `"${task.title}" is a task only you can do: answer its card in the Inbox, or cancel it.`,
      details: { taskId: task.id, status: task.status, reason: "not_offered" },
    };
  const to: TaskStatus =
    action === "cancel"
      ? "cancelled"
      : action === "pause" || action === "stop"
        ? "needs_human"
        : "ready";
  return { to };
}

/**
 * Whether the fake models a live run or review of the task, which a person's move stops (the
 * daemon asks the kill switch): a running task, or one being reviewed with no card waiting
 * (one whose card waits reads "Needs your decision": no review runs).
 */
export function liveWork(view: TaskView): boolean {
  const key = view.display?.key;
  if (view.display?.live === false) return false;
  return key === "running" || (view.status === "in_review" && key === "review");
}

/** The sentence the daemon's command writes for a person's action (`moveSentence`). */
export function actionSentence(
  task: TaskView,
  from: string,
  to: string,
  extra: {
    withdrawn?: number;
    noted?: boolean;
    stuck?: readonly string[];
    live?: boolean;
    /** The row's status before the move (`viewOf`): a paused task's card, a linked folder. */
    shown?: TaskView["display"];
    /** W15-04: the Redo answered the task's merge card, so the next run starts from main. */
    fromMain?: boolean;
  } = {},
): string {
  const t = `"${task.title}"`;
  let s: string;
  // A task cancelled while it ran or was reviewed (phase C): what happens to its work. As the
  // daemon, said only when a live run or review was stopped (`liveWork`).
  const ran = extra.live ?? ["claimed", "in_progress", "in_review"].includes(from);
  // budget-resume: a paused task's work in progress is set aside, as the daemon's display says.
  const work =
    to === "cancelled"
      ? cancelWorkKind({
          running: ran && ["claimed", "in_progress"].includes(from),
          liveReview: ran && from === "in_review",
          // A paused task's work, or a ready one's work in progress (P7-20): set aside.
          paused:
            (extra.shown ?? task.display)?.blocker?.cardKind === "budget" ||
            (extra.shown ?? task.display)?.cancelWork === cancelWorkLine("paused"),
          pullRequest: !!task.prUrl,
        })
      : null;
  if (to === "cancelled" && work)
    s = `Cancelled ${t}: ${cancelledWorkWords(work, undefined, prNumberOf(task.prUrl))}`;
  else if (to === "cancelled") s = `Cancelled ${t}.`;
  else if (to === "needs_human")
    s = ["claimed", "in_progress"].includes(from)
      ? `Stopped ${t}: its run ended and it is paused until you press Resume.`
      : `Paused ${t}: no session runs it until you press Resume.`;
  else if (from === "draft") s = `${t} is ready: a session will pick it up.`;
  else if (from === "failed") s = `${t} is ready to try again.`;
  else if (from === "cancelled") s = `Reopened ${t}: it is ready again.`;
  else if (from === "done")
    s = `Reopened ${t} to redo it${extra.fromMain ? " from main" : ""}: the next session works on it again.`;
  else s = `${t} is ready again.`;
  if (extra.withdrawn)
    s += ` Its ${extra.withdrawn === 1 ? "card" : `${extra.withdrawn} cards`} in the Inbox ${extra.withdrawn === 1 ? "was" : "were"} withdrawn.`;
  if (extra.stuck?.length) {
    const names = extra.stuck.map((x) => `"${x}"`);
    const list =
      names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
    s += ` ${list} ${names.length === 1 ? "waits" : "wait"} on it and ${names.length === 1 ? "is" : "are"} stuck now.`;
  }
  if (extra.noted)
    s +=
      to === "cancelled"
        ? " Your note goes into its brief if you reopen it."
        : " Your note goes into its next brief.";
  return s;
}

/** Each task's latest run as the daemon's display context holds it (`created_at` desc). */
function latestRuns(
  runs: readonly {
    taskId: string | null;
    specialist: string;
    createdAt: string;
    outcome: string;
  }[],
): Map<string, { created_at: string; specialist: string; outcome: string }> {
  const out = new Map<string, { created_at: string; specialist: string; outcome: string }>();
  for (const r of [...runs].sort((a, b) => b.createdAt.localeCompare(a.createdAt))) {
    if (!r.taskId || out.has(r.taskId)) continue;
    out.set(r.taskId, {
      created_at: r.createdAt,
      specialist: r.specialist,
      // The drawer's word for a run in flight is the store's "running".
      outcome: r.outcome === "Running" ? "running" : r.outcome,
    });
  }
  return out;
}

/**
 * As the daemon (F24, U-104): what the review that accepted a task left, from the fake's
 * reviews of it, the latest first (`acceptedPoints`).
 */
export function fakeAcceptedPoints(
  reviews: readonly ReviewView[],
  taskId: string,
): AcceptedPoints | null {
  return acceptedPoints(
    reviews
      .filter((r) => r.taskId === taskId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id)),
  );
}

/** As the daemon's `taskCheck`: the row's "Accepted, with N points from the critic". */
export function pointsCheck(points: AcceptedPoints | null): { pointsLine?: string } {
  const n = points?.points.length ?? 0;
  return n > 0 ? { pointsLine: pointsLine(n) } : {};
}

/** `GET /tasks/:id` from the fake's state: the drawer's view. */
export function fakeTaskDetail(
  task: TaskView,
  views: readonly TaskView[],
  requests: readonly HumanRequestView[],
  runs: readonly {
    id: string;
    taskId: string | null;
    specialist: string;
    createdAt: string;
    durationMs: number | null;
    cost: TaskView["actual"];
    outcome: string;
    verdict: string | null;
    reviewId: string | null;
    /** The specialist's report as the daemon serves it (a test may set its own). */
    report?: string;
    /** The whole report when `report` is cut, as the daemon serves it. */
    fullReport?: string;
    sessionId?: string;
    /** The files the run changed (default: index.html), as the daemon reads them from the log. */
    files?: string[];
    /** The pages a research run read (ADR 0107), as the daemon reads them from the Run row. */
    webSources?: {
      url: string;
      title: string | null;
      refused: string | null;
      byHelper?: true;
      /** F8: where a part of a long page started, when not at its start. */
      offset?: number;
    }[];
    /** C5-left-1, CS-6: a run the policy moved to another credential (the daemon's words). */
    switchLine?: string;
    /** Why a review stopped before its verdict, as the daemon words it (`reviewStopWords`). */
    stoppedBecause?: string;
    /** helpers-core (HL-9): the run that asked this helper; its row is the helper's. */
    parentRunId?: string;
    /** helpers-visible (HL-11): a helper's model and Run row artifacts, as the daemon keeps them. */
    model?: string;
    artifacts?: unknown[];
  }[],
  /** What the review ran and tried (ADR 0104), when a test seeded it. */
  evidence?: TaskReviewEvidence,
  /** The fake's reviews (F24, U-104: what the accepting review left). */
  reviews: readonly ReviewView[] = [],
): TaskDetailView {
  const points = fakeAcceptedPoints(reviews, task.id);
  const byId = new Map(views.map((v) => [v.id, v]));
  const mine = runs.filter((r) => r.taskId === task.id);
  const latest = mine[0];
  return {
    task,
    waitsOn: task.dependsOn.map((id) => {
      const dep = byId.get(id);
      return {
        taskId: id,
        title: dep?.title ?? null,
        status: dep ? (dep.display?.label ?? dep.status) : "No longer exists",
        done: dep?.status === "done",
      };
    }),
    waitedOnBy: views
      .filter(
        (v) => v.dependsOn.includes(task.id) && v.status !== "done" && v.status !== "cancelled",
      )
      .map((v) => ({ taskId: v.id, title: v.title })),
    // As the daemon: the critic's runs are the reviews, with no report or files of their own;
    // a helper's run (HL-9) reports to the run that asked it, never here, and changes no file.
    runs: mine.map((r) => {
      const helper = !!r.parentRunId;
      const review = !helper && r.specialist === "critic";
      // As the daemon (C-41): a review stopped from outside says so and who stopped it.
      const stoppedReview = review && (r.outcome === "killed" || r.outcome === "stopped");
      return {
        id: r.id,
        kind: helper ? ("helper" as const) : review ? ("review" as const) : ("work" as const),
        specialist: r.specialist,
        startedAt: r.createdAt,
        durationMs: r.durationMs,
        cost: r.cost,
        outcome: stoppedReview
          ? "Review stopped"
          : r.outcome === "success" || (helper && r.outcome === "completed")
            ? "Finished"
            : // As the daemon's `runOutcomeWords`: a stopped helper is stopped, never a review.
              helper && (r.outcome === "killed" || r.outcome === "stopped")
              ? "Stopped"
              : r.outcome,
        report: stoppedReview
          ? `The review stopped before the critic decided: ${r.stoppedBecause ?? "it was stopped"}.`
          : review || helper
            ? null
            : (r.report ?? "Wrote the page and checked it loads."),
        ...(r.fullReport && !review && !helper ? { fullReport: r.fullReport } : {}),
        files: review || helper ? [] : (r.files ?? ["index.html"]),
        ...(r.sessionId ? { sessionId: r.sessionId } : {}),
        ...(r.webSources?.length ? { webSources: r.webSources } : {}),
        ...(r.switchLine ? { switchLine: r.switchLine } : {}),
      };
    }),
    // helpers-visible (HL-11), as the daemon: the helpers the task's runs asked, oldest first,
    // worded by the daemon's own `helperEntry`.
    ...(() => {
      const helpers = mine
        .filter((r) => !!r.parentRunId)
        .slice()
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
        .map((r) =>
          helperEntry(
            {
              id: r.id,
              specialist: r.specialist,
              model: r.model ?? null,
              duration_ms: r.durationMs,
              outcome: r.outcome,
              artifacts: r.artifacts ?? [],
              cost_usd_micro: r.cost.usdMicro,
            },
            mine.find((p) => p.id === r.parentRunId)?.outcome ?? null,
            r.cost,
          ),
        );
      return helpers.length ? { helpers } : {};
    })(),
    review:
      latest?.reviewId && latest.verdict
        ? {
            id: latest.reviewId,
            verdict:
              latest.verdict === "accept"
                ? "The critic accepted it."
                : "The critic sent it back for changes.",
            summary: "The work meets the criteria.",
            open: latest.verdict === "accept" ? [] : ["Add a test for the empty query."],
            // As the daemon (ADR 0104): how a done task was checked, and the evidence.
            check:
              task.status === "done" && !/accepted without review/i.test(task.reason)
                ? {
                    ...((evidence?.tried.length ?? 0) > 0
                      ? { label: "Reviewed and tried" as const, tried: true }
                      : { label: "Reviewed" as const, tried: false }),
                    ...pointsCheck(points),
                  }
                : null,
            ...(task.status === "done" && !/accepted without review/i.test(task.reason)
              ? drawerPoints(points)
              : {}),
            ...(evidence ? { evidence } : {}),
          }
        : null,
    cards: requests
      .filter((r) => r.status === "open" && r.taskId === task.id)
      .map((r) => ({ requestId: r.id, question: r.why })),
  };
}
