import { namesList } from "@forerunner/runtime/daemon/take-out-words";
import { PRIORITY_LABELS } from "@forerunner/runtime/priority";
import { type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import {
  ApiError,
  describeError,
  type RunView,
  type TaskAction,
  type TaskTakeOutLook,
  type TaskTransitionView,
  type TaskView,
} from "../../api/client.ts";
import { Dialog } from "../../components/Dialog.tsx";
import { ExternalLink } from "../../components/ExternalLink.tsx";
import {
  Badge,
  Button,
  buttonClassName,
  EmptyState,
  ErrorBanner,
  Field,
  INPUT_CLASS,
  Loading,
  Money,
} from "../../components/ui.tsx";
import { formatMoney } from "../../lib/money.ts";
import { verdictLabel } from "../../lib/plain-words.ts";
import { displayNow, useRunKnown } from "../../lib/run-known.ts";
import {
  ACTIONS,
  actionExplain,
  actionsFor,
  builtOnLine,
  displayOf,
  elapsed,
  isFinished,
  reviewLevelName,
  reviewLevelValue,
  STATUS_FILTERS,
  specialistName,
  stuckLine,
  type TaskActionKey,
  WHO_PERSON,
  whoName,
} from "../../lib/task-actions.ts";
import { useAsync } from "../../lib/use-async.ts";
import { useClient, useIdentity, useUiState, useUiStore } from "../../store/context.tsx";
import { DependencyPicker } from "./DependencyPicker.tsx";
import { NewTaskDialog } from "./NewTaskDialog.tsx";
import { TaskDrawer } from "./TaskDrawer.tsx";

/** Latest run per task, for the verdict and specialist columns. */
export function latestRunByTask(runs: RunView[]): Map<string, RunView> {
  const map = new Map<string, RunView>();
  for (const r of runs) {
    if (!r.taskId) continue;
    const prev = map.get(r.taskId);
    if (!prev || r.createdAt > prev.createdAt) map.set(r.taskId, r);
  }
  return map;
}

export interface TaskFilter {
  /** A status in words (`TaskDisplay.key`), "" for all. */
  status: string;
  specialist: string;
  text: string;
}

/** The line under a task's cost (U-042): what it says and its tooltip. */
export interface TaskCapWords {
  text: string;
  title: string;
}

/** d1116-budget-all (BA-9): what a task's budget counts, the owner's answer of 2026-11-16. */
export const TASK_BUDGET_TITLE =
  "Its work, the critic's reviews and any fixes all count. The task pauses at this budget and keeps its work.";

/**
 * What a run of the task stops at (U-042), under its cost, for a task not done or cancelled.
 * d1116-budget-all (BA-9): with a budget of its own, the budget counts the one figure above it,
 * the task's work, the critic's reviews and any fixes (`spent`, the ledger's figure, which is
 * `actual`), so the line goes with it: "of $0.20 budget" while it is below the budget, and
 * "$0.20 budget used up" once nothing is left to start a run (`cap` 0) or the figure reached
 * the budget. Never "$0.00", never that reviews are not counted (before: '$0.11 of $0.20
 * budget left; reviews are not counted'). Without a budget, the specialist's limit per run. The
 * estimate is the plan's forecast and never stops a run.
 */
export function taskCapWords(
  task: Pick<TaskView, "capSource" | "budget" | "cap" | "actual" | "spent"> &
    Partial<Pick<TaskView, "display">>,
  specialist: string | null,
): TaskCapWords | null {
  if (task.capSource === "task_budget") {
    const budget = formatMoney(task.budget);
    const cost = task.spent ?? task.actual;
    const usedUp = task.cap.usdMicro <= 0 || cost.usdMicro >= task.budget.usdMicro;
    return {
      // fixup-w8-l4-leftovers (L4i-left-64): with nothing spent the row shows no amount, so the
      // line reads on its own ("$0.01 budget"; before, the fragment "of $0.01 budget").
      text: usedUp
        ? `${budget} budget used up`
        : cost.usdMicro > 0
          ? `of ${budget} budget`
          : `${budget} budget`,
      title: TASK_BUDGET_TITLE,
    };
  }
  if (task.capSource === "specialist_limit") {
    // w8h-github-words (W8h-ghw3-heldcost, never cut): another Forerunner's work holds the task,
    // so no Start runs it: no per-run limit is promised (before: 'each run stops at $2.40
    // (the coder's limit)' on a held row). Its own budget, a fact the person set, still shows.
    if (task.display?.key === "held") return null;
    // later #74: the specialist as the log names it ("the writer's limit"); Agent's choice names
    // none (before: "(coder limit)" beside "Agent's choice").
    const name = specialistName(specialist);
    return {
      text: `each run stops at ${formatMoney(task.cap)}${name ? ` (the ${name}'s limit)` : ""}`,
      title:
        "The task has no budget: each run stops at its specialist's limit. Set a budget to change it.",
    };
  }
  return null;
}

function TaskCap({ task, specialist }: { task: TaskView; specialist: string | null }) {
  const words = taskCapWords(task, specialist);
  if (!words) return null;
  return (
    <div
      className="max-w-[14rem] whitespace-normal text-xs text-neutral-500"
      data-testid="task-cap"
      title={words.title}
    >
      {words.text}
    </div>
  );
}

/**
 * The Critic column of a task with no "Reviewed" check (W15-42, design §5 rule 6): what is true
 * of the task, never a raw verdict. A task marked done without a review is "Not reviewed"; a
 * person's own task, which the critic never reviews, nothing; a failed task the critic sent back
 * "Failed review", any other failed or cancelled task nothing; otherwise the critic's last call
 * in words.
 */
export function criticColumn(
  task: { status: string; specialist?: string | null },
  verdict: string | null | undefined,
): { label: string; tone: "good" | "warn" | "neutral" } | null {
  if (task.specialist === WHO_PERSON) return null;
  if (task.status === "done") return { label: "Not reviewed", tone: "neutral" };
  if (task.status === "failed")
    return verdict === "revise" || verdict === "escalate"
      ? { label: "Failed review", tone: "warn" }
      : null;
  if (task.status === "cancelled" || !verdict) return null;
  // l4-selftasks-112 (c) (live check 4, LC-C18): a task not under review (Ready again after a
  // Redo, a draft, one that waits) shows no earlier run's verdict: before, a redone task read
  // "accepted" while the person had just said that work was wrong.
  if (task.status === "ready" || task.status === "draft" || task.status === "paused") return null;
  return {
    label: verdictLabel(verdict),
    tone: verdict === "accept" || verdict === "pass" ? "good" : "warn",
  };
}

/** The filters over what the rows show: the status in words, who does it, the title or outcome. */
export function filterTasks(tasks: TaskView[], filter: TaskFilter): TaskView[] {
  const text = filter.text.trim().toLowerCase();
  return tasks.filter((t) => {
    if (filter.status && displayOf(t).key !== filter.status) return false;
    if (filter.specialist && (t.specialist ?? "") !== filter.specialist) return false;
    if (text && !`${t.title} ${t.outcome}`.toLowerCase().includes(text)) return false;
    return true;
  });
}

/** The open tasks that wait on a task: Cancel names them (design §3.5). */
export function waitingOn(task: Pick<TaskView, "id">, tasks: readonly TaskView[]): TaskView[] {
  return tasks.filter((t) => t.dependsOn.includes(task.id) && !isFinished(t));
}

/** What a task's work builds on: what it waited for, and the accepted work it started from. */
const buildsOnOf = (t: TaskView): string[] => [...t.dependsOn, ...(t.buildsOn ?? [])];

/** The filters' names in the address (`?status=&who=&q=`). */
const FILTER_KEYS = ["status", "who", "q"] as const;
type KeptFilters = Record<(typeof FILTER_KEYS)[number], string>;
/** Each window's (store's) last Tasks filters per project, for a return to the tab. */
const keptFilters = new WeakMap<object, Map<string, KeptFilters>>();
function rememberedFilters(store: object): Map<string, KeptFilters> {
  let kept = keptFilters.get(store);
  if (!kept) {
    kept = new Map();
    keptFilters.set(store, kept);
  }
  return kept;
}

/** A change the person just made, with its one Undo (design §3.5). */
interface Moved {
  sentence: string;
  undoToken: string | null;
  /**
   * False for an answer the change log has no row of (Take this work out opens a pull request
   * on GitHub and changes no task): the line does not point to Changes.
   */
  inChanges?: boolean;
}

/**
 * The Tasks tab (design §3.5): one row per task in run order, its status in words, who does
 * it, cost and critic result; per-status actions with a one-line explanation, a note for the
 * agent and one Undo after each; the task drawer on a click of the title. Rows follow the work
 * live: the project's `project.changed` (a session began, finished or moved a task) reloads
 * them, and while a task runs they are read again every few seconds.
 */
export function TasksTab({
  projectId,
  defaultRiskTier,
  closed = null,
}: {
  projectId: string;
  /** The project card's default tier for a new task, named on the dialog's default option. */
  defaultRiskTier?: number;
  /**
   * OJ-06 (d1109-onerepo-join): a project closed into another (or removed) takes no new task: no
   * New task, and with no task left the line says where its tasks are ('Its tasks are in
   * "Site".'), with Open it to that page.
   */
  closed?: { text: string; to: string | null } | null;
}) {
  const client = useClient();
  const navigate = useNavigate();
  // sk-carried-nc (W8j-rvpw-crashrunning): whether a run is known now (the service answers).
  const known = useRunKnown();
  const tasks = useAsync(
    (signal) => client.tasks(projectId, { limit: 500 }, signal),
    [client, projectId],
  );
  const runs = useAsync(
    (signal) => client.runs(projectId, { limit: 500 }, signal),
    [client, projectId],
  );
  // The filters live in the address, so a reload and Back keep them; the project's tab links
  // carry no query, so this window also remembers them per project and puts them back when the
  // person returns to the tab (design §3.5: leave the tab and come back, they are still set).
  const [params, setParams] = useSearchParams();
  const status = params.get("status") ?? "";
  const who = params.get("who") ?? "";
  const q = params.get("q") ?? "";
  const filter: TaskFilter = useMemo(
    () => ({ status, specialist: who, text: q }),
    [status, who, q],
  );
  const uiStore = useUiStore();
  const remembered = rememberedFilters(uiStore);
  const arrived = useRef(false);
  useEffect(() => {
    if (arrived.current) return;
    arrived.current = true;
    const kept = remembered.get(projectId);
    if (!kept || FILTER_KEYS.some((k) => params.has(k))) return;
    setParams(
      (prev) => {
        const p = new URLSearchParams(prev);
        for (const k of FILTER_KEYS) if (kept[k]) p.set(k, kept[k]);
        return p;
      },
      { replace: true },
    );
  }, [remembered, projectId, params, setParams]);
  // Whatever set them (these fields, a link with a filter), they are kept for the next visit.
  useEffect(() => {
    if (arrived.current) remembered.set(projectId, { status, who, q });
  }, [remembered, projectId, status, who, q]);
  const setFilter = (patch: Partial<TaskFilter>) => {
    const next = { ...filter, ...patch };
    const values = { status: next.status, who: next.specialist, q: next.text };
    setParams(
      (prev) => {
        const p = new URLSearchParams(prev);
        for (const k of FILTER_KEYS) {
          if (values[k]) p.set(k, values[k]);
          else p.delete(k);
        }
        return p;
      },
      { replace: true },
    );
  };
  const openId = params.get("task");
  const setOpen = (id: string | null) =>
    setParams(
      (prev) => {
        const p = new URLSearchParams(prev);
        if (id) p.set("task", id);
        else p.delete("task");
        return p;
      },
      { replace: true },
    );

  const [newOpen, setNewOpen] = useState(false);
  const [pending, setPending] = useState<{ task: TaskView; action: TaskAction } | null>(null);
  const [editingDeps, setEditingDeps] = useState<TaskView | null>(null);
  const [takingOut, setTakingOut] = useState<TaskView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [moved, setMoved] = useState<Moved | null>(null);
  const [undoBusy, setUndoBusy] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  const reloadAll = useCallback(() => {
    tasks.reload();
    runs.reload();
  }, [tasks.reload, runs.reload]);
  const identity = useIdentity();
  const refreshInboxCount = () => {
    if (!identity) return;
    void client
      .inbox(identity.humanId)
      .then((inbox) =>
        uiStore.dispatch({
          type: "blockingCount",
          count: inbox.needsYouCount ?? inbox.blockingCount,
        }),
      )
      .catch(() => {
        // the /events stream or the next poll brings the count
      });
  };

  // Live (design §3.5): the store re-reads the project card on every `project.changed`, which
  // the daemon sends when a session moves a task; the rows follow it, once per burst.
  const card = useUiState((s) => s.projects.find((p) => p.id === projectId));
  const seenCard = useRef(card);
  useEffect(() => {
    if (seenCard.current === card) return;
    seenCard.current = card;
    const handle = setTimeout(reloadAll, 200);
    return () => clearTimeout(handle);
  }, [card, reloadAll]);
  // While a task runs (or the critic reviews it) the rows are read again every few seconds
  // too, in case the event stream is down, and "Running (2 min)" counts on.
  const active = (tasks.data ?? []).some((t) =>
    ["claimed", "in_progress", "in_review"].includes(t.status),
  );
  useEffect(() => {
    if (!active) return;
    const handle = setInterval(() => {
      setNow(Date.now());
      reloadAll();
    }, 5000);
    return () => clearInterval(handle);
  }, [active, reloadAll]);

  const all = useMemo(() => tasks.data ?? [], [tasks.data]);
  const byTask = useMemo(() => latestRunByTask(runs.data ?? []), [runs.data]);
  const specialists = useMemo(
    () => [...new Set(all.map((t) => t.specialist).filter((s): s is string => !!s))].sort(),
    [all],
  );
  const visible = useMemo(() => filterTasks(all, filter), [all, filter]);

  /** Put the task the daemon answered into its row. */
  const replaceRow = (updated: TaskView) =>
    tasks.setData((prev) => (prev ? prev.map((t) => (t.id === updated.id ? updated : t)) : prev));
  const changed = (r: TaskTransitionView) => {
    const { change, ...updated } = r;
    replaceRow(updated);
    setMoved(change ? { sentence: change.sentence, undoToken: change.undoToken } : null);
    setError(null);
    // Others may change with it (what waits on a cancelled task is stuck now).
    tasks.reload();
  };

  const start = (task: TaskView, key: TaskActionKey) => {
    if (key === "edit") return setOpen(task.id);
    if (key === "dependencies") return setEditingDeps(task);
    // "Opens its card in the Inbox": that card, as Home's Answer does (later #55's sibling).
    if (key === "answer") {
      const card = displayOf(task).blocker;
      return navigate(
        card?.kind === "card" && card.requestId
          ? `/inbox#card-${encodeURIComponent(card.requestId)}`
          : "/inbox",
      );
    }
    // U-111 (W8j-lce-captask-answer): the Settings place its card links (the project's budget is
    // under Other settings).
    if (key === "open_settings") return navigate(displayOf(task).blocker?.settings ?? "/settings");
    if (key === "take_out") return setTakingOut(task);
    // W1: it only undoes a take-out, so it asks nothing; its answer stands above the list.
    if (key === "put_back") {
      setMoved(null);
      return void client.putBackTask(task.id).then(
        (answer) => {
          if (answer.state === "refused") return setError(answer.sentence);
          setError(null);
          setMoved({ sentence: answer.sentence, undoToken: null, inChanges: false });
          tasks.reload();
        },
        (e) => setError(describeError(e)),
      );
    }
    setPending({ task, action: key });
  };

  return (
    <div className="space-y-3" data-testid="tasks">
      <div className="flex flex-wrap items-end gap-2">
        <label className="text-sm">
          <span className="mb-1 block text-xs text-neutral-500">Status</span>
          <select
            className={INPUT_CLASS}
            value={filter.status}
            onChange={(e) => setFilter({ status: e.target.value })}
            data-testid="filter-status"
          >
            <option value="">All</option>
            {STATUS_FILTERS.map((s) => (
              <option key={s.key} value={s.key}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm">
          <span className="mb-1 block text-xs text-neutral-500">Who does it</span>
          <select
            className={INPUT_CLASS}
            value={filter.specialist}
            onChange={(e) => setFilter({ specialist: e.target.value })}
            data-testid="filter-specialist"
          >
            <option value="">Anyone</option>
            {specialists.map((s) => (
              <option key={s} value={s}>
                {whoName(s)}
              </option>
            ))}
          </select>
        </label>
        <label className="flex-1 text-sm">
          <span className="mb-1 block text-xs text-neutral-500">Search</span>
          <input
            className={INPUT_CLASS}
            value={filter.text}
            onChange={(e) => setFilter({ text: e.target.value })}
            placeholder="title or what done looks like"
            data-testid="filter-text"
          />
        </label>
        <Button variant="ghost" onClick={reloadAll}>
          Refresh
        </Button>
        {closed ? null : (
          <Button variant="primary" onClick={() => setNewOpen(true)} data-testid="new-task">
            New task
          </Button>
        )}
      </div>
      {error ? <ErrorBanner message={error} /> : null}
      {moved ? (
        <div className="flex flex-wrap items-center gap-2 text-sm" data-testid="task-moved">
          <output data-testid="task-moved-sentence">{moved.sentence}</output>
          {moved.undoToken ? (
            <Button
              variant="ghost"
              disabled={undoBusy}
              onClick={() => {
                const id = moved.undoToken;
                if (!id) return;
                setUndoBusy(true);
                void client
                  .undoChange(id)
                  .then((r) => {
                    if (r.status === "done" || r.status === "partial") {
                      setMoved({ sentence: r.sentence ?? "Undone.", undoToken: null });
                      setError(null);
                      tasks.reload();
                      // An undo can put a withdrawn card back: the header's count follows.
                      refreshInboxCount();
                    } else {
                      setError(`Not undone: ${r.reason ?? r.status}.`);
                    }
                  })
                  .catch((err: unknown) => setError(describeError(err)))
                  .finally(() => setUndoBusy(false));
              }}
              data-testid="task-moved-undo"
            >
              Undo
            </Button>
          ) : null}
          {moved.inChanges === false ? null : (
            <Link
              to="/changes"
              className="text-xs text-blue-700 hover:underline dark:text-blue-300"
            >
              In Changes
            </Link>
          )}
        </div>
      ) : null}
      {tasks.loading && !tasks.data ? <Loading what="tasks" /> : null}
      {tasks.error && !tasks.data ? (
        <ErrorBanner message={tasks.error} onRetry={tasks.reload} />
      ) : null}
      {tasks.data && tasks.data.length === 0 ? (
        <EmptyState testId="no-tasks">
          {closed ? (
            <>
              {closed.text}
              {closed.to ? (
                <>
                  {" "}
                  <Link to={closed.to} className={buttonClassName("secondary")}>
                    Open it
                  </Link>
                </>
              ) : null}
            </>
          ) : (
            "No tasks yet. Press New task, or describe them in Chat."
          )}
        </EmptyState>
      ) : null}
      {tasks.data && tasks.data.length > 0 ? (
        <div className="overflow-x-auto">
          <table className="w-full text-sm" data-testid="task-table">
            <thead className="text-left text-xs text-neutral-500">
              <tr>
                <th className="py-1 pr-2">Task</th>
                <th className="py-1 pr-2">Status</th>
                <th className="py-1 pr-2">Who does it</th>
                <th className="py-1 pr-2">Cost</th>
                <th className="py-1 pr-2" title="The critic's last review of the task">
                  Critic
                </th>
                <th className="py-1">Actions</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((t) => {
                const run = byTask.get(t.id);
                const prUrl = t.prUrl ?? run?.prUrl ?? null;
                // sk-carried-nc (W8j-rvpw-crashrunning): a running row reads "Not known now"
                // while the background service does not answer.
                const d = displayNow(displayOf(t), known);
                const since = d.key === "running" ? elapsed(d.since, now) : null;
                const who = t.specialist ?? run?.specialist ?? null;
                return (
                  <tr
                    key={t.id}
                    className="border-t border-neutral-100 align-top dark:border-neutral-800"
                    data-testid="task-row"
                    data-task-id={t.id}
                    data-status={d.key}
                  >
                    <td className="py-1.5 pr-2">
                      <button
                        type="button"
                        className="text-left font-medium hover:underline"
                        onClick={() => setOpen(t.id)}
                        data-testid="task-title"
                      >
                        {t.title}
                      </button>
                      <div className="text-xs text-neutral-500">
                        {reviewLevelName(reviewLevelValue(t.riskTier, t.specialist))} ·{" "}
                        {PRIORITY_LABELS[t.priority]} priority
                        {t.attempt > 1 ? ` · attempt ${t.attempt}` : ""}
                        {prUrl ? (
                          <>
                            {" · "}
                            <ExternalLink href={prUrl} variant="inline" testId="pr-link">
                              PR
                            </ExternalLink>
                          </>
                        ) : null}
                      </div>
                    </td>
                    <td className="py-1.5 pr-2">
                      <Badge tone={d.tone} testId="task-status">
                        {d.label}
                      </Badge>
                      {d.key === "running" && (d.agentName || since) ? (
                        <div className="text-xs text-neutral-500" data-testid="task-running">
                          {[d.agentName, since].filter(Boolean).join(", ")}
                        </div>
                      ) : null}
                    </td>
                    <td className="py-1.5 pr-2">{whoName(who)}</td>
                    <td className="py-1.5 pr-2 whitespace-nowrap">
                      {/* W15-20: what it cost, its reviews included, as Costs reads it.
                          w8-l4-leftovers (L4i-left-64, design section 5 rule 5): nothing for a
                          task that spent nothing (before, every such row read "$0.00"). */}
                      {(t.spent ?? t.actual).usdMicro > 0 ? (
                        <Money value={t.spent ?? t.actual} />
                      ) : null}
                      {isFinished(t) || who === WHO_PERSON ? null : (
                        <TaskCap task={t} specialist={who} />
                      )}
                    </td>
                    <td className="py-1.5 pr-2" data-testid="task-critic">
                      {t.check ? (
                        <>
                          {/* ADR 0104: a done task says how it was checked. */}
                          <Badge tone="good" testId="task-check">
                            {t.check.label}
                          </Badge>
                          {/* F24 (U-104): and what the critic left when it accepted. */}
                          {t.check.pointsLine ? (
                            <div
                              className="mt-0.5 text-xs text-neutral-600 dark:text-neutral-400"
                              data-testid="task-check-points"
                            >
                              {t.check.pointsLine}
                            </div>
                          ) : null}
                        </>
                      ) : (
                        (() => {
                          const said = criticColumn(t, run?.verdict);
                          return said ? <Badge tone={said.tone}>{said.label}</Badge> : "—";
                        })()
                      )}
                    </td>
                    <td className="py-1.5">
                      <div className="flex flex-wrap gap-1">
                        {actionsFor(d.key, t)
                          .filter((a) => a !== "edit" && a !== "dependencies")
                          .map((a, i) => (
                            <Button
                              key={a}
                              variant={i === 0 && a !== "cancel" ? "secondary" : "ghost"}
                              className="px-2 py-0.5 text-xs"
                              title={actionExplain(a, t)}
                              onClick={() => start(t, a)}
                              data-testid={`action-${a}`}
                            >
                              {ACTIONS[a].label}
                            </Button>
                          ))}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {visible.length === 0 ? <EmptyState>No task matches the filters.</EmptyState> : null}
        </div>
      ) : null}
      <NewTaskDialog
        open={newOpen}
        onClose={() => setNewOpen(false)}
        projectId={projectId}
        defaultRiskTier={defaultRiskTier}
        onCreated={(r) => changed(r)}
      />
      <TaskDrawer
        taskId={openId}
        tasks={all}
        latestRun={openId ? byTask.get(openId) : undefined}
        onClose={() => setOpen(null)}
        onAction={(task, key) => start(task, key)}
        onChanged={changed}
      />
      <DependenciesDialog
        task={editingDeps}
        tasks={tasks.data}
        onClose={() => setEditingDeps(null)}
        onSave={async (task, dependsOn, note) => {
          changed(
            await client.setTaskDependencies(task.id, {
              version: task.version,
              dependsOn,
              ...(note ? { note } : {}),
            }),
          );
          setEditingDeps(null);
        }}
      />
      <TakeOutDialog
        task={takingOut}
        tasks={all}
        onClose={() => setTakingOut(null)}
        onConfirm={async (task, opts) => {
          const answer = await client.takeOutTask(task.id, opts);
          if (answer.state === "refused") throw new Error(answer.sentence);
          // The answer is the outcome (the pull request that waits, or the conflict): it stands
          // above the list like a moved task's sentence, with no Undo (close the pull request
          // on GitHub instead).
          setMoved({ sentence: answer.sentence, undoToken: null, inChanges: false });
          setTakingOut(null);
          tasks.reload();
          if (answer.state === "conflict" && !inFolder(task)) refreshInboxCount();
        }}
      />
      <ActionDialog
        pending={pending}
        tasks={all}
        onClose={() => setPending(null)}
        onConfirm={async (note) => {
          if (!pending) return;
          try {
            changed(
              await client.taskAction(pending.task.id, {
                version: pending.task.version,
                action: pending.action,
                ...(note ? { note } : {}),
              }),
            );
            setPending(null);
          } catch (err) {
            // The task changed meanwhile: the row and the dialog show what it is now.
            const now = changedMeanwhile(err);
            if (now) {
              replaceRow(now);
              setPending({ task: now, action: pending.action });
            }
            throw err;
          }
        }}
      />
    </div>
  );
}

/** The task as it is now, from a 409 that says the row was out of date. */
export function changedMeanwhile(err: unknown): TaskView | null {
  if (!(err instanceof ApiError) || err.status !== 409) return null;
  const task = err.details?.task as TaskView | undefined;
  return task && typeof task.id === "string" && typeof task.version === "number" ? task : null;
}

/**
 * One action's dialog (design §3.5): "Pause "X"?", the action's one-line consequence (Cancel
 * names the tasks that wait on it), and "Note for the agent (optional)", which goes into the
 * task's next brief. A task that changed meanwhile is shown as it is now, once.
 */
export function ActionDialog({
  pending,
  tasks,
  onClose,
  onConfirm,
}: {
  pending: { task: TaskView; action: TaskAction } | null;
  tasks: readonly TaskView[];
  onClose: () => void;
  onConfirm: (note: string) => Promise<void>;
}) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [shown, setShown] = useState<string | null>(null);
  const key = pending ? `${pending.task.id}:${pending.action}` : null;
  if (key !== shown) {
    setShown(key);
    if (!pending || !shown?.startsWith(`${pending.task.id}:`)) {
      setNote("");
      setError(null);
    }
  }
  if (!pending) return null;
  const { task, action } = pending;
  const def = ACTIONS[action];
  const offered = actionsFor(displayOf(task).key, task).includes(action);
  const also =
    action === "cancel"
      ? stuckLine(waitingOn(task, tasks).map((t) => t.title))
      : action === "redo"
        ? builtOnLine(
            tasks
              .filter((t) => t.status === "done" && buildsOnOf(t).includes(task.id))
              .map((t) => t.title),
          )
        : null;
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await onConfirm(note.trim());
      setNote("");
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open onClose={onClose} title={`${def.label} "${task.title}"?`} testId="action-dialog">
      <form onSubmit={submit} className="space-y-3">
        <p className="text-sm" data-testid="action-explain">
          {actionExplain(action, task)}
          {also ? ` ${also}` : ""}
        </p>
        {/* w8h-github-work-rest (W8f-left-2): Mark done runs nothing, so no brief takes a note. */}
        {offered && action !== "mark_done" ? (
          <Field label="Note for the agent (optional)" hint="Goes into the task's next brief.">
            <textarea
              className={`${INPUT_CLASS} min-h-16`}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              data-testid="action-note"
            />
          </Field>
        ) : null}
        {error ? <ErrorBanner message={error} /> : null}
        <div className="flex justify-end gap-2">
          <Button onClick={onClose} data-testid="dismiss-action">
            {action === "cancel" ? "Keep task" : "Not now"}
          </Button>
          {offered ? (
            <Button
              variant={action === "cancel" ? "danger" : "primary"}
              type="submit"
              disabled={busy}
              data-testid="confirm-action"
            >
              {busy ? "Saving…" : action === "cancel" ? "Cancel task" : def.label}
            </Button>
          ) : null}
        </div>
      </form>
    </Dialog>
  );
}

/**
 * "Take this work out" (merged-actions, the owner's decision of 2026-11-02): what pressing it
 * really does, read from the daemon first (`takeOutLook`, the walk of 2026-12-23: the dialog said
 * it takes the changes out, and only the answer said that later work kept them in), the done tasks
 * that built on it, and the person's yes. On GitHub that is a pull request that reverts the task's
 * merge; in a project worked on in a folder the changes leave it at once. Where it does not all
 * come out by itself, an agent's task that does it by hand is offered with about what it costs. A
 * refusal stays in the dialog in the daemon's words.
 */
export function TakeOutDialog({
  task,
  tasks,
  onClose,
  onConfirm,
}: {
  task: TaskView | null;
  tasks: readonly TaskView[];
  onClose: () => void;
  onConfirm: (task: TaskView, opts: { byHand?: boolean }) => Promise<void>;
}) {
  const client = useClient();
  const [busy, setBusy] = useState<"take" | "task" | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Null while it is read; "unread" when it could not be: the press then says what happened.
  const [look, setLook] = useState<TaskTakeOutLook | "unread" | null>(null);
  const id = task?.id ?? null;
  useEffect(() => {
    setError(null);
    setLook(null);
    if (!id) return;
    const stop = new AbortController();
    client.takeOutLook(id, stop.signal).then(
      (l) => !stop.signal.aborted && setLook(l),
      () => !stop.signal.aborted && setLook("unread"),
    );
    return () => stop.abort();
  }, [client, id]);
  if (!task) return null;
  const read = look === "unread" ? null : look;
  const builtOn = read?.builtOn ?? builtOnTitles(task, tasks);
  // The daemon's words for the list ("A", "B", "C" and 1 more), so the dialog and the answer agree.
  const list = namesList(builtOn.map((t) => `"${t}"`));
  const act = async (what: "take" | "task") => {
    if (busy || !look) return;
    setBusy(what);
    setError(null);
    try {
      await onConfirm(task, what === "task" ? { byHand: true } : {});
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusy(null);
    }
  };
  const comesOut = read?.result !== "by_hand" && read?.result !== "refused";
  const byHand = read?.byHand ?? null;
  return (
    <Dialog open onClose={onClose} title={`Take "${task.title}" out?`} testId="take-out-dialog">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void act(comesOut ? "take" : "task");
        }}
        className="space-y-3"
      >
        <p className="text-sm" data-testid="take-out-explain">
          {read?.sentence ?? actionExplain("take_out", task)}
        </p>
        {byHand ? (
          <p className="text-sm" data-testid="take-out-by-hand">
            {byHand.sentence}
          </p>
        ) : null}
        {builtOn.length && comesOut ? (
          <p className="text-sm" data-testid="take-out-built-on">
            {list} came later and may need this work.
          </p>
        ) : null}
        {look ? null : (
          <p className="text-xs text-neutral-500" role="status" data-testid="take-out-looking">
            Checking what would come out…
          </p>
        )}
        {error ? <ErrorBanner message={error} /> : null}
        <div className="flex flex-wrap justify-end gap-2">
          <Button onClick={onClose} data-testid="dismiss-take-out">
            {read?.result === "refused" ? "Close" : "Not now"}
          </Button>
          {byHand ? (
            <Button
              variant={comesOut ? undefined : "primary"}
              type={comesOut ? "button" : "submit"}
              onClick={comesOut ? () => void act("task") : undefined}
              disabled={!!busy}
              data-testid="confirm-by-hand"
            >
              {busy === "task" ? "Adding it…" : "Add the task"}
            </Button>
          ) : null}
          {comesOut ? (
            <Button
              variant="primary"
              type="submit"
              disabled={!!busy || !look}
              data-testid="confirm-take-out"
            >
              {busy === "take"
                ? "Taking it out…"
                : read?.result === "partly"
                  ? "Take out what can go"
                  : "Take it out"}
            </Button>
          ) : null}
        </div>
      </form>
    </Dialog>
  );
}

/** Whether the task's work is in the project's folder on this computer, not on GitHub (W1). */
const inFolder = (task: TaskView): boolean => task.display?.takeOut?.where === "folder";

/** The done tasks that built on `task`, directly or through another (as the daemon names them). */
function builtOnTitles(task: TaskView, tasks: readonly TaskView[]): string[] {
  const out: string[] = [];
  const seen = new Set([task.id]);
  let frontier = [task.id];
  while (frontier.length) {
    const next: string[] = [];
    for (const t of tasks)
      if (!seen.has(t.id) && buildsOnOf(t).some((d) => frontier.includes(d))) {
        seen.add(t.id);
        next.push(t.id);
        if (t.status === "done") out.push(t.title);
      }
    frontier = next;
  }
  return out;
}

/**
 * Change what a task waits for (U-040, design §3.5): the project's tasks by title, a note for
 * the agent; the daemon refuses a cancelled task, the task itself and a cycle with a message
 * naming them, shown here. Logged with its Undo.
 */
function DependenciesDialog({
  task,
  tasks,
  onClose,
  onSave,
}: {
  task: TaskView | null;
  tasks: readonly TaskView[] | null;
  onClose: () => void;
  onSave: (task: TaskView, dependsOn: string[], note: string) => Promise<void>;
}) {
  const [selected, setSelected] = useState<string[]>([]);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [shown, setShown] = useState<string | null>(null);
  // A new task to edit resets the form to what that task waits on now.
  if (task && shown !== task.id) {
    setShown(task.id);
    setSelected([...task.dependsOn]);
    setNote("");
    setError(null);
  }
  if (!task && shown !== null) setShown(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy || !task) return;
    setBusy(true);
    setError(null);
    try {
      await onSave(task, selected, note.trim());
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      open={task !== null}
      onClose={onClose}
      title={task ? `What "${task.title}" waits for` : ""}
      testId="dependencies-dialog"
    >
      <form onSubmit={submit} className="space-y-3">
        <p className="text-sm">{ACTIONS.dependencies.explain}</p>
        <fieldset className="text-sm">
          <legend className="mb-1 block font-medium">It runs after</legend>
          <DependencyPicker
            tasks={tasks}
            selected={selected}
            onChange={setSelected}
            excludeId={task?.id}
          />
          <span className="mt-1 block text-xs text-neutral-500 dark:text-neutral-400">
            A session runs this task only once every task ticked here is done. Untick all to let it
            run on its own.
          </span>
        </fieldset>
        <Field label="Note for the agent (optional)" hint="Goes into the task's next brief.">
          <input
            className={INPUT_CLASS}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            data-testid="dependencies-note"
          />
        </Field>
        {error ? <ErrorBanner message={error} /> : null}
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>Back</Button>
          <Button variant="primary" type="submit" disabled={busy} data-testid="save-dependencies">
            {busy ? "Saving…" : "Save"}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
