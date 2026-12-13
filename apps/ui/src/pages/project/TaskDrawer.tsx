import {
  DEFAULT_TASK_PRIORITY,
  PRIORITY_LABELS,
  TASK_PRIORITIES,
} from "@forerunner/runtime/priority";
import { type FormEvent, useState } from "react";
import { Link } from "react-router";
import {
  describeError,
  type RunView,
  type TaskDetailView,
  type TaskReviewEvidence,
  type TaskTransitionView,
  type TaskView,
  type UpdateTaskInput,
} from "../../api/client.ts";
import { Dialog } from "../../components/Dialog.tsx";
import { ExternalLink } from "../../components/ExternalLink.tsx";
import { RichText } from "../../components/RichText.tsx";
import {
  Badge,
  Button,
  ErrorBanner,
  Field,
  INPUT_CLASS,
  Loading,
  Money,
} from "../../components/ui.tsx";
import {
  chfInputProblem,
  chfToMicro,
  formatAmount,
  formatMoney,
  type MoneyLike,
  rateOf,
  usdMicroToChfMicro,
} from "../../lib/money.ts";
import { displayNow, useRunKnown } from "../../lib/run-known.ts";
import { taskStepsFromLog, useSessionLog } from "../../lib/session-steps.ts";
import {
  ACTIONS,
  actionExplain,
  actionsFor,
  displayOf,
  FULL_REVIEW_SPECIALISTS,
  FULL_REVIEW_TIER,
  reviewLevelChoices,
  reviewLevelName,
  reviewLevelValue,
  type TaskActionKey,
  WHO_AGENT,
  whoName,
} from "../../lib/task-actions.ts";
import { formatDateTime } from "../../lib/time.ts";
import { useAsync } from "../../lib/use-async.ts";
import { useClient, useStreamOptions, useUiState } from "../../store/context.tsx";
import { TASK_BUDGET_HINT, useDockerReady, useWhoChoices } from "./NewTaskDialog.tsx";

/**
 * The task drawer (design §3.5): what the task asks for (outcome, criteria), what it waits for
 * and what waits on it, its runs (who ran it, the report or error, the files changed), the
 * critic's review in words, its open Inbox cards and the PR; every action of its status with
 * its one-line explanation beside it; Edit in place. Opened by a click on a task's title; the
 * address keeps it (`?task=`), so a reload opens it again.
 */
export function TaskDrawer({
  taskId,
  tasks,
  latestRun,
  reference,
  onClose,
  onAction,
  onChanged,
}: {
  taskId: string | null;
  tasks: readonly TaskView[];
  /** The task's latest run as the Tasks tab last read the project's runs (its cost moves per call). */
  latestRun?: Pick<RunView, "id" | "cost"> | undefined;
  reference?: MoneyLike;
  onClose: () => void;
  onAction: (task: TaskView, action: TaskActionKey) => void;
  onChanged: (r: TaskTransitionView) => void;
}) {
  const client = useClient();
  const row = tasks.find((t) => t.id === taskId);
  // Read again whenever the row changes (an action, a session moved it), and while a run goes on
  // whenever its spend moves (L3-run-4): each model call's cost reaches the task and its run
  // without a new version (ADR 0112 point 6), so the run line kept the figure it read first. The
  // task's spend and its latest run's cost are two writes, so both are in the key; useAsync keeps
  // what it showed while it reads again, so nothing flickers and the Edit form is left alone.
  const detail = useAsync(
    (signal) => (taskId ? client.task(taskId, signal) : Promise.resolve(null)),
    [
      client,
      taskId,
      row?.version,
      row?.status,
      row?.spent?.usdMicro ?? row?.actual.usdMicro,
      latestRun?.id,
      latestRun?.cost.usdMicro,
    ],
  );
  const [editing, setEditing] = useState(false);
  const [shown, setShown] = useState<string | null>(null);
  if (shown !== taskId) {
    setShown(taskId);
    setEditing(false);
  }
  if (!taskId) return null;
  const d = detail.data;
  const task = row ?? d?.task;
  return (
    <Dialog open onClose={onClose} title={task?.title ?? "Task"} testId="task-drawer" wide>
      {!d && detail.loading ? <Loading what="the task" /> : null}
      {detail.error && !d ? <ErrorBanner message={detail.error} onRetry={detail.reload} /> : null}
      {task && d ? (
        editing ? (
          <EditTaskForm
            task={task}
            reference={reference}
            onCancel={() => setEditing(false)}
            onSaved={(r) => {
              onChanged(r);
              setEditing(false);
              detail.reload();
            }}
          />
        ) : (
          <DrawerBody
            task={task}
            detail={d}
            onAction={(key) => (key === "edit" ? setEditing(true) : onAction(task, key))}
          />
        )
      ) : null}
    </Dialog>
  );
}

function DrawerBody({
  task,
  detail,
  onAction,
}: {
  task: TaskView;
  detail: TaskDetailView;
  onAction: (key: TaskActionKey) => void;
}) {
  // sk-carried-nc (W8j-rvpw-crashrunning): "Not known now" while the service does not answer.
  const d = displayNow(displayOf(task), useRunKnown());
  const prUrl = task.prUrl;
  return (
    <div className="space-y-4 text-sm" data-testid="task-drawer-body">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={d.tone} testId="drawer-status">
          {d.label}
        </Badge>
        <span className="text-xs text-neutral-500">
          {reviewLevelName(reviewLevelValue(task.riskTier, task.specialist))} ·{" "}
          {PRIORITY_LABELS[task.priority]} priority · {whoName(task.specialist)}
          {/* fixup-w8-l4-leftovers (L4i-left-64, design section 5 rule 5): nothing spent shows no
              amount (before, "spent CHF 0.00"); a budget of its own is named alone. */}
          {(task.spent ?? task.actual).usdMicro > 0 ? (
            <>
              {" "}
              · spent <Money value={task.spent ?? task.actual} />
              {/* d1116-budget-all (BA-9): the budget its one figure counts against, as the row says. */}
              {task.capSource === "task_budget" ? ` of ${formatMoney(task.budget)} budget` : null}
            </>
          ) : task.capSource === "task_budget" ? (
            ` · budget ${formatMoney(task.budget)}`
          ) : null}
        </span>
      </div>
      {/* skills-agents (SK-32): the skills its next run gets, as the plan card said them;
          nothing when none. First under the header (a later Helpers section goes below it). */}
      {detail.skills && detail.skills.length > 0 ? (
        <p className="text-neutral-700 dark:text-neutral-300" data-testid="drawer-skills">
          Skills: {detail.skills.join(", ")}
        </p>
      ) : null}
      {/* helpers-visible (HL-11, ADR 0125): the helpers its runs asked, below "Skills:". */}
      {detail.helpers && detail.helpers.length > 0 ? <Helpers helpers={detail.helpers} /> : null}
      {d.detail ? <p className="text-neutral-700 dark:text-neutral-300">{d.detail}</p> : null}
      {/* d1109-selftasks-chat (SC-8): what the agent did to the task, in the daemon's words. */}
      {task.agentChange ? (
        <p className="text-neutral-700 dark:text-neutral-300" data-testid="drawer-agent-change">
          {task.agentChange}
        </p>
      ) : null}

      <section data-testid="drawer-asks">
        <h3 className="font-medium">What done looks like</h3>
        <p className="whitespace-pre-wrap">{task.outcome || "Not said."}</p>
        {task.acceptanceCriteria.length > 0 ? (
          <ul className="mt-1 list-disc pl-5" data-testid="drawer-criteria">
            {task.acceptanceCriteria.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
        ) : null}
      </section>

      <section data-testid="drawer-actions">
        <h3 className="font-medium">What you can do</h3>
        <ul className="mt-1 space-y-1">
          {actionsFor(d.key, task).map((key) => (
            <li key={key} className="flex flex-wrap items-baseline gap-2">
              <Button
                variant={key === "cancel" ? "ghost" : "secondary"}
                className="px-2 py-0.5 text-xs"
                onClick={() => onAction(key)}
                data-testid={`drawer-action-${key}`}
              >
                {ACTIONS[key].label}
              </Button>
              <span
                className="text-xs text-neutral-600 dark:text-neutral-400"
                data-testid={`drawer-explain-${key}`}
              >
                {actionExplain(key, task)}
              </span>
            </li>
          ))}
        </ul>
      </section>

      {detail.waitsOn.length > 0 || detail.waitedOnBy.length > 0 ? (
        <section data-testid="drawer-waits">
          {detail.waitsOn.length > 0 ? (
            <>
              <h3 className="font-medium">It waits for</h3>
              <ul className="list-disc pl-5">
                {detail.waitsOn.map((w) => (
                  <li key={w.taskId}>
                    {w.title ? `"${w.title}"` : "A task that no longer exists"}: {w.status}
                  </li>
                ))}
              </ul>
            </>
          ) : null}
          {detail.waitedOnBy.length > 0 ? (
            <>
              <h3 className="mt-2 font-medium">Waiting on it</h3>
              <ul className="list-disc pl-5">
                {detail.waitedOnBy.map((w) => (
                  <li key={w.taskId}>"{w.title}"</li>
                ))}
              </ul>
            </>
          ) : null}
        </section>
      ) : null}

      {detail.cards.length > 0 ? (
        <section data-testid="drawer-cards">
          <h3 className="font-medium">In your Inbox</h3>
          <ul className="list-disc pl-5">
            {detail.cards.map((c) => (
              <li key={c.requestId}>
                {c.question}{" "}
                <Link
                  to={`/inbox#card-${encodeURIComponent(c.requestId)}`}
                  className="text-blue-700 hover:underline dark:text-blue-300"
                >
                  Open
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section data-testid="drawer-runs">
        <h3 className="font-medium">Runs</h3>
        {detail.runs.length === 0 ? (
          <p className="text-neutral-500">No run yet.</p>
        ) : (
          <ul className="space-y-2">
            {detail.runs.map((r, i) => (
              <RunEntry
                key={r.id}
                run={r}
                task={task}
                // The newest work run of a running task is the one in flight.
                live={
                  d.key === "running" &&
                  r.kind === "work" &&
                  detail.runs.findIndex((x) => x.kind === "work") === i
                }
              />
            ))}
          </ul>
        )}
      </section>

      {detail.review ? (
        <section data-testid="drawer-review">
          <h3 className="font-medium">Review</h3>
          {detail.review.check ? (
            <p data-testid="drawer-check">
              <Badge tone="good">{detail.review.check.label}</Badge>{" "}
              {/* F24 (U-104): only what the critic read the work against, nothing more. */}
              {detail.review.check.tried
                ? triedLine(detail.review.evidence?.tried ?? [])
                : "The critic read the work against what done looks like, as written above."}
            </p>
          ) : (
            <p>{detail.review.verdict}</p>
          )}
          {detail.review.points?.length ? (
            // F24 (U-104): what the critic left when it accepted, at most three, then a link.
            <div data-testid="drawer-points">
              <h4 className="mt-1 text-sm font-medium">Points from the critic</h4>
              <ul className="list-disc pl-5">
                {detail.review.points.map((p, i) => (
                  // Two points can read the same; the place keeps each one.
                  // biome-ignore lint/suspicious/noArrayIndexKey: the list is read, never reordered
                  <li key={i}>{p}</li>
                ))}
              </ul>
              {detail.review.pointsMore ? (
                <Link
                  to={`/projects/${encodeURIComponent(task.projectId)}/reviews?review=${encodeURIComponent(detail.review.id)}`}
                  className="text-xs text-blue-700 hover:underline dark:text-blue-300"
                  data-testid="points-more"
                >
                  {detail.review.pointsMore}
                </Link>
              ) : null}
            </div>
          ) : null}
          {detail.review.summary ? (
            <RichText
              text={detail.review.summary}
              className="text-neutral-700 dark:text-neutral-300"
            />
          ) : null}
          {detail.review.open.length > 0 ? (
            <ul className="list-disc pl-5">
              {detail.review.open.map((f) => (
                <li key={f}>{f}</li>
              ))}
            </ul>
          ) : null}
          {detail.review.evidence ? (
            <ReviewEvidence taskId={task.id} evidence={detail.review.evidence} />
          ) : null}
          <Link
            to={`/projects/${encodeURIComponent(task.projectId)}/reviews?review=${encodeURIComponent(detail.review.id)}`}
            className="text-xs text-blue-700 hover:underline dark:text-blue-300"
            data-testid="review-link"
          >
            The whole review
          </Link>
        </section>
      ) : null}

      {prUrl ? (
        <p>
          <ExternalLink href={prUrl} variant="inline" testId="drawer-pr-link">
            Its pull request
          </ExternalLink>
        </p>
      ) : null}
      {d.takeOut?.url && d.takeOut.number ? (
        <p data-testid="drawer-take-out">
          {d.takeOut.state === "open"
            ? `Its work is being taken out in #${d.takeOut.number}: merge it on the Overview. `
            : `Its work was taken out in #${d.takeOut.number}. `}
          <ExternalLink href={d.takeOut.url} variant="inline" testId="drawer-take-out-link">
            Open #{d.takeOut.number}
          </ExternalLink>
        </p>
      ) : null}
    </div>
  );
}

type DrawerRun = TaskDetailView["runs"][number];

type DrawerHelper = NonNullable<TaskDetailView["helpers"]>[number];

/** "2 min", "less than a minute"; nothing while it works. */
function helperMinutes(ms: number | null): string | null {
  if (ms === null) return null;
  return ms >= 60_000 ? `${Math.round(ms / 60_000)} min` : "less than a minute";
}

/**
 * helpers-visible (HL-11, HL-12): the helpers the task's runs asked, as the daemon words them:
 * who asked and for what, on which model, what it cost and how long, how it ended, whether it
 * could run checks, what its asker kept of it, and what it returned one click away.
 */
export function Helpers({ helpers }: { helpers: readonly DrawerHelper[] }) {
  return (
    <section data-testid="drawer-helpers">
      <h3 className="font-medium">Helpers</h3>
      <ul className="mt-1 space-y-2">
        {helpers.map((h) => {
          const took = helperMinutes(h.durationMs);
          return (
            <li
              key={h.runId}
              className="rounded border border-neutral-200 p-2 dark:border-neutral-800"
              data-testid="drawer-helper"
            >
              <p data-testid="drawer-helper-ask">
                The {h.asker} asked{h.model ? ` a helper (${h.model})` : " a helper"}: {h.ask}
              </p>
              <p className="text-xs text-neutral-600 dark:text-neutral-400">
                {h.ended} · <Money value={h.cost} />
                {took ? ` · ${took}` : null}
              </p>
              <p
                className="text-xs text-neutral-600 dark:text-neutral-400"
                data-testid="drawer-helper-checks"
              >
                {h.checks}
              </p>
              <p className="text-xs" data-testid="drawer-helper-used">
                {h.used}
              </p>
              {h.returned ? (
                <details className="mt-1 text-xs" data-testid="drawer-helper-returned">
                  <summary className="cursor-pointer text-neutral-500">What it returned</summary>
                  <pre className="mt-1 max-h-80 overflow-auto whitespace-pre-wrap break-words rounded bg-neutral-50 p-2 dark:bg-neutral-900">
                    {h.returned}
                  </pre>
                </details>
              ) : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/**
 * Who ran a work run or a helper's run, in words: "coder", or "coder's helper" for the helper
 * the coder asked (helpers-core HL-9, ADR 0125; its row's specialist is the asker's with
 * `-helper`). Before, a helper's run read "Review by the critic".
 */
function runWho(r: DrawerRun): string {
  if (r.kind !== "helper") return whoName(r.specialist);
  return `${whoName(r.specialist.replace(/-helper$/, ""))}'s helper`;
}

/**
 * One run of the task (design §3.5): who ran it, when, how it ended and what it spent; its
 * report (the whole of it one click away when it was cut); the files it changed, each opening
 * the Files tab on that file; the web pages it read; and, while it runs, its last step lines
 * from the session's live log with Open the session. Before (later #46, the owner's complaint
 * 4), "Changed: index.html, script.js" was plain text and a running task showed nothing.
 */
function RunEntry({ run: r, task, live }: { run: DrawerRun; task: TaskView; live: boolean }) {
  return (
    <li
      className="rounded border border-neutral-200 p-2 dark:border-neutral-800"
      data-testid="drawer-run"
      data-kind={r.kind}
    >
      <div className="text-xs text-neutral-500">
        {/* The critic's run is its review of the work (its words are under Review); a helper's
            is named by whose it is (helpers-core HL-9). */}
        {r.kind === "review" ? "Review by the critic" : runWho(r)} · {formatDateTime(r.startedAt)} ·{" "}
        {r.outcome} · <Money value={r.cost} />
        {r.sessionId ? (
          <>
            {" · "}
            <Link
              to={`/sessions/${encodeURIComponent(r.sessionId)}`}
              className="text-blue-700 hover:underline dark:text-blue-300"
            >
              Open the session
            </Link>
          </>
        ) : null}
      </div>
      {/* C5-left-1, CS-6: a run the policy moved to another credential says on which, why
          and what it spent. */}
      {r.switchLine ? (
        <p
          className="mt-1 text-xs text-neutral-600 dark:text-neutral-400"
          data-testid="drawer-run-switch"
        >
          {r.switchLine}
        </p>
      ) : null}
      {live && r.sessionId ? <LiveSteps sessionId={r.sessionId} taskId={task.id} /> : null}
      {r.report ? <RichText text={r.report} className="mt-1" /> : null}
      {r.fullReport ? (
        <details className="mt-1 text-xs" data-testid="drawer-full-report">
          <summary className="cursor-pointer text-neutral-500">The whole report</summary>
          <RichText text={r.fullReport} className="mt-1" />
        </details>
      ) : null}
      {r.files.length > 0 ? <ChangedFiles files={r.files} task={task} /> : null}
      {r.webSources?.length ? <WebSources sources={r.webSources} /> : null}
    </li>
  );
}

/**
 * The files a run changed (design §3.10: "per task, in the drawer, the files it changed"). In a
 * project with a folder each opens the Files tab on that file (a file gone since says so
 * there). A repository project's work is on its branch and pull request (ADR 0106), not in this
 * install's copy of the default branch, so the files are named with the pull request.
 */
function ChangedFiles({ files, task }: { files: readonly string[]; task: TaskView }) {
  const project = useUiState((s) => s.projects.find((p) => p.id === task.projectId));
  if (project?.repository)
    return (
      <p className="mt-1 text-xs" data-testid="drawer-files">
        Changed: {files.join(", ")}
        {task.prUrl ? (
          <>
            ,{" "}
            <ExternalLink href={task.prUrl} variant="inline">
              in its pull request
            </ExternalLink>
          </>
        ) : null}
      </p>
    );
  return (
    <p className="mt-1 text-xs" data-testid="drawer-files">
      Changed:{" "}
      {files.map((f, i) => (
        <span key={f}>
          {i > 0 ? ", " : ""}
          <Link
            to={`/projects/${encodeURIComponent(task.projectId)}/files?path=${encodeURIComponent(f)}`}
            className="text-blue-700 hover:underline dark:text-blue-300"
          >
            {f}
          </Link>
        </span>
      ))}
    </p>
  );
}

type DrawerWebSource = NonNullable<DrawerRun["webSources"]>[number];

/**
 * The pages a research run read and those it could not (ADR 0107, C-72), in words: each page
 * once, in the order it was first read (W15-54, design §5 rule 5: the Netlify page was listed
 * twice); a page read after a refusal is listed as read. `parts` (F8): where the parts of a long
 * page started, in order, when the run read any part past its start.
 */
export function webSourcesOnce(
  sources: NonNullable<DrawerRun["webSources"]>,
): (DrawerWebSource & { parts?: number[] })[] {
  const out: (DrawerWebSource & { parts?: number[] })[] = [];
  const at = new Map<string, number>();
  const starts = new Map<string, Set<number>>();
  for (const s of sources) {
    if (!s.refused) {
      const seen = starts.get(s.url) ?? new Set<number>();
      seen.add(s.offset ?? 0);
      starts.set(s.url, seen);
    }
    const i = at.get(s.url);
    if (i === undefined) {
      at.set(s.url, out.length);
      out.push(s);
    } else if ((out[i] as (typeof out)[number]).refused && !s.refused) out[i] = s;
  }
  return out.map((s) => {
    const parts = [...(starts.get(s.url) ?? [])].sort((a, b) => a - b);
    return !s.refused && parts.some((p) => p > 0) ? { ...s, parts } : s;
  });
}

/**
 * F8: where the parts of a long page started, after its address: " from character 12,000" for
 * one part past the start, " in 3 parts, from character 0, 12,000 and 24,000" for several.
 */
export function webPartsWords(parts: readonly number[] | undefined): string {
  if (!parts?.length) return "";
  const n = parts.map((p) => p.toLocaleString("en-US"));
  if (n.length === 1) return ` from character ${n[0]}`;
  return ` in ${n.length} parts, from character ${n.slice(0, -1).join(", ")} and ${n.at(-1)}`;
}

function WebSources({ sources }: { sources: NonNullable<DrawerRun["webSources"]> }) {
  return (
    <ul className="mt-1 space-y-0.5 text-xs" data-testid="drawer-web">
      {webSourcesOnce(sources).map((s) => (
        <li key={s.url}>
          {s.refused ? (
            <>
              Not read: {s.url} ({s.refused}){s.byHelper ? " (by its helper)" : ""}
            </>
          ) : (
            <>
              Read: {s.title ? `${s.title} ` : ""}
              {s.title ? "(" : ""}
              <ExternalLink href={s.url} variant="inline">
                {s.url}
              </ExternalLink>
              {s.title ? ")" : ""}
              {/* F8: a long page read in parts says where they started. */}
              {webPartsWords(s.parts)}
              {/* helpers-visible (HL-16): a page its helper read, not the specialist. */}
              {s.byHelper ? " (read by its helper)" : ""}
            </>
          )}
        </li>
      ))}
    </ul>
  );
}

/** How many of a running task's step lines the drawer shows; the session page has them all. */
const DRAWER_STEP_LINES = 5;

/** A running task's last step lines, from its session's live log (design §3.5, §4.14). */
function LiveSteps({ sessionId, taskId }: { sessionId: string; taskId: string }) {
  const client = useClient();
  const streamOptions = useStreamOptions();
  const events = useSessionLog(client, sessionId, streamOptions);
  const steps = taskStepsFromLog(events, taskId, DRAWER_STEP_LINES);
  if (!steps?.length) return null;
  return (
    <ul
      className="mt-1 space-y-0.5 text-xs text-neutral-700 dark:text-neutral-300"
      data-testid="drawer-steps"
      aria-live="polite"
    >
      {steps.map((s) => (
        <li key={s.seq}>{s.text}</li>
      ))}
    </ul>
  );
}

/**
 * The line beside "Reviewed and tried" (ADR 0110): how the work was tried, in the words of what
 * a person does with it (a page is opened, a command is run, a server is started and called).
 */
function triedLine(tried: readonly Pick<TaskReviewEvidence["tried"][number], "kind">[]) {
  const kinds = new Set(tried.map((t) => t.kind));
  if (kinds.size === 1 && kinds.has("command"))
    return "The critic read the work and it was run as you would run it.";
  if (kinds.size === 1 && kinds.has("server"))
    return "The critic read the work and it was started and called as you would use it.";
  if (kinds.size <= 1) return "The critic read the work and it was opened as you would open it.";
  return "The critic read the work and it was tried as you would use it.";
}

/**
 * What was run and tried for the review (ADR 0104), one click away: the project's checks with
 * the end of their output and, for a check whose run wrote into the project's files, every file
 * with what became of it (U-104), each page tried with what a person would meet and its
 * screenshots, and what could not be run and why. Screenshots load when the evidence is opened.
 */
function ReviewEvidence({ taskId, evidence }: { taskId: string; evidence: TaskReviewEvidence }) {
  const [open, setOpen] = useState(false);
  const count = evidence.checks.length + evidence.tried.length + evidence.notChecked.length;
  if (count === 0) return null;
  return (
    <details
      className="mt-2 rounded border border-neutral-200 p-2 dark:border-neutral-700"
      data-testid="review-evidence"
      onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}
    >
      <summary className="cursor-pointer text-sm font-medium">See what was checked</summary>
      {evidence.checks.length ? (
        <div className="mt-2 space-y-1" data-testid="evidence-checks">
          <h4 className="text-xs font-medium text-neutral-500">The project's checks</h4>
          {evidence.checks.map((c) => (
            <div key={c.name}>
              <p>
                {c.name}: {c.passed ? "passed" : "failed"}
              </p>
              {c.output ? (
                <pre className="max-h-40 overflow-auto whitespace-pre-wrap rounded bg-neutral-100 p-1 text-xs dark:bg-neutral-800">
                  {c.output}
                </pre>
              ) : null}
              {c.wrote ? (
                <div className="mt-1 text-xs" data-testid="evidence-wrote">
                  <p>{c.wrote.summary}</p>
                  <ul className="max-h-40 list-disc overflow-auto pl-5">
                    {c.wrote.files.map((f) => (
                      <li key={f.path}>
                        {f.path}: {f.what}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </div>
          ))}
        </div>
      ) : null}
      {evidence.tried.length ? (
        <div className="mt-2 space-y-2" data-testid="evidence-tried">
          <h4 className="text-xs font-medium text-neutral-500">Tried as you would use it</h4>
          {evidence.tried.map((t) => (
            <div key={t.target}>
              <p>
                {t.target}: {t.ok ? "worked" : "had a problem"}
              </p>
              <pre className="max-h-40 overflow-auto whitespace-pre-wrap rounded bg-neutral-100 p-1 text-xs dark:bg-neutral-800">
                {t.output}
              </pre>
              {open ? (
                <div className="mt-1 flex flex-wrap gap-2">
                  {t.screenshots.map((sh) => (
                    <EvidenceShot key={sh.file} taskId={taskId} file={sh.file} label={sh.label} />
                  ))}
                </div>
              ) : null}
            </div>
          ))}
        </div>
      ) : null}
      {evidence.notChecked.length ? (
        <ul
          className="mt-2 list-disc pl-5 text-xs text-neutral-600 dark:text-neutral-400"
          data-testid="evidence-not-checked"
        >
          {evidence.notChecked.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      ) : null}
    </details>
  );
}

/** One screenshot of a try, read from the daemon (the image needs the daemon's token). */
function EvidenceShot({ taskId, file, label }: { taskId: string; file: string; label: string }) {
  const client = useClient();
  const shot = useAsync(
    (signal) => client.taskEvidence(taskId, file, signal),
    [client, taskId, file],
  );
  return (
    <figure className="w-full max-w-xs">
      {shot.data ? (
        <img
          src={`data:${shot.data.contentType};base64,${shot.data.base64}`}
          alt={`The page, ${label}`}
          className="w-full rounded border border-neutral-200 dark:border-neutral-700"
          data-testid="evidence-screenshot"
        />
      ) : shot.error ? (
        <p className="text-xs text-neutral-500">The screenshot could not be read.</p>
      ) : (
        <Loading what="the screenshot" />
      )}
      <figcaption className="text-xs text-neutral-500">{label}</figcaption>
    </figure>
  );
}

/** Edit (design §3.5): the wording, criteria, priority, budget, review level and who does it. */
function EditTaskForm({
  task,
  reference,
  onCancel,
  onSaved,
}: {
  task: TaskView;
  reference?: MoneyLike;
  onCancel: () => void;
  onSaved: (r: TaskTransitionView) => void;
}) {
  const client = useClient();
  const docker = useDockerReady(true);
  const [title, setTitle] = useState(task.title);
  const [outcome, setOutcome] = useState(task.outcome);
  const [criteria, setCriteria] = useState(task.acceptanceCriteria.join("\n"));
  // l4-selftasks-carried (L4-other-1 D-3): Edit asks as New task does, with the task's project
  // and the words as edited, so its lines under Who does it say what New task's say (where it
  // runs, a file the reviewer will not write).
  const who = useWhoChoices(true, task.projectId, {
    title,
    outcome,
    criteria: criteria.split("\n"),
  });
  const [priority, setPriority] = useState<string>(task.priority ?? DEFAULT_TASK_PRIORITY);
  // The level the person chose; null while they leave it as it is.
  const [tier, setTier] = useState<string | null>(null);
  // W8h-st2-typedbudget: the field reads the daemon's own CHF figure of the task's budget, and
  // Save sends the typed CHF at the daemon's rate (the page's `rate`, else the task's own pair).
  // Before, both went at the rate of the project's budget, which a project with no budget of its
  // own (Money 0/0) does not carry, so the UI's 0.80 turned CHF 1.00 at 1.25 into 0.64 and back.
  const rate = rateOf(reference, task.budget);
  // w8f-words-fake (W8h-st5-drawerresend, never cut): the field as it opened, so Save sends the
  // budget only when the person changed it. Before, Save always sent the field's CHF (rounded to
  // cents) back in USD: a planner's USD 1.50 at 1.25 read 1.88 and came back as USD 1.504, so a
  // title change also changed the budget and the line said "budget to CHF 1.88".
  const [openedBudget] = useState(() =>
    task.budget.usdMicro > 0
      ? formatAmount(
          task.budget.chfMicro > 0
            ? task.budget.chfMicro
            : usdMicroToChfMicro(task.budget.usdMicro, rate),
        )
      : "",
  );
  const [budget, setBudget] = useState(openedBudget);
  const [specialist, setSpecialist] = useState(task.specialist ?? WHO_AGENT);
  // What the select shows: the stored level (a stored tier 0 is the light review, ADR 0104), or
  // the one chosen, never below what the chosen specialist keeps (a deploy or a migration keeps
  // the full review, the owner's decision 4).
  const level = reviewLevelValue(tier === null ? task.riskTier : Number(tier), specialist);
  const keepsFull = FULL_REVIEW_SPECIALISTS.has(specialist);
  // What Save sends: a level left as it is goes back as stored, unless the specialist keeps the
  // full review and the task is below it; then it is raised, and the form says so.
  const sentTier =
    tier === null ? Math.max(task.riskTier, keepsFull ? FULL_REVIEW_TIER : 0) : level;
  const raised = keepsFull && sentTier > task.riskTier && task.riskTier < FULL_REVIEW_TIER;
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const chf = budget.trim() ? chfToMicro(budget) : 0;
    if (chf === null) {
      // A01 (W8j-lce-budgetround): more than two decimals is refused as such.
      setError(chfInputProblem(budget) ?? "The budget is an amount in CHF, like 2.40 or 2,40.");
      return;
    }
    const body: UpdateTaskInput = {
      version: task.version,
      title: title.trim(),
      outcome: outcome.trim(),
      acceptanceCriteria: criteria
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean),
      priority: priority as UpdateTaskInput["priority"],
      riskTier: sentTier,
      // w8j-chf-budgets (W8j-chf-task): the CHF typed is the budget; the daemon keeps it and builds
      // the USD it allows at the day's rate (before: the USD at this page's rate, read back in CHF
      // at a later rate).
      ...(budget.trim() !== openedBudget.trim() ? { budgetChfMicro: chf > 0 ? chf : 0 } : {}),
      specialist: specialist === WHO_AGENT ? null : specialist,
      ...(note.trim() ? { note: note.trim() } : {}),
    };
    setBusy(true);
    setError(null);
    try {
      onSaved(await client.updateTask(task.id, body));
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusy(false);
    }
  };
  const fullWithoutDocker = level >= FULL_REVIEW_TIER && docker === false;
  return (
    <form onSubmit={submit} className="space-y-3" data-testid="edit-task-form">
      <p className="text-sm">{ACTIONS.edit.explain}</p>
      <Field label="Title">
        <input
          className={INPUT_CLASS}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          required
          minLength={3}
          data-testid="edit-title"
        />
      </Field>
      <Field label="What done looks like">
        <textarea
          className={`${INPUT_CLASS} min-h-16`}
          value={outcome}
          onChange={(e) => setOutcome(e.target.value)}
          required
          minLength={3}
          data-testid="edit-outcome"
        />
      </Field>
      <Field label="Criteria (optional)" hint="One per line.">
        <textarea
          className={`${INPUT_CLASS} min-h-16`}
          value={criteria}
          onChange={(e) => setCriteria(e.target.value)}
          data-testid="edit-criteria"
        />
      </Field>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <Field label="Review level">
          <select
            className={INPUT_CLASS}
            value={String(level)}
            onChange={(e) => setTier(e.target.value)}
            data-testid="edit-risk-tier"
          >
            {reviewLevelChoices(docker)
              .filter((c) => !keepsFull || c.tier >= FULL_REVIEW_TIER)
              .map((c) => (
                <option key={c.tier} value={String(c.tier)}>
                  {c.label}
                </option>
              ))}
          </select>
        </Field>
        <Field label="Priority" hint="High runs first.">
          <select
            className={INPUT_CLASS}
            value={priority}
            onChange={(e) => setPriority(e.target.value)}
            data-testid="edit-priority"
          >
            {TASK_PRIORITIES.map((p) => (
              <option key={p} value={p}>
                {PRIORITY_LABELS[p]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Budget (CHF, optional)" hint={TASK_BUDGET_HINT}>
          <input
            className={INPUT_CLASS}
            value={budget}
            onChange={(e) => setBudget(e.target.value)}
            inputMode="decimal"
            data-testid="edit-budget"
          />
        </Field>
        <Field label="Who does it">
          <select
            className={INPUT_CLASS}
            value={specialist}
            onChange={(e) => setSpecialist(e.target.value)}
            data-testid="edit-who"
          >
            {who.map((w) => (
              <option key={w.value} value={w.value}>
                {w.label}
              </option>
            ))}
          </select>
        </Field>
      </div>
      {who.find((w) => w.value === specialist)?.writesNoFile ? (
        <p className="text-sm" data-testid="edit-who-writes-no-file">
          {who.find((w) => w.value === specialist)?.writesNoFile}
        </p>
      ) : null}
      {raised ? (
        <p className="text-sm" data-testid="edit-full-review-note">
          {FULL_REVIEW_SPECIALISTS.get(specialist)} keeps the full review and your sign-off: saving
          moves this task to the full review.
        </p>
      ) : null}
      {fullWithoutDocker ? (
        <p className="text-sm text-amber-800 dark:text-amber-200" data-testid="edit-docker-note">
          Full review needs Docker, which is not running on this computer: the task waits until it
          runs. <Link to="/settings">Settings</Link> has the steps.
        </p>
      ) : null}
      <Field label="Note for the agent (optional)" hint="Goes into the task's next brief.">
        <input
          className={INPUT_CLASS}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          data-testid="edit-note"
        />
      </Field>
      {error ? <ErrorBanner message={error} /> : null}
      <div className="flex justify-end gap-2">
        <Button onClick={onCancel}>Back</Button>
        <Button variant="primary" type="submit" disabled={busy} data-testid="save-task">
          {busy ? "Saving…" : "Save"}
        </Button>
      </div>
    </form>
  );
}
