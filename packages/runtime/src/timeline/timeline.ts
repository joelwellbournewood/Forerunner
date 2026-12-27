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
  type SessionRow,
  type StateStore,
} from "@forerunner/state";
import { messageOf } from "../conversation/agent-messages.ts";
import { taskDaysOf } from "../conversation/project-facts.ts";
import { cardAnswerWords, startOfLocalDay } from "../conversation/recall.ts";
import { askedInWords } from "../daemon/change-rows.ts";
import { decisionViews } from "../daemon/decision-views.ts";
import {
  outcomeOfHandoff,
  planningFactsOf,
  planningGist,
  sessionGist,
  sessionRecord,
  sessionSpends,
} from "../daemon/session-list.ts";
import {
  loadTaskDisplayContext,
  runKind,
  runOrder,
  type TaskDisplayHere,
  taskDisplay,
} from "../daemon/task-display.ts";
import { POINTS_SHOWN, type TaskDisplayContext, withoutIds } from "../daemon/task-words.ts";
import { isExecutorAnswer } from "../loop/answered-cards.ts";
import { plannedTogether, sideBySideOf, TASK_CLASH_EVENT } from "../session/beside.ts";
import { messageWords } from "../session/person-messages.ts";
import { INTERRUPTED_STOP_REASON, isIntakeSession } from "../session/recovery.ts";
import { isChatOnlyCard, isPendingChange } from "../wiring/request-answers.ts";
import { cardQuestion } from "../wiring/state-ports.ts";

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
  /** True when the record names the day alone: `at` is then its first moment, and no time is said. */
  dayOnly: boolean;
  kind: TimelineKind;
  look: TimelineLook;
  /** One sentence, titles in quotes, no ids. */
  text: string;
  /** Who: "you", another person's name, "the coder", "the critic"; null when the record says none. */
  who: string | null;
  taskId: string | null;
  /** The stage a change of the plan is about. */
  stageId: string | null;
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
  /** Its place among the work the next sessions take (1 is next), begun or not; null for the rest. */
  order: number | null;
  costUsdMicro: number;
}

export interface TimelineStage {
  id: string | null;
  name: string;
  /** The date the plan or the person set (YYYY-MM-DD), or null: none is ever invented here. */
  targetDate: string | null;
  /**
   * The person closed it themselves, whatever its tasks say. One the app closed because its tasks
   * were done is no more than that: it is open again when one of them is.
   */
  closed: boolean;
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
  /** The reader's time zone: a record that names a day stands on their day. UTC when not known. */
  timeZone?: string | null;
  /** This computer, so work another one holds reads as the Tasks tab says it. */
  here?: TaskDisplayHere;
  /** What else the Tasks tab knows of a task that waits: Docker, a limit past its 80% line. */
  waits?: Pick<TaskDisplayContext, "sandboxReady" | "moneyLine">;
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

/**
 * How a run of a task ended, as a bar and as words; its review decides over its own outcome. A
 * question it asked is amber while the task still waits (`waits`), and what happened after that.
 */
function endOfTry(
  run: RunRow,
  review: ReviewRow | undefined,
  waits: boolean,
): { look: TimelineSpan["look"]; words: string } {
  if (run.outcome === "running") return { look: "running", words: "works on" };
  if (run.outcome === "needs_human")
    return { look: waits ? "waiting" : "plain", words: "asked you about" };
  // A key Anthropic refused stopped the work, which waits for a new one: it did not fail.
  if (["killed", "stopped", "paused", "credential_refused"].includes(run.outcome))
    return { look: "plain", words: run.outcome === "paused" ? "paused" : "was stopped on" };
  // A limit the person set is no failure of the work.
  if (["budget_exceeded", "usage_limit"].includes(run.outcome))
    return {
      look: "plain",
      words: `stopped at a ${run.outcome === "usage_limit" ? "usage limit" : "budget"} on`,
    };
  if (!["completed", "success", "done"].includes(run.outcome))
    return { look: "bad", words: "did not finish" };
  return review && ["revise", "escalate"].includes(review.verdict)
    ? { look: "bad", words: "finished a try of" }
    : { look: "done", words: "finished" };
}

/** Work that met another task's on the same lines and was done once more (ADR 0136). */
async function clashesOf(
  store: StateStore,
  tries: ReadonlyMap<string, readonly RunRow[]>,
): Promise<
  { id: string; at: string; taskId: string; sessionId: string; text: string; again: boolean }[]
> {
  const sessions = new Set([...tries.values()].flat().map((r) => r.session_id));
  const lists = await Promise.all(
    [...sessions].map((id) =>
      store.event.ofTypes(id, [TASK_CLASH_EVENT], { limit: 50 }).catch(() => []),
    ),
  );
  return lists.flat().flatMap((e) => {
    const p = e.payload as { taskId?: unknown; text?: unknown; again?: unknown } | null;
    return typeof p?.taskId === "string" && typeof p.text === "string" && tries.has(p.taskId)
      ? [
          {
            ...{ id: e.id, at: e.created_at, taskId: p.taskId },
            ...{ sessionId: e.session_id, text: p.text, again: p.again !== "no" },
          },
        ]
      : [];
  });
}

/** What a task's bar says now, from the Tasks tab's own state of it. */
function lookOf(status: string, shown: string): TimelineTask["look"] {
  if (status === "done") return "done";
  if (status === "failed") return "bad";
  if (shown === "answer" || shown === "paused") return "waiting";
  return shown === "running" || shown === "review" ? "running" : "plain";
}

/**
 * When a try ended whose row has no length (a crash or a forced stop cut it off): the last thing
 * its session wrote of the task, never when somebody started the app again.
 */
async function lastSign(
  store: StateStore,
  run: RunRow,
  before: string | undefined,
): Promise<string> {
  const events = await store.event.list(run.session_id, 0, 5000).catch(() => []);
  return events
    .filter(
      (e) =>
        /^task\./.test(e.type) &&
        (e.payload as { taskId?: unknown } | null)?.taskId === run.task_id &&
        e.created_at > run.created_at &&
        (!before || e.created_at < before),
    )
    .reduce((last, e) => (e.created_at > last ? e.created_at : last), run.created_at);
}

/** What cut a session off, when that was not its own work: else Chat guesses the nearest reason. */
function cutOff(s: SessionRow | undefined): { run: string; session: string } | null {
  switch ((s?.handoff as { stop_reason?: unknown } | null | undefined)?.stop_reason) {
    case INTERRUPTED_STOP_REASON:
      return { run: "Forerunner closed", session: "Forerunner closed while a session ran" };
    case "you":
      return { run: "you stopped the session", session: "You stopped a session" };
    case "quit":
      return { run: "you quit Forerunner", session: "You quit Forerunner while a session ran" };
    case "stop_all":
      return { run: "you pressed Stop all", session: "Stop all ended a session" };
    default:
      return null;
  }
}

/** What a session came to, in one sentence without its full stop. */
async function sessionWords(store: StateStore, s: SessionRow): Promise<string> {
  if (!s.ended_at) return "A session is running";
  if (isIntakeSession(s)) {
    const gist = planningGist(await planningFactsOf(store, s)).replace(/[.\s]+$/, "");
    return /^Drafted /.test(gist) ? `A session d${gist.slice(1)}` : gist;
  }
  const outcome = outcomeOfHandoff(s.handoff);
  const titles = (list: readonly { title: string | null }[] | undefined) =>
    (list ?? []).map((t) => t.title ?? "").filter(Boolean);
  const [done, failed] = [titles(outcome?.done), titles(outcome?.failed)];
  const did = [
    done.length ? `did ${listOf(done)}` : "",
    failed.length ? `${listOf(failed)} failed` : "",
  ].filter(Boolean);
  const cut = cutOff(s);
  if (cut) return `${cut.session}; it ${did.length ? did.join("; ") : "finished no task"}`;
  if (did.length) return `A session ${did.join("; ")}`;
  const gist = withoutIds(sessionGist(await sessionRecord(store, s))).replace(/[.\s]+$/, "");
  return gist === "Nothing finished" ? "A session ran and finished no task" : `A session: ${gist}`;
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
    loadTaskDisplayContext(store, tasks, null, deps.here).then((c) => ({ ...c, ...deps.waits })),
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
      dayOnly: false,
      look: "plain",
      who: null,
      taskId: null,
      stageId: null,
      sessionId: null,
      costUsdMicro: 0,
      link: null,
      ...e,
    });

  // What each task's bar says now: the state the Tasks tab shows.
  const shownOf = new Map(tasks.map((t) => [t.id, taskDisplay(t, ctx)]));
  const looks = new Map(tasks.map((t) => [t.id, lookOf(t.status, shownOf.get(t.id)?.key ?? "")]));

  // The tries of each task and what the critic said of them.
  const work = runs.filter((r) => r.task_id && titleOf.has(r.task_id) && runKind(r) !== "helper");
  const reviewsOf = new Map<string, ReviewRow[]>();
  for (const r of [...reviews].sort((a, b) => a.created_at.localeCompare(b.created_at)))
    if (r.task_id) reviewsOf.set(r.task_id, [...(reviewsOf.get(r.task_id) ?? []), r]);
  const worked = new Set<string>();
  const triesOf = new Map<string, RunRow[]>();
  // What each review cost: the critic's runs up to it since the one before.
  const reviewCost = new Map<string, number>();
  for (const r of [...work].sort((a, b) => a.created_at.localeCompare(b.created_at))) {
    const id = r.task_id as string;
    spent.set(id, (spent.get(id) ?? 0) + r.cost_usd_micro);
    if (runKind(r) === "review") {
      const said = (reviewsOf.get(id) ?? []).find((v) => v.created_at >= r.created_at);
      if (said) reviewCost.set(said.id, (reviewCost.get(said.id) ?? 0) + r.cost_usd_micro);
      else if (r.outcome !== "running")
        add({
          id: `run:${r.id}`,
          at: new Date(Date.parse(r.created_at) + (r.duration_ms ?? 0)).toISOString(),
          kind: "work",
          text: `The critic did not finish its review of ${quote(titleOf.get(id) ?? "")}`,
          who: "the critic",
          taskId: id,
          sessionId: r.session_id,
          costUsdMicro: r.cost_usd_micro,
          link: taskLink(id),
        });
    }
    if (runKind(r) !== "work") continue;
    worked.add(`${r.session_id}|${id}`);
    triesOf.set(id, [...(triesOf.get(id) ?? []), r]);
  }
  const clashes = await clashesOf(store, triesOf);
  const sessionOf = new Map(sessions.map((s) => [s.id, s]));
  for (const [id, tries] of triesOf) {
    const title = quote(titleOf.get(id) ?? "");
    for (const [i, r] of tries.entries()) {
      const next = tries[i + 1]?.created_at;
      const review = (reviewsOf.get(id) ?? []).find(
        (v) => v.created_at >= r.created_at && (!next || v.created_at < next),
      );
      const clash = clashes.find(
        (c) => c.again && c.taskId === id && c.at >= r.created_at && (!next || c.at <= next),
      );
      const end = clash
        ? { look: "plain" as const, words: "finished a try of" }
        : endOfTry(r, review, !next && looks.get(id) === "waiting");
      const to =
        r.outcome === "running"
          ? null
          : r.duration_ms === null
            ? await lastSign(store, r, next)
            : new Date(Date.parse(r.created_at) + r.duration_ms).toISOString();
      span(id, { from: r.created_at, to, look: end.look });
      const cut = r.outcome === "killed" ? cutOff(sessionOf.get(r.session_id)) : null;
      const nth = tries.length > 1 ? ` (try ${i + 1})` : "";
      add({
        id: `run:${r.id}`,
        at: to ?? r.created_at,
        kind: "work",
        look: end.look,
        text: `${agentWords(r.specialist).replace(/^t/, "T")} ${end.words} ${title}${nth}${cut ? `: ${cut.run}` : ""}`,
        who: agentWords(r.specialist),
        taskId: id,
        sessionId: r.session_id,
        costUsdMicro: r.cost_usd_micro,
        link: taskLink(id),
      });
    }
  }
  for (const c of clashes)
    add({
      ...{ id: `clash:${c.id}`, at: c.at, kind: "work", look: "plain", text: c.text },
      ...{ taskId: c.taskId, sessionId: c.sessionId, link: taskLink(c.taskId) },
    });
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
        look:
          r.verdict === "accept"
            ? "done"
            : r.verdict !== "human"
              ? "bad"
              : r === list.at(-1) && looks.get(r.task_id as string) === "waiting"
                ? "waiting"
                : "plain",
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
        costUsdMicro: reviewCost.get(r.id) ?? 0,
        link: taskLink(r.task_id as string),
      });
    }

  // Each session, and the tasks it ended that no run row speaks for (an older record).
  for (const s of sessions) {
    const at = s.started_at ?? s.created_at;
    const outcome = outcomeOfHandoff(s.handoff);
    add({
      id: `session:${s.id}`,
      // Its words say what it came to, so it stands where it ended, after what it did.
      at: s.ended_at ?? at,
      kind: "sessions",
      look: s.ended_at ? "plain" : "running",
      text: await sessionWords(store, s),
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
    decided.add(d.id).add(sameAnswer(d.question, d.chosen));
    if (!d.createdAt) continue;
    const dayOnly = d.createdAt.length === 10;
    add({
      id: `decision:${d.id}`,
      // A decision record names a day, not a moment: it stands first on that day, the reader's.
      at: dayOnly ? startOfDay(d.createdAt, deps.timeZone, deps.nowMs) : d.createdAt,
      dayOnly,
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

  // The plan: stages in their order, and what the next sessions take in the order it runs.
  const waiting = runOrder(tasks).filter((t) => ["draft", "ready"].includes(t.status));
  // Tasks that run at the same time have one number (ADR 0136).
  const orderOf = new Map(
    plannedTogether(waiting, sideBySideOf(project.settings)).flatMap((ids, i) =>
      ids.map((id) => [id, i + 1] as const),
    ),
  );
  // The work of a stage that was taken off the plan stays in the story, under "Other work".
  const kept = milestones.filter((m) => m.status !== "cancelled");
  const stageIds = new Set(kept.map((m) => m.id));
  const views: TimelineTask[] = runOrder(tasks).map((t) => {
    const own = [...(spans.get(t.id) ?? [])].sort((a, b) => a.from.localeCompare(b.from));
    const look = looks.get(t.id) ?? "plain";
    const last = own.at(-1);
    // A task that waits for the person waits until now, from where its work stopped.
    if (look === "waiting" && last?.to) own.push({ from: last.to, to: null, look: "waiting" });
    return {
      id: t.id,
      title: t.title,
      stageId: t.milestone_id && stageIds.has(t.milestone_id) ? t.milestone_id : null,
      status: shownOf.get(t.id)?.label ?? t.status,
      look,
      spans: own,
      order: orderOf.get(t.id) ?? null,
      costUsdMicro: spent.get(t.id) ?? 0,
    };
  });
  const stage = (
    id: string | null,
    name: string,
    targetDate: string | null,
    closed = false,
  ): TimelineStage => {
    const of = views.filter((t) => t.stageId === id);
    const live = of.filter((t) => tasks.find((r) => r.id === t.id)?.status !== "cancelled");
    return {
      id,
      name,
      targetDate,
      closed,
      done: live.filter((t) => t.look === "done").length,
      total: live.length,
      costUsdMicro: of.reduce((s, t) => s + t.costUsdMicro, 0),
    };
  };
  const stages = kept
    .sort((a, b) => a.order_index - b.order_index)
    .map((m) => stage(m.id, m.name, m.target_date, m.status === "done" && !!m.author_human));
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

/** The first moment of a day in the reader's zone. */
function startOfDay(day: string, timeZone: string | null | undefined, nowMs: number): string {
  let at = Date.parse(`${day}T00:00:00.000Z`);
  try {
    at = startOfLocalDay(day, timeZone?.trim() || "UTC");
  } catch {
    // A zone this computer does not know: the day as the record has it.
  }
  // Written by somebody whose day had begun already: nothing in the story lies in the future.
  return new Date(Math.min(at, nowMs)).toISOString();
}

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
  // A change that waits for its yes is asked in the card's own question, not in its name.
  const change = isPendingChange(r);
  const ask = change ? (r.change_card as { ask?: unknown } | null)?.ask : null;
  const asked = typeof ask === "string" && ask.trim() ? ask : r.why;
  const why = firstSentence(asked, 200);
  const question = /[?]$/.test(asked.trim()) || change ? `${why.replace(/[?]$/, "")}?` : why;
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
  // A change that waited for a yes is told by the change itself, or never happened.
  if (r.status !== "answered" || !r.answered_at || isExecutorAnswer(r.answer) || change) return;
  const answer = withoutIds(cardAnswerWords(r)).trim();
  // A decision's own row says the question and the answer already.
  if (decided.has(r.id)) return;
  if (answer && [r.why, cardQuestion(r.why)].some((q) => decided.has(sameAnswer(q, answer))))
    return;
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
    // What was to come next when it was written; in the story it is long over.
    .replace(/\s*It runs at your next Start\.?$/, "")
    .replace(/[.\s]+$/, "");
  if (!text) return;
  // A message to a task's agent is told by the message itself (`messageEntries`).
  if (messageOf(c.after)?.only) return;
  // A task just added is named in what came after; a take-out names its task in the command.
  const ids = [c.before, c.after].map((v) => (v as { task_id?: unknown } | null)?.task_id);
  const named = c.commands.map(
    (v) => (v as { params?: { task?: unknown } | null } | null)?.params?.task,
  );
  const stage = c.commands
    .map((v) => (v as { params?: { stage?: unknown } | null } | null)?.params?.stage)
    .find((id): id is string => typeof id === "string");
  const taskId =
    [...ids, ...named].find((id): id is string => typeof id === "string" && titleOf.has(id)) ??
    null;
  add({
    id: `change:${c.id}`,
    at: c.created_at,
    kind: "changes",
    text: `${text}${c.undo_state === "undone" ? " (undone since)" : ""}`,
    who: changedBy(c, humanId),
    taskId,
    stageId: stage ?? null,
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
