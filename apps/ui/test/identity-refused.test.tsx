import { identityForeignOwnDataSentence } from "@forerunner/runtime/daemon/identity";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { StrictMode } from "react";
import { describe, expect, it } from "vitest";
import { App } from "../src/App.tsx";
import { createClient, describeError } from "../src/api/client.ts";
import { memoryStorage } from "../src/lib/storage.ts";
import { createStore } from "../src/store/store.ts";
import { createFakeDaemon } from "./fake-daemon.ts";
import { createHarness, fetchFromApp, renderApp, testConfig } from "./helpers.tsx";

const SENTENCE =
  "This computer points at another person's Forerunner data. Use your own Forerunner, link the repository and choose Work together.";

/**
 * w8-own-devices, wave 8 (W8-own-1, D-W8-1): a Forerunner pointed at another person's data says
 * so in one sentence in place of every page (the real refused daemon's answers are the case
 * 'w8-own-devices, wave 8: the refused start' in real-daemon-core.test.ts; the fake answers alike).
 */
describe("w8-own-devices, wave 8: the refused start in the app", () => {
  it("shows the refusal's sentence alone, in place of the pages, and nothing else loads", async () => {
    const daemon = createFakeDaemon({ token: "tok" });
    daemon.state.identityRefused = SENTENCE;
    const client = createClient(testConfig("tok"), fetchFromApp(daemon.app));
    expect((await client.health()).refused).toEqual({
      code: "identity_foreign",
      sentence: SENTENCE,
    });
    expect(describeError(await client.projects().catch((e: unknown) => e))).toBe(SENTENCE);
    expect(describeError(await client.setupStatus().catch((e: unknown) => e))).toBe(SENTENCE);
    render(<App client={client} store={createStore(testConfig("tok"), memoryStorage())} />);
    expect(await screen.findByTestId("identity-refused")).toHaveTextContent(SENTENCE);
    expect(screen.queryByTestId("empty-state")).toBeNull();
  });
});

/**
 * w8f-own-devices, wave 8 (W8e-left-31): the refused screen still showed the green "connected"
 * badge, the project picker, Talk and Ctrl+K, each of which only led back to the sentence. The
 * header now says the app is not connected to the person's data and offers none of them; the
 * refused /health carries the sentence once (`refused`), never again as the sandbox's reason.
 */
describe("w8f-own-devices, wave 8: the refused screen offers nothing that leads back to its sentence", () => {
  it("the header says not connected to your data; no picker, navigation, Talk, palette or settings", async () => {
    const user = userEvent.setup();
    const daemon = createFakeDaemon({ token: "tok" });
    daemon.state.identityRefused = SENTENCE;
    const client = createClient(testConfig("tok"), fetchFromApp(daemon.app));
    const health = await client.health();
    expect(health.sandbox.reason).not.toContain(SENTENCE);
    render(<App client={client} store={createStore(testConfig("tok"), memoryStorage())} />);
    expect(await screen.findByTestId("identity-refused")).toHaveTextContent(SENTENCE);
    await waitFor(() =>
      expect(screen.getByTestId("connection-status")).toHaveTextContent(
        "not connected to your data",
      ),
    );
    for (const id of [
      "active-project",
      "main-nav",
      "talk-open",
      "palette-open",
      "settings-link",
      "menu-toggle",
    ])
      expect(screen.queryByTestId(id)).toBeNull();
    await user.keyboard("{Control>}k{/Control}");
    expect(screen.queryByTestId("command-palette")).toBeNull();
    expect(screen.getAllByText(SENTENCE)).toHaveLength(1);
  });
});

/**
 * w8g-own-devices, wave 8 (W8f-left-68): the person's own install from before the install record
 * (its own store, no settings naming them, no device row there) is refused with what to set to
 * open their own data; the refused screen shows the whole refusal, nothing else (the daemon's
 * words: real-daemon-core.test.ts 'w8g-own-devices, wave 8: your own data from before says what to
 * set'; the fake's identityRefused carries the same copy).
 */
describe("w8g-own-devices, wave 8: your own data from before says what to set (W8f-left-68)", () => {
  it("the refused screen shows the refusal with what to set, once", async () => {
    // w8h-own-devices-rest (W8g-od2-humanhint; changed for the design): the exact value to set,
    // the id the data has for its one person (the daemon's `identityForeignOwnDataSentence`).
    const withHint = `${SENTENCE} If this is your own data from an earlier Forerunner, set FORERUNNER_HUMAN to 01a2b3c4-0000-7000-8000-000000000001, your id there, then start Forerunner again.`;
    expect(withHint).toBe(identityForeignOwnDataSentence("01a2b3c4-0000-7000-8000-000000000001"));
    const daemon = createFakeDaemon({ token: "tok" });
    daemon.state.identityRefused = withHint;
    const client = createClient(testConfig("tok"), fetchFromApp(daemon.app));
    expect((await client.health()).refused).toEqual({
      code: "identity_foreign",
      sentence: withHint,
    });
    render(<App client={client} store={createStore(testConfig("tok"), memoryStorage())} />);
    expect(await screen.findByTestId("identity-refused")).toHaveTextContent(withHint);
    expect(screen.getAllByText(withHint)).toHaveLength(1);
  });
});

/**
 * w8g-own-devices, wave 8 (W8f-left-15): the refused screen still asked /setup, /me, /agents,
 * /projects, /running and the desktop status on load, each answered 409 with the sentence and
 * logged as a problem by the bench. With /health refused the app sends no other read.
 */
describe("w8g-own-devices, wave 8: the refused screen reads nothing but /health (W8f-left-15)", () => {
  it("only /health is asked", async () => {
    const daemon = createFakeDaemon({ token: "tok" });
    daemon.state.identityRefused = SENTENCE;
    const client = createClient(testConfig("tok"), fetchFromApp(daemon.app));
    render(<App client={client} store={createStore(testConfig("tok"), memoryStorage())} />);
    expect(await screen.findByTestId("identity-refused")).toHaveTextContent(SENTENCE);
    // Real time for any read the start would send after /health.
    await new Promise((r) => setTimeout(r, 300));
    expect(new Set(daemon.state.gets)).toEqual(new Set(["/health"]));
    expect(daemon.state.calls).toEqual([]);
  });
});

/**
 * w8h-own-devices-rest, wave 8 (W8g-od2-routes): W8f-left-15 held only for a start at '/'. A full
 * load at another route (the desktop shell reloads at the current route after a daemon restart)
 * mounted that page before /health answered, because the shell rendered the page while /health
 * was still on its way; each of its reads was refused with a 409 the bench logged as a problem.
 * Now no page mounts before the first /health answer.
 */
describe("w8h-own-devices-rest, wave 8: a refused start at another route reads nothing but /health (W8g-od2-routes)", () => {
  for (const path of ["/settings", "/projects/proj_atlas", "/inbox"])
    it(`at ${path}: only /health is asked, and the refusal shows`, async () => {
      const harness = createHarness();
      harness.daemon.state.identityRefused = SENTENCE;
      renderApp(path, harness);
      expect(await screen.findByTestId("identity-refused")).toHaveTextContent(SENTENCE);
      // Real time for any read the page would send after mounting.
      await new Promise((r) => setTimeout(r, 300));
      expect(new Set(harness.daemon.state.gets)).toEqual(new Set(["/health"]));
      expect(harness.daemon.state.calls).toEqual([]);
    });

  // The app's own entry (main.tsx) renders in StrictMode, which runs the start's effect twice:
  // the first /health is aborted by its own cleanup. That abort read as "not connected", so the
  // page mounted before the second /health answered (the bench walk at /settings showed it).
  it("in StrictMode, as main.tsx renders it, a load at /settings asks only /health", async () => {
    const daemon = createFakeDaemon({ token: "tok" });
    daemon.state.identityRefused = SENTENCE;
    // As a browser's fetch: an aborted request rejects at once (the fake answers in-process).
    const inner = fetchFromApp(daemon.app);
    const fetchAsBrowser: typeof inner = (input, init) =>
      new Promise((resolve, reject) => {
        const signal = init?.signal;
        const abort = () => reject(new DOMException("The operation was aborted.", "AbortError"));
        if (signal?.aborted) return abort();
        signal?.addEventListener("abort", abort, { once: true });
        setTimeout(() => void inner(input, init).then(resolve, reject), 20);
      });
    const client = createClient(testConfig("tok"), fetchAsBrowser);
    window.history.pushState({}, "", "/settings");
    try {
      render(
        <StrictMode>
          <App client={client} store={createStore(testConfig("tok"), memoryStorage())} />
        </StrictMode>,
      );
      expect(await screen.findByTestId("identity-refused")).toHaveTextContent(SENTENCE);
      await new Promise((r) => setTimeout(r, 300));
      expect(new Set(daemon.state.gets)).toEqual(new Set(["/health"]));
    } finally {
      window.history.pushState({}, "", "/");
    }
  });

  it("a daemon that answers lets the page read as before", async () => {
    const harness = createHarness();
    renderApp("/settings", harness);
    await waitFor(() => expect(harness.daemon.state.gets).toContain("/settings"));
  });
});
