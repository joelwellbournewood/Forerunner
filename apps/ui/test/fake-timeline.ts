import type {
  DecisionView,
  HumanRequestView,
  MilestoneView,
  ProjectCard,
  ProjectTimelineView,
  TaskView,
} from "../src/api/client.ts";

/** When the fixtures' day is: after everything they hold, never the wall clock. */
export const FIXTURE_NOW = "2026-10-20T08:00:00.000Z";

/**
 * The fake daemon's `GET /projects/:id/timeline`: the shape of `projectTimeline`
 * (`packages/runtime/src/timeline/timeline.ts`), from the fixtures' tasks, milestones, decisions
 * and open cards. The real one reads runs, reviews and merges too: `real-daemon-timeline.test.ts`.
 */
export function fakeTimeline(
  project: ProjectCard,
  state: {
    tasks: readonly TaskView[];
    milestones: readonly MilestoneView[];
    decisions: readonly DecisionView[];
    requests: readonly HumanRequestView[];
  },
): ProjectTimelineView {
  const tasks = state.tasks.filter((t) => t.projectId === project.id);
  const stagesOf = state.milestones
    .filter((m) => m.projectId === project.id && m.status !== "cancelled")
    .sort((a, b) => a.orderIndex - b.orderIndex);
  const known = new Set(stagesOf.map((m) => m.id));
  const stageOf = (t: TaskView) =>
    t.milestoneId && known.has(t.milestoneId) ? t.milestoneId : null;
  const lookOf = (t: TaskView): ProjectTimelineView["tasks"][number]["look"] =>
    t.status === "done"
      ? "done"
      : t.status === "failed"
        ? "bad"
        : t.status === "needs_human"
          ? "waiting"
          : ["claimed", "in_progress", "in_review"].includes(t.status)
            ? "running"
            : "plain";
  let order = 0;
  const views: ProjectTimelineView["tasks"] = tasks.map((t) => {
    const look = lookOf(t);
    const from = new Date(Date.parse(t.updatedAt) - 3_600_000).toISOString();
    const open = look === "running" || look === "waiting";
    return {
      id: t.id,
      title: t.title,
      stageId: stageOf(t),
      status: t.display?.label ?? t.status,
      look,
      spans: look === "plain" ? [] : [{ from, to: open ? null : t.updatedAt, look }],
      order: ["draft", "ready"].includes(t.status) ? ++order : null,
      costUsdMicro: t.actual.usdMicro,
    };
  });
  const stage = (id: string | null, name: string, targetDate: string | null, closed = false) => {
    const of = views.filter((t) => t.stageId === id);
    return {
      id,
      name,
      targetDate,
      closed,
      done: of.filter((t) => t.look === "done").length,
      total: of.length,
      costUsdMicro: of.reduce((n, t) => n + t.costUsdMicro, 0),
    };
  };
  const stages = stagesOf.map((m) =>
    stage(m.id, m.name, m.targetDate, m.status === "done" && !!m.authorHuman),
  );
  if (views.some((t) => t.stageId === null))
    stages.push(stage(null, stages.length ? "Other work" : "All work", null));
  const plain = {
    taskId: null,
    stageId: null,
    sessionId: null,
    costUsdMicro: 0,
    link: null,
    dayOnly: false,
  };
  const entries: ProjectTimelineView["entries"] = [
    ...tasks
      .filter((t) => t.status === "done")
      .map((t) => ({
        ...plain,
        id: `done:${t.id}`,
        at: t.updatedAt,
        kind: "work" as const,
        look: "done" as const,
        text: `"${t.title}" is done`,
        who: null,
        taskId: t.id,
        link: `/projects/${project.id}/tasks?task=${t.id}`,
      })),
    ...state.decisions
      .filter((d) => d.projectId === project.id && d.createdAt)
      .map((d) => ({
        ...plain,
        id: `decision:${d.id}`,
        at: d.createdAt.length === 10 ? `${d.createdAt}T00:00:00.000Z` : d.createdAt,
        dayOnly: d.createdAt.length === 10,
        kind: "decisions" as const,
        look: "decision" as const,
        text: `Decided: ${d.question}${d.kind === "record" ? "" : ` ${d.chosen}`}`,
        who: d.decidedByName,
        link: `/projects/${project.id}/summary`,
      })),
    ...state.requests
      .filter((r) => r.projectId === project.id && r.status === "open")
      .map((r) => ({
        ...plain,
        id: `question:${r.id}`,
        at: r.createdAt,
        kind: "questions" as const,
        look: "waiting" as const,
        text: `Waits for your answer: ${r.why}`,
        who: null,
        taskId: r.taskId ?? null,
        link: "/inbox",
      })),
  ].sort((a, b) => b.at.localeCompare(a.at));
  const newest = [FIXTURE_NOW, ...tasks.map((t) => t.updatedAt)].sort().at(-1) ?? FIXTURE_NOW;
  return {
    projectId: project.id,
    projectName: project.name,
    now: newest,
    spentUsdMicro: views.reduce((n, t) => n + t.costUsdMicro, 0),
    stages,
    tasks: views,
    entries,
    wholeSince: null,
  };
}
