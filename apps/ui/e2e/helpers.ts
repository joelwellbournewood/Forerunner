import { type APIRequestContext, expect, type Page } from "@playwright/test";

/** The fake daemon's address and token, pinned by playwright.config.ts. */
export function daemonUrl(): string {
  return `http://127.0.0.1:${process.env.FORERUNNER_UI_FAKE_PORT}`;
}

function headers(): Record<string, string> {
  return { Authorization: `Bearer ${process.env.FORERUNNER_UI_FAKE_TOKEN ?? ""}` };
}

/** Put the fake daemon back to its fixtures; every spec starts from the same state. */
export async function resetDaemon(request: APIRequestContext): Promise<void> {
  const res = await request.post(`${daemonUrl()}/__test/reset`, { headers: headers() });
  if (!res.ok()) throw new Error(`fake daemon reset failed: ${res.status()}`);
}

export interface RecordedCall {
  method: string;
  path: string;
  body: unknown;
}

/** The sessions the fake starts end only when stopped (`hold: true`), or by themselves again. */
export async function holdSessions(request: APIRequestContext, hold: boolean): Promise<void> {
  const res = await request.post(`${daemonUrl()}/__test/hold-sessions`, {
    headers: headers(),
    data: { hold },
  });
  if (!res.ok()) throw new Error(`fake daemon hold failed: ${res.status()}`);
}

/** What the UI posted so far. */
export async function recordedCalls(request: APIRequestContext): Promise<RecordedCall[]> {
  const res = await request.get(`${daemonUrl()}/__test/calls`, { headers: headers() });
  return (await res.json()) as RecordedCall[];
}

/** d1109-chat-depth: what the next chat turn does beyond its reply (steps, a hold until Stop). */
export async function nextChatTurn(
  request: APIRequestContext,
  turn: {
    steps?: { text: string }[];
    hold?: boolean;

    /** w8f-chat-tail: the reply's text and its link, as the daemon sends them. */
    reply?: string;
    link?: { label: string; to: string } | null;
  },
): Promise<void> {
  const res = await request.post(`${daemonUrl()}/__test/next-chat-turn`, {
    headers: headers(),
    data: turn,
  });
  if (!res.ok()) throw new Error(`fake daemon next-chat-turn failed: ${res.status()}`);
}

/**
 * This window's own live stream: call it before `page.goto`, await it after. The pill says
 * "connected" from the first /health read, and the window opens /events only after its first
 * reads; until this one answers, there is no stream of this window to end.
 */
export function liveStream(page: Page): Promise<unknown> {
  return page.waitForResponse((r) => {
    const url = new URL(r.url());
    return url.origin === daemonUrl() && url.pathname === "/events" && r.status() === 200;
  });
}

/**
 * The service stops, as a stopped process does: every new request of the window is refused at
 * the socket, and its open live stream (`live`, from `liveStream`) ends. Ending the streams
 * before the window's own is open ends nothing, and the window rightly stays connected (5 and
 * 20 Dec in connection.spec.ts, 24 Dec in chat.spec.ts, on Windows CI).
 */
export async function stopService(
  page: Page,
  request: APIRequestContext,
  live: Promise<unknown>,
): Promise<void> {
  await live;
  // The window's live stream is open, as the fake counts it.
  await expect
    .poll(
      async () =>
        (
          (await (
            await request.get(`${daemonUrl()}/__test/streams`, { headers: headers() })
          ).json()) as {
            open: number;
          }
        ).open,
      { timeout: 10_000 },
    )
    .toBeGreaterThan(0);
  await page.route(`${daemonUrl()}/**`, (route) => route.abort("connectionrefused"));
  const ended = await request.post(`${daemonUrl()}/__test/end-streams`, { headers: headers() });
  expect(((await ended.json()) as { ended: number }).ended).toBeGreaterThan(0);
}
