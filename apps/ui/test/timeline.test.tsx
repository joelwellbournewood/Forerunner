import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import type { ProjectTimelineView } from "../src/api/client.ts";
import { setPersonZone } from "../src/lib/time.ts";
import { dayOf, mapLayout, nowWords, stageWhen, storyOf } from "../src/lib/timeline-map.ts";
import { DependencyGraphSection, layoutGraph } from "../src/pages/project/DependencyGraph.tsx";
import { TASKS } from "./fixtures.ts";
import { createHarness, type Harness, postedCalls, renderApp } from "./helpers.tsx";

/**
 * The Timeline tab (ADR 0129, W3b): the whole project on a map, the story in words, each step's
 * detail one click deeper; the picture the owner was shown on 2026-12-23. Its data comes from the
 * daemon (`packages/runtime/test/timeline.test.ts`, `real-daemon-timeline.test.ts`).
 */

type Task = ProjectTimelineView["tasks"][number];
type Entry = ProjectTimelineView["entries"][number];

const task = (id: string, title: string, stageId: string, o: Partial<Task> = {}): Task => ({
  id,
  title,
  stageId,
  status: "Done",
  look: "done",
  spans: [],
  order: null,
  costUsdMicro: 0,
  ...o,
});
const entry = (id: string, at: string, text: string, o: Partial<Entry> = {}): Entry => ({
  id,
  at,
  dayOnly: false,
  kind: "work",
  look: "done",
  text,
  who: null,
  taskId: null,
  stageId: null,
  sessionId: null,
  costUsdMicro: 0,
  link: null,
  ...o,
});

/** A bookshop's website: one stage done, one under way, one still to come. */
const SHOP: ProjectTimelineView = {
  projectId: "proj_atlas",
  projectName: "Bookshop website",
  now: "2026-12-18T14:24:00.000Z",
  spentUsdMicro: 2_310_000,
  stages: [
    {
      id: "ms_index",
      name: "The books",
      targetDate: null,
      closed: false,
      done: 2,
      total: 2,
      costUsdMicro: 1_420_000,
    },
    {
      id: "ms_search",
      name: "Ordering",
      targetDate: null,
      closed: false,
      done: 0,
      total: 3,
      costUsdMicro: 780_000,
    },
    {
      id: "ms_launch",
      name: "Going online",
      targetDate: "2027-01-15",
      closed: false,
      done: 0,
      total: 1,
      costUsdMicro: 0,
    },
  ],
  tasks: [
    task("list", "Book list from your spreadsheet", "ms_index", {
      costUsdMicro: 780_000,
      spans: [
        { from: "2026-12-07T09:00:00.000Z", to: "2026-12-07T10:00:00.000Z", look: "bad" },
        { from: "2026-12-07T10:10:00.000Z", to: "2026-12-07T11:00:00.000Z", look: "done" },
      ],
    }),
    task("search", "Search box", "ms_index", {
      costUsdMicro: 640_000,
      spans: [{ from: "2026-12-08T09:00:00.000Z", to: "2026-12-08T10:30:00.000Z", look: "done" }],
    }),
    task("mail", "Send orders by email", "ms_search", {
      status: "Needs your answer",
      look: "waiting",
      costUsdMicro: 400_000,
      spans: [
        { from: "2026-12-17T14:00:00.000Z", to: "2026-12-17T15:00:00.000Z", look: "waiting" },
        { from: "2026-12-17T15:00:00.000Z", to: null, look: "waiting" },
      ],
    }),
    task("task_2", "Shopping basket", "ms_search", {
      status: "Being worked on now",
      look: "running",
      costUsdMicro: 380_000,
      spans: [{ from: "2026-12-18T13:36:00.000Z", to: null, look: "running" }],
    }),
    task("post", "Postage costs", "ms_search", { status: "Ready", look: "plain", order: 1 }),
    task("live", "Put the site online", "ms_launch", { status: "Ready", look: "plain", order: 2 }),
  ],
  entries: [
    entry("session:s2", "2026-12-18T13:35:00.000Z", "A session is running", {
      kind: "sessions",
      look: "running",
      sessionId: "s2",
      costUsdMicro: 380_000,
      link: "/sessions/s2",
    }),
    entry(
      "question:q1",
      "2026-12-17T15:00:00.000Z",
      "Waits for your answer: Which email address gets the orders?",
      {
        kind: "questions",
        look: "waiting",
        taskId: "mail",
        link: "/inbox",
      },
    ),
    entry(
      "decision:d1",
      "2026-12-14T16:00:00.000Z",
      "Decided: How do customers pay? On pick-up first",
      {
        kind: "decisions",
        look: "decision",
        who: "you",
      },
    ),
    entry("run:r9", "2026-12-08T10:30:00.000Z", 'The coder finished "Search box"', {
      who: "the coder",
      taskId: "search",
      sessionId: "s1",
      costUsdMicro: 640_000,
    }),
    entry(
      "review:v1",
      "2026-12-07T10:00:00.000Z",
      'The critic sent "Book list from your spreadsheet" back: prices lost their last zero',
      {
        look: "bad",
        who: "the critic",
        taskId: "list",
        sessionId: "s1",
      },
    ),
    entry(
      "session:s1",
      "2026-12-07T09:00:00.000Z",
      'A session did "Book list from your spreadsheet"',
      {
        kind: "sessions",
        look: "plain",
        sessionId: "s1",
        costUsdMicro: 1_420_000,
        link: "/sessions/s1",
      },
    ),
    entry("decision:record:1", "2026-12-07T12:00:00.000Z", "Decided: No paid shop system", {
      kind: "decisions",
      look: "decision",
      dayOnly: true,
    }),
  ],
  wholeSince: null,
};

const open = async (view: ProjectTimelineView = SHOP, at = "timeline"): Promise<Harness> => {
  const harness = createHarness();
  harness.daemon.state.timelines = { proj_atlas: view };
  renderApp(`/projects/proj_atlas/${at}`, harness);
  await screen.findByTestId("timeline-map");
  return harness;
};
const rowOf = (id: string) =>
  screen
    .getAllByTestId(/^timeline-(task|stage)$/)
    .find((r) => r.dataset.taskId === id || r.dataset.stageId === id) as HTMLElement;
const pick = async (user: ReturnType<typeof userEvent.setup>, id: string) =>
  user.click(within(rowOf(id)).getAllByRole("button")[0] as HTMLElement);
const told = () => screen.queryAllByTestId("timeline-entry").map((e) => e.dataset.entryId);

const when = (at: string, dayOnly = false) => ({ at, dayOnly });

afterEach(() => setPersonZone(null));

describe("where things stand on the map", () => {
  it("each day with work has a column of its own; Now ends today and the plan stands right of it", () => {
    setPersonZone("UTC");
    const map = mapLayout(SHOP, "all");
    expect(map.days.map((d) => [d.day, d.label])).toEqual([
      ["2026-12-07", "7 Dec"],
      ["2026-12-08", "8 Dec"],
      ["2026-12-14", "14 Dec"],
      ["2026-12-17", "17 Dec"],
      ["2026-12-18", "Today"],
    ]);
    expect(map.gaps).toBe(true);
    const column = map.now / 5;
    const [failed, passed] = map.bars(SHOP.tasks[0] as Task);
    expect(failed).toMatchObject({ look: "bad" });
    expect(passed).toMatchObject({ look: "done" });
    expect((failed?.left ?? 0) + (failed?.width ?? 0)).toBeLessThan(passed?.left ?? 0);
    expect((passed?.left ?? 0) + (passed?.width ?? 0)).toBeLessThan(column);
    // What goes on now reaches the Now line, and nothing done passes it.
    const running = map.bars(SHOP.tasks[3] as Task)[0];
    expect((running?.left ?? 0) + (running?.width ?? 0)).toBeCloseTo(map.now, 5);
    // Planned work stands right of Now, in its order.
    const planned = SHOP.tasks.slice(4).map((t) => map.bars(t)[0]);
    expect(planned.map((b) => b?.order)).toEqual([1, 2]);
    expect(planned[0]?.left).toBeGreaterThan(map.now);
    expect(planned[1]?.left).toBeGreaterThan(planned[0]?.left ?? 0);
    expect((planned[1]?.left ?? 0) + (planned[1]?.width ?? 0)).toBeLessThanOrEqual(100);
  });

  it("the last 7 days and today leave the older work out; a wait since yesterday starts at the edge", () => {
    setPersonZone("UTC");
    expect(mapLayout(SHOP, "week").days.map((d) => d.day)).toEqual([
      "2026-12-14",
      "2026-12-17",
      "2026-12-18",
    ]);
    const today = mapLayout(SHOP, "day");
    expect(today.days.map((d) => d.day)).toEqual(["2026-12-18"]);
    // One day alone says its hours: its map has no other measure (W7).
    expect(today.days[0]?.label).toMatch(/^Today, \d\d:\d\d to \d\d:\d\d$/);
    expect(today.bars(SHOP.tasks[1] as Task)).toEqual([]);
    const waits = today.bars(SHOP.tasks[2] as Task);
    expect(waits).toHaveLength(1);
    expect(waits[0]).toMatchObject({ left: 0, look: "waiting" });
    expect(today.at(when("2026-12-07T09:00:00.000Z"))).toBeNull();
  });

  it("when nothing goes on, today's work fills its column however long ago it ended", () => {
    setPersonZone("UTC");
    const map = mapLayout(
      {
        ...SHOP,
        entries: [],
        tasks: [
          task("a", "Early", "ms_index", {
            spans: [
              { from: "2026-12-18T01:00:00.000Z", to: "2026-12-18T02:00:00.000Z", look: "done" },
            ],
          }),
        ],
      },
      "all",
    );
    const at = map.at(when("2026-12-18T01:30:00.000Z")) ?? 0;
    expect(at).toBeCloseTo(map.now / 2, 5);
  });

  it("a day is the person's: work after midnight in Zurich stands on the next day", () => {
    setPersonZone("Europe/Zurich");
    expect(dayOf("2026-12-17T23:30:00.000Z")).toBe("2026-12-18");
    setPersonZone("America/New_York");
    expect(dayOf("2026-12-17T23:30:00.000Z")).toBe("2026-12-17");
  });

  it("a project of a hundred days names a few of them, and each keeps its column", () => {
    setPersonZone("UTC");
    const spans = Array.from({ length: 100 }, (_, i) => {
      const from = Date.UTC(2026, 7, 1 + i, 9);
      return {
        from: new Date(from).toISOString(),
        to: new Date(from + 3_600_000).toISOString(),
        look: "done" as const,
      };
    });
    const map = mapLayout(
      { ...SHOP, entries: [], tasks: [task("t", "Long", "a", { spans })] },
      "all",
    );
    expect(map.days).toHaveLength(100);
    expect(map.days.filter((d) => d.label).length).toBeLessThanOrEqual(7);
    expect(map.days.at(-1)?.label).not.toBeNull();
    expect(map.gaps).toBe(false);
    // No plan is left: the days have the whole width but for the Now line's room.
    expect(map.planned).toBe(0);
    expect(map.now).toBeGreaterThan(90);
  });

  it("a record of a day stands in the middle of it and takes no room from the day's work", () => {
    setPersonZone("Europe/Zurich");
    const work = task("a", "Early", "ms_index", {
      spans: [{ from: "2026-12-16T13:00:00.000Z", to: "2026-12-16T14:00:00.000Z", look: "done" }],
    });
    const record = entry("d", "2026-12-15T23:00:00.000Z", "Decided: X", {
      kind: "decisions",
      look: "decision",
      dayOnly: true,
    });
    const alone = mapLayout({ ...SHOP, tasks: [work], entries: [] }, "all");
    const both = mapLayout({ ...SHOP, tasks: [work], entries: [record] }, "all");
    expect(both.bars(work)).toEqual(alone.bars(work));
    // The mark stands in the middle of that day.
    expect(both.days.map((d) => d.day)).toEqual(["2026-12-16"]);
    expect(both.at(record)).toBeCloseTo(both.now / 2, 5);
    // A day that has only the record is a column of its own.
    const only = mapLayout(
      { ...SHOP, tasks: [work], entries: [{ ...record, at: "2026-12-09T23:00:00.000Z" }] },
      "all",
    );
    expect(only.days.map((d) => d.day)).toEqual(["2026-12-10", "2026-12-16"]);
  });

  it("work that was tried and is taken again has its bars and its place in the order", () => {
    setPersonZone("UTC");
    const again = task("a", "Again", "ms_index", {
      order: 1,
      look: "plain",
      spans: [{ from: "2026-12-16T13:00:00.000Z", to: "2026-12-16T14:00:00.000Z", look: "bad" }],
    });
    const map = mapLayout({ ...SHOP, tasks: [again], entries: [] }, "all");
    expect(map.bars(again).map((b) => [b.look, b.order])).toEqual([
      ["bad", null],
      ["planned", 1],
    ]);
  });

  it("a stage says when: its date, since when, from when to when, not started or done", () => {
    setPersonZone("UTC");
    const [books, ordering, online] = SHOP.stages;
    const of = (id: string) => SHOP.tasks.filter((t) => t.stageId === id);
    if (!books || !ordering || !online) throw new Error("fixture");
    expect(stageWhen(books, of("ms_index"), SHOP.now)).toBe("7 Dec to 8 Dec");
    expect(stageWhen(ordering, of("ms_search"), SHOP.now)).toBe("since 17 Dec");
    expect(stageWhen(online, of("ms_launch"), SHOP.now)).toBe("by 15 Jan 2027");
    const none = { ...online, targetDate: null };
    expect(stageWhen(none, of("ms_launch"), SHOP.now)).toBe("not started");
    // Done without a run of its own (by hand, or closed by the person) is not "not started".
    expect(stageWhen({ ...none, done: 1 }, [], SHOP.now)).toBe("done");
    expect(stageWhen({ ...none, done: 1, total: 2 }, [], SHOP.now)).toBe("under way");
    expect(stageWhen({ ...none, closed: true }, of("ms_launch"), SHOP.now)).toBe("done");
    expect(stageWhen({ ...ordering, closed: true }, of("ms_index"), SHOP.now)).toBe(
      "7 Dec to 8 Dec",
    );
  });

  it("a stage's story has its tasks' entries and its own changes, no other stage's", () => {
    const own = entry("change:1", SHOP.now, 'Took the date off the stage "The books"', {
      kind: "changes",
      look: "plain",
      stageId: "ms_index",
    });
    const view = { ...SHOP, entries: [own, ...SHOP.entries] };
    const of = (id: string | null) =>
      storyOf(view, { filter: "all", stage: { id } }).map((e) => e.id);
    expect(of("ms_index")).toEqual(["change:1", "run:r9", "review:v1"]);
    expect(of("ms_search")).toEqual(["question:q1"]);
    expect(of(null)).toEqual([]);
  });

  it("the money is there once: whole sessions for the project, tries for a task", () => {
    expect(storyOf(SHOP, { filter: "money" }).map((e) => e.id)).toEqual([
      "session:s2",
      "session:s1",
    ]);
    expect(storyOf(SHOP, { filter: "money", taskId: "search" }).map((e) => e.id)).toEqual([
      "run:r9",
    ]);
    expect(nowWords(SHOP)).toEqual({
      running: '"Shopping basket" is being worked on.',
      waits: "1 question waits for you.",
    });
  });
});

describe("the Timeline tab", () => {
  it("shows the whole project first: how much is done, what goes on, what waits, its stages and tasks", async () => {
    await open();
    expect(screen.getByTestId("timeline-now")).toHaveTextContent(
      '2 of 6 tasks done, $2.31 spent. Now: "Shopping basket" is being worked on. 1 question waits for you.',
    );
    expect(screen.getByTestId("timeline-waits")).toHaveAttribute("href", "/inbox");
    expect(rowOf("ms_index")).toHaveTextContent("The books2 of 2 done, $1.42, 7 Dec to 8 Dec");
    // A short project is open; each task says its state in the Tasks tab's words.
    expect(rowOf("mail")).toHaveTextContent("Send orders by emailNeeds your answer, $0.40");
    expect(rowOf("post")).toHaveTextContent("Postage costsReady, number 1 in the order");
    expect(
      within(rowOf("list"))
        .getAllByTestId("timeline-bar")
        .map((b) => b.dataset.look),
    ).toEqual(["bad", "done"]);
    expect(screen.getByTestId("timeline-key")).toHaveTextContent("Days without work are left out.");
    // The story in words, newest first, under its days; a record of a day names no time.
    expect(told()).toEqual(SHOP.entries.map((e) => e.id));
    expect(screen.getByText("Today, Friday 18 December")).toBeInTheDocument();
    const record = screen.getAllByTestId("timeline-entry").at(-1) as HTMLElement;
    expect(record).toHaveTextContent("Decided: No paid shop system");
    expect(record).not.toHaveTextContent(/\d\d:\d\d/);
    expect(screen.getAllByTestId("timeline-entry")[0]).toHaveTextContent("$0.38 in all");
  });

  it("the Plan tab's old address leads here", async () => {
    await open(SHOP, "plan");
    expect(screen.getByTestId("tab-timeline")).toHaveAttribute("aria-current", "page");
    expect(screen.queryByTestId("tab-plan")).not.toBeInTheDocument();
  });

  it("a task chosen on the map: its story alone, what can be done with it, and the way back", async () => {
    const user = userEvent.setup();
    await open();
    await pick(user, "mail");
    expect(screen.getByRole("heading", { name: "Send orders by email" })).toBeInTheDocument();
    expect(told()).toEqual(["question:q1"]);
    expect(screen.getByTestId("timeline-answer")).toHaveAttribute("href", "/inbox");
    expect(screen.getByTestId("timeline-open-task")).toHaveAttribute(
      "href",
      "/projects/proj_atlas/tasks?task=mail",
    );
    await user.click(screen.getByTestId("timeline-all"));
    expect(told()).toHaveLength(SHOP.entries.length);
    // Work to come has no date, and says so.
    await pick(user, "post");
    expect(screen.getByTestId("timeline-none")).toHaveTextContent(
      "Not started. It is number 1 in the order. It has no date, because none was set for it.",
    );
    expect(screen.queryByTestId("timeline-answer")).not.toBeInTheDocument();
  });

  it("two tasks planned to run together say so (ADR 0136)", async () => {
    const user = userEvent.setup();
    const tasks = SHOP.tasks.map((t) => (t.id === "live" ? { ...t, order: 1 } : t));
    await open({ ...SHOP, tasks });
    await pick(user, "post");
    expect(screen.getByTestId("timeline-none")).toHaveTextContent(
      'It is number 1 in the order, at the same time as "Put the site online".',
    );
  });

  it("Ask about this opens Chat with the task named, and keeps a half-written line", async () => {
    const user = userEvent.setup();
    const harness = await open();
    harness.store.dispatch({
      type: "conversation",
      key: "proj_atlas",
      update: (c) => ({ ...c, draft: "why two tries?" }),
    });
    await pick(user, "list");
    await user.click(screen.getByTestId("timeline-ask"));
    expect(await screen.findByTestId("chat-input")).toHaveValue(
      'About "Book list from your spreadsheet": why two tries?',
    );
  });

  it("Ask about another task names that one alone, and keeps the line", async () => {
    const user = userEvent.setup();
    const harness = await open();
    harness.store.dispatch({
      type: "conversation",
      key: "proj_atlas",
      update: (c) => ({ ...c, draft: 'About "Search box": why two tries?' }),
    });
    await pick(user, "list");
    await user.click(screen.getByTestId("timeline-ask"));
    expect(await screen.findByTestId("chat-input")).toHaveValue(
      'About "Book list from your spreadsheet": why two tries?',
    );
  });

  it("a mark on the map leads to what it stands for, however old it is", async () => {
    const user = userEvent.setup();
    const many = Array.from({ length: 80 }, (_, i) =>
      entry(`change:${i}`, new Date(Date.parse(SHOP.now) - i * 60_000).toISOString(), `C ${i}`, {
        kind: "changes",
        look: "plain",
      }),
    );
    await open({ ...SHOP, entries: [...many, ...SHOP.entries] });
    await pick(user, "mail");
    expect(told()).not.toContain("decision:d1");
    await user.click(screen.getByTitle("Decided: How do customers pay? On pick-up first"));
    expect(told()).toContain("decision:d1");
    expect(screen.getByRole("heading", { name: /The story so far/ })).toBeInTheDocument();
    // The marks are pictures of entries the story has: no stops for the keyboard.
    expect(screen.queryByRole("button", { name: /^Decided/ })).not.toBeInTheDocument();
  });

  it("Take this work out asks first and says what happened, as on the Tasks tab", async () => {
    const user = userEvent.setup();
    const harness = await open({
      ...SHOP,
      tasks: SHOP.tasks.map((t) => (t.id === "list" ? { ...t, id: "task_1" } : t)),
    });
    const row = harness.daemon.state.tasks.find((t) => t.id === "task_1");
    if (!row) throw new Error("fixture");
    // Not merged yet: nothing to take out.
    await pick(user, "task_1");
    expect(screen.queryByTestId("timeline-take-out")).not.toBeInTheDocument();
    const read = harness.client.tasks;
    harness.client.tasks = async (...args) =>
      (await read(...args)).map((t) =>
        t.id === "task_1"
          ? ({
              ...t,
              display: {
                key: "done",
                label: "Merged",
                takeOut: { state: "offered", number: null, url: null },
              },
            } as never)
          : t,
      );
    harness.client.takeOutLook = async () =>
      ({
        result: "whole",
        sentence: "Its changes come out by a pull request that you merge.",
        builtOn: [],
      }) as never;
    harness.client.takeOutTask = async () =>
      ({ state: "opened", sentence: "Opened #9 to take it out.", number: 9, url: null }) as never;
    const card = harness.store.getState().projects.find((p) => p.id === "proj_atlas");
    if (!card) throw new Error("fixture");
    harness.store.dispatch({ type: "project.upsert", project: { ...card, goal: "Sell books" } });
    await user.click(await screen.findByTestId("timeline-take-out"));
    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent("Its changes come out by a pull request that you merge.");
    await user.click(within(dialog).getByTestId("confirm-take-out"));
    expect(await screen.findByTestId("timeline-said")).toHaveTextContent(
      "Opened #9 to take it out.",
    );
  });

  it("shows one kind at a time: decisions with what waits, problems, money", async () => {
    const user = userEvent.setup();
    await open();
    const show = screen.getByTestId("timeline-filter");
    await user.click(within(show).getByLabelText("Decisions"));
    expect(told()).toEqual(["question:q1", "decision:d1", "decision:record:1"]);
    await user.click(within(show).getByLabelText("Problems"));
    expect(told()).toEqual(["review:v1"]);
    await user.click(within(show).getByLabelText("Money"));
    expect(told()).toEqual(["session:s2", "session:s1"]);
  });

  it("a try opens to the files it changed and its report, read when it is opened", async () => {
    const user = userEvent.setup();
    const harness = await open({
      ...SHOP,
      entries: [
        entry(
          "run:run_1",
          "2026-12-08T10:30:00.000Z",
          'The coder finished "Index the documentation pages"',
          {
            taskId: "task_1",
            sessionId: "sess_1",
          },
        ),
      ],
    });
    const read = harness.client.task;
    let reads = 0;
    harness.client.task = async (id, signal) => {
      reads++;
      const view = await read(id, signal);
      return {
        ...view,
        runs: [
          {
            id: "run_1",
            kind: "work" as const,
            specialist: "coder",
            startedAt: "2026-12-08T09:00:00.000Z",
            durationMs: 1000,
            cost: { usdMicro: 640_000, display: "$0.64" } as never,
            outcome: "Finished",
            report: "Added the index.",
            files: Array.from({ length: 14 }, (_, i) => `page-${i + 1}.html`),
          },
        ],
      };
    };
    expect(reads).toBe(0);
    await user.click(screen.getByRole("button", { name: /The coder finished/ }));
    const detail = await screen.findByTestId("timeline-detail");
    await waitFor(() => expect(detail).toHaveTextContent("Files changed"));
    expect(detail).toHaveTextContent("page-1.html, page-2.html");
    expect(detail).toHaveTextContent("page-12.html and 2 more");
    expect(detail).toHaveTextContent("Added the index.");
    expect(within(detail).getByText("Open the session")).toHaveAttribute(
      "href",
      "/sessions/sess_1",
    );
    expect(reads).toBe(1);
  });

  it("a try without a list of files says why, and never that it changed none", async () => {
    const user = userEvent.setup();
    const words: Record<string, string> = {
      Finished: "Files changedNone",
      Running: "Files changedIt says so when it ends",
      "Stopped at its budget": "Files changedNot known: it ended before it said which",
    };
    const harness = await open({
      ...SHOP,
      entries: Object.keys(words).map((outcome, i) =>
        entry(`run:r${i}`, `2026-12-08T10:3${i}:00.000Z`, `Try ${outcome}`, { taskId: "task_1" }),
      ),
    });
    const read = harness.client.task;
    harness.client.task = async (id, signal) => ({
      ...(await read(id, signal)),
      runs: Object.keys(words).map((outcome, i) => ({
        id: `r${i}`,
        kind: "work" as const,
        specialist: "coder",
        startedAt: "2026-12-08T09:00:00.000Z",
        durationMs: null,
        cost: { usdMicro: 0, display: "$0.00" } as never,
        outcome,
        report: null,
        files: [],
      })),
    });
    for (const [outcome, said] of Object.entries(words)) {
      const button = screen.getByRole("button", { name: new RegExp(`Try ${outcome}`) });
      await user.click(button);
      await waitFor(() => expect(screen.getByTestId("timeline-detail")).toHaveTextContent(said));
      await user.click(button);
    }
  });

  it("a review opens to all it found, an earlier one too, and is read again when it changes", async () => {
    const user = userEvent.setup();
    const review = (text: string) =>
      entry("review:v1", "2026-12-08T10:30:00.000Z", text, { taskId: "task_1", look: "bad" });
    const at = (text: string) => ({ ...SHOP, entries: [review(text)] });
    const harness = await open(at('The critic sent "List" back: No label (and 1 more)'));
    const points = [{ description: "No label.", requiredAction: "Add one." }];
    let reads = 0;
    harness.client.taskReviews = async () => {
      reads++;
      return {
        reviews: [
          { id: "v2", summary: "Fine now.", findings: [] },
          { id: "v1", summary: "Two points.", findings: [...points] },
        ],
      } as never;
    };
    await user.click(screen.getByRole("button", { name: /The critic sent/ }));
    const detail = await screen.findByTestId("timeline-detail");
    await waitFor(() => expect(detail).toHaveTextContent("Two points."));
    expect(detail).toHaveTextContent("No label.");
    expect(detail).toHaveTextContent("To fix: Add one.");
    expect(detail).not.toHaveTextContent("Fine now.");
    expect(reads).toBe(1);
    points.push({ description: "Too small.", requiredAction: "Too small." });
    harness.daemon.state.timelines = {
      proj_atlas: at('The critic sent "List" back: No label (and 2 more)'),
    };
    const card = harness.store.getState().projects.find((p) => p.id === "proj_atlas");
    if (!card) throw new Error("fixture");
    harness.store.dispatch({ type: "project.upsert", project: { ...card, goal: "Sell books" } });
    await waitFor(() => expect(detail).toHaveTextContent("Too small."));
    expect(detail).not.toHaveTextContent("To fix: Too small.");
  });

  it("the row's own button is the keyboard's way: Enter chooses, again shows the whole project", async () => {
    const user = userEvent.setup();
    await open();
    const button = within(rowOf("search")).getAllByRole("button")[0] as HTMLElement;
    button.focus();
    await user.keyboard("{Enter}");
    expect(button).toHaveAttribute("aria-pressed", "true");
    expect(told()).toEqual(["run:r9"]);
    await user.keyboard("{Enter}");
    expect(told()).toHaveLength(SHOP.entries.length);
    // The bars are pictures of what the button's words say: no second stop for the keyboard.
    expect(within(rowOf("search")).getAllByRole("button")).toHaveLength(1);
  });

  it("hundreds of entries: the newest 60, and older ones as asked", async () => {
    const user = userEvent.setup();
    const many = Array.from({ length: 150 }, (_, i) =>
      entry(
        `change:${i}`,
        new Date(Date.parse(SHOP.now) - i * 3_600_000).toISOString(),
        `Change ${i}`,
        {
          kind: "changes",
          look: "plain",
        },
      ),
    );
    await open({ ...SHOP, entries: many });
    expect(told()).toHaveLength(60);
    await user.click(screen.getByRole("button", { name: "Show older (90 more)" }));
    expect(told()).toHaveLength(120);
    await user.click(screen.getByRole("button", { name: "Show older (30 more)" }));
    expect(told()).toHaveLength(150);
    expect(screen.queryByTestId("timeline-older")).not.toBeInTheDocument();
  });

  it("a big project opens where something goes on or comes next; the rest is one press away", async () => {
    const user = userEvent.setup();
    const done = Array.from({ length: 20 }, (_, i) => task(`old${i}`, `Old ${i}`, "ms_index"));
    await open({ ...SHOP, tasks: [...done, ...SHOP.tasks.slice(2)] });
    expect(rowOf("task_2")).toBeInTheDocument();
    expect(rowOf("old3")).toBeUndefined();
    await pick(user, "ms_index");
    expect(rowOf("old3")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "The books" })).toBeInTheDocument();
    await pick(user, "ms_index");
    expect(rowOf("old3")).toBeUndefined();
    expect(screen.getByRole("heading", { name: /The story so far/ })).toBeInTheDocument();
  });

  it("a big project that is done opens where the newest work was", async () => {
    const done = Array.from({ length: 20 }, (_, i) =>
      task(`old${i}`, `Old ${i}`, i < 15 ? "ms_index" : "ms_search"),
    );
    await open({
      ...SHOP,
      tasks: done,
      entries: [entry("done:old17", SHOP.now, '"Old 17" is done', { taskId: "old17" })],
    });
    expect(rowOf("old17")).toBeInTheDocument();
    expect(rowOf("old3")).toBeUndefined();
  });

  it("a project with nothing in it yet says what will stand here", async () => {
    const harness = createHarness();
    harness.daemon.state.timelines = {
      proj_atlas: { ...SHOP, stages: [], tasks: [], entries: [], spentUsdMicro: 0 },
    };
    renderApp("/projects/proj_atlas/timeline", harness);
    expect(await screen.findByTestId("timeline-empty")).toHaveTextContent(
      "Nothing here yet. The plan and everything that happens in this project will stand here.",
    );
  });

  it("a service without the timeline says so", async () => {
    renderApp(
      "/projects/proj_atlas/timeline",
      createHarness({ missingRoutes: ["/projects/proj_atlas/timeline"] }),
    );
    expect(await screen.findByTestId("route-missing")).toHaveAttribute("data-route", "timeline");
  });

  it("follows the project: a change on another screen is there without a reload", async () => {
    const harness = await open();
    harness.daemon.state.timelines = {
      proj_atlas: {
        ...SHOP,
        entries: [entry("change:new", SHOP.now, "Renamed the project"), ...SHOP.entries],
      },
    };
    const card = harness.store.getState().projects.find((p) => p.id === "proj_atlas");
    if (!card) throw new Error("fixture");
    harness.store.dispatch({ type: "project.upsert", project: { ...card, goal: "Sell books" } });
    await waitFor(() => expect(told()[0]).toBe("change:new"));
  });
});

describe("a stage of the plan (spec B.5)", () => {
  const change = async (user: ReturnType<typeof userEvent.setup>, id: string) => {
    await pick(user, id);
    await user.click(await screen.findByTestId("edit-milestone"));
    return screen.findByTestId("milestone-dialog");
  };

  it("says what it is for and why it last changed; a change posts the version and the reason", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    renderApp("/projects/proj_atlas/timeline", harness);
    await screen.findByTestId("timeline-map");
    // The work of no stage is no row of the plan: nothing to change there.
    await pick(user, "none");
    expect(screen.queryByTestId("edit-milestone")).not.toBeInTheDocument();
    await pick(user, "ms_index");
    expect(await screen.findByTestId("milestone-reason")).toHaveTextContent(
      "Last change: every page indexed, closed after the review",
    );
    const dialog = await change(user, "ms_search");
    expect(screen.queryByTestId("milestone-reason")).not.toBeInTheDocument();
    expect(within(dialog).getByTestId("milestone-name")).toHaveValue("Search works");
    expect(within(dialog).getByTestId("milestone-target-date")).toHaveValue("2026-11-05");
    expect(within(dialog).getByTestId("milestone-status")).toHaveValue("active");
    // The reason is optional (U-010): Save is offered before one is typed.
    expect(within(dialog).getByTestId("confirm-milestone")).toBeEnabled();
    await user.selectOptions(within(dialog).getByTestId("milestone-status"), "done");
    await user.clear(within(dialog).getByTestId("milestone-target-date"));
    await user.type(within(dialog).getByTestId("milestone-target-date"), "2026-10-28");
    await user.type(
      within(dialog).getByTestId("milestone-criteria"),
      "{enter}Search results carry the page title",
    );
    await user.type(within(dialog).getByTestId("milestone-change-reason"), "a week early");
    await user.click(within(dialog).getByTestId("confirm-milestone"));
    await waitFor(() => expect(postedCalls(harness, "/milestones/ms_search")).toHaveLength(1));
    expect(postedCalls(harness, "/milestones/ms_search")[0]?.body).toEqual({
      version: 1,
      reason: "a week early",
      name: "Search works",
      successCriteria: [
        "Header search returns results under 200 ms",
        "Search results carry the page title",
      ],
      targetDate: "2026-10-28",
      status: "done",
    });
    await waitFor(() => expect(screen.queryByTestId("milestone-dialog")).not.toBeInTheDocument());
    // The map and the fields show it.
    await waitFor(() => expect(rowOf("ms_search")).toHaveTextContent(/by 28 Oct( |$)/));
    expect(await screen.findByTestId("milestone-reason")).toHaveTextContent("a week early");
    expect(screen.getByTestId("timeline-stage-fields")).toHaveTextContent(
      "Search results carry the page title",
    );
  });

  it("a change without a reason is sent with the app's own (U-010)", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    renderApp("/projects/proj_atlas/timeline", harness);
    await screen.findByTestId("timeline-map");
    const dialog = await change(user, "ms_search");
    await user.selectOptions(within(dialog).getByTestId("milestone-status"), "done");
    await user.click(within(dialog).getByTestId("confirm-milestone"));
    await waitFor(() => expect(postedCalls(harness, "/milestones/ms_search")).toHaveLength(1));
    expect(postedCalls(harness, "/milestones/ms_search")[0]?.body).toMatchObject({
      reason: "Stage changed in the app",
      status: "done",
    });
  });

  it("a stage taken off the plan stands below it, with the way to put it back", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    renderApp("/projects/proj_atlas/timeline", harness);
    await screen.findByTestId("timeline-map");
    expect(screen.queryByTestId("timeline-off-plan")).not.toBeInTheDocument();
    const dialog = await change(user, "ms_launch");
    await user.selectOptions(within(dialog).getByTestId("milestone-status"), "Off the plan");
    await user.type(within(dialog).getByTestId("milestone-change-reason"), "not this year");
    await user.click(within(dialog).getByTestId("confirm-milestone"));
    const off = await screen.findByTestId("timeline-off-plan");
    expect(rowOf("ms_launch")).toBeUndefined();
    expect(off).toHaveTextContent("not this year");
    await user.click(within(off).getByTestId("edit-milestone"));
    const again = await screen.findByTestId("milestone-dialog");
    await user.selectOptions(within(again).getByTestId("milestone-status"), "Going on");
    await user.click(within(again).getByTestId("confirm-milestone"));
    await waitFor(() => expect(rowOf("ms_launch")).toBeInTheDocument());
    expect(screen.queryByTestId("timeline-off-plan")).not.toBeInTheDocument();
  });

  it("a change the daemon refuses keeps the dialog open with the reason", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    renderApp("/projects/proj_atlas/timeline", harness);
    await screen.findByTestId("timeline-map");
    const dialog = await change(user, "ms_launch");
    // Another device moved the row: the version the page holds is stale.
    const row = harness.daemon.state.milestones.find((m) => m.id === "ms_launch");
    if (!row) throw new Error("fixture");
    row.version += 1;
    await user.type(within(dialog).getByTestId("milestone-change-reason"), "pulling the date in");
    await user.click(within(dialog).getByTestId("confirm-milestone"));
    await waitFor(() => expect(postedCalls(harness, "/milestones/ms_launch")).toHaveLength(1));
    expect(await within(dialog).findByText(/changed since you loaded it/)).toBeInTheDocument();
    expect(screen.getByTestId("milestone-dialog")).toBeInTheDocument();
  });
});

describe("what waits for what", () => {
  it("lays tasks out in dependency layers and drops edges to unknown tasks", () => {
    const { nodes, edges } = layoutGraph(TASKS.slice(0, 3));
    expect(nodes.map((n) => [n.id, n.layer, n.row])).toEqual([
      ["task_1", 0, 0],
      ["task_2", 1, 0],
      ["task_3", 0, 1],
    ]);
    expect(edges).toEqual([{ from: "task_1", to: "task_2" }]);
    const cyclic = layoutGraph([
      { ...(TASKS[0] as (typeof TASKS)[number]), id: "a", dependsOn: ["b"] },
      { ...(TASKS[0] as (typeof TASKS)[number]), id: "b", dependsOn: ["a", "zzz"] },
    ]);
    // The cycle a -> b -> a is cut where a repeats: b sits after a, a after b.
    expect(cyclic.nodes.map((n) => n.layer)).toEqual([2, 1]);
    expect(cyclic.edges).toHaveLength(2);
  });

  it("draws them, one line for each wait, and says them in words with no raw state", () => {
    render(<DependencyGraphSection tasks={TASKS.slice(0, 3)} />);
    const graph = screen.getByTestId("dependency-graph");
    expect(within(graph).getAllByTestId("graph-node")).toHaveLength(3);
    const edge = within(graph).getByTestId("graph-edge");
    expect(edge).toHaveAttribute("data-from", "task_1");
    expect(edge).toHaveAttribute("data-to", "task_2");
    expect(graph).not.toHaveTextContent(/in_review|needs_human/);
    expect(screen.getByTestId("dependency-list")).toHaveTextContent(
      '"Add the search box to the header" waits for "Index the documentation pages"',
    );
  });
});
