import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, SimulatedClock } from "@forerunner/platform";
import { openStore, type StateStore } from "@forerunner/state";
import { beforeAll, describe, expect, it } from "vitest";
import {
  RECALL_HOME_NOW,
  type RecallHome,
  type RecallHomeStore,
  seedRecallHome,
} from "../../../testenv/src/bench/recall-home.ts";
import { clashLine } from "../src/session/beside.ts";
import { type ProjectTimeline, projectTimeline, timelineSlice } from "../src/timeline/timeline.ts";
import { timelineText } from "../src/timeline/words.ts";

/**
 * The project's timeline (ADR 0129, W3b): one list built by code from the records, read by the
 * Timeline tab, Chat and the agents. Every entry matches its record; what has no record of its
 * moment has no entry; planned work has an order and no date.
 */

const ZONE = "Europe/Zurich";
const NOW = Date.parse(RECALL_HOME_NOW);
let store: StateStore;
let clock: SimulatedClock;
let human: string;
let alice: string;
let home: RecallHome;

const build = async (projectId: string): Promise<ProjectTimeline> =>
  projectTimeline({
    store,
    project: await store.project.mustGet(projectId),
    nowMs: clock.now(),
    humanId: human,
  });
const textOf = (t: ProjectTimeline, slice: Parameters<typeof timelineSlice>[1] = {}) =>
  timelineText(timelineSlice(t.entries, slice), {
    timeZone: ZONE,
    nowMs: clock.now(),
    maxTokens: 10_000,
    countTokens: (s) => Math.ceil(s.length / 4),
  });

beforeAll(async () => {
  clock = new SimulatedClock("2026-10-19T06:00:00.000Z");
  store = await openStore({ url: "sqlite::memory:", clock });
  human = (
    await store.human.insert({
      name: "Robin",
      email: "robin@example.test",
      timezone: ZONE,
    } as never)
  ).id;
  alice = (
    await store.agent.insert({ name: "Alice", owner_human_id: human, kind: "principal" } as never)
  ).id;
  home = await seedRecallHome({
    store: store as unknown as RecallHomeStore,
    at: (iso) => clock.set(iso),
    humanId: human,
    agentId: alice,
    conversationSession: async (agentId, projectId) =>
      (
        await store.session.insert({
          agent_id: agentId,
          project_id: projectId,
          trigger: "manual",
          plan: {},
          status: "planned",
          summary: "conversation",
          handoff: {},
          runner: "pc",
        } as never)
      ).id,
    recordLesson: async () => undefined,
    docsRoot: mkdtempSync(join(tmpdir(), "fr-timeline-docs-")),
  });
});

describe("the story of a project, from its records", () => {
  it("a day has everything that happened on it, in the person's own time", async () => {
    const t = await build(home.quote);
    const day = textOf(t, {
      fromMs: Date.parse("2026-11-02T23:00:00.000Z"),
      toMs: Date.parse("2026-11-03T23:00:00.000Z"),
    });
    expect(day).toContain("Tue 3 Nov");
    expect(day).toContain(
      '- 10:40 A session did "Write the guide" and "Write the FAQ" ($0.40 in all)',
    );
    expect(day).toContain('"Write the FAQ" is done');
    // The guide's merge is on its own day, by the person, never by the agent that wrote it.
    const merged = t.entries.filter((e) => /merged/.test(e.text));
    for (const m of merged) expect(m.who).toBe("you");
  });

  it("a decision is there once, with its question and answer", async () => {
    const t = await build(home.quote);
    const hosting = t.entries.filter((e) => e.text.includes("Where is the page published?"));
    expect(hosting.map((e) => e.text)).toEqual([
      "Decided: Where is the page published? Only as a local file for now",
    ]);
    // An answer that made no decision row is in the story too.
    expect(textOf(t)).toContain("Answered: Should the quotes rotate every day? Yes (by you)");
  });

  it("a failure says why, an open question waits, a rename and a cancel are changes", async () => {
    const t = await build(home.quote);
    const all = textOf(t);
    expect(all).toContain(
      '"Translate the page into German" failed: the German strings file was empty',
    );
    expect(timelineSlice(t.entries, { kinds: ["questions"] }).map((e) => e.text)).toEqual([
      "Waits for your answer: May the page track visits?",
      "Waits for your answer: Which phone should the check use?",
    ]);
    expect(all).toContain('Cancelled "Add keyboard shortcuts" (by you)');
    expect(all).toMatch(/Changed "Write the README": the title to "Write the guide"/);
  });

  it("work not begun has an order and no date; nothing of another project is in it", async () => {
    const t = await build(home.quote);
    const planned = t.tasks.filter((x) => x.order !== null);
    expect(planned.map((x) => x.order).sort()).toEqual(planned.map((_, i) => i + 1));
    expect(planned.filter((p) => !p.spans.length).length).toBeGreaterThan(5);
    expect(t.stages).toEqual([
      expect.objectContaining({ name: "All work", targetDate: null, done: 4, total: 15 }),
    ]);
    expect(textOf(t)).not.toMatch(/menu page|croissant|Kim/);
    expect(textOf(await build(home.bakery))).toContain('"Make the map to the shop" failed');
  });

  it("a list too long for its room says how much is missing and where to go on", async () => {
    const t = await build(home.quote);
    const cut = timelineText(t.entries, {
      timeZone: ZONE,
      nowMs: NOW,
      maxTokens: 200,
      countTokens: (s) => Math.ceil(s.length / 4),
    });
    expect(cut.split("\n")[0]).toMatch(/^\(\d+ older entries are not shown: ask again with to 20/);
    expect(cut).toContain("May the page track visits?");
  });
});

describe("the plan's stages", () => {
  it("the work of a stage taken off the plan stays in the story, under Other work", async () => {
    const project = await store.project.insert({
      name: "Stages",
      goal: "g",
      repos: [],
      stage: "build",
      status: "active",
      budget_usd_micro: 0,
      autonomy_level: 2,
      summary_cache: {},
      data_assets: [],
      settings: { members: [alice] },
      small_project_mode: false,
      active: true,
    } as never);
    const stage = (name: string, order: number) =>
      store.milestone.insert({
        project_id: project.id,
        name,
        success_criteria: [],
        order_index: order,
        reason: "planned",
        author_human: human,
      } as never);
    const kept = await stage("Kept", 1);
    const gone = await stage("Dropped", 2);
    const task = async (title: string, milestone: string | null) =>
      (
        await store.task.insert({
          project_id: project.id,
          title,
          milestone_id: milestone,
          status: "ready",
          reason: "planned",
          author_human: human,
        } as never)
      ).id;
    const a = await task("In the kept stage", kept.id);
    const b = await task("In the dropped stage", gone.id);
    await store.milestone.update(gone.id, gone.version, {
      status: "cancelled",
      reason: "not needed",
      author_human: human,
    } as never);
    const t = await build(project.id);
    expect(t.stages.map((s) => [s.name, s.total])).toEqual([
      ["Kept", 1],
      ["Other work", 1],
    ]);
    expect(new Map(t.tasks.map((x) => [x.id, x.stageId]))).toEqual(
      new Map([
        [a, kept.id],
        [b, null],
      ]),
    );
  });
});

describe("a decision record names a day", () => {
  it("it stands on that day, and no time is said that nobody wrote down", async () => {
    const root = mkdtempSync(join(tmpdir(), "fr-timeline-records-"));
    const { mkdirSync, writeFileSync } = await import("node:fs");
    mkdirSync(join(root, "docs", "decisions"), { recursive: true });
    writeFileSync(
      join(root, "docs", "decisions", "0001-static.md"),
      "# 0001: A static page\n\n- Status: accepted\n- Date: 2026-10-20\n\n## Decision\n\nStatic.\n",
    );
    const t = await projectTimeline({
      store,
      project: await store.project.mustGet(home.quote),
      nowMs: clock.now(),
      humanId: human,
      timeZone: ZONE,
      docsDirs: [root],
    });
    const record = t.entries.find((e) => /A static page/.test(e.text));
    // The first moment of the reader's own day: never later than now on the day it is written.
    expect(record).toMatchObject({ dayOnly: true, at: "2026-10-19T22:00:00.000Z" });
    expect(t.entries.filter((e) => e.dayOnly)).toHaveLength(1);
    const line = textOf(t)
      .split("\n")
      .find((l) => l.includes("A static page"));
    expect(line).toBe("- Decided: A static page");
    // Written today by somebody whose day began before the reader's: it is not in the future.
    const now = Date.parse("2026-10-19T20:00:00.000Z");
    const early = await projectTimeline({
      store,
      project: await store.project.mustGet(home.quote),
      nowMs: now,
      timeZone: ZONE,
      docsDirs: [root],
    });
    expect(early.entries.find((e) => e.dayOnly)?.at).toBe(new Date(now).toISOString());
  });
});

describe("the tries of a task", () => {
  it("a try the critic sent back, the one that passed, and what each cost", async () => {
    await clock.set("2026-11-12T09:00:00.000Z");
    const task = home.tasks["Add a copy button"] as string;
    const session = await store.session.insert({
      agent_id: alice,
      project_id: home.quote,
      trigger: "manual",
      plan: {},
      budget_cap_usd_micro: 2_000_000,
      step_cap: 100,
      started_at: "2026-11-12T09:00:00.000Z",
      status: "running",
      summary: "",
      handoff: {},
      runner: "pc",
    } as never);
    const run = (cost: number) =>
      store.run.insert({
        task_id: task,
        session_id: session.id,
        specialist: "coder",
        model: "fake",
        provider: "fake",
        outcome: "completed",
        cost_usd_micro: cost,
        duration_ms: 600_000,
      } as never);
    const review = (verdict: "revise" | "accept", summary: string) =>
      store.review.insert({
        task_id: task,
        session_id: session.id,
        critic_model: "fake",
        tier: 1,
        grade: 3,
        confidence: 0.9,
        verdict,
        evidence: [],
        summary,
      } as never);
    await run(210_000);
    await clock.set("2026-11-12T09:11:00.000Z");
    await review("revise", "The button has no label. Add one.");
    await clock.set("2026-11-12T09:12:00.000Z");
    await run(130_000);
    await clock.set("2026-11-12T09:23:00.000Z");
    await review("accept", "Fine.");
    const t = await build(home.quote);
    const view = t.tasks.find((x) => x.id === task);
    expect(view?.spans.map((s) => s.look)).toEqual(["bad", "done"]);
    expect(view?.costUsdMicro).toBe(340_000);
    expect(textOf(t, { taskId: task })).toBe(
      [
        "Thu 12 Nov",
        '- 10:10 The coder finished a try of "Add a copy button" (try 1) ($0.21)',
        '- 10:11 The critic sent "Add a copy button" back: The button has no label',
        '- 10:22 The coder finished "Add a copy button" (try 2) ($0.13)',
        '- 10:23 The critic accepted "Add a copy button"',
      ].join("\n"),
    );
  });
});

describe("what the person told an agent", () => {
  it("is in the story once, with the answer; one taken back is not", async () => {
    const t = await build(home.quote);
    const task = t.tasks.find((x) => x.order !== null);
    if (!task) throw new Error("no task waits");
    const say = (text: string) =>
      store.queue.enqueue({
        project_id: home.quote,
        human_id: human,
        kind: "note",
        text: `About "${task.title}": ${text}`,
        task_id: task.id,
      });
    const told = await say("Use the blue of the logo. It is on the card.");
    const back = await say("Never mind");
    await store.queue.dismiss(back.id, back.version);
    // The change log's row of the same message is not told a second time.
    await store.changeLog.insert({
      human_id: human,
      agent_id: alice,
      words_used: "tell it to use blue",
      commands: [{ name: "note.add" }],
      before: { queue_item_id: null },
      after: { queue_item_id: told.id, project_id: home.quote, task_id: task.id },
      sentence: `Sent to the agent on "${task.title}": "Use the blue of the logo". Undo.`,
      scope: "project",
      project_id: home.quote,
      undo_state: "undoable",
      source: "chat",
    } as never);
    await store.queue.setAnswer(told.id, "Blue it is.");
    const story = await build(home.quote);
    expect(
      story.entries
        .filter((e) => /agent on|blue/i.test(e.text))
        .map((e) => [e.kind, e.who, e.taskId, e.text]),
    ).toEqual([
      [
        "questions",
        "you",
        task.id,
        `You told the agent on "${task.title}": "Use the blue of the logo"`,
      ],
      ["questions", "the agent", task.id, `The agent on "${task.title}" answered: "Blue it is"`],
    ]);
  });
});

/**
 * What the independent review of the screen found (2026-12-23): each entry and each colour is
 * what the records say, also after a crash, a stop, an answer or a second try.
 */
describe("the story tells what the records say, also when it went wrong", () => {
  let project: string;
  let session: string;
  const at = (iso: string) => clock.set(iso);
  const task = async (title: string, status = "ready") =>
    (
      await store.task.insert({
        project_id: project,
        title,
        status,
        reason: "planned",
        author_human: human,
      } as never)
    ).id;
  const run = async (o: {
    task: string;
    outcome: string;
    ms: number | null;
    cost?: number;
    specialist?: string;
    session?: string;
  }) =>
    (
      await store.run.insert({
        task_id: o.task,
        session_id: o.session ?? session,
        specialist: o.specialist ?? "coder",
        model: "fake",
        provider: "fake",
        outcome: o.outcome,
        cost_usd_micro: o.cost ?? 0,
        duration_ms: o.ms,
      } as never)
    ).id;
  const review = (id: string, verdict: string, summary: string) =>
    store.review.insert({
      task_id: id,
      session_id: session,
      critic_model: "fake",
      tier: 1,
      grade: 3,
      confidence: 0.9,
      verdict,
      evidence: [],
      summary,
    } as never);
  const looks = async (id: string) => {
    const t = await build(project);
    const row = t.tasks.find((x) => x.id === id);
    return { look: row?.look, spans: row?.spans.map((s) => s.look), order: row?.order };
  };
  const newSession = async (o: Record<string, unknown> = {}) =>
    (
      await store.session.insert({
        agent_id: alice,
        project_id: project,
        trigger: "manual",
        plan: {},
        budget_cap_usd_micro: 2_000_000,
        step_cap: 100,
        started_at: clock.nowIso(),
        status: "running",
        summary: "",
        handoff: {},
        runner: "pc",
        ...o,
      } as never)
    ).id;

  beforeAll(async () => {
    await at("2026-11-16T08:00:00.000Z");
    project = (
      await store.project.insert({
        name: "Went wrong",
        goal: "g",
        repos: [],
        stage: "build",
        status: "active",
        budget_usd_micro: 0,
        autonomy_level: 2,
        summary_cache: {},
        data_assets: [],
        settings: { members: [alice] },
        small_project_mode: false,
        active: true,
      } as never)
    ).id;
    session = await newSession();
  });

  it("work that was tried and is taken again has its place in the order too", async () => {
    const again = await task("Tried before");
    await run({ task: again, outcome: "killed", ms: 60_000 });
    expect(await looks(again)).toEqual({ look: "plain", spans: ["plain"], order: 1 });
    const fresh = await task("Not tried");
    const t = await build(project);
    expect(
      t.tasks
        .filter((x) => x.order !== null)
        .map((x) => x.id)
        .sort(),
    ).toEqual([again, fresh].sort());
    await store.task.transition(again, 1, "cancelled", "over", { humanId: human });
    await store.task.transition(fresh, 1, "cancelled", "over", { humanId: human });
  });

  it("tasks planned to run together share their number; a clash is told, and its try is no failure (ADR 0136)", async () => {
    const [page, menu] = [await task("Side page"), await task("Side menu")];
    await store.task.patch(page, { files: ["page.html"] });
    await store.task.patch(menu, { files: ["menu.html"] });
    expect([(await looks(page)).order, (await looks(menu)).order]).toEqual([1, 1]);
    const { tasksBlock } = await import("../src/conversation/project-facts.ts");
    expect(await tasksBlock(store, project)).toMatch(
      /Planned to run at the same time \(Up to 2 agents at once\): "Side (page|menu)" and "Side (page|menu)"\./,
    );
    await run({ task: page, outcome: "completed", ms: 0 });
    const text = clashLine("Side page", ["page.html"], "now");
    await store.event.append(session, "task.clash", { taskId: page, title: "Side page", text });
    expect((await looks(page)).spans).toEqual(["plain"]);
    const told = textOf(await build(project), { taskId: page });
    expect(told).toContain(text);
    expect(told).toContain('The coder finished a try of "Side page"');
    // One that was stopped is not done once more: its try did not finish.
    await run({ task: menu, outcome: "killed", ms: 0 });
    const cut = clashLine("Side menu", ["menu.html"], "no");
    const payload = { taskId: menu, title: "Side menu", text: cut, again: "no" };
    await store.event.append(session, "task.clash", payload);
    const said = textOf(await build(project), { taskId: menu });
    expect(said).toContain(cut);
    expect(said).not.toContain("finished a try");
    for (const id of [page, menu]) {
      const t = await store.task.mustGet(id);
      await store.task.transition(id, t.version, "cancelled", "over", { humanId: human });
    }
  });

  it("a budget that ran out is no failure; a try that broke is one", async () => {
    const id = await task("Stopped at its budget");
    await run({ task: id, outcome: "budget_exceeded", ms: 60_000 });
    await at("2026-11-16T08:05:00.000Z");
    await run({ task: id, outcome: "failed", ms: 60_000 });
    expect((await looks(id)).spans).toEqual(["plain", "bad"]);
    expect(textOf(await build(project), { taskId: id })).toContain(
      'The coder stopped at a budget on "Stopped at its budget" (try 1)',
    );
  });

  it("a question is amber while the task waits for it, and never after the answer", async () => {
    await at("2026-11-16T09:00:00.000Z");
    const id = await task("Asks something", "in_progress");
    await run({ task: id, outcome: "needs_human", ms: 60_000 });
    const row = await store.task.mustGet(id);
    const waits = await store.task.transition(id, row.version, "needs_human", "asks", {
      agentId: alice,
    });
    expect(await looks(id)).toMatchObject({
      look: "waiting",
      // The try that asked, and the wait since.
      spans: ["waiting", "waiting"],
    });
    await store.task.transition(id, waits.version, "ready", "answered", { humanId: human });
    expect(await looks(id)).toMatchObject({ look: "plain", spans: ["plain"] });
    // The bar the map calls "being worked on" is one the Tasks tab calls so too.
    const t = await build(project);
    expect(t.tasks.filter((x) => x.look === "running")).toEqual([]);
  });

  it("a crash, a Stop and a Quit are named, and a session stands where it ended", async () => {
    await at("2026-11-16T09:00:00.000Z");
    const id = await task("Named");
    const cut = async (stop: string, minute: number) => {
      const s = await newSession({
        ...{ plan: {}, author_human: human, status: "stopped", handoff: { stop_reason: stop } },
        started_at: `2026-11-16T09:0${minute}:00.000Z`,
        ended_at: `2026-11-16T09:0${minute + 1}:00.000Z`,
      });
      await at(`2026-11-16T09:0${minute}:00.000Z`);
      const r = await run({ task: id, session: s, outcome: "killed", ms: 30_000 });
      return [`run:${r}`, `session:${s}`];
    };
    const ids = [await cut("interrupted", 1), await cut("you", 3), await cut("quit", 5)];
    const t = await build(project);
    const entry = (e: string) => t.entries.find((x) => x.id === e);
    expect(ids.map((pair) => pair.map((e) => entry(e)?.text))).toEqual([
      [
        'The coder was stopped on "Named" (try 1): Forerunner closed',
        "Forerunner closed while a session ran; it finished no task",
      ],
      [
        'The coder was stopped on "Named" (try 2): you stopped the session',
        "You stopped a session; it finished no task",
      ],
      [
        'The coder was stopped on "Named" (try 3): you quit Forerunner',
        "You quit Forerunner while a session ran; it finished no task",
      ],
    ]);
    expect(entry(ids[0]?.[1] ?? "")?.at).toBe("2026-11-16T09:02:00.000Z");
  });

  it("a try a crash cut off ended at the last sign of it, not when the app came back", async () => {
    await at("2026-11-16T10:00:00.000Z");
    const id = await task("Cut off");
    await run({ task: id, outcome: "killed", ms: null });
    await at("2026-11-16T10:07:00.000Z");
    await store.event.append(session, "task.progress", { taskId: id });
    await at("2026-11-16T10:09:00.000Z");
    await store.event.append(session, "task.progress", { taskId: "another" });
    await at("2026-11-16T18:00:00.000Z");
    const t = await build(project);
    expect(t.tasks.find((x) => x.id === id)?.spans).toEqual([
      { from: "2026-11-16T10:00:00.000Z", to: "2026-11-16T10:07:00.000Z", look: "plain" },
    ]);
  });

  it("the money of a task's story adds up to its total, reviews and a broken review included", async () => {
    await at("2026-11-17T08:00:00.000Z");
    const id = await task("Costs");
    await run({ task: id, outcome: "completed", ms: 60_000, cost: 200_000 });
    await at("2026-11-17T08:02:00.000Z");
    await run({ task: id, outcome: "completed", ms: 60_000, cost: 30_000, specialist: "critic" });
    await at("2026-11-17T08:03:00.000Z");
    await review(id, "revise", "No label.");
    await at("2026-11-17T08:04:00.000Z");
    await run({ task: id, outcome: "failed", ms: 60_000, cost: 5_000, specialist: "critic" });
    const t = await build(project);
    const costs = t.entries
      .filter((e) => e.taskId === id && e.costUsdMicro)
      .map((e) => [e.text, e.costUsdMicro]);
    expect(costs).toEqual([
      ['The critic did not finish its review of "Costs"', 5_000],
      ['The critic sent "Costs" back: No label', 30_000],
      ['The coder finished a try of "Costs"', 200_000],
    ]);
    expect(t.tasks.find((x) => x.id === id)?.costUsdMicro).toBe(235_000);
  });

  it("an answer that is a decision is there once, whatever the card asked around it", async () => {
    await at("2026-11-17T09:00:00.000Z");
    const card = await store.humanRequest.insert({
      kind: "decision",
      status: "open",
      project_id: project,
      human_id: human,
      why: "Which colour has the shop? The agent goes on once you answer.",
      steps: [],
      options: ["Green", "Blue"],
      author_agent: alice,
    } as never);
    await store.humanRequest.update(card.id, card.version, {
      status: "answered",
      answer: "Green",
      answered_at: clock.nowIso(),
    } as never);
    await store.decision.insert({
      project_id: project,
      question: "Which colour has the shop?",
      chosen: "Green",
      options: [],
      decided_by: human,
      author_human: human,
    } as never);
    const t = await build(project);
    expect(t.entries.filter((e) => /colour/.test(e.text)).map((e) => e.text)).toEqual([
      "Decided: Which colour has the shop? Green",
    ]);
  });

  it("a change that waits for a yes asks its question; once answered, the change itself tells it", async () => {
    await at("2026-11-17T09:30:00.000Z");
    const card = await store.humanRequest.insert({
      kind: "approval",
      status: "open",
      project_id: project,
      human_id: human,
      why: "the tasks of Went wrong",
      steps: [],
      options: ["Yes", "No"],
      change_card: {
        command: "task.create",
        decision: "needs_yes",
        ask: 'Add "Price list" to Went wrong? It is to: "Show the prices."',
      },
      author_agent: alice,
    } as never);
    const said = async () =>
      (await build(project)).entries
        .filter((e) => /Price list|the tasks of/.test(e.text))
        .map((e) => e.text);
    expect(await said()).toEqual(['Waits for your answer: Add "Price list" to Went wrong?']);
    await store.humanRequest.update(card.id, card.version, {
      status: "answered",
      answer: "Yes",
      answered_at: clock.nowIso(),
    } as never);
    await store.changeLog.record({
      human_id: human,
      agent_id: alice,
      scope: "project",
      project_id: project,
      undo_state: "undoable",
      source: "ui",
      commands: [{ name: "task.create" }],
      sentence: 'Added "Price list" to Went wrong. It runs at your next Start. Undo.',
    } as never);
    // The change stands there once, without what was to come next when it was made.
    expect(await said()).toEqual(['Added "Price list" to Went wrong']);
  });

  it("adding a task, and taking its work out, belong to the task's own story", async () => {
    await at("2026-11-17T10:00:00.000Z");
    const id = await task("Has a start and an end");
    const log = (o: Record<string, unknown>) =>
      store.changeLog.record({
        human_id: human,
        agent_id: alice,
        scope: "project",
        project_id: project,
        undo_state: "irreversible",
        source: "ui",
        ...o,
      } as never);
    await log({
      commands: [{ name: "task.create", params: { title: "Has a start and an end" } }],
      before: {},
      after: { task_id: id },
      sentence: 'Added "Has a start and an end".',
    });
    await log({
      commands: [{ name: "task.take_out", params: { task: id } }],
      sentence: 'The work of "Has a start and an end" is out of the project: #12 was merged.',
    });
    const said = (await build(project)).entries.filter((e) => e.taskId === id).map((e) => e.text);
    expect(said).toEqual(
      expect.arrayContaining([
        'Added "Has a start and an end"',
        'The work of "Has a start and an end" is out of the project: #12 was merged',
      ]),
    );
  });

  it("a planning session says what it drafted; one that finished nothing says why it ended", async () => {
    await at("2026-11-17T11:00:00.000Z");
    const planning = await newSession({
      plan: { intake: true },
      reason: "planned",
      author_human: human,
      status: "completed",
      ended_at: "2026-11-17T11:05:00.000Z",
    });
    const nothing = await newSession({
      plan: { startedBy: { by: "person" } },
      reason: "started",
      author_human: human,
      status: "completed",
      ended_at: "2026-11-17T11:05:00.000Z",
    });
    const t = await build(project);
    const words = (id: string) => t.entries.find((e) => e.id === `session:${id}`)?.text;
    expect(words(planning)).toBeTruthy();
    expect(words(planning)).not.toMatch(/finished no task/);
    expect(words(nothing)).toBe("A session ran and finished no task");
  });

  it("a stage the person closed says so; one the app closed follows its tasks", async () => {
    const byApp = await store.milestone.insert({
      project_id: project,
      name: "Closed by the app",
      success_criteria: [],
      order_index: 2,
      reason: "all its tasks are done",
      author_agent: alice,
      status: "done",
    } as never);
    const stage = await store.milestone.insert({
      project_id: project,
      name: "Closed by hand",
      success_criteria: [],
      order_index: 1,
      reason: "planned",
      author_human: human,
      status: "done",
    } as never);
    const t = await build(project);
    expect(t.stages.find((s) => s.id === stage.id)).toMatchObject({ closed: true, total: 0 });
    expect(t.stages.find((s) => s.id === byApp.id)).toMatchObject({ closed: false });
    expect(t.stages.find((s) => s.id === null)).toMatchObject({ closed: false });
  });
});
