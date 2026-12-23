import { expect, test } from "@playwright/test";
import { daemonUrl, nextChatTurn, recordedCalls, resetDaemon } from "./helpers.ts";

test.beforeEach(async ({ request }) => resetDaemon(request));

test("quick chat streams a reply, confirms an action with Yes and turns a message into a task", async ({
  page,
  request,
}) => {
  await page.goto("/projects/proj_atlas/chat");
  const input = page.getByTestId("chat-input");
  await expect(input).toBeEnabled();
  await input.fill("what happened last session?");
  await page.getByTestId("chat-send").click();
  const firstReply = page.getByTestId("chat-agent").first();
  await expect(firstReply).toHaveAttribute("data-streaming", "false");
  await expect(firstReply).toContainText('Atlas: you asked "what happened last session?"');
  // Design §3.9: no "first token" badge under a reply.
  await expect(firstReply).not.toContainText("first token");

  await input.fill("please start a session");
  await page.getByTestId("chat-send").click();
  const confirmation = page.getByTestId("pending-confirmation");
  await expect(confirmation).toContainText("You want to start a session with a budget of $4.00.");
  await confirmation.getByTestId("confirm-yes").click();
  await expect(page.getByTestId("pending-confirmation")).toHaveCount(0);
  await expect(page.getByTestId("chat-agent").nth(2)).toContainText(
    "Started a session on Atlas (up to $5.00).",
  );
  // The turn links the session the start began (phase E), as the daemon's conversation does.
  await expect(page.getByTestId("chat-session-link")).toHaveText("Open the session");
  await expect(page.getByTestId("chat-session-link")).toHaveAttribute("href", /^\/sessions\/sess_/);
  const calls = (await recordedCalls(request)).filter((c) => c.path === "/chat/stream");
  expect(calls.map((c) => (c.body as { text: string }).text)).toEqual([
    "what happened last session?",
    "please start a session",
    "yes",
  ]);

  await page.getByTestId("chat-human").first().getByTestId("make-task").click();
  const dialog = page.getByTestId("new-task-dialog");
  await expect(dialog.getByTestId("task-title")).toHaveValue("what happened last session?");
  await dialog.getByTestId("create-task").click();
  await expect(page.getByTestId("task-created")).toContainText("Task created");
  await expect(page.getByTestId("task-created")).not.toContainText("Draft");
  // "Make this a task" makes a ready task, which the next session works on (U-016, ADR 0093).
  const created = (await recordedCalls(request)).find(
    (c) => c.path === "/projects/proj_atlas/tasks",
  );
  expect(created?.body).toMatchObject({ status: "ready" });
});

// d1109-chat-depth: while an answer is made the bubble says what chat is doing, Send is Stop, and
// Stop ends the answer with what it cost (the owner's words: "There should be something
// indicating what the chat is doing when waiting").
test("the waiting line names the step, Send becomes Stop, and Stop ends the answer", async ({
  page,
  request,
}) => {
  await page.goto("/projects/proj_atlas/chat");
  const input = page.getByTestId("chat-input");
  await expect(input).toBeEnabled();
  await nextChatTurn(request, { steps: [{ text: "Reading the last session…" }], hold: true });
  await input.fill("what did the last session do?");
  await page.getByTestId("chat-send").click();
  await expect(page.getByTestId("chat-waiting")).toContainText("Reading the last session…");
  const stop = page.getByTestId("chat-stop");
  await expect(stop).toHaveAttribute(
    "title",
    "Stops this answer. Changes it already made stay, each with Undo.",
  );
  await expect(page.getByTestId("chat-send")).toHaveCount(0);
  await expect(page.getByTestId("chat-waiting")).toContainText(/ · \d+ s$/, { timeout: 10_000 });
  await stop.click();
  await expect(page.getByTestId("chat-footer")).toHaveText(
    "You stopped this answer: less than $0.01 spent.",
  );
  await expect(page.getByTestId("chat-send")).toBeVisible();
  const stops = (await recordedCalls(request)).filter((c) =>
    /^\/chat\/turns\/[^/]+\/stop$/.test(c.path),
  );
  expect(stops).toHaveLength(1);
});

// The person's walk of 2026-12-23: Talk opened on the oldest lines of a long conversation (it was
// drawn before its dialog had a height), and with "Not connected" above the page the message field
// was half off the window. Both need a real layout.
test("Talk opens on the newest line, and the message field stays in the window while nothing answers", async ({
  page,
  request,
}) => {
  await page.setViewportSize({ width: 1100, height: 700 });
  const headers = { Authorization: `Bearer ${process.env.FORERUNNER_UI_FAKE_TOKEN ?? ""}` };
  const me = (await (await request.get(`${daemonUrl()}/me`, { headers })).json()) as { id: string };
  for (let i = 1; i <= 14; i++) {
    const res = await request.post(`${daemonUrl()}/chat`, {
      headers,
      data: {
        humanId: me.id,
        agentId: "agent_alice",
        projectId: "proj_atlas",
        text: `question number ${i}`,
        source: "text",
      },
    });
    expect(res.ok()).toBe(true);
  }
  // The conversation is read already when Talk opens, so nothing new comes to scroll it down.
  await page.goto("/projects/proj_atlas/chat");
  await expect(page.getByTestId("chat-agent").last()).toBeInViewport();
  await page.getByTestId("talk-open").click();
  const talk = page.getByTestId("conversation");
  await expect(talk.getByTestId("conversation-human").last()).toContainText("question number 14");
  await expect(talk.getByTestId("conversation-agent").last()).toBeInViewport();
  await expect(talk.getByTestId("conversation-human").first()).not.toBeInViewport();

  await page.goto("/projects/proj_atlas/chat");
  const input = page.getByTestId("chat-input");
  await expect(input).toBeInViewport({ ratio: 1 });
  await expect(page.getByTestId("chat-agent").last()).toBeInViewport();
  await page.route(`${daemonUrl()}/**`, (route) => route.abort("connectionrefused"));
  await request.post(`${daemonUrl()}/__test/end-streams`, { headers });
  await expect(page.getByTestId("not-connected")).toBeVisible({ timeout: 10_000 });
  await expect(input).toBeInViewport({ ratio: 1 });
  await input.fill("what is left?");
  await page.getByTestId("chat-send").click();
  await expect(page.getByTestId("chat-unsent")).toContainText("Not sent.");
  await expect(page.getByTestId("chat-unsent")).toBeInViewport();
});
