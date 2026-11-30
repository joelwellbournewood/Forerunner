import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { appDirs, join, SimulatedClock } from "@forerunner/platform";
import { MemoryVault } from "@forerunner/vault";
import { afterAll, describe, expect, it } from "vitest";
import { composeRuntime, type RuntimeApp } from "../src/daemon/compose.ts";
import { createDaemonApp } from "../src/daemon/server.ts";
import { removeHomes, ScriptedProvider } from "./helpers.ts";

/**
 * w8f-own-devices, wave 8 (W8e-left-33, W8-own-8): a claim the person's other device left behind
 * (it stopped renewing it: the computer slept, crashed or went away) lapsed, but only a session's
 * start released it, so the one start check counted no ready task and Start had nothing to run.
 * An in_review claim whose computer never came back stayed "Being reviewed" for good. Now the
 * start check reads lapsed claims before its ready count, and a lapsed in_review claim goes back
 * to ready. Composed on one store; the restart case composes again.
 */
const REGISTRY = join(process.cwd(), "evals", "registry");
const T0 = "2026-11-30T08:00:00.000Z";
const CLAIM_MS = 30 * 60_000;

describe("w8f-own-devices, wave 8: a lapsed claim never blocks Start (W8e-left-33)", () => {
  const homes: string[] = [];
  const open: RuntimeApp[] = [];
  afterAll(async () => {
    for (const rt of open) await rt.close().catch(() => undefined);
    removeHomes(homes);
  });

  it("the start check releases a lapsed claim and a lapsed review claim before it counts, also after a restart", async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-lapse-home-"));
    homes.push(home);
    const stateUrl = `sqlite:${join(home, "lapse.sqlite")}`;
    const clock = new SimulatedClock(T0);
    const compose = async () => {
      const rt = await composeRuntime({
        env: { FORERUNNER_HOME: home },
        dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
        config: null,
        clock,
        stateUrl,
        vault: new MemoryVault(),
        provider: new ScriptedProvider([{ text: "ok" }], clock),
        registryDir: REGISTRY,
        identity: { humanName: "Ada", agentName: "Alice" },
        appVersion: "0.1.0-test",
        startServices: false,
      });
      open.push(rt);
      return rt;
    };
    const rt = await compose();
    const project = await rt.store.project.insert({
      name: "Club site",
      goal: "Menus",
      autonomy_level: 2,
    });
    const task = (title: string) =>
      rt.store.task.insert({
        project_id: project.id,
        title,
        outcome: `${title} works`,
        acceptance_criteria: ["works"],
        risk_tier: 0,
        status: "ready",
        priority: 5,
        est_cost_usd_micro: 100_000,
        reason: "seed",
      });
    const menu = await task("Fix the menu");
    const footer = await task("Fix the footer");
    // Her other computer claimed both and went away: one in progress, one being reviewed.
    const away = await rt.store.device.register({
      owner_human_id: rt.human.id,
      name: "ada-desk",
      platform: "linux",
      public_key: "ada-desk-key",
      kind: "desktop",
    });
    const now = clock.now();
    for (const t of [menu, footer])
      expect(
        (await rt.store.task.claim(t.id, rt.agent.id, CLAIM_MS, now, { deviceId: away.id })).ok,
      ).toBe(true);
    const claimed = await rt.store.task.mustGet(menu.id);
    await rt.store.task.transition(claimed.id, claimed.version, "in_progress", "working");
    const reviewed = await rt.store.task.mustGet(footer.id);
    const working = await rt.store.task.transition(
      reviewed.id,
      reviewed.version,
      "in_progress",
      "working",
    );
    await rt.store.task.transition(working.id, working.version, "in_review", "reviewing");

    // While the claims hold, nothing is ready.
    expect((await rt.startCheck(project.id)).ready).toBe(0);
    await rt.close();

    // The claims lapse; the desktop starts again and the person opens Start: the dialog's check
    // (GET /projects/:id/start-check) counts both tasks ready, and the one start check passes.
    clock.advance(CLAIM_MS + 60_000);
    const again = await compose();
    const { app, token } = createDaemonApp(again);
    const dialog = (await (
      await app.request(`/projects/${project.id}/start-check`, {
        headers: { Authorization: `Bearer ${token}` },
      })
    ).json()) as { ready: number };
    expect(dialog.ready).toBe(2);
    const passed = await again.startGate.check({ agentId: again.agent.id, projectId: project.id });
    expect(passed.check?.ready).toBe(2);
    for (const t of [menu, footer]) {
      const row = await again.store.task.mustGet(t.id);
      expect(row.status).toBe("ready");
      expect(row.claimed_by).toBeNull();
      expect(row.claimed_device).toBeNull();
      expect(row.reason).toBe("claim expired");
    }
  }, 60_000);
});
