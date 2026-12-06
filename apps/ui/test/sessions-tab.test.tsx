import type { ProjectSessionRowView, SessionView } from "@forerunner/runtime/daemon/api-types";
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createClient } from "../src/api/client.ts";
import type { EventSourceLike, StreamOptions } from "../src/api/sse.ts";
import { formatClock } from "../src/lib/time.ts";
import {
  createHarness,
  fetchFromApp,
  type Harness,
  postedCalls,
  renderApp,
  testConfig,
} from "./helpers.tsx";

/**
 * Project: Sessions (the owner's decision D2 of 2026-11-09, d1109-sessions, ADR 0116): "every
 * project has a list of its sessions (what each did, spent, how it ended), each opening the
 * session's page". Before, /projects/:id/sessions fell back to the Overview and only the last
 * session was anywhere on screen.
 */
const HOUR = 60 * 60_000;

/**
 * The file's clock, pinned (C3-left-1). Rows are built from Date.now(), and a row of today shows
 * its time while an older row shows its day: between 00:00 and 03:00 the rows of one to three
 * hours ago were yesterday's, and CI failed at those hours. Only Date is faked; it goes on with
 * real time, so the waits and the once-a-second read behave as before.
 */
function pinClock(at: Date) {
  vi.useFakeTimers({ toFake: ["Date"], shouldAdvanceTime: true });
  vi.setSystemTime(at);
}
beforeEach(() => pinClock(new Date(2026, 10, 16, 12, 0, 0)));
afterEach(() => {
  vi.useRealTimers();
});

const money = (chfMicro: number) => ({ usdMicro: Math.round(chfMicro / 0.8), chfMicro });

function row(over: Partial<ProjectSessionRowView> & { id: string }): ProjectSessionRowView {
  return {
    startedAt: new Date(Date.now() - 2 * HOUR).toISOString(),
    endedAt: new Date(Date.now() - 2 * HOUR + 12 * 60_000).toISOString(),
    durationMs: 12 * 60_000,
    working: false,
    planning: false,
    gist: "Nothing finished.",
    tasks: { done: 0, failed: 0, paused: 0, needsYou: 0, cancelled: 0, leftForYou: 0 },
    countsWords: "",
    endedWords: "Done",
    spent: money(50_000),
    spentWords: "CHF 0.05 on your API key",
    startedBy: null,
    ...over,
  };
}

/** A harness whose client records every address it asks for (what goes over the wire). */
function recording(harness: Harness = createHarness()) {
  const urls: string[] = [];
  const inner = fetchFromApp(harness.daemon.app);
  const client = createClient(testConfig("test-token"), (input, init) => {
    urls.push(String(input));
    return inner(input, init);
  });
  return { harness: { ...harness, client }, urls };
}

const atlasRows = (): ProjectSessionRowView[] => {
  const t = Date.now();
  return [
    row({
      id: "sess_1",
      startedAt: new Date(t - 1 * HOUR).toISOString(),
      gist: 'Did 2 tasks: "Index the documentation pages" and "Add the search box to the header".',
      tasks: { done: 2, failed: 0, paused: 0, needsYou: 0, cancelled: 0, leftForYou: 0 },
      countsWords: "2 done",
    }),
    row({
      id: "sess_stopped",
      startedAt: new Date(t - 2 * HOUR).toISOString(),
      durationMs: 30_000,
      gist: "Nothing finished.",
      endedWords: "Stopped by you",
      spent: money(3_000),
      spentWords: "less than CHF 0.01 on your API key",
    }),
    row({
      id: "sess_plan",
      startedAt: new Date(t - 3 * HOUR).toISOString(),
      durationMs: 60_000,
      planning: true,
      gist: "Drafted a plan of 4 tasks; you approved it.",
      endedWords: null,
      startedBy: null,
    }),
  ];
};

/** The daemon's streams from the fake daemon's listeners, open at once (as project-overview's). */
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

/** A session of Atlas working now on "Write the pipeline brief". */
function working(harness: Harness): SessionView {
  const s: SessionView = {
    id: "sess_live",
    agentId: "agent_alice",
    agentName: "Alice's agent",
    projectId: "proj_atlas",
    trigger: "manual",
    status: "running",
    startedAt: new Date(Date.now() - 3 * 60_000).toISOString(),
    endedAt: null,
    budgetCap: money(4_000_000),
    spent: money(400_000),
    stepCap: 200,
    steps: 5,
    currentTask: { id: "task_4", title: "Write the pipeline brief", specialist: "writer" },
    summary: "",
    handoff: null,
    runner: "pc",
  };
  harness.daemon.state.sessions.push(s);
  return s;
}

describe("d1109-sessions, run C: the Sessions tab (SL-7)", () => {
  it("is first behind More and its address shows it, no redirect to the Overview", async () => {
    const user = userEvent.setup();
    renderApp("/projects/proj_atlas/sessions");
    expect(await screen.findByTestId("tab-panel-sessions")).toBeInTheDocument();
    expect(await screen.findByTestId("sessions-tab")).toBeInTheDocument();
    expect(screen.queryByTestId("summary-tab")).toBeNull();
    const more = screen.getByTestId("tab-more");
    expect(
      within(more)
        .getAllByRole("link")
        .map((l) => l.textContent),
    ).toEqual(["Sessions", "Plan", "Docs", "Reviews", "Costs", "Data"]);
    // From the Overview, More then Sessions.
    await user.click(screen.getByTestId("tab-summary"));
    await screen.findByTestId("summary-tab");
    await user.click(within(screen.getByTestId("tab-more")).getByText("Sessions"));
    expect(await screen.findByTestId("sessions-tab")).toBeInTheDocument();
  });

  it("says the count, the working session on top in the project's words, one row per session with its second line, each opening its page", async () => {
    const user = userEvent.setup();
    const { harness, urls } = recording();
    harness.daemon.state.projectSessions.proj_atlas = atlasRows();
    working(harness);
    renderApp("/projects/proj_atlas/sessions", harness);
    const tab = await screen.findByTestId("sessions-tab");
    expect(await within(tab).findByTestId("sessions-heading")).toHaveTextContent(/^4 sessions$/);
    const live = within(tab).getByTestId("session-row-working");
    // d1109-run-visible: the run indicator's words, as the header's bar says them (it read
    // 'Working on "Write the pipeline brief" (2 of 4 done)').
    expect(within(live).getByTestId("session-row-gist")).toHaveTextContent(
      /^Atlas · the writer works on "Write the pipeline brief"$/,
    );
    expect(within(live).getByTestId("session-row-line")).toHaveTextContent(
      /^\d\d:\d\d · 3 min · CHF 0\.40 so far on your API key$/,
    );
    const rows = within(tab).getAllByTestId("session-row");
    expect(rows.map((r) => within(r).getByTestId("session-row-gist").textContent)).toEqual([
      'Did 2 tasks: "Index the documentation pages" and "Add the search box to the header".',
      "Nothing finished.",
      "Drafted a plan of 4 tasks; you approved it.",
    ]);
    const first = harness.daemon.state.projectSessions.proj_atlas?.[0];
    expect(within(rows[0] as HTMLElement).getByTestId("session-row-line")).toHaveTextContent(
      `${formatClock(first?.startedAt)} · 12 min · 2 done · Done · CHF 0.05 on your API key`,
    );
    expect(within(rows[1] as HTMLElement).getByTestId("session-row-line")).toHaveTextContent(
      /^\d\d:\d\d · under a minute · Stopped by you · less than CHF 0\.01 on your API key$/,
    );
    expect(within(rows[2] as HTMLElement).getByTestId("session-row-line")).toHaveTextContent(
      /^\d\d:\d\d · 1 min · CHF 0\.05 on your API key$/,
    );
    // What the person reads: no total, no id, no raw state, no USD.
    const text = tab.textContent ?? "";
    expect(text).not.toMatch(/USD|sess_|total|in all|completed|stopped\b|running|needs_human/);
    expect(urls.some((u) => /\/projects\/proj_atlas\/sessions(\?|$)/.test(u))).toBe(true);
    // A row opens its session's page.
    await user.click(rows[0] as HTMLElement);
    expect(await screen.findByTestId("session-header")).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(/^Atlas · session at /),
    );
  });

  it("just after midnight, a row of today shows its time and a row of yesterday its day", async () => {
    // C3-left-1: what the row lines above assert, at the hour CI used to fail. l4-cred-screens
    // (L4-creds-20): the rows read the person's clock (the fake's person is in Zurich, UTC+1 in
    // November): 00:30 there on the 16th.
    pinClock(new Date(Date.UTC(2026, 10, 15, 23, 30, 0)));
    const t = Date.now();
    const harness = createHarness();
    harness.daemon.state.projectSessions.proj_atlas = [
      row({ id: "sess_today", startedAt: new Date(t - 20 * 60_000).toISOString() }),
      row({ id: "sess_yesterday", startedAt: new Date(t - 2 * HOUR).toISOString() }),
    ];
    renderApp("/projects/proj_atlas/sessions", harness);
    const tab = await screen.findByTestId("sessions-tab");
    await waitFor(() => expect(within(tab).getAllByTestId("session-row")).toHaveLength(2));
    const lines = within(tab)
      .getAllByTestId("session-row-line")
      .map((l) => l.textContent);
    expect(lines).toEqual([
      "00:10 · 12 min · Done · CHF 0.05 on your API key",
      "15 Nov, 22:30 · 12 min · Done · CHF 0.05 on your API key",
    ]);
  });

  it("Show older sessions asks for the page after with its cursor, appends it, and is gone on the last", async () => {
    const user = userEvent.setup();
    const { harness, urls } = recording();
    const t = Date.now();
    harness.daemon.state.projectSessions.proj_atlas = Array.from({ length: 21 }, (_, i) =>
      row({
        id: `sess_${String(i).padStart(2, "0")}`,
        startedAt: new Date(t - (i + 1) * HOUR).toISOString(),
        gist: `Did 1 task: "Page ${i + 1}".`,
        countsWords: "1 done",
      }),
    );
    renderApp("/projects/proj_atlas/sessions", harness);
    const tab = await screen.findByTestId("sessions-tab");
    expect(await within(tab).findByTestId("sessions-heading")).toHaveTextContent("21 sessions");
    expect(within(tab).getAllByTestId("session-row")).toHaveLength(20);
    const older = within(tab).getByTestId("sessions-older");
    expect(older).toHaveTextContent("Show older sessions");
    const asked = urls.length;
    await user.click(older);
    await waitFor(() => expect(within(tab).getAllByTestId("session-row")).toHaveLength(21));
    const sent = urls.slice(asked).find((u) => u.includes("/projects/proj_atlas/sessions"));
    const before = new URL(sent ?? "http://x").searchParams.get("before");
    // The cursor is the last row's start and id, as the daemon writes it.
    expect(JSON.parse(Buffer.from(before ?? "", "base64url").toString("utf8"))).toEqual([
      harness.daemon.state.projectSessions.proj_atlas?.[19]?.startedAt,
      "sess_19",
    ]);
    expect(within(tab).getAllByTestId("session-row").at(-1)).toHaveTextContent('"Page 21"');
    expect(within(tab).queryByTestId("sessions-older")).toBeNull();
  });

  it("after Show older sessions, a session that ends keeps every row on screen once, in order, and Show older goes on from the oldest shown", async () => {
    // Review of d1109-sessions (bench walk9): with 22 rows shown, a session ended and the
    // heading said "23 sessions" over 22 rows; the 20th row of the old first page fell between
    // the re-read first page and the older page already shown, and Show older could not bring
    // it back. The ADR's rule: a session starting or ending meanwhile never shifts or repeats rows.
    const user = userEvent.setup();
    const { harness, urls } = recording();
    const t = Date.now();
    const ended = (i: number) =>
      row({
        id: `sess_${String(i).padStart(2, "0")}`,
        startedAt: new Date(t - (i + 1) * HOUR).toISOString(),
        gist: `Did 1 task: "Page ${i + 1}".`,
        countsWords: "1 done",
      });
    harness.daemon.state.projectSessions.proj_atlas = Array.from({ length: 45 }, (_, i) =>
      ended(i),
    );
    const s = working(harness);
    renderApp("/projects/proj_atlas/sessions", harness, liveEvents(harness));
    const tab = await screen.findByTestId("sessions-tab");
    const shown = () =>
      within(tab)
        .getAllByTestId("session-row")
        .map((r) => r.getAttribute("href"));
    await waitFor(() => expect(shown()).toHaveLength(20));
    await user.click(within(tab).getByTestId("sessions-older"));
    await waitFor(() => expect(shown()).toHaveLength(40));
    expect(within(tab).getByTestId("sessions-heading")).toHaveTextContent("46 sessions");

    // The working session ends: the daemon lists it first among the ended ones.
    s.status = "completed";
    harness.daemon.state.projectSessions.proj_atlas = [
      row({ id: "sess_live", startedAt: s.startedAt as string, gist: "Nothing finished." }),
      ...(harness.daemon.state.projectSessions.proj_atlas ?? []),
    ];
    await act(async () => {
      for (const l of harness.daemon.state.listeners) {
        l("session.changed", { ...s });
        l("project.changed", { id: "proj_atlas" });
      }
    });
    await waitFor(() => expect(within(tab).queryByTestId("session-row-working")).toBeNull(), {
      timeout: 10_000,
    });
    // Every session that was on screen still is, once, newest first, with the one that ended
    // on top; nothing older than the oldest shown row slipped in.
    const expected = [
      "/sessions/sess_live",
      ...Array.from({ length: 40 }, (_, i) => `/sessions/sess_${String(i).padStart(2, "0")}`),
    ];
    await waitFor(() => expect(shown()).toEqual(expected), { timeout: 10_000 });
    expect(within(tab).getByTestId("sessions-heading")).toHaveTextContent("46 sessions");

    // Show older goes on after the oldest row shown (sess_39), never repeating one.
    const asked = urls.length;
    await user.click(within(tab).getByTestId("sessions-older"));
    await waitFor(() => expect(shown()).toHaveLength(46));
    const sent = urls.slice(asked).find((u) => u.includes("before="));
    const before = new URL(sent ?? "http://x").searchParams.get("before");
    expect(JSON.parse(Buffer.from(before ?? "", "base64url").toString("utf8"))[1]).toBe("sess_39");
    expect(new Set(shown()).size).toBe(46);
    expect(shown().at(-1)).toBe("/sessions/sess_44");
    expect(within(tab).queryByTestId("sessions-older")).toBeNull();
  }, 30_000);

  it("with every session shown, one that ends makes the rows equal the count, and no Show older comes back", async () => {
    // The bench's case: 21 ended and one working; Show older brought the last one.
    const user = userEvent.setup();
    const harness = createHarness();
    const t = Date.now();
    harness.daemon.state.projectSessions.proj_atlas = Array.from({ length: 21 }, (_, i) =>
      row({
        id: `sess_${String(i).padStart(2, "0")}`,
        startedAt: new Date(t - (i + 1) * HOUR).toISOString(),
      }),
    );
    const s = working(harness);
    renderApp("/projects/proj_atlas/sessions", harness, liveEvents(harness));
    const tab = await screen.findByTestId("sessions-tab");
    const shown = () =>
      within(tab)
        .getAllByTestId("session-row")
        .map((r) => r.getAttribute("href"));
    await waitFor(() => expect(shown()).toHaveLength(20));
    await user.click(within(tab).getByTestId("sessions-older"));
    await waitFor(() => expect(shown()).toHaveLength(21));
    s.status = "completed";
    harness.daemon.state.projectSessions.proj_atlas = [
      row({ id: "sess_live", startedAt: s.startedAt as string }),
      ...(harness.daemon.state.projectSessions.proj_atlas ?? []),
    ];
    await act(async () => {
      for (const l of harness.daemon.state.listeners) l("project.changed", { id: "proj_atlas" });
    });
    await waitFor(() => expect(within(tab).queryByTestId("session-row-working")).toBeNull(), {
      timeout: 10_000,
    });
    await waitFor(() => expect(shown()).toHaveLength(22), { timeout: 10_000 });
    expect(within(tab).getByTestId("sessions-heading")).toHaveTextContent("22 sessions");
    expect(new Set(shown()).size).toBe(22);
    expect(shown()).toContain("/sessions/sess_19");
    expect(within(tab).queryByTestId("sessions-older")).toBeNull();
  }, 30_000);

  it("the working row follows the session: a new task and its project's change re-read it", async () => {
    const harness = createHarness();
    harness.daemon.state.projectSessions.proj_atlas = atlasRows();
    const s = working(harness);
    renderApp("/projects/proj_atlas/sessions", harness, liveEvents(harness));
    const tab = await screen.findByTestId("sessions-tab");
    const gist = () =>
      within(within(tab).getByTestId("session-row-working")).getByTestId("session-row-gist");
    await waitFor(() =>
      expect(gist()).toHaveTextContent('Atlas · the writer works on "Write the pipeline brief"'),
    );
    // The session moves to the next task; the daemon says so on its frames.
    s.currentTask = { id: "task_1", title: "Index the documentation pages", specialist: "coder" };
    await act(async () => {
      for (const l of harness.daemon.state.listeners) {
        l("session.changed", { ...s });
        l("project.changed", { id: "proj_atlas" });
      }
    });
    await waitFor(
      () =>
        expect(gist()).toHaveTextContent(
          'Atlas · the coder works on "Index the documentation pages"',
        ),
      { timeout: 10_000 },
    );
  }, 15_000);

  it("an empty project says what the list will hold; chat about the project is one line with Open Chat", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    harness.daemon.state.projectSessions.proj_atlas = [];
    renderApp("/projects/proj_atlas/sessions", harness);
    const tab = await screen.findByTestId("sessions-tab");
    expect(await within(tab).findByTestId("sessions-empty")).toHaveTextContent(
      "No sessions yet. Each session is listed here with what it did and what it cost.",
    );
    expect(within(tab).queryByTestId("sessions-heading")).toBeNull();
    expect(within(tab).queryByTestId("sessions-chat")).toBeNull();
    // With chat spend about the project.
    harness.daemon.state.projectSessions.proj_atlas = atlasRows();
    harness.daemon.state.projectSessionsChat.proj_atlas = {
      spent: money(30_000),
      words: "Chat about this project: CHF 0.03.",
    };
    await user.click(screen.getByTestId("tab-summary"));
    await user.click(within(screen.getByTestId("tab-more")).getByText("Sessions"));
    const again = await screen.findByTestId("sessions-tab");
    const chat = await within(again).findByTestId("sessions-chat");
    expect(chat).toHaveTextContent("Chat about this project: CHF 0.03. Open Chat");
    await user.click(within(chat).getByTestId("sessions-chat-open"));
    expect(await screen.findByTestId("tab-panel-chat")).toBeInTheDocument();
  });
});

describe("d1109-sessions, run C: the two ways to the list and the session's tasks (SL-8, SL-9)", () => {
  it("the Overview's Last result links All N sessions from two on, not with one", async () => {
    const harness = createHarness();
    harness.daemon.state.projectSessions.proj_atlas = atlasRows();
    renderApp("/projects/proj_atlas/summary", harness);
    const link = await screen.findByTestId("all-sessions");
    expect(link).toHaveTextContent("All 3 sessions");
    expect(link).toHaveAttribute("href", "/projects/proj_atlas/sessions");

    const one = createHarness();
    one.daemon.state.projectSessions.proj_atlas = atlasRows().slice(0, 1);
    const view = renderApp("/projects/proj_atlas/summary", one);
    await within(view.container).findByTestId("last-result");
    expect(within(view.container).queryByTestId("all-sessions")).toBeNull();
  });

  it("a session page links All sessions beside Open the project, and lists its tasks, each opening its drawer", async () => {
    const user = userEvent.setup();
    renderApp("/sessions/sess_1");
    const header = await screen.findByTestId("session-header");
    const all = await within(header).findByTestId("all-sessions");
    expect(all).toHaveTextContent("All sessions");
    expect(all).toHaveAttribute("href", "/projects/proj_atlas/sessions");
    expect(within(header).getByText("Open the project")).toBeInTheDocument();
    const section = await screen.findByTestId("session-tasks");
    expect(section).toHaveTextContent("Tasks in this session");
    const items = within(section).getAllByTestId("session-task");
    expect(items.map((i) => i.textContent)).toEqual([
      '"Index the documentation pages"DoneCHF 2.20',
      '"Add the search box to the header"Needed your answernow: Being reviewedCHF 3.60',
    ]);
    await user.click(within(items[0] as HTMLElement).getByTestId("session-task-open"));
    expect(await screen.findByTestId("tab-panel-tasks")).toBeInTheDocument();
    expect(await screen.findByTestId("task-drawer")).toBeInTheDocument();
  });

  it("while the session works, the running task's CHF follows the session's spend, read at most once a second", async () => {
    // Review of d1109-sessions (bench step 11): "Spent of this session's budget" read CHF 0.03
    // while the only task, running, read CHF 0.00 for the whole run: the section was read again
    // only when a task started or finished (W15-21's "CHF 0.00 until the run returns" again).
    const { harness, urls } = recording();
    const s = working(harness);
    s.spent = money(30_000);
    const task = {
      id: "task_4",
      title: "Write the pipeline brief",
      projectId: "proj_atlas",
      here: "Running",
      now: null,
      spent: money(0),
      spentWords: "CHF 0.00",
    };
    harness.daemon.state.sessionTasks.sess_live = [task];
    renderApp("/sessions/sess_live", harness, liveEvents(harness));
    const section = await screen.findByTestId("session-tasks");
    const spent = () => within(section).getByTestId("session-task-spent");
    expect(spent()).toHaveTextContent("CHF 0.00");
    const reads = () => urls.filter((u) => u.includes("/sessions/sess_live/tasks")).length;
    const before = reads();

    // A model call of the running task is booked: the session's spend moves on its stream.
    const book = async (chfMicro: number, words: string) => {
      s.spent = money(s.spent.chfMicro + chfMicro);
      task.spent = money(task.spent.chfMicro + chfMicro);
      task.spentWords = words;
      await act(async () => {
        for (const l of harness.daemon.state.listeners) l("session.changed", { ...s });
      });
    };
    await book(30_000, "CHF 0.03");
    await waitFor(() => expect(spent()).toHaveTextContent("CHF 0.03"), { timeout: 10_000 });
    expect(reads()).toBe(before + 1);
    // Two more bookings at once: one read for both, not one per frame.
    await book(10_000, "CHF 0.04");
    await book(10_000, "CHF 0.05");
    await waitFor(() => expect(spent()).toHaveTextContent("CHF 0.05"), {
      timeout: 15_000,
    });
    expect(reads()).toBe(before + 2);
    // A frame that moves nothing (the same spend) reads nothing.
    await act(async () => {
      for (const l of harness.daemon.state.listeners) l("session.changed", { ...s });
    });
    await new Promise((r) => setTimeout(r, 100));
    expect(reads()).toBe(before + 2);
  }, 30_000);

  it("a planning call's page is titled planning and lists no tasks", async () => {
    const harness = createHarness();
    harness.daemon.state.sessions.push({
      id: "sess_plan",
      agentId: "agent_alice",
      agentName: "Alice's agent",
      projectId: "proj_atlas",
      trigger: "manual",
      status: "completed",
      startedAt: "2026-10-19T18:40:00.000Z",
      endedAt: "2026-10-19T18:41:00.000Z",
      budgetCap: money(1_600_000),
      spent: money(0),
      stepCap: 4,
      steps: 1,
      currentTask: null,
      summary: "Drafted a plan of 4 tasks; you approved it.",
      handoff: null,
      runner: "pc",
      statusText: "Plan drafted",
      planning: true,
    });
    renderApp("/sessions/sess_plan", harness);
    await waitFor(() =>
      expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(/^Atlas · planning at /),
    );
    expect(screen.getByTestId("session-status")).toHaveTextContent("Plan drafted");
    expect(screen.getByTestId("session-summary")).toHaveTextContent(
      "Drafted a plan of 4 tasks; you approved it.",
    );
    expect(screen.queryByTestId("session-tasks")).toBeNull();
    expect(document.body.textContent ?? "").not.toMatch(/intake/);
  });
});

// fixup-w8-carried-tail (review finding 2, W8d-left-20's sibling, design section 5 rule 5): the
// Session page's task row of a task the session spent nothing on read "CHF 0.00" beside a
// summary that names no money; the daemon now sends no words for it and the row shows none.
describe("w8-carried-tail, wave 8: a task the session spent nothing on shows no figure (W8d-left-20)", () => {
  it("the row of a task that only waited has no CHF; a row that spent keeps its figure", async () => {
    const harness = createHarness();
    harness.daemon.state.sessionTasks.sess_1 = [
      {
        id: "task_held",
        title: "Write kite/about.txt about the club",
        projectId: "proj_atlas",
        here: "Needs your decision",
        now: null,
        spent: money(0),
        spentWords: "",
      },
      {
        id: "task_done",
        title: "Index the documentation pages",
        projectId: "proj_atlas",
        here: "Done",
        now: null,
        spent: money(400_000),
        spentWords: "CHF 0.40",
      },
    ];
    renderApp("/sessions/sess_1", harness);
    const section = await screen.findByTestId("session-tasks");
    const items = await within(section).findAllByRole("listitem");
    expect(items.map((i) => i.textContent)).toEqual([
      '"Write kite/about.txt about the club"Needs your decision',
      '"Index the documentation pages"DoneCHF 0.40',
    ]);
    expect(within(items[0] as HTMLElement).queryByTestId("session-task-spent")).toBeNull();
    expect(section).not.toHaveTextContent("CHF 0.00");
  });
});

/**
 * w8h-own-devices-rest, wave 8 (W8g-od2-pulse, never cut: a false status). On the Sessions tab a
 * working session of the person's other computer, gone (not seen within the claim's TTL), still
 * showed the pulsing blue dot while its gist said 'on your other computer, last seen at 09:05'
 * and the run bar dropped the pulse. Now the row pulses only for work known to go on: this
 * computer's, or the other computer's while it is seen. The fake daemon marks the row as the
 * daemon's `sessionRowView` does (real-daemon-core.test.ts 'w8h-own-devices-rest, wave 8: ...').
 */
describe("w8h-own-devices-rest, wave 8: a gone computer's session does not pulse on the Sessions tab (W8g-od2-pulse)", () => {
  it("gone: the row says when it was last seen and has no pulse; its length stops there", async () => {
    const harness = createHarness();
    const s = working(harness);
    const lastSeen = new Date(Date.parse(s.startedAt ?? "") + 2 * 60_000).toISOString();
    harness.daemon.state.goneElsewhere = { [s.id]: lastSeen };
    renderApp("/projects/proj_atlas/sessions", harness);
    const tab = await screen.findByTestId("sessions-tab");
    const live = await within(tab).findByTestId("session-row-working");
    expect(within(live).getByTestId("session-row-gist")).toHaveTextContent(
      /^Atlas · on your other computer, last seen at \d\d:\d\d$/,
    );
    // The pulse is the dot that animates (before: it pulsed for this row).
    expect(live.querySelector(".animate-pulse")).toBeNull();
    expect(within(live).getByTestId("session-row-line")).toHaveTextContent(/ · 2 min · /);
  });

  it("seen lately, and this computer's own: the row pulses", async () => {
    const harness = createHarness();
    const s = working(harness);
    harness.daemon.state.runsElsewhere = { [s.id]: "pc" };
    renderApp("/projects/proj_atlas/sessions", harness);
    const tab = await screen.findByTestId("sessions-tab");
    const live = await within(tab).findByTestId("session-row-working");
    expect(live.querySelector(".animate-pulse")).not.toBeNull();

    const own = createHarness();
    working(own);
    renderApp("/projects/proj_atlas/sessions", own);
    const tabs = await screen.findAllByTestId("sessions-tab");
    const second = tabs.at(-1) as HTMLElement;
    const mine = await within(second).findByTestId("session-row-working");
    expect(mine.querySelector(".animate-pulse")).not.toBeNull();
  });
});

/**
 * sk-stopfix (W8j-sgfu-laterow, W8j-sgfu-stopmiss): a session reads the project's skills before
 * its plan (GitHub can take a while). From the moment it is said to have started it has its row
 * on the Sessions tab and on the run bar, and the row says what it does now: 'Atlas · reads the
 * project's skills'. Stop now on it sends the stop. Before, the run read the skills before its row
 * was written (no row, nothing to stop), and the bar said 'plans the session' for the read.
 * Real twin: apps/ui/test/real-daemon-stop-window.test.ts case (b), the same words through the daemon's
 * GET /projects/:id/sessions.
 */
describe("sk-stopfix: a session that reads the project's skills has its row and its line, and Stop now stops it (W8j-sgfu-laterow)", () => {
  it("the Sessions tab's working row and the run bar say 'Atlas · reads the project's skills'; Stop now sends POST /sessions/:id/stop and the bar goes", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    const s = working(harness);
    // Just started: no task yet, nothing spent.
    s.startedAt = new Date(Date.now() - 10_000).toISOString();
    s.currentTask = null;
    s.spent = money(0);
    harness.daemon.state.runPlanning = { [s.id]: { preparing: "skills" } };
    renderApp("/projects/proj_atlas/sessions", harness);
    const tab = await screen.findByTestId("sessions-tab");
    const live = await within(tab).findByTestId("session-row-working");
    expect(within(live).getByTestId("session-row-gist")).toHaveTextContent(
      /^Atlas · reads the project's skills$/,
    );
    expect(within(live).getByTestId("session-row-line")).toHaveTextContent(
      `${formatClock(s.startedAt)} · just started`,
    );
    const bar = await screen.findByTestId("run-indicator-bar");
    await waitFor(() =>
      expect(within(bar).getByTestId("run-text")).toHaveTextContent(
        "Atlas · reads the project's skills",
      ),
    );
    await user.click(within(bar).getByTestId("run-stop"));
    expect(screen.getByTestId("run-stop-head")).toHaveTextContent(
      "Atlas · reads the project's skills",
    );
    await user.click(screen.getByTestId("run-stop-now"));
    await user.click(screen.getByTestId("run-stop-now-confirm"));
    await waitFor(() => expect(postedCalls(harness, "/sessions/sess_live/stop")).toHaveLength(1));
    await waitFor(() => expect(screen.queryByTestId("run-indicator-bar")).toBeNull());
  });
});
