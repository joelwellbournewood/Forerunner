import { expect, test } from "@playwright/test";
import { recordedCalls, resetDaemon } from "./helpers.ts";

test.beforeEach(async ({ request }) => resetDaemon(request));

test("inbox lists blocking requests first and posts the chosen answer", async ({
  page,
  request,
}) => {
  await page.goto("/");
  // Design §3.8: the badge counts every card that needs you, the non-blocking one too.
  await expect(page.getByTestId("inbox-badge")).toHaveText("2");
  await page.getByTestId("main-nav").getByText("Inbox").click();
  const requests = page.getByTestId("request");
  await expect(requests).toHaveCount(2);
  await expect(page.getByTestId("needs-you-heading")).toHaveText("Needs you (2)");
  await expect(requests.nth(0)).toHaveAttribute("data-blocking", "true");
  await expect(requests.nth(1)).toHaveAttribute("data-blocking", "false");
  await expect(requests.nth(0).getByTestId("option")).toHaveCount(3);

  await requests.nth(0).getByRole("button", { name: "Approve" }).click();
  await expect(page.getByTestId("request")).toHaveCount(1);
  // The card is replaced by what happened; the counts follow.
  await expect(page.getByTestId("done-line")).toContainText('You answered "Approve".');
  await expect(page.getByTestId("needs-you-heading")).toHaveText("Needs you (1)");
  await expect(page.getByTestId("inbox-badge")).toHaveText("1");
  const calls = await recordedCalls(request);
  const answer = calls.find((c) => c.path === "/requests/req_1/answer");
  expect(answer?.body).toEqual({ version: 1, answer: "Approve" });

  await page.getByTestId("free-text").fill("Dates, please");
  await page.getByTestId("send-free-text").click();
  await expect(page.getByTestId("request")).toHaveCount(0);
  // No card is left; finished work still waits for a Merge, so it never says "Nothing needs you".
  await expect(page.getByTestId("merges-waiting")).toHaveText(
    "Atlas: 1 pull request waits for you to merge. Open the Overview",
  );
  await expect(page.getByTestId("no-requests")).toHaveCount(0);

  await page.getByTestId("mark-read").first().click();
  await expect(page.getByTestId("message").first()).toHaveAttribute("data-read", "true");
});

// The walk of 2026-12-23: the press marks the Update read, the list sorts itself again and the
// browser took the window off its layer: it opened far below the screen, with nothing dimmed.
test("Continue on an interrupted session's Update opens Start in the middle of the screen", async ({
  page,
}) => {
  let readAt: string | null = null;
  let stored: Record<string, unknown> = {};
  await page.route("**/messages/msg_crash/read", async (route) => {
    readAt = "2026-12-23T08:00:00.000Z";
    await route.fulfill({ json: { ...stored, readAt } });
  });
  await page.route("**/inbox?*", async (route) => {
    const answer = await route.fetch();
    const inbox = (await answer.json()) as { messages: Record<string, unknown>[] };
    stored = {
      ...inbox.messages[0],
      id: "msg_crash",
      type: "info",
      body: "Your last session was interrupted when Forerunner closed.",
      createdAt: "2020-01-01T08:00:00.000Z",
    };
    const crash = {
      ...stored,
      readAt,
      action: {
        kind: "continue",
        label: "Continue",
        explain: "Opens Start with the rest of your last session.",
        projectId: "proj_atlas",
        sessionId: "session_1",
        budgetLeft: { usdMicro: 4_200_000 },
      },
    };
    const others = Array.from({ length: 30 }, (_, i) => ({
      ...inbox.messages[0],
      id: `msg_read_${i}`,
      readAt: "2026-12-22T08:00:00.000Z",
    }));
    await route.fulfill({ json: { ...inbox, messages: [crash, ...others] } });
  });
  await page.goto("/inbox");
  await page.getByTestId("message-continue").click();
  await expect.poll(() => readAt).not.toBeNull();
  await expect(page.getByTestId("message").last()).toContainText("Your last session");
  const dialog = page.getByTestId("start-session-dialog");
  await expect(dialog).toBeInViewport();
  expect(await dialog.evaluate((d) => d.matches(":modal"))).toBe(true);
});
