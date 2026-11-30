import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { appDirs, isForerunnerError, join, SimulatedClock } from "@forerunner/platform";
import { openStore } from "@forerunner/state";
import { MemoryVault } from "@forerunner/vault";
import { afterAll, describe, expect, it } from "vitest";
import { composeRuntime, type RuntimeApp } from "../src/daemon/compose.ts";
import { describeEvent } from "../src/daemon/views.ts";
import type { SessionResult } from "../src/session/runner.ts";
import { AcceptingCriticProvider, removeHomes, ScriptedProvider } from "./helpers.ts";

/**
 * w8-own-devices, wave 8 (W8-own-4, D-W8-42, ADR 0123): one person's desktop and cloud runner
 * run as the same principal agent on one store. Before, a claim named the agent only: the
 * desktop, waking after its claim lapsed and the cloud runner took the task, renewed the claim
 * (the error swallowed), kept running and could move and push the task the runner was doing,
 * so both spent money on one task. Now the claim names the runtime's device row as well: the
 * waking desktop's run stops within one watch tick, writes task.claim_lost with one line,
 * moves and pushes nothing, and the task stays the runner's; its renewal and a move from its
 * device are refused although the agent id matches; the record and the holder survive a
 * compose twice.
 *
 * Two runtimes on one SQLite store, each on its own simulated clock: the desktop's stands still
 * while it "sleeps"; the runner's is 31 minutes on, past the 30-minute claim.
 */
const REGISTRY = join(process.cwd(), "evals", "registry");
const T0 = "2026-11-30T08:00:00.000Z";
const RUNNER_WAKES = "2026-11-30T08:31:00.000Z";
const NEVER_ANSWERS = 3_600_000;

/** Polls `cond` in real time, at most 15 s; the error says what was seen last. */
async function until(cond: () => Promise<boolean>, what: () => Promise<string>): Promise<void> {
  const end = Date.now() + 15_000;
  while (Date.now() < end) {
    if (await cond()) return;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error(`timed out after 15 s waiting for ${await what()}`);
}

describe("w8-own-devices, wave 8: a run whose claim another of the person's runtimes took stops and moves nothing (W8-own-4)", () => {
  const homes: string[] = [];
  const open: RuntimeApp[] = [];
  afterAll(async () => {
    for (const rt of open) await rt.close().catch(() => undefined);
    removeHomes(homes);
  });

  it("the desktop wakes after the cloud runner took its lapsed claim: its run stops within one watch tick, says so, and the task stays the runner's after a restart", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "fr-claim-lost-data-"));
    const deskHome = mkdtempSync(join(tmpdir(), "fr-claim-lost-desk-"));
    const runnerHome = mkdtempSync(join(tmpdir(), "fr-claim-lost-runner-"));
    homes.push(dataDir, deskHome, runnerHome);
    const stateUrl = `sqlite:${join(dataDir, "state.sqlite")}`;

    // The person's store: Ada, her one agent, a project with one task, and her two devices.
    const seedClock = new SimulatedClock(T0);
    const seed = await openStore({ url: stateUrl, clock: seedClock });
    const ada = await seed.human.insert({ name: "Ada", email: "ada@example.test" });
    const agent = await seed.agent.insert({ name: "Ada's agent", owner_human_id: ada.id });
    const project = await seed.project.insert({
      name: "Club site",
      goal: "Menus that work",
      autonomy_level: 2,
    });
    const task = await seed.task.insert({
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
    const deskDevice = await seed.device.register({
      owner_human_id: ada.id,
      name: "ada-laptop",
      platform: "linux",
      public_key: "desk-public-key",
      kind: "desktop",
    });
    const runnerDevice = await seed.device.register({
      owner_human_id: ada.id,
      name: "ada-runner",
      platform: "linux",
      public_key: "runner-public-key",
      kind: "runner",
    });
    await seed.close();

    const compose = (
      home: string,
      clock: SimulatedClock,
      provider: ScriptedProvider,
      device: string,
    ) =>
      composeRuntime({
        env: { FORERUNNER_HOME: home },
        dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
        config: null,
        clock,
        stateUrl,
        vault: new MemoryVault(),
        provider: new AcceptingCriticProvider(provider),
        registryDir: REGISTRY,
        // One person's own devices bind by naming her (ADR 0082, 0123); both run as her agent.
        identity: { humanId: ada.id, agentId: agent.id, timezone: "Europe/Zurich" },
        claimDeviceId: device,
        appVersion: "0.1.0-test",
        sandboxDetection: {
          engine: "none",
          problem: "not_installed",
          reason: "test: no engine",
          checkedAt: clock.nowIso(),
        },
      });
    const grant = (rt: RuntimeApp) => ({
      allowedTools: rt.toolsForRun().names(),
      allowedPaths: [],
      allowedDomains: [],
      grantedSecrets: [],
    });

    // 1. The desktop claims the task and its run is held (the model never answers).
    const deskClock = new SimulatedClock(T0);
    const deskModel = new ScriptedProvider(
      [{ ttftMs: NEVER_ANSWERS, text: "never sent" }],
      deskClock,
    );
    const desk = await compose(deskHome, deskClock, deskModel, deskDevice.id);
    open.push(desk);
    const deskEvents: { type: string; payload: Record<string, unknown> }[] = [];
    const deskRun = desk.runner.start({
      agentId: agent.id,
      projectId: project.id,
      trigger: "manual",
      budgetCapUsdMicro: 5_000_000,
      grant: grant(desk),
      onEvent: (type, payload) => deskEvents.push({ type, payload }),
    });
    await until(
      async () =>
        (await desk.store.task.mustGet(task.id)).status === "in_progress" &&
        deskModel.calls.length === 1,
      async () =>
        `the desktop's run (task ${(await desk.store.task.mustGet(task.id)).status}, ${deskModel.calls.length} model calls, events: ${deskEvents.map((e) => `${e.type} ${JSON.stringify(e.payload).slice(0, 300)}`).join(" | ")}, run: ${await Promise.race([deskRun.then((r) => JSON.stringify({ status: r.status, summary: r.summary })), new Promise((r) => setTimeout(() => r("running"), 10))])})`,
    );
    expect(await desk.store.task.mustGet(task.id)).toMatchObject({
      claimed_by: agent.id,
      claimed_device: deskDevice.id,
    });

    // 2. The desktop sleeps; 31 minutes on, the cloud runner (same agent, its own device) starts:
    //    the lapsed claim goes back to ready and the runner claims and starts the task.
    const runnerClock = new SimulatedClock(RUNNER_WAKES);
    const runnerModel = new ScriptedProvider(
      [{ ttftMs: NEVER_ANSWERS, text: "never sent" }],
      runnerClock,
    );
    const runner = await compose(runnerHome, runnerClock, runnerModel, runnerDevice.id);
    open.push(runner);
    const runnerRun = runner.runner.start({
      agentId: agent.id,
      projectId: project.id,
      trigger: "manual",
      budgetCapUsdMicro: 5_000_000,
      grant: grant(runner),
    });
    await until(
      async () => {
        const t = await runner.store.task.mustGet(task.id);
        return (
          t.status === "in_progress" &&
          t.claimed_device === runnerDevice.id &&
          runnerModel.calls.length === 1
        );
      },
      async () => {
        const t = await runner.store.task.mustGet(task.id);
        return `the runner's run (task ${t.status}, device ${t.claimed_device}, ${runnerModel.calls.length} model calls)`;
      },
    );
    const taken = await runner.store.task.mustGet(task.id);

    // 3. The desktop wakes for one watch tick (5 s): its run stops, says why, moves nothing.
    await deskClock.advance(5_000);
    let ended: SessionResult | undefined;
    void deskRun.then((r) => {
      ended = r;
    });
    await until(
      async () => ended !== undefined,
      async () =>
        `the desktop's session to end (events: ${deskEvents.map((e) => e.type).join(" ")})`,
    );
    const lost = deskEvents.find((e) => e.type === "task.claim_lost");
    expect(lost?.payload).toMatchObject({
      taskId: task.id,
      title: "Fix the menu",
      holder: "runner",
    });
    expect(lost?.payload.line).toBe(
      '"Fix the menu" was taken over by your cloud runner while this computer was away. Nothing was moved or pushed.',
    );
    expect(deskEvents.map((e) => e.type)).not.toContain("task.finished");
    expect(ended?.completed).toEqual([]);
    expect(ended?.failed ?? []).toEqual([]);
    // The task is the runner's, exactly as it took it: no status, branch or PR from the desktop.
    expect(await desk.store.task.mustGet(task.id)).toMatchObject({
      status: "in_progress",
      claimed_by: agent.id,
      claimed_device: runnerDevice.id,
      version: taken.version,
      branch: taken.branch,
      pr_url: taken.pr_url,
    });

    // 4. The desktop's renewal and a move from its device are refused although the agent matches.
    const renew = await desk.store.task
      .renewClaim(task.id, agent.id, 30 * 60_000, deskClock.now(), deskDevice.id)
      .then(
        () => "renewed",
        (e: unknown) => (isForerunnerError(e, "claim_conflict") ? "refused" : String(e)),
      );
    expect(renew).toBe("refused");
    const move = await desk.store.task
      .transition(
        task.id,
        taken.version,
        "in_review",
        "the desktop's run ended",
        { agentId: agent.id },
        {
          expectedHolder: { agentId: agent.id, deviceId: deskDevice.id },
        },
      )
      .then(
        () => "moved",
        (e: unknown) => (isForerunnerError(e, "claim_conflict") ? "refused" : String(e)),
      );
    expect(move).toBe("refused");

    // 5. The desktop quits and starts again while the runner's run goes on: the record and the
    //    holder stay (the desktop's Quit gives back only its own claims, never the runner's).
    expect(runner.kill.hasTask(task.id)).toBe(true);
    const deskSession = ended?.sessionId ?? "";
    await desk.close();
    open.splice(open.indexOf(desk), 1);
    const again = await compose(deskHome, deskClock, deskModel, deskDevice.id);
    open.push(again);
    const stored = (await again.store.event.list(deskSession)).filter(
      (e) => e.type === "task.claim_lost",
    );
    expect(stored).toHaveLength(1);
    expect(
      describeEvent(stored[0]?.type ?? "", (stored[0]?.payload ?? {}) as Record<string, unknown>),
    ).toBe(
      '"Fix the menu" was taken over by your cloud runner while this computer was away. Nothing was moved or pushed.',
    );
    expect(await again.store.task.mustGet(task.id)).toMatchObject({
      status: "in_progress",
      claimed_by: agent.id,
      claimed_device: runnerDevice.id,
    });
    // The runner's own stop gives its claim back; nothing is left running for the next test.
    await runner.kill.stop("all", "test over");
    await runnerRun.catch(() => undefined);
    expect((await runner.store.task.mustGet(task.id)).claimed_by).toBeNull();
  }, 60_000);
});
