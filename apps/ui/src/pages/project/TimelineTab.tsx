import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import type {
  MilestoneView,
  ProjectCard,
  ProjectTimelineView,
  ReviewView,
  TaskDetailView,
  TaskView,
} from "../../api/client.ts";
import { RouteMissing } from "../../components/RouteMissing.tsx";
import {
  Button,
  buttonClassName,
  ErrorBanner,
  Loading,
  SegmentedControl,
} from "../../components/ui.tsx";
import { formatMoney } from "../../lib/money.ts";
import { actionsFor, displayOf } from "../../lib/task-actions.ts";
import { formatDate, formatTime } from "../../lib/time.ts";
import {
  dayOf,
  mapLayout,
  nowWords,
  onMap,
  stageWhen,
  storyOf,
  type TimelineEntryView,
  type TimelineFilter,
  type TimelineMapLayout,
  type TimelineStageView,
  type TimelineTaskView,
  type TimelineZoom,
} from "../../lib/timeline-map.ts";
import { useAsync, useReloadOnChange } from "../../lib/use-async.ts";
import { useClient, useUiStore } from "../../store/context.tsx";
import { conversationKey } from "../../store/conversation.ts";
import { DependencyGraphSection } from "./DependencyGraph.tsx";
import { type EditableMilestone, StageDialog } from "./StageDialog.tsx";
import { TakeOutDialog } from "./TasksTab.tsx";

const ZOOMS: readonly { value: TimelineZoom; label: string }[] = [
  { value: "all", label: "Whole project" },
  { value: "week", label: "Last 7 days" },
  { value: "day", label: "Today" },
];
const FILTERS: readonly { value: TimelineFilter; label: string }[] = [
  { value: "all", label: "Everything" },
  { value: "decisions", label: "Decisions" },
  { value: "problems", label: "Problems" },
  { value: "money", label: "Money" },
];

type Look = TimelineEntryView["look"] | "planned";
/** One set of colours and signs for the bars, the marks in the story and the key. */
const LOOKS: Record<Look, { fill: string; sign: string; says: string }> = {
  done: { fill: "bg-emerald-700 text-white", sign: "✓", says: "Done" },
  bad: { fill: "bg-red-700 text-white", sign: "!", says: "Did not work, or was sent back" },
  running: { fill: "bg-blue-600 text-white", sign: "▸", says: "Being done now" },
  waiting: { fill: "bg-amber-400 text-neutral-950", sign: "?", says: "Waits for you" },
  planned: {
    fill: "border border-dashed border-neutral-500 bg-white text-neutral-700 dark:bg-neutral-950 dark:text-neutral-300",
    sign: "",
    says: "Planned, in this order",
  },
  decision: {
    fill: "bg-neutral-800 text-white dark:bg-neutral-200 dark:text-neutral-950",
    sign: "◆",
    says: "Decision",
  },
  plain: {
    fill: "bg-neutral-500 text-white dark:bg-neutral-600",
    sign: "·",
    says: "Stopped, or something else that happened",
  },
};
/** Entries of the story shown at first, and added by each "Show older". */
const PAGE = 60;

const stageKey = (id: string | null) => id ?? "none";
const NO_TASKS: readonly TimelineTaskView[] = [];

/**
 * The Timeline tab (ADR 0129, W3b): the whole project on a map, its story in words below, and
 * each step's detail one click deeper. It shows what the daemon built from the records
 * (`GET /projects/:id/timeline`), the list Chat and the agents read too. It took the place of the
 * Plan tab: a stage's own fields and what waits for what are here.
 */
export function TimelineTab({ projectId, project }: { projectId: string; project: ProjectCard }) {
  const client = useClient();
  const story = useAsync((signal) => client.timeline(projectId, signal), [client, projectId]);
  const tasks = useAsync(
    (signal) => client.tasks(projectId, { limit: 500 }, signal),
    [client, projectId],
  );
  const milestones = useAsync(
    (signal) => client.milestones(projectId, signal),
    [client, projectId],
  );
  const reload = () => {
    story.reload();
    tasks.reload();
    milestones.reload();
  };
  // The card moves with every step of a session and every change of the project.
  useReloadOnChange(project, reload);
  const view = story.data;
  if (story.routeMissing) return <RouteMissing route="timeline" what="the project's timeline" />;
  if (!view)
    return story.error ? (
      <ErrorBanner message={story.error} onRetry={story.reload} />
    ) : (
      <Loading what="the timeline" />
    );
  return (
    <div className="space-y-3 pb-8" data-testid="timeline">
      {story.error ? <ErrorBanner message={story.error} onRetry={story.reload} /> : null}
      {project.smallProjectMode ? (
        <p
          className="text-sm text-neutral-600 dark:text-neutral-400"
          data-testid="small-project-notice"
        >
          A small project: a new task gets the light review unless you choose another.
        </p>
      ) : null}
      <Story
        projectId={projectId}
        view={view}
        tasks={tasks.data ?? []}
        milestones={milestones.data ?? []}
        onChanged={reload}
      />
      <DependencyGraphSection tasks={tasks.data} />
      <OffThePlan
        stages={(milestones.data ?? []).filter((m) => m.status === "cancelled")}
        onChanged={reload}
      />
    </div>
  );
}

function Story({
  projectId,
  view,
  tasks,
  milestones,
  onChanged,
}: {
  projectId: string;
  view: ProjectTimelineView;
  tasks: TaskView[];
  milestones: MilestoneView[];
  onChanged: () => void;
}) {
  const [params, setParams] = useSearchParams();
  const [zoom, setZoom] = useState<TimelineZoom>("all");
  const [filter, setFilter] = useState<TimelineFilter>("all");
  const task = view.tasks.find((t) => t.id === params.get("task")) ?? null;
  const stage = task
    ? null
    : (view.stages.find((s) => stageKey(s.id) === params.get("stage")) ?? null);
  // Open at first: where something goes on, waits or comes next; all of a short project.
  const [open, setOpen] = useState<ReadonlySet<string>>(() => openAtFirst(view));
  const heading = useRef<HTMLHeadingElement>(null);
  // The entry a mark on the map stands for, brought into sight when the mark is pressed.
  const [wanted, setWanted] = useState<{ id: string } | null>(null);
  const choose = (what: { task?: string; stage?: string } | null) => {
    setParams(what ?? {}, { replace: true });
    if (!what) return;
    setFilter("all");
    // Its story stands below the map: brought into sight when the window is low.
    heading.current?.scrollIntoView?.({ block: "nearest" });
  };
  const all = () => {
    choose(null);
    heading.current?.focus();
  };
  const show = (e: TimelineEntryView) => {
    if (task || stage) choose(null);
    if (filter !== "decisions") setFilter("all");
    setWanted({ id: e.id });
  };
  const layout = useMemo(() => mapLayout(view, zoom), [view, zoom]);
  const total = view.stages.reduce((n, s) => n + s.total, 0);
  const done = view.stages.reduce((n, s) => n + s.done, 0);
  const now = nowWords(view);
  if (!view.tasks.length && !view.entries.length)
    return (
      <p className="text-sm text-neutral-600 dark:text-neutral-400" data-testid="timeline-empty">
        Nothing here yet. The plan and everything that happens in this project will stand here.
      </p>
    );
  return (
    <>
      <p className="text-sm" data-testid="timeline-now">
        <b className="font-semibold">
          {done} of {total} {total === 1 ? "task" : "tasks"} done
        </b>
        , {formatMoney({ usdMicro: view.spentUsdMicro })} spent.
        {now.running ? ` Now: ${now.running}` : ""}{" "}
        {now.waits ? (
          <Link to="/inbox" className="font-semibold underline" data-testid="timeline-waits">
            {now.waits}
          </Link>
        ) : null}
      </p>
      <div className="flex flex-wrap gap-x-5 gap-y-2">
        <SegmentedControl
          label="Time"
          value={zoom}
          options={ZOOMS}
          onChange={setZoom}
          testId="timeline-zoom"
        />
        <SegmentedControl
          label="Show"
          value={filter}
          options={FILTERS}
          onChange={setFilter}
          testId="timeline-filter"
        />
      </div>
      <TimelineMap
        view={view}
        layout={layout}
        open={open}
        chosen={task?.id ?? (stage ? stageKey(stage.id) : null)}
        onMark={show}
        onTask={(id) => (task?.id === id ? all() : choose({ task: id }))}
        onStage={(id) => {
          const key = stageKey(id);
          const wasOpen = open.has(key);
          const chosen = stage && stageKey(stage.id) === key;
          // A press opens and chooses it; the next one closes it and shows the whole again.
          const next = new Set(open);
          if (wasOpen && chosen) next.delete(key);
          else next.add(key);
          setOpen(next);
          choose(wasOpen && chosen ? null : { stage: key });
        }}
      />
      <Key gaps={layout.gaps} />
      <section aria-labelledby="timeline-story" className="space-y-1">
        <div className="flex flex-wrap items-baseline gap-x-4">
          <h2
            id="timeline-story"
            ref={heading}
            tabIndex={-1}
            className="text-lg font-semibold outline-none"
          >
            {task?.title ?? stage?.name ?? "The story so far, newest first"}
          </h2>
          {task || stage ? (
            <Button variant="ghost" onClick={all} data-testid="timeline-all">
              Show the whole project
            </Button>
          ) : null}
        </div>
        {task ? (
          <TaskActions
            projectId={projectId}
            view={view}
            task={task}
            tasks={tasks}
            onChanged={onChanged}
          />
        ) : null}
        {stage?.id ? (
          <StageFields
            key={stage.id}
            milestone={milestones.find((m) => m.id === stage.id) ?? null}
            onChanged={onChanged}
          />
        ) : null}
        <Entries
          key={`${task?.id ?? ""}|${stage ? stageKey(stage.id) : ""}|${filter}`}
          projectId={projectId}
          view={view}
          entries={storyOf(view, { filter, taskId: task?.id ?? null, stage })}
          wanted={wanted}
          empty={emptyWords(
            filter,
            task,
            stage,
            view.tasks
              .filter((t) => t.order !== null && t.order === task?.order && t.id !== task.id)
              .map((t) => t.title),
          )}
        />
      </section>
    </>
  );
}

function openAtFirst(view: ProjectTimelineView): ReadonlySet<string> {
  if (view.stages.length === 1 || view.tasks.length <= 12)
    return new Set(view.stages.map((s) => stageKey(s.id)));
  const live = view.tasks.filter((t) => ["running", "waiting"].includes(t.look) || t.order === 1);
  if (live.length) return new Set(live.map((t) => stageKey(t.stageId)));
  // Nothing goes on or comes next: where the newest work was.
  const newest = view.entries.find((e) => e.taskId)?.taskId;
  const last = view.tasks.find((t) => t.id === newest) ?? view.tasks.at(-1);
  return new Set(last ? [stageKey(last.stageId)] : []);
}

function emptyWords(
  filter: TimelineFilter,
  task: TimelineTaskView | null,
  stage: TimelineStageView | null,
  /** The tasks planned to run at the same time (they share its number). */
  together: readonly string[],
): string {
  if (task?.order && !task.spans.length)
    return `Not started. It is number ${task.order} in the order${together.length ? `, at the same time as ${together.map((t) => `"${t}"`).join(" and ")}` : ""}. It has no date, because none was set for it.`;
  const what =
    filter === "decisions"
      ? "No decision"
      : filter === "problems"
        ? "No problem"
        : filter === "money"
          ? "Nothing was spent"
          : "Nothing happened";
  return `${what} ${task ? "on this task" : stage ? "in this stage" : "here"} yet.`;
}

function TimelineMap({
  view,
  layout,
  open,
  chosen,
  onTask,
  onStage,
  onMark,
}: {
  view: ProjectTimelineView;
  layout: TimelineMapLayout;
  open: ReadonlySet<string>;
  chosen: string | null;
  onTask: (id: string) => void;
  onStage: (id: string | null) => void;
  onMark: (e: TimelineEntryView) => void;
}) {
  const byStage = useMemo(() => {
    const out = new Map<string, TimelineTaskView[]>();
    for (const t of view.tasks)
      out.set(stageKey(t.stageId), [...(out.get(stageKey(t.stageId)) ?? []), t]);
    return out;
  }, [view.tasks]);
  const marks = useMemo(() => {
    const stageOf = new Map(view.tasks.map((t) => [t.id, stageKey(t.stageId)]));
    const out = new Map<string, TimelineEntryView[]>();
    for (const e of view.entries) {
      const key = e.taskId ? stageOf.get(e.taskId) : undefined;
      // A decision of the whole project has no stage: it stands in the row of the days.
      if (onMap(e)) out.set(key ?? "", [...(out.get(key ?? "") ?? []), e]);
    }
    return out;
  }, [view]);
  return (
    <div
      className="isolate max-h-[55vh] min-h-32 overflow-y-auto rounded-lg border border-t-0 border-neutral-200 bg-neutral-50 dark:border-neutral-800 dark:bg-neutral-900"
      data-testid="timeline-map"
    >
      <div className={`${ROW} sticky top-0 z-40 -mb-px border-b bg-neutral-50 dark:bg-neutral-900`}>
        <div className="hidden px-3 py-2 text-xs text-neutral-600 sm:block dark:text-neutral-400">
          Stage
        </div>
        <Track layout={layout} className="min-h-9">
          {layout.days.map((d) =>
            d.label ? (
              <span
                key={d.day}
                className={`absolute top-2 -translate-x-1/2 whitespace-nowrap text-xs text-neutral-600 sm:inline dark:text-neutral-400 ${d.narrow ? "" : "hidden"}`}
                data-testid="timeline-day"
                style={{ left: `${Math.min(d.left + d.width / 2, layout.now - 5)}%` }}
              >
                {d.label}
              </span>
            ) : null,
          )}
          <span
            className="absolute top-1.5 z-10 -translate-x-1/2 rounded bg-neutral-900 px-1.5 text-xs font-semibold text-white dark:bg-neutral-100 dark:text-neutral-900"
            style={{ left: `${layout.now}%` }}
          >
            Now
          </span>
          {layout.planned ? (
            <span
              className="absolute top-2 -translate-x-1/2 text-xs text-neutral-600 dark:text-neutral-400"
              style={{ left: `${layout.now + (100 - layout.now) / 2 + 3}%` }}
            >
              Next
            </span>
          ) : null}
        </Track>
      </div>
      {(marks.get("") ?? []).length ? (
        <div className={ROW}>
          <div className="px-3 py-2 text-sm text-neutral-600 dark:text-neutral-400">
            The whole project
          </div>
          <Track layout={layout} className="min-h-9">
            <Marks entries={marks.get("") ?? []} layout={layout} top="50%" onPress={onMark} />
          </Track>
        </div>
      ) : null}
      {view.stages.map((s) => {
        const key = stageKey(s.id);
        const own = byStage.get(key) ?? NO_TASKS;
        const isOpen = open.has(key);
        return (
          <div key={key}>
            <div
              className={`${ROW} ${chosen === key ? CHOSEN : ""}`}
              data-testid="timeline-stage"
              data-stage-id={key}
            >
              <button
                type="button"
                aria-expanded={isOpen}
                onClick={() => onStage(s.id)}
                className={`flex items-baseline gap-2 px-3 py-2 text-left ${PRESS}`}
              >
                <span
                  aria-hidden="true"
                  className={`text-neutral-600 transition-transform motion-reduce:transition-none dark:text-neutral-400 ${isOpen ? "rotate-90" : ""}`}
                >
                  ▸
                </span>
                <span className="min-w-0">
                  <span className="font-semibold">{s.name}</span>
                  <span className={SMALL}>
                    {s.total ? `${s.done} of ${s.total} done` : "No tasks"}
                    {s.costUsdMicro ? `, ${formatMoney({ usdMicro: s.costUsdMicro })}` : ""},{" "}
                    {stageWhen(s, own, view.now)}
                  </span>
                </span>
              </button>
              <Track layout={layout} className="min-h-14" onPress={() => onStage(s.id)}>
                {isOpen ? null : own.map((t) => <Bars key={t.id} task={t} layout={layout} low />)}
                <Marks entries={marks.get(key) ?? []} layout={layout} top="27%" onPress={onMark} />
              </Track>
            </div>
            {isOpen
              ? own.map((t) => (
                  <div
                    key={t.id}
                    className={`${ROW} ${chosen === t.id ? CHOSEN : ""}`}
                    data-testid="timeline-task"
                    data-task-id={t.id}
                    data-look={t.order === null ? t.look : "planned"}
                  >
                    <button
                      type="button"
                      aria-pressed={chosen === t.id}
                      onClick={() => onTask(t.id)}
                      className={`py-1.5 pr-3 pl-8 text-left text-sm ${PRESS}`}
                    >
                      {t.title}
                      <span className={SMALL}>
                        {t.order === null
                          ? t.status
                          : `${t.status}, number ${t.order} in the order`}
                        {t.costUsdMicro ? `, ${formatMoney({ usdMicro: t.costUsdMicro })}` : ""}
                      </span>
                    </button>
                    <Track layout={layout} className="min-h-9" onPress={() => onTask(t.id)}>
                      <Bars task={t} layout={layout} />
                    </Track>
                  </div>
                ))
              : null}
          </div>
        );
      })}
    </div>
  );
}

const ROW =
  "grid grid-cols-1 border-t border-neutral-200 sm:grid-cols-[17rem_minmax(0,1fr)] dark:border-neutral-800";
const CHOSEN = "bg-blue-50 dark:bg-blue-950";
const PRESS =
  "hover:bg-neutral-100 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-blue-600 dark:hover:bg-neutral-800";
const SMALL = "block text-xs font-normal text-neutral-600 dark:text-neutral-400";

/** One row's stretch of the map: its days, the Now line and what is planned right of it. */
function Track({
  layout,
  className,
  onPress,
  children,
}: {
  layout: TimelineMapLayout;
  className: string;
  /** A click on the bars does what the row's own button does; the keyboard has that button. */
  onPress?: () => void;
  children?: ReactNode;
}) {
  return (
    <div
      className={`relative overflow-hidden border-neutral-200 sm:border-l dark:border-neutral-800 ${className}`}
    >
      <span
        className="absolute inset-y-0 right-0 bg-neutral-200/50 dark:bg-neutral-800/50"
        style={{ left: `${layout.now}%` }}
      />
      {layout.days.slice(1).map((d) => (
        <span
          key={d.day}
          className="absolute inset-y-0 w-px bg-neutral-200 dark:bg-neutral-800"
          style={{ left: `${d.left}%` }}
        />
      ))}
      <span
        className="absolute inset-y-0 w-0.5 bg-neutral-900 dark:bg-neutral-100"
        style={{ left: `${layout.now}%` }}
      />
      {children}
      {onPress ? (
        <button
          type="button"
          tabIndex={-1}
          aria-hidden="true"
          onClick={onPress}
          className="absolute inset-0 z-20 cursor-pointer"
        />
      ) : null}
    </div>
  );
}

function Bars({
  task,
  layout,
  low = false,
}: {
  task: TimelineTaskView;
  layout: TimelineMapLayout;
  low?: boolean;
}) {
  return (
    <>
      {layout.bars(task).map((b) => (
        <span
          key={`${b.left}|${b.look}`}
          className={`absolute h-4 min-w-2 -translate-y-1/2 overflow-hidden rounded text-center text-[11px] leading-4 ${LOOKS[b.look].fill} ${b.look === "running" ? "animate-pulse motion-reduce:animate-none" : ""}`}
          style={{ left: `${b.left}%`, width: `${b.width}%`, top: low ? "70%" : "50%" }}
          data-testid="timeline-bar"
          data-look={b.look}
        >
          {b.order !== null
            ? b.width > 2.5
              ? b.order
              : ""
            : b.width > 4
              ? LOOKS[b.look].sign
              : ""}
        </span>
      ))}
    </>
  );
}

function Marks({
  entries,
  layout,
  top,
  onPress,
}: {
  entries: readonly TimelineEntryView[];
  layout: TimelineMapLayout;
  top: string;
  /** Shows the entry in the story, where the keyboard reads it. */
  onPress: (e: TimelineEntryView) => void;
}) {
  return (
    <>
      {entries.map((e) => {
        const at = layout.at(e);
        return at === null ? null : (
          <button
            key={e.id}
            type="button"
            tabIndex={-1}
            aria-hidden="true"
            title={e.text}
            onClick={() => onPress(e)}
            className={`absolute z-30 size-3 -translate-x-1/2 -translate-y-1/2 rotate-45 rounded-[2px] border-2 ${e.look === "waiting" ? "border-amber-400 bg-amber-400" : "border-neutral-800 bg-white dark:border-neutral-200 dark:bg-neutral-950"}`}
            style={{ left: `${Math.max(1.5, at)}%`, top }}
            data-testid="timeline-mark"
          />
        );
      })}
    </>
  );
}

const KEY_LOOKS: readonly Look[] = ["done", "bad", "running", "waiting", "plain", "planned"];

function Key({ gaps }: { gaps: boolean }) {
  return (
    <ul
      className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-neutral-600 dark:text-neutral-400"
      data-testid="timeline-key"
    >
      {KEY_LOOKS.map((look) => (
        <li key={look} className="flex items-center gap-1.5">
          <span
            aria-hidden="true"
            className={`inline-block h-2.5 w-4 rounded-sm ${LOOKS[look].fill}`}
          />
          {look === "plain" ? "Stopped" : LOOKS[look].says}
        </li>
      ))}
      <li className="flex items-center gap-1.5">
        <span
          aria-hidden="true"
          className="inline-block size-2.5 rotate-45 border-2 border-neutral-800 dark:border-neutral-200"
        />
        Decision
      </li>
      {gaps ? <li>Days without work are left out.</li> : null}
    </ul>
  );
}

/** What can be done with the chosen task, right where its story stands. */
function TaskActions({
  projectId,
  view,
  task,
  tasks,
  onChanged,
}: {
  projectId: string;
  view: ProjectTimelineView;
  task: TimelineTaskView;
  tasks: TaskView[];
  onChanged: () => void;
}) {
  const client = useClient();
  const store = useUiStore();
  const navigate = useNavigate();
  const [takingOut, setTakingOut] = useState<TaskView | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  const full = tasks.find((t) => t.id === task.id) ?? null;
  const base = `/projects/${encodeURIComponent(projectId)}`;
  const asks = view.entries.some(
    (e) => e.taskId === task.id && e.kind === "questions" && e.look === "waiting",
  );
  const ask = () => {
    const about = `About "${task.title}": `;
    // Another task named before it is not what this line is about.
    const line = (draft: string) => draft.replace(/^About ".*?": /, "");
    store.dispatch({
      type: "conversation",
      key: conversationKey(projectId),
      // A half-written line is kept behind it.
      update: (c) => ({
        ...c,
        draft: c.draft?.startsWith(about) ? c.draft : `${about}${line(c.draft ?? "")}`,
      }),
    });
    navigate(`${base}/chat`);
  };
  return (
    <>
      <div className="flex flex-wrap gap-2 py-1" data-testid="timeline-actions">
        {asks ? (
          <Link to="/inbox" className={buttonClassName("primary")} data-testid="timeline-answer">
            Answer the question
          </Link>
        ) : null}
        <Button onClick={ask} data-testid="timeline-ask">
          Ask about this
        </Button>
        <Link
          to={`${base}/tasks?task=${encodeURIComponent(task.id)}`}
          className={buttonClassName("secondary")}
          data-testid="timeline-open-task"
        >
          Open the task
        </Link>
        {full && actionsFor(displayOf(full).key, full).includes("take_out") ? (
          <Button onClick={() => setTakingOut(full)} data-testid="timeline-take-out">
            Take this work out
          </Button>
        ) : null}
      </div>
      {said ? (
        <p role="status" className="text-sm" data-testid="timeline-said">
          {said}
        </p>
      ) : null}
      <TakeOutDialog
        task={takingOut}
        tasks={tasks}
        onClose={() => setTakingOut(null)}
        onConfirm={async (t, opts) => {
          const answer = await client.takeOutTask(t.id, opts);
          if (answer.state === "refused") throw new Error(answer.sentence);
          setSaid(answer.sentence);
          setTakingOut(null);
          onChanged();
        }}
      />
    </>
  );
}

/** A stage's own fields: what it is for, why it last changed, and the way to change it. */
function StageFields({
  milestone,
  onChanged,
}: {
  milestone: MilestoneView | null;
  onChanged: () => void;
}) {
  const [editing, setEditing] = useState<EditableMilestone | null>(null);
  if (!milestone) return null;
  return (
    <div className="space-y-1 text-sm" data-testid="timeline-stage-fields">
      {milestone.successCriteria.length ? (
        <>
          <p className="text-neutral-600 dark:text-neutral-400">It is reached when:</p>
          <ul className="list-disc pl-5">
            {milestone.successCriteria.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
        </>
      ) : null}
      {milestone.reason ? (
        <p
          className="text-xs text-neutral-600 dark:text-neutral-400"
          data-testid="milestone-reason"
        >
          Last change: {milestone.reason}
        </p>
      ) : null}
      <Button onClick={() => setEditing(milestone)} data-testid="edit-milestone">
        Change this stage
      </Button>
      <StageDialog
        key={editing?.version ?? "none"}
        milestone={editing}
        onClose={() => setEditing(null)}
        onSaved={() => {
          setEditing(null);
          onChanged();
        }}
      />
    </div>
  );
}

/** The stages taken off the plan, so one can be put back; their work stays under Other work. */
function OffThePlan({
  stages,
  onChanged,
}: {
  stages: readonly MilestoneView[];
  onChanged: () => void;
}) {
  if (!stages.length) return null;
  return (
    <section
      aria-labelledby="timeline-off-plan"
      className="space-y-2"
      data-testid="timeline-off-plan"
    >
      <h2 id="timeline-off-plan" className="text-lg font-semibold">
        Stages taken off the plan
      </h2>
      {stages.map((m) => (
        <div key={m.id}>
          <h3 className="text-sm font-semibold">{m.name}</h3>
          <StageFields milestone={m} onChanged={onChanged} />
        </div>
      ))}
    </section>
  );
}

function dayHeading(day: string, now: string): string {
  const at = new Date(`${day}T12:00:00.000Z`);
  const words = at.toLocaleDateString("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "UTC",
    ...(day.slice(0, 4) === dayOf(now).slice(0, 4) ? {} : { year: "numeric" }),
  });
  return day === dayOf(now) ? `Today, ${words}` : words;
}

function Entries({
  projectId,
  view,
  entries,
  empty,
  wanted,
}: {
  projectId: string;
  view: ProjectTimelineView;
  entries: readonly TimelineEntryView[];
  empty: string;
  wanted: { id: string } | null;
}) {
  const [asked, setShown] = useState(PAGE);
  // As many as it takes to have the wanted one among them.
  const shown = Math.max(asked, wanted ? entries.findIndex((e) => e.id === wanted.id) + 1 : 0);
  if (!entries.length)
    return (
      <p className="text-sm text-neutral-600 dark:text-neutral-400" data-testid="timeline-none">
        {empty}
      </p>
    );
  const days: { day: string; entries: TimelineEntryView[] }[] = [];
  for (const e of entries.slice(0, shown)) {
    const day = dayOf(e.at);
    const last = days.at(-1);
    if (last?.day === day) last.entries.push(e);
    else days.push({ day, entries: [e] });
  }
  const left = entries.length - shown;
  return (
    <div data-testid="timeline-entries">
      {days.map((d) => (
        <section key={d.day} aria-label={dayHeading(d.day, view.now)}>
          <h3 className="pt-3 pb-1 text-sm font-semibold">{dayHeading(d.day, view.now)}</h3>
          <ul>
            {d.entries.map((e) => (
              <Entry
                key={e.id}
                projectId={projectId}
                entry={e}
                wanted={wanted?.id === e.id ? wanted : null}
              />
            ))}
          </ul>
        </section>
      ))}
      {left > 0 ? (
        <Button onClick={() => setShown(shown + PAGE)} data-testid="timeline-older">
          Show older ({left} more)
        </Button>
      ) : view.wholeSince ? (
        <p className="pt-2 text-xs text-neutral-600 dark:text-neutral-400">
          Some entries from before {formatDate(view.wholeSince)} are not shown here.
        </p>
      ) : null}
    </div>
  );
}

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** One entry; a try and a review open to what was changed and what was found. */
function Entry({
  projectId,
  entry: e,
  wanted,
}: {
  projectId: string;
  entry: TimelineEntryView;
  wanted: { id: string } | null;
}) {
  const [open, setOpen] = useState(false);
  const item = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (wanted) item.current?.scrollIntoView?.({ block: "center" });
  }, [wanted]);
  const opens = e.taskId !== null && /^(run|review):/.test(e.id);
  const look = LOOKS[e.look];
  const said = e.who && !e.text.toLowerCase().startsWith(e.who.toLowerCase()) ? e.who : null;
  const row = (
    <>
      <time dateTime={e.at} className="text-xs text-neutral-600 tabular-nums dark:text-neutral-400">
        {e.dayOnly ? "" : formatTime(e.at)}
      </time>
      <span
        aria-hidden="true"
        className={`mt-0.5 size-4 self-start rounded-full text-center text-[10px] leading-4 font-bold ${look.fill}`}
      >
        {look.sign}
      </span>
      <span className="min-w-0 break-words">
        {e.text}
        {said || opens ? (
          <span className={SMALL}>
            {[said ? capital(said) : "", opens && !open ? "open for details" : ""]
              .filter(Boolean)
              .join(" · ")}
          </span>
        ) : null}
      </span>
      <span className="text-xs text-neutral-600 tabular-nums dark:text-neutral-400">
        {e.costUsdMicro > 0
          ? `${formatMoney({ usdMicro: e.costUsdMicro })}${e.kind === "sessions" ? " in all" : ""}`
          : ""}
      </span>
    </>
  );
  const grid =
    "grid w-full grid-cols-[2.75rem_1.25rem_minmax(0,1fr)_auto] items-baseline gap-2 px-1 py-2 text-left text-sm";
  return (
    <li
      ref={item}
      className={`border-t border-neutral-200 dark:border-neutral-800 ${wanted ? CHOSEN : ""}`}
      data-testid="timeline-entry"
      data-entry-id={e.id}
      data-look={e.look}
    >
      {opens ? (
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className={`${grid} ${PRESS}`}
        >
          {row}
        </button>
      ) : e.link ? (
        <Link to={e.link} className={`${grid} ${PRESS}`}>
          {row}
        </Link>
      ) : (
        <div className={grid}>{row}</div>
      )}
      {open && e.taskId ? <EntryDetail projectId={projectId} entry={e} taskId={e.taskId} /> : null}
    </li>
  );
}

/** The record behind a try or a review, read when it is opened. */
function EntryDetail({
  projectId,
  entry,
  taskId,
}: {
  projectId: string;
  entry: TimelineEntryView;
  taskId: string;
}) {
  const client = useClient();
  const review = entry.id.startsWith("review:");
  // Read again when the try or the review it tells of ends (`entry.text`, `entry.look`).
  const detail = useAsync(
    async (signal) =>
      review
        ? reviewRows(entry, (await client.taskReviews(taskId, signal)).reviews)
        : tryRows(entry, await client.task(taskId, signal)),
    [client, taskId, review, entry.id, entry.text, entry.look],
  );
  const rows = detail.data ?? [];
  return (
    <div className="space-y-2 pb-3 pl-2 text-sm sm:pl-[5.25rem]" data-testid="timeline-detail">
      {detail.error ? <ErrorBanner message={detail.error} onRetry={detail.reload} /> : null}
      {!detail.data && detail.loading ? <Loading what="the details" /> : null}
      {rows.length ? (
        <dl className="grid gap-x-3 gap-y-1 sm:grid-cols-[8rem_minmax(0,1fr)]">
          {rows.map((r) => (
            <div key={r.name} className="contents">
              <dt className="text-neutral-600 dark:text-neutral-400">{r.name}</dt>
              <dd className="break-words whitespace-pre-line">{r.text}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      <p className="flex flex-wrap gap-x-4">
        <Link
          className="underline"
          to={`/projects/${encodeURIComponent(projectId)}/tasks?task=${encodeURIComponent(taskId)}`}
        >
          Open the task
        </Link>
        {entry.sessionId ? (
          <Link className="underline" to={`/sessions/${encodeURIComponent(entry.sessionId)}`}>
            Open the session
          </Link>
        ) : null}
      </p>
    </div>
  );
}

/** Files named one by one; the rest as a number. */
const FILES = 12;

type DetailRow = { name: string; text: string };
const recordId = (e: TimelineEntryView) => e.id.slice(e.id.indexOf(":") + 1);

function tryRows(e: TimelineEntryView, d: TaskDetailView): DetailRow[] {
  const run = d.runs.find((r) => r.id === recordId(e));
  if (!run) return [];
  const files = run.files.slice(0, FILES).join(", ");
  const more = run.files.length - FILES;
  // A try says which files it changed as it ends: one that was cut off never said.
  const none =
    run.outcome === "Finished"
      ? "None"
      : run.outcome === "Running"
        ? "It says so when it ends"
        : "Not known: it ended before it said which";
  return [
    ...(run.kind === "work"
      ? [
          {
            name: "Files changed",
            text: run.files.length ? (more > 0 ? `${files} and ${more} more` : files) : none,
          },
        ]
      : []),
    ...(run.report ? [{ name: "Report", text: run.report }] : []),
  ];
}

/** What a review said, whichever of the task's reviews it is. */
function reviewRows(e: TimelineEntryView, reviews: readonly ReviewView[]): DetailRow[] {
  const review = reviews.find((r) => r.id === recordId(e));
  if (!review) return [];
  const points = review.findings.map((f) =>
    f.requiredAction && f.requiredAction !== f.description
      ? `${f.description}\nTo fix: ${f.requiredAction}`
      : f.description,
  );
  return [
    ...(review.summary ? [{ name: "Review", text: review.summary }] : []),
    ...(points.length ? [{ name: "Points", text: points.join("\n") }] : []),
  ];
}
