import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import type { SessionView } from "../src/api/client.ts";
import { money, TASKS } from "./fixtures.ts";
import { createHarness, type Harness, renderApp } from "./helpers.tsx";

/**
 * w8f-words-fake, wave 8 (W8h-od3-taskrunning, W8h-od3-sofar, W8h-od3-runline; never cut: false
 * sentences). Once the person's other computer was not seen within the claim's TTL, the run bar,
 * the session page's badge and the Sessions row said when it was last seen, yet the task its
 * session held read "Running" (with Stop, "Its run stops now") on its Tasks row, in its drawer and
 * in the session page's "Tasks in this session"; the Sessions row read "CHF 0.00 so far"; and the
 * session page kept the run's present-tense budget line under "Its task when last seen". The
 * fake daemon builds each as the daemon does (real-daemon.test.ts 'w8f-words-fake, wave 8: a
 * task your gone computer's session holds is never called running').
 */

function setWidth(px: number) {
  Object.defineProperty(window, "innerWidth", { configurable: true, value: px });
  window.dispatchEvent(new Event("resize"));
}

afterEach(() => setWidth(1024));

const LAST_SEEN = "2026-11-30T09:05:00.000Z";
const GONE_LABEL = "On your other computer, last seen at 09:05";
const GONE_DETAIL =
  "Your other computer was last seen at 09:05: its session ends when Forerunner starts there again, or goes on if it wakes.";
const RUN_LINE =
  "This run may spend CHF 2.40: before a step that could take it past CHF 1.92 it is told to wrap up, keeping a reserve of CHF 0.48 to finish.";

const rowOf = async (id: string) =>
  (await screen.findAllByTestId("task-row")).find(
    (r) => r.getAttribute("data-task-id") === id,
  ) as HTMLElement;

/** A working session of the person's other computer that holds "Decide the versioning scheme". */
function otherComputersSession(harness: Harness, where: "gone" | "seen"): SessionView {
  harness.daemon.state.sessions = harness.daemon.state.sessions.filter(
    (x) => x.projectId !== "proj_atlas" || !["planned", "running", "paused"].includes(x.status),
  );
  const task = TASKS.find((t) => t.id === "task_3");
  const held = harness.daemon.state.tasks.find((t) => t.id === "task_3");
  if (!task || !held) throw new Error("no fixture task");
  held.status = "in_progress";
  held.dependsOn = [];
  const s: SessionView = {
    id: "sess_away",
    agentId: "agent_alice",
    agentName: "Alice's agent",
    projectId: "proj_atlas",
    trigger: "manual",
    status: "running",
    startedAt: "2026-11-30T09:00:00.000Z",
    endedAt: null,
    budgetCap: money(4_000_000),
    spent: money(0),
    stepCap: 200,
    steps: 0,
    currentTask: { id: "task_3", title: task.title, specialist: "writer" },
    summary: "",
    handoff: null,
    runner: "pc",
  };
  harness.daemon.state.sessions.push(s);
  if (where === "gone") harness.daemon.state.goneElsewhere = { [s.id]: LAST_SEEN };
  else harness.daemon.state.runsElsewhere = { [s.id]: "pc" };
  // The session's log: its task began and the run's budget line (a step of that task).
  const base = harness.daemon.state.events[0];
  if (!base) throw new Error("no fixture event");
  harness.daemon.state.events.push(
    {
      ...base,
      id: "ev_away_started",
      sessionId: s.id,
      seq: 1,
      type: "task.started",
      text: `The writer started "${task.title}" (about CHF 0.03).`,
      payload: { taskId: "task_3", title: task.title, specialist: "writer" },
    },
    {
      ...base,
      id: "ev_away_line",
      sessionId: s.id,
      seq: 2,
      type: "task.step",
      text: RUN_LINE,
      payload: { taskId: "task_3", text: RUN_LINE },
    },
  );
  harness.daemon.state.sessionTasks[s.id] = [
    {
      id: "task_3",
      title: task.title,
      projectId: "proj_atlas",
      here: "Running",
      now: null,
      spent: money(0),
      spentWords: "",
    },
  ];
  return s;
}

describe("w8f-words-fake, wave 8: a task your gone computer's session holds is never called running (W8h-od3-taskrunning)", () => {
  for (const width of [1280, 375])
    it(`at ${width} px: its Tasks row and drawer say when that computer was last seen, offer Cancel and no Stop, and the Status filter lists it under 'Not seen lately'`, async () => {
      setWidth(width);
      const user = userEvent.setup();
      const harness = createHarness();
      otherComputersSession(harness, "gone");
      renderApp("/projects/proj_atlas/tasks", harness);
      const row = await rowOf("task_3");
      expect(row.getAttribute("data-status")).toBe("gone");
      expect(within(row).getByTestId("task-status")).toHaveTextContent(GONE_LABEL);
      expect(row.textContent ?? "").not.toContain("Running");
      expect(within(row).queryByTestId("action-stop")).toBeNull();
      expect(within(row).getByTestId("action-cancel")).toBeInTheDocument();
      const filter = screen.getByTestId("filter-status") as HTMLSelectElement;
      expect([...filter.options].map((o) => o.textContent)).toContain("Not seen lately");
      await user.selectOptions(filter, "Not seen lately");
      await waitFor(() =>
        expect(
          screen.getAllByTestId("task-row").map((r) => r.getAttribute("data-task-id")),
        ).toEqual(["task_3"]),
      );
      await user.selectOptions(filter, "Running");
      await waitFor(() => expect(screen.queryAllByTestId("task-row")).toEqual([]));
      await user.selectOptions(filter, "Not seen lately");
      await user.click(within(await rowOf("task_3")).getByTestId("task-title"));
      const drawer = await screen.findByTestId("task-drawer");
      expect(within(drawer).getByTestId("drawer-status")).toHaveTextContent(GONE_LABEL);
      expect(within(drawer).getByTestId("task-drawer-body")).toHaveTextContent(GONE_DETAIL);
      const actions = within(drawer).getByTestId("drawer-actions");
      expect(within(actions).queryByTestId("drawer-action-stop")).toBeNull();
      expect(within(actions).getByTestId("drawer-action-cancel")).toBeInTheDocument();
      expect(drawer.textContent ?? "").not.toMatch(/Running|Its run stops/);
    });

  it("seen lately: the same task reads Running with Stop (it runs there)", async () => {
    const harness = createHarness();
    otherComputersSession(harness, "seen");
    renderApp("/projects/proj_atlas/tasks", harness);
    const row = await rowOf("task_3");
    expect(row.getAttribute("data-status")).toBe("running");
    expect(within(row).getByTestId("task-status")).toHaveTextContent("Running");
    expect(within(row).getByTestId("action-stop")).toBeInTheDocument();
  });

  it("the session page's 'Tasks in this session' says when that computer was last seen, never Running", async () => {
    const harness = createHarness({ eventDelayMs: 60_000 });
    const s = otherComputersSession(harness, "gone");
    renderApp(`/sessions/${s.id}`, harness);
    const section = await screen.findByTestId("session-tasks");
    const items = await within(section).findAllByTestId("session-task");
    expect(items.map((i) => i.textContent)).toEqual([`"${s.currentTask?.title}"${GONE_LABEL}`]);
    expect(section).not.toHaveTextContent("Running");
  });
});

describe("w8f-words-fake, wave 8: a gone computer's session says nothing of what goes on (W8h-od3-runline, W8h-od3-sofar)", () => {
  it("W8h-od3-runline: its page shows no live step under 'Its task when last seen' (the budget line was in the present tense); the log keeps it", async () => {
    const harness = createHarness({ eventDelayMs: 60_000 });
    const s = otherComputersSession(harness, "gone");
    renderApp(`/sessions/${s.id}`, harness);
    const header = await screen.findByTestId("session-header");
    expect(await within(header).findByTestId("current-task-label")).toHaveTextContent(
      "Its task when last seen",
    );
    await waitFor(() =>
      expect(within(header).getByTestId("current-task")).toHaveTextContent(
        `"${s.currentTask?.title}"`,
      ),
    );
    expect(within(header).queryByTestId("current-steps")).toBeNull();
    expect(header).not.toHaveTextContent("This run may spend");
    // The log still has the line, with its time.
    const log = await screen.findByTestId("event-log");
    await waitFor(() => expect(log).toHaveTextContent(RUN_LINE));
  });

  it("W8h-od3-runline: seen lately, the page shows the run's live steps", async () => {
    const harness = createHarness({ eventDelayMs: 60_000 });
    const s = otherComputersSession(harness, "seen");
    renderApp(`/sessions/${s.id}`, harness);
    const header = await screen.findByTestId("session-header");
    expect(await within(header).findByTestId("current-steps")).toHaveTextContent(RUN_LINE);
  });

  for (const width of [1280, 375]) {
    it(`W8h-od3-sofar at ${width} px: its Sessions row says no 'so far'`, async () => {
      setWidth(width);
      const harness = createHarness();
      otherComputersSession(harness, "gone");
      renderApp("/projects/proj_atlas/sessions", harness);
      const tab = await screen.findByTestId("sessions-tab");
      const live = await within(tab).findByTestId("session-row-working");
      const line = within(live).getByTestId("session-row-line");
      expect(line).toHaveTextContent(/ · 5 min · CHF 0\.00 on your API key$/);
      expect(line).not.toHaveTextContent("so far");
    });

    it(`W8h-od3-sofar at ${width} px: a working row of this computer still says 'so far'`, async () => {
      setWidth(width);
      const harness = createHarness();
      otherComputersSession(harness, "seen");
      harness.daemon.state.runsElsewhere = {};
      renderApp("/projects/proj_atlas/sessions", harness);
      const tab = await screen.findByTestId("sessions-tab");
      const mine = await within(tab).findByTestId("session-row-working");
      expect(within(mine).getByTestId("session-row-line")).toHaveTextContent(
        / · CHF 0\.00 so far on your API key$/,
      );
    });
  }
});
