import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { appDirs, join, SimulatedClock } from "@forerunner/platform";
import { MemoryVault } from "@forerunner/vault";
import { afterAll, describe, expect, it } from "vitest";
import { composeRuntime, type RuntimeApp } from "../src/daemon/compose.ts";
import { createDaemonApp } from "../src/daemon/server.ts";
import { CALIBRATION_AGENT_ID } from "../src/jobs/calibration.ts";
import type { NotificationRecord } from "../src/notifications/types.ts";
import { removeHomes, ScriptedProvider } from "./helpers.ts";

/**
 * w8-own-devices, wave 8 (W8b-left-31, never cut; L4i-left-17): stopping the critic's monthly
 * check from the run bar recorded it as failed, with a failure notice. The job now closes a run
 * the person stopped as stopped by them. This case drives it where the person does: the check
 * starts on the scheduler, Stop now goes through POST /sessions/:id/stop (the run bar's Stop),
 * the Sessions list route reads the row, the daemon starts again (validation rule 4) and the row
 * reads the same, and next month's check still starts.
 */
const REGISTRY = join(process.cwd(), "evals", "registry");
const NO_ENGINE = {
  engine: "none" as const,
  problem: "not_installed" as const,
  reason: "test: no engine",
  checkedAt: "2026-10-23T08:00:00.000Z",
};

/** Waits for `cond` at most 60 s of real time; the error says what it saw. */
async function until(cond: () => boolean | Promise<boolean>, what: string, seen: () => string) {
  const end = Date.now() + 60_000;
  while (!(await cond())) {
    if (Date.now() > end)
      throw new Error(`timed out after 60 s waiting for ${what}; saw ${seen()}`);
    await new Promise((r) => setTimeout(r, 25));
  }
}

describe("w8-own-devices, wave 8: the critic's monthly check stopped from the run bar reads Stopped by you (W8b-left-31)", () => {
  const homes: string[] = [];
  const open: RuntimeApp[] = [];
  afterAll(async () => {
    for (const rt of open) await rt.close().catch(() => undefined);
    removeHomes(homes);
  });

  it("Stop now through POST /sessions/:id/stop: the Sessions list says Stopped by you, no failure notice, the same after a restart, and next month's check starts", async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-calibration-stop-"));
    homes.push(home);
    const compose = (clock: SimulatedClock, provider: ScriptedProvider) =>
      composeRuntime({
        env: { FORERUNNER_HOME: home },
        dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
        config: null,
        clock,
        stateUrl: `sqlite:${join(home, "state.sqlite")}`,
        vault: new MemoryVault(),
        provider,
        registryDir: REGISTRY,
        identity: { humanName: "J", timezone: "Europe/Zurich", agentName: "Alice" },
        appVersion: "0.1.0-test",
        startServices: false,
        sandboxDetection: NO_ENGINE,
      });

    // 1. The check starts on 1 November at 06:00 and its critic's call never answers.
    const clock = new SimulatedClock("2026-10-23T08:00:00Z");
    const held = new ScriptedProvider([{ ttftMs: 3_600_000, text: "never sent" }], clock);
    const rt = await compose(clock, held);
    open.push(rt);
    const records: NotificationRecord[] = [];
    rt.notifier.emitter.on("record", (r) => void records.push(r));
    const h = await rt.store.human.mustGet(rt.human.id);
    await rt.store.human.update(h.id, h.version, {
      notify_prefs: { ...h.notify_prefs, calibration: { specialists: ["coder"] } },
    });
    const starts = (r: RuntimeApp) =>
      r.scheduler.log.filter((l) => l.req.agentId === CALIBRATION_AGENT_ID).map((l) => l.result);
    await rt.scheduler.tick();
    await clock.set("2026-11-01T05:01:00Z");
    await rt.scheduler.tick();
    expect(starts(rt)).toEqual(["started"]);
    const { app, token } = createDaemonApp(rt);
    const get = async (a: typeof app, t: string, path: string) =>
      (await a.request(path, { headers: { authorization: `Bearer ${t}` } })).json() as Promise<
        { id: string; status: string; statusText?: string; stopReason?: string | null }[]
      >;
    let rowId = "";
    await until(
      async () => {
        rowId = (await get(app, token, "/sessions")).find((s) => s.status === "running")?.id ?? "";
        return rowId !== "" && held.calls.length > 0;
      },
      "the check's row and its held call",
      () => `${held.calls.length} calls, running ${rt.scheduler.isActive(CALIBRATION_AGENT_ID)}`,
    );

    // 2. The run bar's Stop.
    const res = await app.request(`/sessions/${rowId}/stop`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: "{}",
    });
    expect(res.status).toBe(200);
    await until(
      () => !rt.scheduler.isActive(CALIBRATION_AGENT_ID),
      "the check to end",
      () => `running ${rt.scheduler.isActive(CALIBRATION_AGENT_ID)}`,
    );
    const row = (await get(app, token, "/sessions")).find((s) => s.id === rowId);
    expect(row).toMatchObject({ status: "stopped", statusText: "Stopped by you" });
    expect((await rt.store.session.mustGet(rowId)).summary).toBe(
      "Stopped by you during the critic's monthly check.",
    );
    // No failure notice, and no report.
    expect(records.map((r) => r.notification.kind)).toEqual([]);

    // 3. The daemon starts again: the row reads the same.
    await rt.close();
    open.splice(open.indexOf(rt), 1);
    const later = new SimulatedClock("2026-11-01T06:00:00Z");
    const answers = new ScriptedProvider([{ text: "Done." }], later);
    const again = await compose(later, answers);
    open.push(again);
    const second = createDaemonApp(again);
    expect(
      (await get(second.app, second.token, "/sessions")).find((s) => s.id === rowId),
    ).toMatchObject({
      status: "stopped",
      statusText: "Stopped by you",
    });

    // 4. The next month's check still starts.
    await later.set("2026-12-01T05:01:00Z");
    await again.scheduler.tick();
    expect(starts(again)).toEqual(["started"]);
    await until(
      () => !again.scheduler.isActive(CALIBRATION_AGENT_ID),
      "December's check to end",
      () => `running ${again.scheduler.isActive(CALIBRATION_AGENT_ID)}`,
    );
  }, 180_000);
});
