import { render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { App } from "../src/App.tsx";
import { createClient } from "../src/api/client.ts";
import { memoryStorage } from "../src/lib/storage.ts";
import { createStore } from "../src/store/store.ts";
import { createFakeDaemon } from "./fake-daemon.ts";
import { fetchFromApp, testConfig } from "./helpers.tsx";

/**
 * w8i-redo-minor-a, wave 8 (sub-run W8i): the minor corners W8h's areas left, in the UI.
 */
describe("w8i-redo-minor-a, wave 8: one Loading line while the first /health is on its way (W8h-od3-blank)", () => {
  it("at /settings with /health held: the main area says 'Loading Forerunner…' (before: blank); once /health answers the page mounts and the line is gone", async () => {
    const daemon = createFakeDaemon({ token: "tok" });
    const inner = fetchFromApp(daemon.app);
    let releaseHealth: () => void = () => undefined;
    const healthHeld = new Promise<void>((r) => {
      releaseHealth = r;
    });
    // The first /health waits until the test lets it answer; every other read answers at once.
    const fetchHeld: typeof inner = async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (new URL(url, "http://x").pathname === "/health") await healthHeld;
      return inner(input, init);
    };
    const client = createClient(testConfig("tok"), fetchHeld);
    window.history.pushState({}, "", "/settings");
    try {
      render(<App client={client} store={createStore(testConfig("tok"), memoryStorage())} />);
      const loading = await screen.findByTestId("shell-loading");
      expect(loading).toHaveTextContent("Loading Forerunner…");
      // Only one Loading line, and no page read was sent while /health waits.
      expect(screen.getAllByText(/^Loading /)).toHaveLength(1);
      expect(daemon.state.gets.filter((p) => p !== "/health")).toEqual([]);
      releaseHealth();
      await waitFor(() => expect(daemon.state.gets).toContain("/settings"));
      await waitFor(() => expect(screen.queryByTestId("shell-loading")).toBeNull());
    } finally {
      releaseHealth();
      window.history.pushState({}, "", "/");
    }
  });
});
