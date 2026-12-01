import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createClient, type FetchLike } from "../src/api/client.ts";
import type { EventSourceLike, StreamOptions } from "../src/api/sse.ts";
import { memoryStorage } from "../src/lib/storage.ts";
import { formatTime, setPersonZone } from "../src/lib/time.ts";
import { createStore } from "../src/store/store.ts";
import { createFakeDaemon, type FakeDaemonOptions } from "./fake-daemon.ts";
import {
  createHarness,
  fetchFromApp,
  type Harness,
  postedCalls,
  renderApp,
  testConfig,
} from "./helpers.tsx";

/**
 * w8-two-homes, wave 8: state read from `GET /me` before it has answered (L4i-left-3,
 * L4i-left-62). The held harness keeps `/me` back until the test lets it go, as a slow daemon
 * does at the app's start: every other route answers at once.
 */
function heldMeHarness(options: FakeDaemonOptions = {}): Harness & { releaseMe: () => void } {
  const token = "test-token";
  const daemon = createFakeDaemon({ eventDelayMs: 20, tokenDelayMs: 0, ...options, token });
  let releaseMe = () => {};
  const held = new Promise<void>((resolve) => {
    releaseMe = resolve;
  });
  const base = fetchFromApp(daemon.app);
  const fetchImpl: FetchLike = async (input, init) => {
    if (new URL(input).pathname === "/me") await held;
    return base(input, init);
  };
  const config = testConfig(token);
  const client = createClient(config, fetchImpl);
  const storage = memoryStorage();
  const store = createStore(config, storage);
  return { client, store, storage, daemon, releaseMe };
}

/** An `/events` EventSource wired to the fake daemon's frames, open at once. */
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

const TZ = process.env.TZ;
beforeAll(() => {
  process.env.TZ = "UTC";
});
afterEach(() => setPersonZone(null));
afterAll(() => {
  if (TZ === undefined) delete process.env.TZ;
  else process.env.TZ = TZ;
});

describe("w8-two-homes, wave 8: state read from /me before it answers", () => {
  // L4i-left-3: the model watch's answer went as "human" when pressed before /me had answered
  // (`me?.id ?? "human"`), so the decision was recorded for nobody (e2e/updates.spec.ts failed
  // once on it). The press waits for the person: nothing is sent until /me answers, then the
  // person's own id goes over the wire.
  it("the model watch's answer sends nothing until /me answers, then the person's id", async () => {
    const user = userEvent.setup();
    const harness = heldMeHarness();
    renderApp("/updates", harness);
    const latest = await screen.findByTestId("model-watch-latest");
    expect(latest).toHaveAttribute("data-decision", "pending");
    const adopt = within(latest).getByTestId("model-watch-adopt");
    expect(adopt).toBeDisabled();
    for (const id of ["model-watch-ignore", "model-watch-remind", "model-watch-evaluate"]) {
      expect(within(latest).getByTestId(id)).toBeDisabled();
    }
    await user.click(adopt);
    // A few event-loop turns: a press that would send has sent by now.
    await new Promise((r) => setTimeout(r, 50));
    expect(postedCalls(harness, "/model-watch/reports/mw_2/answer")).toHaveLength(0);

    harness.releaseMe();
    await waitFor(() => expect(within(latest).getByTestId("model-watch-adopt")).toBeEnabled());
    await user.click(within(latest).getByTestId("model-watch-adopt"));
    await waitFor(() =>
      expect(postedCalls(harness, "/model-watch/reports/mw_2/answer")).toHaveLength(1),
    );
    expect(postedCalls(harness, "/model-watch/reports/mw_2/answer")[0]?.body).toEqual({
      decision: "adopt",
      by: "human_alice",
      adopt: ["rec_1", "rec_2"],
    });
  });

  // L4i-left-62: the person's zone was set inside the store's reducer and nothing above the
  // routes read it, so a screen already drawn kept the old clock when /me answered with a new
  // zone (a re-read after the setup assistant's save, or after another window's change). The
  // fake's person is in Europe/Zurich; sess_1 started at 19:00 UTC on 19 Oct 2026: 21:00 in
  // Zurich, 15:00 in New York.
  it("a session page on screen follows the person's new zone when /me is read again", async () => {
    const harness = createHarness();
    renderApp("/sessions/sess_1", harness, liveEvents(harness));
    await waitFor(() =>
      expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
        "Atlas · session at 21:00",
      ),
    );
    await waitFor(() => expect(harness.daemon.state.listeners.size).toBeGreaterThan(0));
    // The person moves to New York in the setup assistant (its route, from another window);
    // the save alone makes this window read /me again (agent.changed). w8f-own-devices-tail
    // (W8e-left-35): before, only a rename sent the frame, so this case renamed the agent too
    // and the save by itself reached no other window.
    await harness.client.setupProfile({ name: "Alice", timezone: "America/New_York" });
    await waitFor(() => expect(harness.store.getState().me?.timezone).toBe("America/New_York"));
    await waitFor(() =>
      expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
        "Atlas · session at 15:00",
      ),
    );
  });

  // w8f-own-devices-tail (W8e-left-36, W8a-left-15): a screen drawn before /me answers shows its
  // times in this computer's zone (UTC here); once /me arrives with the person's zone (Zurich),
  // the same screen shows the person's time without a reload. No case held /me for a screen
  // with a time on it (only the model watch's buttons).
  it("a session page drawn before /me answers shows the person's zone once /me arrives", async () => {
    const harness = heldMeHarness();
    renderApp("/sessions/sess_1", harness, liveEvents(harness));
    // Before /me: the projects are not read yet either, so the heading has no project's name.
    await waitFor(() =>
      expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Session at 19:00"),
    );
    expect(harness.store.getState().me).toBeNull();
    harness.releaseMe();
    await waitFor(() => expect(harness.store.getState().me?.timezone).toBe("Europe/Zurich"));
    await waitFor(() =>
      expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
        "Atlas · session at 21:00",
      ),
    );
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Atlas · session at 21:00");
  });

  // L4i-left-62: the setup assistant (Settings -> Open the setup assistant) saved the zone and
  // never read /me again, so every clock stayed in the old zone until a restart or a project
  // switch. After Continue the app reads /me again and writes the new zone's times.
  it("the setup assistant's zone reaches the app's clocks without a restart", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    renderApp("/setup", harness);
    const zone = await screen.findByTestId("setup-timezone");
    await waitFor(() => expect(harness.store.getState().me?.timezone).toBe("Europe/Zurich"));
    await user.clear(zone);
    await user.type(zone, "America/New_York");
    await user.click(screen.getByTestId("setup-next"));
    await waitFor(() =>
      // w8-shared-repo (W8-repo-2): Continue also sends the agent's name the step shows.
      expect(postedCalls(harness, "/setup/profile").map((c) => c.body)).toEqual([
        { name: "Alice", timezone: "America/New_York", agentName: "Alice's agent" },
      ]),
    );
    await waitFor(() => expect(harness.store.getState().me?.timezone).toBe("America/New_York"));
    expect(formatTime("2026-10-19T19:00:00Z")).toBe("15:00");
  });
});

/**
 * w8g-own-devices, wave 8 (W8f-left-17): in polling mode (no event stream, or the fallback after
 * a failed one) no agent.changed reached a window, so a name or a zone saved in another window
 * showed here only after a reload. The poller now reads /me and /agents on its tick and passes
 * agent.changed on when the name, the zone or an agent's name moved.
 */
describe("w8g-own-devices, wave 8: a name or zone saved in another window reaches a polling window (W8f-left-17)", () => {
  it("the zone and the name saved elsewhere reach this window without a reload", async () => {
    const harness = createHarness();
    renderApp("/settings", harness, { pollIntervalMs: 40 });
    await waitFor(() => expect(harness.store.getState().me?.timezone).toBe("Europe/Zurich"));
    await waitFor(() => expect(harness.store.getState().connection.streamMode).toBe("polling"));
    // Another window saves a new zone and name.
    const other = createClient(testConfig("test-token"), fetchFromApp(harness.daemon.app));
    await other.setupProfile({ name: "Alice B.", timezone: "America/New_York" });
    await waitFor(() => expect(harness.store.getState().me?.timezone).toBe("America/New_York"), {
      timeout: 10_000,
    });
    expect(harness.store.getState().me?.name).toBe("Alice B.");
  });
});

/**
 * w8g-own-devices, wave 8 (W8f-left-18, W8e-left-41): when GET /me fails (the identity guard
 * refuses, or the daemon does not answer), the Updates page's model-watch buttons stayed disabled
 * with no reason. The page now says why beside them: the refusal's sentence, or that Forerunner
 * is not answering.
 */
describe("w8g-own-devices, wave 8: the model watch's buttons say why they are off (W8f-left-18)", () => {
  it("/me refused: the refusal's sentence beside the disabled buttons; a slow /me shows no reason", async () => {
    const said =
      "This computer uses Forerunner data made on your other computer, so your name is changed there.";
    const token = "test-token";
    const daemon = createFakeDaemon({ eventDelayMs: 20, tokenDelayMs: 0, token });
    const base = fetchFromApp(daemon.app);
    const fetchImpl: FetchLike = async (input, init) =>
      new URL(input).pathname === "/me"
        ? new Response(JSON.stringify({ code: "conflict", message: said, details: {} }), {
            status: 409,
            headers: { "content-type": "application/json" },
          })
        : base(input, init);
    const config = testConfig(token);
    const harness: Harness = {
      client: createClient(config, fetchImpl),
      store: createStore(config, memoryStorage()),
      storage: memoryStorage(),
      daemon,
    };
    renderApp("/updates", harness);
    const latest = await screen.findByTestId("model-watch-latest");
    expect(within(latest).getByTestId("model-watch-adopt")).toBeDisabled();
    expect(await within(latest).findByTestId("model-watch-off-why")).toHaveTextContent(said);

    // /me still on its way: the buttons wait with no reason shown.
    cleanup();
    const slow = heldMeHarness();
    renderApp("/updates", slow);
    const pending = await screen.findByTestId("model-watch-latest");
    expect(within(pending).getByTestId("model-watch-adopt")).toBeDisabled();
    expect(within(pending).queryByTestId("model-watch-off-why")).toBeNull();
    slow.releaseMe();
  });
});
