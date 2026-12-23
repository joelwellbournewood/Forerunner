// @vitest-environment node
import { type ClientRequest, get, type IncomingMessage } from "node:http";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CARD_EXPIRED_REPLY,
  cardAnsweredReply,
  PRESSED_EARLIER,
  YES_TO_WHAT_REPLY,
} from "../../../packages/runtime/src/conversation/agent.ts";
import {
  type AgentMessage,
  agentLines as daemonAgentLines,
} from "../../../packages/runtime/src/conversation/agent-messages.ts";
import { agentLines, type RunningFakeDaemon, startFakeDaemon, YES_REPLIES } from "./fake-daemon.ts";

/**
 * w8j-carried-rest (W8i-rv8-connectedpill), the browser test's flake (5 and 20 Dec): e2e/
 * connection.spec.ts waits until the fake's `GET /__test/streams` counts an open install-wide
 * `/events` stream, then `POST /__test/end-streams` must end one. The fake counted a stream whose
 * client had gone (the page the test before had closed) until that stream's next heartbeat, so
 * the wait was met by a closed stream, which then left the count before end-streams ran: it
 * ended nothing. Here over a real socket, as the browser test starts the fake
 * (`startFakeDaemon`). The heartbeat is an hour, so nothing but the client going can take a
 * stream out of the count.
 */

let daemon: RunningFakeDaemon | null = null;
const opened: ClientRequest[] = [];

afterEach(async () => {
  for (const req of opened.splice(0)) req.destroy();
  await daemon?.close();
  daemon = null;
});

interface OpenStream {
  req: ClientRequest;
  /** Resolves when the fake ends the stream (the response's end). */
  ended: Promise<void>;
}

/** Open `/events` as a window does and resolve once its first frame arrived. */
function openEvents(running: RunningFakeDaemon): Promise<OpenStream> {
  return new Promise((resolve, reject) => {
    const req = get(
      `${running.url}/events`,
      { headers: { Authorization: `Bearer ${running.token}` } },
      (res: IncomingMessage) => {
        res.on("error", () => undefined);
        const ended = new Promise<void>((done) => res.on("end", () => done()));
        let first = false;
        res.setEncoding("utf8");
        res.on("data", (chunk: string) => {
          if (first || !chunk.includes("event: inbox.changed")) return;
          first = true;
          resolve({ req, ended });
        });
      },
    );
    req.on("error", reject);
    opened.push(req);
  });
}

async function testRoute(
  running: RunningFakeDaemon,
  method: "GET" | "POST",
  path: string,
): Promise<Record<string, number>> {
  const res = await fetch(`${running.url}${path}`, {
    method,
    headers: { Authorization: `Bearer ${running.token}` },
  });
  expect(res.status).toBe(200);
  return (await res.json()) as Record<string, number>;
}

describe("the fake daemon counts and ends only the live streams whose client is still there (W8i-rv8-connectedpill)", () => {
  it("a stream whose client went leaves the count at once; end-streams then ends the next window's stream", async () => {
    daemon = await startFakeDaemon({ heartbeatMs: 3_600_000 });
    const running = daemon;

    // The page of the test before: its stream is open and counted.
    const before = await openEvents(running);
    expect(await testRoute(running, "GET", "/__test/streams")).toEqual({ open: 1 });

    // That page closes: its client goes. The fake must not count it any more, nor end it.
    before.req.destroy();
    await vi.waitFor(
      async () => expect(await testRoute(running, "GET", "/__test/streams")).toEqual({ open: 0 }),
      { timeout: 5000, interval: 25 },
    );
    expect(await testRoute(running, "POST", "/__test/end-streams")).toEqual({ ended: 0 });

    // The next window's stream is the one counted, and the one end-streams ends: its client sees
    // the stream end, as when the service's process stops.
    const next = await openEvents(running);
    expect(await testRoute(running, "GET", "/__test/streams")).toEqual({ open: 1 });
    expect(await testRoute(running, "POST", "/__test/end-streams")).toEqual({ ended: 1 });
    await next.ended;
    expect(await testRoute(running, "GET", "/__test/streams")).toEqual({ open: 0 });
  });
});

/** ADR 0129: the fake has its own copy of the daemon's `agentLines`, which a page cannot load. */
describe("the conversation's lines of an agent", () => {
  it("are the daemon's: read, answered, missed (done or cancelled), not read yet, and older than the turns shown", () => {
    const at = (minute: number) => new Date(Date.UTC(2026, 11, 22, 10, minute)).toISOString();
    const message = (id: string, m: Partial<AgentMessage>): AgentMessage => ({
      id,
      taskId: `task_${id}`,
      title: `Task "${id}"`,
      text: "Use the blue logo.",
      sentAt: at(5),
      readAt: null,
      answer: null,
      answeredAt: null,
      missed: false,
      taskStatus: "in_progress",
      ...m,
    });
    const messages = [
      message("waiting", {}),
      message("read", { readAt: at(6) }),
      message("answered", { readAt: at(6), answer: "Done.\nBoth pages.", answeredAt: at(12) }),
      message("done", { missed: true, taskStatus: "done" }),
      message("cancelled", { missed: true, taskStatus: "cancelled" }),
      message("old", { sentAt: at(0), readAt: at(1) }),
    ];
    const turns = [
      { transcriptId: "t1", at: at(4) },
      { transcriptId: "t2", at: at(10) },
    ];
    for (const shown of [turns, []])
      expect(agentLines(messages, shown)).toEqual(daemonAgentLines(messages, shown));
    expect(agentLines(messages, turns).map((l) => [l.kind, l.afterTurn])).toEqual([
      ["missed", "t1"],
      ["missed", "t1"],
      ["read", "t1"],
      ["answer", "t2"],
    ]);
  });
});

// ADR 0129: the fake says a yes that answers no waiting question in the daemon's words.
describe("the replies to a yes that answers no waiting question", () => {
  it("are the daemon's, word for word", () => {
    expect(YES_REPLIES.toWhat).toBe(YES_TO_WHAT_REPLY);
    expect(YES_REPLIES.pressedEarlier).toBe(PRESSED_EARLIER);
    expect(YES_REPLIES.expired).toBe(CARD_EXPIRED_REPLY);
    for (const where of ["inbox", "elsewhere"] as const)
      for (const said of ["yes", "no"] as const)
        expect(YES_REPLIES.answered(where, said)).toBe(cardAnsweredReply(where, said));
  });
});
