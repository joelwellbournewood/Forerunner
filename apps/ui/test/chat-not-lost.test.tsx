import { act, cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createClient, NOT_REACHABLE } from "../src/api/client.ts";
import { ANSWERING_NOW, CLOSED_LINE } from "../src/components/Conversation.tsx";
import {
  createHarness,
  fetchFromApp,
  type Harness,
  postedCalls,
  renderApp,
  renderLive,
  testConfig,
} from "./helpers.tsx";

/**
 * What a person's walk through Chat found (2026-12-23; ADR 0129): a line sent while Forerunner's
 * background service was down was gone, a half-typed line disappeared with a look at the Tasks
 * tab, Answer now showed no reaction, Talk opened on the oldest lines, and Chat never said when
 * the work it had started was finished. Against the fake daemon.
 */

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const CHAT = "/projects/proj_atlas/chat";

/** A window whose daemon can stop answering, and answer again. */
function switchable() {
  const harness = createHarness();
  const service = { up: true };
  const inner = fetchFromApp(harness.daemon.app);
  const client = createClient(testConfig(), async (input, init) => {
    if (!service.up) throw new TypeError("fetch failed");
    return inner(input, init);
  });
  return { ...harness, client, service };
}
async function field() {
  const input = await screen.findByTestId("chat-input");
  await waitFor(() => expect(input).toBeEnabled());
  return input;
}
const sentLines = (harness: Harness) =>
  postedCalls(harness, "/chat/stream").map((c) => (c.body as { text: string }).text);
const connected = (yes: boolean) =>
  waitFor(() =>
    yes
      ? expect(screen.queryByTestId("not-connected")).toBeNull()
      : expect(screen.getByTestId("not-connected")).toBeInTheDocument(),
  );

describe("a half-typed line", () => {
  it("is still in the field after a look at another tab, and after the window was closed", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    renderLive(harness, CHAT);
    await user.type(await field(), "rename the page about ");
    await user.click(screen.getByRole("link", { name: "Home" }));
    await waitFor(() => expect(screen.queryByTestId("chat")).toBeNull());
    cleanup();
    renderLive(harness, CHAT);
    expect(await field()).toHaveValue("rename the page about ");
    cleanup();
    // The window closed: a new one has only what the old one kept.
    const later = createHarness({ storage: harness.storage });
    renderLive({ ...harness, store: later.store }, CHAT);
    const input = await field();
    expect(input).toHaveValue("rename the page about ");
    await user.type(input, "tea to Teas{Enter}");
    await waitFor(() => expect(sentLines(harness)).toEqual(["rename the page about tea to Teas"]));
    expect(input).toHaveValue("");
    // Sent, it is kept no more.
    expect(createHarness({ storage: harness.storage }).store.getState().conversations).toEqual({});
  });

  it("another project's field stays empty", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    renderLive(harness, CHAT);
    await user.type(await field(), "rename");
    cleanup();
    const other = harness.daemon.state.projects.find((p) => p.id !== "proj_atlas");
    renderLive(harness, `/projects/${other?.id}/chat`);
    expect(await field()).toHaveValue("");
  });
});

describe("a line sent while the background service is down", () => {
  it("is shown as not sent, stays when the window is closed, and Send again sends it once the service is back", async () => {
    const user = userEvent.setup();
    const h = switchable();
    renderApp(CHAT, h, { pollIntervalMs: 40 });
    const input = await field();
    h.service.up = false;
    await user.type(input, "what is left?{Enter}");
    expect((await screen.findByTestId("chat-unsent")).textContent).toBe(
      `Not sent. ${NOT_REACHABLE} Send again Take it back`,
    );
    expect(screen.getByTestId("chat-human-waiting")).toHaveTextContent("what is left?");
    expect(input).toHaveValue("");
    await connected(false);
    cleanup();
    h.service.up = true;
    const later = createHarness({ storage: h.storage });
    renderApp(CHAT, { ...h, store: later.store }, { pollIntervalMs: 40 });
    await field();
    expect(screen.getByTestId("chat-human-waiting")).toHaveTextContent("what is left?");
    // Nothing goes out by itself: hours may have passed.
    expect(sentLines(h)).toEqual([]);
    await user.click(screen.getByRole("button", { name: "Send again" }));
    await waitFor(() => expect(screen.getAllByTestId("chat-agent")).toHaveLength(1));
    expect(sentLines(h)).toEqual(["what is left?"]);
    expect(screen.queryByTestId("chat-unsent")).toBeNull();
  });

  it("can be taken back into the field, in front of what is typed there", async () => {
    const user = userEvent.setup();
    const h = switchable();
    renderApp(CHAT, h, { pollIntervalMs: 40 });
    const input = await field();
    h.service.up = false;
    await user.type(input, "pause the README{Enter}");
    await screen.findByTestId("chat-unsent");
    await user.type(input, "for now");
    await user.click(screen.getByRole("button", { name: "Take it back" }));
    expect(input).toHaveValue("pause the README for now");
    expect(screen.queryByTestId("chat-unsent")).toBeNull();
  });

  it("a second one does not push out the first; both are kept in their order", async () => {
    const user = userEvent.setup();
    const h = switchable();
    renderApp(CHAT, h, { pollIntervalMs: 40 });
    const input = await field();
    h.service.up = false;
    await user.type(input, "what is left?{Enter}");
    await screen.findByTestId("chat-unsent");
    await user.type(input, "and what failed?{Enter}");
    await waitFor(() => expect(screen.getAllByTestId("chat-unsent")).toHaveLength(2));
    expect(
      screen.getAllByTestId("chat-human-waiting").map((b) => b.textContent?.split("Not sent")[0]),
    ).toEqual(["what is left?", "and what failed?"]);
  });

  it("one the service took after all is shown once, as the turn it is", async () => {
    const user = userEvent.setup();
    const h = switchable();
    renderApp(CHAT, h, { pollIntervalMs: 40 });
    const input = await field();
    h.service.up = false;
    await user.type(input, "what is left?{Enter}");
    await screen.findByTestId("chat-unsent");
    // Its line got through and the way back broke: the conversation has it.
    h.daemon.state.conversations.set("proj_atlas", [
      {
        id: "t-1",
        at: new Date(Date.now() + 5).toISOString(),
        said: "what is left?",
        source: "text",
        reply: null,
        interrupted: true,
      },
    ]);
    h.service.up = true;
    expect(await screen.findByTestId("chat-no-answer")).toHaveTextContent(CLOSED_LINE);
    expect(screen.queryByTestId("chat-unsent")).toBeNull();
    expect(screen.getByTestId("chat-messages").textContent?.split("what is left?")).toHaveLength(2);
  });

  it("an answer the stop cut off says so as soon as the service is back, without a reload", async () => {
    const user = userEvent.setup();
    const h = switchable();
    const cut = {
      id: "t-1",
      at: new Date().toISOString(),
      said: "what did the last session do?",
      source: "text",
      reply: null,
    };
    h.daemon.state.conversations.set("proj_atlas", [cut]);
    h.daemon.state.answering = {
      turnId: "t-1",
      key: "proj_atlas",
      step: "Reading the last session…",
      since: cut.at,
      stopped: false,
      answeredNow: false,
      endsSlowly: false,
      release: () => undefined,
      toStep: () => undefined,
    };
    renderApp(CHAT, h, { pollIntervalMs: 40 });
    await screen.findByTestId("chat-waiting");
    h.service.up = false;
    await connected(false);
    h.daemon.state.answering = null;
    h.daemon.state.conversations.set("proj_atlas", [{ ...cut, interrupted: true }]);
    h.service.up = true;
    expect(await screen.findByTestId("chat-no-answer")).toHaveTextContent(CLOSED_LINE);
    await user.click(screen.getByTestId("chat-ask-again"));
    await waitFor(() => expect(sentLines(h)).toEqual(["what did the last session do?"]));
  });
});

describe("Answer now", () => {
  it("says at once that the answer comes, while the step that runs ends, and is gone", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const harness = createHarness();
    const view = renderLive(harness, CHAT);
    harness.daemon.state.nextChatTurn = {
      steps: [{ text: "Reading the last session…" }],
      hold: true,
      endsSlowly: true,
    };
    await user.type(await field(), "what did the last session do?{Enter}");
    await waitFor(() => expect(screen.getByTestId("chat-stop")).toBeEnabled());
    await act(async () => {
      vi.advanceTimersByTime(12_000);
    });
    await user.click(await screen.findByTestId("chat-answer-now"));
    const doing = () => screen.getByTestId("chat-waiting").textContent;
    await waitFor(() => expect(doing()).toMatch(new RegExp(`^${ANSWERING_NOW}`)));
    expect(screen.queryByTestId("chat-answer-now")).toBeNull();
    // A step that was under way does not take that back.
    await act(async () => harness.daemon.state.answering?.toStep("Going through the tasks…"));
    expect(doing()).toMatch(new RegExp(`^${ANSWERING_NOW}`));
    expect(screen.getByTestId("chat-stop")).toBeEnabled();
    view.unmount();
    await act(async () => harness.daemon.state.answering?.release());
  });
});

describe("the newest line is on the screen", () => {
  /** jsdom lays nothing out: the list is 300 high and as long as `length` says. */
  function laidOut(el: HTMLElement, size: { length: number; height: number }) {
    Object.defineProperty(el, "scrollHeight", { configurable: true, get: () => size.length });
    Object.defineProperty(el, "clientHeight", { configurable: true, get: () => size.height });
  }

  it("Talk is drawn before its dialog has a height: once it has one, it stands at its end", async () => {
    const seen: { el: Element; fire: () => void }[] = [];
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(readonly fire: () => void) {}
        observe(el: Element) {
          seen.push({ el, fire: this.fire });
        }
        disconnect() {}
        unobserve() {}
      },
    );
    const user = userEvent.setup();
    const harness = createHarness();
    renderLive(harness, CHAT);
    await field();
    await user.click(screen.getByTestId("talk-open"));
    const list = await within(await screen.findByTestId("conversation")).findByTestId(
      "conversation-messages",
    );
    laidOut(list, { length: 4_000, height: 300 });
    list.scrollTop = 0;
    await act(async () => {
      for (const s of seen) if (s.el === list) s.fire();
    });
    expect(list.scrollTop).toBe(4_000);
  });

  it("the list stays where the person reads, and follows again from its end", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    renderLive(harness, CHAT);
    const input = await field();
    const list = screen.getByTestId("chat-messages");
    const size = { length: 2_000, height: 300 };
    laidOut(list, size);
    // Reading further up while something new comes.
    list.scrollTop = 500;
    list.dispatchEvent(new Event("scroll", { bubbles: true }));
    size.length = 2_100;
    await act(async () => {
      harness.store.dispatch({
        type: "conversation",
        key: "proj_atlas",
        update: (c) => ({ ...c }),
      });
    });
    expect(list.scrollTop).toBe(500);
    // The person's own new line brings them back to the end.
    await user.type(input, "what is left?{Enter}");
    await waitFor(() => expect(list.scrollTop).toBe(2_100));
  });
});

describe("work started in Chat", () => {
  it("its end is told in the conversation, where it ended, with its result and a way to its page", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    renderLive(harness, CHAT);
    const input = await field();
    await user.type(input, "start a session{Enter}");
    await user.click(await screen.findByTestId("confirm-yes"));
    const link = await screen.findByTestId("chat-session-link");
    const id = (link.getAttribute("href") ?? "").split("/").at(-1);
    const session = harness.daemon.state.sessions.find((s) => s.id === id);
    if (!session) throw new Error("no session was started");
    expect(screen.queryByTestId("chat-session-ended")).toBeNull();
    await act(async () => {
      session.endedAt = new Date().toISOString();
      session.status = "completed";
      session.summary = 'Did 1 task: "Write the README".\nNothing left. $0.30.';
      for (const l of harness.daemon.state.listeners)
        l("conversation.changed", { projectId: "proj_atlas" });
    });
    const line = await screen.findByTestId("chat-session-ended");
    expect(line).toHaveTextContent(
      'The session you started here has ended. Did 1 task: "Write the README". Nothing left. $0.30. Open the session',
    );
    expect(within(line).getByRole("link")).toHaveAttribute("href", `/sessions/${id}`);
    await user.type(input, "what is left?{Enter}");
    await waitFor(() =>
      expect(
        [
          ...document.querySelectorAll(
            '[data-testid="chat-human"],[data-testid="chat-session-ended"]',
          ),
        ]
          .map((el) => el.getAttribute("data-testid"))
          .slice(-2),
      ).toEqual(["chat-session-ended", "chat-human"]),
    );
  });
});
