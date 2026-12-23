import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import type { EventSourceLike } from "../src/api/sse.ts";
import { seedFromMessage } from "../src/pages/project/NewTaskDialog.tsx";
import { AppRoutes } from "../src/routes.tsx";
import { AppProvider } from "../src/store/context.tsx";
import { createStore } from "../src/store/store.ts";
import { createHarness, postedCalls, renderApp } from "./helpers.tsx";

/**
 * The chat (design §3.9): one conversation per project, kept by the daemon and shown the same
 * in the project's Chat tab and in Talk; a reply's changes as plain sentences with one Undo; a
 * Yes/No card that stays until it is answered; "Make this a task" only under the person's own
 * lines; three example phrases under the input.
 */
describe("Quick chat", () => {
  it("streams the reply, with no first-token badge or cost chip on it", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    renderApp("/projects/proj_atlas/chat", harness);
    const input = await screen.findByTestId("chat-input");
    await waitFor(() => expect(input).toBeEnabled());
    await user.type(input, "what happened last session?");
    await user.click(screen.getByTestId("chat-send"));
    expect(await screen.findByTestId("chat-human")).toHaveTextContent(
      "what happened last session?",
    );
    await waitFor(() =>
      expect(screen.getByTestId("chat-agent")).toHaveTextContent(
        /Atlas: you asked "what happened last session\?"/,
      ),
    );
    const agent = screen.getByTestId("chat-agent");
    expect(agent).toHaveAttribute("data-streaming", "false");
    // Before (the 2026-11-01 walk): "first token 420 ms" and "$0.01" under every reply.
    expect(agent).not.toHaveTextContent(/first token/);
    expect(agent).not.toHaveTextContent("$0.01");
    const call = postedCalls(harness, "/chat/stream")[0]?.body as Record<string, unknown>;
    expect(call).toMatchObject({
      humanId: "human_alice",
      agentId: "agent_alice",
      projectId: "proj_atlas",
      projectTab: true,
      text: "what happened last session?",
      source: "text",
    });
  });

  it("without a Claude key, a command still runs and any other line says where to add one (U-047)", async () => {
    const user = userEvent.setup();
    const harness = createHarness({ noModel: true });
    renderApp("/projects/proj_atlas/chat", harness);
    const input = await screen.findByTestId("chat-input");
    await waitFor(() => expect(input).toBeEnabled());
    await user.type(input, "add a task: write the README");
    await user.click(screen.getByTestId("chat-send"));
    await waitFor(() =>
      expect(screen.getByTestId("chat-agent")).toHaveTextContent(
        'Added "write the README" to Atlas.',
      ),
    );
    expect(screen.getByTestId("chat-agent")).not.toHaveTextContent(/fr setup/);
    expect(harness.daemon.state.tasks.find((t) => t.title === "write the README")?.status).toBe(
      "ready",
    );
    // A command that acted is no line to make a task of (design §3.9).
    expect(within(screen.getByTestId("chat-human")).queryByTestId("make-task")).toBeNull();

    await user.type(input, "What should we do first?");
    await user.click(screen.getByTestId("chat-send"));
    await waitFor(() => expect(screen.getAllByTestId("chat-agent")).toHaveLength(2));
    const told = screen.getAllByTestId("chat-agent")[1] as HTMLElement;
    await waitFor(() =>
      expect(told).toHaveTextContent("No Claude key or subscription is set up yet"),
    );
    expect(told).toHaveTextContent("Settings → Accounts and keys → Open the setup assistant");
    expect(told).not.toHaveTextContent(/fr setup/);
    // No error: the line was answered, not refused.
    expect(within(told).queryByText(/HTTP 503|provider_auth/)).toBeNull();
  });

  it("while the plan from the brief waits, 'start a session' says so at once, as the Start dialog does, with no Yes/No card", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    const { state } = harness.daemon;
    state.tasks = state.tasks.filter((t) => t.projectId !== "proj_atlas");
    state.intake.proj_atlas = {
      projectId: "proj_atlas",
      state: "pending",
      requestId: null,
      outcome: null,
      appliedAt: null,
      docs: null,
      error: null,
    };
    renderApp("/projects/proj_atlas/chat", harness);
    const input = await screen.findByTestId("chat-input");
    await waitFor(() => expect(input).toBeEnabled());
    await user.type(input, "start a session");
    await user.click(screen.getByTestId("chat-send"));
    await waitFor(() =>
      expect(screen.getByTestId("chat-agent")).toHaveTextContent(
        "Nothing can run yet: the plan from your brief waits for your approval. Review it in the Inbox.",
      ),
    );
    expect(screen.queryByTestId("pending-confirmation")).toBeNull();
  });

  it("shows the read-back once on a Yes/No card and sends the word yes; the change reads as a sentence", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    renderApp("/projects/proj_atlas/chat", harness);
    const input = await screen.findByTestId("chat-input");
    await waitFor(() => expect(input).toBeEnabled());
    await user.type(input, "please start a session");
    await user.click(screen.getByTestId("chat-send"));
    const confirmation = await screen.findByTestId("pending-confirmation");
    expect(confirmation).toHaveTextContent("You want to start a session with a budget of $4.00.");
    // One figure, once: the question names the amount, so no "Estimated $4.00" under it.
    expect(confirmation).not.toHaveTextContent("Estimated");
    expect(confirmation.textContent?.match(/\$\d/g)).toHaveLength(1);
    // Shown once: the reply's own text does not repeat the read-back (the walk saw it twice).
    expect(screen.getAllByText(/You want to start a session/)).toHaveLength(1);
    const sessionsBefore = harness.daemon.state.sessions.length;
    await user.click(within(confirmation).getByTestId("confirm-yes"));
    await waitFor(() => expect(postedCalls(harness, "/chat/stream")).toHaveLength(2));
    const second = postedCalls(harness, "/chat/stream")[1]?.body as { text?: string } | undefined;
    expect(second?.text).toBe("yes");
    await waitFor(() =>
      expect(screen.queryByTestId("pending-confirmation")).not.toBeInTheDocument(),
    );
    await waitFor(() => expect(screen.getAllByTestId("chat-agent")).toHaveLength(2));
    const agents = screen.getAllByTestId("chat-agent");
    expect(agents[1]).toHaveTextContent("Started a session on Atlas (up to $5.00).");
    // No raw command chip ("session_start: ...", "task.create: ...").
    expect(agents[1]).not.toHaveTextContent(/session_start|session\.start:/);
    // The answered read-back says what became of it.
    expect(screen.getByTestId("readback-closed")).toHaveTextContent("(you said yes)");
    // The turn links the session the start began (phase E), as the daemon's conversation does
    // (the fake's scripted session may have ended by now: its status is not the point).
    expect(harness.daemon.state.sessions).toHaveLength(sessionsBefore + 1);
    const started = harness.daemon.state.sessions.at(-1);
    expect(started?.projectId).toBe("proj_atlas");
    expect(started?.trigger).toBe("manual");
    const link = await screen.findByTestId("chat-session-link");
    expect(link).toHaveTextContent("Open the session");
    expect(link).toHaveAttribute("href", `/sessions/${started?.id}`);
  });

  it("a start the chat made links the session it started (phase E)", async () => {
    const harness = createHarness();
    harness.daemon.state.conversations.set("proj_atlas", [
      {
        id: "turn_start",
        at: "2026-03-05T08:00:00.000Z",
        said: "yes",
        source: "text",
        reply: {
          text: "",
          actions: [
            {
              kind: "session.start",
              sentence: "Started a session on Atlas (up to $5.00).",
              changeId: "chg_start",
              canUndo: true,
              sessionId: "sess_started",
            },
          ],
          question: null,
          notice: false,
          readback: null,
          waiting: false,
          card: null,
        },
      },
    ]);
    renderApp("/projects/proj_atlas/chat", harness);
    const link = await screen.findByTestId("chat-session-link");
    expect(link).toHaveTextContent("Open the session");
    expect(link).toHaveAttribute("href", "/sessions/sess_started");
    expect(screen.getByTestId("chat-action")).toHaveTextContent(
      "Started a session on Atlas (up to $5.00).",
    );
  });

  it("a question typed while a card waits does not drop the card (design §3.9)", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    renderApp("/projects/proj_atlas/chat", harness);
    const input = await screen.findByTestId("chat-input");
    await waitFor(() => expect(input).toBeEnabled());
    await user.type(input, "please start a session");
    await user.click(screen.getByTestId("chat-send"));
    await screen.findByTestId("pending-confirmation");
    await user.type(input, "how much will it cost?");
    await user.click(screen.getByTestId("chat-send"));
    await waitFor(() => expect(screen.getAllByTestId("chat-agent")).toHaveLength(2));
    await waitFor(() =>
      expect(screen.getAllByTestId("chat-agent")[1]).toHaveAttribute("data-streaming", "false"),
    );
    // Before: the card's buttons vanished with no word once another line was typed.
    const card = screen.getByTestId("pending-confirmation");
    expect(within(card).getByTestId("confirm-yes")).toBeEnabled();
  });

  it("keeps the conversation and an unanswered Yes/No card across a tab switch and a reload: the daemon keeps them (U-071)", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    const first = renderApp("/projects/proj_atlas/chat", harness);
    const input = await screen.findByTestId("chat-input");
    await waitFor(() => expect(input).toBeEnabled());
    await user.type(input, "please start a session");
    await user.click(screen.getByTestId("chat-send"));
    await screen.findByTestId("pending-confirmation");

    // Another tab and back: the conversation and the card are still there.
    await user.click(screen.getByTestId("tab-tasks"));
    await screen.findAllByTestId("task-row");
    expect(screen.queryByTestId("chat-human")).not.toBeInTheDocument();
    await user.click(screen.getByTestId("tab-chat"));
    expect(await screen.findByTestId("chat-human")).toHaveTextContent("please start a session");
    expect(screen.getByTestId("pending-confirmation")).toHaveTextContent(
      "You want to start a session with a budget of $4.00.",
    );

    // A reload: a new store over empty browser storage; the daemon has the conversation.
    first.unmount();
    const blank = new Map<string, string>();
    const emptyStorage = {
      get: (k: string) => blank.get(k) ?? null,
      set: (k: string, v: string) => void blank.set(k, v),
      remove: (k: string) => void blank.delete(k),
    };
    const reloaded = {
      ...harness,
      storage: emptyStorage,
      store: createStore(harness.store.getState().config, emptyStorage),
    };
    renderApp("/projects/proj_atlas/chat", reloaded);
    expect(await screen.findByTestId("chat-human")).toHaveTextContent("please start a session");
    const card = await screen.findByTestId("pending-confirmation");
    await waitFor(() => expect(screen.getByTestId("chat-input")).toBeEnabled());
    await user.click(within(card).getByTestId("confirm-yes"));
    await waitFor(() => expect(postedCalls(harness, "/chat/stream")).toHaveLength(2));
    const answer = postedCalls(harness, "/chat/stream")[1]?.body as { text?: string } | undefined;
    expect(answer?.text).toBe("yes");
    await waitFor(() =>
      expect(screen.queryByTestId("pending-confirmation")).not.toBeInTheDocument(),
    );
  });

  it("keeps each project's conversation apart (U-071)", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    renderApp("/projects/proj_atlas/chat", harness);
    const input = await screen.findByTestId("chat-input");
    await waitFor(() => expect(input).toBeEnabled());
    await user.type(input, "what happened last session?");
    await user.click(screen.getByTestId("chat-send"));
    await screen.findByTestId("chat-human");
    await waitFor(() =>
      expect(screen.getByTestId("chat-agent")).toHaveAttribute("data-streaming", "false"),
    );
    await user.click(screen.getByTestId("active-project"));
    await user.click(within(screen.getByTestId("project-switcher")).getByText("Beacon"));
    await user.click(await screen.findByTestId("tab-chat"));
    await screen.findByTestId("chat-input");
    await screen.findByTestId("chat-empty");
    expect(screen.queryByTestId("chat-human")).not.toBeInTheDocument();
  });

  it("sends no when declined", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    renderApp("/projects/proj_atlas/chat", harness);
    const input = await screen.findByTestId("chat-input");
    await waitFor(() => expect(input).toBeEnabled());
    await user.type(input, "start a session now");
    await user.click(screen.getByTestId("chat-send"));
    const confirmation = await screen.findByTestId("pending-confirmation");
    await user.click(within(confirmation).getByTestId("confirm-no"));
    await waitFor(() => expect(postedCalls(harness, "/chat/stream")).toHaveLength(2));
    const second = postedCalls(harness, "/chat/stream")[1]?.body as { text?: string } | undefined;
    expect(second?.text).toBe("no");
    // A "yes" after the card was answered here asks what it is for.
    await user.type(input, "yes");
    await user.click(screen.getByTestId("chat-send"));
    await waitFor(() => expect(screen.getAllByTestId("chat-agent")).toHaveLength(3));
    // l4-chat-answers (L4-chat-102): it names a next step.
    expect(screen.getAllByTestId("chat-agent")[2]).toHaveTextContent(
      'Yes to what? Nothing is waiting for your yes. Say what you want done, for example "run it now" to start a session.',
    );
  });

  // Review of fix/chat (2026-11-01): after "stop everything" in Chat the header showed no
  // stopped bar until the window was reloaded (it read the kill state at start only).
  it("'stop everything' shows the header's stopped bar at once; 'resume' takes it away", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    renderApp("/projects/proj_atlas/chat", harness);
    const input = await screen.findByTestId("chat-input");
    await waitFor(() => expect(input).toBeEnabled());
    expect(screen.queryByTestId("kill-banner")).toBeNull();
    await user.type(input, "stop everything");
    await user.click(screen.getByTestId("chat-send"));
    await waitFor(() =>
      expect(screen.getByTestId("chat-agent")).toHaveTextContent("Stopped every running session."),
    );
    await waitFor(() => expect(screen.getByTestId("kill-banner")).toBeInTheDocument());
    await user.type(input, "resume");
    await user.click(screen.getByTestId("chat-send"));
    await waitFor(() => expect(screen.getAllByTestId("chat-agent")).toHaveLength(2));
    await waitFor(() => expect(screen.queryByTestId("kill-banner")).toBeNull());
  });

  it("turns your own message into a ready task through the prefilled dialog (U-016); never an agent's reply", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    renderApp("/projects/proj_atlas/chat", harness);
    const input = await screen.findByTestId("chat-input");
    await waitFor(() => expect(input).toBeEnabled());
    await user.type(input, "Add a dark mode toggle to the docs site");
    await user.click(screen.getByTestId("chat-send"));
    const agent = await screen.findByTestId("chat-agent");
    await waitFor(() => expect(agent).toHaveAttribute("data-streaming", "false"));
    // "Make this a task" only under the person's own lines (design §3.9).
    expect(within(agent).queryByTestId("make-task")).toBeNull();
    const human = screen.getByTestId("chat-human");
    await user.click(within(human).getByTestId("make-task"));
    const dialog = await screen.findByTestId("new-task-dialog");
    expect(within(dialog).getByTestId("task-title")).toHaveValue(
      "Add a dark mode toggle to the docs site",
    );
    expect(within(dialog).getByTestId("task-outcome")).toHaveValue(
      "Add a dark mode toggle to the docs site",
    );
    // No draft choice in New task (design §3.5): what the person adds is ready for a session.
    expect(within(dialog).queryByTestId("task-status")).toBeNull();
    await user.click(within(dialog).getByTestId("create-task"));
    await waitFor(() => expect(postedCalls(harness, "/projects/proj_atlas/tasks")).toHaveLength(1));
    expect(postedCalls(harness, "/projects/proj_atlas/tasks")[0]?.body).toMatchObject({
      title: "Add a dark mode toggle to the docs site",
      status: "ready",
    });
    expect(await screen.findByTestId("task-created")).toHaveTextContent("Task created");
  });

  it("offers three example phrases under the input; one fills it", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    renderApp("/projects/proj_atlas/chat", harness);
    const examples = await screen.findByTestId("chat-examples");
    expect(examples).toHaveTextContent("what is left?");
    expect(examples).toHaveTextContent("add a task: …");
    expect(examples).toHaveTextContent("stop after this task");
    await user.click(within(examples).getByText("stop after this task"));
    expect(screen.getByTestId("chat-input")).toHaveValue("stop after this task");
  });

  it("derives a short title from the first line", () => {
    const seed = seedFromMessage(`${"x".repeat(100)}\nsecond line`);
    expect(seed.title).toHaveLength(80);
    expect(seed.title.endsWith("…")).toBe(true);
    expect(seed.status).toBe("ready");
    expect(seedFromMessage("ok").title).toBe("ok (from chat)");
  });

  it("U-105 (F13): 'go on with \"X\"' on a task you paused resumes it at once with an Undo, no question and no Make this a task; also with ', thanks' after the title", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    const { state } = harness.daemon;
    const task = state.tasks.find((t) => t.title === "Decide the versioning scheme");
    if (!task) throw new Error("fixture task missing");
    const status = () => state.tasks.find((t) => t.id === task.id)?.status;
    renderApp("/projects/proj_atlas/chat", harness);
    const input = await screen.findByTestId("chat-input");
    await waitFor(() => expect(input).toBeEnabled());
    // Before (the owner's run, 10 Dec 2026): "Nothing changed, and nothing waits for your yes.
    // ..." with only "Make this a task" under the line.
    for (const [at, line] of [
      'I have seen the page now, go on with "Decide the versioning scheme"',
      'I have seen the page now, go on with "Decide the versioning scheme", thanks',
    ].entries()) {
      task.status = "needs_human";
      state.taskMeta.pausedByPerson.add(task.id);
      await user.type(input, line);
      await user.click(screen.getByTestId("chat-send"));
      await waitFor(() => expect(screen.getAllByTestId("chat-agent")).toHaveLength(at + 1));
      const reply = screen.getAllByTestId("chat-agent")[at] as HTMLElement;
      await waitFor(() => expect(reply).toHaveAttribute("data-streaming", "false"));
      expect(reply).toHaveTextContent(
        '"Decide the versioning scheme" is ready again. It runs at your next Start.',
      );
      expect(within(reply).getByTestId("chat-undo")).toBeEnabled();
      expect(screen.queryByTestId("pending-confirmation")).toBeNull();
      expect(status()).toBe("ready");
    }
    expect(screen.queryByTestId("make-task")).toBeNull();
  });
});

describe("Talk shows the conversation of the project on screen (design §3.9)", () => {
  it("on a project page, Talk shows the Chat tab's lines and what is typed there reaches the Chat tab", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    renderApp("/projects/proj_atlas/chat", harness);
    const input = await screen.findByTestId("chat-input");
    await waitFor(() => expect(input).toBeEnabled());
    await user.type(input, "what happened last session?");
    await user.click(screen.getByTestId("chat-send"));
    await waitFor(() =>
      expect(screen.getByTestId("chat-agent")).toHaveAttribute("data-streaming", "false"),
    );

    await user.click(screen.getByTestId("talk-open"));
    const talk = await screen.findByTestId("conversation");
    expect(within(talk).getByTestId("conversation-about")).toHaveTextContent("About Atlas");
    // Before: Talk started empty and kept its own lines, so the two disagreed.
    expect(await within(talk).findByTestId("conversation-human")).toHaveTextContent(
      "what happened last session?",
    );
    await user.type(within(talk).getByTestId("conversation-input"), "add a task: write the FAQ");
    await user.click(within(talk).getByTestId("conversation-send"));
    await waitFor(() => expect(within(talk).getAllByTestId("conversation-agent")).toHaveLength(2));
    // Talk spoke about the project on screen, not a hidden "active" one.
    const sent = postedCalls(harness, "/chat/stream")[1]?.body as Record<string, unknown>;
    expect(sent).toMatchObject({ projectId: "proj_atlas", projectTab: true });
    // The Chat tab behind it shows the same new turn.
    await waitFor(() => expect(screen.getAllByTestId("chat-human")).toHaveLength(2));
    expect(screen.getAllByTestId("chat-human")[1]).toHaveTextContent("add a task: write the FAQ");
  });

  it("on Home, Talk is the conversation outside any project", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    renderApp("/", harness);
    await user.click(await screen.findByTestId("talk-open"));
    const talk = await screen.findByTestId("conversation");
    expect(within(talk).getByTestId("conversation-about")).toHaveTextContent(
      "Not about one project",
    );
    const input = within(talk).getByTestId("conversation-input");
    await waitFor(() => expect(input).toBeEnabled());
    await user.type(input, "what needs me?");
    await user.click(within(talk).getByTestId("conversation-send"));
    await waitFor(() => expect(postedCalls(harness, "/chat/stream")).toHaveLength(1));
    const sent = postedCalls(harness, "/chat/stream")[0]?.body as Record<string, unknown>;
    expect(sent).not.toHaveProperty("projectId");
    expect(await within(talk).findByTestId("conversation-human")).toHaveTextContent(
      "what needs me?",
    );
  });
});

// l4-chat-depth (L4-chat-210): chat's start read-back names its budget with two decimals.
describe("l4-chat-depth, run L4: the start read-back's money (L4-chat-210)", () => {
  it("'run it now' reads back 'Start a session on Atlas (up to $5.00)?' on a Yes/No card; Yes says it started with the same figure", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    renderApp("/projects/proj_atlas/chat", harness);
    const input = await screen.findByTestId("chat-input");
    await waitFor(() => expect(input).toBeEnabled());
    await user.type(input, "run it now");
    await user.click(screen.getByTestId("chat-send"));
    const confirmation = await screen.findByTestId("pending-confirmation");
    expect(confirmation).toHaveTextContent("Start a session on Atlas (up to $5.00)?");
    expect(confirmation.textContent ?? "").not.toMatch(/\$\d+\)/);
    await user.click(within(confirmation).getByTestId("confirm-yes"));
    await waitFor(() =>
      expect(screen.getAllByTestId("chat-agent").at(-1)).toHaveTextContent(
        "Started a session on Atlas (up to $5.00).",
      ),
    );
  });
});

describe("l4-chat-answers, run L4: a yes typed under a question in words (L4-chat-102)", () => {
  it("'yes' under an answer that asked in words gets 'Yes to what?' with its next step, and no Yes/No card appears", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    renderApp("/projects/proj_atlas/chat", harness);
    const input = await screen.findByTestId("chat-input");
    await waitFor(() => expect(input).toBeEnabled());
    harness.daemon.state.nextChatReply = "Two tasks are ready. Shall I start a session on Atlas?";
    await user.type(input, "what is left?");
    await user.click(screen.getByTestId("chat-send"));
    await waitFor(() => expect(screen.getAllByTestId("chat-agent")).toHaveLength(1));
    await user.type(input, "yes");
    await user.click(screen.getByTestId("chat-send"));
    await waitFor(() => expect(screen.getAllByTestId("chat-agent")).toHaveLength(2));
    expect(postedCalls(harness, "/chat/stream").at(-1)?.body).toMatchObject({ text: "yes" });
    expect(screen.getAllByTestId("chat-agent")[1]).toHaveTextContent(
      'Yes to what? Nothing is waiting for your yes. Say what you want done, for example "run it now" to start a session.',
    );
    expect(screen.queryByTestId("pending-confirmation")).toBeNull();
  });
});

describe("l4-chat-answers, run L4, fixup: the option pressed under 'Which project: …?' (review, blocking 1)", () => {
  it("'add a task there: …' with no project named asks with the projects as buttons; pressing one adds the task there", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    renderApp("/projects/proj_atlas/chat", harness);
    const input = await screen.findByTestId("chat-input");
    await waitFor(() => expect(input).toBeEnabled());
    await user.type(input, "add a task there: write the about page");
    await user.click(screen.getByTestId("chat-send"));
    await waitFor(() => expect(screen.getAllByTestId("chat-agent")).toHaveLength(1));
    const asked = screen.getAllByTestId("chat-agent")[0] as HTMLElement;
    expect(asked).toHaveTextContent("Which project: Atlas or Beacon?");
    await user.click(within(asked).getByRole("button", { name: "Beacon" }));
    await waitFor(() => expect(screen.getAllByTestId("chat-agent")).toHaveLength(2));
    expect(postedCalls(harness, "/chat/stream").at(-1)?.body).toMatchObject({ text: "Beacon" });
    expect(screen.getAllByTestId("chat-agent")[1]).toHaveTextContent(
      'Added "Write the about page" to Beacon.',
    );
    expect(
      harness.daemon.state.tasks
        .filter((t) => t.title === "Write the about page")
        .map((t) => t.projectId),
    ).toEqual(["proj_beacon"]);
  });
});

describe("l4-selftasks-chat, run L4: the open chat follows a card answered in the Inbox (L4-selftasks-117)", () => {
  it("after inbox.changed the chat reads the conversation again: Yes and No are gone without a reload", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    // The daemon's /events stream from the fake daemon's listeners, open at once.
    const factory = (_url: string): EventSourceLike => {
      const listeners = new Map<string, Array<(ev: MessageEvent) => void>>();
      const fromDaemon = (event: string, data: unknown) => {
        for (const l of listeners.get(event) ?? [])
          l({ data: JSON.stringify(data) } as MessageEvent);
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
    render(
      <AppProvider
        client={harness.client}
        store={harness.store}
        streamOptions={{ eventSource: factory, setTimer: () => 0, clearTimer: () => {} }}
      >
        <MemoryRouter initialEntries={["/projects/proj_atlas/chat"]}>
          <AppRoutes />
        </MemoryRouter>
      </AppProvider>,
    );
    const input = await screen.findByTestId("chat-input");
    await waitFor(() => expect(input).toBeEnabled());
    await user.type(input, "please start a session");
    await user.click(screen.getByTestId("chat-send"));
    const card = await screen.findByTestId("pending-confirmation");
    expect(within(card).getByTestId("confirm-yes")).toBeEnabled();
    // The card is answered in the Inbox: the daemon's conversation no longer shows it waiting,
    // and the stream says the Inbox changed and names the card's conversation, as the daemon's
    // close of a card does (l4-selftasks-carried, L4f-left-1 and -6: the chat is read again for
    // the conversation the daemon names, no longer for every inbox.changed).
    harness.daemon.state.pendingConfirmation = null;
    for (const l of harness.daemon.state.listeners) {
      l("inbox.changed", { blockingCount: 0, needsYouCount: 0 });
      l("conversation.changed", { projectId: "proj_atlas" });
    }
    await waitFor(() => expect(screen.queryByTestId("confirm-yes")).toBeNull());
  });
});

// l4-starts-carried (L4a-left-5): chat's "run it now" while the subscription rests is kept for
// its reset, as the Start dialog's "Start at 15:40" is: the read-back names the time and Yes
// starts no session now.
describe("l4-starts-carried, run L4", () => {
  it("L4a-left-5: 'run it now' while the subscription rests reads back 'Start a session on Atlas at 15:40 (up to $5.00)?'; Yes keeps it and starts nothing now", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    harness.daemon.state.credentialWaitNow.proj_atlas = {
      text: "Nothing can run until 15:40 (your subscription's limit). Press Start and the work starts then.",
      save: null,
      startable: true,
    };
    renderApp("/projects/proj_atlas/chat", harness);
    const input = await screen.findByTestId("chat-input");
    await waitFor(() => expect(input).toBeEnabled());
    await user.type(input, "run it now");
    await user.click(screen.getByTestId("chat-send"));
    const confirmation = await screen.findByTestId("pending-confirmation");
    expect(confirmation).toHaveTextContent("Start a session on Atlas at 15:40 (up to $5.00)?");
    const sessionsBefore = harness.daemon.state.sessions.length;
    await user.click(within(confirmation).getByTestId("confirm-yes"));
    await waitFor(() =>
      expect(screen.getAllByTestId("chat-agent").at(-1)).toHaveTextContent(
        "A session of Atlas starts at 15:40.",
      ),
    );
    expect(harness.daemon.state.sessions).toHaveLength(sessionsBefore);
    expect(harness.daemon.state.credentialWaitNow.proj_atlas?.kept).toBe(true);
  });
});

// ADR 0129: the Yes and the No under a question name the change they stand under, so a press
// answers that change or none; a typed yes answers the question right above it.
describe("Yes and No answer the question they stand under (ADR 0129)", () => {
  const PRESSED_EARLIER =
    "That question no longer waits for an answer, so nothing changed. This one does:";

  async function asked(line = "please start a session") {
    const user = userEvent.setup();
    const harness = createHarness();
    renderApp("/projects/proj_atlas/chat", harness);
    const input = await screen.findByTestId("chat-input");
    await waitFor(() => expect(input).toBeEnabled());
    const say = async (text: string) => {
      const replies = screen.queryAllByTestId("chat-agent").length;
      await user.type(input, text);
      await user.click(screen.getByTestId("chat-send"));
      await waitFor(() => expect(screen.getAllByTestId("chat-agent")).toHaveLength(replies + 1));
      await waitFor(() => expect(screen.queryByTestId("chat-stop")).toBeNull());
    };
    await say(line);
    const id = harness.daemon.state.pendingConfirmation?.id ?? "no question waits";
    const sessions = harness.daemon.state.sessions.length;
    const last = () => postedCalls(harness, "/chat/stream").at(-1)?.body as Record<string, unknown>;
    return { user, harness, say, id, last, sessions };
  }

  it.each(["yes", "no"] as const)("a press of %s is sent with its change's id", async (word) => {
    const t = await asked();
    await t.user.click(screen.getByTestId(`confirm-${word}`));
    await waitFor(() => expect(postedCalls(t.harness, "/chat/stream")).toHaveLength(2));
    expect(t.last()).toMatchObject({ text: word, card: t.id });
    await waitFor(() =>
      expect(screen.getByTestId("readback-closed")).toHaveTextContent(`(you said ${word})`),
    );
    expect(t.harness.daemon.state.sessions).toHaveLength(t.sessions + (word === "yes" ? 1 : 0));
  });

  it("a yes typed right under the question confirms it, and names no change", async () => {
    const t = await asked();
    await t.say("yes");
    expect(t.last().text).toBe("yes");
    expect(t.last()).not.toHaveProperty("card");
    expect(screen.getAllByTestId("chat-agent").at(-1)).toHaveTextContent(
      "Started a session on Atlas (up to $5.00).",
    );
    expect(t.harness.daemon.state.sessions).toHaveLength(t.sessions + 1);
  });

  it("a yes typed after chat asked something else starts nothing: the question is asked again, and the next yes is its", async () => {
    const t = await asked();
    t.harness.daemon.state.nextChatReply = "Two tasks are ready. Shall I show them?";
    await t.say("what is left?");
    await t.say("yes");
    expect(t.harness.daemon.state.sessions).toHaveLength(t.sessions);
    const again = screen.getAllByTestId("chat-agent").at(-1) as HTMLElement;
    expect(within(again).getByTestId("pending-confirmation")).toHaveTextContent(
      "You want to start a session with a budget of $4.00.",
    );
    await t.say("yes");
    expect(screen.getAllByTestId("chat-agent").at(-1)).toHaveTextContent(
      "Started a session on Atlas (up to $5.00).",
    );
    expect(t.harness.daemon.state.sessions).toHaveLength(t.sessions + 1);
  });

  it("the Yes button answers its change also after chat asked something else", async () => {
    const t = await asked();
    t.harness.daemon.state.nextChatReply = "Two tasks are ready. Shall I show them?";
    await t.say("what is left?");
    await t.user.click(screen.getByTestId("confirm-yes"));
    await waitFor(() =>
      expect(screen.getAllByTestId("chat-agent").at(-1)).toHaveTextContent(
        "Started a session on Atlas (up to $5.00).",
      ),
    );
    expect(t.harness.daemon.state.sessions).toHaveLength(t.sessions + 1);
  });

  it("pressed in a window that had not caught up, while another change waits by now: neither happens, and the one that waits is shown", async () => {
    const t = await asked();
    // Another surface asked for another start; this window has not heard of it.
    t.harness.daemon.state.pendingConfirmation = {
      id: "confirm_newer",
      readback: "Start a session on Atlas (up to $5.00)?",
    };
    await t.user.click(screen.getByTestId("confirm-yes"));
    await waitFor(() => expect(screen.getAllByTestId("chat-agent")).toHaveLength(2));
    const reply = screen.getAllByTestId("chat-agent")[1] as HTMLElement;
    await waitFor(() => expect(reply).toHaveTextContent(PRESSED_EARLIER));
    expect(await within(reply).findByTestId("pending-confirmation")).toHaveTextContent(
      "Start a session on Atlas (up to $5.00)?",
    );
    expect(t.harness.daemon.state.sessions).toHaveLength(t.sessions);
    // Its own Yes, pressed there, is that change's.
    await t.user.click(within(reply).getByTestId("confirm-yes"));
    await waitFor(() => expect(postedCalls(t.harness, "/chat/stream")).toHaveLength(3));
    expect(t.last()).toMatchObject({ text: "yes", card: "confirm_newer" });
    await waitFor(() => expect(t.harness.daemon.state.sessions).toHaveLength(t.sessions + 1));
  });

  it("pressed after the question expired: says so, and nothing starts", async () => {
    const t = await asked();
    t.harness.daemon.state.pendingConfirmation = null;
    await t.user.click(screen.getByTestId("confirm-yes"));
    await waitFor(() =>
      expect(screen.getAllByTestId("chat-agent").at(-1)).toHaveTextContent(
        "The change I asked about expired before your yes, so nothing was changed. Ask again if you still want it.",
      ),
    );
    expect(t.harness.daemon.state.sessions).toHaveLength(t.sessions);
  });
});
