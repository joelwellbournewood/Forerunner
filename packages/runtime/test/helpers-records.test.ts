import { triedTimes } from "@forerunner/critic";
import { SimulatedClock } from "@forerunner/platform";
import { openStore, type RunRow, type StateStore, type TaskRow } from "@forerunner/state";
import { afterEach, describe, expect, it } from "vitest";
import { loadTaskDisplayContext, runKind, taskHeldWork } from "../src/daemon/task-display.ts";
import { taskDisplay } from "../src/daemon/task-words.ts";
import { taskRunFacts } from "../src/daemon/views.ts";
import { endDeadSession } from "../src/session/recovery.ts";
import { latestWorkRun } from "../src/session/review-pending.ts";
import { earlierKeptRuns, lastWorkSpecialist } from "../src/session/runner.ts";

/**
 * helpers-core (HL-9, ADR 0125): a helper's Run row (`parent_run_id` = the run that asked it,
 * specialist `<parent>-helper`, written after its parent's row) is none of its task's work runs.
 * Each reader of "the task's runs" is held here on one store where the helper's row is the
 * newest and its outcome the one that would mislead: the attempt counts, the last specialist,
 * the earlier pauses, the drawer's kind, the held work a Cancel sets aside, the Tasks row's
 * "working on it", the cost view's tries and accepted runs, and the crash sweep that closes a
 * running row. The money (the task's figure holds the helper's spend once) is held through the
 * real daemon (`apps/ui/test/real-daemon-helpers.test.ts`, `moneyAddsUp`).
 */
const stores: StateStore[] = [];
afterEach(async () => {
  for (const s of stores.splice(0)) await s.close().catch(() => undefined);
});

async function world() {
  const clock = new SimulatedClock("2026-12-07T09:00:00Z");
  const store = await openStore({ url: "sqlite::memory:", clock });
  stores.push(store);
  const human = await store.human.insert({
    name: "J",
    email: "j@example.test",
    timezone: "Europe/Zurich",
    notify_prefs: {},
    default_autonomy: 2,
    monthly_cap_usd_micro: 150_000_000,
    locale: "en",
  });
  const agent = await store.agent.insert({
    name: "Alice",
    owner_human_id: human.id,
    model_config: {},
    memory_location: "local",
    status: "active",
    kind: "principal",
  });
  const project = await store.project.insert({
    name: "Sums",
    goal: "A sum module with tests",
    stage: "build",
    status: "active",
    budget_usd_micro: 50_000_000,
    autonomy_level: 2,
  });
  const task = await store.task.insert({
    project_id: project.id,
    title: "Draft tests for src/sum.js",
    outcome: "src/sum.js has tests",
    acceptance_criteria: ["the tests pass"],
    risk_tier: 1,
    status: "ready",
    priority: 5,
  });
  const session = await store.session.insert({
    agent_id: agent.id,
    project_id: project.id,
    trigger: "manual",
    plan: {},
    budget_cap_usd_micro: 5_000_000,
    step_cap: 200,
    spent_usd_micro: 0,
    steps: 0,
    status: "running",
    summary: "",
    handoff: {},
    runner: "pc",
  });
  const run = async (
    specialist: string,
    outcome: string,
    more: Partial<RunRow> = {},
  ): Promise<RunRow> => {
    const row = await store.run.insert({
      task_id: task.id,
      session_id: session.id,
      specialist,
      model: "claude-sonnet",
      provider: "fake",
      effort: "medium",
      prompt_version: "v1",
      billing_source_id: null,
      outcome,
      cost_usd_micro: 100_000,
      ...more,
    } as never);
    // Each row a minute after the one before, as a run and the helper it asks are written.
    await clock.advance(60_000);
    return row;
  };
  return { clock, store, human, agent, project, task, session, run };
}

/** The coder's run that asked a helper, its helper's row after it (the newest of the task). */
async function coderWithHelper(
  w: Awaited<ReturnType<typeof world>>,
  parentOutcome: string,
  helperOutcome: string,
) {
  const parent = await w.run("coder", parentOutcome, {
    artifacts: [{ handoff: { stopped: "Two tests written", leftToDo: ["the edge cases"] } }],
  } as Partial<RunRow>);
  const helper = await w.run("coder-helper", helperOutcome, {
    id: `${parent.id}-h1`,
    parent_run_id: parent.id,
    depth: parent.depth + 1,
    cost_usd_micro: 40_000,
    effort: "low",
  } as Partial<RunRow>);
  return { parent, helper };
}

describe("a helper's Run row is not a work run of its task (helpers-core HL-9)", () => {
  it("the attempt count, the latest work run, the last specialist and the earlier pauses read the coder's run, never its helper's", async () => {
    const w = await world();
    // The helper ran out of its budget: an outcome a pause reader would keep as work.
    const { parent, helper } = await coderWithHelper(w, "paused", "budget_exceeded");
    const rows = await w.store.run.forTask(w.task.id);
    expect(rows.map((r) => r.id).sort()).toEqual([parent.id, helper.id].sort());
    // A retry card's "failed N times": one try, not two.
    expect(await triedTimes(w.store, w.task.id, 0)).toBe(1);
    expect((await latestWorkRun(w.store, w.task.id))?.id).toBe(parent.id);
    // A hand-over says "from the coder", never "from the coder-helper".
    expect(await lastWorkSpecialist(w.store, w.task.id)).toBe("coder");
    // The progress check after a pause compares with the coder's own earlier pause.
    expect(earlierKeptRuns(rows, undefined).map((r) => r.id)).toEqual([parent.id]);
    expect(earlierKeptRuns(rows, parent.id)).toEqual([]);
  });

  it("the drawer names each row's kind: the coder's run is work, its helper's is a helper, the critic's a review", async () => {
    const w = await world();
    const { parent, helper } = await coderWithHelper(w, "completed", "killed");
    const review = await w.run("critic", "completed");
    expect([parent, helper, review].map((r) => runKind(r))).toEqual(["work", "helper", "review"]);
  });

  it("a paused task holds the coder's kept work for a Cancel to set aside, whatever its helper's row says", async () => {
    const w = await world();
    const { parent } = await coderWithHelper(w, "paused", "completed");
    // The coder's run wrote a file (its session's `task.files` after it).
    await w.store.event.append(w.session.id, "task.files", {
      taskId: w.task.id,
      files: ["test/sum.test.js"],
    } as never);
    const ready = (await w.store.task.mustGet(w.task.id)) as TaskRow;
    expect(ready.status).toBe("ready");
    expect(parent.outcome).toBe("paused");
    expect(await taskHeldWork(w.store, ready)).toBe(true);
  });

  it("a running task's row says the coder is working on it, from when the coder's run began, while its helper runs and after it ended", async () => {
    const w = await world();
    let task = await w.store.task.mustGet(w.task.id);
    const claim = await w.store.task.claim(task.id, w.agent.id, 60 * 60_000);
    if (!claim.ok) throw new Error("claim failed");
    task = await w.store.task.transition(task.id, claim.task.version, "in_progress", "started", {
      agentId: w.agent.id,
    });
    const parent = await w.run("coder", "running");
    const helper = await w.run("coder-helper", "running", {
      id: `${parent.id}-h1`,
      parent_run_id: parent.id,
      depth: parent.depth + 1,
    } as Partial<RunRow>);
    const row = async () => {
      const t = await w.store.task.mustGet(w.task.id);
      const ctx = await loadTaskDisplayContext(w.store, [t], true);
      const d = taskDisplay(t, ctx);
      return { detail: d.detail, since: (d as { since?: string | null }).since ?? null };
    };
    expect(await row()).toEqual({
      detail: "The coder is working on it.",
      since: parent.created_at,
    });
    await w.store.run.patch(helper.id, { outcome: "completed" });
    expect(await row()).toEqual({
      detail: "The coder is working on it.",
      since: parent.created_at,
    });
  });

  it("the cost view counts the coder's run as the task's one try and the one the critic accepted; its helper is neither", async () => {
    const w = await world();
    const { parent, helper } = await coderWithHelper(w, "paused", "completed");
    const after = await w.run("coder", "completed");
    await w.store.review.insert({
      task_id: w.task.id,
      critic_model: "fake-opus",
      tier: 1,
      grade: 90,
      confidence: 0.9,
      verdict: "accept",
      evidence: [],
      summary: "Good.",
      author_agent: w.agent.id,
    });
    const facts = await taskRunFacts(w.store, [w.task.id]);
    // The paused coder run was continued by the coder's next run, not by its helper.
    expect([...facts.continued]).toEqual([parent.id]);
    expect([...facts.accepted]).toEqual([after.id]);
    expect(facts.byTask.get(w.task.id)).toEqual({ runs: 2, tries: 1, accepted: 1, waiting: 0 });
    expect(facts.counted.has(helper.id)).toBe(false);
  });

  it("a run a crash or a limit cut and the next run finished is one accepted try, not one that failed (W7)", async () => {
    for (const cut of ["killed", "budget_exceeded", "usage_limit"]) {
      const w = await world();
      await w.run("coder", cut);
      expect((await taskRunFacts(w.store, [w.task.id])).byTask.get(w.task.id)).toEqual({
        runs: 1,
        tries: 0,
        accepted: 0,
        waiting: 1,
      });
      await w.run("coder", "completed");
      await w.store.review.insert({
        task_id: w.task.id,
        critic_model: "fake-opus",
        tier: 1,
        grade: 90,
        confidence: 0.9,
        verdict: "accept",
        evidence: [],
        summary: "Good.",
        author_agent: w.agent.id,
      });
      expect((await taskRunFacts(w.store, [w.task.id])).byTask.get(w.task.id)).toEqual({
        runs: 2,
        tries: 1,
        accepted: 1,
        waiting: 0,
      });
    }
  });

  it("crash recovery's run sweep closes a running helper row like any other, and the task's figure keeps what it spent", async () => {
    const w = await world();
    let task = await w.store.task.mustGet(w.task.id);
    const claim = await w.store.task.claim(task.id, w.agent.id, 60 * 60_000);
    if (!claim.ok) throw new Error("claim failed");
    task = await w.store.task.transition(task.id, claim.task.version, "in_progress", "started", {
      agentId: w.agent.id,
    });
    const parent = await w.run("coder", "running");
    const helper = await w.run("coder-helper", "running", {
      id: `${parent.id}-h1`,
      parent_run_id: parent.id,
      depth: parent.depth + 1,
      cost_usd_micro: 40_000,
    } as Partial<RunRow>);
    await w.store.task.addCost(w.task.id, 140_000);
    const session = await w.store.session.mustGet(w.session.id);
    await endDeadSession({ store: w.store, clock: w.clock }, session, {
      stopReason: "interrupted",
      taskReason: "Forerunner closed while it ran",
    });
    const rows = await w.store.run.forSession(w.session.id);
    expect(
      rows.map((r) => [r.id, r.outcome]).sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
    ).toEqual(
      [
        [parent.id, "killed"],
        [helper.id, "killed"],
      ].sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
    );
    const after = await w.store.task.mustGet(w.task.id);
    expect(after.status).toBe("ready");
    expect(after.actual_cost_usd_micro).toBe(140_000);
  });
});
