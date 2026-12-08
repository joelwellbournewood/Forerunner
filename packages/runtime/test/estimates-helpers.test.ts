import { SimulatedClock } from "@forerunner/platform";
import { openStore, type StateStore, type TaskRow } from "@forerunner/state";
import { afterEach, describe, expect, it } from "vitest";
import {
  EstimateModel,
  emptyRunTally,
  isNoSample,
  keptWorkOf,
  type SampleRunInput,
  type SpecialistDefaults,
  tallyRun,
  workCostOf,
} from "../src/estimates/model.ts";
import { helpersPlanLine, helpersSwitchedOn, specialistsInOrder } from "../src/helpers/words.ts";

/**
 * helpers-core (HL-8, ADR 0125): a helper's Run row (one with a parent run) is part of its task's
 * work cost and nothing else. Before, `tallyRun` counted it as a work run of its own: its wall
 * time (which overlaps its parent's) was added, it counted as a finished run, and its own cap
 * stop (how a helper normally ends) made the whole task no sample, so the estimate never learned
 * what helpers cost. `keptWorkOf` read a helper created after its paused parent as the task's
 * latest work run.
 */

const REGISTRY: Record<string, SpecialistDefaults> = {
  coder: { maxBudgetUsd: 3, timeoutMinutes: 45 },
};
const defaults = (name: string) => REGISTRY[name];

const parentRow = (over: Partial<SampleRunInput> = {}): SampleRunInput => ({
  specialist: "coder",
  model: "claude-sonnet-5-5",
  outcome: "completed",
  cost_usd_micro: 400_000,
  duration_ms: 10 * 60_000,
  updated_at: "2026-12-01T09:10:00.000Z",
  parent_run_id: null,
  ...over,
});
const helperRow = (over: Partial<SampleRunInput> = {}): SampleRunInput => ({
  specialist: "coder-helper",
  model: "claude-haiku-5-5",
  // Stopped at its own cap: how a helper normally ends.
  outcome: "budget_exceeded",
  cost_usd_micro: 100_000,
  duration_ms: 4 * 60_000,
  updated_at: "2026-12-01T09:06:00.000Z",
  parent_run_id: "run-parent",
  ...over,
});

describe("helpers-core (HL-8): a helper's run folds into its task's work cost, never as work of its own", () => {
  it("a parent (USD 0.40, 10 min) with a helper (USD 0.10, 4 min, stopped at its cap): work 0.50, wall 10 min, one finished run, a sample", () => {
    const t = tallyRun(tallyRun(emptyRunTally(), parentRow()), helperRow());
    expect(t.cost).toBe(500_000);
    expect(t.helpers).toBe(100_000);
    expect(t.wall).toBe(10 * 60_000);
    expect(t.finished).toBe(1);
    expect(t.completed).toBe(1);
    expect(t.budgetStop).toBe(false);
    expect(isNoSample(t)).toBe(false);
    // Without ledger rows (a subscription's runs) and with them (the ledger holds the helper's
    // rows, booked to the task): the same work cost.
    expect(workCostOf(t, undefined)).toBe(500_000);
    expect(workCostOf(t, 500_000)).toBe(500_000);
  });

  it("a helper that was killed (its parent stopped) or ran alone never makes the task a sample or no sample", () => {
    const killed = tallyRun(
      tallyRun(emptyRunTally(), parentRow()),
      helperRow({ outcome: "killed" }),
    );
    expect(killed.killed).toBe(false);
    expect(isNoSample(killed)).toBe(false);
    // Only a helper row (its parent's row not finished): no finished work run, no sample.
    const alone = tallyRun(emptyRunTally(), helperRow({ outcome: "completed" }));
    expect(alone.finished).toBe(0);
    expect(isNoSample(alone)).toBe(true);
    // The parent's own budget stop still makes it no sample.
    const parentStopped = tallyRun(
      tallyRun(emptyRunTally(), parentRow({ outcome: "budget_exceeded" })),
      helperRow({ outcome: "completed" }),
    );
    expect(isNoSample(parentStopped)).toBe(true);
  });

  it("kept work: a helper never decides whether the latest work run paused, and a paused run's helpers are work it kept", () => {
    // The parent paused at its budget at 09:10; its helper was created after it started and
    // ended completed. Before, the helper sorted first and nothing was kept.
    const rows = [
      {
        id: "run-parent",
        specialist: "coder",
        outcome: "paused",
        cost_usd_micro: 400_000,
        created_at: "2026-12-01T09:00:00.000Z",
        parent_run_id: null,
      },
      {
        id: "run-parent-h1",
        specialist: "coder-helper",
        outcome: "completed",
        cost_usd_micro: 100_000,
        created_at: "2026-12-01T09:02:00.000Z",
        parent_run_id: "run-parent",
      },
    ];
    expect(keptWorkOf(rows)).toEqual({ usdMicro: 500_000 });
    // The parent completed; its helper stopped at its own cap: nothing is kept (before, the
    // helper's cap stop read as kept work and the next run was priced at what was left).
    expect(
      keptWorkOf([
        { ...rows[0], outcome: "completed" } as (typeof rows)[number],
        { ...rows[1], outcome: "budget_exceeded" } as (typeof rows)[number],
      ]),
    ).toBeNull();
  });
});

interface World {
  store: StateStore;
  clock: SimulatedClock;
  human: string;
  agent: string;
  project: string;
  session: string;
}

async function world(): Promise<World> {
  const clock = new SimulatedClock("2026-12-01T07:00:00Z");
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

/** A done coder task: its parent run (USD 0.40, 10 min) and, when given, one helper's run. */
async function taskWithHelper(
  w: World,
  helper: { usd: number; outcome: string } | null,
): Promise<TaskRow> {
  await w.clock.advance(60_000);
  const task = await w.store.task.insert({
    project_id: w.project,
    title: `t-${w.clock.now()}`,
    outcome: "done",
    acceptance_criteria: ["works"],
    risk_tier: 1,
    status: "done",
    priority: 1,
    depends_on: [],
    budget_usd_micro: 2_000_000,
    est_cost_usd_micro: 400_000,
    actual_cost_usd_micro: 400_000 + (helper?.usd ?? 0),
    specialist: "coder",
  });
  const parent = await w.store.run.insert({
    task_id: task.id,
    session_id: w.session,
    specialist: "coder",
    model: "claude-sonnet-5-5",
    provider: "fake",
    effort: "medium",
    cost_usd_micro: 400_000,
    duration_ms: 10 * 60_000,
    outcome: "completed",
  });
  const book = (runId: string, usd: number, model: string) =>
    w.store.costLedger.record({
      human_id: w.human,
      agent_id: w.agent,
      project_id: w.project,
      session_id: w.session,
      task_id: task.id,
      run_id: runId,
      kind: "api",
      usd_micro: usd,
      model,
    });
  await book(parent.id, 400_000, "claude-sonnet-5-5");
  if (helper) {
    const h = await w.store.run.insert({
      task_id: task.id,
      session_id: w.session,
      specialist: "coder-helper",
      model: "claude-haiku-5-5",
      provider: "fake",
      effort: "medium",
      cost_usd_micro: helper.usd,
      duration_ms: 4 * 60_000,
      outcome: helper.outcome as never,
      depth: 2,
      parent_run_id: parent.id,
    });
    await book(h.id, helper.usd, "claude-haiku-5-5");
  }
  return w.store.task.mustGet(task.id);
}

let worlds: World[] = [];
afterEach(async () => {
  for (const w of worlds) await w.store.close();
  worlds = [];
});

describe("helpers-core (HL-8): the learned figure holds what helpers cost, and the share is kept beside the ratio", () => {
  it("the fold after a restart and the live feed take the task with a capped helper as one sample of USD 0.50 with a helper share of 0.20", async () => {
    const w = await world();
    worlds.push(w);
    const t = await taskWithHelper(w, { usd: 100_000, outcome: "budget_exceeded" });
    const folded = await EstimateModel.fromStore(w.store, { defaults });
    const sample = folded.recentSamples().find((s) => s.taskId === t.id);
    expect(sample?.actualUsdMicro).toBe(500_000);
    expect(sample?.actualWallMs).toBe(10 * 60_000);
    expect(sample?.helperUsdMicro).toBe(100_000);
    expect(folded.helperShare("coder")).toBeCloseTo(0.2, 6);
    // The learned figure holds the helper: the ratio is 0.50 / 0.40 (shrunk by one sample).
    expect(folded.stats()[0]?.costRatio).toBeCloseTo((500_000 / 400_000) ** 0.5, 3);
    const live = new EstimateModel({ defaults });
    expect(await live.observeTaskRuns(w.store, t, t.updated_at)).toBe(true);
    expect(live.recentSamples()).toEqual(folded.recentSamples());
    expect(live.helperShare("coder")).toBeCloseTo(0.2, 6);
  });

  it("before samples there is no share; a specialist that never used a helper has a share of 0; the share is over its newest samples", async () => {
    const w = await world();
    worlds.push(w);
    const empty = await EstimateModel.fromStore(w.store, { defaults });
    expect(empty.helperShare("coder")).toBeNull();
    await taskWithHelper(w, null);
    const none = await EstimateModel.fromStore(w.store, { defaults });
    expect(none.helperShare("coder")).toBe(0);
    // One without (0.40) and one with a helper (0.40 + 0.20): 0.20 over 1.00.
    await taskWithHelper(w, { usd: 200_000, outcome: "completed" });
    const both = await EstimateModel.fromStore(w.store, { defaults });
    expect(both.helperShare("coder")).toBeCloseTo(0.2, 6);
    expect(both.helperShare("writer")).toBeNull();
  });
});

describe("helpers-core (HL-8): the Start dialog's and the plan card's sentence", () => {
  it("says what a helper is paid from, with the share once a sample shows helpers", () => {
    expect(helpersPlanLine("coder", 0.12)).toBe(
      "The coder may use helpers, paid from each task's budget; so far about 12% of its spend went to them.",
    );
    expect(helpersPlanLine("coder", null)).toBe(
      "The coder may use helpers, paid from each task's budget.",
    );
    expect(helpersPlanLine("coder", 0.004)).toBe(
      "The coder may use helpers, paid from each task's budget.",
    );
    expect(helpersPlanLine("writer-marketing", 0.2)).toBe(
      "The writer may use helpers, paid from each task's budget; so far about 20% of its spend went to them.",
    );
  });

  it("fixup2 of helpers-visible: the figure is money, the helpers' part of what the specialist's work cost with them included, never a share of the work", async () => {
    const w = await world();
    worlds.push(w);
    // The coder's own run spent USD 0.40 and its helper USD 0.10: its work cost USD 0.50.
    const t = await taskWithHelper(w, { usd: 100_000, outcome: "completed" });
    const model = await EstimateModel.fromStore(w.store, { defaults });
    const sample = model.recentSamples().find((s) => s.taskId === t.id);
    // The sample's actual already holds the helper (it is the work's whole cost) ...
    expect(sample?.actualUsdMicro).toBe(500_000);
    expect(sample?.helperUsdMicro).toBe(100_000);
    // ... so the figure is 0.10 / 0.50 = 20% of its spend, not 0.10 / 0.40 = 25%.
    const line = helpersPlanLine("coder", model.helperShare("coder"));
    expect(line).toBe(
      "The coder may use helpers, paid from each task's budget; so far about 20% of its spend went to them.",
    );
    expect(line).not.toMatch(/of its work|25%/);
  });

  it("names each specialist once, in plan order; the switch reads the agent's model settings", () => {
    expect(specialistsInOrder(["coder", null, "writer", "coder", undefined])).toEqual([
      "coder",
      "writer",
    ]);
    expect(helpersSwitchedOn({}, "coder")).toBe(true);
    expect(helpersSwitchedOn({ helpers: false }, "coder")).toBe(false);
    expect(helpersSwitchedOn({ helpers: { coder: false } }, "coder")).toBe(false);
    expect(helpersSwitchedOn({ helpers: { coder: false } }, "researcher")).toBe(true);
    // helpers-visible (HL-13): the switch as Settings writes it.
    expect(helpersSwitchedOn({ helpers: { coder: { enabled: false } } }, "coder")).toBe(false);
    expect(helpersSwitchedOn({ helpers: { coder: { enabled: true } } }, "coder")).toBe(true);
    // helpers-visible (HL-22): a specialist whose helpers were not measured is off, whatever is set.
    expect(helpersSwitchedOn({}, "writer-marketing")).toBe(false);
    expect(helpersSwitchedOn({ helpers: { tester: { enabled: true } } }, "tester")).toBe(false);
  });
});
