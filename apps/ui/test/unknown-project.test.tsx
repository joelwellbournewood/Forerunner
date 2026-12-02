import { NO_SUCH_PROJECT } from "@forerunner/runtime/daemon/api-types";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { createClient, type FetchLike } from "../src/api/client.ts";
import { memoryStorage } from "../src/lib/storage.ts";
import { createStore } from "../src/store/store.ts";
import { createFakeDaemon } from "./fake-daemon.ts";
import {
  createHarness,
  fetchFromApp,
  type Harness,
  postedCalls,
  renderApp,
  testConfig,
} from "./helpers.tsx";

/**
 * w8f-own-devices-tail, wave 8 (W8e-left-38, W8c-left-20): a project this computer does not have
 * (an old link, a bookmark, a project of the person's other computer) reached the screen as the
 * daemon's raw text with its id ("project 01a2… not found"), and Talk showed its message box for
 * a project it had not read yet. The page says in words that this computer has no such project
 * (the daemon's 404 sentence, no id); Talk shows no box until it knows the project, and none for
 * a project this computer does not have.
 */
describe("w8f-own-devices-tail, wave 8: a project this computer does not have (W8e-left-38)", () => {
  it("the project page says this computer has no such project, in the daemon's words, with no id", async () => {
    const harness = createHarness();
    renderApp("/projects/01a2c3d4-gone/summary", harness);
    const banner = await screen.findByTestId("error-banner");
    expect(banner).toHaveTextContent(NO_SUCH_PROJECT);
    expect(within(banner).getByText(NO_SUCH_PROJECT).textContent).toBe(NO_SUCH_PROJECT);
    expect(banner).not.toHaveTextContent("01a2c3d4");
    expect(banner).not.toHaveTextContent("not found");
  });

  it("Talk on a project this computer does not have says so and has no message box; nothing is sent", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    renderApp("/projects/01a2c3d4-gone/summary", harness);
    await screen.findByTestId("error-banner");
    await user.click(screen.getByTestId("talk-open"));
    const talk = await screen.findByTestId("conversation");
    await waitFor(() =>
      expect(within(talk).getByTestId("conversation-about")).toHaveTextContent(NO_SUCH_PROJECT),
    );
    expect(within(talk).getByTestId("conversation-about")).not.toHaveTextContent("01a2c3d4");
    expect(within(talk).queryByTestId("conversation-input")).toBeNull();
    expect(within(talk).queryByTestId("conversation-examples")).toBeNull();
    expect(postedCalls(harness, "/chat")).toEqual([]);
  });

  // fixup-w8f-own-devices-tail (review of 2026-12-01): the box went, but the voice row stayed:
  // "Press Talk to speak", a Talk button and the Reply switch, and a press said "or type below"
  // under a panel with nothing to type into (or, with voice installed, started a turn about the
  // project this computer does not have). Talk offers no voice there, as for a closed project.
  it("Talk on a project this computer does not have offers no voice: no Talk button, no Reply switch, nothing said about typing", async () => {
    const user = userEvent.setup();
    const harness = createHarness({
      voice: { available: false, reason: "no speech-to-text provider is configured" },
    });
    renderApp("/projects/01a2c3d4-gone/summary", harness);
    await screen.findByTestId("error-banner");
    await user.click(screen.getByTestId("talk-open"));
    const talk = await screen.findByTestId("conversation");
    await waitFor(() =>
      expect(within(talk).getByTestId("conversation-about").textContent).toBe(NO_SUCH_PROJECT),
    );
    expect(within(talk).queryByTestId("voice-phase")).toBeNull();
    expect(within(talk).queryByTestId("voice-talk")).toBeNull();
    expect(within(talk).queryByTestId("voice-send")).toBeNull();
    expect(within(talk).queryByTestId("voice-reply-mode")).toBeNull();
    expect(within(talk).queryByTestId("voice-reason")).toBeNull();
    expect(talk).not.toHaveTextContent("type below");
    expect(postedCalls(harness, "/voice/sessions")).toEqual([]);
  });

  it("Talk on a project not read yet shows no message box until its card arrives, then the box for it", async () => {
    const user = userEvent.setup();
    const token = "test-token";
    const daemon = createFakeDaemon({ eventDelayMs: 20, tokenDelayMs: 0, token });
    // A project made after the app read its list (another window made it): only GET
    // /projects/proj_kite tells this window about it, and that read is held.
    const atlas = daemon.state.projects.find((p) => p.id === "proj_atlas");
    if (!atlas) throw new Error("no Atlas in the fake");
    let release = () => {};
    const held = new Promise<void>((r) => {
      release = r;
    });
    const base = fetchFromApp(daemon.app);
    let listed = false;
    const fetchImpl: FetchLike = async (input, init) => {
      const path = new URL(input).pathname;
      if (path === "/projects" && (init?.method ?? "GET") === "GET" && !listed) {
        const res = await base(input, init);
        listed = true;
        daemon.state.projects.push({ ...atlas, id: "proj_kite", name: "Kite club" });
        return res;
      }
      if (path === "/projects/proj_kite") await held;
      return base(input, init);
    };
    const config = testConfig(token);
    const harness: Harness = {
      client: createClient(config, fetchImpl),
      store: createStore(config, memoryStorage()),
      storage: memoryStorage(),
      daemon,
    };
    renderApp("/projects/proj_kite/summary", harness);
    await waitFor(() => expect(listed).toBe(true));
    await user.click(await screen.findByTestId("talk-open"));
    const talk = await screen.findByTestId("conversation");
    // Before: the box showed at once, for a project the panel had not read.
    await new Promise((r) => setTimeout(r, 50));
    expect(within(talk).queryByTestId("conversation-input")).toBeNull();
    // fixup-w8f-own-devices-tail: no voice either while the project is being read.
    expect(within(talk).queryByTestId("voice-talk")).toBeNull();
    expect(within(talk).queryByTestId("voice-reply-mode")).toBeNull();
    release();
    expect(await within(talk).findByTestId("conversation-input")).toBeInTheDocument();
    expect(within(talk).getByTestId("voice-talk")).toBeEnabled();
    await waitFor(() =>
      expect(within(talk).getByTestId("conversation-about")).toHaveTextContent(
        "About Kite club: the same conversation as its Chat tab.",
      ),
    );
  });
});

/**
 * w8h-own-devices-rest, wave 8 (W8g-od2-retry): the page of a project this computer does not have
 * offered Retry, which cannot help for the daemon's 404 ("This computer has no such project. Open
 * one from Home."). It offers the way back to Home instead; a project page whose read failed for
 * another reason keeps Retry.
 */
describe("w8h-own-devices-rest, wave 8: a project this computer does not have offers the way home, not Retry (W8g-od2-retry)", () => {
  it("the banner offers Open Home, which opens the project list, and no Retry", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    renderApp("/projects/01a2c3d4-gone/summary", harness);
    const banner = await screen.findByTestId("error-banner");
    expect(banner).toHaveTextContent(NO_SUCH_PROJECT);
    expect(within(banner).queryByRole("button", { name: "Retry" })).toBeNull();
    await user.click(within(banner).getByTestId("unknown-project-home"));
    expect(await screen.findByTestId("project-cards")).toBeInTheDocument();
  });
});
