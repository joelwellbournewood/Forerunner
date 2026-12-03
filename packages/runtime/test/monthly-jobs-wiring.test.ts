/**
 * The monthly jobs inside the composed daemon (spec H.7, P.15, ADR 0060): the scheduler that
 * `composeRuntime` builds fires the critic calibration on the simulated clock and the
 * notification is raised through the daemon's notifier; the settings decide the schedules;
 * the handover's session in the daemon runs with no memory at all, so no lesson (the shared
 * scope included) reaches a model call of the fresh agent: only the repo and the docs.
 * Fake provider, `sqlite::memory:`, a temp install directory.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { appDirs, join, SimulatedClock } from "@forerunner/platform";
import { MemoryVault } from "@forerunner/vault";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { composeRuntime, type RuntimeApp } from "../src/daemon/compose.ts";
import { CALIBRATION_AGENT_ID, CALIBRATION_SCHEDULE_ID } from "../src/jobs/calibration.ts";
import { handoverAgentId, handoverScheduleId } from "../src/jobs/handover.ts";
import { MEMORY_CONSOLIDATION_SCHEDULE_ID } from "../src/loop/memory.ts";
import { MODEL_WATCH_REMINDER_SCHEDULE_ID, MODEL_WATCH_SCHEDULE_ID } from "../src/models/watch.ts";
import type { NotificationRecord } from "../src/notifications/types.ts";
import { ScriptedProvider } from "./helpers.ts";

const REGISTRY = join(process.cwd(), "evals", "registry");

/**
 * Waits until `cond` holds, at most `ms` of real time (at least 10 s, so a slow machine is not a
 * failure); a timeout says what it waited for and what it saw.
 */
async function until(
  cond: () => boolean,
  what: string,
  seen: () => string,
  ms = 120_000,
): Promise<void> {
  const end = Date.now() + Math.max(ms, 10_000);
  while (!cond()) {
    if (Date.now() > end)
      throw new Error(
        `timed out after ${Math.round(ms / 1000)} s waiting for ${what}; saw ${seen()}`,
      );
    await new Promise((r) => setTimeout(r, 50));
  }
}
const LESSON =
  "Before touching the clamp module always run the zebra checklist from the team wiki first.";
const SEED = {
  title: "Fix the clamp upper bound (zebra)",
  outcome: "clamp returns hi above the range; the clamp module and the zebra checklist agree.",
  acceptanceCriteria: ["clamp returns hi above the range"],
  riskTier: 1,
  files: ["src/clamp.js"],
};

describe("monthly jobs in the composed daemon", () => {
  let rt: RuntimeApp;
  let home: string;
  let provider: ScriptedProvider;
  const clock = new SimulatedClock("2026-10-23T08:00:00Z");
  const records: NotificationRecord[] = [];
  /** The handover's agent for the project the first test makes. */
  let handoverAgent = "";

  beforeAll(async () => {
    home = mkdtempSync(join(tmpdir(), "fr-monthly-jobs-"));
    const dirs = appDirs({ env: { FORERUNNER_HOME: home } });
    provider = new ScriptedProvider([{ text: "Done." }], clock);
    rt = await composeRuntime({
      env: { FORERUNNER_HOME: home },
      dirs,
      config: null,
      clock,
      stateUrl: "sqlite::memory:",
      vault: new MemoryVault(),
      provider,
      registryDir: REGISTRY,
      identity: { humanName: "J", timezone: "Europe/Zurich", agentName: "Alice" },
      startServices: false,
      // No Docker here, whatever the machine has (U-079): the handover's tier 1 seed runs in
      // the process stand-in, as it does for a person without Docker.
      sandboxDetection: {
        engine: "none",
        problem: "not_installed",
        reason: "test: no engine",
        checkedAt: clock.nowIso(),
      },
    });
    rt.notifier.emitter.on("record", (r) => void records.push(r));
  }, 120_000);
  afterAll(async () => {
    // The last tick (15 November) also starts the project's monthly handover, missed on
    // 1 November: a session that runs git in the project's workspace. Closing the runtime does
    // not wait for a scheduled run, and on Windows a folder a running git works in cannot be
    // removed (Windows CI: EBUSY on every retry). Wait for that run to end first.
    if (handoverAgent && rt)
      await until(
        () => !rt.scheduler.isActive(handoverAgent),
        "the monthly handover's run to end",
        () => `the handover still runs: ${rt.scheduler.isActive(handoverAgent)}`,
        90_000,
      );
    await rt?.close();
    // A process that has just ended (git) can still hold the folder for a moment on Windows.
    rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }, 120_000);

  it("the handover's fresh agent gets no lesson in any model call, the shared scope included", async () => {
    await rt.memory.ctx.repo.add({
      scope: "shared",
      project_id: null,
      text: LESSON,
      source: "session:seed",
      tags: ["coder", "clamp"],
      confidence: 0.9,
      hit_count: 0,
      pinned: false,
      status: "active",
      embedding: [...rt.memory.ctx.embedder.embed(LESSON)],
      author_agent: rt.agent.id,
    });
    const project = await rt.store.project.insert({
      name: "Forerunner",
      goal: "the handover target",
      repos: [],
      stage: "build",
      status: "active",
      budget_usd_micro: 50_000_000,
      autonomy_level: 3,
      summary_cache: {},
      data_assets: [],
      settings: { handover: { enabled: true, seed: SEED } },
      small_project_mode: false,
      active: true,
    });
    handoverAgent = handoverAgentId(project.id);
    const before = provider.calls.length;
    const r = await rt.jobs.handover.run(project.id);
    expect(r.status).toBe("ran");
    const report = r.report;
    if (!report) throw new Error("no report");
    expect(report.memory).toBeNull();
    // Control: memory WOULD hand that lesson to this agent on this task.
    const recalled = await rt.memory.recall({
      agentId: report.agentId,
      kind: "principal",
      projectId: project.id,
      query: `${SEED.title}\n${SEED.outcome}\n${SEED.acceptanceCriteria.join("\n")}`,
      tags: ["coder"],
      maxTokens: 400,
    });
    expect(recalled.block).toContain("zebra checklist");
    // The fresh agent's specialist did run on the seed, and no call carried the lesson.
    const calls = provider.calls.slice(before).map((c) => JSON.stringify(c));
    // On failure, say what the handover run reported (it failed on Windows CI only).
    expect(
      calls.some((c) => c.includes(SEED.title)),
      `no model call on the seed; the handover report: ${JSON.stringify(report).slice(0, 2000)}`,
    ).toBe(true);
    expect(calls.filter((c) => c.includes("zebra checklist from the team wiki"))).toEqual([]);
    // The settings made one handover schedule for the project, under its own agent id.
    await rt.jobs.refreshSchedules();
    expect(rt.scheduler.list().find((s) => s.id === handoverScheduleId(project.id))).toMatchObject({
      agentId: handoverAgentId(project.id),
      kind: "monthly",
      dayOfMonth: 1,
      time: "07:00",
    });
  }, 120_000);

  it("the composed scheduler fires the calibration once on day 1 at 06:00 local and the notification is raised", async () => {
    const h = await rt.store.human.mustGet(rt.human.id);
    await rt.store.human.update(h.id, h.version, {
      notify_prefs: { ...h.notify_prefs, calibration: { specialists: ["coder"] } },
    });
    const calibrationStarts = () =>
      rt.scheduler.log.filter((l) => l.req.agentId === CALIBRATION_AGENT_ID);
    // Waits for the run's state, never for a guess of how long it takes (Windows CI is several
    // times slower; this failed once at load 11-12 with nothing said of what it saw).
    const seen = () =>
      `calibration running: ${rt.scheduler.isActive(CALIBRATION_AGENT_ID)}; starts: ${JSON.stringify(calibrationStarts().map((l) => l.result))}; notifications: ${records.map((r) => r.notification.kind).join(", ") || "none"}`;
    const settle = () =>
      until(() => !rt.scheduler.isActive(CALIBRATION_AGENT_ID), "the calibration run to end", seen);
    // 23 October: first sight after the day, nothing runs this month.
    await rt.scheduler.tick();
    expect(rt.scheduler.list().find((s) => s.id === CALIBRATION_SCHEDULE_ID)).toMatchObject({
      kind: "monthly",
      dayOfMonth: 1,
      time: "06:00",
      timezone: "Europe/Zurich",
      enabled: true,
    });
    expect(calibrationStarts()).toEqual([]);
    // 1 November 05:59 CET: not yet; 06:01 CET: the run.
    await clock.set("2026-11-01T04:59:00Z");
    await rt.scheduler.tick();
    expect(calibrationStarts()).toEqual([]);
    await clock.set("2026-11-01T05:01:00Z");
    await rt.scheduler.tick();
    expect(calibrationStarts().map((l) => l.result)).toEqual(["started"]);
    await until(
      () =>
        !rt.scheduler.isActive(CALIBRATION_AGENT_ID) &&
        records.some((r) => r.notification.kind === "critic_calibration"),
      "the calibration run to end and raise its notification",
      seen,
    );
    const rec = records.find((r) => r.notification.kind === "critic_calibration");
    expect(rec?.notification).toMatchObject({ humanId: rt.human.id });
    expect(rec?.notification.title).toMatch(/^Critic calibration 2026-11-01/);
    // Later the same month: no second run.
    await clock.set("2026-11-15T12:00:00Z");
    await rt.scheduler.tick();
    await settle();
    expect(calibrationStarts()).toHaveLength(1);
  }, 300_000);
});

/**
 * w8g-start-money, wave 8 (W8f-left-33; W8e-left-17, W8c-left-18): a scheduled job reads the
 * person's time zone at each use, not the one it was registered with. The monthly calibration is
 * due on day 1 at 06:00 local: with the zone changed from Zurich to Tokyo between two ticks, the
 * tick at 21:01 UTC on 31 October (06:01 on 1 November in Tokyo, 22:01 on 31 October in Zurich)
 * starts it. The schedule is registered again before every tick from the stored zone
 * (`refreshJobSchedules`); the weekly model watch, its reminders and the memory consolidation are
 * "every N minutes" schedules, whose due time reads no zone.
 */
describe("w8g-start-money, wave 8: a scheduled job uses your time zone as it is now (W8f-left-33)", () => {
  let rt: RuntimeApp | null = null;
  let home = "";
  afterAll(async () => {
    if (rt)
      await until(
        () => !rt?.scheduler.isActive(CALIBRATION_AGENT_ID),
        "the calibration run to end",
        () => `running: ${rt?.scheduler.isActive(CALIBRATION_AGENT_ID)}`,
        30_000,
      );
    await rt?.close();
    if (home) rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }, 60_000);

  it("the zone changes from Europe/Zurich to Asia/Tokyo between two ticks: the second tick reads Tokyo's day and time", async () => {
    const clock = new SimulatedClock("2026-10-23T08:00:00Z");
    home = mkdtempSync(join(tmpdir(), "fr-zone-jobs-"));
    rt = await composeRuntime({
      env: { FORERUNNER_HOME: home },
      dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
      config: null,
      clock,
      stateUrl: "sqlite::memory:",
      vault: new MemoryVault(),
      provider: new ScriptedProvider([{ text: "Done." }], clock),
      registryDir: REGISTRY,
      identity: { humanName: "J", timezone: "Europe/Zurich", agentName: "Alice" },
      startServices: false,
      sandboxDetection: {
        engine: "none",
        problem: "not_installed",
        reason: "test: no engine",
        checkedAt: clock.nowIso(),
      },
    });
    const app = rt;
    const h = await app.store.human.mustGet(app.human.id);
    await app.store.human.update(h.id, h.version, {
      notify_prefs: { ...h.notify_prefs, calibration: { specialists: ["coder"] } },
    });
    const starts = () => app.scheduler.log.filter((l) => l.req.agentId === CALIBRATION_AGENT_ID);
    // 23 October: first sight after the day; nothing runs this month.
    await app.scheduler.tick();
    // 31 October 21:01 UTC: 22:01 in Zurich, not the 1st yet: nothing.
    await clock.set("2026-10-31T21:01:00Z");
    await app.scheduler.tick();
    expect(starts()).toEqual([]);
    // The person's zone is now Tokyo: there it is 1 November 06:01, so the same moment is due.
    const now = await app.store.human.mustGet(app.human.id);
    await app.store.human.update(now.id, now.version, { timezone: "Asia/Tokyo" });
    await app.scheduler.tick();
    expect(app.scheduler.list().find((s) => s.id === CALIBRATION_SCHEDULE_ID)?.timezone).toBe(
      "Asia/Tokyo",
    );
    expect(starts().map((l) => l.result)).toEqual(["started"]);
  }, 120_000);
});

/**
 * w8i-redo-minor-b (W8i-ma-jobzone, W8f-left-33's rest): the weekly model watch, its reminders
 * and the memory consolidation were registered once at compose with the zone the person row had
 * then, while the monthly jobs read it before every tick. They are now registered with the zone
 * as it is now in `refreshJobSchedules`, as the monthly jobs are, and so again after a restart.
 */
describe("w8i-redo-minor-b, wave 8: the weekly jobs use your time zone as it is now (W8i-ma-jobzone)", () => {
  const homes: string[] = [];
  afterAll(() => {
    for (const h of homes)
      rmSync(h, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  });

  it("the zone changes from Europe/Zurich to Asia/Tokyo: the next tick registers the model watch, its reminders and the memory consolidation in Tokyo, and so does a restart", async () => {
    const clock = new SimulatedClock("2026-10-23T08:00:00Z");
    const home = mkdtempSync(join(tmpdir(), "fr-zone-weekly-"));
    homes.push(home);
    const compose = () =>
      composeRuntime({
        env: { FORERUNNER_HOME: home },
        dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
        config: null,
        clock,
        stateUrl: `sqlite:${join(home, "state.sqlite")}`,
        vault: new MemoryVault(),
        provider: new ScriptedProvider([{ text: "Done." }], clock),
        registryDir: REGISTRY,
        identity: { humanName: "J", timezone: "Europe/Zurich", agentName: "Alice" },
        startServices: false,
        sandboxDetection: {
          engine: "none",
          problem: "not_installed",
          reason: "test: no engine",
          checkedAt: clock.nowIso(),
        },
      });
    const weekly = [
      MODEL_WATCH_SCHEDULE_ID,
      MODEL_WATCH_REMINDER_SCHEDULE_ID,
      MEMORY_CONSOLIDATION_SCHEDULE_ID,
    ];
    const zones = (app: RuntimeApp) =>
      weekly.map((id) => app.scheduler.list().find((s) => s.id === id)?.timezone);
    let app = await compose();
    try {
      expect(zones(app)).toEqual(["Europe/Zurich", "Europe/Zurich", "Europe/Zurich"]);
      const h = await app.store.human.mustGet(app.human.id);
      await app.store.human.update(h.id, h.version, { timezone: "Asia/Tokyo" });
      await app.scheduler.tick();
      // Before: still Europe/Zurich, the zone of the row at compose.
      expect(zones(app)).toEqual(["Asia/Tokyo", "Asia/Tokyo", "Asia/Tokyo"]);
      await app.close();
      app = await compose();
      expect(zones(app)).toEqual(["Asia/Tokyo", "Asia/Tokyo", "Asia/Tokyo"]);
    } finally {
      await app.close();
    }
  }, 120_000);
});
