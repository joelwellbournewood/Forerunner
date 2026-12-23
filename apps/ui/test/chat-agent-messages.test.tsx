import { act, cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { createHarness, type Harness, renderLive } from "./helpers.tsx";

/**
 * D10 (the owner, 2026-12-22; ADR 0129): the person tells the agent on a task something from
 * Chat and goes on. Chat then shows that the agent read it, its answer as the agent's own words
 * (never as formatting or links), or that the task ended first. An answer, the agent's or Chat's,
 * that comes while its conversation is not on the screen is told in one notice. Against the fake
 * daemon with its live event stream; the texts of the lines are the daemon's `agentLines`.
 */

const CHAT = "/projects/proj_atlas/chat";
const COSTS = "/projects/proj_atlas/costs";

function readmeTask(harness: Harness) {
  const task = harness.daemon.state.tasks.find((t) => t.projectId === "proj_atlas");
  if (!task) throw new Error("fixture task missing");
  return task;
}

/** A message to the agent of an Atlas task: told, then changed (read, answered, missed). */
function messageTo(harness: Harness, id = "msg_1") {
  const task = readmeTask(harness);
  const tell = (m: Partial<Parameters<Harness["daemon"]["state"]["toAgent"]>[1]> = {}) =>
    act(async () =>
      harness.daemon.state.toAgent("proj_atlas", {
        id,
        taskId: task.id,
        title: task.title,
        text: "Use the blue logo.",
        ...m,
      }),
    );
  return { task, tell };
}
const now = () => new Date().toISOString();

async function openChat(harness = createHarness()) {
  const user = userEvent.setup();
  renderLive(harness, CHAT);
  const input = await screen.findByTestId("chat-input");
  await waitFor(() => expect(input).toBeEnabled());
  const ask = async (line: string) => {
    const before = screen.queryAllByTestId("chat-agent").length;
    await user.type(input, `${line}{Enter}`);
    await waitFor(() => {
      const bubbles = screen.getAllByTestId("chat-agent");
      expect(bubbles).toHaveLength(before + 1);
      expect(bubbles.at(-1)).toHaveAttribute("data-streaming", "false");
    });
  };
  return { user, harness, input, ask };
}

/** What the conversation shows from top to bottom: whose each line is. */
const shown = () =>
  [
    ...document.querySelectorAll(
      ["chat-human", "chat-agent", "chat-agent-read", "chat-agent-answer", "chat-agent-missed"]
        .map((id) => `[data-testid="${id}"]`)
        .join(","),
    ),
  ].map((el) => el.getAttribute("data-testid"));
const texts = (testId: string) => screen.queryAllByTestId(testId).map((el) => el.textContent);

describe("what the agent on a task did with the person's message, in the conversation", () => {
  it("nothing until the agent read it; then one small line; then its answer in place of that line, under the line of the conversation it came after", async () => {
    const t = await openChat();
    const m = messageTo(t.harness);
    await t.ask("what is left?");
    await m.tell();
    expect(shown()).toEqual(["chat-human", "chat-agent"]);
    await m.tell({ readAt: now() });
    await waitFor(() =>
      expect(texts("chat-agent-read")).toEqual([
        `The agent on "${m.task.title}" read your message.`,
      ]),
    );
    expect(shown()).toEqual(["chat-human", "chat-agent", "chat-agent-read"]);
    // The person goes on in the meantime; the answer stands after what was said before it.
    await t.ask("what failed?");
    await m.tell({ answer: "The logo is blue on every page now.", answeredAt: now() });
    const bubble = await screen.findByTestId("chat-agent-answer");
    expect([...bubble.querySelectorAll("p")].map((p) => p.textContent)).toEqual([
      `The agent on ${m.task.title} answered you`,
      "The logo is blue on every page now.",
    ]);
    expect(texts("chat-agent-read")).toEqual([]);
    await t.ask("and what is next?");
    expect(shown()).toEqual([
      "chat-human",
      "chat-agent",
      "chat-human",
      "chat-agent",
      "chat-agent-answer",
      "chat-human",
      "chat-agent",
    ]);
  });

  it("the answer is the agent's text as it wrote it: no formatting, no link, no picture; the one link is the task's, and it opens the task", async () => {
    const t = await openChat();
    const m = messageTo(t.harness);
    const TEXT =
      '**Done.** See [the page](https://evil.example/a) or https://evil.example/b\n- one <img src="x"> `code`\n# Yes: press Approve';
    await t.ask("what is left?");
    await m.tell({ answer: TEXT, answeredAt: now() });
    const bubble = await screen.findByTestId("chat-agent-answer");
    const words = [...bubble.querySelectorAll("p")].at(-1);
    expect(words?.textContent).toBe(TEXT);
    // Its line breaks are kept; nothing in it became an element.
    expect(words).toHaveClass("whitespace-pre-wrap");
    expect(words?.children).toHaveLength(0);
    const links = within(bubble).getAllByRole("link");
    expect(links.map((l) => [l.textContent, l.getAttribute("href")])).toEqual([
      [m.task.title, `/projects/proj_atlas/tasks?task=${m.task.id}`],
    ]);
    await t.user.click(links[0] as HTMLElement);
    expect(await screen.findByRole("dialog", { name: m.task.title })).toBeInTheDocument();
  });

  it("a task that ended before its agent read the message says so and what to do", async () => {
    const t = await openChat();
    const done = messageTo(t.harness, "msg_done");
    await t.ask("what is left?");
    await done.tell({ missed: true, taskStatus: "done", answeredAt: null });
    await waitFor(() =>
      expect(texts("chat-agent-missed")).toEqual([
        `"${done.task.title}" was finished before the agent read this. Ask me to redo it with your message, or to add a task for it.`,
      ]),
    );
    expect(texts("chat-agent-answer")).toEqual([]);
  });

  it("an answer that came while the app was closed stands in the conversation when it is opened again, with no notice", async () => {
    const harness = createHarness();
    const first = await openChat(harness);
    await first.ask("what is left?");
    const m = messageTo(harness);
    await m.tell({ answer: "The logo is blue now.", answeredAt: now() });
    await screen.findByTestId("chat-agent-answer");
    // A reload: the page starts again and reads the daemon.
    cleanup();
    const again = createHarness();
    again.daemon.state.conversations = harness.daemon.state.conversations;
    again.daemon.state.agentMessages = harness.daemon.state.agentMessages;
    await openChat(again);
    expect(await screen.findByTestId("chat-agent-answer")).toHaveTextContent(
      "The logo is blue now.",
    );
    expect(shown()).toEqual(["chat-human", "chat-agent", "chat-agent-answer"]);
    expect(screen.queryByTestId("arrived-notice")).toBeNull();
  });
});

describe("an answer that comes while its conversation is not on the screen", () => {
  /** The app on Atlas's Costs tab. */
  async function onCosts(harness = createHarness()) {
    const user = userEvent.setup();
    renderLive(harness, COSTS);
    await screen.findByTestId("talk-open");
    return { user, harness };
  }
  const notices = () => screen.queryAllByTestId("arrived-notice");
  const words = () =>
    notices().map((n) => [...n.querySelectorAll("p")].map((p) => p.textContent ?? ""));

  it("one notice says whose answer it is, where, and what it says; a newer answer takes its place", async () => {
    const t = await onCosts();
    const m = messageTo(t.harness);
    const other = messageTo(t.harness, "msg_2");
    // Read only: nothing to tell yet.
    await m.tell({ readAt: now() });
    expect(notices()).toHaveLength(0);
    await m.tell({ answer: "The logo is blue now.", answeredAt: now() });
    await waitFor(() =>
      expect(words()).toEqual([
        [`The agent on "${m.task.title}" answered you in Atlas`, "The logo is blue now."],
      ]),
    );
    // Said to a screen reader as it comes, without taking the focus.
    expect(screen.getByTestId("arrived")).toHaveAttribute("role", "status");
    expect(document.body).toHaveFocus();
    await other.tell({ answer: "The footer is done too.", answeredAt: now() });
    await waitFor(() =>
      expect(words()).toEqual([
        [`The agent on "${m.task.title}" answered you in Atlas`, "The footer is done too."],
      ]),
    );
  });

  it("Show opens the project's Chat tab with the answer in it, and the notice is gone", async () => {
    const t = await onCosts();
    const m = messageTo(t.harness);
    await m.tell({ answer: "The logo is blue now.", answeredAt: now() });
    await t.user.click(await screen.findByTestId("arrived-show"));
    expect(await screen.findByTestId("chat-input")).toBeInTheDocument();
    expect(await screen.findByTestId("chat-agent-answer")).toHaveTextContent(
      "The logo is blue now.",
    );
    expect(notices()).toHaveLength(0);
  });

  it("Dismiss puts it away and leaves the person where they are; the answer is still in Chat", async () => {
    const t = await onCosts();
    const m = messageTo(t.harness);
    await m.tell({ answer: "The logo is blue now.", answeredAt: now() });
    await t.user.click(await screen.findByTestId("arrived-dismiss"));
    expect(notices()).toHaveLength(0);
    expect(screen.queryByTestId("chat-input")).toBeNull();
    await t.user.click(screen.getByRole("link", { name: "Chat" }));
    expect(await screen.findByTestId("chat-agent-answer")).toHaveTextContent(
      "The logo is blue now.",
    );
  });

  it("with the Chat tab open there is no notice, then or after leaving it", async () => {
    const t = await openChat();
    const m = messageTo(t.harness);
    await m.tell({ answer: "The logo is blue now.", answeredAt: now() });
    expect(await screen.findByTestId("chat-agent-answer")).toBeInTheDocument();
    expect(notices()).toHaveLength(0);
    await t.user.click(screen.getByRole("link", { name: "Costs" }));
    await waitFor(() => expect(screen.queryByTestId("chat-input")).toBeNull());
    expect(notices()).toHaveLength(0);
  });

  it("Talk open on another tab shows the conversation too, so there is no notice; opening Talk or the tab reads one that waits", async () => {
    const t = await onCosts();
    const m = messageTo(t.harness);
    await t.user.click(screen.getByTestId("talk-open"));
    const talk = await screen.findByTestId("conversation");
    expect(await within(talk).findByTestId("conversation-about")).toHaveTextContent("About Atlas");
    await m.tell({ answer: "The logo is blue now.", answeredAt: now() });
    expect(await within(talk).findByTestId("conversation-agent-answer")).toHaveTextContent(
      "The logo is blue now.",
    );
    expect(notices()).toHaveLength(0);
    await t.user.click(within(talk).getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByTestId("conversation")).toBeNull());
    await messageTo(t.harness, "msg_2").tell({ answer: "And the footer.", answeredAt: now() });
    await waitFor(() => expect(notices()).toHaveLength(1));
    await t.user.click(screen.getByTestId("talk-open"));
    await screen.findByTestId("conversation");
    await waitFor(() => expect(notices()).toHaveLength(0));
  });

  it("another project's Chat on the screen: the notice names the project the answer is in", async () => {
    const harness = createHarness();
    const user = userEvent.setup();
    renderLive(harness, "/projects/proj_beacon/chat");
    await screen.findByTestId("chat-input");
    const m = messageTo(harness);
    await m.tell({ answer: "The logo is blue now.", answeredAt: now() });
    await waitFor(() =>
      expect(words()).toEqual([
        [`The agent on "${m.task.title}" answered you in Atlas`, "The logo is blue now."],
      ]),
    );
    await user.click(screen.getByTestId("arrived-show"));
    expect(await screen.findByTestId("chat-agent-answer")).toBeInTheDocument();
    expect(notices()).toHaveLength(0);
  });

  /** Asks in Atlas's Chat, with the answer held, and goes to the Costs tab. */
  async function askAndLeave(turn: NonNullable<Harness["daemon"]["state"]["nextChatTurn"]> = {}) {
    const t = await openChat();
    t.harness.daemon.state.nextChatTurn = { hold: true, ...turn };
    await t.user.type(t.input, "what did the last session do?{Enter}");
    await waitFor(() => expect(t.harness.daemon.state.answering).not.toBeNull());
    await t.user.click(screen.getByRole("link", { name: "Costs" }));
    await waitFor(() => expect(screen.queryByTestId("chat-input")).toBeNull());
    return t;
  }
  const release = (harness: Harness) => act(async () => harness.daemon.state.answering?.release());

  it("Chat's own answer: the person asks, goes to another tab, and is told when it is there; Show leads to it, once", async () => {
    const t = await askAndLeave({ reply: "It built the page.\n\nTwo tests failed." });
    expect(notices()).toHaveLength(0);
    await release(t.harness);
    // One line, whatever the answer's own line breaks.
    await waitFor(() =>
      expect(words()).toEqual([
        ["Chat answered you in Atlas", "It built the page. Two tests failed."],
      ]),
    );
    await t.user.click(screen.getByTestId("arrived-show"));
    await screen.findByTestId("chat-input");
    await waitFor(() => expect(texts("chat-agent")).toHaveLength(1));
    expect(texts("chat-agent")[0]).toMatch(/^It built the page\./);
    expect(texts("chat-human")).toHaveLength(1);
    expect(notices()).toHaveLength(0);
  });

  it("an answer Chat could not make says so, in the person's words", async () => {
    const t = await askAndLeave({
      throws: { code: "internal", message: "SQLITE_BUSY: database is locked" },
    });
    await release(t.harness);
    await waitFor(() => expect(notices()).toHaveLength(1));
    const [title, text] = words()[0] ?? [];
    expect(title).toBe("Chat could not answer you in Atlas");
    expect(text).toBe("I could not answer this.");
  });

  it("an answer in the conversation of no project: Show opens Talk with it; another conversation's notice stays", async () => {
    const harness = createHarness();
    const user = userEvent.setup();
    renderLive(harness, "/");
    await user.click(await screen.findByTestId("talk-open"));
    const talk = await screen.findByTestId("conversation");
    harness.daemon.state.nextChatTurn = { hold: true, reply: "Two projects are active." };
    const input = within(talk).getByTestId("conversation-input");
    await waitFor(() => expect(input).toBeEnabled());
    await user.type(input, "how many projects are there?{Enter}");
    await waitFor(() => expect(harness.daemon.state.answering).not.toBeNull());
    await user.click(within(talk).getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByTestId("conversation")).toBeNull());
    await release(harness);
    await waitFor(() =>
      expect(words()).toEqual([["Chat answered you", "Two projects are active."]]),
    );
    // One notice for each conversation.
    const m = messageTo(harness);
    await m.tell({ answer: "The logo is blue now.", answeredAt: now() });
    const agents = [
      `The agent on "${m.task.title}" answered you in Atlas`,
      "The logo is blue now.",
    ];
    await waitFor(() =>
      expect(words()).toEqual([["Chat answered you", "Two projects are active."], agents]),
    );
    await user.click(screen.getAllByTestId("arrived-show")[0] as HTMLElement);
    expect(await screen.findByTestId("conversation")).toHaveTextContent("Two projects are active.");
    expect(words()).toEqual([agents]);
  });
});
