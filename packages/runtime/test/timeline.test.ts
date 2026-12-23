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
      '- 10:00 A session did "Write the guide" and "Write the FAQ" ($0.40 in all)',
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
    expect(planned.map((x) => x.order)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    for (const p of planned) expect(p.spans).toEqual([]);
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
