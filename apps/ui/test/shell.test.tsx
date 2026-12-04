import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import { createClient, type SessionView } from "../src/api/client.ts";
import type { EventSourceLike } from "../src/api/sse.ts";
import { storageKey } from "../src/lib/storage.ts";
import { AppRoutes } from "../src/routes.tsx";
import { buildCommands, filterCommands } from "../src/shell/commands.ts";
import { createSequenceMatcher } from "../src/shell/shortcuts.ts";
import { AppProvider } from "../src/store/context.tsx";
import { createHarness, fetchFromApp, postedCalls, renderApp, testConfig } from "./helpers.tsx";

describe("keyboard sequence matcher", () => {
  it("matches g h / g i / g s inside the window and ignores text fields", () => {
    const m = createSequenceMatcher(undefined, 1000);
    expect(m.press({ key: "g" }, 0)).toBeNull();
    expect(m.press({ key: "h" }, 100)).toBe("go.home");
    expect(m.press({ key: "g" }, 200)).toBeNull();
    expect(m.press({ key: "i" }, 1500)).toBeNull(); // window expired
    expect(m.press({ key: "g" }, 2000)).toBeNull();
    expect(m.press({ key: "s" }, 2100)).toBe("go.settings");
    expect(m.press({ key: "g", inField: true }, 3000)).toBeNull();
    expect(m.press({ key: "i" }, 3100)).toBeNull();
    expect(m.press({ key: "?" }, 4000)).toBe("help");
    expect(m.press({ key: "k", ctrlKey: true, inField: true }, 5000)).toBe("palette");
    expect(m.press({ key: "k", metaKey: true }, 5000)).toBe("palette");
    expect(m.press({ key: "Escape" }, 6000)).toBe("escape");
  });
});

describe("command palette commands", () => {
  it("filters by every word of the query", () => {
    const harness = createHarness();
    harness.store.dispatch({
      type: "projects",
      projects: [
        {
          id: "p1",
          name: "Atlas",
          goal: "",
          stage: "build",
          status: "active",
          autonomyLevel: 2,
          nextMilestone: null,
          health: "good",
          spend: { usdMicro: 0, chfMicro: 0 },
          budget: { usdMicro: 0, chfMicro: 0 },
          waitingOnYou: 0,
          latestCriticGrade: null,
          lastSessionAt: null,
          active: true,
        },
      ],
    });
    const commands = buildCommands({
      state: harness.store.getState(),
      navigate: () => {},
      setActiveProject: () => {},
      setTheme: () => {},
      openNewProject: () => {},
      openShortcuts: () => {},
    });
    expect(filterCommands(commands, "switch atlas").map((c) => c.id)).toEqual(["project.p1"]);
    expect(filterCommands(commands, "go inbox").map((c) => c.id)).toEqual(["nav.inbox"]);
    expect(filterCommands(commands, "change log").map((c) => c.id)).toEqual(["nav.changes"]);
    expect(filterCommands(commands, "response times").map((c) => c.id)).toEqual([
      "nav.performance",
    ]);
    expect(filterCommands(commands, "updates").map((c) => c.id)).toEqual(["nav.updates"]);
    expect(filterCommands(commands, "").length).toBe(commands.length);
  });
});

describe("Shell", () => {
  it("switches project from the command palette", async () => {
    const user = userEvent.setup();
    renderApp("/");
    await waitFor(() => expect(screen.getByTestId("active-project")).toHaveTextContent("Atlas"));
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    const palette = await screen.findByTestId("command-palette");
    await user.type(within(palette).getByTestId("command-input"), "switch beacon");
    await user.keyboard("{Enter}");
    await waitFor(() => expect(screen.getByTestId("active-project")).toHaveTextContent("Beacon"));
    expect(screen.getByTestId("project-header")).toHaveTextContent("Beacon");
    expect(screen.queryByTestId("command-palette")).not.toBeInTheDocument();
  });

  it("navigates with g i and g h, opens help with ?", async () => {
    renderApp("/");
    await screen.findAllByTestId("project-card");
    fireEvent.keyDown(window, { key: "g" });
    fireEvent.keyDown(window, { key: "i" });
    expect(await screen.findByRole("heading", { name: "Inbox" })).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "g" });
    fireEvent.keyDown(window, { key: "h" });
    expect(await screen.findByRole("heading", { name: "Projects" })).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "?" });
    expect(await screen.findByTestId("shortcuts-help")).toHaveTextContent("Go to Inbox");
  });

  it("navigates to the change log, performance and updates with g c, g t and g u", async () => {
    renderApp("/");
    await screen.findAllByTestId("project-card");
    fireEvent.keyDown(window, { key: "g" });
    fireEvent.keyDown(window, { key: "c" });
    expect(await screen.findByRole("heading", { name: "Changes" })).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "g" });
    fireEvent.keyDown(window, { key: "t" });
    expect(await screen.findByRole("heading", { name: "Performance" })).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "g" });
    fireEvent.keyDown(window, { key: "u" });
    expect(await screen.findByRole("heading", { name: "Updates" })).toBeInTheDocument();
  });

  it("the bar is Home, Inbox, More and the Settings gear; the other screens are one click away under More (design §3.1, §6)", async () => {
    const user = userEvent.setup();
    renderApp("/");
    await screen.findAllByTestId("project-card");
    const nav = screen.getByTestId("main-nav");
    expect(
      within(nav)
        .getAllByRole("link")
        .map((l) => l.textContent?.replace(/\d+$/, "")),
    ).toEqual(["Home", "Inbox"]);
    expect(nav).not.toHaveTextContent(/Memory|Extensions|Changes|Performance|Updates/);
    await user.click(within(nav).getByTestId("more-nav"));
    const more = await screen.findByTestId("more-menu");
    expect(
      within(more)
        .getAllByRole("menuitem")
        .map((l) => l.textContent),
    ).toEqual(["Memory", "Extensions", "Changes", "Performance", "Updates"]);
    await user.click(within(more).getByText("Changes"));
    expect(await screen.findByRole("heading", { name: "Changes" })).toBeInTheDocument();
    await user.click(screen.getByRole("link", { name: "Settings" }));
    expect(await screen.findByRole("heading", { name: "Settings" })).toBeInTheDocument();
  });

  it("switches project from the header dropdown", async () => {
    const user = userEvent.setup();
    renderApp("/");
    await waitFor(() => expect(screen.getByTestId("active-project")).toHaveTextContent("Atlas"));
    await user.click(screen.getByTestId("active-project"));
    const switcher = await screen.findByTestId("project-switcher");
    await user.click(within(switcher).getByText("Beacon"));
    await waitFor(() => expect(screen.getByTestId("active-project")).toHaveTextContent("Beacon"));
  });

  it("Stop all shows only while a session runs, asks once, and the stopped bar allows sessions again (design §3.1)", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    renderApp("/", harness, { pollIntervalMs: 40 });
    await screen.findAllByTestId("project-card");
    // Nothing runs: no red Stop all.
    expect(screen.queryByTestId("kill-switch")).toBeNull();
    const running = { ...harness.daemon.state.sessions[0], id: "sess_live", status: "running" };
    harness.daemon.state.sessions.push(running as (typeof harness.daemon.state.sessions)[0]);
    // d1109-run-visible: Stop all is in the run indicator's Stop menu, under the header (it
    // was a red 'Stop all (1 running)' at the header's end).
    await user.click(
      within(await screen.findByTestId("run-indicator-bar")).getByTestId("run-stop"),
    );
    expect(screen.getByTestId("kill-switch")).toHaveTextContent(/^Stop all/);
    await user.click(screen.getByTestId("kill-switch"));
    // It asks once, with what it does; nothing is sent before the confirmation.
    expect(await screen.findByTestId("kill-confirm")).toHaveTextContent(
      "Stops every running session now. No session starts until you allow it again.",
    );
    expect(postedCalls(harness, "/kill")).toHaveLength(0);
    await user.click(screen.getByTestId("kill-confirm-stop"));
    await waitFor(() => expect(postedCalls(harness, "/kill")).toHaveLength(1));
    expect(postedCalls(harness, "/kill")[0]?.body).toMatchObject({ scope: "all" });
    expect(await screen.findByTestId("kill-banner")).toHaveTextContent("Sessions are stopped.");
    expect(screen.queryByTestId("kill-switch")).toBeNull();
    await user.click(screen.getByTestId("kill-resume"));
    await waitFor(() => expect(postedCalls(harness, "/kill/resume")).toHaveLength(1));
    await waitFor(() => expect(screen.queryByTestId("kill-banner")).toBeNull());
  });

  it("persists the active project and the theme per install", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    renderApp("/settings", harness);
    await waitFor(() =>
      expect(harness.storage.get(storageKey("test", "activeProject"))).toBe("proj_atlas"),
    );
    await user.selectOptions(await screen.findByTestId("theme-select"), "dark");
    expect(harness.storage.get(storageKey("test", "theme"))).toBe("dark");
    expect(document.documentElement.dataset.theme).toBe("dark");
    await user.selectOptions(screen.getByTestId("theme-select"), "light");
    expect(document.documentElement.dataset.theme).toBe("light");
  });
});

/** A harness whose daemon can stop answering, or answer 401, while the app runs (U-071). */
function switchableHarness() {
  const harness = createHarness();
  const daemon = { mode: "up" as "up" | "gone" | "refuses" };
  const inner = fetchFromApp(harness.daemon.app);
  const client = createClient(testConfig(), async (input, init) => {
    if (daemon.mode === "gone") throw new TypeError("fetch failed");
    if (daemon.mode === "refuses") {
      return new Response(JSON.stringify({ code: "unauthorized", message: "bad token" }), {
        status: 401,
        headers: { "content-type": "application/json" },
      });
    }
    return inner(input, init);
  });
  return { ...harness, client, daemon, fake: harness.daemon };
}

function renderSwitchable(h: ReturnType<typeof switchableHarness>, pollIntervalMs: number) {
  const streamOptions = { pollIntervalMs };
  return render(
    <AppProvider client={h.client} store={h.store} streamOptions={streamOptions}>
      <MemoryRouter initialEntries={["/"]}>
        <AppRoutes />
      </MemoryRouter>
    </AppProvider>,
  );
}

describe("the header's connection status follows the daemon (U-071)", () => {
  it("says not connected with a Retry when the daemon stops answering, and connected when it answers again", async () => {
    const h = switchableHarness();
    renderSwitchable(h, 40);
    await waitFor(() =>
      expect(screen.getByTestId("connection-status")).toHaveTextContent(/^connected/),
    );
    expect(screen.queryByTestId("connection-retry")).not.toBeInTheDocument();

    h.daemon.mode = "gone";
    await waitFor(() =>
      expect(screen.getByTestId("connection-status")).toHaveTextContent("not connected"),
    );
    expect(screen.getByTestId("connection-retry")).toHaveTextContent("Retry");
    expect(screen.getByTestId("not-connected")).toHaveTextContent(
      "Not connected. Forerunner's background service does not answer. The app tries again every few seconds.",
    );

    h.daemon.mode = "up";
    await waitFor(() =>
      expect(screen.getByTestId("connection-status")).toHaveTextContent(/^connected/),
    );
    expect(screen.queryByTestId("not-connected")).not.toBeInTheDocument();
    expect(screen.queryByTestId("connection-retry")).not.toBeInTheDocument();
  });

  it("says not connected when the daemon refuses the window's key (401), with what to do", async () => {
    const h = switchableHarness();
    renderSwitchable(h, 40);
    await waitFor(() =>
      expect(screen.getByTestId("connection-status")).toHaveTextContent(/^connected/),
    );
    h.daemon.mode = "refuses";
    await waitFor(() =>
      expect(screen.getByTestId("connection-status")).toHaveTextContent("not connected"),
    );
    expect(screen.getByTestId("not-connected")).toHaveTextContent(
      "refused this window's key: close Forerunner and open it again.",
    );
  });

  it("Retry connects at once when the daemon was not there at the start", async () => {
    const user = userEvent.setup();
    const h = switchableHarness();
    h.daemon.mode = "gone";
    // A slow automatic retry, so the click is what reconnects.
    renderSwitchable(h, 60_000);
    await waitFor(() =>
      expect(screen.getByTestId("connection-status")).toHaveTextContent("not connected"),
    );
    h.daemon.mode = "up";
    await user.click(screen.getByTestId("connection-retry"));
    await waitFor(() =>
      expect(screen.getByTestId("connection-status")).toHaveTextContent(/^connected/),
    );
    expect(await screen.findAllByTestId("project-card")).not.toHaveLength(0);
  });
});

/**
 * w8j-carried-rest, wave 8 (W8i-rv8-connectedpill, never cut: a false status). On the bench the
 * header's pill stayed a green "connected" while Forerunner's background service was stopped
 * (review of w8i-redo-tests, walk B, screens 14-15; again right after Quit in the w8j-quit-wait
 * fixup): a page with the live stream open heard that the stream dropped, but only a stream
 * closed for good, or three drops in a row, made it ask the service, so a browser that kept
 * reconnecting showed "connected" with the service gone. A dropped stream now asks /health at
 * once: no answer is "not connected" within a moment, and the next answer "connected" again.
 */
describe("w8j-carried-rest, wave 8: the connection pill follows the live stream (W8i-rv8-connectedpill)", () => {
  type Source = EventSourceLike & { lose: () => void; open: () => void };
  function sources() {
    const made: Source[] = [];
    const factory = (_url: string) => {
      const es: Source = {
        readyState: 0,
        onerror: null,
        onopen: null,
        addEventListener() {},
        close() {
          (es as { readyState: number }).readyState = 2;
        },
        // The socket dropped: a browser's EventSource says error and stays CONNECTING (0) while
        // it tries again by itself.
        lose() {
          (es as { readyState: number }).readyState = 0;
          es.onerror?.(new Event("error"));
        },
        open() {
          (es as { readyState: number }).readyState = 1;
          es.onopen?.(new Event("open"));
        },
      };
      made.push(es);
      queueMicrotask(() => {
        if (es.readyState === 0) es.open();
      });
      return es;
    };
    return { factory, made };
  }

  function renderLive(h: ReturnType<typeof switchableHarness>, factory: (url: string) => Source) {
    // A slow poll and SSE retry: what turns the pill is the dropped stream, not a poll.
    const streamOptions = { pollIntervalMs: 2000, retrySseMs: 60_000, eventSource: factory };
    return render(
      <AppProvider client={h.client} store={h.store} streamOptions={streamOptions}>
        <MemoryRouter initialEntries={["/"]}>
          <AppRoutes />
        </MemoryRouter>
      </AppProvider>,
    );
  }

  const healthReads = (h: ReturnType<typeof switchableHarness>) =>
    h.fake.state.gets.filter((path) => path === "/health").length;

  it("a dropped stream with the service gone reads 'not connected' at once, and 'connected' when it answers again", async () => {
    const h = switchableHarness();
    const live = sources();
    renderLive(h, live.factory);
    await waitFor(() =>
      expect(screen.getByTestId("connection-status")).toHaveTextContent(/^connected$/),
    );
    expect(live.made.length).toBeGreaterThan(0);

    // The service stops: the open stream drops and the browser keeps trying.
    h.daemon.mode = "gone";
    (live.made[live.made.length - 1] as Source).lose();
    await waitFor(() =>
      expect(screen.getByTestId("connection-status")).toHaveTextContent("not connected"),
    );
    expect(screen.getByTestId("not-connected")).toHaveTextContent(
      "Not connected. Forerunner's background service does not answer.",
    );

    // The service is back: the next check (every 2 s here, 5 s in the app) says so.
    h.daemon.mode = "up";
    await waitFor(
      () => expect(screen.getByTestId("connection-status")).toHaveTextContent(/^connected/),
      { timeout: 10_000 },
    );
    expect(screen.queryByTestId("not-connected")).not.toBeInTheDocument();
  }, 20_000);

  it("a dropped stream while the service still answers stays 'connected' and goes on live", async () => {
    const h = switchableHarness();
    const live = sources();
    renderLive(h, live.factory);
    await waitFor(() =>
      expect(screen.getByTestId("connection-status")).toHaveTextContent(/^connected$/),
    );
    const stream = live.made[live.made.length - 1] as Source;
    const before = healthReads(h);
    stream.lose();
    // The drop asks the service once; it answers, so nothing says it is gone.
    await waitFor(() => expect(healthReads(h)).toBeGreaterThan(before));
    expect(screen.getByTestId("connection-status")).not.toHaveTextContent("not connected");
    expect(screen.queryByTestId("not-connected")).not.toBeInTheDocument();
    // The browser's own retry opens the stream again: live, not polling.
    stream.open();
    await waitFor(() =>
      expect(screen.getByTestId("connection-status")).toHaveTextContent(/^connected$/),
    );
    expect(live.made).toHaveLength(1);
  });
});

/**
 * w8j-plain-words, wave 8 (W8j-fxcr-stalerun, never cut: a false sentence after Quit). On the
 * bench, with the app still open after Forerunner was closed, the pill said "not connected" while
 * Working now and the run bar still showed "Notes site two · picks the next task, just started"
 * with a pulsing dot, its minutes and a red Stop: the store had that session ended at Quit, and the
 * page kept the last rows it was sent. While the service does not answer, what runs is not known:
 * the entries stay as the last known, without dot, minutes or Stop, under one line that says so;
 * Working now's heading reads "Last known" and the window's title names no run. As soon as the
 * service answers, what runs is read again.
 */
describe("w8j-plain-words, wave 8: a run the page cannot see is not said to run (W8j-fxcr-stalerun)", () => {
  type Source = EventSourceLike & { lose: () => void };
  function liveSources() {
    const made: Source[] = [];
    const factory = (_url: string) => {
      const es: Source = {
        readyState: 0,
        onerror: null,
        onopen: null,
        addEventListener() {},
        close() {
          (es as { readyState: number }).readyState = 2;
        },
        // The socket dropped: the browser's EventSource says error and tries again by itself.
        lose() {
          (es as { readyState: number }).readyState = 0;
          es.onerror?.(new Event("error"));
        },
      };
      made.push(es);
      queueMicrotask(() => {
        (es as { readyState: number }).readyState = 1;
        es.onopen?.(new Event("open"));
      });
      return es;
    };
    return { factory, made };
  }

  it("after Quit the run bar and Working now say the run is not known, with no Stop; when Forerunner answers again the ended session is gone", async () => {
    const h = switchableHarness();
    const base = h.fake.state.sessions[0] as SessionView;
    const live: SessionView = {
      ...base,
      id: "sess_live",
      agentName: "Alice",
      projectId: "proj_atlas",
      status: "running",
      endedAt: null,
      startedAt: new Date(Date.now() - 3.5 * 60_000).toISOString(),
      currentTask: { id: "task_2", title: "Add the search box", specialist: "coder" },
    };
    h.fake.state.sessions.push(live);
    const streams = liveSources();
    // A slow poll and SSE retry: what the page shows follows the dropped stream and the next
    // answer, not a poll's /running.
    render(
      <AppProvider
        client={h.client}
        store={h.store}
        streamOptions={{ pollIntervalMs: 2000, retrySseMs: 60_000, eventSource: streams.factory }}
      >
        <MemoryRouter initialEntries={["/"]}>
          <AppRoutes />
        </MemoryRouter>
      </AppProvider>,
    );
    const bar = await screen.findByTestId("run-indicator-bar");
    await waitFor(() => expect(within(bar).getByTestId("run-stop")).toBeInTheDocument());
    expect(within(bar).getByTestId("run-elapsed")).toBeInTheDocument();
    expect(screen.getByTestId("working-now-heading")).toHaveTextContent("Working now");
    expect(document.title).toBe("● Atlas · Forerunner");

    // Quit: the session ends (Stopped: Forerunner was closed) and the service stops answering;
    // the open stream drops.
    live.status = "stopped";
    live.endedAt = new Date().toISOString();
    h.daemon.mode = "gone";
    (streams.made[streams.made.length - 1] as Source).lose();
    await waitFor(() =>
      expect(screen.getByTestId("connection-status")).toHaveTextContent("not connected"),
    );
    const stale = screen.getByTestId("run-indicator-bar");
    expect(within(stale).getByTestId("run-not-known")).toHaveTextContent(
      "Not known now: Forerunner's background service does not answer.",
    );
    // Before: the dot, "3 min" and a red Stop beside "Atlas · ..." as if it still ran.
    expect(within(stale).queryByTestId("run-stop")).not.toBeInTheDocument();
    expect(within(stale).queryByTestId("run-elapsed")).not.toBeInTheDocument();
    expect(within(stale).getByTestId("run-entry")).toHaveAttribute("data-state", "not-known");
    expect(stale.querySelector(".animate-pulse")).toBeNull();
    expect(screen.getByTestId("working-now-heading")).toHaveTextContent("Last known");
    expect(within(screen.getByTestId("working-now")).queryByTestId("run-stop")).toBeNull();
    expect(document.title).toBe("Forerunner");

    // Forerunner is open again: the next answer reads what runs, and the ended session is gone
    // from the bar and Working now (the stream has not reopened yet).
    h.daemon.mode = "up";
    await waitFor(() => expect(screen.queryByTestId("run-indicator-bar")).not.toBeInTheDocument(), {
      timeout: 10_000,
    });
    expect(screen.queryByTestId("working-now")).not.toBeInTheDocument();
    expect(screen.getByTestId("connection-status")).toHaveTextContent(/^connected/);
    expect(document.title).toBe("Forerunner");
  }, 20_000);
});

/**
 * w8j-plain-words fixup (review B1, its desktop sibling): the store's `blockingCount` holds what
 * the Inbox's "Needs you (N)" counts (every open card, `needsYouCount`), and the header badge
 * says it as "N need(s) you"; the command palette's Go to Inbox hint called the same number
 * "N blocking", a word for a count it is not.
 */
describe("w8j-plain-words, wave 8: the palette's Inbox hint says the badge's count in words (fixup B1)", () => {
  const hintFor = (count: number) => {
    const harness = createHarness();
    harness.store.dispatch({ type: "blockingCount", count });
    const commands = buildCommands({
      state: harness.store.getState(),
      navigate: () => {},
      setActiveProject: () => {},
      setTheme: () => {},
      openNewProject: () => {},
      openShortcuts: () => {},
    });
    return commands.find((c) => c.id === "nav.inbox")?.hint;
  };

  it("names how many need you, never 'blocking'", () => {
    expect(hintFor(3)).toBe("3 need you · g i");
    expect(hintFor(1)).toBe("1 needs you · g i");
    expect(hintFor(0)).toBe("g i");
  });
});
