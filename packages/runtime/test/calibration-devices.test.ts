import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { appDirs, join, SimulatedClock } from "@forerunner/platform";
import { MemoryVault } from "@forerunner/vault";
import { afterAll, describe, expect, it } from "vitest";
import type { RunningView } from "../src/daemon/api-types.ts";
import { type ComposeOptions, composeRuntime, type RuntimeApp } from "../src/daemon/compose.ts";
import { createDaemonApp } from "../src/daemon/server.ts";
import { CALIBRATION_AGENT_ID } from "../src/jobs/calibration.ts";
import { removeHomes, ScriptedProvider } from "./helpers.ts";

/**
 * w8g-own-devices, wave 8 (W8f-left-11, never cut: W8e-left-26's sibling under validation rule
 * 8): the critic's monthly check wrote its session row with no device, and the crash recovery
 * reads a row with no device as a desktop's from before. So another desktop of the same person on
 * one store ended this computer's live check as interrupted at its start: the run bar dropped it
 * while it still ran and spent. Now the row names the device that runs it, as every session row
 * compose starts does; the other desktop's start leaves it alone, and a row this device left from
 * before is still ended. One store, the person's two desktops composed on it.
 */
const REGISTRY = join(process.cwd(), "evals", "registry");
const NO_ENGINE = {
  engine: "none" as const,
  problem: "not_installed" as const,
  reason: "test: no engine",
  checkedAt: "2026-10-23T08:00:00.000Z",
};
const CHECK = "Forerunner · the critic's monthly check on known examples";

/** Waits for `cond` at most 60 s of real time; the error says what it saw. */
async function until(cond: () => boolean | Promise<boolean>, what: string, seen: () => string) {
  const end = Date.now() + 60_000;
  while (!(await cond())) {
    if (Date.now() > end)
      throw new Error(`timed out after 60 s waiting for ${what}; saw ${seen()}`);
    await new Promise((r) => setTimeout(r, 25));
  }
}

describe("w8g-own-devices, wave 8: your other computer never ends this computer's monthly check (W8f-left-11)", () => {
  const homes: string[] = [];
  const open: RuntimeApp[] = [];
  afterAll(async () => {
    for (const rt of open) await rt.close().catch(() => undefined);
    removeHomes(homes);
  });

  it("the second desktop's start leaves the first's running check alone; the run bar still lists it; this device's own row from before still ends", async () => {
    const data = mkdtempSync(join(tmpdir(), "fr-calib-devices-data-"));
    const homeA = mkdtempSync(join(tmpdir(), "fr-calib-devices-desk-"));
    const homeB = mkdtempSync(join(tmpdir(), "fr-calib-devices-laptop-"));
    homes.push(data, homeA, homeB);
    const stateUrl = `sqlite:${join(data, "state.sqlite")}`;
    const compose = (
      home: string,
      clock: SimulatedClock,
      provider: ScriptedProvider,
      extra: Partial<ComposeOptions>,
    ) =>
      composeRuntime({
        env: { FORERUNNER_HOME: home },
        dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
        config: null,
        clock,
        stateUrl,
        vault: new MemoryVault(),
        provider,
        registryDir: REGISTRY,
        appVersion: "0.1.0-test",
        startServices: false,
        sandboxDetection: NO_ENGINE,
        ...extra,
      }).then((rt) => {
        open.push(rt);
        return rt;
      });
    const running = async (rt: RuntimeApp) => {
      const { app, token } = createDaemonApp(rt);
      return (await (
        await app.request("/running", { headers: { authorization: `Bearer ${token}` } })
      ).json()) as RunningView[];
    };

    // Her desk: the monthly check starts on 1 November and its critic's call never answers.
    const clockA = new SimulatedClock("2026-10-23T08:00:00Z");
    const held = new ScriptedProvider([{ ttftMs: 3_600_000, text: "never sent" }], clockA);
    const desk = await compose(homeA, clockA, held, {
      identity: { humanName: "Ada", timezone: "Europe/Zurich", agentName: "Alice" },
      remote: { enabled: true, deviceName: "ada-desk" },
    });
    const h = await desk.store.human.mustGet(desk.human.id);
    await desk.store.human.update(h.id, h.version, {
      notify_prefs: { ...h.notify_prefs, calibration: { specialists: ["coder"] } },
    });
    await desk.scheduler.tick();
    await clockA.set("2026-11-01T05:01:00Z");
    await desk.scheduler.tick();
    let rowId = "";
    await until(
      async () => {
        rowId = (await running(desk)).find((r) => r.state === "calibrating")?.sessionId ?? "";
        return rowId !== "" && held.calls.length > 0;
      },
      "the check's row and its held call",
      () => `${held.calls.length} calls`,
    );
    const deskDevice = desk.sessionDeviceId();
    expect(deskDevice).not.toBeNull();
    const checkRow = await desk.store.session.mustGet(rowId);
    expect(checkRow.device_id).toBe(deskDevice);

    // Her laptop starts on the same store (its crash recovery runs).
    const clockB = new SimulatedClock("2026-11-01T05:10:00Z");
    const laptop = await compose(homeB, clockB, new ScriptedProvider([{ text: "ok" }], clockB), {
      identity: { humanId: desk.human.id },
      remote: { enabled: true, deviceName: "ada-laptop" },
      recoverSessions: true,
    });
    expect(laptop.sessionDeviceId()).not.toBe(deskDevice);
    const row = await desk.store.session.mustGet(rowId);
    expect(row.status).toBe("running");
    expect(row.summary).not.toContain("Interrupted");
    // The desk's run bar still lists the check.
    expect((await running(desk)).find((r) => r.sessionId === rowId)?.text).toBe(CHECK);
    await laptop.close();
    open.splice(open.indexOf(laptop), 1);

    // The desk stops its check (the run bar's Stop now).
    const { app, token } = createDaemonApp(desk);
    const stopped = await app.request(`/sessions/${rowId}/stop`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: "{}",
    });
    expect(stopped.status).toBe(200);
    await until(
      () => !desk.scheduler.isActive(CALIBRATION_AGENT_ID),
      "the check to end",
      () => `running ${desk.scheduler.isActive(CALIBRATION_AGENT_ID)}`,
    );

    // A check row this desk left from before (its process died while it ran) still ends at the
    // desk's next start.
    const ghost = await desk.store.session.insert({
      agent_id: checkRow.agent_id,
      project_id: null,
      trigger: "schedule",
      plan: { items: [], estimateUsdMicro: 0, summary: "critic calibration over 1 eval task" },
      reason: "critic calibration over 1 eval task",
      budget_cap_usd_micro: 1_000_000,
      step_cap: 100,
      spent_usd_micro: 0,
      steps: 0,
      started_at: clockA.nowIso(),
      status: "running",
      summary: "",
      handoff: {},
      runner: "pc",
      device_id: deskDevice,
      author_agent: checkRow.agent_id,
    });
    await desk.close();
    open.splice(open.indexOf(desk), 1);
    const clockA2 = new SimulatedClock("2026-11-01T07:00:00Z");
    const deskAgain = await compose(
      homeA,
      clockA2,
      new ScriptedProvider([{ text: "ok" }], clockA2),
      { remote: { enabled: true, deviceName: "ada-desk" }, recoverSessions: true },
    );
    expect(deskAgain.sessionDeviceId()).toBe(deskDevice);
    expect((await deskAgain.store.session.mustGet(ghost.id)).status).toBe("stopped");
  }, 120_000);
});
