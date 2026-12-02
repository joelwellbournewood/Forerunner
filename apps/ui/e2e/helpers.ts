import type { APIRequestContext } from "@playwright/test";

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
    steps?: { text: string; reset?: boolean }[];
    hold?: boolean;
    depth?: string;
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
