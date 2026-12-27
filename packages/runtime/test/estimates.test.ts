import { ForerunnerError, SimulatedClock } from "@forerunner/platform";
import { openStore, type StateStore, type TaskRow } from "@forerunner/state";
import { afterEach, describe, expect, it, vi } from "vitest";
import { tooSmallLine } from "../src/daemon/oversize-words.ts";
import {
  boundedPlanEstimate,
  DEFAULT_COLD_START_BUDGET_SHARE,
  DEFAULT_COLD_START_TIMEOUT_SHARE,
  DEFAULT_FALLBACK_USD_MICRO,
  DEFAULT_FALLBACK_WALL_MS,
  DEFAULT_FOLD_OVERLAP_MS,
  DEFAULT_STARTING_ESTIMATE_USD_MICRO,
  EstimateModel,
  type EstimateModelSnapshot,
  type EstimatePort,
  type EstimateSample,
  estimateLeftUsdMicro,
  keptWorkFor,
  kindOfTask,
  PLAN_ESTIMATE_BOUND,
  planEstimateUsdMicro,
  RATIO_MAX,
  REVIEW_STARTING_ESTIMATES_USD_MICRO,
  reviewPartUsdMicro,
  SIZE_FACTOR_MAX,
  type SpecialistDefaults,
  STARTING_ESTIMATES_USD_MICRO,
  taskSizeFactor,
} from "../src/estimates/model.ts";
import { EstimateAccuracyViewSchema, estimateAccuracyView } from "../src/estimates/view.ts";
import { cutPlanToBudget, type SessionPlan, StaticPlanner } from "../src/session/runner.ts";
import { startCheck } from "../src/session/start-check.ts";

const REGISTRY: Record<string, SpecialistDefaults> = {
  coder: { maxBudgetUsd: 3, timeoutMinutes: 45 },
  researcher: { maxBudgetUsd: 2, timeoutMinutes: 30 },
};
const defaults = (name: string) => REGISTRY[name];
/**
 * d1116-budget-all: the work part of an estimate. Since the owner's answer of 2026-11-16 ("yes it
 * should count critics reviews, and fixes.") an estimate holds the task's review too
 * (`reviewUsdMicro`); the cases below about the work's learning compare the work part.
 */
const workOf = (r: { usdMicro: number; reviewUsdMicro?: number }) =>
  r.usdMicro - (r.reviewUsdMicro ?? 0);
/** The light review's starting figure (tier 1): USD 0.03. */
const R1 = REVIEW_STARTING_ESTIMATES_USD_MICRO[1] as number;

function sample(over: Partial<EstimateSample> & { i: number }): EstimateSample {
  return {
    specialist: "coder",
    kind: "tier1",
    estimateUsdMicro: 1_000_000,
    actualUsdMicro: 1_500_000,
    estimateWallMs: 600_000,
    actualWallMs: 900_000,
    at: new Date(Date.UTC(2026, 9, 1, 0, over.i)).toISOString(),
    ...over,
  };
}

describe("estimate model: the calibrated starting estimates (cost, L-22)", () => {
  it("a task with no estimate of its own starts at what its kind of work cost on the real model", () => {
    const m = new EstimateModel({ defaults });
    for (const [specialist, usdMicro] of Object.entries(STARTING_ESTIMATES_USD_MICRO)) {
      const r = m.estimate({ specialist, risk_tier: 1 });
      expect({ basis: r.basis, work: workOf(r), samples: r.samples }, specialist).toEqual({
        basis: "calibrated",
        work: usdMicro,
        samples: 0,
      });
    }
    // Ordinary specialist work cost USD 0.01-0.10 a task on 2026-11-01/02 (Sonnet 5.5); a
    // research task, which reads pages, about ten times that.
    for (const s of ["coder", "tester", "writer-marketing", "designer", "reviewer"])
      expect(STARTING_ESTIMATES_USD_MICRO[s], s).toBeLessThanOrEqual(100_000);
    expect(STARTING_ESTIMATES_USD_MICRO.researcher).toBeGreaterThan(300_000);
    // Before, a coder task a person made started at half the registry's cap: USD 1.50, and the
    // Start dialog said a $0.50 session could run nothing.
    expect(m.estimate({ specialist: "coder", risk_tier: 1 }).usdMicro).toBeLessThan(100_000);
    // A specialist the table does not name starts at the typical figure, not at a cap.
    const other = m.estimate({ specialist: "illustrator", risk_tier: 0 });
    expect(other.basis).toBe("calibrated");
    expect(workOf(other)).toBe(DEFAULT_STARTING_ESTIMATE_USD_MICRO);
  });

  it("the plan model's guess is kept within the calibrated band of its kind", () => {
    const coder = STARTING_ESTIMATES_USD_MICRO.coder as number;
    // The live plans guessed USD 0.15 for a quote page that cost about USD 0.01-0.03.
    expect(boundedPlanEstimate(150_000, "coder")).toBe(Math.round(coder * PLAN_ESTIMATE_BOUND));
    expect(boundedPlanEstimate(1, "coder")).toBe(Math.round(coder / PLAN_ESTIMATE_BOUND));
    expect(boundedPlanEstimate(coder, "coder")).toBe(coder);
    // No guess: the calibrated figure itself; a research guess stays within research's band.
    expect(boundedPlanEstimate(0, "tester")).toBe(STARTING_ESTIMATES_USD_MICRO.tester);
    expect(boundedPlanEstimate(1_200_000, "researcher")).toBe(
      Math.round((STARTING_ESTIMATES_USD_MICRO.researcher as number) * PLAN_ESTIMATE_BOUND),
    );
    expect(boundedPlanEstimate(150_000, null)).toBe(Math.round(coder * PLAN_ESTIMATE_BOUND));
  });

  it("converges on a ten-times over-estimate: within x2 after 3 tasks of the kind, within x1.25 after 10", () => {
    const m = new EstimateModel({ defaults });
    const query = { specialist: "coder", risk_tier: 1, est_cost_usd_micro: 1_000_000 };
    const off = () => workOf(m.estimate(query)) / 100_000;
    for (let i = 0; i < 3; i++) m.observe(sample({ i, actualUsdMicro: 100_000 }));
    expect(off()).toBeLessThanOrEqual(2);
    for (let i = 3; i < 10; i++) m.observe(sample({ i, actualUsdMicro: 100_000 }));
    expect(off()).toBeLessThanOrEqual(1.25);
    // And the other way: a five-times under-estimate is caught as fast.
    const low = new EstimateModel({ defaults });
    for (let i = 0; i < 3; i++) low.observe(sample({ i, actualUsdMicro: 5_000_000 }));
    expect(5_000_000 / workOf(low.estimate(query))).toBeLessThanOrEqual(2);
  });
});

describe("estimate model: cold start and bases", () => {
  it("cold start uses the registry defaults scaled by the documented share, else the fallback", () => {
    // Without the calibrated table (a caller that passes none): the registry path.
    const m = new EstimateModel({ defaults, startingEstimates: null });
    const coder = m.estimate({ specialist: "coder", risk_tier: 1 });
    expect(coder).toMatchObject({
      basis: "registry_default",
      samples: 0,
      confidence: 0,
      costRatio: 1,
      wallRatio: 1,
      usdMicro: Math.round(3 * 1_000_000 * DEFAULT_COLD_START_BUDGET_SHARE),
      wallMs: Math.round(45 * 60_000 * DEFAULT_COLD_START_TIMEOUT_SHARE),
      specialist: "coder",
      kind: "tier1",
    });
    const unknown = m.estimate({ specialist: "designer", risk_tier: 0 });
    expect(unknown).toMatchObject({
      basis: "fallback",
      usdMicro: DEFAULT_FALLBACK_USD_MICRO,
      wallMs: DEFAULT_FALLBACK_WALL_MS,
    });
    // A task without a specialist is planned as the planner would: as coder.
    expect(m.estimate({ specialist: null, risk_tier: 2 }).specialist).toBe("coder");
  });

  it("a task's own estimate is the base when present", () => {
    const m = new EstimateModel({ defaults });
    const r = m.estimate({ specialist: "coder", risk_tier: 1, est_cost_usd_micro: 250_000 });
    // d1116-budget-all: its own estimate is the work part; its light review comes on top.
    expect(r).toMatchObject({
      basis: "task_estimate",
      usdMicro: 250_000 + R1,
      reviewUsdMicro: R1,
      samples: 0,
    });
    expect(kindOfTask({ risk_tier: 3 })).toBe("tier3");
    expect(kindOfTask({ risk_tier: 9 })).toBe("tier3");
    expect(kindOfTask({ risk_tier: 1, kind: "migration" })).toBe("migration");
  });
});

describe("estimate model: learning", () => {
  it("converges on a simulated history where actuals run 1.5x the estimate (cost) and 1.5x (wall)", () => {
    const m = new EstimateModel({ defaults });
    const ratios: number[] = [];
    for (let i = 0; i < 60; i++) {
      m.observe(sample({ i }));
      ratios.push(m.estimate({ specialist: "coder", risk_tier: 1 }).costRatio);
    }
    const last = m.estimate({ specialist: "coder", risk_tier: 1, est_cost_usd_micro: 1_000_000 });
    expect(last.basis).toBe("learned");
    expect(last.samples).toBe(60);
    expect(last.costRatio).toBeGreaterThan(1.4);
    expect(last.costRatio).toBeLessThanOrEqual(1.5);
    expect(last.wallRatio).toBeGreaterThan(1.4);
    expect(workOf(last)).toBe(Math.round(1_000_000 * last.costRatio));
    expect(last.wallMs).toBe(Math.round(45 * 60_000 * 0.5 * last.wallRatio));
    // Monotone approach toward 1.5 as the shrinkage weight grows.
    for (let i = 1; i < ratios.length; i++)
      expect(ratios[i] as number).toBeGreaterThanOrEqual(ratios[i - 1] as number);
    // A later regime change pulls the ratio back down (exponential weighting forgets).
    for (let i = 60; i < 90; i++) m.observe(sample({ i, actualUsdMicro: 800_000 }));
    expect(m.estimate({ specialist: "coder", risk_tier: 1 }).costRatio).toBeLessThan(1);
  });

  it("confidence grows with samples and falls with dispersion", () => {
    const steady = new EstimateModel({ defaults });
    const conf: number[] = [];
    for (let i = 0; i < 20; i++) {
      steady.observe(sample({ i }));
      conf.push(steady.estimate({ specialist: "coder", risk_tier: 1 }).confidence);
    }
    expect(conf[0] as number).toBeGreaterThan(0);
    expect(conf[4] as number).toBeGreaterThan(conf[0] as number);
    expect(conf[19] as number).toBeGreaterThan(conf[4] as number);
    expect(conf[19] as number).toBeLessThanOrEqual(1);

    const noisy = new EstimateModel({ defaults });
    for (let i = 0; i < 20; i++)
      noisy.observe(sample({ i, actualUsdMicro: i % 2 ? 4_000_000 : 300_000 }));
    expect(noisy.estimate({ specialist: "coder", risk_tier: 1 }).confidence).toBeLessThan(
      conf[19] as number,
    );
  });

  it("learns per (specialist, kind), clamps runaway samples and the final multiplier, ignores unusable samples", () => {
    const m = new EstimateModel({ defaults });
    for (let i = 0; i < 10; i++) m.observe(sample({ i, kind: "tier0", actualUsdMicro: 500_000 }));
    for (let i = 0; i < 10; i++)
      m.observe(sample({ i, specialist: "researcher", kind: "tier0", actualUsdMicro: 2_000_000 }));
    expect(m.estimate({ specialist: "coder", risk_tier: 0 }).costRatio).toBeLessThan(1);
    expect(m.estimate({ specialist: "coder", risk_tier: 1 }).samples).toBe(0);
    expect(m.estimate({ specialist: "researcher", risk_tier: 0 }).costRatio).toBeGreaterThan(1);
    const wild = new EstimateModel({ defaults, shrinkage: 0 });
    for (let i = 0; i < 5; i++) wild.observe(sample({ i, actualUsdMicro: 900_000_000 }));
    expect(wild.estimate({ specialist: "coder", risk_tier: 1 }).costRatio).toBe(RATIO_MAX);
    expect(m.observe(sample({ i: 99, estimateUsdMicro: 0 }))).toBe(false);
    expect(m.observe(sample({ i: 99, actualUsdMicro: 0, actualWallMs: 0 }))).toBe(false);
    expect(m.stats().map((s) => `${s.specialist}/${s.kind}`)).toEqual([
      "coder/tier0",
      "researcher/tier0",
    ]);
  });

  it("snapshots round-trip; an older snapshot version is refused", () => {
    const m = new EstimateModel({ defaults });
    for (let i = 0; i < 7; i++) m.observe(sample({ i }));
    const snap = m.toJSON();
    // d1116-budget-all (BA-7): version 3 keeps the samples, one per task, and replays them.
    expect(snap.version).toBe(3);
    expect(snap.samples).toHaveLength(7);
    const copy = EstimateModel.fromJSON(JSON.parse(JSON.stringify(snap)), { defaults });
    expect(copy.estimate({ specialist: "coder", risk_tier: 1 })).toEqual(
      m.estimate({ specialist: "coder", risk_tier: 1 }),
    );
    expect(copy.recentSamples()).toHaveLength(7);
    const stale = { ...snap, version: 1, folded: ["t1"] } as unknown as EstimateModelSnapshot;
    expect(() => EstimateModel.fromJSON(stale, { defaults })).toThrow(ForerunnerError);
    const v2 = { version: 2, keys: [], recent: [], cursor: null, folded: [] };
    expect(() =>
      EstimateModel.fromJSON(v2 as unknown as EstimateModelSnapshot, { defaults }),
    ).toThrow(ForerunnerError);
  });
});

// ---------------------------------------------------------------------------------------
// Learning from the store
// ---------------------------------------------------------------------------------------

interface World {
  store: StateStore;
  clock: SimulatedClock;
  human: string;
  agent: string;
  project: string;
  session: string;
}

async function world(): Promise<World> {
  const clock = new SimulatedClock("2026-10-01T07:00:00Z");
  const store = await openStore({ url: "sqlite::memory:", clock });
  const human = (
    await store.human.insert({
      name: "J",
      email: "j@example.test",
      timezone: "Europe/Zurich",
      notify_prefs: {},
      default_autonomy: 2,
      monthly_cap_usd_micro: 150_000_000,
      locale: "en",
    })
  ).id;
  const agent = (
    await store.agent.insert({
      name: "Alice",
      owner_human_id: human,
      model_config: {},
      memory_location: "local",
      status: "active",
      kind: "principal",
    })
  ).id;
  const project = (
    await store.project.insert({
      name: "Sample",
      goal: "Ship",
      repos: [],
      stage: "build",
      status: "active",
      budget_usd_micro: 50_000_000,
      autonomy_level: 2,
      summary_cache: {},
      data_assets: [],
      settings: {},
      small_project_mode: false,
      active: true,
    })
  ).id;
  const session = (
    await store.session.insert({
      agent_id: agent,
      project_id: project,
      trigger: "manual",
      plan: {},
      budget_cap_usd_micro: 5_000_000,
      step_cap: 100,
      spent_usd_micro: 0,
      steps: 0,
      started_at: clock.nowIso(),
      status: "running",
      summary: "",
      handoff: {},
      runner: "pc",
      device_id: null,
    })
  ).id;
  return { store, clock, human, agent, project, session };
}

async function finishedTask(
  w: World,
  over: {
    specialist?: string;
    riskTier?: number;
    estimate: number;
    actual: number;
    durationMs?: number;
    ledger?: boolean;
    status?: TaskRow["status"];
    runs?: number;
    /** The model the runs name (a fast-mode variant for an urgent run, ADR 0057). */
    model?: string;
    /** Each work run's outcome (default "completed"); "paused" as budget-stop writes it. */
    outcomes?: string[];
    /** A review by the critic of this cost (its own Run row and ledger row). */
    reviewUsdMicro?: number;
  },
): Promise<TaskRow> {
  await w.clock.advance(60_000);
  const task = await w.store.task.insert({
    project_id: w.project,
    title: `t-${w.clock.now()}`,
    outcome: "done",
    acceptance_criteria: ["works"],
    risk_tier: over.riskTier ?? 1,
    status: over.status ?? "done",
    priority: 1,
    depends_on: [],
    budget_usd_micro: 2_000_000,
    est_cost_usd_micro: over.estimate,
    actual_cost_usd_micro: over.actual,
    specialist: over.specialist ?? "coder",
  });
  const runs = over.runs ?? 1;
  for (let i = 0; i < runs; i++) {
    const run = await w.store.run.insert({
      task_id: task.id,
      session_id: w.session,
      specialist: over.specialist ?? "coder",
      model: over.model ?? "fake-sonnet",
      provider: "fake",
      effort: "medium",
      cost_usd_micro: Math.round(over.actual / runs),
      duration_ms: Math.round((over.durationMs ?? 300_000) / runs),
      outcome: over.outcomes?.[i] ?? "completed",
    });
    if (over.ledger) {
      await w.store.costLedger.record({
        human_id: w.human,
        agent_id: w.agent,
        project_id: w.project,
        session_id: w.session,
        task_id: task.id,
        run_id: run.id,
        kind: "api",
        usd_micro: Math.round(over.actual / runs),
        model: "fake-sonnet",
      });
    }
  }
  if (over.reviewUsdMicro) {
    const review = await w.store.run.insert({
      task_id: task.id,
      session_id: w.session,
      specialist: "critic",
      model: "fake-sonnet",
      provider: "fake",
      effort: "medium",
      cost_usd_micro: over.reviewUsdMicro,
      duration_ms: 60_000,
      outcome: "completed",
    });
    if (over.ledger) {
      await w.store.costLedger.record({
        human_id: w.human,
        agent_id: w.agent,
        project_id: w.project,
        session_id: w.session,
        task_id: task.id,
        run_id: review.id,
        kind: "api",
        usd_micro: over.reviewUsdMicro,
        model: "fake-sonnet",
      });
    }
  }
  return w.store.task.mustGet(task.id);
}

let worlds: World[] = [];
afterEach(async () => {
  for (const w of worlds) await w.store.close();
  worlds = [];
});

describe("estimate model: learning from run rows and the cost ledger", () => {
  it("folds finished tasks, prefers the ledger, sums retries, and refresh never double counts", async () => {
    const w = await world();
    worlds.push(w);
    for (let i = 0; i < 8; i++)
      await finishedTask(w, { estimate: 1_000_000, actual: 2_000_000, ledger: true, runs: 2 });
    // A ledger row that disagrees with the run rows: the ledger wins.
    const t = await finishedTask(w, { estimate: 1_000_000, actual: 2_000_000, ledger: true });
    await w.store.costLedger.record({
      human_id: w.human,
      task_id: t.id,
      kind: "api",
      usd_micro: 500_000,
      model: "fake-sonnet",
    });
    // Open or run-less tasks are not samples.
    await finishedTask(w, { estimate: 1_000_000, actual: 9_000_000, status: "in_progress" });
    await w.store.task.insert({
      project_id: w.project,
      title: "no runs",
      status: "done",
      specialist: "coder",
      est_cost_usd_micro: 1_000_000,
    });

    const m = await EstimateModel.fromStore(w.store, { defaults });
    const stats = m.stats();
    expect(stats).toHaveLength(1);
    expect(stats[0]).toMatchObject({ specialist: "coder", kind: "tier1", samples: 9 });
    const r = m.estimate({ specialist: "coder", risk_tier: 1, est_cost_usd_micro: 1_000_000 });
    expect(r.basis).toBe("learned");
    expect(r.costRatio).toBeGreaterThan(1.5);
    expect(r.costRatio).toBeLessThan(2);
    const recent = m.recentSamples();
    expect(recent[recent.length - 1]).toMatchObject({ taskId: t.id, actualUsdMicro: 2_500_000 });
    // The cursor is the newest finished task folded, sample or not (the run-less task came last).
    expect(m.storeCursor !== null && m.storeCursor >= t.updated_at).toBe(true);

    expect(await m.refresh(w.store)).toBe(0);
    expect(m.stats()[0]?.samples).toBe(9);
    await finishedTask(w, { estimate: 1_000_000, actual: 1_000_000, durationMs: 100_000 });
    expect(await m.refresh(w.store)).toBe(1);
    expect(m.stats()[0]?.samples).toBe(10);
    expect(await m.refresh(w.store)).toBe(0);
  });

  it("a task with a fast-mode run is not a sample: urgent work's surcharge never inflates the standard estimate (D.20)", async () => {
    const w = await world();
    worlds.push(w);
    for (let i = 0; i < 6; i++)
      await finishedTask(w, { estimate: 1_000_000, actual: 1_000_000, ledger: true });
    // Urgent work in a fast-mode project: the same tasks at twice the cost (ADR 0057).
    for (let i = 0; i < 4; i++)
      await finishedTask(w, {
        estimate: 1_000_000,
        actual: 2_000_000,
        ledger: true,
        model: "claude-opus-5-5-fast",
      });
    const m = await EstimateModel.fromStore(w.store, { defaults });
    expect(m.stats()[0]).toMatchObject({ specialist: "coder", kind: "tier1", samples: 6 });
    const r = m.estimate({ specialist: "coder", risk_tier: 1, est_cost_usd_micro: 1_000_000 });
    expect(r.costRatio).toBeCloseTo(1, 5);
    // Folded once and skipped: a refresh neither counts nor re-reads them.
    expect(await m.refresh(w.store)).toBe(0);
    await finishedTask(w, { estimate: 1_000_000, actual: 2_000_000, model: "fake-opus-fast" });
    expect(await m.refresh(w.store)).toBe(0);
    expect(m.stats()[0]?.samples).toBe(6);
  });

  it("without a task estimate the cold-start figure is the estimate, so defaults get calibrated too", async () => {
    const w = await world();
    worlds.push(w);
    for (let i = 0; i < 6; i++)
      await finishedTask(w, {
        specialist: "researcher",
        riskTier: 2,
        estimate: 0,
        actual: 100_000,
        durationMs: 600_000,
      });
    const m = await EstimateModel.fromStore(w.store, { defaults });
    const r = m.estimate({ specialist: "researcher", risk_tier: 2 });
    // The calibrated start (USD 0.50 for research); actuals at USD 0.10 pull the ratio well
    // below 1.
    const start = STARTING_ESTIMATES_USD_MICRO.researcher as number;
    expect(r.basis).toBe("learned");
    expect(r.costRatio).toBeLessThan(0.5);
    expect(workOf(r)).toBe(Math.round(start * r.costRatio));
    expect(r.wallRatio).toBeLessThan(1);
  });

  it("a task with a run stopped at a budget is no sample, and its reviews are no part of its work's cost (cost)", async () => {
    const w = await world();
    worlds.push(w);
    for (let i = 0; i < 3; i++)
      await finishedTask(w, { estimate: 100_000, actual: 200_000, ledger: true });
    // Paused at its budget (the Run row budget-stop writes), continued, then done: what it spent
    // is a lower bound of what the work costs, never a full sample.
    const paused = await finishedTask(w, {
      estimate: 100_000,
      actual: 900_000,
      runs: 2,
      outcomes: ["paused", "completed"],
      ledger: true,
    });
    // Stopped at the hard line and cancelled afterwards.
    const stopped = await finishedTask(w, {
      estimate: 100_000,
      actual: 900_000,
      outcomes: ["budget_exceeded"],
      status: "cancelled",
      ledger: true,
    });
    // Reviewed twice by the critic for USD 0.50: the work cost USD 0.20, as its budget saw it.
    const reviewed = await finishedTask(w, {
      estimate: 100_000,
      actual: 200_000,
      ledger: true,
      reviewUsdMicro: 500_000,
    });
    // And without ledger rows (a subscription's runs): the work runs only, too.
    const unbooked = await finishedTask(w, {
      estimate: 100_000,
      actual: 200_000,
      reviewUsdMicro: 500_000,
    });
    const m = await EstimateModel.fromStore(w.store, { defaults });
    const sampled = m.recentSamples().map((s) => s.taskId);
    expect(sampled).not.toContain(paused.id);
    expect(sampled).not.toContain(stopped.id);
    expect(m.stats()[0]?.samples).toBe(5);
    const of = (id: string) => m.recentSamples().find((s) => s.taskId === id)?.actualUsdMicro;
    expect(of(reviewed.id)).toBe(200_000);
    expect(of(unbooked.id)).toBe(200_000);
    // Every sample says twice the estimate: the learned ratio is 2, not pulled up by the stops
    // or the reviews.
    expect(m.estimate({ specialist: "coder", risk_tier: 1 }).costRatio).toBeCloseTo(
      2 ** (5 / 6),
      3,
    );
    // Folded once and skipped: a refresh neither counts them nor reads them again.
    expect(await m.refresh(w.store)).toBe(0);
  });

  it("feeds the planner through EstimatePort and cutPlanToBudget", async () => {
    const w = await world();
    worlds.push(w);
    for (let i = 0; i < 20; i++) await finishedTask(w, { estimate: 1_000_000, actual: 3_000_000 });
    const port: EstimatePort = await EstimateModel.fromStore(w.store, { defaults });
    const capped = await finishedTask(w, { estimate: 1_000_000, actual: 0, status: "ready" });
    // A task's own budget (USD 2 here) caps its runs (U-042), so it is never planned above it
    // (live walk 2, phase C: the Start dialog counted $1.00 for a task with $0.80).
    expect(planEstimateUsdMicro(port, capped)).toBe(2_000_000);
    // Without a budget of its own, the learned figure is what the planner gets.
    const ready = await w.store.task.patch(capped.id, { budget_usd_micro: 0 });
    const learned = planEstimateUsdMicro(port, ready);
    expect(learned).toBeGreaterThan(2_000_000);
    const plan: SessionPlan = {
      items: [
        { taskId: ready.id, title: ready.title, specialist: "coder", estimateUsdMicro: learned },
        { taskId: "t2", title: "t2", specialist: "coder", estimateUsdMicro: learned },
      ],
      estimateUsdMicro: learned * 2,
      summary: "2 tasks",
    };
    const cut = cutPlanToBudget(plan, 4_000_000);
    expect(cut.items).toHaveLength(1);
    // W15-60 (w15-words): the count in words, never "item(s)".
    expect(cut.summary).toContain("(1 item cut to fit the budget)");
  });
});

// w8i-tests-carried, wave 8 (W8h-st5-ba7, never cut): a task put back to ready (Redo, Try again,
// Reopen) is no sample until it closes again, as the fold after a restart reads finished tasks
// only. Before, the live model kept its sample, and the Start dialog and the plan card read one
// figure until a restart and another after it (the composed cases are in
// real-daemon-start-check.test.ts).
describe("w8i-tests-carried, wave 8: a task that opens again is no sample until it closes again (W8h-st5-ba7)", () => {
  it("a refresh takes out the sample of a task Redo or Try again put back to ready, also once a later close moved the finish cursor past the overlap window, and equals the fold after a restart", async () => {
    const w = await world();
    worlds.push(w);
    const done = await finishedTask(w, { estimate: 100_000, actual: 300_000, ledger: true });
    const failed = await finishedTask(w, {
      estimate: 100_000,
      actual: 200_000,
      ledger: true,
      status: "failed",
    });
    await finishedTask(w, { estimate: 100_000, actual: 150_000, ledger: true });
    const live = await EstimateModel.fromStore(w.store, { defaults });
    expect(live.stats()[0]?.samples).toBe(3);
    const restarted = async () => EstimateModel.fromStore(w.store, { defaults });
    const query = { specialist: "coder", risk_tier: 1, est_cost_usd_micro: 100_000 };

    // Redo of the done task: the next refresh (a Start dialog, a plan card) takes it out.
    await w.clock.advance(60_000);
    await w.store.task.patch(done.id, { status: "ready" });
    expect(await live.refresh(w.store)).toBe(1);
    expect(live.stats()).toEqual((await restarted()).stats());
    expect(live.estimate(query)).toEqual((await restarted()).estimate(query));

    // Try again on the failed task, then a close half an hour later, learned live at its close
    // (the finish cursor moves past the Try again by more than the overlap window).
    await w.clock.advance(60_000);
    await w.store.task.patch(failed.id, { status: "ready" });
    await w.clock.advance(DEFAULT_FOLD_OVERLAP_MS * 2);
    const later = await finishedTask(w, { estimate: 100_000, actual: 120_000, ledger: true });
    await live.observeTaskRuns(w.store, later, w.clock.nowIso(), "completed");
    expect(live.stats()[0]?.samples).toBe(3);
    await live.refresh(w.store);
    expect(live.stats()[0]?.samples).toBe(2);
    expect(live.stats()).toEqual((await restarted()).stats());
    expect(live.estimate(query)).toEqual((await restarted()).estimate(query));

    // Closed again, each is one sample again, with its final rows.
    await w.clock.advance(60_000);
    await w.store.task.patch(done.id, { status: "done" });
    await w.store.task.patch(failed.id, { status: "done" });
    await live.refresh(w.store);
    expect(live.stats()[0]?.samples).toBe(4);
    expect(live.stats()).toEqual((await restarted()).stats());
    // A refresh with nothing new changes nothing.
    expect(await live.refresh(w.store)).toBe(0);
  });
});

describe("estimate model: bounded incremental refresh and live learning", () => {
  it("a refresh reads only the overlap window behind the cursor, and a task read again counts once", async () => {
    const w = await world();
    worlds.push(w);
    // Forty tasks a minute apart; the default window covers the last few of them only.
    for (let i = 0; i < 40; i++)
      await finishedTask(w, { estimate: 1_000_000, actual: 1_200_000, ledger: true });
    const windowTasks = Math.floor(DEFAULT_FOLD_OVERLAP_MS / 60_000) + 1;
    const m = await EstimateModel.fromStore(w.store, { defaults });
    expect(m.stats()[0]?.samples).toBe(40);
    // d1116-budget-all (BA-7): one sample per task, kept by its id (no remembered window).
    expect(m.toJSON().samples).toHaveLength(40);

    await finishedTask(w, { estimate: 1_000_000, actual: 1_200_000, ledger: true });
    const rows = vi.spyOn(w.store.task, "rows");
    const breakdown = vi.spyOn(w.store.costLedger, "breakdown");
    expect(await m.refresh(w.store)).toBe(1);
    expect(m.stats()[0]?.samples).toBe(41);
    // The store filtered: the query returned the window plus the new task, not all 41 rows.
    const read = (await rows.mock.results[0]?.value) as TaskRow[];
    expect(read.length).toBeLessThanOrEqual(windowTasks + 1);
    expect(read.length).toBeGreaterThanOrEqual(1);
    expect(rows.mock.calls[0]?.[0]).toContain('"updated_at" >= ?');
    // The ledger breakdown is bounded too: rows older than the fresh tasks are not read.
    expect(breakdown.mock.calls[0]?.[1]?.from).toBeTypeOf("string");
    // A second refresh reads the window again and changes nothing: each task counts once.
    expect(await m.refresh(w.store)).toBe(0);
    expect(m.stats()[0]?.samples).toBe(41);
    rows.mockRestore();
    breakdown.mockRestore();
  });

  it("live learning through observeTask matches the fold on restart; observing against the plan's corrected figure would not", async () => {
    const w = await world();
    worlds.push(w);
    const tasks: TaskRow[] = [];
    for (let i = 0; i < 40; i++)
      tasks.push(
        await finishedTask(w, { estimate: 1_000_000, actual: 2_000_000, durationMs: 600_000 }),
      );
    const restarted = await EstimateModel.fromStore(w.store, { defaults });
    const live = new EstimateModel({ defaults });
    for (const t of tasks)
      expect(live.observeTask(t, { usdMicro: 2_000_000, wallMs: 600_000, at: t.updated_at })).toBe(
        true,
      );
    expect(live.stats()).toEqual(restarted.stats());
    const query = { specialist: "coder", risk_tier: 1, est_cost_usd_micro: 1_000_000 };
    expect(live.estimate(query)).toEqual(restarted.estimate(query));
    expect(live.recentSamples()).toEqual(restarted.recentSamples());
    const truth = restarted.estimate(query).costRatio;
    expect(truth).toBeGreaterThan(1.8);

    // Feeding the planner's already-corrected figure back as the estimate measures the residual
    // after correction, so the ratio settles near the square root of the real overrun.
    const looped = new EstimateModel({ defaults });
    for (const t of tasks) {
      looped.observe({
        specialist: "coder",
        kind: "tier1",
        estimateUsdMicro: planEstimateUsdMicro(looped, t),
        actualUsdMicro: 2_000_000,
        estimateWallMs: 600_000,
        actualWallMs: 600_000,
        at: t.updated_at,
      });
    }
    expect(looped.estimate(query).costRatio).toBeLessThan(truth - 0.3);
  });

  // Review of 'cost': the live feed skipped only a call that itself paused, so a task raised or
  // continued after a budget stop was learned from until the next restart, whose fold left it
  // out. The live feed now reads the task's Run rows and leaves out what the fold leaves out.
  it("the live feed leaves out every task the fold leaves out: a budget stop before a raise, a fast-mode run, no finished work run (cost)", async () => {
    const w = await world();
    worlds.push(w);
    const plain = await finishedTask(w, { estimate: 100_000, actual: 200_000, ledger: true });
    // Stopped at its budget (hard or graceful), raised or continued, then done.
    const raised = await finishedTask(w, {
      estimate: 100_000,
      actual: 300_000,
      runs: 2,
      outcomes: ["budget_exceeded", "completed"],
      ledger: true,
    });
    const continued = await finishedTask(w, {
      estimate: 100_000,
      actual: 300_000,
      runs: 2,
      outcomes: ["paused", "completed"],
      ledger: true,
    });
    const fast = await finishedTask(w, {
      estimate: 100_000,
      actual: 400_000,
      model: "fake-opus-fast",
      ledger: true,
    });
    // A call that met a resting credential ran nothing: the task has no finished work run yet.
    const waited = await finishedTask(w, {
      estimate: 100_000,
      actual: 0,
      runs: 1,
      outcomes: ["running"],
      status: "ready",
    });
    // A run that ended before its first model call (a refused sandbox lease, a provider error on
    // the first request) spent nothing, and the person cancelled the task: a cost of 0 says
    // nothing about what the work costs (it read as a tenth of the estimate, the clamp).
    const spentNothing = await finishedTask(w, {
      estimate: 100_000,
      actual: 0,
      outcomes: ["error"],
      status: "cancelled",
      ledger: true,
    });
    // Reviewed for USD 0.50 and booked: the work's cost is what the task's budget saw.
    const reviewed = await finishedTask(w, {
      estimate: 100_000,
      actual: 300_000,
      ledger: true,
      reviewUsdMicro: 500_000,
      durationMs: 420_000,
    });
    // The critic accepts it two minutes after its run ended: the task row moves on, the run not.
    await w.clock.advance(120_000);
    await w.store.task.patch(reviewed.id, { reason: "Reviewed" });
    const live = new EstimateModel({ defaults });
    // The hook's moment is later still; a sample's time is when its work ended, in both feeds.
    await w.clock.advance(60_000);
    const feed = (t: TaskRow, outcome = "done") =>
      live.observeTaskRuns(w.store, t, w.clock.nowIso(), outcome);
    expect(await feed(plain)).toBe(true);
    // The finishing call of a raised or continued task: it did the rest of the work only.
    expect(await feed(raised)).toBe(false);
    expect(await feed(continued)).toBe(false);
    expect(await feed(fast)).toBe(false);
    expect(await feed(waited, "usage_limit")).toBe(false);
    // A call that itself stopped at a budget, before its Run row says so.
    const fresh = await finishedTask(w, { estimate: 100_000, actual: 50_000, status: "ready" });
    expect(await feed(fresh, "paused")).toBe(false);
    expect(await feed(fresh, "budget_exceeded")).toBe(false);
    // A retry a credential stopped before it spent anything: the try before it finished, but
    // this call is no measure of the task's cost (a sample of 0 would read as a tenth).
    expect(await feed(fresh, "usage_limit")).toBe(false);
    expect(await feed(spentNothing, "failed")).toBe(false);
    expect(await feed(reviewed)).toBe(true);
    expect(live.recentSamples().map((s) => s.taskId)).toEqual([plain.id, reviewed.id]);
    // The sample is the fold's, figure for figure: the work's cost (the ledger less the review)
    // and its runs' wall time, so a restart changes nothing the Performance screen shows.
    expect(live.recentSamples().find((s) => s.taskId === reviewed.id)).toMatchObject({
      actualUsdMicro: 300_000,
      actualWallMs: 420_000,
    });
    const restarted = await EstimateModel.fromStore(w.store, { defaults });
    expect(live.recentSamples()).toEqual(restarted.recentSamples());
    expect(live.stats()).toEqual(restarted.stats());
  });

  it("a task observed live is not folded again by a refresh inside the overlap window", async () => {
    const w = await world();
    worlds.push(w);
    for (let i = 0; i < 5; i++) await finishedTask(w, { estimate: 1_000_000, actual: 1_500_000 });
    const m = await EstimateModel.fromStore(w.store, { defaults });
    expect(m.stats()[0]?.samples).toBe(5);
    const t = await finishedTask(w, { estimate: 1_000_000, actual: 1_500_000 });
    expect(m.observeTask(t, { usdMicro: 1_500_000, wallMs: 300_000, at: w.clock.nowIso() })).toBe(
      true,
    );
    expect(m.stats()[0]?.samples).toBe(6);
    expect(await m.refresh(w.store)).toBe(0);
    expect(m.stats()[0]?.samples).toBe(6);
    // The sample derivation is the same one the fold uses.
    expect(m.sampleForTask(t, { usdMicro: 1, wallMs: 1, at: t.updated_at })).toMatchObject({
      specialist: "coder",
      kind: "tier1",
      estimateUsdMicro: 1_000_000,
      estimateWallMs: Math.round(45 * 60_000 * DEFAULT_COLD_START_TIMEOUT_SHARE),
      taskId: t.id,
    });
  });
});

describe("estimate accuracy view", () => {
  it("the overall error agrees with the rows: their sample-weighted mean, never beyond them (U-077)", () => {
    const m = new EstimateModel({ defaults });
    // Steady runs, then one far over its estimate: the row's error is its smoothed figure, and
    // a 40x overrun is clamped there; the overall said several hundred percent beside it.
    for (let i = 0; i < 6; i++) m.observe(sample({ i, actualUsdMicro: 1_000_000 }));
    m.observe(sample({ i: 6, actualUsdMicro: 40_000_000 }));
    for (let i = 7; i < 10; i++)
      m.observe(sample({ i, specialist: "researcher", kind: "tier2", actualUsdMicro: 1_100_000 }));
    const view = estimateAccuracyView(m, "2026-10-19T06:00:00.000Z");
    const rows = view.rows;
    expect(view.overall.samples).toBe(rows.reduce((a, r) => a + r.samples, 0));
    const weighted =
      rows.reduce((a, r) => a + r.mean_abs_error_pct * r.samples, 0) /
      rows.reduce((a, r) => a + r.samples, 0);
    expect(view.overall.mean_abs_error_pct).toBeCloseTo(weighted, 1);
    const errors = rows.map((r) => r.mean_abs_error_pct);
    expect(view.overall.mean_abs_error_pct).toBeLessThanOrEqual(Math.max(...errors));
    expect(view.overall.mean_abs_error_pct).toBeGreaterThanOrEqual(Math.min(...errors));
  });

  it("renders per-key rows, overall error, bias and the within-25% share, validating its schema", () => {
    const m = new EstimateModel({ defaults });
    for (let i = 0; i < 10; i++)
      m.observe(sample({ i, actualUsdMicro: 1_200_000, taskId: `t${i}` }));
    for (let i = 10; i < 14; i++)
      m.observe(sample({ i, specialist: "researcher", kind: "tier2", actualUsdMicro: 2_000_000 }));
    const view = estimateAccuracyView(m, "2026-10-19T06:00:00.000Z", { recentLimit: 5 });
    expect(EstimateAccuracyViewSchema.safeParse(view).success).toBe(true);
    expect(view.overall.samples).toBe(14);
    // 10 samples at +20%, 4 at +100%: mean |err| = (10*20 + 4*100) / 14.
    expect(view.overall.mean_abs_error_pct).toBe(
      Math.round(((10 * 20 + 4 * 100) / 14) * 100) / 100,
    );
    expect(view.overall.bias_pct).toBe(view.overall.mean_abs_error_pct);
    expect(view.overall.within_25_pct_share).toBe(Math.round((10 / 14) * 100) / 100);
    expect(view.rows.map((r) => [r.specialist, r.kind, r.samples])).toEqual([
      ["coder", "tier1", 10],
      ["researcher", "tier2", 4],
    ]);
    expect(view.rows[0]?.mean_abs_error_pct).toBe(20);
    expect(view.rows[0]?.confidence).toBeGreaterThan(view.rows[1]?.confidence ?? 1);
    expect(view.recent).toHaveLength(5);
    expect(view.recent[0]).toMatchObject({ specialist: "researcher", error_pct: 100 });
    const empty = estimateAccuracyView(new EstimateModel(), "2026-10-19T06:00:00.000Z");
    expect(EstimateAccuracyViewSchema.safeParse(empty).success).toBe(true);
    expect(empty.overall).toEqual({
      samples: 0,
      mean_abs_error_pct: 0,
      bias_pct: 0,
      within_25_pct_share: 0,
    });
  });
});

/**
 * w15-run, wave 15 (W15-19, live check 2's RUN-2): after Stop now the plan card and the Start
 * dialog gave different figures for the same task: the runner's task.finished hook fed the killed
 * call's partial cost to the learner (the live feed), the task went back to Ready, and a restart
 * moved the figure back (the fold takes finished tasks only). A killed run of a task that did not
 * finish is no sample; its cost counts once the task finishes, in both feeds.
 */
describe("w15-run, wave 15: a stopped run teaches the estimates nothing (W15-19)", () => {
  it("Stop now: no sample live, none after a restart; once the task finishes its sample holds the stopped run's cost, live and folded alike", async () => {
    const w = await world();
    worlds.push(w);
    const live = new EstimateModel({ defaults });
    const query = { specialist: "coder", risk_tier: 1, est_cost_usd_micro: 100_000 };
    const before = live.estimate(query);
    // Stopped during its first call: the run is killed, the task back to Ready.
    const stopped = await finishedTask(w, {
      estimate: 100_000,
      actual: 30_000,
      outcomes: ["killed"],
      status: "ready",
      ledger: true,
    });
    expect(await live.observeTaskRuns(w.store, stopped, w.clock.nowIso(), "killed")).toBe(false);
    expect(live.estimate(query)).toEqual(before);
    expect(live.recentSamples()).toEqual([]);
    // A restart changes no figure.
    const restarted = await EstimateModel.fromStore(w.store, { defaults });
    expect(restarted.estimate(query)).toEqual(live.estimate(query));
    // The task runs again and finishes: one sample, its cost the stopped run's and the last one's.
    await w.clock.advance(60_000);
    const again = await w.store.run.insert({
      task_id: stopped.id,
      session_id: w.session,
      specialist: "coder",
      model: "fake-sonnet",
      provider: "fake",
      effort: "medium",
      cost_usd_micro: 70_000,
      duration_ms: 200_000,
      outcome: "completed",
    });
    await w.store.costLedger.record({
      human_id: w.human,
      agent_id: w.agent,
      project_id: w.project,
      session_id: w.session,
      task_id: stopped.id,
      run_id: again.id,
      kind: "api",
      usd_micro: 70_000,
      model: "fake-sonnet",
    });
    const done = await w.store.task.patch(stopped.id, { status: "done" });
    expect(await live.observeTaskRuns(w.store, done, w.clock.nowIso(), "done")).toBe(true);
    expect(live.recentSamples().map((s) => [s.taskId, s.actualUsdMicro])).toEqual([
      [stopped.id, 100_000],
    ]);
    const folded = await EstimateModel.fromStore(w.store, { defaults });
    expect(folded.recentSamples()).toEqual(live.recentSamples());
    expect(folded.estimate(query)).toEqual(live.estimate(query));
  });

  it("a task cancelled after Stop now is no sample in either feed: what it spent is a lower bound", async () => {
    const w = await world();
    worlds.push(w);
    const live = new EstimateModel({ defaults });
    const cancelled = await finishedTask(w, {
      estimate: 100_000,
      actual: 30_000,
      outcomes: ["killed"],
      status: "cancelled",
      ledger: true,
    });
    expect(await live.observeTaskRuns(w.store, cancelled, w.clock.nowIso(), "done")).toBe(false);
    expect((await EstimateModel.fromStore(w.store, { defaults })).recentSamples()).toEqual([]);
  });
});

/**
 * w15-run, wave 15 (W15-18, live check 2's RUN-16): estimates knew only the specialist and the
 * tier, so "Write the Swiss pairing tool with tests" (four files and their tests, USD 0.21 of
 * work) was "about $0.03" like a one-line footer.
 */
describe("w15-run, wave 15: an estimate grows with the task's size (W15-18)", () => {
  const swiss = {
    specialist: "coder",
    risk_tier: 0,
    outcome:
      "A Node.js command line tool for the club's Swiss-system tournaments, in four files plus a README: src/elo.js (Elo ratings, K=20), src/swiss.js (pairs players by score then rating, no rematches, a bye for an odd count), test/elo.test.js and test/swiss.test.js (node:test, at least six cases each), and README.md with usage examples. Usage: node src/swiss.js players.json",
    acceptance_criteria: [
      "src/elo.js, src/swiss.js, test/elo.test.js and test/swiss.test.js exist",
      "node --test passes",
      "README.md shows how to run it with an example players.json",
    ],
  };
  const footer = {
    specialist: "coder",
    risk_tier: 0,
    outcome: "index.html ends with a footer: Chess club, Marktgasse 1, 3011 Bern",
    acceptance_criteria: [],
  };

  it("a task with no estimate of its own: the starting figure times its size, deterministic, within its bounds", () => {
    const m = new EstimateModel({ defaults });
    const big = m.estimate(swiss);
    const small = m.estimate(footer);
    expect(workOf(small)).toBe(STARTING_ESTIMATES_USD_MICRO.coder);
    expect(workOf(big)).toBeGreaterThanOrEqual(3 * workOf(small));
    expect(workOf(big)).toBeGreaterThanOrEqual(208_000 / 2);
    expect(workOf(big)).toBeLessThanOrEqual(208_000 * 2);
    // d1116-budget-all: its review grows with its size too.
    expect(big.reviewUsdMicro).toBe(Math.round(R1 * taskSizeFactor(swiss)));
    expect(small.reviewUsdMicro).toBe(R1);
    expect(new EstimateModel({ defaults }).estimate(swiss)).toEqual(big);
    // "A Node.js tool" names no file; a tester's tests are its starting figure's work.
    expect(taskSizeFactor({ outcome: "A Node.js tool that prints the date" })).toBe(1);
    expect(
      taskSizeFactor({ outcome: "test/a.test.js tests src/a.js", specialist: "tester" }),
    ).toBeLessThan(
      taskSizeFactor({ outcome: "test/a.test.js tests src/a.js", specialist: "coder" }),
    );
    const huge = {
      outcome: Array.from({ length: 30 }, (_, i) => `src/f${i}.js`).join(", "),
      acceptance_criteria: Array.from({ length: 20 }, (_, i) => `check ${i}`),
    };
    expect(taskSizeFactor(huge)).toBe(SIZE_FACTOR_MAX);
    // A task with its own estimate keeps it: the plan's figure already holds the size.
    expect(workOf(m.estimate({ ...swiss, est_cost_usd_micro: 90_000 }))).toBe(90_000);
  });

  it("a page that only names other files is priced as a page, not as the files (W7: a first plan read 3.9 times too high)", () => {
    const page = {
      outcome: "about.html says who cares for the shelf",
      acceptance_criteria: [
        "about.html links to index.html, books.html and how.html",
        "it uses style.css",
        "the menu is the same",
        "it reads well on a phone",
        "no link is broken",
      ],
    };
    expect(taskSizeFactor(page)).toBe(1.45);
    // The same page with tests to write is a larger task.
    expect(taskSizeFactor({ ...page, outcome: `${page.outcome}, with tests` })).toBe(3.2);
  });

  it("the plan's guess is kept in the band of the sized starting figure, and the task row it writes is priced the same", () => {
    const size = taskSizeFactor(swiss);
    const base = STARTING_ESTIMATES_USD_MICRO.coder ?? 0;
    // The planning model's low guess for a large task is lifted to the sized band's floor.
    const bounded = boundedPlanEstimate(30_000, "coder", size);
    expect(bounded).toBe(Math.round((base * size) / PLAN_ESTIMATE_BOUND));
    expect(boundedPlanEstimate(0, "coder", size)).toBe(Math.round(base * size));
    // Size 1 (a typical task) is the band it was.
    expect(boundedPlanEstimate(30_000, "coder", 1)).toBe(boundedPlanEstimate(30_000, "coder"));
    // The plan card and the Start dialog: the same figure for the row the plan writes.
    const m = new EstimateModel({ defaults });
    const row = {
      ...swiss,
      est_cost_usd_micro: bounded,
      budget_usd_micro: 0,
      actual_cost_usd_micro: 0,
    };
    // d1116-budget-all: the row's own estimate is its work; its review, priced by its size, comes
    // on top, the same figure wherever the row is priced.
    expect(planEstimateUsdMicro(m, row as unknown as TaskRow)).toBe(
      bounded + reviewPartUsdMicro(swiss),
    );
    expect(
      planEstimateUsdMicro(m, {
        ...row,
        outcome: "",
        acceptance_criteria: [],
      } as unknown as TaskRow),
    ).toBe(bounded + R1);
  });

  it("the learner learns per unit of size: a large task's sample does not lift a small task's figure", () => {
    const m = new EstimateModel({ defaults });
    const learned = m.observeTask(
      { id: "t-swiss", est_cost_usd_micro: 0, budget_usd_micro: 0, ...swiss },
      { usdMicro: 208_000, wallMs: 600_000, at: "2026-11-09T10:00:00.000Z" },
    );
    expect(learned).toBe(true);
    const [s] = m.recentSamples();
    expect(s?.estimateUsdMicro).toBe(
      Math.round((STARTING_ESTIMATES_USD_MICRO.coder ?? 0) * taskSizeFactor(swiss)),
    );
    // The footer's figure moves by the large task's ratio per unit of size, under x2.
    expect(workOf(m.estimate(footer))).toBeLessThan(2 * (STARTING_ESTIMATES_USD_MICRO.coder ?? 0));
  });
});

/**
 * d1109-oversize-start (OS-1, the owner's D4 of 2026-11-09): a task that resumes from the work
 * its paused runs kept is planned at what is left of its estimate, so a $6.00 task that kept
 * $4.00 of work reads "about $2.00 more" in the Start dialog and the plan, not the whole
 * $6.00 again. A task that starts over (a Redo from main, a review that sent it back, a Try
 * again after a failure) starts from nothing: the whole estimate is the honest figure for it.
 * Before, only a task's own budget lowered the figure (`withinTaskBudget`), and spend alone
 * cannot tell the two apart.
 */
describe("d1109-oversize-start, run C: a task that resumes from kept work is planned at what is left (OS-1)", () => {
  /** A ready task estimated at USD 6.00 with these runs, oldest first. */
  async function taskWithRuns(
    w: World,
    runs: { outcome: string; usd: number; specialist?: string }[],
    over: { budget?: number } = {},
  ): Promise<TaskRow> {
    await w.clock.advance(60_000);
    const spent = runs.reduce((s, r) => s + r.usd, 0);
    const task = await w.store.task.insert({
      project_id: w.project,
      title: `kept-${w.clock.now()}`,
      outcome: "the shop page lists the products",
      acceptance_criteria: ["shop.html exists"],
      risk_tier: 1,
      status: "ready",
      priority: 1,
      depends_on: [],
      budget_usd_micro: over.budget ?? 0,
      est_cost_usd_micro: 6_000_000,
      actual_cost_usd_micro: spent,
      specialist: "coder",
    });
    for (const r of runs) {
      await w.clock.advance(1_000);
      await w.store.run.insert({
        task_id: task.id,
        session_id: w.session,
        specialist: r.specialist ?? "coder",
        model: "fake-sonnet",
        provider: "fake",
        effort: "medium",
        cost_usd_micro: r.usd,
        duration_ms: 60_000,
        outcome: r.outcome,
      });
    }
    return w.store.task.mustGet(task.id);
  }
  const usd = (n: number) => Math.round(n * 1_000_000);
  // d1116-budget-all: the whole estimate holds the light review (USD 0.03) beside the work.
  const whole = usd(6) + R1;

  it("estimateLeftUsdMicro: the estimate less the kept work, a fifth of it once the kept work reached it", () => {
    expect(estimateLeftUsdMicro(usd(6), null)).toEqual({
      usdMicro: usd(6),
      estimatePassed: false,
    });
    expect(estimateLeftUsdMicro(usd(6), { usdMicro: usd(4) })).toEqual({
      usdMicro: usd(2),
      estimatePassed: false,
    });
    // The estimate was too low and what is left is not known: a fifth of it, said as passed.
    expect(estimateLeftUsdMicro(usd(6), { usdMicro: usd(6.5) })).toEqual({
      usdMicro: usd(1.2),
      estimatePassed: true,
    });
    expect(estimateLeftUsdMicro(usd(6), { usdMicro: usd(6) })).toEqual({
      usdMicro: usd(1.2),
      estimatePassed: true,
    });
  });

  it("the planner's figure over the task's Run rows: kept work only, never a start over", async () => {
    const w = await world();
    worlds.push(w);
    const port = new EstimateModel({ defaults });
    const figure = async (t: TaskRow) =>
      planEstimateUsdMicro(port, t, await keptWorkFor(w.store, t));
    // Its last run paused at a budget with USD 4.00 of work kept: USD 2.00 is left.
    expect(await figure(await taskWithRuns(w, [{ outcome: "paused", usd: usd(4) }]))).toBe(
      whole - usd(4),
    );
    // A hard stop at the session's budget keeps its work too ("budget_exceeded").
    expect(await figure(await taskWithRuns(w, [{ outcome: "budget_exceeded", usd: usd(4) }]))).toBe(
      whole - usd(4),
    );
    // Two pauses in a row: both runs' work is kept.
    expect(
      await figure(
        await taskWithRuns(w, [
          { outcome: "paused", usd: usd(2) },
          { outcome: "paused", usd: usd(1.5) },
        ]),
      ),
    ).toBe(whole - usd(3.5));
    // More kept than the estimate: a fifth of its work, and its review, which is still to come
    // (ADR 0132; before, a fifth of the whole: less than the review alone for a small task).
    const passed = await taskWithRuns(w, [{ outcome: "paused", usd: usd(6.5) }]);
    const review = whole - usd(6);
    expect(await figure(passed)).toBe(usd(6) * 0.2 + review);
    expect(estimateLeftUsdMicro(whole, await keptWorkFor(w.store, passed)).estimatePassed).toBe(
      true,
    );
    // A budget of its own still caps it (withinTaskBudget unchanged): USD 3.00 less 2.50 spent.
    expect(
      await figure(
        await taskWithRuns(w, [{ outcome: "paused", usd: usd(2.5) }], { budget: usd(3) }),
      ),
    ).toBe(usd(0.5));
    // F124 (ADR 0131): its kept work passed the estimate and the person gave it more: as much
    // again as it took so far, within what is left. Before, a fifth of the estimate that had
    // just proved too low.
    const more = (budget: number) =>
      taskWithRuns(w, [{ outcome: "paused", usd: usd(6.5) }], { budget: usd(budget) });
    expect(await figure(await more(20))).toBe(usd(6.5));
    expect(await figure(await more(9))).toBe(usd(2.5));
    // A task that spent USD 4.00 and was redone from main (its last run finished): it starts
    // over, so its whole estimate.
    expect(await figure(await taskWithRuns(w, [{ outcome: "completed", usd: usd(4) }]))).toBe(
      whole,
    );
    // One whose review sent it back (the critic's run after the work's): the whole estimate.
    expect(
      await figure(
        await taskWithRuns(w, [
          { outcome: "completed", usd: usd(4) },
          { outcome: "completed", usd: usd(0.2), specialist: "critic" },
        ]),
      ),
    ).toBe(whole);
    // A failed task sent to Try again: the whole estimate.
    expect(await figure(await taskWithRuns(w, [{ outcome: "error", usd: usd(4) }]))).toBe(whole);
    // It failed once (USD 0.80), was tried again and paused with USD 1.00 kept: only the runs
    // after its last start over count.
    expect(
      await figure(
        await taskWithRuns(w, [
          { outcome: "error", usd: usd(0.8) },
          { outcome: "paused", usd: usd(1) },
        ]),
      ),
    ).toBe(whole - usd(1));
    // No spend at all: today's figure.
    expect(await figure(await taskWithRuns(w, []))).toBe(whole);
    expect(await keptWorkFor(w.store, await taskWithRuns(w, []))).toBeNull();
  });

  it("the Start check and the session's planner price a task with kept work at what is left", async () => {
    const w = await world();
    worlds.push(w);
    const port = new EstimateModel({ defaults });
    const kept = await taskWithRuns(w, [{ outcome: "paused", usd: usd(4) }]);
    const over = await taskWithRuns(w, [{ outcome: "completed", usd: usd(4) }]);
    const check = await startCheck({ store: w.store, estimates: port }, w.project, usd(100));
    const priced = new Map(check.runnable.map((t) => [t.taskId, t.estimateUsdMicro]));
    expect(priced.get(kept.id)).toBe(whole - usd(4));
    expect(priced.get(over.id)).toBe(whole);
    // The session's planner: the same figure, through the runner's planner context.
    const plan = await new StaticPlanner(500_000, port).plan({
      brief: { generatedAt: w.clock.nowIso(), project: null },
      readyTasks: [kept, over],
      keptWork: (t: TaskRow) => keptWorkFor(w.store, t),
    } as never);
    expect(new Map(plan.items.map((i) => [i.taskId, i.estimateUsdMicro]))).toEqual(
      new Map([
        [kept.id, whole - usd(4)],
        [over.id, whole],
      ]),
    );
  });

  // The walk of 2026-12-23: a session of $0.05 was said to be enough, and its run stopped before
  // its first step.
  it("the Start check names a session budget no step fits, once, and the amount that is enough", async () => {
    const w = await world();
    worlds.push(w);
    const first = await taskWithRuns(w, []);
    const second = await taskWithRuns(w, []);
    for (const t of [first, second])
      await w.store.task.patch(t.id, { est_cost_usd_micro: usd(0.01), budget_usd_micro: 0 });
    const deps = {
      store: w.store,
      reviewCallUsdMicro: async () => ({ worstUsdMicro: usd(0.02) }),
      firstStepUsdMicro: async () => usd(0.06),
    };
    const check = await startCheck(deps, w.project, usd(0.05));
    expect(check.tooSmall?.map((t) => [t.taskId, t.of])).toEqual([[first.id, "session"]]);
    expect(tooSmallLine(check.tooSmall?.[0] as never)).toBe(
      // More than three steps and the review's call, with a fifth of the session kept for its end.
      `This session's budget of $0.05 is too small to start "${first.title}" with. It needs about $0.26.`,
    );
    expect((await startCheck(deps, w.project, usd(0.26))).tooSmall).toEqual([]);
    // The installed app, 2026-12-23 (ADR 0132): $0.06 (a work budget of $0.048) passed here at
    // a step of $0.0475, and the run, whose own figure was a little higher, stopped before it.
    const close = { ...deps, firstStepUsdMicro: async () => 47_500 };
    expect((await startCheck(close, w.project, usd(0.06))).tooSmall).toMatchObject([
      { taskId: first.id, of: "session" },
    ]);
    expect((await startCheck(close, w.project, usd(0.08))).tooSmall).toEqual([]);
    // A task's own budget counts what it spent before.
    await w.store.task.patch(first.id, {
      budget_usd_micro: usd(0.3),
      actual_cost_usd_micro: usd(0.26),
    });
    const own = (await startCheck(deps, w.project, usd(5))).tooSmall ?? [];
    expect(own.map(tooSmallLine)).toEqual([
      `"${first.title}": what is left of its budget of $0.30 is too small to go on with. It needs about $0.47 in all.`,
    ]);
    // With the review's part, which such a budget keeps out of the run (the review of 2026-12-23):
    // $0.10 left would hold a step of $0.06, but the run may spend $0.05 of it.
    await w.store.task.patch(first.id, { actual_cost_usd_micro: usd(0.2) });
    expect((await startCheck(deps, w.project, usd(5))).tooSmall).toEqual([]);
    const kept = { ...deps, reviewPartUsdMicro: () => usd(0.03) };
    expect((await startCheck(kept, w.project, usd(5))).tooSmall).toMatchObject([
      { taskId: first.id, of: "task", needsUsdMicro: usd(0.44) },
    ]);
  });
});

/**
 * d1116-budget-all, run C (BA-6, BA-7; the owner's answer of 2026-11-16: "yes it should count
 * critics reviews, and fixes."): an estimate is what the task should cost in all, its work and
 * its review (the fixes are work runs, so the learned work ratio holds them), and the model keeps
 * one sample per task, so a task that closes twice counts once, live as after a restart.
 */
describe("d1116-budget-all", () => {
  it("BA-6: the estimate is the work part plus the review part of its review tier", () => {
    const m = new EstimateModel({ defaults });
    expect(m.estimate({ specialist: "coder", risk_tier: 1 })).toMatchObject({
      usdMicro: 70_000,
      reviewUsdMicro: 30_000,
    });
    expect(m.estimate({ specialist: "coder", risk_tier: 2 }).usdMicro).toBe(130_000);
    expect(m.estimate({ specialist: "coder", risk_tier: 3 }).usdMicro).toBe(340_000);
    // A tier 0 task gets the light review (no task closes on the specialist's own word).
    expect(m.estimate({ specialist: "coder", risk_tier: 0 }).reviewUsdMicro).toBe(30_000);
    // The registry's floor raises the review: a deploy at risk tier 1 gets the full review.
    const floored = new EstimateModel({
      defaults,
      reviewFloor: (name) => (name === "ops-deploy" ? 2 : undefined),
    });
    expect(floored.estimate({ specialist: "ops-deploy", risk_tier: 1 })).toMatchObject({
      usdMicro: 40_000 + 90_000,
      reviewUsdMicro: 90_000,
    });
    expect(reviewPartUsdMicro({ specialist: "ops-deploy", risk_tier: 1 }, 2)).toBe(90_000);
    // A task with its own estimate (the work part) and size 1.
    expect(
      m.estimate({ specialist: "coder", risk_tier: 1, est_cost_usd_micro: 250_000 }).usdMicro,
    ).toBe(280_000);
    // The older cold start without review starts: no review part; a task for the person: none.
    const old = new EstimateModel({ defaults, startingEstimates: null });
    expect(old.estimate({ specialist: "coder", risk_tier: 1 }).reviewUsdMicro).toBe(0);
    expect(reviewPartUsdMicro({ specialist: "person", risk_tier: 1 })).toBe(0);
    // withinTaskBudget caps the whole at what is left of the task's budget.
    const row = {
      specialist: "coder",
      risk_tier: 1,
      est_cost_usd_micro: 0,
      budget_usd_micro: 100_000,
      actual_cost_usd_micro: 40_000,
      outcome: "",
      acceptance_criteria: [],
    } as unknown as TaskRow;
    expect(planEstimateUsdMicro(m, row)).toBe(60_000);
    expect(planEstimateUsdMicro(m, { ...row, budget_usd_micro: 0 })).toBe(70_000);
  });

  it("BA-6: the learner learns the review part per key as it learns the work", () => {
    const m = new EstimateModel({ defaults });
    for (let i = 0; i < 3; i++)
      m.observe({
        specialist: "coder",
        kind: "tier1",
        estimateUsdMicro: 40_000,
        actualUsdMicro: 40_000,
        estimateWallMs: 600_000,
        actualWallMs: 600_000,
        at: new Date(Date.UTC(2026, 10, 16, 9, i)).toISOString(),
        taskId: `t${i}`,
        reviewEstimateUsdMicro: 30_000,
        reviewActualUsdMicro: 60_000,
      });
    const r = m.estimate({ specialist: "coder", risk_tier: 1 });
    expect(r.costRatio).toBe(1);
    // Three samples at twice the start, shrunk by one pseudo-sample: 2^(3/4).
    expect(r.reviewRatio).toBeCloseTo(2 ** 0.75, 3);
    expect(r.reviewUsdMicro).toBe(Math.round(30_000 * (r.reviewRatio as number)));
    expect(r.usdMicro).toBe(40_000 + (r.reviewUsdMicro as number));
  });

  it("BA-7: one sample per task: a task that closes again replaces its sample, and the replay does not depend on the order the samples came in", () => {
    const at = (min: number) => new Date(Date.UTC(2026, 10, 16, 9, min)).toISOString();
    const s = (taskId: string, min: number, actual: number, review = 0): EstimateSample => ({
      specialist: "coder",
      kind: "tier1",
      estimateUsdMicro: 40_000,
      actualUsdMicro: actual,
      estimateWallMs: 600_000,
      actualWallMs: 600_000,
      at: at(min),
      taskId,
      ...(review ? { reviewEstimateUsdMicro: 30_000, reviewActualUsdMicro: review } : {}),
    });
    const live = new EstimateModel({ defaults });
    live.observe(s("a", 1, 80_000, 30_000));
    live.observe(s("b", 2, 40_000, 15_000));
    // "a" was redone and closed again: its final rows replace its first sample.
    live.observe(s("a", 3, 120_000, 60_000));
    expect(live.stats()[0]?.samples).toBe(2);
    // The fold after a restart meets the final samples in another order: the same state.
    const folded = new EstimateModel({ defaults });
    folded.observe(s("a", 3, 120_000, 60_000));
    folded.observe(s("b", 2, 40_000, 15_000));
    expect(folded.estimate({ specialist: "coder", risk_tier: 1 })).toEqual(
      live.estimate({ specialist: "coder", risk_tier: 1 }),
    );
    expect(folded.stats()).toEqual(live.stats());
    // A snapshot replays the same samples.
    const copy = EstimateModel.fromJSON(JSON.parse(JSON.stringify(live.toJSON())), { defaults });
    expect(copy.estimate({ specialist: "coder", risk_tier: 1 })).toEqual(
      live.estimate({ specialist: "coder", risk_tier: 1 }),
    );
  });
});
