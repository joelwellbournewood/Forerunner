import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { App } from "../src/App.tsx";
import { createClient, describeError } from "../src/api/client.ts";
import { memoryStorage } from "../src/lib/storage.ts";
import { createStore } from "../src/store/store.ts";
import { createFakeDaemon } from "./fake-daemon.ts";
import { fetchFromApp, testConfig } from "./helpers.tsx";

const SENTENCE =
  "This computer points at another person's Forerunner data. Use your own Forerunner, link the repository and choose Work together.";

/**
 * w8-own-devices, wave 8 (W8-own-1, D-W8-1): a Forerunner pointed at another person's data says
 * so in one sentence in place of every page (the real refused daemon's answers are the case
 * 'w8-own-devices, wave 8: the refused start' in real-daemon.test.ts; the fake answers alike).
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
