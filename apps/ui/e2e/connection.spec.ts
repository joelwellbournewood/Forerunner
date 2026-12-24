import { expect, test } from "@playwright/test";
import { daemonUrl, liveStream, resetDaemon, stopService } from "./helpers.ts";

test.beforeEach(async ({ request }) => resetDaemon(request));

/**
 * w8j-carried-rest, wave 8 (W8i-rv8-connectedpill, never cut: a false status). On the bench the
 * header's pill stayed a green "connected" while Forerunner's background service was stopped:
 * Chromium's EventSource keeps reconnecting by itself after the stream drops, and the page asked
 * the service only after three drops in a row. Here the service "stops" as a stopped process
 * does: its open live stream ends and every new request is refused at the socket. The pill must
 * say "not connected" within a few seconds, and "connected" again within a few seconds of the
 * service answering.
 */
test("the connection pill says 'not connected' when the service stops, and 'connected' when it is back (W8i-rv8-connectedpill)", async ({
  page,
  request,
}) => {
  const live = liveStream(page);
  await page.goto("/");
  const pill = page.getByTestId("connection-status");
  await expect(pill).toHaveText("connected");
  await stopService(page, request, live);
  await expect(pill).toHaveText("not connected", { timeout: 4000 });
  await expect(page.getByTestId("not-connected")).toContainText(
    "Not connected. Forerunner's background service does not answer.",
  );

  // The service is back: the page's next check (every 5 s) finds it.
  await page.unroute(`${daemonUrl()}/**`);
  await expect(pill).toHaveText(/^connected/, { timeout: 12_000 });
  await expect(page.getByTestId("not-connected")).toHaveCount(0);
});
