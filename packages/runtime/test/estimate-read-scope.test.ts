import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { appDirs, join, SimulatedClock } from "@forerunner/platform";
import { FakeProvider, textReply } from "@forerunner/testenv";
import { MemoryVault } from "@forerunner/vault";
import { streamSSE } from "hono/streaming";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { composeRuntime, type RuntimeApp } from "../src/daemon/compose.ts";
import { createDaemonApp } from "../src/daemon/server.ts";
import { removeHomes, settleSessions } from "./helpers.ts";

/**
 * w8j-chf-budgets, wave 8 (W8i-mb-estscope, the review of w8i-redo-minor-b): the daemon wraps each
 * GET in `oneEstimateRead`, so the estimates are refreshed once for the read however many figures
 * it prices (W8i-tc-tidy NB7). The scope is an AsyncLocalStorage store, and what the GET starts
 * inherits it: an SSE stream's body (Hono's `streamSSE` answers at once and runs the body on), and
 * a timer set during the GET. Such work ran on after the answer with the read's first refresh: a
 * stream left open across a change priced every later frame from the estimates as they stood when
 * the stream opened. The read now ends with its answer; later work refreshes for itself. The route
 * here is added to the daemon's own app, behind its token check and its GET wrapper.
 */
const REGISTRY = join(process.cwd(), "evals", "registry");

/** Resolves when `release` is called: a change made while the stream stays open. */
const gate = () => {
  let release: () => void = () => undefined;
  const opened = new Promise<void>((r) => {
    release = r;
  });
  return { opened, release };
};

/** Reads the SSE body until a frame of `event` has come. */
const readUntil = async (
  reader: ReadableStreamDefaultReader<Uint8Array>,
  event: string,
): Promise<string> => {
  const decoder = new TextDecoder();
  let text = "";
  while (!text.includes(`event: ${event}`)) {
    const { value, done } = await reader.read();
    if (done) break;
    text += decoder.decode(value, { stream: true });
  }
  return text;
};

describe("w8j-chf-budgets, wave 8: a GET's estimate read ends with its answer (W8i-mb-estscope)", () => {
  const clock = new SimulatedClock("2026-12-03T10:00:00Z");
  const home = mkdtempSync(join(tmpdir(), "fr-w8j-estscope-"));
  let rt: RuntimeApp;
  let app: ReturnType<typeof createDaemonApp>["app"];
  let token: string;
  /** The stream case's gates: the change while it is open, and its priced frame. */
  let change = gate();
  let priced = gate();
  /** The timer case's gates: the answer gone, and the timer's read done. */
  let answered = gate();
  let fired = gate();

  beforeAll(async () => {
    rt = await composeRuntime({
      env: { FORERUNNER_HOME: home },
      dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
      config: null,
      clock,
      stateUrl: `sqlite:${join(home, "state.sqlite")}`,
      vault: new MemoryVault(),
      provider: new FakeProvider({
        replies: [textReply("Done.", { times: Number.POSITIVE_INFINITY })],
        clock,
        latency: "none",
      }),
      registryDir: REGISTRY,
      identity: { humanName: "Robin", timezone: "Europe/Zurich", agentName: "Alice" },
      appVersion: "0.1.0-test",
      sandboxDetection: { engine: "none", reason: "test: no engine", checkedAt: clock.nowIso() },
    });
    ({ app, token } = createDaemonApp(rt));
    // Added before the first request (Hono builds its matcher then), behind the daemon's own
    // token check and GET wrapper.
    app.get("/w8j-estscope/stream", async (c) => {
      // The answer's reads (a start check, a plan card): one refresh between them.
      await rt.refreshEstimates();
      await rt.refreshEstimates();
      return streamSSE(c, async (stream) => {
        await stream.writeSSE({ event: "open", data: "{}" });
        // The stream stays open; the estimates change (a task closed in the Inbox, a Redo).
        await change.opened;
        // Its next frame is priced: from the store as it stands now.
        await rt.refreshEstimates();
        priced.release();
        await stream.writeSSE({ event: "priced", data: "{}" });
      });
    });
    app.get("/w8j-estscope/timer", async (c) => {
      await rt.refreshEstimates();
      // Work the read starts and does not wait for (a debounced re-read, a sweep): it reads
      // once the answer has gone.
      const gone = answered.opened;
      const done = fired.release;
      setTimeout(() => {
        void gone.then(() => rt.refreshEstimates()).then(done);
      }, 0);
      await rt.refreshEstimates();
      return c.json({ ok: true });
    });
  }, 120_000);
  afterAll(async () => {
    vi.restoreAllMocks();
    if (rt) {
      await settleSessions(rt);
      await rt.close();
    }
    removeHomes([home]);
  });

  it("an SSE stream open across a change: the GET's own reads refresh once, the stream's later frame refreshes again", async () => {
    change = gate();
    priced = gate();
    const refresh = vi.spyOn(rt.estimates, "refresh");
    const res = await app.request("/w8j-estscope/stream", {
      headers: { authorization: `Bearer ${token}`, accept: "text/event-stream" },
    });
    expect(res.status).toBe(200);
    const reader = (res.body as ReadableStream<Uint8Array>).getReader();
    try {
      expect(await readUntil(reader, "open")).toContain("event: open");
      expect(refresh).toHaveBeenCalledTimes(1);
      change.release();
      await priced.opened;
      expect(await readUntil(reader, "priced")).toContain("event: priced");
      // Before: 1 (the stream's frame reused the refresh its GET made when it opened).
      expect(refresh).toHaveBeenCalledTimes(2);
    } finally {
      await reader.cancel().catch(() => undefined);
      refresh.mockRestore();
    }
  });

  it("a timer set during a GET runs on after the answer: the GET's own reads refresh once, the timer's read refreshes for itself", async () => {
    answered = gate();
    fired = gate();
    const refresh = vi.spyOn(rt.estimates, "refresh");
    try {
      const res = await app.request("/w8j-estscope/timer", {
        headers: { authorization: `Bearer ${token}` },
      });
      expect(await res.json()).toEqual({ ok: true });
      expect(refresh).toHaveBeenCalledTimes(1);
      answered.release();
      await fired.opened;
      // Before: 1 (the timer's read reused its GET's refresh, however long after it ran).
      expect(refresh).toHaveBeenCalledTimes(2);
    } finally {
      refresh.mockRestore();
    }
  });
});
