import { SimulatedClock } from "@forerunner/platform";
import { openStore } from "@forerunner/state";
import { describe, expect, it } from "vitest";
import { costView } from "../src/daemon/views.ts";
import { seedWorld } from "./context-helpers.ts";

describe("daemon views: cost view savings", () => {
  it("shows compression (estimated) and cache (measured) savings from the Run rows, priced separately from spend", async () => {
    const store = await openStore({ url: "sqlite::memory:" });
    const w = await seedWorld(store);
    const run = await store.run.insert({
      session_id: w.session,
      specialist: "coder",
      model: "claude-sonnet-4-5",
      tokens_in: 20_000,
      tokens_out: 500,
      cache_read_tokens: 10_000,
      cache_write_tokens: 2_000,
      cost_usd_micro: 70_500,
      tokens_before_compression: 50_000,
      tokens_after_compression: 20_000,
      context_transforms: ["logs", "truncate"],
      headroom_used: false,
      outcome: "completed",
    });
    await store.costLedger.record({
      human_id: w.human,
      agent_id: w.agent,
      project_id: w.project,
      session_id: w.session,
      run_id: run.id,
      billing_source_id: null,
      kind: "api",
      usd_micro: 70_500,
      chf_micro: 56_400,
      rate_chf_per_usd: 0.8,
      model: "claude-sonnet-4-5",
      specialist: "coder",
      tokens_in: 20_000,
      tokens_out: 500,
      cache_read_tokens: 10_000,
      cache_write_tokens: 2_000,
      occurred_at: store.clock.nowIso(),
    });
    const byProject = await costView(store, { projectId: w.project }, 0.8);
    expect(byProject.totals).toEqual({ usdMicro: 70_500, chfMicro: 56_400 });
    expect(byProject.savings).toEqual({
      compressionTokens: 30_000,
      cacheTokens: 10_000,
      // 30_000 x 3 USD/MTok = 90_000 micro; cache reads 10_000 x (3 - 0.3) = 27_000 micro.
      compression: { usdMicro: 90_000, chfMicro: 72_000 },
      cache: { usdMicro: 27_000, chfMicro: 21_600 },
    });
    const byHuman = await costView(store, { humanId: w.human }, 0.8);
    expect(byHuman.savings).toEqual(byProject.savings);
    const other = await costView(store, { projectId: "nope" }, 0.8);
    expect(other.savings).toEqual({
      compressionTokens: 0,
      cacheTokens: 0,
      compression: { usdMicro: 0, chfMicro: 0 },
      cache: { usdMicro: 0, chfMicro: 0 },
    });
    await store.close();
  });
});

describe("w8-github-feed, wave 8: Costs' one rule for runs and tries (W8b-left-23)", () => {
  // The session lead's rule of 2026-11-24: a run counts in the period its cost falls in, and a
  // paused run that no run continued yet is one try in progress ("1 waiting to go on"), never a
  // try the critic did not accept ("0 / 1 (0%)").
  async function world() {
    const clock = new SimulatedClock("2026-11-01T08:00:00.000Z");
    const store = await openStore({ url: "sqlite::memory:", clock });
    const w = await seedWorld(store);
    const task = async (title: string, status: "ready" | "done" | "cancelled") =>
      (
        await store.task.insert({
          project_id: w.project,
          title,
          outcome: "o",
          acceptance_criteria: [],
          risk_tier: 1,
          status,
          priority: 5,
          depends_on: [],
          budget_usd_micro: 500_000,
          est_cost_usd_micro: 0,
          actual_cost_usd_micro: 0,
          attempt: 0,
          reason: "seed",
        })
      ).id;
    const run = async (taskId: string, outcome: string) =>
      (
        await store.run.insert({
          session_id: w.session,
          task_id: taskId,
          specialist: "coder",
          model: "claude-sonnet-4-5",
          tokens_in: 100,
          tokens_out: 10,
          cache_read_tokens: 0,
          cache_write_tokens: 0,
          cost_usd_micro: 10_000,
          tokens_before_compression: 0,
          tokens_after_compression: 0,
          context_transforms: [],
          headroom_used: false,
          outcome,
        } as never)
      ).id;
    const book = async (taskId: string, runId: string) =>
      store.costLedger.record({
        human_id: w.human,
        agent_id: w.agent,
        project_id: w.project,
        session_id: w.session,
        task_id: taskId,
        run_id: runId,
        billing_source_id: null,
        kind: "api",
        usd_micro: 10_000,
        chf_micro: 8_000,
        rate_chf_per_usd: 0.8,
        model: "claude-sonnet-4-5",
        specialist: "coder",
        tokens_in: 100,
        tokens_out: 10,
        cache_read_tokens: 0,
        cache_write_tokens: 0,
        occurred_at: clock.nowIso(),
      } as never);
    const accept = async (taskId: string) =>
      store.review.insert({
        task_id: taskId,
        critic_model: "fake-opus",
        tier: 1,
        grade: 90,
        confidence: 0.9,
        verdict: "accept",
        evidence: [],
        summary: "Fine.",
        author_agent: w.agent,
      } as never);
    return { clock, store, w, task, run, book, accept };
  }
  const row = (view: Awaited<ReturnType<typeof costView>>, key: string) => {
    const b = view.byTask.find((x) => x.key === key);
    return b && { runs: b.runs, accepted: b.accepted, tries: b.tries, waiting: b.waiting };
  };

  it("a paused run nobody continued is one try in progress for its task, its specialist and its model; a task that ended after its pause has none waiting", async () => {
    const { clock, store, w, task, run, book } = await world();
    const waits = await task("Write the guide in guide.md", "ready");
    await book(waits, await run(waits, "paused"));
    await clock.advance(60_000);
    // Marked done after its pause: the paused run is a try of its own.
    const ended = await task("Write the notes in notes.md", "done");
    await book(ended, await run(ended, "paused"));
    const view = await costView(store, { projectId: w.project }, 0.8);
    // Before: { runs: 1, accepted: 0, tries: 1 }, read as "0 / 1 (0%)".
    expect(row(view, waits)).toEqual({ runs: 1, accepted: 0, tries: 0, waiting: 1 });
    expect(row(view, ended)).toEqual({ runs: 1, accepted: 0, tries: 1, waiting: 0 });
    const coder = view.bySpecialist.find((b) => b.key === "coder");
    expect(coder).toMatchObject({ runs: 2, accepted: 0, tries: 1, waiting: 1 });
    const model = view.byModel.find((b) => b.key === "claude-sonnet-4-5");
    expect(model).toMatchObject({ runs: 2, accepted: 0, tries: 1, waiting: 1 });
    await store.close();
  });

  it("with a period: a run started before it whose cost falls inside it counts there, with its accepted review; a pause continued after the period's end waited to go on in it", async () => {
    const { clock, store, w, task, run, book, accept } = await world();
    // Started at 08:00, billed at 10:00 (a long run), accepted at 10:01.
    const late = await task("Build the page skeleton in index.html", "done");
    const lateRun = await run(late, "completed");
    await clock.advance(2 * 3_600_000);
    await book(late, lateRun);
    await clock.advance(60_000);
    await accept(late);
    // Paused at 10:01, continued at 12:00 (after the period below ends at 11:00), accepted.
    const guide = await task("Write the guide in guide.md", "done");
    await book(guide, await run(guide, "paused"));
    await clock.set("2026-11-01T12:00:00.000Z");
    await book(guide, await run(guide, "completed"));
    await clock.advance(60_000);
    await accept(guide);
    const period = {
      projectId: w.project,
      from: "2026-11-01T09:00:00.000Z",
      to: "2026-11-01T11:00:00.000Z",
    };
    const inside = await costView(store, period, 0.8);
    // Before: { runs: 0, accepted: 0, tries: 0 } beside its cost (runs taken by created_at).
    expect(row(inside, late)).toEqual({ runs: 1, accepted: 1, tries: 1, waiting: 0 });
    expect(inside.byTask.find((b) => b.key === late)?.cost).toEqual({
      usdMicro: 10_000,
      chfMicro: 8_000,
    });
    expect(row(inside, guide)).toEqual({ runs: 1, accepted: 0, tries: 0, waiting: 1 });
    const after = await costView(
      store,
      { projectId: w.project, from: "2026-11-01T11:00:00.000Z" },
      0.8,
    );
    expect(row(after, guide)).toEqual({ runs: 1, accepted: 1, tries: 1, waiting: 0 });
    expect(after.byTask.find((b) => b.key === late)).toBeUndefined();
    // Without a period: one try, the pause and the run that continued it, accepted.
    const whole = await costView(store, { projectId: w.project }, 0.8);
    expect(row(whole, guide)).toEqual({ runs: 2, accepted: 1, tries: 1, waiting: 0 });
    expect(row(whole, late)).toEqual({ runs: 1, accepted: 1, tries: 1, waiting: 0 });
    await store.close();
  });
});
