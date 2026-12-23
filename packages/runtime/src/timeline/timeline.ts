import { saidByName } from "@forerunner/critic";
import {
  type ChangeLogRow,
  FINDING_SEVERITIES,
  type FindingRow,
  type HumanRequestRow,
  type MergeRecordRow,
  type ProjectRow,
  type QueueItemRow,
  type ReviewRow,
  type RunRow,
  type StateStore,
} from "@forerunner/state";
import { messageOf } from "../conversation/agent-messages.ts";
import { taskDaysOf } from "../conversation/project-facts.ts";
import { cardAnswerWords } from "../conversation/recall.ts";
import { askedInWords } from "../daemon/change-rows.ts";
import { decisionViews } from "../daemon/decision-views.ts";
import { outcomeOfHandoff, sessionSpends } from "../daemon/session-list.ts";
import { loadTaskDisplayContext, runKind, runOrder, taskDisplay } from "../daemon/task-display.ts";
import { POINTS_SHOWN, withoutIds } from "../daemon/task-words.ts";
import { isExecutorAnswer } from "../loop/answered-cards.ts";
import { messageWords } from "../session/person-messages.ts";
import { isChatOnlyCard } from "../wiring/request-answers.ts";

/**
 * The project's story as one list (ADR 0129): what was planned, tried, reviewed, decided, asked,
 * changed and merged, each entry built by code from the record of it. The Timeline tab, Chat and
 * the agents read this one source, so they cannot tell different stories. Nothing here is
 * written by a model, no entry has a date its record does not give, and planned work has an
 * order and no date (a stage has one when the person set it).
 */

/** What an entry is about; the tab's filters and Chat's `kinds`. */
export const TIMELINE_KINDS = ["work", "decisions", "questions", "changes", "sessions"] as const;
export type TimelineKind = (typeof TIMELINE_KINDS)[number];

/** How an entry looks and what it means: the same words for the tab's colours and its key. */
export type TimelineLook = "done" | "bad" | "waiting" | "running" | "decision" | "plain";

export interface TimelineEntry {
  /** The record it is built from (kind and row); stable, never shown. */
  id: string;
  /** When it happened (ISO-8601 UTC), from the record of that moment. */
  at: string;
  kind: TimelineKind;
  look: TimelineLook;
  /** One sentence, titles in quotes, no ids. */
  text: string;
  /** Who: "you", another person's name, "the coder", "the critic"; null when the record says none. */
  who: string | null;
  taskId: string | null;
  sessionId: string | null;
  /** What this one step cost; a session's entry has the whole session's. */
  costUsdMicro: number;
  /** Where the person opens it, relative to the app's root. */
  link: string | null;
}

/** One stretch of work on a task, for the bars of the map. */
export interface TimelineSpan {
  from: string;
  /** Null while it still runs or waits. */
  to: string | null;
  look: Exclude<TimelineLook, "decision">;
}

export interface TimelineTask {
  id: string;
  title: string;
  stageId: string | null;
  /** The Tasks tab's own word for its state. */
  status: string;
  look: Exclude<TimelineLook, "decision">;
  spans: TimelineSpan[];
  /** Its place among the work still to start (1 is next); null for work begun or ended. */
  order: number | null;
  costUsdMicro: number;
}

export interface TimelineStage {
  id: string | null;
  name: string;
  /** The date the person set (YYYY-MM-DD), or null: none is ever invented. */
  targetDate: string | null;
  done: number;
  total: number;
  costUsdMicro: number;
}

export interface ProjectTimeline {
  projectId: string;
  projectName: string;
  now: string;
  stages: TimelineStage[];
  tasks: TimelineTask[];
  /** Newest first. */
  entries: TimelineEntry[];
  /**
   * Since when the story is whole (ISO), or null when all of it is here: a kind of record held
   * more than is read (`TIMELINE_BOUNDS`), so before this moment some of its entries are missing.
   */
  wholeSince: string | null;
}

/** The newest records read of a kind; `wholeSince` says how far back they reach. */
export const TIMELINE_BOUNDS = { sessions: 1000, cards: 2000, changes: 2000, runs: 5000 } as const;

export interface TimelineDeps {
  store: StateStore;
  project: ProjectRow;
  nowMs: number;
  docsDirs?: readonly string[];
  /** The reader, so their own actions read "you". */
  humanId?: string | null;
}

const quote = (title: string) => `"${withoutIds(title).replace(/\s+/g, " ").trim()}"`;
const listOf = (titles: readonly string[]) => {
  const q = titles.map(quote);
  return q.length < 2 ? (q[0] ?? "") : `${q.slice(0, -1).join(", ")} and ${q.at(-1)}`;
};
const firstSentence = (text: string, max = 160): string => {
  const one = withoutIds(text).replace(/\s+/g, " ").trim();
  const end = one.search(/[.!?](?:\s|$)/);
  const s = end > 0 && end < max ? one.slice(0, end) : one;
  return s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s;
};
const agentWords = (specialist: string) => `the ${saidByName(specialist) ?? "agent"}`;

/** Rows by an indexed column, in chunks (the store's limit on a statement's parameters). */
async function rowsFor<T>(
  ids: readonly string[],
  read: (chunk: string[]) => Promise<T[]>,
): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; i < ids.length; i += 400) out.push(...(await read(ids.slice(i, i + 400))));
  return out;
}

/** How a run of a task ended, as a bar and as words; its review decides over its own outcome. */
function endOfTry(
  run: RunRow,
  review: ReviewRow | undefined,
): { look: TimelineSpan["look"]; words: string } {
  if (run.outcome === "running") return { look: "running", words: "works on" };
  if (run.outcome === "needs_human") return { look: "waiting", words: "asked you about" };
  if (["killed", "stopped", "paused"].includes(run.outcome))
    return { look: "plain", words: run.outcome === "paused" ? "paused" : "was stopped on" };
  if (!["completed", "success", "done"].includes(run.outcome))
    return { look: "bad", words: "did not finish" };
  return review && ["revise", "escalate"].includes(review.verdict)
    ? { look: "bad", words: "finished a try of" }
    : { look: "done", words: "finished" };
}

export async function projectTimeline(deps: TimelineDeps): Promise<ProjectTimeline> {
  const { store, project } = deps;
  const link = (path: string) => `/projects/${encodeURIComponent(project.id)}/${path}`;
  const taskLink = (id: string) => link(`tasks?task=${encodeURIComponent(id)}`);
  const [tasks, milestones, changes, sessions, cards, notes] = await Promise.all([
    store.task.forProject(project.id, {}, { limit: 10_000 }),
    store.milestone.forProject(project.id, { limit: 1000 }),
    store.changeLog.forProject(project.id, { limit: TIMELINE_BOUNDS.changes }),
    store.session.pageForProject(project.id, { limit: TIMELINE_BOUNDS.sessions }),
    store.humanRequest.list(
      { project_id: project.id },
      { orderBy: "created_at desc", limit: TIMELINE_BOUNDS.cards },
    ),
    store.queue.list(
      { project_id: project.id },
      { orderBy: "created_at desc", limit: TIMELINE_BOUNDS.cards },
    ),
  ]);
  const sessionIds = sessions.map((s) => s.id);
  const taskIds = tasks.map((t) => t.id);
  const [runs, reviews, merges, spends, ctx, decisions] = await Promise.all([
    rowsFor(sessionIds, (ids) =>
      store.run.list(
        { session_id: ids },
        { orderBy: "created_at desc", limit: TIMELINE_BOUNDS.runs },
      ),
    ),
    rowsFor(taskIds, (ids) => store.review.list({ task_id: ids }, { limit: TIMELINE_BOUNDS.runs })),
    store.mergeRecord.list({ project_id: project.id }, { limit: 10_000 }),
    sessionSpends(store, sessionIds),
    loadTaskDisplayContext(store, tasks, null),
    decisionViews(store, project, deps.docsDirs ?? []),
  ]);
  const titleOf = new Map(tasks.map((t) => [t.id, t.title]));
  // What each review that sent work back found, the most serious first.
  const sentBack = reviews.filter((r) => r.verdict !== "accept").map((r) => r.id);
  const found = await rowsFor(sentBack, (ids) =>
    store.finding.list({ review_id: ids }, { limit: TIMELINE_BOUNDS.runs }),
  );
  const rank = (f: FindingRow) => FINDING_SEVERITIES.indexOf(f.severity);
  const foundBy = new Map<string, FindingRow[]>();
  for (const f of found.filter((x) => rank(x) > 0).sort((a, b) => rank(b) - rank(a)))
    foundBy.set(f.review_id, [...(foundBy.get(f.review_id) ?? []), f]);
  // On a store two people share, what the other one did is theirs, by name.
  const others = new Map<string, string>();
  const names = [...cards.map((c) => c.answered_by), ...merges.map((m) => m.approved_by)];
  for (const id of new Set([...names, ...notes.map((n) => n.human_id)]))
    if (id && deps.humanId && id !== deps.humanId && !others.has(id)) {
      const name = (await store.human.get(id).catch(() => undefined))?.name;
      if (name) others.set(id, name);
    }
  const entries: TimelineEntry[] = [];
  const spans = new Map<string, TimelineSpan[]>();
  const spent = new Map<string, number>();
  const span = (taskId: string, s: TimelineSpan) =>
    spans.set(taskId, [...(spans.get(taskId) ?? []), s]);
  const add = (e: Partial<TimelineEntry> & Pick<TimelineEntry, "id" | "at" | "kind" | "text">) =>
    entries.push({
      look: "plain",
      who: null,
      taskId: null,
      sessionId: null,
      costUsdMicro: 0,
      link: null,
      ...e,
    });

  // The tries of each task and what the critic said of them.
  const work = runs.filter((r) => r.task_id && titleOf.has(r.task_id) && runKind(r) !== "helper");
  const reviewsOf = new Map<string, ReviewRow[]>();
  for (const r of [...reviews].sort((a, b) => a.created_at.localeCompare(b.created_at)))
    if (r.task_id) reviewsOf.set(r.task_id, [...(reviewsOf.get(r.task_id) ?? []), r]);
  const worked = new Set<string>();
  const triesOf = new Map<string, RunRow[]>();
  for (const r of [...work].sort((a, b) => a.created_at.localeCompare(b.created_at))) {
    const id = r.task_id as string;
    spent.set(id, (spent.get(id) ?? 0) + r.cost_usd_micro);
    if (runKind(r) !== "work") continue;
    worked.add(`${r.session_id}|${id}`);
    triesOf.set(id, [...(triesOf.get(id) ?? []), r]);
  }
  for (const [id, tries] of triesOf) {
    const title = quote(titleOf.get(id) ?? "");
    for (const [i, r] of tries.entries()) {
      const next = tries[i + 1]?.created_at;
      const review = (reviewsOf.get(id) ?? []).find(
        (v) => v.created_at >= r.created_at && (!next || v.created_at < next),
      );
      const end = endOfTry(r, review);
      const to =
        r.outcome === "running"
          ? null
          : new Date(Date.parse(r.created_at) + (r.duration_ms ?? 0)).toISOString();
      span(id, { from: r.created_at, to, look: end.look });
      const nth = tries.length > 1 ? ` (try ${i + 1})` : "";
      add({
        id: `run:${r.id}`,
        at: to ?? r.created_at,
        kind: "work",
        look: end.look,
        text: `${agentWords(r.specialist).replace(/^t/, "T")} ${end.words} ${title}${nth}`,
        who: agentWords(r.specialist),
        taskId: id,
        sessionId: r.session_id,
        costUsdMicro: r.cost_usd_micro,
        link: taskLink(id),
      });
    }
  }
  for (const list of reviewsOf.values())
    for (const r of list) {
      const title = quote(titleOf.get(r.task_id as string) ?? "");
      const found = (foundBy.get(r.id) ?? []).map((f) => firstSentence(f.description));
      const more = found.length > 1 ? ` (and ${found.length - 1} more)` : "";
      // What it asked for; its summary often opens with what is right.
      const why = found.length
        ? `: ${found[0]}${more}`
        : r.summary.trim()
          ? `: ${firstSentence(r.summary)}`
          : "";
      const left = r === list.at(-1) ? (ctx.points?.get(r.task_id as string)?.points ?? []) : [];
      add({
        id: `review:${r.id}`,
        at: r.created_at,
        kind: "work",
        look: r.verdict === "accept" ? "done" : r.verdict === "human" ? "waiting" : "bad",
        text:
          r.verdict === "accept"
            ? `The critic accepted ${title}${
                left.length
                  ? `, with ${left.length} point${left.length === 1 ? "" : "s"}: ${left
                      .slice(0, POINTS_SHOWN)
                      .map((p) => p.replace(/[.\s]+$/, ""))
                      .join(" / ")}`
                  : ""
              }`
            : r.verdict === "human"
              ? `The critic left ${title} for you to decide${why}`
              : `The critic sent ${title} back${why}`,
        who: "the critic",
        taskId: r.task_id,
        sessionId: r.session_id,
        link: taskLink(r.task_id as string),
      });
    }

  // Each session, and the tasks it ended that no run row speaks for (an older record).
  for (const s of sessions) {
    const at = s.started_at ?? s.created_at;
    const outcome = outcomeOfHandoff(s.handoff);
    const named = (list: readonly { title: string | null }[] | undefined) =>
      (list ?? []).map((t) => t.title ?? "").filter(Boolean);
    const done = named(outcome?.done);
    const failed = named(outcome?.failed);
    const did = [
      done.length ? `did ${listOf(done)}` : "",
      failed.length ? `${listOf(failed)} failed` : "",
    ].filter(Boolean);
    add({
      id: `session:${s.id}`,
      at,
      kind: "sessions",
      look: s.ended_at ? "plain" : "running",
      text: `A session ${did.length ? did.join("; ") : s.ended_at ? "ran and finished no task" : "is running"}`,
      sessionId: s.id,
      costUsdMicro: spends.get(s.id)?.usdMicro ?? s.spent_usd_micro,
      link: `/sessions/${encodeURIComponent(s.id)}`,
    });
    const ended = s.ended_at ?? at;
    for (const [list, look] of [
      [outcome?.done, "done"],
      [outcome?.failed, "bad"],
    ] as const)
      for (const t of list ?? [])
        if (t.id && titleOf.has(t.id) && !worked.has(`${s.id}|${t.id}`))
          span(t.id, { from: at, to: ended, look });
  }

  // When each ended task reached the state it has now (`taskDaysOf`): none is said without a record.
  const days = await taskDaysOf(store, project.id, tasks, changes, ctx.merges);
  const mergeOf = new Map(merges.map((m) => [m.task_id, m]));
  for (const t of tasks) {
    const at = days.get(t.id);
    const title = quote(t.title);
    const base = { taskId: t.id, link: taskLink(t.id) };
    if (at && t.status === "done" && mergeOf.get(t.id)?.state !== "merged")
      add({
        id: `done:${t.id}`,
        at,
        kind: "work",
        look: "done",
        text: `${title} is done`,
        ...base,
      });
    if (at && t.status === "failed")
      add({
        id: `failed:${t.id}`,
        at,
        kind: "work",
        look: "bad",
        text: `${title} failed${t.reason.trim() ? `: ${firstSentence(t.reason)}` : ""}`,
        ...base,
      });
  }
  for (const m of merges) mergeEntry(m, others, titleOf, add, taskLink);

  // What was decided, and what still waits for an answer.
  const decided = new Set<string>();
  for (const d of decisions) {
    decided.add(sameAnswer(d.question, d.chosen));
    if (!d.createdAt) continue;
    add({
      id: `decision:${d.id}`,
      // A decision record names a day, not a moment: its day's noon keeps it on that day.
      at: d.createdAt.length === 10 ? `${d.createdAt}T12:00:00.000Z` : d.createdAt,
      kind: "decisions",
      look: "decision",
      text:
        d.kind === "record"
          ? `Decided: ${withoutIds(d.question)}`
          : `Decided: ${withoutIds(d.question)} ${withoutIds(d.chosen)}`,
      who: d.decidedBy === deps.humanId ? "you" : d.decidedByName,
      link: link("summary"),
    });
  }
  for (const r of cards) cardEntry(r, others, decided, titleOf, add);
  for (const q of notes) messageEntries(q, others, titleOf, add, taskLink);
  for (const c of changes) changeEntry(c, deps.humanId ?? null, titleOf, add, taskLink);

  // The plan: stages in their order, work not begun in the order it runs.
  const waiting = runOrder(tasks).filter((t) => ["draft", "ready"].includes(t.status));
  const orderOf = new Map(waiting.map((t, i) => [t.id, i + 1]));
  const stageIds = new Set(milestones.map((m) => m.id));
  const views: TimelineTask[] = runOrder(tasks).map((t) => {
    const own = [...(spans.get(t.id) ?? [])].sort((a, b) => a.from.localeCompare(b.from));
    const shown = taskDisplay(t, ctx);
    const look: TimelineTask["look"] =
      t.status === "done"
        ? "done"
        : t.status === "failed"
          ? "bad"
          : t.status === "needs_human"
            ? "waiting"
            : ["claimed", "in_progress", "in_review"].includes(t.status)
              ? "running"
              : "plain";
    const last = own.at(-1);
    // A task that waits for the person waits until now, from where its work stopped.
    if (look === "waiting" && last?.to) own.push({ from: last.to, to: null, look: "waiting" });
    return {
      id: t.id,
      title: t.title,
      stageId: t.milestone_id && stageIds.has(t.milestone_id) ? t.milestone_id : null,
      status: shown.label,
      look,
      spans: own,
      order: own.length ? null : (orderOf.get(t.id) ?? null),
      costUsdMicro: spent.get(t.id) ?? 0,
    };
  });
  const stage = (id: string | null, name: string, targetDate: string | null): TimelineStage => {
    const of = views.filter((t) => t.stageId === id);
    const live = of.filter((t) => tasks.find((r) => r.id === t.id)?.status !== "cancelled");
    return {
      id,
      name,
      targetDate,
      done: live.filter((t) => t.look === "done").length,
      total: live.length,
      costUsdMicro: of.reduce((s, t) => s + t.costUsdMicro, 0),
    };
  };
  const stages = [...milestones]
    .filter((m) => m.status !== "cancelled")
    .sort((a, b) => a.order_index - b.order_index)
    .map((m) => stage(m.id, m.name, m.target_date));
  if (views.some((t) => t.stageId === null))
    stages.push(stage(null, stages.length ? "Other work" : "All work", null));

  entries.sort((a, b) => b.at.localeCompare(a.at) || b.id.localeCompare(a.id));
  return {
    projectId: project.id,
    projectName: project.name,
    now: new Date(deps.nowMs).toISOString(),
    stages,
    tasks: views,
    entries,
    wholeSince:
      [
        reach(sessions, TIMELINE_BOUNDS.sessions),
        reach(cards, TIMELINE_BOUNDS.cards),
        reach(notes, TIMELINE_BOUNDS.cards),
        reach(changes, TIMELINE_BOUNDS.changes),
      ]
        .filter((at) => at !== null)
        .sort()
        .at(-1) ?? null,
  };
}

/** The oldest record read, when there may be older ones; null when all were read. */
function reach(rows: readonly { created_at: string }[], bound: number): string | null {
  if (rows.length < bound) return null;
  return rows.reduce(
    (min, r) => (r.created_at < min ? r.created_at : min),
    rows[0]?.created_at ?? "",
  );
}

type Add = (e: Partial<TimelineEntry> & Pick<TimelineEntry, "id" | "at" | "kind" | "text">) => void;

const sameAnswer = (question: string, chosen: string) =>
  `${question}|${chosen}`.toLowerCase().replace(/[^\p{L}\p{N}|]+/gu, " ");

function mergeEntry(
  m: MergeRecordRow,
  others: ReadonlyMap<string, string>,
  titleOf: ReadonlyMap<string, string>,
  add: Add,
  taskLink: (id: string) => string,
): void {
  const title = quote(titleOf.get(m.task_id) ?? "a task");
  if (m.state !== "merged" || !m.merged_at) return;
  // Who merged: the person's press, or the app under the project's setting; never the agent
  // that did the work.
  add({
    id: `merge:${m.id}`,
    at: m.merged_at,
    kind: "work",
    look: "done",
    text: `${title} was merged on GitHub (#${m.pr_number})`,
    who:
      m.approval === "person"
        ? (others.get(m.approved_by ?? "") ?? "you")
        : m.approval === "mode"
          ? "the app"
          : null,
    taskId: m.task_id,
    link: taskLink(m.task_id),
  });
}

function cardEntry(
  r: HumanRequestRow,
  others: ReadonlyMap<string, string>,
  decided: ReadonlySet<string>,
  titleOf: ReadonlyMap<string, string>,
  add: Add,
): void {
  const why = firstSentence(r.why, 200);
  const question = /[?]$/.test(r.why.trim()) ? `${why.replace(/[?]$/, "")}?` : why;
  const taskId = r.task_id && titleOf.has(r.task_id) ? r.task_id : null;
  const base = { taskId, sessionId: r.session_id, link: "/inbox" };
  if (r.status === "open" && !isChatOnlyCard(r))
    add({
      id: `question:${r.id}`,
      at: r.created_at,
      kind: "questions",
      look: "waiting",
      text: `Waits for your answer: ${question}`,
      ...base,
    });
  // A change that waited for a yes in Chat is told by the change itself, or never happened.
  if (r.status !== "answered" || !r.answered_at || isExecutorAnswer(r.answer)) return;
  const answer = withoutIds(cardAnswerWords(r)).trim();
  // A decision's own row says the question and the answer already.
  if (answer && decided.has(sameAnswer(r.why, answer))) return;
  add({
    id: `answer:${r.id}`,
    at: r.answered_at,
    kind: "decisions",
    look: "decision",
    text: `Answered: ${question}${answer ? ` ${answer}` : ""}`,
    who: others.get(r.answered_by ?? "") ?? "you",
    ...base,
  });
}

/** What the person told a task's agent, and what it answered (ADR 0129). */
function messageEntries(
  q: QueueItemRow,
  others: ReadonlyMap<string, string>,
  titleOf: ReadonlyMap<string, string>,
  add: Add,
  taskLink: (id: string) => string,
): void {
  const title = q.task_id ? titleOf.get(q.task_id) : undefined;
  if (!q.task_id || !title || q.status === "dismissed") return;
  const base = { taskId: q.task_id, link: taskLink(q.task_id), kind: "questions" as const };
  const other = others.get(q.human_id ?? "");
  add({
    id: `message:${q.id}`,
    at: q.created_at,
    text: `${other ?? "You"} told the agent on ${quote(title)}: "${firstSentence(messageWords(q))}"`,
    who: other ?? "you",
    ...base,
  });
  if (q.answer && q.answered_at)
    add({
      id: `message-answer:${q.id}`,
      at: q.answered_at,
      text: `The agent on ${quote(title)} answered: "${firstSentence(q.answer)}"`,
      who: "the agent",
      ...base,
    });
}

/** Who made a change: one the agent made on the person's own line is named as asked by them. */
function changedBy(c: ChangeLogRow, humanId: string | null): string | null {
  const yours = !!c.human_id && c.human_id === humanId;
  if (!c.author_agent || c.author_human) return yours ? "you" : null;
  return yours && askedInWords(c) ? "the agent, as you asked" : "the agent";
}

function changeEntry(
  c: ChangeLogRow,
  humanId: string | null,
  titleOf: ReadonlyMap<string, string>,
  add: Add,
  taskLink: (id: string) => string,
): void {
  const text = withoutIds(c.sentence)
    .replace(/\s*\bUndo\.?\s*$/, "")
    .trim()
    .replace(/[.\s]+$/, "");
  if (!text) return;
  // A message to a task's agent is told by the message itself (`messageEntries`).
  if (messageOf(c.after)?.only) return;
  const task = (c.before as { task_id?: unknown } | null)?.task_id;
  const taskId = typeof task === "string" && titleOf.has(task) ? task : null;
  add({
    id: `change:${c.id}`,
    at: c.created_at,
    kind: "changes",
    text: `${text}${c.undo_state === "undone" ? " (undone since)" : ""}`,
    who: changedBy(c, humanId),
    taskId,
    link: taskId ? taskLink(taskId) : "/changes",
  });
}

/** The entries of a stretch of time, of some kinds, or of one task. */
export function timelineSlice(
  entries: readonly TimelineEntry[],
  o: {
    fromMs?: number | null;
    /** The first instant after the stretch. */
    toMs?: number | null;
    kinds?: readonly TimelineKind[];
    taskId?: string | null;
  },
): TimelineEntry[] {
  return entries.filter((e) => {
    const at = Date.parse(e.at);
    return (
      (o.fromMs == null || at >= o.fromMs) &&
      (o.toMs == null || at < o.toMs) &&
      (!o.kinds?.length || o.kinds.includes(e.kind)) &&
      (!o.taskId || e.taskId === o.taskId)
    );
  });
}
