import { expect, test } from "@playwright/test";
import { daemonUrl, resetDaemon } from "./helpers.ts";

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
  // This window's own live stream. The pill says "connected" from the first /health read, and
  // the window opens /events only after its first reads, so the wait below must not be met by
  // anything else: before, it could be met by the stream of the page the test before had just
  // closed, and page.route below then refused this window's stream before it opened (5 and
  // 20 Dec: end-streams ended nothing, or only that closed stream).
  const live = page.waitForResponse((r) => {
    const url = new URL(r.url());
    return url.origin === daemonUrl() && url.pathname === "/events" && r.status() === 200;
  });
  await page.goto("/");
  const pill = page.getByTestId("connection-status");
  await expect(pill).toHaveText("connected");
  await live;
  const headers = { Authorization: `Bearer ${process.env.FORERUNNER_UI_FAKE_TOKEN ?? ""}` };
  // The window's live stream is open, as the fake counts it.
  await expect
    .poll(
      async () =>
        (
          (await (await request.get(`${daemonUrl()}/__test/streams`, { headers })).json()) as {
            open: number;
          }
        ).open,
      { timeout: 10_000 },
    )
    .toBeGreaterThan(0);

  // The service stops: every new request of the window is refused at the socket, and the open
  // live stream ends.
  await page.route(`${daemonUrl()}/**`, (route) => route.abort("connectionrefused"));
  const ended = await request.post(`${daemonUrl()}/__test/end-streams`, { headers });
  expect(((await ended.json()) as { ended: number }).ended).toBeGreaterThan(0);
  await expect(pill).toHaveText("not connected", { timeout: 4000 });
  await expect(page.getByTestId("not-connected")).toContainText(
    "Not connected. Forerunner's background service does not answer.",
  );

  // The service is back: the page's next check (every 5 s) finds it.
  await page.unroute(`${daemonUrl()}/**`);
  await expect(pill).toHaveText(/^connected/, { timeout: 12_000 });
  await expect(page.getByTestId("not-connected")).toHaveCount(0);
});
