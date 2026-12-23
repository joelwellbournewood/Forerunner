import { act, cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ANSWER_NOW_EXPLAIN,
  CLOSED_AFTER_LINE,
  CLOSED_LINE,
  recordLink,
  STOP_EXPLAIN,
  secondsSince,
} from "../src/components/Conversation.tsx";
import { memoryStorage, storageKey } from "../src/lib/storage.ts";
import { STORAGE_NAMES } from "../src/store/store.ts";
import { createHarness, type Harness, postedCalls, renderLive } from "./helpers.tsx";

/**
 * While an answer is made (ADR 0129; the owner's words of 2026-11-09: "There should be something
 * indicating what the chat is doing when waiting", "knowing that this will take more time to
 * reply"): the bubble says what chat is doing and for how long, Stop ends it, Answer now shortens
 * a long one, and a line typed meanwhile waits on the screen and goes out by itself. A reload
 * shows the same. Under an answer: its footer, the From line, and for a line with no answer why,
 * with Ask again. Against the fake daemon, which the real-daemon cases keep honest.
 */

afterEach(() => {
  vi.useRealTimers();
});

const CHAT = "/projects/proj_atlas/chat";

interface Chat {
  user: ReturnType<typeof userEvent.setup>;
  harness: Harness;
  input: HTMLElement;
}

async function openChat(harness = createHarness()) {
  const user = userEvent.setup();
  const view = renderLive(harness, CHAT);
  const input = await screen.findByTestId("chat-input");
  await waitFor(() => expect(input).toBeEnabled());
  return { user, harness, input, view };
}

/** The chat on a clock the test can push ahead (`later`); it runs on with the real one. */
async function openChatOnAClock(harness = createHarness()): Promise<Chat> {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
  renderLive(harness, CHAT);
  const input = await screen.findByTestId("chat-input");
  await waitFor(() => expect(input).toBeEnabled());
  return { user, harness, input };
}
const later = (ms: number) =>
  act(async () => {
    vi.advanceTimersByTime(ms);
  });

/** How often a route of the answer being made was called. */
const pressed = (harness: Harness, what: "stop" | "answer-now") =>
  harness.daemon.state.calls.filter((c) => new RegExp(`^/chat/turns/[^/]+/${what}$`).test(c.path))
    .length;
/** The lines sent to the chat, in order. */
const sentLines = (harness: Harness) =>
  postedCalls(harness, "/chat/stream").map((c) => (c.body as { text: string }).text);
/** What the person said, as the conversation shows it; a waiting line is not among them. */
const saidLines = () =>
  screen
    .queryAllByTestId("chat-human")
    .map((b) => (b.textContent ?? "").replace("Make this a task", ""));
const doing = () => screen.getByTestId("chat-waiting").textContent;

/** Asks a question whose answer is held, and waits until chat says what it is doing. */
async function askHeld(
  t: Chat,
  line: string,
  turn: NonNullable<Harness["daemon"]["state"]["nextChatTurn"]> = {},
) {
  t.harness.daemon.state.nextChatTurn = {
    steps: [{ text: "Reading the last session…" }],
    hold: true,
    ...turn,
  };
  await t.user.type(t.input, `${line}{Enter}`);
  await waitFor(() => expect(doing()).toMatch(/^Reading the last session…/));
  await waitFor(() => expect(screen.getByTestId("chat-stop")).toBeEnabled());
}
/** What the daemon's turn throws: its words are for the log, never for the person. */
const THROWN = { code: "internal", message: "SQLITE_BUSY: database is locked" };
/** The answer that was held is there. */
const answered = (harness: Harness) => act(async () => harness.daemon.state.answering?.release());

describe("what chat is doing, for how long, and Stop", () => {
  it("shows the step the daemon sends, Stop with its consequence line, and Stop ends the answer with what it cost", async () => {
    const t = await openChat();
    await askHeld(t, "what did the last session do?");
    const stop = screen.getByTestId("chat-stop");
    expect(stop).toHaveTextContent("Stop");
    expect(stop).toHaveAttribute("title", STOP_EXPLAIN);
    // Nothing is typed: no Send to press. An answer that just began has no Answer now.
    expect(screen.queryByTestId("chat-send")).toBeNull();
    expect(screen.queryByTestId("chat-answer-now")).toBeNull();
    await t.user.click(stop);
    await waitFor(() =>
      expect(screen.getByTestId("chat-footer").textContent).toBe(
        "You stopped this answer: less than $0.01 spent.",
      ),
    );
    expect(pressed(t.harness, "stop")).toBe(1);
    expect(screen.queryByTestId("chat-stop")).toBeNull();
    expect(screen.getByTestId("chat-send")).toBeInTheDocument();
  });

  it("the seconds follow the line from 3 s on: ' · 3 s'", () => {
    const since = "2026-11-15T10:00:00.000Z";
    const t = Date.parse(since);
    expect(secondsSince(since, t + 2_000)).toBe("");
    expect(secondsSince(since, t + 3_000)).toBe(" · 3 s");
    expect(secondsSince(since, t + 7_400)).toBe(" · 7 s");
    expect(secondsSince(null, t)).toBe("");
  });

  it("the first sign is 'Thinking…', each step line replaces the one before, and the time counts on from the question, not from the step", async () => {
    const t = await openChatOnAClock();
    t.harness.daemon.state.nextChatTurn = { hold: true };
    await t.user.type(t.input, "what is left?{Enter}");
    await waitFor(() => expect(doing()).toBe("Thinking…"));
    await waitFor(() => expect(t.harness.daemon.state.answering).not.toBeNull());
    const step = (text: string) => act(async () => t.harness.daemon.state.answering?.toStep(text));
    await waitFor(() => expect(screen.getByTestId("chat-stop")).toBeEnabled());
    await step("Reading the last session…");
    await waitFor(() => expect(doing()).toBe("Reading the last session…"));
    await later(4_000);
    await waitFor(() => expect(doing()).toMatch(/^Reading the last session… · [4-9] s$/));
    await step("Going through the tasks…");
    await waitFor(() => expect(doing()).toMatch(/^Going through the tasks… · [4-9] s$/));
    await later(20_000);
    await waitFor(() => expect(doing()).toMatch(/^Going through the tasks… · 2[4-9] s$/));
    // One line at a time: the steps before are gone.
    expect(screen.getByTestId("chat-messages")).not.toHaveTextContent("Reading the last session…");
    expect(screen.getByTestId("chat-messages")).not.toHaveTextContent("Thinking…");
    await answered(t.harness);
    await waitFor(() => expect(screen.queryByTestId("chat-waiting")).toBeNull());
  });

  it("after ten seconds Answer now sits beside Stop, says what it does, and brings the answer with its time and cost", async () => {
    const t = await openChatOnAClock();
    await askHeld(t, 'why does "Style the page" keep failing?', {
      reply: "The stylesheet is linked from no page.",
      footer: "12 s · $0.02",
    });
    await later(6_000);
    expect(screen.queryByTestId("chat-answer-now")).toBeNull();
    await later(6_000);
    const now = await screen.findByTestId("chat-answer-now");
    expect(now).toHaveTextContent("Answer now");
    expect(now).toHaveAttribute("title", ANSWER_NOW_EXPLAIN);
    expect(screen.getByTestId("chat-stop")).toBeEnabled();
    await t.user.click(now);
    await waitFor(() => expect(screen.getByTestId("chat-footer").textContent).toBe("12 s · $0.02"));
    expect(screen.getAllByTestId("chat-agent").at(-1)).toHaveTextContent(
      "The stylesheet is linked from no page.",
    );
    expect(pressed(t.harness, "answer-now")).toBe(1);
    expect(pressed(t.harness, "stop")).toBe(0);
    expect(screen.queryByTestId("chat-answer-now")).toBeNull();
  });

  it("a remounted conversation (a reload) shows the answering line and Stop from the daemon, then the reply", async () => {
    const harness = createHarness();
    const first = await openChat(harness);
    await askHeld(first, "what did the last session do?");
    first.view.unmount();
    // A fresh page on the same daemon: the store starts empty.
    renderLive({ ...createHarness(), daemon: harness.daemon, client: harness.client }, CHAT);
    await waitFor(() => expect(doing()).toBe("Reading the last session…"));
    // The question shows once, and what is done next is followed here too.
    expect(saidLines()).toEqual(["what did the last session do?"]);
    await act(async () => harness.daemon.state.answering?.toStep("Reading its report…"));
    await waitFor(() => expect(doing()).toBe("Reading its report…"));
    const stop = screen.getByTestId("chat-stop");
    expect(stop).toBeEnabled();
    await userEvent.setup().click(stop);
    await waitFor(() =>
      expect(screen.getByTestId("chat-footer").textContent).toBe(
        "You stopped this answer: less than $0.01 spent.",
      ),
    );
    expect(pressed(harness, "stop")).toBe(1);
  });

  it("Talk shows the same waiting line from the shared store", async () => {
    const t = await openChat();
    await askHeld(t, "which files are there?");
    await t.user.click(screen.getByTestId("talk-open"));
    const talk = await screen.findByTestId("conversation");
    await waitFor(() =>
      expect(within(talk).getByTestId("conversation-waiting")).toHaveTextContent(
        "Reading the last session…",
      ),
    );
    await t.user.click(within(talk).getByTestId("conversation-stop"));
    await waitFor(() => expect(t.harness.daemon.state.answering).toBeNull());
    expect(pressed(t.harness, "stop")).toBe(1);
  });
});

/**
 * ADR 0129: the person can type on while an answer is made. Before (fixup-d1109-chat-depth), Enter
 * then did nothing and the line stayed in the field until they pressed it again.
 */
describe("a line typed while an answer is made", () => {
  it("is shown as waiting, stops nothing, and goes out by itself, once, when the answer is there", async () => {
    const t = await openChat();
    await askHeld(t, "what did the last session do?", { reply: "It wrote the README." });
    // Send is there again once something is typed, beside Stop.
    await t.user.type(t.input, "and what is left?");
    expect(screen.getByTestId("chat-stop")).toBeEnabled();
    await t.user.click(screen.getByTestId("chat-send"));
    const waiting = screen.getByTestId("chat-human-waiting");
    expect(waiting.textContent).toBe("and what is left?Goes after this answer. Take it back");
    expect(t.input).toHaveValue("");
    // The answer goes on, and nothing was sent yet.
    expect(doing()).toMatch(/^Reading the last session…/);
    expect(pressed(t.harness, "stop")).toBe(0);
    expect(sentLines(t.harness)).toEqual(["what did the last session do?"]);

    t.harness.daemon.state.nextChatReply = "Two tasks are left.";
    await answered(t.harness);
    await waitFor(() =>
      expect(screen.getAllByTestId("chat-agent").map((b) => b.textContent)).toEqual([
        "It wrote the README.",
        "Two tasks are left.",
      ]),
    );
    expect(saidLines()).toEqual(["what did the last session do?", "and what is left?"]);
    expect(screen.queryByTestId("chat-human-waiting")).toBeNull();
    expect(sentLines(t.harness)).toEqual(["what did the last session do?", "and what is left?"]);
  });

  it("can be taken back into the field before that, in front of what is typed there; nothing is sent then", async () => {
    const t = await openChat();
    await askHeld(t, "what did the last session do?", { reply: "It wrote the README." });
    await t.user.type(t.input, "and what is left?{Enter}");
    await t.user.click(screen.getByText("Take it back"));
    expect(screen.queryByTestId("chat-human-waiting")).toBeNull();
    expect(t.input).toHaveValue("and what is left?");
    await answered(t.harness);
    await waitFor(() =>
      expect(screen.getByTestId("chat-agent").textContent).toBe("It wrote the README."),
    );
    expect(t.input).toHaveValue("and what is left?");
    expect(sentLines(t.harness)).toEqual(["what did the last session do?"]);
  });

  it("taken back while more is typed, the two stay apart in the field", async () => {
    const t = await openChat();
    await askHeld(t, "what did the last session do?");
    await t.user.type(t.input, "and what is left?{Enter}");
    await t.user.type(t.input, "and the cost?");
    await t.user.click(screen.getByText("Take it back"));
    expect((t.input as HTMLInputElement).value).toMatch(/^and what is left\?\s+and the cost\?$/);
    await t.user.click(screen.getByTestId("chat-stop"));
  });

  it("two lines wait as one message, in the order they were typed", async () => {
    const t = await openChat();
    await askHeld(t, "what did the last session do?");
    await t.user.type(t.input, "and what is left?{Enter}");
    await t.user.type(t.input, "and the cost?{Enter}");
    expect(screen.getAllByTestId("chat-human-waiting")).toHaveLength(1);
    await answered(t.harness);
    await waitFor(() =>
      expect(sentLines(t.harness)).toEqual([
        "what did the last session do?",
        "and what is left?\nand the cost?",
      ]),
    );
  });

  // Stop ends the answer, and what waited for its end goes then, as after any other answer. Only
  // Take it back keeps a waiting line from going.
  it("Stop sends its own route alone; the waiting line goes once the stopped answer has ended, never before", async () => {
    const t = await openChat();
    await askHeld(t, "what did the last session do?");
    await t.user.type(t.input, "and what is left?{Enter}");
    t.harness.daemon.state.nextChatReply = "Two tasks are left.";
    const before = t.harness.daemon.state.calls.length;
    await t.user.click(screen.getByTestId("chat-stop"));
    await waitFor(() =>
      expect(screen.getAllByTestId("chat-agent").at(-1)?.textContent).toBe("Two tasks are left."),
    );
    expect(
      t.harness.daemon.state.calls
        .slice(before)
        .filter((c) => c.path.startsWith("/chat"))
        .map((c) => c.path.replace(/turns\/[^/]+/, "turns/:id")),
    ).toEqual(["/chat/turns/:id/stop", "/chat/stream"]);
    expect(saidLines()).toEqual(["what did the last session do?", "and what is left?"]);
    // The answer that was stopped still says so, above the next question.
    expect(screen.getByTestId("chat-footer").textContent).toBe(
      "You stopped this answer: less than $0.01 spent.",
    );
  });

  it("an answer that fails gives the waiting line back to the field, for the person to decide", async () => {
    const t = await openChat();
    await askHeld(t, "what did the last session do?", { throws: THROWN });
    await t.user.type(t.input, "then pause it{Enter}");
    await answered(t.harness);
    await waitFor(() => expect(t.input).toHaveValue("then pause it"));
    expect(screen.queryByTestId("chat-human-waiting")).toBeNull();
    expect(sentLines(t.harness)).toEqual(["what did the last session do?"]);
  });

  it("typed after a reload, on the answer the page before asked for, it goes out by itself too", async () => {
    const harness = createHarness();
    const first = await openChat(harness);
    await askHeld(first, "what did the last session do?");
    first.view.unmount();
    renderLive({ ...createHarness(), daemon: harness.daemon, client: harness.client }, CHAT);
    await waitFor(() => expect(doing()).toBe("Reading the last session…"));
    const input = screen.getByTestId("chat-input");
    await waitFor(() => expect(input).toBeEnabled());
    await userEvent.setup().type(input, "and what is left?{Enter}");
    expect(screen.getByTestId("chat-human-waiting")).toHaveTextContent("and what is left?");
    expect(sentLines(harness)).toEqual(["what did the last session do?"]);
    await answered(harness);
    await waitFor(() =>
      expect(saidLines()).toEqual(["what did the last session do?", "and what is left?"]),
    );
    expect(sentLines(harness)).toEqual(["what did the last session do?", "and what is left?"]);
    expect(screen.queryByTestId("chat-human-waiting")).toBeNull();
  });

  it("with Talk open beside the Chat tab it waits on both and goes out once", async () => {
    const t = await openChat();
    await askHeld(t, "what did the last session do?");
    await t.user.click(screen.getByTestId("talk-open"));
    const talk = await screen.findByTestId("conversation");
    await t.user.type(within(talk).getByTestId("conversation-input"), "and what is left?{Enter}");
    expect(within(talk).getByTestId("conversation-human-waiting")).toHaveTextContent(
      "and what is left?",
    );
    expect(screen.getByTestId("chat-human-waiting")).toHaveTextContent("and what is left?");
    await answered(t.harness);
    await waitFor(() =>
      expect(saidLines()).toEqual(["what did the last session do?", "and what is left?"]),
    );
    expect(sentLines(t.harness)).toEqual(["what did the last session do?", "and what is left?"]);
  });

  it("is not lost when the conversation cannot be read right after the answer", async () => {
    const t = await openChat();
    await askHeld(t, "what did the last session do?");
    await t.user.type(t.input, "and what is left?{Enter}");
    t.harness.daemon.state.failing = {
      "/projects/proj_atlas/conversation": { status: 500, code: "internal", message: "busy" },
    };
    await answered(t.harness);
    await waitFor(() =>
      expect(screen.getByTestId("chat-messages")).toHaveTextContent(
        "The conversation did not load: busy",
      ),
    );
    t.harness.daemon.state.failing = {};
    await t.user.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() =>
      expect(sentLines(t.harness)).toEqual(["what did the last session do?", "and what is left?"]),
    );
  });

  it('a "yes" that waited does not answer the question the answer brought; the next one does', async () => {
    const t = await openChat();
    await askHeld(t, "start a session");
    await t.user.type(t.input, "yes{Enter}");
    await answered(t.harness);
    await waitFor(() => expect(saidLines()).toEqual(["start a session", "yes"]));
    await waitFor(() => expect(screen.queryByTestId("chat-waiting")).toBeNull());
    // Still asked, once, with Yes and No; no session was started.
    expect(await screen.findByTestId("pending-confirmation")).toBeInTheDocument();
    expect(screen.queryByTestId("chat-session-link")).toBeNull();
    await t.user.type(t.input, "yes{Enter}");
    await waitFor(() => expect(screen.queryByTestId("pending-confirmation")).toBeNull());
    expect(
      postedCalls(t.harness, "/chat/stream").map((c) => (c.body as { shown?: unknown }).shown),
    ).toEqual([null, null, expect.any(String)]);
  });

  it("stays when its answer fails while the person looks at another page, and is in the field again", async () => {
    const t = await openChat();
    await askHeld(t, "what did the last session do?", { throws: THROWN });
    await t.user.type(t.input, "then pause it{Enter}");
    await t.user.click(screen.getByRole("link", { name: "Home" }));
    await waitFor(() => expect(screen.queryByTestId("chat")).toBeNull());
    await answered(t.harness);
    cleanup();
    renderLive(t.harness, CHAT);
    await waitFor(() => expect(screen.getByTestId("chat-input")).toHaveValue("then pause it"));
    expect(sentLines(t.harness)).toEqual(["what did the last session do?"]);
  });

  it("stays when the window is closed and opened again", async () => {
    const harness = createHarness();
    const first = await openChat(harness);
    await askHeld(first, "what did the last session do?");
    await first.user.type(first.input, "and what is left?{Enter}");
    first.view.unmount();
    // What the closed window left on the disk; the window itself sends nothing any more.
    const storage = memoryStorage();
    const kept = storageKey("test", STORAGE_NAMES.waiting);
    storage.set(kept, harness.storage.get(kept) ?? "");
    harness.store.dispatch({
      type: "conversation",
      key: "proj_atlas",
      update: (c) => ({ ...c, queued: null }),
    });
    const { store } = createHarness({ storage });
    renderLive({ ...harness, store }, CHAT);
    expect(await screen.findByTestId("chat-human-waiting")).toHaveTextContent("and what is left?");
    await answered(harness);
    await waitFor(() =>
      expect(sentLines(harness)).toEqual(["what did the last session do?", "and what is left?"]),
    );
  });

  it("goes out also when the person looks at another page by then", async () => {
    const t = await openChat();
    await askHeld(t, "what did the last session do?");
    await t.user.type(t.input, "and what is left?{Enter}");
    await t.user.click(screen.getByRole("link", { name: "Home" }));
    await waitFor(() => expect(screen.queryByTestId("chat")).toBeNull());
    await answered(t.harness);
    await waitFor(() =>
      expect(sentLines(t.harness)).toEqual(["what did the last session do?", "and what is left?"]),
    );
  });
});

describe("under the answer", () => {
  it("an answer that failed says so, and Ask again sends the same line", async () => {
    const t = await openChat();
    t.harness.daemon.state.nextChatTurn = { throws: THROWN };
    await t.user.type(t.input, "what is left?{Enter}");
    const again = await screen.findByTestId("chat-ask-again");
    expect(screen.getByTestId("chat-messages")).toHaveTextContent("I could not answer this.");
    await t.user.click(again);
    await waitFor(() => expect(sentLines(t.harness)).toEqual(["what is left?", "what is left?"]));
  });

  it("an answer that failed shows the question once, and never the error's own words", async () => {
    const t = await openChat();
    t.harness.daemon.state.nextChatTurn = { throws: THROWN };
    await t.user.type(t.input, "what is left?{Enter}");
    await screen.findByTestId("chat-ask-again");
    expect(saidLines()).toEqual(["what is left?"]);
    expect(screen.getByTestId("chat-messages")).not.toHaveTextContent(THROWN.message);
  });

  // l4-cred-engine L4-creds-4: the model did not answer; the reply says so, and the same line can
  // be asked again.
  it("a reply that says Claude did not answer has Ask again, which sends the same line", async () => {
    const t = await openChat();
    const failed = "Claude did not answer this time; ask again in a moment.";
    t.harness.daemon.state.nextChatTurn = { reply: failed, failed: true };
    await t.user.type(t.input, "what is left?{Enter}");
    const again = await screen.findByTestId("chat-ask-again");
    expect(screen.getAllByTestId("chat-agent").map((b) => b.textContent)).toEqual([
      `${failed}Ask again`,
    ]);
    await t.user.click(again);
    await waitFor(() => expect(sentLines(t.harness)).toEqual(["what is left?", "what is left?"]));
  });

  it("a line Forerunner closed on says so with Ask again, which sends the same line", async () => {
    const harness = createHarness();
    harness.daemon.state.conversations.set("proj_atlas", [
      {
        id: "t-closed",
        at: "2026-11-15T09:00:00.000Z",
        said: "what did the first session do?",
        source: "text",
        reply: null,
        interrupted: true,
      },
    ]);
    const { user } = await openChat(harness);
    expect(await screen.findByTestId("chat-no-answer")).toHaveTextContent(CLOSED_LINE);
    await user.click(screen.getByTestId("chat-ask-again"));
    await waitFor(() => expect(postedCalls(harness, "/chat/stream")).toHaveLength(1));
    const sent = postedCalls(harness, "/chat/stream")[0]?.body as { text: string } | undefined;
    expect(sent?.text).toBe("what did the first session do?");
  });

  it("a line it closed on after a change shows the change with its Undo, and no Ask again", async () => {
    const harness = createHarness();
    harness.daemon.state.conversations.set("proj_atlas", [
      {
        id: "t-closed",
        at: "2026-11-15T09:00:00.000Z",
        said: "we need an FAQ, put it on the list",
        source: "text",
        reply: null,
        interrupted: true,
        did: [
          {
            kind: "task.create",
            sentence: 'Added "Write the FAQ". Undo.',
            changeId: "chg-1",
            canUndo: true,
          },
        ],
      },
    ]);
    await openChat(harness);
    expect(await screen.findByTestId("chat-no-answer")).toHaveTextContent(CLOSED_AFTER_LINE);
    expect(screen.getByTestId("chat-action")).toHaveTextContent('Added "Write the FAQ".');
    expect(screen.getByTestId("chat-undo")).toBeEnabled();
    expect(screen.queryByTestId("chat-ask-again")).toBeNull();
  });

  it("the From line names up to three records, linking only those whose page shows them (C2-left-7)", async () => {
    const { user, harness, input } = await openChat();
    harness.daemon.state.nextChatReply = "You answered Mon to Fri 9 to 18 on 4 Nov.";
    harness.daemon.state.nextChatSources = [
      { kind: "card", title: "Opening hours", date: "4 Nov", link: "/inbox?answered=req_1" },
      {
        kind: "task",
        title: "Write the FAQ",
        date: "5 Nov",
        link: "/projects/proj_atlas/tasks?task=task_1",
      },
      { kind: "conversation", title: "your line", date: "6 Nov", link: null },
    ];
    await user.type(input, "what did I answer about the opening hours?");
    await user.click(screen.getByTestId("chat-send"));
    const from = await screen.findByTestId("chat-from");
    expect(from).toHaveTextContent(
      "From: Opening hours (4 Nov), Write the FAQ (5 Nov), your line (6 Nov)",
    );
    const links = within(from).getAllByTestId("chat-from-link");
    expect(links).toHaveLength(1);
    expect(links[0]).toHaveTextContent("Write the FAQ (5 Nov)");
    expect(recordLink("/talk")).toBeNull();
    expect(recordLink("/inbox?request=r")).toBeNull();
    expect(recordLink("/sessions/s1")).toBe("/sessions/s1");
  });

  it("L3-left-10: a reply that is its two changes' sentences joined shows them once, as the change rows", async () => {
    const { user, harness, input } = await openChat();
    const a = 'Added "Write the FAQ" to Atlas.';
    const b = 'Paused "Style the page".';
    harness.daemon.state.nextChatReply = `${a} ${b}`;
    harness.daemon.state.nextChatActions = [
      { kind: "task.create", summary: `${a} Undo.`, id: "chg_a", undoToken: "chg_a" },
      { kind: "task.transition", summary: `${b} Undo.`, id: "chg_b", undoToken: "chg_b" },
    ];
    await user.type(input, "add the FAQ task and pause the styling");
    await user.click(screen.getByTestId("chat-send"));
    await waitFor(() => expect(screen.getAllByTestId("chat-action")).toHaveLength(2));
    const agent = screen.getAllByTestId("chat-agent").at(-1) as HTMLElement;
    // Each sentence once: in its change row, never again above them.
    expect((agent.textContent ?? "").split(a).length).toBe(2);
    expect((agent.textContent ?? "").split(b).length).toBe(2);
  });
});
