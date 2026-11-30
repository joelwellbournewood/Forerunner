import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { appDirs, join, SimulatedClock } from "@forerunner/platform";
import { MemoryVault } from "@forerunner/vault";
import { afterAll, describe, expect, it } from "vitest";
import { type ComposeOptions, composeRuntime, type RuntimeApp } from "../src/daemon/compose.ts";
import { removeHomes, ScriptedProvider } from "./helpers.ts";

/**
 * w8f-own-devices, wave 8 (W8e-left-30, never cut, money): registerDesktopDevice fell back to a
 * device row named like this machine, so two homes of one person on one computer (one host name)
 * shared one desktop device id, and the device-scoped claim holder (task.claimed_device,
 * W8-own-4) could not tell them apart: either could renew and run the other's claimed task, and
 * the task was paid twice. Now the device id is the install's own (its config folder's identity
 * file), never matched by name across installs: two device rows, and a claim one home holds is
 * refused to the other. A restart keeps each home's row.
 */
const REGISTRY = join(process.cwd(), "evals", "registry");
const T0 = "2026-11-30T08:00:00.000Z";
const CLAIM_MS = 30 * 60_000;

describe("w8f-own-devices, wave 8: one device id per install (W8e-left-30)", () => {
  const homes: string[] = [];
  const open: RuntimeApp[] = [];
  afterAll(async () => {
    for (const rt of open) await rt.close().catch(() => undefined);
    removeHomes(homes);
  });

  it("two homes of one person on one computer get two device rows, and a claim one holds is refused to the other, also after a restart", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "fr-device-data-"));
    const homeA = mkdtempSync(join(tmpdir(), "fr-device-a-"));
    const homeB = mkdtempSync(join(tmpdir(), "fr-device-b-"));
    homes.push(dataDir, homeA, homeB);
    const stateUrl = `sqlite:${join(dataDir, "state.sqlite")}`;
    const compose = async (home: string, extra: Partial<ComposeOptions>) => {
      const clock = new SimulatedClock(T0);
      const rt = await composeRuntime({
        env: { FORERUNNER_HOME: home },
        dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
        config: null,
        clock,
        stateUrl,
        vault: new MemoryVault(),
        provider: new ScriptedProvider([{ text: "ok" }], clock),
        registryDir: REGISTRY,
        appVersion: "0.1.0-test",
        startServices: false,
        // Both homes register this computer as a desktop device, under one host name.
        remote: { enabled: true, deviceName: "ada-laptop" },
        ...extra,
      });
      open.push(rt);
      return rt;
    };
    const a = await compose(homeA, { identity: { humanName: "Ada", agentName: "Alice" } });
    const b = await compose(homeB, { identity: { humanId: a.human.id, agentId: a.agent.id } });
    const deviceA = a.sessionDeviceId();
    const deviceB = b.sessionDeviceId();
    expect(deviceA).not.toBeNull();
    expect(deviceB).not.toBeNull();
    expect(deviceB).not.toBe(deviceA);
    const desktops = await a.store.device.list({ owner_human_id: a.human.id, kind: "desktop" });
    expect(desktops.map((d) => d.id).sort()).toEqual([deviceA, deviceB].sort());

    // Home A claims a task as its runner does (agent and device); home B, the same agent on the
    // same computer, cannot take or renew it.
    const project = await a.store.project.insert({
      name: "Club site",
      goal: "Menus",
      autonomy_level: 2,
    });
    const task = await a.store.task.insert({
      project_id: project.id,
      title: "Fix the menu",
      outcome: "The menu opens on phones",
      acceptance_criteria: ["opens"],
      risk_tier: 0,
      status: "ready",
      priority: 5,
      est_cost_usd_micro: 100_000,
      reason: "seed",
    });
    const now = Date.parse(T0);
    const held = await a.store.task.claim(task.id, a.agent.id, CLAIM_MS, now, {
      deviceId: deviceA,
    });
    expect(held.ok).toBe(true);
    const taken = await b.store.task.claim(task.id, b.agent.id, CLAIM_MS, now + 1000, {
      deviceId: deviceB,
    });
    expect(taken).toMatchObject({ ok: false, reason: "held_by", holderDevice: deviceA });
    await expect(
      b.store.task.renewClaim(task.id, b.agent.id, CLAIM_MS, now + 2000, deviceB),
    ).rejects.toThrow();
    expect((await a.store.task.mustGet(task.id)).claimed_device).toBe(deviceA);

    // Each home keeps its own row across a restart.
    await b.close();
    const again = await compose(homeB, { identity: { humanId: a.human.id, agentId: a.agent.id } });
    expect(again.sessionDeviceId()).toBe(deviceB);
    expect(
      (await again.store.device.list({ owner_human_id: a.human.id, kind: "desktop" })).length,
    ).toBe(2);
  }, 60_000);
});
