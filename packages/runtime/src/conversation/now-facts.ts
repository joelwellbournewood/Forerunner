import { DEFAULT_SESSION_CAP_USD, monthWindow } from "@forerunner/billing";
import type { ProjectRow, StateStore } from "@forerunner/state";
import { progressOf } from "../daemon/project-status.ts";
import { plainReason, withoutIds } from "../daemon/task-words.ts";
import { sessionCapFromSettings } from "../loop/commands.ts";
import { usdWords } from "../session/money-words.ts";
import { promiseOf, type StartCheck } from "../session/start-check.ts";
import { projectTimeline, type TimelineEntry } from "../timeline/timeline.ts";
import { timelineText } from "../timeline/words.ts";
import { isChatOnlyCard } from "../wiring/request-answers.ts";
import { factDay } from "./project-facts.ts";

/**
 * Chat's facts beyond the open project's tasks (ADR 0129): the money as Costs and Settings show
 * it, one line for each other project, and everything that was decided. Before, the monthly limit
 * and the other projects' counts were in no fact and Chat said it had no record of them.
 */

export interface RunLimit {
  name: string;
  usdMicro: number;
}

const quote = (s: string) => `"${withoutIds(s).replace(/\s+/g, " ").trim()}"`;
const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

const monthName = (ms: number) =>
  new Intl.DateTimeFormat("en-GB", { month: "long", timeZone: "UTC" }).format(ms);

/** How many earlier months the money block names, newest first. */
const EARLIER_MONTHS = 3;

/** What was spent in a period, and how much of it chat itself cost. */
async function spentIn(
  store: StateStore,
  chats: readonly string[],
  filter: { projectId?: string; humanId?: string; from?: string; to?: string },
): Promise<{ all: number; chat: number }> {
  const sum = async (sessionId?: string) =>
    (await store.costLedger.sum({ ...filter, ...(sessionId ? { sessionId } : {}) })).usd_micro;
  let chat = 0;
  for (const id of chats) chat += await sum(id);
  return { all: await sum(), chat };
}

/** "$1.52: $1.40 for the work and $0.12 for chat"; the sum alone when chat has no part in it. */
function spentWords(s: { all: number; chat: number }): string {
  if (s.chat <= 0) return usdWords(s.all);
  if (s.all <= s.chat) return `${usdWords(s.all)}, all of it for chat`;
  return `${usdWords(s.all)} (${usdWords(s.all - s.chat)} for the work and ${usdWords(s.chat)} for chat)`;
}

/** The sessions this person's chat books its own calls on. */
export async function chatSessions(store: StateStore, humanId: string): Promise<string[]> {
  const out: string[] = [];
  for (const a of await store.agent.forOwner(humanId, { limit: 100 })) {
    const rows = await store.session.list(
      { agent_id: a.id, trigger: "manual", summary: "conversation" } as never,
      { limit: 1 },
    );
    if (rows[0]) out.push(rows[0].id);
  }
  return out;
}

/** What stops the work's spending below the month: the session's limit and each run's. */
function limitLines(
  project: ProjectRow,
  nowMs: number,
  timeZone: string,
  runLimits: readonly RunLimit[],
): string[] {
  const cap = sessionCapFromSettings(project.settings, nowMs, DEFAULT_SESSION_CAP_USD * 1_000_000);
  const until =
    cap.origin === "override" && cap.expiresAt ? ` until ${factDay(cap.expiresAt, timeZone)}` : "";
  const runs = runLimits.map((l) => `the ${l.name}'s at ${usdWords(l.usdMicro)}`).join(", ");
  return [
    `- One session on ${project.name} may spend at most ${usdWords(cap.usdMicro)}${until}; it stops there.`,
    ...(runs
      ? [
          `- One run on a task without a budget of its own stops at its agent's limit: ${runs}. A task with a budget stops at its budget.`,
        ]
      : []),
  ];
}

/** `# Money`: this project and all projects, in all and by month, against the monthly limit. */
export async function moneyBlock(
  store: StateStore,
  o: {
    humanId: string;
    project: ProjectRow | undefined;
    nowMs: number;
    timeZone: string;
    chats: readonly string[];
    /** What one run of each agent this project's work uses may spend (the Tasks tab's line). */
    runLimits: readonly RunLimit[];
  },
): Promise<string> {
  const month = monthWindow(o.nowMs);
  const name = monthName(o.nowMs);
  const spent = (filter: Parameters<typeof spentIn>[2]) => spentIn(store, o.chats, filter);
  const lines: string[] = [];
  if (o.project) {
    const id = o.project.id;
    const [all, now] = [await spent({ projectId: id }), await spent({ projectId: id, ...month })];
    lines.push(`- ${o.project.name} so far: ${spentWords(all)}. In ${name}: ${spentWords(now)}.`);
    lines.push(...limitLines(o.project, o.nowMs, o.timeZone, o.runLimits));
  }
  const used = await spent({ humanId: o.humanId, ...month });
  const limit = (await store.human.get(o.humanId))?.monthly_cap_usd_micro ?? 0;
  lines.push(
    limit > 0
      ? `- All projects in ${name}: ${spentWords(used)} of the monthly limit of ${usdWords(limit)}; ${used.all < limit ? `${usdWords(limit - used.all)} is left` : "nothing is left"}.`
      : `- All projects in ${name}: ${spentWords(used)}; there is no monthly limit.`,
  );
  let from = Date.parse(month.from);
  for (let i = 0; i < EARLIER_MONTHS; i++) {
    const before = monthWindow(from - 1);
    from = Date.parse(before.from);
    const every = await spent({ humanId: o.humanId, ...before });
    if (!every.all) continue;
    const own = o.project ? await spent({ projectId: o.project.id, ...before }) : null;
    lines.push(
      `- In ${monthName(from)}: ${own === null ? "" : `${spentWords(own)} on ${o.project?.name}, `}${spentWords(every)} on all projects.`,
    );
  }
  return `# Money (as the Costs page shows it)\n${lines.join("\n")}`;
}

/** What a Start pressed now would do: the Start dialog's own check, or why nothing would run. */
export type StartPreview = { check: StartCheck } | { blocked: string };

const START_TITLES = 12;

/** `# If they press Start now`: the tasks it takes, in order, with the dialog's figures. */
export function startBlock(p: StartPreview): string {
  const head = "# If they press Start now";
  if ("blocked" in p) return `${head}\n- ${withoutIds(p.blocked)}`;
  const { check } = p;
  const promise = promiseOf(check);
  const about = (t: { title: string; estimateUsdMicro: number }) =>
    `${quote(t.title)} (about ${usdWords(t.estimateUsdMicro)})`;
  const listed = (all: readonly string[]) =>
    `${all.slice(0, START_TITLES).join(", ")}${all.length > START_TITLES ? ` and ${all.length - START_TITLES} more` : ""}`;
  const runs = [
    ...check.runnable.map(about),
    ...(check.oversized
      ? [`${about(check.oversized)}, larger than the session's budget, so it pauses there`]
      : []),
  ];
  const left = check.overBudget.filter((t) => t.reason !== "oversized");
  return [
    head,
    `- It runs ${count(promise.taskIds.length, "task")}, about ${usdWords(promise.estimateUsdMicro)} in all, and at most ${usdWords(check.sessionBudgetUsdMicro)}.`,
    ...(runs.length ? [`- In this order: ${listed(runs)}.`] : []),
    ...(check.later.length
      ? [`- Then, as what they wait for is done: ${listed(check.later.map(about))}.`]
      : []),
    ...(left.length
      ? [`- Not in this session, its budget has no room: ${listed(left.map(about))}.`]
      : []),
    ...(check.waitingForSandbox
      ? [
          `- Waiting for Docker: ${listed(check.waitingForSandbox.tasks.map((t) => quote(t.title)))}.`,
        ]
      : []),
  ].join("\n");
}

/** What the other projects' titles and reasons may take in all; each keeps its counts and costs. */
const OTHERS_CHARS = 6000;
const OTHERS_TITLES = 5;

/**
 * `# The other projects`: each with its counts, what failed, what waits for the person, its cost.
 * The titles named are the first few of each, fewer the more projects there are.
 */
export async function otherProjectsBlock(
  store: StateStore,
  projects: readonly ProjectRow[],
  o: {
    humanId: string;
    nowMs: number;
    chats: readonly string[];
    /** ADR 0138: the work the cloud has of a project now, in a few words. */
    cloud?: (projectId: string) => Promise<string | null>;
  },
): Promise<string> {
  const lines: string[] = [];
  const share = Math.floor(OTHERS_CHARS / Math.max(1, projects.length));
  for (const p of projects) {
    let room = share;
    /** The first of these that fit, and how many more there are. */
    const named = (all: readonly string[]): string => {
      const kept: string[] = [];
      for (const one of all.slice(0, OTHERS_TITLES)) {
        if (one.length > room) break;
        room -= one.length;
        kept.push(one);
      }
      const more = all.length - kept.length;
      return `${kept.join(", ")}${more ? `${kept.length ? " and " : ""}${more}${kept.length ? " more" : ""}` : ""}`;
    };
    const tasks = await store.task.forProject(p.id, {}, { limit: 10_000 });
    const cards = (
      await store.humanRequest.list(
        { status: "open", project_id: p.id, human_id: o.humanId } as never,
        { limit: 200 },
      )
    ).filter((r) => !isChatOnlyCard(r));
    const failed = tasks
      .filter((t) => t.status === "failed")
      .map((t) => {
        const why = plainReason(t.reason, 120).replace(/\.$/, "");
        return `${quote(t.title)}${why ? ` (${why})` : ""}`;
      });
    const running = tasks.filter((t) => ["claimed", "in_progress", "in_review"].includes(t.status));
    const ready = tasks.filter((t) => t.status === "ready").length;
    const cancelled = tasks.filter((t) => t.status === "cancelled").map((t) => quote(t.title));
    const { done, total } = progressOf(tasks);
    const spent = async (range: { from?: string; to?: string }) =>
      spentWords(await spentIn(store, o.chats, { projectId: p.id, ...range }));
    lines.push(
      `- ${p.name}: ${[
        total ? `${done} of ${count(total, "task")} done` : "no tasks yet",
        (await o.cloud?.(p.id).catch(() => null)) ?? "",
        running.length ? `works on ${named(running.map((t) => quote(t.title)))}` : "",
        ready ? `${ready} ready to run` : "",
        failed.length ? `failed: ${named(failed)}` : "",
        cancelled.length
          ? `cancelled${total ? ", not counted here" : ""}: ${named(cancelled)}`
          : "",
        cards.length ? `${count(cards.length, "question")} waiting for the person` : "",
        `${await spent({})} so far, ${await spent(monthWindow(o.nowMs))} this month`,
      ]
        .filter(Boolean)
        .join("; ")}`,
    );
  }
  return lines.length ? `# The other projects\n${lines.join("\n")}` : "";
}

export interface Story {
  /** What happened in the project, day by day, the newest kept; "" for nothing. */
  happened: string;
  /** Every decision and answer, this project's first, newest first; "" for none. */
  decided: string;
}

/**
 * The record of the project as chat has it on every turn (ADR 0129): what happened from its
 * timeline, and everything decided in it and in the person's other projects, one dated line each.
 * The model reads the lists, so an answer is found by its meaning ("hosting" in "Where is the
 * page published?") and most questions about the past need no lookup.
 */
export async function storyOf(
  store: StateStore,
  o: {
    project: ProjectRow | undefined;
    others: readonly ProjectRow[];
    humanId: string;
    timeZone: string;
    nowMs: number;
    docsDirs: (projectId: string) => Promise<readonly string[]>;
    happenedTokens: number;
    decidedTokens: number;
    countTokens: (text: string) => number;
  },
): Promise<Story> {
  const parts: string[] = [];
  let left = o.decidedTokens;
  const read = async (project: ProjectRow): Promise<readonly TimelineEntry[]> =>
    (
      await projectTimeline({
        store,
        project,
        nowMs: o.nowMs,
        humanId: o.humanId,
        timeZone: o.timeZone,
        docsDirs: await o.docsDirs(project.id).catch(() => []),
      })
    ).entries;
  const decisions = (project: ProjectRow, entries: readonly TimelineEntry[]) => {
    const lines = entries
      .filter((e) => e.kind === "decisions")
      .map(
        (e) => `- ${factDay(e.at, o.timeZone)}: ${e.text.replace(/^(?:Decided|Answered): /, "")}`,
      );
    const kept: string[] = [];
    left -= o.countTokens(project.name);
    for (const l of lines) {
      const cost = o.countTokens(l);
      if (cost > left) break;
      left -= cost;
      kept.push(l);
    }
    const cut = lines.length - kept.length;
    if (kept.length)
      parts.push(
        [`${project.name}:`, ...kept, ...(cut ? [`(and ${cut} older ones)`] : [])].join("\n"),
      );
  };
  let happened = "";
  if (o.project) {
    const entries = await read(o.project);
    const past = entries.filter((e) => e.kind !== "questions");
    if (past.length)
      happened = timelineText(past, {
        timeZone: o.timeZone,
        nowMs: o.nowMs,
        maxTokens: o.happenedTokens,
        countTokens: o.countTokens,
      });
    decisions(o.project, entries);
  }
  for (const p of o.others) {
    if (left <= 0) break;
    decisions(p, await read(p));
  }
  return { happened, decided: parts.join("\n\n") };
}
