import { SimulatedClock } from "@forerunner/platform";
import { openStore, type StateStore } from "@forerunner/state";
import { afterEach, describe, expect, it } from "vitest";
import { KillSwitch } from "../src/enforcement/killswitch.ts";
import { TokenIssuer } from "../src/enforcement/token.ts";
import { LiveClaims } from "../src/session/live-claims.ts";
import { SessionRunner, StaticPlanner, type TaskExecutor } from "../src/session/runner.ts";

/**
 * w8h-own-devices-rest, wave 8 (W8g-od2-keepclaim): the runner starts the review's claim
 * renewal (`keepClaim`) and registers it in the process's LiveClaims before it moves the task to
 * review and reads it back. A store read that threw in between left the renewal timer and the
 * LiveClaims entry running until the process ended: the claim was renewed for a review that
 * never ran, and every start check renewed it again. Now any throw there ends the hold.
 */
const MINUTE = 60_000;
const grant = { allowedTools: ["echo"], allowedPaths: [], allowedDomains: [], grantedSecrets: [] };

const stores: StateStore[] = [];
afterEach(async () => {
  for (const s of stores.splice(0)) await s.close();
});

describe("w8h-own-devices-rest, wave 8: a store read that throws at the review's start ends its claim hold (W8g-od2-keepclaim)", () => {
  it("the review's renewal stops and its LiveClaims entry goes, whatever the read threw", async () => {
    const clock = new SimulatedClock("2026-12-02T08:00:00Z");
    const store = await openStore({ url: "sqlite::memory:", clock });
    stores.push(store);
    const human = (
      await store.human.insert({
        name: "Ada",
        email: "ada@example.test",
        timezone: "UTC",
        default_autonomy: 2,
      })
    ).id;
    const alice = (await store.agent.insert({ name: "Alice", owner_human_id: human })).id;
    const project = (
      await store.project.insert({
        name: "Club site",
        goal: "Menus",
        stage: "build",
        status: "active",
        budget_usd_micro: 50_000_000,
        autonomy_level: 2,
      })
    ).id;
    await store.project.patch(project, { settings: { members: [alice] } as never });
    const task = await store.task.insert({
      project_id: project,
      title: "Fix the menu",
      outcome: "The menu opens",
      acceptance_criteria: ["opens"],
      risk_tier: 1,
      status: "ready",
      priority: 5,
      budget_usd_micro: 1_000_000,
      est_cost_usd_micro: 100_000,
      reason: "seed",
    });
    const executor: TaskExecutor = {
      async execute({ task: t }) {
        return {
          outcome: "done",
          summary: `${t.title}: done`,
          costUsdMicro: 0,
          checksPassed: true,
        };
      },
    };
    // The store read right after the task went to review throws once (a database error).
    let inReview = false;
    let thrown = 0;
    const transition = store.task.transition.bind(store.task);
    store.task.transition = (async (...args: Parameters<typeof transition>) => {
      const row = await transition(...args);
      if (args[2] === "in_review") inReview = true;
      return row;
    }) as typeof store.task.transition;
    const mustGet = store.task.mustGet.bind(store.task);
    store.task.mustGet = (async (id: string) => {
      if (inReview && thrown === 0) {
        thrown++;
        throw new Error("database is locked");
      }
      return mustGet(id);
    }) as typeof store.task.mustGet;
    const renewals: string[] = [];
    const renewClaim = store.task.renewClaim.bind(store.task);
    store.task.renewClaim = (async (...args: Parameters<typeof renewClaim>) => {
      renewals.push(clock.nowIso());
      return renewClaim(...args);
    }) as typeof store.task.renewClaim;

    const liveClaims = new LiveClaims();
    const runner = new SessionRunner({
      store,
      clock,
      tokens: new TokenIssuer({ now: () => clock.now() }),
      kill: new KillSwitch(),
      planner: new StaticPlanner(),
      executor,
      liveClaims,
    });
    await runner
      .start({
        agentId: alice,
        projectId: project,
        trigger: "manual",
        budgetCapUsdMicro: 2_000_000,
        grant,
      })
      .catch(() => undefined);
    expect(thrown).toBe(1);
    // Nothing holds the task's claim here any more: no entry, and no renewal as time passes.
    expect(liveClaims.taskIds()).toEqual([]);
    const before = renewals.length;
    await clock.advance(30 * MINUTE);
    for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r));
    expect(renewals.length).toBe(before);
    expect((await mustGet(task.id)).id).toBe(task.id);
  });
});
