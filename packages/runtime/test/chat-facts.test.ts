import { SimulatedClock } from "@forerunner/platform";
import { openStore, type StateStore } from "@forerunner/state";
import { describe, expect, it } from "vitest";
import type { ToolExecutionContext } from "../src/agent/tools.ts";
import {
  factDay,
  filesBlock,
  quotesOthersWords,
  stateCounts,
  statusWords,
  tasksBlock,
  todayLine,
  withoutQuotedStatus,
} from "../src/conversation/project-facts.ts";
import { readTools } from "../src/conversation/read-tools.ts";
import { scopeOf } from "../src/conversation/scope.ts";

/** Two humans on one store, each with a principal agent and projects of their own. */
async function twoHumans() {
  const clock = new SimulatedClock("2026-11-09T09:00:00Z");
  const store = await openStore({ url: "sqlite::memory:", clock });
  const robin = (await store.human.insert({ name: "Robin", email: "robin@example.test" })).id;
  const mara = (await store.human.insert({ name: "Mara", email: "mara@example.test" })).id;
  const agent = async (name: string, owner: string) =>
    (await store.agent.insert({ name, owner_human_id: owner, kind: "principal" })).id;
  const alice = await agent("Alice", robin);
  const bob = await agent("Bob", mara);
  const project = async (name: string, settings: Record<string, unknown>) =>
    (
      await store.project.insert({
        name,
        goal: `${name} goal`,
        settings: settings as never,
        summary_cache: {
          last_session: { summary: `${name}: the last session wrote the secret page.` },
        },
      })
    ).id;
  const quote = await project("Quote Page", { members: [alice] });
  const shopFront = await project("Shop Front", { members: [alice] });
  const marasShop = await project("Mara's Garden", { members: [bob] });
  const shopBack = await project("Shop Back", { members: [bob] });
  const shared = await project("Shared Site", { members: [bob], shared_with: [robin] });
  for (const [p, title] of [
    [quote, "Style the page"],
    [marasShop, "Secret plan"],
    [shared, "Write the shared page"],
  ] as const)
    await store.task.insert({ project_id: p, title, outcome: `${title}.` });
  return { store, robin, mara, quote, shopFront, marasShop, shopBack, shared };
}

const toolCtx = { signal: new AbortController().signal } as unknown as ToolExecutionContext;

async function call(
  store: StateStore,
  deps: { humanId: string; projectId: string },
  name: string,
  input: Record<string, unknown>,
) {
  const tool = readTools({ store, ...deps }).find((t) => t.name === name);
  return (await tool?.execute(input as never, toolCtx)) ?? { content: "", isError: true };
}

describe("d1109-chat-guard, run C: chat reads only this person's records (CG-6, D3-17)", () => {
  it("scopeOf names the person's own projects and those shared with them, never another person's", async () => {
    const w = await twoHumans();
    const names = (await scopeOf(w.store, w.robin)).map((p) => p.name).sort();
    expect(names).toEqual(["Quote Page", "Shared Site", "Shop Front"]);
    const maras = (await scopeOf(w.store, w.mara)).map((p) => p.name).sort();
    expect(maras).toEqual(["Mara's Garden", "Shared Site", "Shop Back"]);
    await w.store.close();
  });

  it("tasks_list, task_get and session_last never read or name another person's project: it is 'No project is called ...'", async () => {
    const w = await twoHumans();
    const deps = { humanId: w.robin, projectId: w.quote };
    // At 7d6b34a projectOf found a project by name among every project on the store.
    for (const [name, input] of [
      ["tasks_list", { project: "Mara's Garden" }],
      ["task_get", { task: "Secret plan", project: "Mara's Garden" }],
      ["session_last", { project: "Mara's Garden" }],
      ["files_list", { project: "Mara's Garden" }],
    ] as const) {
      const r = await call(w.store, deps, name, input);
      expect(r.isError, name).toBe(true);
      expect(r.content, name).toBe(`No project is called "Mara's Garden".`);
    }
    // "Shop" is the person's own "Shop Front" only: Mara's "Shop Back" is never named.
    const shop = await call(w.store, deps, "tasks_list", { project: "Shop" });
    expect(shop.content).toContain("# Tasks of Shop Front");
    expect(shop.content).not.toContain("Shop Back");
    // A project shared with the person is theirs to read.
    const sharedTask = await call(w.store, deps, "task_get", {
      task: "Write the shared page",
      project: "Shared Site",
    });
    expect(sharedTask.isError).toBeFalsy();
    expect(sharedTask.content).toContain('Task "Write the shared page" of Shared Site');
    await w.store.close();
  });
});

describe("d1109-chat-guard, run C: the person's own day and time in the facts (CG-5, D3-6)", () => {
  it("says the weekday, the date and the time where the person is, with the zone", () => {
    expect(todayLine("Europe/Zurich", Date.parse("2026-11-09T22:30:00Z"))).toBe(
      "Monday 9 November 2026, 23:30 (Europe/Zurich)",
    );
    // At 7d6b34a the facts had only "now: 2026-11-09T22:30:00.000Z": in UTC it was still 22:30,
    // and "yesterday" or "on Monday" were the UTC's days.
    expect(todayLine("Pacific/Auckland", Date.parse("2026-11-09T22:30:00Z"))).toBe(
      "Tuesday 10 November 2026, 11:30 (Pacific/Auckland)",
    );
  });

  it("follows the clock change in the week of 26 October (summer time ends on the 25th)", () => {
    // 00:30 summer time (UTC+2) on Sunday 25 October, then 23:30 winter time (UTC+1) that night.
    expect(todayLine("Europe/Zurich", Date.parse("2026-10-24T22:30:00Z"))).toBe(
      "Sunday 25 October 2026, 00:30 (Europe/Zurich)",
    );
    expect(todayLine("Europe/Zurich", Date.parse("2026-10-25T22:30:00Z"))).toBe(
      "Sunday 25 October 2026, 23:30 (Europe/Zurich)",
    );
    expect(todayLine("Europe/Zurich", Date.parse("2026-10-26T10:00:00Z"))).toBe(
      "Monday 26 October 2026, 11:00 (Europe/Zurich)",
    );
  });

  it("a zone the platform does not know is read as UTC and says so", () => {
    expect(todayLine("Mars/Olympus", Date.parse("2026-11-09T22:30:00Z"))).toBe(
      "Monday 9 November 2026, 22:30 (UTC)",
    );
    expect(todayLine("", Date.parse("2026-11-09T22:30:00Z"))).toBe(
      "Monday 9 November 2026, 22:30 (UTC)",
    );
  });
});

/**
 * d1109-chat-guard, run C: the facts a chat turn is given, as units (ADR 0114). The composed
 * cases are in chat-guard.test.ts.
 */
describe("d1109-chat-guard, run C: # Your files from the app's merge records (CG-4, D3-8)", () => {
  it("names the repository and this computer's copy, then the merges that wait with their record's sentence, the ones going on, the merged, the closed and those without a record; never 'merges it on GitHub'", () => {
    const block = filesBlock("/home/robin/app", {
      fullName: "alice/app",
      waiting: [
        {
          title: "Style the page",
          url: "https://github.com/alice/app/pull/4",
          sentence: "#4 waits for you to merge it: press Merge on the Overview.",
        },
      ],
      merging: [
        {
          title: "Add the script",
          url: "https://github.com/alice/app/pull/5",
          sentence: "#5 merges when its checks pass.",
        },
      ],
      merged: [{ title: "Write the README", url: "https://github.com/alice/app/pull/3" }],
      closed: [{ title: "Old try", url: "https://github.com/alice/app/pull/2" }],
      unknown: [{ title: "First page", url: "https://github.com/alice/app/pull/1" }],
    });
    expect(block).toBe(
      [
        "# Your files",
        "The repository: alice/app. Each task's work is a pull request there; it is on the default branch once it is merged.",
        "This computer's copy of the default branch: /home/robin/app",
        'Waiting for your Merge: "Style the page": #4 waits for you to merge it: press Merge on the Overview.',
        'Merging by itself: "Add the script": #5 merges when its checks pass.',
        'Merged: "Write the README" https://github.com/alice/app/pull/3',
        'Closed without merging: "Old try" https://github.com/alice/app/pull/2',
        'Pull requests of finished tasks: "First page" https://github.com/alice/app/pull/1',
      ].join("\n"),
    );
    expect(block).not.toContain("merges it on GitHub");
  });

  // Review of d1109-chat-guard: the merges going on by themselves were cut at ten with no word
  // that more exist, while the waiting ones said "And N more".
  it("past ten, the waiting and the going-on merges each say how many more there are", () => {
    const many = (n: number, sentence: string) =>
      Array.from({ length: n }, (_, i) => ({
        title: `Task ${i + 1}`,
        url: `https://github.com/alice/app/pull/${i + 1}`,
        sentence,
      }));
    const block = filesBlock(null, {
      fullName: "alice/app",
      waiting: many(12, "waits for your Merge."),
      merging: many(13, "merges when its checks pass."),
      merged: [],
      closed: [],
      unknown: [],
    });
    expect(block).toContain("And 2 more waiting for your Merge.");
    expect(block).toContain("And 3 more merging by themselves.");
    expect(block.match(/^Merging by itself:/gm)).toHaveLength(10);
  });

  it("a folder project names its folder only", () => {
    expect(filesBlock("/home/robin/notes", null)).toBe(
      "# Your files\nThe project's folder: /home/robin/notes",
    );
  });
});

/**
 * l4-selftasks-carried (L4b-left-4; d1109-chat-guard, ADR 0114): the agent's suggested changes
 * to the tasks quote what a run's report or a review said (the lines "For the task list:", the
 * new tasks' titles from the check's reply), so a chat turn that lists the card in full reads
 * every change back first, as it does for a specialist's questions.
 */
describe("l4-selftasks-carried, run L4: a task_proposal card quotes words Forerunner did not write (L4b-left-4)", () => {
  it("counts the suggestion card; a card in Forerunner's own words still does not count", () => {
    expect(
      quotesOthersWords({
        change_card: {
          key: "task_proposal",
          project_id: "p1",
          quotes: ['"nothing checks the finished work end to end."'],
          reasons: ["The report says nothing checks it."],
        },
        steps: ['Add "Check the finished work"'],
      } as never),
    ).toBe(true);
    expect(
      quotesOthersWords({ change_card: { key: "task:budget_stop" }, steps: [] } as never),
    ).toBe(false);
  });
});

describe("live-early: the facts' days, counts and status words (W8j-lce-factdates, -readycount, -quotedstatus)", () => {
  it("factDay names the day in the person's zone; an unknown zone reads as UTC; a bad time is empty", () => {
    // 23:30 UTC on 5 Nov is already 6 Nov in Zurich.
    expect(factDay("2026-11-05T23:30:00.000Z", "Europe/Zurich")).toBe("6 Nov");
    expect(factDay("2026-11-05T23:30:00.000Z", "UTC")).toBe("5 Nov");
    expect(factDay("2026-11-05T23:30:00.000Z", "Mars/Olympus")).toBe("5 Nov");
    expect(factDay("not a time", "Europe/Zurich")).toBe("");
    expect(factDay(null)).toBe("");
  });
  it("stateCounts groups as the Tasks tab does, in its filter order, what waits for the person first among the done", () => {
    expect(
      stateCounts([
        { key: "done", label: "Done" },
        { key: "ready", label: "Ready" },
        { key: "done", label: "Merged" },
        { key: "failed", label: "Failed: the file was empty" },
        { key: "done", label: "Accepted · waiting for you to merge" },
        { key: "ready", label: "Ready" },
        { key: "cancelled", label: "Cancelled" },
      ]),
    ).toBe("2 ready to run, 1 failed, 1 waiting for you to merge, 1 merged, 1 done, 1 cancelled");
  });
  it("statusWords says a badge as a status; withoutQuotedStatus unquotes a status word unless a task has it as its title", () => {
    expect(statusWords("Accepted · waiting for you to merge")).toBe(
      "accepted, waiting for you to merge",
    );
    expect(withoutQuotedStatus('The "Accepted" FAQ task waits; "Ready" ones run next.', [])).toBe(
      "The accepted FAQ task waits; ready ones run next.",
    );
    expect(withoutQuotedStatus('"Done" is the task that tidies up.', ["Done"])).toBe(
      '"Done" is the task that tidies up.',
    );
  });
  // fixup-live-early (review B3): the day was the row's last change (`updated_at`), so a rename,
  // a wait set in the drawer or any later write moved "failed 27 Oct" to the day of that write.
  it("tasksBlock: each day is when the task reached its status, from the session's result or the move in Changes, never the row's last change; a move out since, or no record, says no day", async () => {
    const clock = new SimulatedClock("2026-10-20T09:00:00Z");
    const store = await openStore({ url: "sqlite::memory:", clock });
    try {
      const human = (await store.human.insert({ name: "Robin", email: "robin@example.test" })).id;
      const agent = (
        await store.agent.insert({ name: "Alice", owner_human_id: human, kind: "principal" })
      ).id;
      const project = (
        await store.project.insert({
          name: "Quote Page",
          goal: "Quote Page goal",
          settings: { members: [agent] } as never,
        })
      ).id;
      const task = async (title: string) =>
        (await store.task.insert({ project_id: project, title, outcome: `${title}.` })).id;
      const renamed = await task("Style the page");
      const retried = await task("Translate the page");
      const undone = await task("Add the footer");
      const cancelled = await task("Add keyboard shortcuts");
      const older = await task("Create the skeleton");
      const silent = await task("Measure the load time");
      const at = async (iso: string) => clock.set(iso);
      const session = (endedAt: string, handoff: Record<string, unknown>) =>
        store.session.insert({
          agent_id: agent,
          project_id: project,
          trigger: "manual",
          plan: {},
          budget_cap_usd_micro: 1_000_000,
          step_cap: 10,
          spent_usd_micro: 0,
          steps: 0,
          started_at: endedAt,
          ended_at: endedAt,
          status: "completed",
          summary: "",
          handoff: handoff as never,
          runner: "pc",
        });
      const change = (
        id: string,
        before: Record<string, unknown>,
        after: Record<string, unknown>,
        o: { undo?: boolean; undone?: boolean } = {},
      ) =>
        store.changeLog.record({
          human_id: human,
          agent_id: null,
          words_used: "",
          commands: [{ name: o.undo ? "undo" : "task.transition" }],
          before: { task_id: id, ...before } as never,
          after: { task_id: id, ...after } as never,
          scope: "project",
          project_id: project,
          source: "ui",
          sentence: "",
          ...(o.undone ? { undo_state: "undone" as const } : {}),
        });
      // 21 Oct: a session row written before results were kept names its done task by id.
      await at("2026-10-21T10:00:00Z");
      await store.task.patch(older, { status: "done" });
      await session("2026-10-21T10:40:00Z", { done: [older] });
      // 27 Oct: three tasks fail in a session; its result names them.
      await at("2026-10-27T10:00:00Z");
      for (const id of [renamed, retried, undone])
        await store.task.patch(id, { status: "failed", reason: "it broke" });
      await session("2026-10-27T10:40:00Z", {
        outcome: {
          done: [],
          failed: [renamed, retried, undone].map((id) => ({ id, title: id, reason: "it broke" })),
          needsYou: [],
          paused: [],
          cancelled: [],
        },
      });
      // 29 Oct: the person cancels one (Changes).
      await at("2026-10-29T10:00:00Z");
      await store.task.patch(cancelled, { status: "cancelled" });
      await change(cancelled, { status: "ready" }, { status: "cancelled" });
      // 1 Nov: Try again on two; one is undone the same minute; the other fails again in a
      // session that has no result yet.
      await at("2026-11-01T10:00:00Z");
      await change(retried, { status: "failed" }, { status: "ready" });
      await change(undone, { status: "failed" }, { status: "ready" }, { undone: true });
      await change(undone, { status: "ready" }, { status: "failed" }, { undo: true });
      await at("2026-11-01T12:00:00Z");
      // 5 Nov: a task fails with no record of it.
      await at("2026-11-05T10:00:00Z");
      await store.task.patch(silent, { status: "failed" });
      // 11 Nov: every row is written again (a rename, a wait set in the drawer, a reason).
      await at("2026-11-11T10:00:00Z");
      await store.task.patch(renamed, { title: "Style the page with one stylesheet" });
      await change(
        renamed,
        { title: "Style the page", fields: {} },
        { title: "Style the page with one stylesheet" },
      );
      await store.task.patch(cancelled, { depends_on: [older] });
      for (const id of [retried, undone, older, silent])
        await store.task.patch(id, { reason: "touched on 11 Nov" });
      const block = await tasksBlock(store, project, { timezone: "Europe/Zurich" });
      const line = (title: string) =>
        block.split("\n").find((l) => l.startsWith(`- "${title}"`)) ?? "";
      expect(line("Style the page with one stylesheet")).toMatch(/; failed 27 Oct$/);
      expect(line("Add the footer")).toMatch(/; failed 27 Oct$/);
      expect(line("Add keyboard shortcuts")).toBe(
        '- "Add keyboard shortcuts": status: cancelled; cancelled 29 Oct',
      );
      expect(line("Create the skeleton")).toMatch(/; finished 21 Oct$/);
      // Moved out of failed after its record (Try again): that day is not today's failure.
      expect(line("Translate the page")).not.toMatch(/failed \d/);
      // No record of the move: no day, never the day of its last write.
      expect(line("Measure the load time")).not.toMatch(/failed \d/);
      expect(block).not.toMatch(/(failed|cancelled|finished) 11 Nov/);
    } finally {
      await store.close();
    }
  });
  // fixup-live-early (the bench walk of B3): Cancel task and Mark done anyway on an Inbox card
  // move the task with no row in Changes and no session, so a task cancelled from its card had
  // no day at all.
  it("tasksBlock: a task its Inbox card cancelled or marked done has the day the card was answered; Try again on its card after the day says no day", async () => {
    const clock = new SimulatedClock("2026-10-20T09:00:00Z");
    const store = await openStore({ url: "sqlite::memory:", clock });
    try {
      const human = (await store.human.insert({ name: "Robin", email: "robin@example.test" })).id;
      const agent = (
        await store.agent.insert({ name: "Alice", owner_human_id: human, kind: "principal" })
      ).id;
      const project = (
        await store.project.insert({
          name: "Quote Page",
          goal: "Quote Page goal",
          settings: { members: [agent] } as never,
        })
      ).id;
      const task = async (title: string) =>
        (await store.task.insert({ project_id: project, title, outcome: `${title}.` })).id;
      const cancelled = await task("Style the page");
      const markedDone = await task("Add the footer");
      const retried = await task("Translate the page");
      const stuck = await task("Measure the load time");
      const at = async (iso: string) => clock.set(iso);
      const answered = async (
        taskId: string,
        key: string,
        options: string[],
        answer: string,
        extra: Record<string, unknown> = {},
      ) => {
        const row = await store.humanRequest.insert({
          human_id: human,
          project_id: project,
          task_id: taskId,
          kind: "approval",
          why: "A card about the task",
          steps: [],
          options,
          blocking: true,
          risk: "low",
          change_card: { key, applied_at: null, ...extra } as never,
        });
        await store.humanRequest.answer(row.id, row.version, answer, human);
      };
      const retryOptions = ["Try again", "Mark done anyway", "Cancel task"];
      // 27 Oct: three tasks fail in a session; its result names them.
      await at("2026-10-27T10:00:00Z");
      for (const id of [cancelled, markedDone, retried])
        await store.task.patch(id, { status: "failed", reason: "it broke" });
      await store.session.insert({
        agent_id: agent,
        project_id: project,
        trigger: "manual",
        plan: {},
        budget_cap_usd_micro: 1_000_000,
        step_cap: 10,
        spent_usd_micro: 0,
        steps: 0,
        started_at: "2026-10-27T10:00:00Z",
        ended_at: "2026-10-27T10:40:00Z",
        status: "completed",
        summary: "",
        handoff: {
          outcome: {
            done: [],
            failed: [cancelled, markedDone, retried].map((id) => ({ id, title: id, reason: "" })),
            needsYou: [],
            paused: [],
            cancelled: [],
          },
        } as never,
        runner: "pc",
      });
      // 29 Oct: Cancel task on the failed task's card.
      await at("2026-10-29T10:00:00Z");
      await answered(cancelled, "critic:signoff", retryOptions, "Cancel task", {
        reason: "failed",
      });
      await store.task.patch(cancelled, { status: "cancelled" });
      // 30 Oct: Mark done anyway on another's.
      await at("2026-10-30T10:00:00Z");
      await answered(markedDone, "critic:signoff", retryOptions, "Mark done anyway", {
        reason: "failed",
      });
      await store.task.patch(markedDone, { status: "done" });
      // 1 Nov: Try again on the third's card; it fails again with no record of it.
      await at("2026-11-01T10:00:00Z");
      await answered(retried, "critic:signoff", retryOptions, "Try again", { reason: "failed" });
      await store.task.patch(retried, { status: "ready" });
      await at("2026-11-02T10:00:00Z");
      await store.task.patch(retried, { status: "failed" });
      // 3 Nov: Cancel task on a could-not-run card.
      await at("2026-11-03T10:00:00Z");
      await store.task.patch(stuck, { status: "needs_human" });
      await answered(stuck, "task:cannot_run", ["Try again", "Cancel task"], "Cancel task");
      await store.task.patch(stuck, { status: "cancelled" });
      // 11 Nov: every row is written again.
      await at("2026-11-11T10:00:00Z");
      for (const id of [cancelled, markedDone, retried, stuck])
        await store.task.patch(id, { reason: "touched on 11 Nov" });
      const block = await tasksBlock(store, project, { timezone: "Europe/Zurich" });
      const line = (title: string) =>
        block.split("\n").find((l) => l.startsWith(`- "${title}"`)) ?? "";
      expect(line("Style the page")).toMatch(/; cancelled 29 Oct$/);
      expect(line("Add the footer")).toMatch(/; finished 30 Oct$/);
      expect(line("Measure the load time")).toMatch(/; cancelled 3 Nov$/);
      // Put back to work by its card after it failed on 27 Oct: that day is not its failure now.
      expect(line("Translate the page")).not.toMatch(/failed \d/);
      expect(block).not.toMatch(/(failed|cancelled|finished) 11 Nov/);
    } finally {
      await store.close();
    }
  });
});
