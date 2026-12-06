import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { appDirs, join, SimulatedClock } from "@forerunner/platform";
import { MemoryVault } from "@forerunner/vault";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { DAEMON_ROUTES, type HealthView } from "../src/daemon/api-types.ts";
import { composeRuntime, type RuntimeApp } from "../src/daemon/compose.ts";
import { createDaemonApp, SHUTDOWN_DELAY_MS } from "../src/daemon/server.ts";
import { readKillRequest } from "../src/enforcement/killfile.ts";

const REGISTRY = join(process.cwd(), "evals", "registry");

/**
 * U-018 (ADR 0094): Quit in the desktop shell stops the daemon through `POST /shutdown`. The
 * route stops every run and the processes it started, answers, then ends the process; it
 * writes no kill request, so the next start runs normally.
 */
describe("POST /shutdown (U-018)", () => {
  let rt: RuntimeApp;
  let runtimeDir = "";
  const clock = new SimulatedClock("2026-10-31T08:00:00Z");
  const post = (app: ReturnType<typeof createDaemonApp>["app"], token: string, path: string) =>
    app.request(path, {
      method: "POST",
      body: "{}",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    });

  beforeAll(async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-shutdown-"));
    const dirs = appDirs({ env: { FORERUNNER_HOME: home } });
    runtimeDir = dirs.runtime;
    rt = await composeRuntime({
      env: { FORERUNNER_HOME: home },
      dirs,
      config: null,
      clock,
      stateUrl: "sqlite::memory:",
      vault: new MemoryVault(),
      registryDir: REGISTRY,
      identity: { humanName: "J", timezone: "Europe/Zurich", agentName: "Alice" },
      appVersion: "0.1.0-test",
      startServices: false,
    });
  }, 120_000);
  afterAll(async () => {
    await rt?.close();
  });

  it("is listed in DAEMON_ROUTES", () => {
    expect(DAEMON_ROUTES.shutdown).toContain("POST /shutdown");
  });

  it("refuses when the daemon cannot end its process", async () => {
    const { app, token } = createDaemonApp(rt);
    const res = await post(app, token, "/shutdown");
    expect(res.status).toBe(409);
  });

  it("needs the bearer token", async () => {
    let called = 0;
    const { app } = createDaemonApp(rt, { onShutdown: () => called++ });
    const res = await app.request("/shutdown", { method: "POST", body: "{}" });
    expect(res.status).toBe(401);
    await new Promise((r) => setTimeout(r, SHUTDOWN_DELAY_MS * 2));
    expect(called).toBe(0);
  });

  it("stops every run, answers 202, then ends the process without leaving a kill behind", async () => {
    let called = 0;
    const { app, token } = createDaemonApp(rt, { onShutdown: () => called++ });
    const ac = new AbortController();
    rt.kill.register({
      agentId: rt.agent.id,
      sessionId: "s_quit",
      label: "quit test",
      controller: ac,
    });
    const res = await post(app, token, "/shutdown");
    expect(res.status).toBe(202);
    expect(await res.json()).toMatchObject({ stopping: true, stoppedRuns: 1 });
    expect(ac.signal.aborted).toBe(true);
    // The answer goes out first; the process ends just after.
    expect(called).toBe(0);
    await new Promise((r) => setTimeout(r, SHUTDOWN_DELAY_MS * 3));
    expect(called).toBe(1);
    // Quit is not the kill switch: the next start is not stopped.
    expect(readKillRequest(runtimeDir)).toBeNull();
  });

  // w8j-quit-wait (W8i-cm-quitwait): a sync with GitHub under way (a mirror run) is finished
  // first; the answer and `/health` say so in the desktop shell's closing window's words. (The
  // push case, through a real run, is in apps/ui/test/real-daemon-quit.test.ts.) The case above
  // already began closing this daemon; this one is last in the file.
  it("finishes a sync with GitHub under way first: says so on its answer and on /health, and asks the process to end only once the sync is done", async () => {
    let endedAfterSync: boolean | null = null;
    let syncDone = false;
    let release: () => void = () => undefined;
    const sync = rt.finishing.around(
      "sync",
      () =>
        new Promise<void>((resolve) => {
          release = () => {
            syncDone = true;
            resolve();
          };
        }),
    );
    const { app, token } = createDaemonApp(rt, {
      onShutdown: () => {
        endedAfterSync ??= syncDone;
      },
    });
    const res = await post(app, token, "/shutdown");
    expect(res.status).toBe(202);
    expect(await res.json()).toMatchObject({ stopping: true, finishing: "sync" });
    const health = async () => (await (await app.request("/health")).json()) as HealthView;
    expect((await health()).closing).toEqual({
      finishing: "sync",
      line: "Finishing a sync with GitHub; Forerunner quits when it is done.",
      quitNow: "Quitting now stops the sync; Forerunner syncs again when it starts.",
    });
    expect(endedAfterSync).toBeNull();
    release();
    await sync;
    await vi.waitFor(() => expect(endedAfterSync).not.toBeNull(), {
      timeout: 10_000,
      interval: 20,
    });
    expect(endedAfterSync).toBe(true);
    expect((await health()).closing).toEqual({ finishing: null, line: null, quitNow: null });
  });

  // fixup-w8j-quit-wait (the review's blocking finding: its scratch case). An approvals sync
  // under way (an answer in the Inbox) is held: the process is asked to end only once it is
  // done. It does nothing with GitHub here, so nothing is said. Before, `/shutdown` answered
  // `finishing: null` and asked the process to end 100 ms later while the sync still ran. (The
  // sync whose Take this work out reaches GitHub, named "sync" while it runs, is in
  // apps/ui/test/real-daemon-quit.test.ts "w8j-quit-wait, wave 8 (fixup)".)
  it("waits for an approvals sync under way before it asks the process to end, and says nothing of it while it does nothing with GitHub", async () => {
    let syncDone = false;
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let entered = false;
    const real = rt.schemaSync.assertCanSync.bind(rt.schemaSync);
    const spy = vi.spyOn(rt.schemaSync, "assertCanSync").mockImplementation(async (what) => {
      if (what === "approvals.sync" && !entered) {
        entered = true;
        await gate;
      }
      return real(what);
    });
    try {
      const sync = rt.syncApprovals().then(() => {
        syncDone = true;
      });
      await vi.waitFor(() => expect(entered).toBe(true), { timeout: 10_000, interval: 10 });
      let endedAfterSync: boolean | null = null;
      const { app, token } = createDaemonApp(rt, {
        onShutdown: () => {
          endedAfterSync ??= syncDone;
        },
      });
      const res = await post(app, token, "/shutdown");
      expect(res.status).toBe(202);
      expect(await res.json()).toMatchObject({ stopping: true, finishing: null });
      const health = async () => (await (await app.request("/health")).json()) as HealthView;
      expect((await health()).closing).toEqual({ finishing: null, line: null, quitNow: null });
      await new Promise((r) => setTimeout(r, SHUTDOWN_DELAY_MS * 5));
      expect(endedAfterSync).toBeNull();
      release();
      await sync;
      await vi.waitFor(() => expect(endedAfterSync).not.toBeNull(), {
        timeout: 10_000,
        interval: 20,
      });
      expect(endedAfterSync).toBe(true);
    } finally {
      release();
      spy.mockRestore();
    }
  });

  // fixup-w8j-quit-wait, the sibling: Take this work out pressed on a Tasks row is waited for
  // (nothing takes a cut one up again at the next start, so it is not named "a sync").
  // w8j-carried-rest (W8j-rvquit-heldwrites, never cut): it is named while it runs, with what
  // quitting at once leaves (press it again). Before, it was held with no word (`finishing: null`)
  // at most 8 s and then cut.
  it("waits for a Take this work out pressed on a Tasks row before it asks the process to end, and says so in the closing window's words", async () => {
    const project = await rt.store.project.insert({ name: "Quit take-out", goal: "g" });
    const task = await rt.store.task.insert({
      project_id: project.id,
      title: "Merged work",
      outcome: "o",
      status: "done",
    } as never);
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let pressed = false;
    let takenOut = false;
    const spy = vi.spyOn(rt.takeOut, "takeOut").mockImplementation(async () => {
      pressed = true;
      await gate;
      takenOut = true;
      return { state: "refused", sentence: "held", number: null, url: null, builtOn: [] };
    });
    try {
      let endedAfterTakeOut: boolean | null = null;
      const { app, token } = createDaemonApp(rt, {
        onShutdown: () => {
          endedAfterTakeOut ??= takenOut;
        },
      });
      const pressing = post(app, token, `/tasks/${task.id}/take-out`);
      await vi.waitFor(() => expect(pressed).toBe(true), { timeout: 10_000, interval: 10 });
      const res = await post(app, token, "/shutdown");
      expect(res.status).toBe(202);
      expect(await res.json()).toMatchObject({ stopping: true, finishing: "take_out" });
      const health = async () => (await (await app.request("/health")).json()) as HealthView;
      expect((await health()).closing).toEqual({
        finishing: "take_out",
        line: "Finishing taking work out on GitHub; Forerunner quits when it is done.",
        quitNow:
          "Quitting now stops it: press Take this work out again once Forerunner has started.",
      });
      await new Promise((r) => setTimeout(r, SHUTDOWN_DELAY_MS * 5));
      expect(endedAfterTakeOut).toBeNull();
      release();
      expect((await pressing).status).toBe(200);
      await vi.waitFor(() => expect(endedAfterTakeOut).not.toBeNull(), {
        timeout: 10_000,
        interval: 20,
      });
      expect(endedAfterTakeOut).toBe(true);
    } finally {
      release();
      spy.mockRestore();
    }
  });
});
