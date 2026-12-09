import { costQuoteOf } from "@forerunner/runtime/daemon/event-audience";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router";
import { describe, expect, it } from "vitest";
import { createClient } from "../src/api/client.ts";
import { SessionPage } from "../src/pages/SessionPage.tsx";
import { AppProvider } from "../src/store/context.tsx";
import { createHarness, fetchFromApp, postedCalls, renderApp, testConfig } from "./helpers.tsx";

describe("Live session view", () => {
  it("shows the header, the readable stream and highlights escalations", async () => {
    renderApp("/sessions/sess_1");
    const header = await screen.findByTestId("session-header");
    // Design §3.7: "Atlas · session at 19:00", never the session's id.
    await waitFor(() =>
      expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(/^Atlas · session at /),
    );
    expect(screen.getByRole("heading", { level: 1 })).not.toHaveTextContent("sess_1");
    expect(within(header).getByTestId("session-status")).toHaveTextContent("completed");
    expect(within(header).getByTestId("steps")).toHaveTextContent("57");
    expect(within(header).getByTestId("session-spend")).toHaveTextContent("CHF 5.80 of CHF 5.00");
    // An ended session has no task in flight and nothing to stop (wave 1 handoff: a faded
    // Stop now stayed on ended sessions).
    expect(within(header).queryByTestId("current-task")).toBeNull();
    expect(within(header).queryByTestId("stop-now")).toBeNull();
    expect(within(header).queryByTestId("stop-after-task")).toBeNull();

    const rows = await screen.findAllByTestId("event-row");
    expect(rows).toHaveLength(5);
    const escalation = rows.find((r) => r.getAttribute("data-level") === "escalation");
    expect(escalation).toBeDefined();
    expect(escalation).toHaveTextContent("Deploy to staging needs your approval");
    // W15B-15 (w15-words): the tone by colour, named in words; never the raw level as text.
    expect(within(escalation as HTMLElement).getByTestId("level-badge")).toHaveAccessibleName(
      "Needs you",
    );
    expect(escalation).not.toHaveTextContent("escalation");
    expect(escalation?.className).toMatch(/border-red-500/);
    const info = rows.find((r) => r.getAttribute("data-level") === "info");
    expect(within(info as HTMLElement).queryByTestId("level-badge")).not.toBeInTheDocument();
    expect(info?.className).not.toMatch(/border-red-500/);
    expect(screen.queryByTestId("event-raw")).not.toBeInTheDocument();
  });

  it("shows person-level lines without event type names; Details adds the internals (design §3.7)", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    // An internal step of the session, as the daemon marks it: under Details only.
    harness.daemon.state.events.push({
      id: "ev_6",
      sessionId: "sess_1",
      seq: 6,
      type: "memory.loaded",
      text: "Memory: 3 lessons, 429 of 1500 tokens.",
      payload: { lessons: 3, tokens: 429, budget: 1500 },
      cost: { usdMicro: 0, chfMicro: 0 },
      at: "2026-10-19T21:10:00.000Z",
      level: "info",
      audience: "detail",
    });
    renderApp("/sessions/sess_1", harness);
    const rows = await screen.findAllByTestId("event-row");
    expect(rows.every((r) => r.getAttribute("data-audience") === "person")).toBe(true);
    const log = screen.getByTestId("event-log");
    expect(log).not.toHaveTextContent("Memory: 3 lessons");
    expect(screen.queryByTestId("event-type")).not.toBeInTheDocument();
    expect(log).not.toHaveTextContent("session.started");

    await user.click(screen.getByTestId("details-toggle"));
    await waitFor(() => expect(screen.getAllByTestId("event-row")).toHaveLength(rows.length + 1));
    expect(log).toHaveTextContent("Memory: 3 lessons, 429 of 1500 tokens.");
    // L3-run-12: Details is in words; the type names are behind "Show the raw events".
    expect(screen.queryByTestId("event-type")).not.toBeInTheDocument();
    await user.click(screen.getByTestId("raw-toggle"));
    expect(screen.getAllByTestId("event-type").map((t) => t.textContent)).toContain(
      "memory.loaded",
    );
    await user.click(screen.getByTestId("details-toggle"));
    await waitFor(() => expect(screen.getAllByTestId("event-row")).toHaveLength(rows.length));
  });

  it("names each pull request the session's tasks went to, with its branch and link (GitHub walk, 2026-11-02)", async () => {
    // Before: the session page said "Changed 1 file: index.html" and named neither the PR nor
    // the branch.
    const harness = createHarness();
    const base = harness.daemon.state.events[0];
    if (!base) throw new Error("no event fixture");
    harness.daemon.state.events.push(
      {
        ...base,
        id: "ev_pr_1",
        seq: 101,
        type: "task.started",
        text: 'The coder started "Create the page skeleton in index.html".',
        payload: { taskId: "task_9", title: "Create the page skeleton in index.html" },
      },
      {
        ...base,
        id: "ev_pr_2",
        seq: 102,
        type: "task.files",
        text: "Changed index.html, in pull request #2.",
        payload: {
          taskId: "task_9",
          files: ["index.html"],
          prUrl: "https://github.com/org/atlas/pull/2",
          branch: "fr/task_9-create-the-page",
        },
      },
    );
    renderApp("/sessions/sess_1", harness);
    const prs = await screen.findByTestId("session-prs");
    const row = within(prs).getByTestId("session-pr");
    expect(row).toHaveTextContent(
      // C-59 (polish-words): the pull request's number names it; no branch with the task's id.
      '"Create the page skeleton in index.html" · pull request #2',
    );
    expect(row).not.toHaveTextContent("branch");
    expect(row).not.toHaveTextContent("task_9");
    expect(within(row).getByTestId("session-pr-link")).toHaveAttribute(
      "href",
      "https://github.com/org/atlas/pull/2",
    );
    // The log line names the PR too.
    expect(await screen.findByText("Changed index.html, in pull request #2.")).toBeInTheDocument();
  });

  it("reads the session summary aloud through the daemon", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    renderApp("/sessions/sess_1", harness);
    await screen.findByTestId("session-header");
    expect(screen.getByTestId("session-summary")).toBeInTheDocument();
    await user.click(screen.getByTestId("session-read-aloud"));
    const text = await screen.findByTestId("session-read-aloud-text");
    expect(text.textContent?.trim().length).toBeGreaterThan(0);
    expect(postedCalls(harness, "/sessions/sess_1/speak")).toHaveLength(1);
    expect(screen.getByTestId("session-read-aloud")).toHaveTextContent("Stop reading");
  });

  it("Details shows the level filters; its 'Show the raw events' the event types and the raw payloads (design §3.7, L3-run-12)", async () => {
    const user = userEvent.setup();
    renderApp("/sessions/sess_1");
    const first = (await screen.findAllByTestId("event-row"))[0] as HTMLElement;
    // Person-level by default: no event type names, no level chips with counts.
    expect(first).not.toHaveTextContent("session.started");
    expect(screen.queryByTestId("filter-info")).toBeNull();
    await user.click(screen.getByTestId("details-toggle"));
    // In words: no payloads until the raw events are asked for (l3-small, run L3).
    expect(screen.queryByTestId("event-raw")).not.toBeInTheDocument();
    await user.click(screen.getByTestId("raw-toggle"));
    await waitFor(() => expect(screen.getAllByTestId("event-raw")).toHaveLength(5));
    await user.click(screen.getByTestId("details-toggle"));
    await user.click(screen.getByTestId("details-toggle"));
    await user.click(screen.getByTestId("filter-info"));
    await waitFor(() => expect(screen.getAllByTestId("event-row")).toHaveLength(2));
    expect(screen.getByTestId("filter-info")).toHaveAttribute("aria-pressed", "false");
    await user.click(screen.getByTestId("filter-info"));
    await waitFor(() => expect(screen.getAllByTestId("event-row")).toHaveLength(5));

    const raw = await screen.findAllByTestId("event-raw");
    expect(raw).toHaveLength(5);
    expect(raw[3]).toHaveTextContent('"requestId": "req_1"');
    await user.click(screen.getByTestId("details-toggle"));
    await waitFor(() => expect(screen.queryByTestId("event-raw")).not.toBeInTheDocument());
  });

  it("while it runs: the current task with its specialist and live step lines, from the log (design §3.7)", async () => {
    const harness = createHarness({ eventDelayMs: 60 });
    const { session } = await harness.client.startSession({
      agentId: "agent_alice",
      projectId: "proj_atlas",
    });
    if (!session) throw new Error("the fake daemon started no session");
    renderApp(`/sessions/${session.id}`, harness, { pollIntervalMs: 30 });
    const current = await screen.findByTestId("current-task");
    await waitFor(() =>
      expect(current).toHaveTextContent('"Decide the versioning scheme" · researcher'),
    );
    expect(await screen.findByTestId("current-steps")).toHaveTextContent("read docs/versioning.md");
    // At the end the session is done and its stop buttons go.
    await waitFor(() => expect(screen.getByTestId("session-status")).toHaveTextContent("Done"), {
      timeout: 10_000,
    });
    expect(screen.queryByTestId("stop-now")).toBeNull();
  });

  it("stops a running session and keeps receiving events through the polling fallback", async () => {
    const user = userEvent.setup();
    // Events 2 s apart: the session is still running when Stop is pressed.
    const harness = createHarness({ eventDelayMs: 2000 });
    const { session } = await harness.client.startSession({
      agentId: "agent_alice",
      projectId: "proj_atlas",
    });
    if (!session) throw new Error("the fake daemon started no session");
    renderApp(`/sessions/${session.id}`, harness);
    const header = await screen.findByTestId("session-header");
    // The status in words (design §3.7), not the raw "running".
    expect(within(header).getByTestId("session-status")).toHaveTextContent("Working");
    // jsdom has no EventSource: the helper must say so and poll instead of spinning silently.
    await waitFor(() =>
      expect(screen.getByTestId("stream-mode")).toHaveTextContent("Updates every 5 s"),
    );
    expect(screen.getByTestId("stream-notice")).toHaveTextContent(/checks every 5 s/);
    // Stop now asks once, with what it does, before anything is sent.
    await user.click(screen.getByTestId("stop-now"));
    expect(screen.getByTestId("stop-now-confirm")).toHaveTextContent(
      "Stops the current task at once. It goes back to Ready; what it wrote so far stays in the folder.",
    );
    expect(postedCalls(harness, `/sessions/${session.id}/stop`)).toHaveLength(0);
    await user.click(screen.getByTestId("stop-session"));
    await waitFor(() =>
      expect(postedCalls(harness, `/sessions/${session.id}/stop`)).toHaveLength(1),
    );
    await waitFor(() =>
      expect(within(header).getByTestId("session-status")).toHaveTextContent("Stopped by you"),
    );
  });

  // w8f-own-devices, wave 8 (W8e-left-26): a session the person's cloud runner runs is never
  // ended from this computer, and the page still reads Working. w8h-own-devices-rest
  // (W8g-od2-sessionpage; changed for the design): the page offers no Stop now for it and says
  // where it runs before any press (before: Stop now asked, then the press was refused).
  it("a session your cloud runner runs says where it runs, reads Working and offers no stop", async () => {
    const harness = createHarness({ eventDelayMs: 60_000 });
    const { session } = await harness.client.startSession({
      agentId: "agent_alice",
      projectId: "proj_atlas",
    });
    if (!session) throw new Error("the fake daemon started no session");
    harness.daemon.state.runsElsewhere = { [session.id]: "cloud" };
    renderApp(`/sessions/${session.id}`, harness);
    const header = await screen.findByTestId("session-header");
    expect(await within(header).findByTestId("session-elsewhere")).toHaveTextContent(
      "This session runs on your cloud runner, not on this computer, so it keeps running.",
    );
    expect(within(header).queryByTestId("stop-now")).toBeNull();
    expect(within(header).queryByTestId("stop-after-task")).toBeNull();
    expect(within(header).getByTestId("session-status")).toHaveTextContent("Working");
    expect(postedCalls(harness, `/sessions/${session.id}/stop`)).toHaveLength(0);
  });

  it("Stop after this task: the task in flight finishes, then the session ends (design §3.7)", async () => {
    const user = userEvent.setup();
    const harness = createHarness({ eventDelayMs: 300 });
    const { session } = await harness.client.startSession({
      agentId: "agent_alice",
      projectId: "proj_atlas",
    });
    if (!session) throw new Error("the fake daemon started no session");
    renderApp(`/sessions/${session.id}`, harness);
    const header = await screen.findByTestId("session-header");
    expect(screen.getByTestId("stop-after-task")).toHaveAttribute(
      "title",
      "Finishes the current task, then ends.",
    );
    await user.click(screen.getByTestId("stop-after-task"));
    await waitFor(() =>
      expect(postedCalls(harness, `/sessions/${session.id}/pause`)).toHaveLength(1),
    );
    expect(postedCalls(harness, `/sessions/${session.id}/stop`)).toHaveLength(0);
    await waitFor(() =>
      expect(within(header).getByTestId("session-status")).toHaveTextContent(
        "Stopping after this task",
      ),
    );
    await waitFor(
      () =>
        expect(within(header).getByTestId("session-status")).toHaveTextContent(
          "Stopped after the task, as asked",
        ),
      { timeout: 5_000 },
    );
  });
});

/** A client over the fake that counts the GETs of one route prefix (U-071). */
function countingHarness(options: Parameters<typeof createHarness>[0] = {}) {
  const harness = createHarness(options);
  const inner = fetchFromApp(harness.daemon.app);
  const gets: string[] = [];
  const client = createClient(testConfig(), (input, init) => {
    if (!init?.method || init.method === "GET") gets.push(new URL(input).pathname);
    return inner(input, init);
  });
  return { ...harness, client, gets };
}

describe("a finished session's page (U-071)", () => {
  it("shows a finished session as finished and does not stream or poll it", async () => {
    const h = countingHarness();
    const streamOptions = { pollIntervalMs: 20 };
    render(
      <AppProvider
        client={h.client}
        store={h.store}
        bootstrap={false}
        streamOptions={streamOptions}
      >
        <MemoryRouter initialEntries={["/sessions/sess_1"]}>
          <Routes>
            <Route path="/sessions/:id" element={<SessionPage />} />
          </Routes>
        </MemoryRouter>
      </AppProvider>,
    );
    const header = await screen.findByTestId("session-header");
    expect(within(header).getByTestId("session-status")).toHaveTextContent("completed");
    // P7-4: the status says it ended; no stream badge ("finished" said it twice).
    expect(screen.queryByTestId("stream-mode")).toBeNull();
    await new Promise((r) => setTimeout(r, 150));
    expect(h.gets.filter((p) => p === "/sessions/sess_1/events")).toHaveLength(1);
    expect(screen.queryByTestId("stream-mode")).toBeNull();
    expect(screen.queryByTestId("stream-notice")).not.toBeInTheDocument();
  });

  it("stops following a session once it ends while the page is open", async () => {
    const h = countingHarness({ eventDelayMs: 30 });
    const { session } = await h.client.startSession({
      agentId: "agent_alice",
      projectId: "proj_atlas",
    });
    if (!session) throw new Error("the fake daemon started no session");
    const streamOptions = { pollIntervalMs: 20 };
    render(
      <AppProvider
        client={h.client}
        store={h.store}
        bootstrap={false}
        streamOptions={streamOptions}
      >
        <MemoryRouter initialEntries={[`/sessions/${session.id}`]}>
          <Routes>
            <Route path="/sessions/:id" element={<SessionPage />} />
          </Routes>
        </MemoryRouter>
      </AppProvider>,
    );
    await waitFor(() => expect(screen.getByTestId("session-status")).toHaveTextContent("Working"));
    await waitFor(() => expect(screen.getByTestId("session-status")).toHaveTextContent("Done"));
    // P7-4: once ended, the stream badge goes (the status says Done).
    await waitFor(() => expect(screen.queryByTestId("stream-mode")).toBeNull());
    // The whole log was read: the person lines, and all six events under Details (the step
    // line is a detail, design §3.7).
    expect(screen.getAllByTestId("event-row").length).toBeGreaterThanOrEqual(5);
    await userEvent.setup().click(screen.getByTestId("details-toggle"));
    expect(screen.getAllByTestId("event-row").length).toBeGreaterThanOrEqual(6);
    const polled = h.gets.filter((p) => p === `/sessions/${session.id}/events`).length;
    await new Promise((r) => setTimeout(r, 150));
    expect(h.gets.filter((p) => p === `/sessions/${session.id}/events`)).toHaveLength(polled);
  });
});

describe("an ended session with nothing a person follows (later #86)", () => {
  it("never says it waits for the first event; it says Details has the internal steps", async () => {
    // Before: the planning session's page, ended, read "Waiting for the first event…" because its
    // only lines are internal ones (the plan's notification).
    const user = userEvent.setup();
    const harness = createHarness();
    harness.daemon.state.events = harness.daemon.state.events
      .filter((e) => e.sessionId === "sess_1")
      .map((e) => ({ ...e, audience: "detail" as const }));
    renderApp("/sessions/sess_1", harness);
    const log = await screen.findByTestId("event-log");
    await waitFor(() =>
      expect(log).toHaveTextContent("Nothing to show here. Details has the internal steps."),
    );
    expect(log).not.toHaveTextContent("Waiting for the first event");
    await user.click(screen.getByTestId("details-toggle"));
    expect((await screen.findAllByTestId("event-row")).length).toBeGreaterThan(0);
  });

  it("an ended session with no line at all says there is nothing to show", async () => {
    const harness = createHarness();
    harness.daemon.state.events = harness.daemon.state.events.filter(
      (e) => e.sessionId !== "sess_1",
    );
    renderApp("/sessions/sess_1", harness);
    const log = await screen.findByTestId("event-log");
    await waitFor(() => expect(log).toHaveTextContent("Nothing to show here."));
    expect(log).not.toHaveTextContent("Waiting for the first event");
    expect(log).not.toHaveTextContent("Details has");
  });
});

/**
 * l3-small, run L3 (live check 3, L3-run-12): Details showed '#47 critic.session_review' and a
 * JSON block with "reviewId": "01a1ddb9-…", "verdict", usdMicro and chfMicro, and 'session.ended'
 * with {"status": "completed", "stopReason": …}. Details is in words (design §3.7, §5.3, §5.6):
 * the internal events' own lines; the types and payloads only behind "Show the raw events".
 */
describe("l3-small, run L3: Details in words, the raw events behind their own switch (L3-run-12)", () => {
  it("Details lists the internal events in words, with no event type, id or JSON; 'Show the raw events' shows them", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    harness.daemon.state.events.push({
      id: "ev_review",
      sessionId: "sess_1",
      seq: 47,
      type: "critic.session_review",
      text: "Session review: accepted (grade 95, 1 finding).",
      payload: {
        reviewId: "01a1ddb9-296d-7791-a989-91e45fa65122",
        tier: 0,
        grade: 95,
        verdict: "accept",
        findings: 1,
        usdMicro: 75_233,
        chfMicro: 60_186,
      },
      cost: { usdMicro: 0, chfMicro: 0 },
      at: "2026-10-19T21:10:00.000Z",
      level: "info",
      audience: "detail",
    });
    renderApp("/sessions/sess_1", harness);
    await screen.findAllByTestId("event-row");
    const log = screen.getByTestId("event-log");
    await user.click(screen.getByTestId("details-toggle"));
    await waitFor(() =>
      expect(log).toHaveTextContent("Session review: accepted (grade 95, 1 finding)."),
    );
    expect(screen.queryByTestId("event-type")).not.toBeInTheDocument();
    expect(screen.queryByTestId("event-raw")).not.toBeInTheDocument();
    for (const raw of ["critic.session_review", "session.started", "reviewId", "usdMicro", "#47"])
      expect(log).not.toHaveTextContent(raw);
    expect(log.textContent ?? "").not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-/);
    // For whoever needs them (a bug report): the raw events behind their own switch.
    await user.click(screen.getByTestId("raw-toggle"));
    await waitFor(() => expect(screen.getAllByTestId("event-type").length).toBeGreaterThan(0));
    expect(screen.getAllByTestId("event-type").map((t) => t.textContent)).toContain(
      "critic.session_review",
    );
    expect(log).toHaveTextContent('"reviewId": "01a1ddb9-296d-7791-a989-91e45fa65122"');
    // Details off: the switch goes with it, and so do the raw events.
    await user.click(screen.getByTestId("details-toggle"));
    await waitFor(() => expect(screen.queryByTestId("event-raw")).not.toBeInTheDocument());
    expect(screen.queryByTestId("raw-toggle")).not.toBeInTheDocument();
  });
});

describe("d1109-selftasks-chat, run C: each change line has its Undo where it is shown (SC-6)", () => {
  /** A session's change line, as the daemon logs the agent's own fix, with its change log row. */
  function withChange(state: { blocked?: string; undone?: boolean } = {}) {
    const harness = createHarness();
    const base = harness.daemon.state.events[0];
    const change = harness.daemon.state.changes[0];
    if (!base || !change) throw new Error("no fixture");
    harness.daemon.state.changes.unshift({
      ...change,
      id: "chg_split",
      source: "session",
      sentence:
        'Split "Style the page" into "Style the page: layout" and "Style the page: colours".',
      undoState: state.undone ? "undone" : "undoable",
      expiresAt: null,
      byAgent: true,
      ...(state.blocked ? { undoBlockedReason: state.blocked } : {}),
    });
    harness.daemon.state.events.push({
      ...base,
      id: "ev_change",
      seq: 200,
      type: "change",
      text: 'Split "Style the page" into "Style the page: layout" and "Style the page: colours".',
      payload: { changeLogId: "chg_split", source: "session", kind: "change" },
      audience: "person",
      level: "info",
    });
    return harness;
  }

  it("Undo on the line sends POST /changes/:id/undo and the line then reads the undo's sentence", async () => {
    const user = userEvent.setup();
    const harness = withChange();
    renderApp("/sessions/sess_1", harness);
    const button = await screen.findByTestId("change-undo");
    expect(button).toHaveTextContent("Undo");
    await user.click(button);
    await waitFor(() => expect(postedCalls(harness, "/changes/chg_split/undo")).toHaveLength(1));
    const said = await screen.findByTestId("change-undone");
    expect(said.textContent).toMatch(/^Undone/);
    expect(screen.queryByTestId("change-undo")).not.toBeInTheDocument();
  });

  // l4-chat-carried (L4-selftasks-129): after a reload an undone line read only "Undone.".
  it("an undone line read again (a reload) keeps the undo's own sentence", async () => {
    const harness = withChange({ undone: true });
    const undoRow = harness.daemon.state.changes.find((c) => c.id === "chg_split");
    if (!undoRow) throw new Error("no fixture");
    harness.daemon.state.changes.unshift({
      ...undoRow,
      id: "chg_undo",
      commands: [{ name: "undo", params: { of: "chg_split" } }],
      undoState: "irreversible",
      sentence: 'Undone: "Style the page" is one task again.',
    });
    renderApp("/sessions/sess_1", harness);
    expect(await screen.findByTestId("change-undone")).toHaveTextContent(
      'Undone: "Style the page" is one task again.',
    );
    expect(screen.queryByTestId("change-undo")).not.toBeInTheDocument();
  });

  it("a change whose Undo is blocked says why in words, with no button", async () => {
    const harness = withChange({
      blocked: '"Style the page: layout" has run since, so the split cannot be undone',
    });
    renderApp("/sessions/sess_1", harness);
    expect(await screen.findByTestId("change-undo-blocked")).toHaveTextContent(
      'Cannot be undone now: "Style the page: layout" has run since, so the split cannot be undone.',
    );
    expect(screen.queryByTestId("change-undo")).not.toBeInTheDocument();
  });
});

describe("l4-selftasks-check, run L4: the task check's line is a person line (L4-selftasks-108)", () => {
  it("with Details off the session page shows the check's line and its CHF beside it", async () => {
    const harness = createHarness();
    const base = harness.daemon.state.events[0];
    if (!base) throw new Error("no fixture");
    harness.daemon.state.events.push({
      ...base,
      id: "ev_checked",
      seq: 300,
      type: "session.task_checked",
      text: 'Checked the task list after "Create the page": no change (CHF 0.03).',
      payload: { called: true, costUsdMicro: 37_500 },
      cost: { usdMicro: 37_500, chfMicro: 30_000 },
      audience: "person",
      level: "info",
    });
    renderApp("/sessions/sess_1", harness);
    const log = await screen.findByTestId("event-log");
    await waitFor(() =>
      expect(log).toHaveTextContent(
        'Checked the task list after "Create the page": no change (CHF 0.03).',
      ),
    );
    const row = screen
      .getAllByTestId("event-row")
      .find((r) => r.textContent?.includes("Checked the task list"));
    expect(row?.textContent).toContain("CHF 0.03");
  });
});

/**
 * live-early (W8j-lce-retrylogcost): the critic's line that tells a run that could not do the work
 * shows that run's CHF with the review's (the run's own line is under Details), so the person's
 * lines add up to the session's spend; Details shows each line's own figure. The real daemon's
 * lines and sums: real-daemon-session-log-money.test.ts.
 */
describe("live-early: the CHF beside a critic's line that tells a run that could not do the work (W8j-lce-retrylogcost)", () => {
  // fixup live-early (B2): under Details the review's CHF is on its own "Critic review" line and
  // the run's on the run's line, so the critic's line shows neither (the daemon's `detailCost`);
  // before, it showed the review's CHF a second time and Details added up to more than was spent.
  it("shows the run's and the review's CHF with Details off, and each figure once under Details", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    const base = harness.daemon.state.events[0];
    if (!base) throw new Error("no fixture");
    const couldNot = "The work needs something I do not have here";
    harness.daemon.state.events.push(
      {
        ...base,
        id: "ev_run",
        seq: 301,
        type: "task.finished",
        text: 'The coder could not do "Write the scope": "The work needs something I do not have here".',
        payload: { taskId: "t1", review: true, couldNot, costUsdMicro: 20_000 },
        cost: { usdMicro: 20_000, chfMicro: 16_000 },
        audience: "detail",
        level: "info",
      },
      {
        ...base,
        id: "ev_review",
        seq: 302,
        type: "critic.review",
        text: "Critic review of the work (a light review): sent back for changes, grade 35, 2 findings, CHF 0.03.",
        payload: { reviewId: "rev_1", costUsdMicro: 37_500 },
        cost: { usdMicro: 37_500, chfMicro: 30_000 },
        audience: "detail",
        level: "info",
      },
      {
        ...base,
        id: "ev_verdict",
        seq: 303,
        type: "critic.verdict",
        text: 'The coder could not do "Write the scope": "The work needs something I do not have here". Trying again.',
        payload: {
          taskId: "t1",
          reviewId: "rev_1",
          couldNot,
          decision: "retry",
          runCostUsdMicro: 20_000,
        },
        cost: { usdMicro: 37_500, chfMicro: 30_000 },
        lineCost: { usdMicro: 57_500, chfMicro: 46_000 },
        detailCost: { usdMicro: 0, chfMicro: 0 },
        audience: "person",
        level: "info",
      },
    );
    renderApp("/sessions/sess_1", harness);
    const log = await screen.findByTestId("event-log");
    await waitFor(() => expect(log).toHaveTextContent("Trying again."));
    const told = () =>
      screen.getAllByTestId("event-row").find((r) => r.textContent?.includes("Trying again."));
    // A01 (ADR 0008 amendment of 2026-12-09): the run's and the review's CHF 0.046 is cut to whole
    // centimes, CHF 0.04 (before: CHF 0.05, half-up).
    expect(told()?.textContent).toContain("CHF 0.04");
    expect(
      screen.getAllByTestId("event-row").some((r) => r.getAttribute("data-seq") === "301"),
    ).toBe(false);

    await user.click(screen.getByTestId("details-toggle"));
    await waitFor(() =>
      expect(
        screen.getAllByTestId("event-row").some((r) => r.getAttribute("data-seq") === "301"),
      ).toBe(true),
    );
    expect(told()?.textContent).not.toContain("CHF");
    const rowAt = (seq: string) =>
      screen.getAllByTestId("event-row").find((r) => r.getAttribute("data-seq") === seq);
    // A01: the run's CHF 0.016 and the review's CHF 0.03 as parts of the CHF 0.04 read with Details
    // off (before, half-up: CHF 0.02 and CHF 0.03 of CHF 0.05).
    expect(rowAt("301")?.textContent).toContain("CHF 0.01");
    expect(rowAt("302")?.textContent).toContain("CHF 0.03");
  });
});

/**
 * fixup2 live-early (N5, W8j-lce-retrylogcost): the CHF figures the session page shows add up,
 * at the centimes shown, to the spend it shows ("Spent of this session's budget"). Each line's
 * own figure, rounded alone, did not: three steps of CHF 0.015 each (18 750 µUSD at 0.80) read
 * CHF 0.02 three times, CHF 0.06, beside the session's CHF 0.05 (45 000 µCHF). Each line now shows
 * its part of the rounded running total, and a line whose text says its own figure says that
 * part. The daemon's figures and words: real-daemon-session-log-money.test.ts; many random
 * sessions at real prices: session-log-figures.test.ts.
 */
describe("fixup2 live-early: the session page's CHF figures add up to its spend as read (W8j-lce-retrylogcost)", () => {
  /** "CHF 0.05" as centimes; "less than CHF 0.01" as none. */
  const centimes = (words: string) => {
    const m = /CHF (\d+)\.(\d\d)/.exec(words);
    return m && !/less than CHF 0\.01/.test(words) ? Number(m[1]) * 100 + Number(m[2]) : 0;
  };
  /** The figure a row shows at its end, after its text. */
  const rowFigure = (row: HTMLElement) => {
    const all = [...(row.textContent ?? "").matchAll(/(?:less than )?CHF \d+\.\d\d/g)];
    return all.length > 0 ? (all[all.length - 1]?.[0] ?? "") : "";
  };

  it("with Details off and on, the figures beside the lines add up to the spend in the header, and each line's text says its own figure", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    const base = harness.daemon.state.events.find((e) => e.sessionId === "sess_1");
    const session = harness.daemon.state.sessions.find((x) => x.id === "sess_1");
    if (!base || !session) throw new Error("no fixture");
    session.spent = { usdMicro: 56_250, chfMicro: 45_000 };
    const step = { usdMicro: 18_750, chfMicro: 15_000 };
    harness.daemon.state.events = harness.daemon.state.events.filter(
      (e) => e.sessionId !== "sess_1",
    );
    harness.daemon.state.events.push(
      {
        ...base,
        id: "ev_a",
        seq: 1,
        type: "task.finished",
        text: 'The coder finished "Write the scope" (CHF 0.01).',
        payload: { taskId: "t1", title: "Write the scope", costUsdMicro: 18_750 },
        cost: step,
        // Where the daemon says it starts (A01: the page says a part only there).
        costQuote: "CHF 0.01",
        costQuoteAt: 'The coder finished "Write the scope" ('.length,
        audience: "person",
        level: "info",
      },
      {
        ...base,
        id: "ev_review",
        seq: 2,
        type: "critic.review",
        text: "Critic review of the work (a light review): approved, grade 90, 0 findings, CHF 0.01.",
        payload: { reviewId: "rev_9", costUsdMicro: 18_750 },
        cost: step,
        costQuote: "CHF 0.01",
        costQuoteAt: "Critic review of the work (a light review): approved, grade 90, 0 findings, "
          .length,
        audience: "detail",
        level: "info",
      },
      {
        ...base,
        id: "ev_verdict",
        seq: 3,
        type: "critic.verdict",
        text: 'The critic approved "Write the scope".',
        payload: { taskId: "t1", reviewId: "rev_9", decision: "approve" },
        cost: step,
        detailCost: { usdMicro: 0, chfMicro: 0 },
        audience: "person",
        level: "info",
      },
      {
        ...base,
        id: "ev_b",
        seq: 4,
        type: "task.finished",
        text: 'The coder finished "Add the index" (CHF 0.01).',
        payload: { taskId: "t2", title: "Add the index", costUsdMicro: 18_750 },
        cost: step,
        costQuote: "CHF 0.01",
        costQuoteAt: 'The coder finished "Add the index" ('.length,
        audience: "person",
        level: "info",
      },
    );
    renderApp("/sessions/sess_1", harness);
    const log = await screen.findByTestId("event-log");
    await waitFor(() => expect(log).toHaveTextContent("Add the index"));
    const spentShown = () => {
      const header = screen.getByTestId("session-spend").textContent ?? "";
      return centimes(/CHF \d+\.\d\d/.exec(header)?.[0] ?? "");
    };
    // A01 (ADR 0008 amendment of 2026-12-09): the session's CHF 0.045 reads CHF 0.04, cut to whole
    // centimes, and the lines' parts of it (CHF 0.01, 0.02 and 0.01) add up to it (before: CHF
    // 0.05, half-up, and each step's own words said CHF 0.02).
    expect(spentShown()).toBe(4);
    const read = () => {
      const rows = screen.getAllByTestId("event-row");
      const figures = rows.map(rowFigure).filter(Boolean);
      for (const row of rows) {
        // A line says one figure: its text's own figure is the one beside it.
        const said = new Set(
          [...(row.textContent ?? "").matchAll(/(?:less than )?CHF \d+\.\d\d/g)].map((m) => m[0]),
        );
        expect(said.size, row.textContent ?? "").toBeLessThanOrEqual(1);
      }
      return figures;
    };
    const personFigures = read();
    expect(personFigures, personFigures.join(" + ")).toHaveLength(3);
    expect(
      personFigures.reduce((sum, f) => sum + centimes(f), 0),
      personFigures.join(" + "),
    ).toBe(spentShown());

    await user.click(screen.getByTestId("details-toggle"));
    await waitFor(() => expect(log).toHaveTextContent("Critic review of the work"));
    const detailFigures = read();
    expect(detailFigures, detailFigures.join(" + ")).toHaveLength(3);
    expect(
      detailFigures.reduce((sum, f) => sum + centimes(f), 0),
      detailFigures.join(" + "),
    ).toBe(spentShown());
  });
});

/**
 * fixup3 live-early (R3; review2 live-early): a run paused at its budget says what it spent
 * inside its sentence, before the room kept for its review, which here reads the same CHF 0.03.
 * After a priced task (CHF 0.0475 of the session), the guide's CHF 0.0252 is CHF 0.02 of the
 * session's CHF 0.07: its line read "it spent CHF 0.03" beside that CHF 0.02, and "Tasks in this
 * session" said CHF 0.03 for it, the tasks adding up to CHF 0.08. The line's words now say the
 * figure beside it (the daemon's `costQuote` and `costQuoteAt`, from `costQuoteOf`), the room
 * kept for its review keeps its own figure, and the task's row says what its lines say. The
 * daemon's figures from a real run: real-daemon-session-log-money.test.ts.
 */
describe("fixup3 live-early: a paused run's line and 'Tasks in this session' say the figure beside the line (R3)", () => {
  const centimes = (words: string) => {
    const m = /CHF (\d+)\.(\d\d)/.exec(words);
    return m && !/less than CHF 0\.01/.test(words) ? Number(m[1]) * 100 + Number(m[2]) : 0;
  };
  const rowFigure = (row: HTMLElement) => {
    const all = [...(row.textContent ?? "").matchAll(/(?:less than )?CHF \d+\.\d\d/g)];
    return all.length > 0 ? (all[all.length - 1]?.[0] ?? "") : "";
  };

  it("with Details off and on, the paused line says it spent the figure beside it, and the task's row says the same", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    const base = harness.daemon.state.events.find((e) => e.sessionId === "sess_1");
    const session = harness.daemon.state.sessions.find((x) => x.id === "sess_1");
    if (!base || !session) throw new Error("no fixture");
    // At 0.80: CHF 0.028768 for Alpha's run, CHF 0.018732 for its review, CHF 0.025243 for the
    // guide's run (the review2 run's figures): CHF 0.072743 in all.
    session.spent = { usdMicro: 90_929, chfMicro: 72_743 };
    const run = { usdMicro: 35_960, chfMicro: 28_768 };
    const review = { usdMicro: 23_415, chfMicro: 18_732 };
    const guide = { usdMicro: 31_554, chfMicro: 25_243 };
    const pausedText =
      '"Write the guide" paused before its budget of CHF 0.06 ran out: it spent CHF 0.02 and listed 2 things left to do; CHF 0.03 is kept for its review.';
    const pausedPayload = {
      taskId: "task_g",
      title: "Write the guide",
      outcome: "paused",
      costUsdMicro: guide.usdMicro,
    };
    harness.daemon.state.events = harness.daemon.state.events.filter(
      (e) => e.sessionId !== "sess_1",
    );
    harness.daemon.state.events.push(
      {
        ...base,
        id: "ev_alpha",
        seq: 1,
        type: "task.finished",
        text: 'The coder finished "Alpha page" (CHF 0.02).',
        payload: { taskId: "task_a", title: "Alpha page", costUsdMicro: run.usdMicro },
        cost: run,
        costQuote: "CHF 0.02",
        costQuoteAt: 'The coder finished "Alpha page" ('.length,
        audience: "person",
        level: "info",
      },
      {
        ...base,
        id: "ev_review",
        seq: 2,
        type: "critic.review",
        text: "Critic review of the work (a light review): accepted, grade 86, 0 findings, CHF 0.01.",
        payload: { reviewId: "rev_a", costUsdMicro: review.usdMicro },
        cost: review,
        costQuote: "CHF 0.01",
        costQuoteAt: "Critic review of the work (a light review): accepted, grade 86, 0 findings, "
          .length,
        audience: "detail",
        level: "info",
      },
      {
        ...base,
        id: "ev_verdict",
        seq: 3,
        type: "critic.verdict",
        text: 'The critic accepted "Alpha page".',
        payload: { taskId: "task_a", reviewId: "rev_a", decision: "accept" },
        cost: { usdMicro: 0, chfMicro: 0 },
        lineCost: review,
        audience: "person",
        level: "info",
      },
      {
        ...base,
        id: "ev_guide",
        seq: 4,
        type: "task.finished",
        text: pausedText,
        payload: pausedPayload,
        cost: guide,
        // The daemon's words for where the line says its own spend (`eventView`).
        ...(costQuoteOf("task.finished", pausedPayload, guide.usdMicro, "CHF 0.02", pausedText) ??
          {}),
        audience: "person",
        level: "warning",
      },
    );
    harness.daemon.state.sessionTasks.sess_1 = [
      {
        id: "task_a",
        title: "Alpha page",
        projectId: "proj_atlas",
        here: "Done",
        now: null,
        spent: { usdMicro: run.usdMicro + review.usdMicro, chfMicro: 47_500 },
        spentWords: "CHF 0.04",
      },
      {
        id: "task_g",
        title: "Write the guide",
        projectId: "proj_atlas",
        here: "Paused at its budget",
        now: null,
        spent: guide,
        spentWords: "CHF 0.02",
      },
    ];
    renderApp("/sessions/sess_1", harness);
    const log = await screen.findByTestId("event-log");
    await waitFor(() => expect(log).toHaveTextContent("Write the guide"));
    const header = () =>
      centimes(
        /CHF \d+\.\d\d/.exec(screen.getByTestId("session-spend").textContent ?? "")?.[0] ?? "",
      );
    expect(header()).toBe(7);
    const guideRow = () => {
      const row = screen
        .getAllByTestId("event-row")
        .find((r) => (r.textContent ?? "").includes("paused before its budget"));
      if (!row) throw new Error("no paused line");
      return row;
    };
    const taskRows = await screen.findAllByTestId("session-task");
    const taskSpent = (title: string) => {
      const row = taskRows.find((r) => (r.textContent ?? "").includes(title));
      return row ? (within(row).queryByTestId("session-task-spent")?.textContent ?? "") : "";
    };
    for (const details of [false, true]) {
      if (details) {
        await user.click(screen.getByTestId("details-toggle"));
        await waitFor(() => expect(log).toHaveTextContent("Critic review of the work"));
      }
      const row = guideRow();
      const beside = rowFigure(row);
      // A01 (ADR 0008 amendment of 2026-12-09): the running total cut to whole centimes (CHF 0.04
      // after Alpha's run and review, CHF 0.07 after the guide), so the guide's part is CHF 0.03
      // where its own figure reads CHF 0.02 (before, half-up: CHF 0.05 and 0.07, its part CHF
      // 0.02 where its own figure read CHF 0.03). Either way its sentence says its part.
      expect(beside, row.textContent ?? "").toBe("CHF 0.03");
      // What its sentence says it spent is the figure beside it ...
      expect(row.textContent, row.textContent ?? "").toContain(
        `: it spent ${beside} and listed 2 things left to do`,
      );
      // ... and the room kept for its review and its budget keep their own figures.
      expect(row.textContent).toContain("; CHF 0.03 is kept for its review.");
      expect(row.textContent).toContain("its budget of CHF 0.06 ran out");
      const figures = screen.getAllByTestId("event-row").map(rowFigure).filter(Boolean);
      expect(
        figures.reduce((s, f) => s + centimes(f), 0),
        figures.join(" + "),
      ).toBe(header());
      // "Tasks in this session": each task says what its lines say, and the tasks add up to the
      // session's spend (no line here is of no task).
      expect(taskSpent("Write the guide")).toBe(beside);
      expect(taskSpent("Alpha page")).toBe("CHF 0.04");
      expect(centimes(taskSpent("Write the guide")) + centimes(taskSpent("Alpha page"))).toBe(
        header(),
      );
    }
  });
});

/**
 * w8h-own-devices-rest, wave 8 (W8g-od2-sessionpage, never cut: a false sentence). The session
 * page of a session the person's other computer runs (reached through 'Open the running
 * session') read "Working" and "Live" and offered Stop after this task and Stop now for a gone
 * computer's session, which this computer cannot stop. Now it says the daemon's sentence of
 * where it runs; a gone computer's session reads when it was last seen, with no "Live". The fake
 * daemon answers as the daemon does (real-daemon-core.test.ts 'w8h-own-devices-rest, wave 8: a
 * session on your other computer offers no stop this computer cannot do').
 */
describe("w8h-own-devices-rest, wave 8: the page of a session on your other computer (W8g-od2-sessionpage)", () => {
  const start = async (harness: ReturnType<typeof createHarness>) => {
    const { session } = await harness.client.startSession({
      agentId: "agent_alice",
      projectId: "proj_atlas",
    });
    if (!session) throw new Error("the fake daemon started no session");
    return session;
  };

  it("gone: it reads when its computer was last seen, never Working or Live, and offers no stop", async () => {
    const harness = createHarness({ eventDelayMs: 60_000 });
    const session = await start(harness);
    harness.daemon.state.goneElsewhere = { [session.id]: "2026-11-30T09:05:00.000Z" };
    renderApp(`/sessions/${session.id}`, harness);
    const header = await screen.findByTestId("session-header");
    expect(await within(header).findByTestId("session-elsewhere")).toHaveTextContent(
      "Your other computer was last seen at 09:05: its session ends when Forerunner starts there again, or goes on if it wakes.",
    );
    expect(within(header).getByTestId("session-status")).toHaveTextContent(
      "On your other computer, last seen at 09:05",
    );
    expect(header).not.toHaveTextContent("Working");
    // No "Live" badge: nothing here streams its work.
    expect(within(header).queryByTestId("stream-mode")).toBeNull();
    expect(within(header).queryByTestId("stop-now")).toBeNull();
    expect(within(header).queryByTestId("stop-after-task")).toBeNull();
    expect(within(header).getByTestId("current-task-label")).toHaveTextContent(
      "Its task when last seen",
    );
  });

  it("gone: the project's header offers Open the session, never Open running session", async () => {
    const harness = createHarness({ eventDelayMs: 60_000 });
    const session = await start(harness);
    harness.daemon.state.goneElsewhere = { [session.id]: "2026-11-30T09:05:00.000Z" };
    renderApp("/projects/proj_atlas/tasks", harness);
    const open = await screen.findByTestId("open-running-session");
    expect(open).toHaveTextContent(/^Open the session$/);
    expect(document.body).not.toHaveTextContent("Open running session");
    // The card carries where it runs (the status line's own label is real-daemon-core.test.ts's).
    expect((await harness.client.project("proj_atlas")).working?.elsewhere).toBe("gone");
  });

  it("seen lately: it reads Working, says it runs on your other computer, and offers no stop", async () => {
    const harness = createHarness({ eventDelayMs: 60_000 });
    const session = await start(harness);
    harness.daemon.state.runsElsewhere = { [session.id]: "pc" };
    renderApp(`/sessions/${session.id}`, harness);
    const header = await screen.findByTestId("session-header");
    expect(await within(header).findByTestId("session-elsewhere")).toHaveTextContent(
      "This session runs on your other computer, not on this one, so it keeps running.",
    );
    expect(within(header).getByTestId("session-status")).toHaveTextContent("Working");
    expect(within(header).queryByTestId("stop-now")).toBeNull();
    expect(within(header).queryByTestId("stop-after-task")).toBeNull();
    expect(within(header).getByTestId("current-task-label")).toHaveTextContent("Current task");
  });

  it("this computer's own session keeps its two stops and no such line", async () => {
    const harness = createHarness({ eventDelayMs: 60_000 });
    const session = await start(harness);
    renderApp(`/sessions/${session.id}`, harness);
    const header = await screen.findByTestId("session-header");
    expect(await within(header).findByTestId("stop-now")).toBeInTheDocument();
    expect(within(header).getByTestId("stop-after-task")).toBeInTheDocument();
    expect(within(header).queryByTestId("session-elsewhere")).toBeNull();
  });
});

/**
 * A01 (W8j-lce-quotematch, W8j-lce-stopquote; ADR 0008 amendment of 2026-12-09): the session page
 * says each line's part of the spend where the line's own sentence says its figure, and nowhere
 * else. At 0.80, a pause line of an older wording whose only figure is its task's title ('"Fix:
 * it spent CHF 9.99" paused at a budget.'), a failed run whose words end with a figure ('...
 * (CHF 0.03).'), and a run that says "this run spent CHF 0.12, CHF 0.13 in all" whose part is
 * CHF 0.13. Before: the title read "Fix: it spent less than CHF 0.01", the model's words "(CHF
 * 0.04)", and the run "this run spent CHF 0.13, CHF 0.13 in all". The daemon's view of each line
 * is its own `costQuoteOf`, as `eventView` serves it (packages/runtime/test/quote-anchor.test.ts).
 */
describe("A01: the page says a line's part only where its own sentence says its figure (W8j-lce-quotematch, W8j-lce-stopquote)", () => {
  it("a title and the model's words stay as written, and a run's figure never reads as its task's in all", async () => {
    const harness = createHarness();
    const base = harness.daemon.state.events.find((e) => e.sessionId === "sess_1");
    const session = harness.daemon.state.sessions.find((x) => x.id === "sess_1");
    if (!base || !session) throw new Error("no fixture");
    // At 0.80: CHF 0.0095, CHF 0.0380 and CHF 0.1255; CHF 0.1730 in all.
    session.spent = { usdMicro: 216_250, chfMicro: 173_000 };
    const fix = { usdMicro: 11_875, chfMicro: 9_500 };
    const price = { usdMicro: 47_500, chfMicro: 38_000 };
    const guide = { usdMicro: 156_875, chfMicro: 125_500 };
    const line = (
      id: string,
      seq: number,
      payload: Record<string, unknown>,
      cost: { usdMicro: number; chfMicro: number },
      text: string,
    ) => ({
      ...base,
      id,
      seq,
      type: "task.finished",
      text,
      payload,
      cost,
      ...(costQuoteOf(
        "task.finished",
        payload,
        cost.usdMicro,
        `CHF 0.${String(Math.floor(cost.chfMicro / 10_000)).padStart(2, "0")}`,
        text,
      ) ?? {}),
      audience: "person" as const,
      level: "info" as const,
    });
    harness.daemon.state.events = harness.daemon.state.events.filter(
      (e) => e.sessionId !== "sess_1",
    );
    harness.daemon.state.events.push(
      line(
        "ev_fix",
        1,
        {
          taskId: "task_f",
          title: "Fix: it spent CHF 9.99",
          outcome: "paused",
          summary: "The run paused at a budget.",
          costUsdMicro: fix.usdMicro,
        },
        fix,
        '"Fix: it spent CHF 9.99" paused at a budget.',
      ),
      line(
        "ev_price",
        2,
        {
          taskId: "task_p",
          title: "Price list",
          specialist: "coder",
          outcome: "failed",
          summary: 'The coder finished "Price list" (CHF 0.03).',
          costUsdMicro: price.usdMicro,
        },
        price,
        '"Price list" failed: The coder finished "Price list" (CHF 0.03).',
      ),
      line(
        "ev_guide",
        3,
        {
          taskId: "task_g",
          title: "Write the guide",
          specialist: "coder",
          outcome: "paused",
          summary:
            "The run paused before its budget of CHF 0.30 ran out: this run spent CHF 0.12, CHF 0.13 in all, and listed 2 things left to do.",
          costUsdMicro: guide.usdMicro,
        },
        guide,
        '"Write the guide" paused before its budget of CHF 0.30 ran out: this run spent CHF 0.12, CHF 0.13 in all, and listed 2 things left to do.',
      ),
    );
    renderApp("/sessions/sess_1", harness);
    const log = await screen.findByTestId("event-log");
    await waitFor(() => expect(log).toHaveTextContent("Write the guide"));
    expect(screen.getByTestId("session-spend")).toHaveTextContent("CHF 0.17");
    const row = (words: string) => {
      const found = screen
        .getAllByTestId("event-row")
        .find((r) => (r.textContent ?? "").includes(words));
      if (!found) throw new Error(`no line with ${words}`);
      return found.textContent ?? "";
    };
    // The title the person wrote, whole.
    expect(row("paused at a budget")).toContain('"Fix: it spent CHF 9.99" paused at a budget.');
    // The model's words as it wrote them, beside the run's part of the spend (CHF 0.04).
    expect(row("Price list")).toContain('failed: The coder finished "Price list" (CHF 0.03).');
    expect(row("Price list")).toContain("CHF 0.04");
    // The run's part reaches the task's in all: one figure, never "CHF 0.13, CHF 0.13 in all".
    const guideText = row("Write the guide");
    expect(guideText).toContain(
      '"Write the guide" paused before its budget of CHF 0.30 ran out: it spent CHF 0.13 and listed 2 things left to do.',
    );
    expect(guideText).not.toContain("in all");
  });
});
