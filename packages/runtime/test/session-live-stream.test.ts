import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { appDirs, join, SimulatedClock } from "@forerunner/platform";
import { MemoryVault } from "@forerunner/vault";
import { afterAll, describe, expect, it } from "vitest";
import { composeRuntime, type RuntimeApp } from "../src/daemon/compose.ts";
import { createDaemonApp } from "../src/daemon/server.ts";
import { removeHomes } from "./helpers.ts";

/**
 * The session page's steps and spend move while a task runs (design §3.7, §4.14). Before, the
 * runner wrote steps and spend only at the session's end and the stream of
 * `GET /sessions/:id/events` carried session events only, so the page read "Steps 0 / 200" and
 * "CHF 0.00" for the whole run. Now each step updates the row and the stream sends the row as a
 * `session.changed` frame when its steps, spend or status change.
 */
const REGISTRY = join(process.cwd(), "evals", "registry");

describe("the session stream carries the row's steps and spend as they change", () => {
  let rt: RuntimeApp;
  afterAll(async () => {
    await rt?.close();
  });

  it("a step recorded on the row reaches an open stream as session.changed", async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-live-stream-"));
    rt = await composeRuntime({
      env: { FORERUNNER_HOME: home },
      dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
      config: null,
      clock: new SimulatedClock("2026-11-01T12:00:00Z"),
      stateUrl: "sqlite::memory:",
      vault: new MemoryVault(),
      registryDir: REGISTRY,
      identity: { humanName: "J", timezone: "Europe/Zurich", agentName: "Alice" },
      appVersion: "0.1.0-test",
      startServices: false,
    });
    let session = await rt.store.session.insert({
      agent_id: rt.agent.id,
      project_id: null,
      trigger: "manual",
      plan: {},
      budget_cap_usd_micro: 5_000_000,
      step_cap: 200,
      spent_usd_micro: 0,
      steps: 0,
      status: "planned",
      summary: "",
      handoff: {},
      runner: "pc",
    });
    session = await rt.store.session.start(session.id, session.version);
    const { app, token } = createDaemonApp(rt);
    const ac = new AbortController();
    const res = await app.request(`/sessions/${session.id}/events?token=${token}`, {
      headers: { accept: "text/event-stream" },
      signal: ac.signal,
    });
    expect(res.status).toBe(200);
    const reader = res.body?.getReader();
    if (!reader) throw new Error("no stream");
    const decoder = new TextDecoder();
    let text = "";
    // A model call and a tool step land on the row while the stream is open.
    await rt.store.session.recordSpend(session.id, 1_500, 1);
    await rt.store.session.recordSpend(session.id, 0, 1);
    const deadline = Date.now() + 5_000;
    while (!text.includes("event: session.changed") && Date.now() < deadline) {
      const chunk = await Promise.race([
        reader.read(),
        new Promise<{ value?: undefined }>((r) => setTimeout(() => r({}), 1_500)),
      ]);
      if (chunk.value) text += decoder.decode(chunk.value);
    }
    ac.abort();
    const frame = text
      .split("\n\n")
      .find((f) => f.includes("event: session.changed"))
      ?.split("\n")
      .filter((l) => l.startsWith("data:"))
      .map((l) => l.slice(5).trim())
      .join("");
    expect(frame).toBeDefined();
    const view = JSON.parse(frame ?? "{}") as {
      id: string;
      steps: number;
      spent: { usdMicro: number };
    };
    expect(view.id).toBe(session.id);
    expect(view.steps).toBe(2);
    expect(view.spent.usdMicro).toBe(1_500);
  }, 60_000);
});

/**
 * w8f-words-fake, wave 8 (W8h-od3-stale, never cut: a stale view). A session page left open while
 * the person's other computer went quiet kept the seen state ("This session runs on your other
 * computer ...", "Working", "Live"): the stream sent `session.changed` only when the row's steps,
 * spend or status changed, and nothing changes when a computer stops being seen. Now the stream
 * also sends the row when its computer crosses the gone line (the claim's TTL, 30 minutes), with
 * the gone words. One store, this computer composed on it with a simulated clock.
 */
describe("w8f-words-fake, wave 8: an open session stream says when the other computer goes quiet (W8h-od3-stale)", () => {
  const homes: string[] = [];
  const open: RuntimeApp[] = [];
  afterAll(async () => {
    for (const r of open) await r.close().catch(() => undefined);
    removeHomes(homes);
  });

  it("the other computer's session: no frame while nothing changes, then one session.changed with the gone words once it was not seen for 30 minutes", async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-live-gone-"));
    homes.push(home);
    const stateUrl = `sqlite:${join(home, "state.sqlite")}`;
    const T0 = "2026-11-30T08:00:00Z";
    const compose = (
      clock: SimulatedClock,
      claim?: { deviceId: string; humanId: string; agentId: string },
    ) =>
      composeRuntime({
        env: { FORERUNNER_HOME: home },
        dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
        config: null,
        clock,
        stateUrl,
        vault: new MemoryVault(),
        registryDir: REGISTRY,
        identity: claim
          ? { humanId: claim.humanId, agentId: claim.agentId }
          : { humanName: "Ada", timezone: "UTC", agentName: "Alice" },
        appVersion: "0.1.0-test",
        startServices: false,
        ...(claim ? { claimDeviceId: claim.deviceId } : {}),
      }).then((r) => {
        open.push(r);
        return r;
      });
    const first = await compose(new SimulatedClock(T0));
    const device = (name: string) =>
      first.store.device.register({
        owner_human_id: first.human.id,
        name,
        platform: "linux",
        public_key: `${name}-public-key`,
        kind: "desktop",
      });
    const here = await device("ada-laptop");
    const other = await device("ada-desk");
    await first.store.device.seen(other.id, T0);
    // The other computer's working session, on the same store.
    let session = await first.store.session.insert({
      agent_id: first.agent.id,
      project_id: null,
      trigger: "manual",
      plan: {},
      budget_cap_usd_micro: 5_000_000,
      step_cap: 200,
      spent_usd_micro: 0,
      steps: 0,
      status: "planned",
      summary: "",
      handoff: {},
      runner: "pc",
      device_id: other.id,
    });
    session = await first.store.session.start(session.id, session.version);
    const ada = { humanId: first.human.id, agentId: first.agent.id };
    await first.close();

    const clock = new SimulatedClock(T0);
    const rt = await compose(clock, { deviceId: here.id, ...ada });
    const { app, token } = createDaemonApp(rt);
    const ac = new AbortController();
    const res = await app.request(`/sessions/${session.id}/events?token=${token}`, {
      headers: { accept: "text/event-stream" },
      signal: ac.signal,
    });
    expect(res.status).toBe(200);
    const reader = res.body?.getReader();
    if (!reader) throw new Error("no stream");
    const decoder = new TextDecoder();
    let text = "";
    // One read in flight at a time: a read the wait gave up on still gets the next chunk.
    let pending: Promise<ReadableStreamReadResult<Uint8Array>> | null = null;
    const readFor = async (ms: number, until: () => boolean) => {
      const deadline = Date.now() + ms;
      while (!until() && Date.now() < deadline) {
        pending ??= reader.read();
        const chunk = await Promise.race([
          pending,
          new Promise<null>((r) => setTimeout(() => r(null), 1_000)),
        ]);
        if (!chunk) continue;
        pending = null;
        if (chunk.done) break;
        if (chunk.value) text += decoder.decode(chunk.value);
      }
    };
    try {
      // Seen lately: the stream ticks (every second) and sends no change.
      await readFor(2_500, () => false);
      expect(text).not.toContain("event: session.changed");
      // Thirty-one minutes later on this computer's clock, nothing else changed.
      await clock.advance(31 * 60_000);
      await readFor(12_000, () => text.includes("event: session.changed"));
      const frame = text
        .split("\n\n")
        .find((f) => f.includes("event: session.changed"))
        ?.split("\n")
        .filter((l) => l.startsWith("data:"))
        .map((l) => l.slice(5).trim())
        .join("");
      expect(frame, `the stream said: ${text.slice(-600)}`).toBeDefined();
      const view = JSON.parse(frame ?? "{}") as {
        id: string;
        statusText?: string;
        elsewhere?: { state: string; text: string };
      };
      expect(view.id).toBe(session.id);
      expect(view.statusText).toBe("On your other computer, last seen at 08:00");
      expect(view.elsewhere).toEqual({
        state: "gone",
        text: "Your other computer was last seen at 08:00: its session ends when Forerunner starts there again, or goes on if it wakes.",
      });
    } finally {
      ac.abort();
      await reader.cancel().catch(() => undefined);
      // The stream notices the client left at its next tick (each second); the store closes only
      // after that, so no tick reads a closed store.
      await new Promise((r) => setTimeout(r, 1_500));
    }
  }, 60_000);
});
