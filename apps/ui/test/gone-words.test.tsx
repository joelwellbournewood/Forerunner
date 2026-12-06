import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import type { SessionView } from "../src/api/client.ts";
import type { EventSourceLike, StreamOptions } from "../src/api/sse.ts";
import { money, TASKS } from "./fixtures.ts";
import { createHarness, type Harness, renderApp } from "./helpers.tsx";

/** The daemon's streams from the fake daemon's listeners, open at once (no polling). */
function liveEvents(harness: Harness): StreamOptions {
  const factory = (_url: string): EventSourceLike => {
    const listeners = new Map<string, Array<(ev: MessageEvent) => void>>();
    const fromDaemon = (event: string, data: unknown) => {
      for (const l of listeners.get(event) ?? []) l({ data: JSON.stringify(data) } as MessageEvent);
    };
    const es: EventSourceLike & { readyState: number } = {
      readyState: 0,
      onerror: null,
      onopen: null,
      addEventListener(type, listener) {
        listeners.set(type, [...(listeners.get(type) ?? []), listener]);
      },
      close() {
        es.readyState = 2;
        harness.daemon.state.listeners.delete(fromDaemon);
      },
    };
    harness.daemon.state.listeners.add(fromDaemon);
    queueMicrotask(() => {
      es.readyState = 1;
      es.onopen?.(new Event("open"));
    });
    return es;
  };
  return { eventSource: factory, setTimer: () => 0, clearTimer: () => {} };
}

/**
 * w8f-words-fake, wave 8 (W8h-od3-taskrunning, W8h-od3-sofar, W8h-od3-runline; never cut: false
 * sentences). Once the person's other computer was not seen within the claim's TTL, the run bar,
 * the session page's badge and the Sessions row said when it was last seen, yet the task its
 * session held read "Running" (with Stop, "Its run stops now") on its Tasks row, in its drawer and
 * in the session page's "Tasks in this session"; the Sessions row read "CHF 0.00 so far"; and the
 * session page kept the run's present-tense budget line under "Its task when last seen". The
 * fake daemon builds each as the daemon does (real-daemon-core.test.ts 'w8f-words-fake, wave 8: a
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
      // w8i-words-nc (W8e-left-73): a session that spent nothing names no amount, so this one
      // has spent something (before: "CHF 0.00 on your API key").
      otherComputersSession(harness, "gone").spent = money(500_000);
      renderApp("/projects/proj_atlas/sessions", harness);
      const tab = await screen.findByTestId("sessions-tab");
      const live = await within(tab).findByTestId("session-row-working");
      const line = within(live).getByTestId("session-row-line");
      expect(line).toHaveTextContent(/ · 5 min · CHF 0\.40 on your API key$/);
      expect(line).not.toHaveTextContent("so far");
    });

    it(`W8h-od3-sofar at ${width} px: a working row of this computer still says 'so far'`, async () => {
      setWidth(width);
      const harness = createHarness();
      // w8i-words-nc (W8e-left-73): with something spent (before: "CHF 0.00 so far ...").
      otherComputersSession(harness, "seen").spent = money(500_000);
      harness.daemon.state.runsElsewhere = {};
      renderApp("/projects/proj_atlas/sessions", harness);
      const tab = await screen.findByTestId("sessions-tab");
      const mine = await within(tab).findByTestId("session-row-working");
      expect(within(mine).getByTestId("session-row-line")).toHaveTextContent(
        / · CHF 0\.40 so far on your API key$/,
      );
    });
  }
});

/**
 * w8f-words-fake fixup, wave 8 (W8h-od3-stale and W8h-od3-taskrunning, never cut; the review's
 * blocking 1). A session page left open while the other computer went quiet turned its header,
 * badge and "Live" to the gone words (the session's stream sends the row when the claim's TTL
 * passes), but "Tasks in this session" kept '"Write the bread list" Running' beside "On your
 * other computer, last seen at 17:41" until a reload, and the run bar could keep 'the writer
 * works on ...'. The fake daemon's streams tick as the daemon's do: the session's stream sends
 * the row when where it runs changes, and the run indicator's list and the project's change go
 * out on /events (real-daemon-core.test.ts 'w8f-words-fake fixup, wave 8: ... hears when the other
 * computer goes quiet').
 */
describe("w8f-words-fake fixup, wave 8: a page left open hears when the other computer goes quiet (W8h-od3-stale)", () => {
  /** The other computer stops being seen: what the daemon reads once the claim's TTL passed. */
  const goQuiet = (harness: Harness, id: string) => {
    harness.daemon.state.runsElsewhere = {};
    harness.daemon.state.goneElsewhere = { [id]: LAST_SEEN };
  };

  for (const width of [1280, 375])
    it(`at ${width} px: the session page's 'Tasks in this session' and the run bar turn to the gone words with no reload`, async () => {
      setWidth(width);
      const harness = createHarness({ eventDelayMs: 60_000, heartbeatMs: 100 });
      const s = otherComputersSession(harness, "seen");
      renderApp(`/sessions/${s.id}`, harness);
      const title = `"${s.currentTask?.title}"`;
      // Seen lately: it runs there.
      const section = await screen.findByTestId("session-tasks");
      await waitFor(() =>
        expect(
          within(section)
            .getAllByTestId("session-task")
            .map((i) => i.textContent),
        ).toEqual([`${title}Running`]),
      );
      const bar = await screen.findByTestId("run-indicator-bar");
      expect(within(bar).getByTestId("run-text")).not.toHaveTextContent("last seen");
      expect(await screen.findByTestId("session-elsewhere")).toHaveTextContent(
        "This session runs on your other computer",
      );

      goQuiet(harness, s.id);
      // The header turns (the stream's frame) ...
      await waitFor(
        () => expect(screen.getByTestId("session-status")).toHaveTextContent(GONE_LABEL),
        { timeout: 10_000 },
      );
      expect(screen.getByTestId("session-elsewhere")).toHaveTextContent(GONE_DETAIL);
      // ... and so do its tasks and the run bar, with no reload.
      await waitFor(
        () =>
          expect(
            within(screen.getByTestId("session-tasks"))
              .getAllByTestId("session-task")
              .map((i) => i.textContent),
          ).toEqual([`${title}${GONE_LABEL}`]),
        { timeout: 10_000 },
      );
      expect(screen.getByTestId("session-tasks")).not.toHaveTextContent("Running");
      await waitFor(
        () =>
          expect(
            within(screen.getByTestId("run-indicator-bar")).getByTestId("run-text"),
          ).toHaveTextContent("last seen at 09:05"),
        { timeout: 10_000 },
      );
    }, 30_000);

  it("on the live stream (no polling): the one frame that turns the header turns 'Tasks in this session' too, and the run bar follows run.changed", async () => {
    const harness = createHarness({ eventDelayMs: 60_000 });
    const s = otherComputersSession(harness, "seen");
    renderApp(`/sessions/${s.id}`, harness, liveEvents(harness));
    const title = `"${s.currentTask?.title}"`;
    const section = await screen.findByTestId("session-tasks");
    await waitFor(() =>
      expect(
        within(section)
          .getAllByTestId("session-task")
          .map((i) => i.textContent),
      ).toEqual([`${title}Running`]),
    );
    expect(await screen.findByTestId("stream-mode")).toHaveTextContent("Live");

    goQuiet(harness, s.id);
    // What the daemon sends: the session's stream its row in the gone words ...
    const view = await harness.client.session(s.id);
    expect(view.elsewhere?.state).toBe("gone");
    act(() => {
      for (const l of harness.daemon.state.listeners) l("session.changed", view);
    });
    await waitFor(() => expect(screen.getByTestId("session-status")).toHaveTextContent(GONE_LABEL));
    expect(screen.queryByTestId("stream-mode")).toBeNull();
    await waitFor(() =>
      expect(
        within(screen.getByTestId("session-tasks"))
          .getAllByTestId("session-task")
          .map((i) => i.textContent),
      ).toEqual([`${title}${GONE_LABEL}`]),
    );
    // ... and /events the run indicator's list (its poke on the same change).
    const running = await harness.client.running();
    act(() => {
      for (const l of harness.daemon.state.listeners) l("run.changed", running);
    });
    await waitFor(() =>
      expect(
        within(screen.getByTestId("run-indicator-bar")).getByTestId("run-text"),
      ).toHaveTextContent("last seen at 09:05"),
    );
  });

  for (const width of [1280, 375])
    it(`at ${width} px: the Overview left open turns Next and the run bar to the gone words on the daemon's run.changed and project.changed`, async () => {
      setWidth(width);
      const harness = createHarness({ eventDelayMs: 60_000 });
      const s = otherComputersSession(harness, "seen");
      renderApp("/projects/proj_atlas", harness, liveEvents(harness));
      const title = `"${s.currentTask?.title}"`;
      const next = await screen.findByTestId("next");
      await waitFor(() => expect(next).toHaveTextContent(title));
      expect(next).not.toHaveTextContent("last seen");

      goQuiet(harness, s.id);
      // What the daemon sends on /events once the run indicator reads it gone (its heartbeat):
      // the list, then the project's change.
      const running = await harness.client.running();
      act(() => {
        for (const l of harness.daemon.state.listeners) {
          l("run.changed", running);
          l("project.changed", { id: "proj_atlas" });
        }
      });
      await waitFor(() =>
        expect(screen.getByTestId("next")).toHaveTextContent(`${title}: ${GONE_LABEL}`),
      );
      expect(screen.getByTestId("next")).not.toHaveTextContent("Running");
      expect(
        within(screen.getByTestId("run-indicator-bar")).getByTestId("run-text"),
      ).toHaveTextContent("last seen at 09:05");
    });
});

/**
 * w8f-words-fake fixup, wave 8 (W8h-od4-quit; the review's blocking 2, validation rule 3): the
 * daemon's /health counts only this computer's sessions (Settings' "Sessions: N active", the
 * Updates restart question and the desktop's Quit read it); the fake counted every running
 * session, the other computer's too.
 */
describe("w8f-words-fake fixup, wave 8: /health counts only this computer's sessions (W8h-od4-quit)", () => {
  for (const where of ["seen", "gone"] as const)
    it(`Settings says 0 active while only the other computer's session runs (${where})`, async () => {
      const harness = createHarness();
      otherComputersSession(harness, where);
      renderApp("/settings", harness);
      const status = await screen.findByTestId("daemon-status");
      await waitFor(() => expect(status).toHaveTextContent("v0.1.0-fake"));
      expect(status).toHaveTextContent("0 active");
      expect(status).not.toHaveTextContent("1 active");
    });

  it("Settings says 1 active for a session of this computer", async () => {
    const harness = createHarness();
    otherComputersSession(harness, "seen");
    harness.daemon.state.runsElsewhere = {};
    renderApp("/settings", harness);
    const status = await screen.findByTestId("daemon-status");
    await waitFor(() => expect(status).toHaveTextContent("1 active"));
  });
});
