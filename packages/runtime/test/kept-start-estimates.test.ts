import { SimulatedClock } from "@forerunner/platform";
import { openStore } from "@forerunner/state";
import { describe, expect, it } from "vitest";
import type { EstimatePort } from "../src/estimates/model.ts";
import { startCheck } from "../src/session/start-check.ts";

/**
 * fixup-w8i-carried-minor (W8i-tc-estlag, never cut; the review of 83739a81, blocking 1: "a case
 * per reader after a Redo"). The kept start's reader (compose's `startKeptWhen`: whether chat's
 * start during a credential's rest is kept for its reset, "at 15:40") asks one thing of the start
 * check: would a session started now take any work (`runnable.length > 0 || oversized`). That
 * answer does not depend on the estimates: the first ready task in the plan's order is taken
 * whole when it fits the work budget, else as the larger task with the whole work budget as its
 * room (`cutPlanToBudget`, D4). So no figure a Redo changes can turn its yes into a no or back,
 * and no case after a Redo can fail without its fold of the estimates. This case pins why: if
 * the answer ever reads a figure, it fails here first, and the reader then needs its own case.
 */
describe("fixup-w8i-carried-minor, wave 8: whether a kept start has work never depends on the estimates (W8i-tc-estlag)", () => {
  const usd = (n: number) => Math.round(n * 1_000_000);
  const figures = [
    1,
    1_000,
    usd(0.01),
    usd(0.5),
    usd(3.99),
    usd(4),
    usd(4.01),
    usd(50),
    usd(10_000),
  ];

  it("with one, two or three ready tasks, at any estimate and any work budget above nothing, a session would take work", async () => {
    const clock = new SimulatedClock("2026-12-03T09:00:00Z");
    const store = await openStore({ url: "sqlite::memory:", clock });
    try {
      const project = await store.project.insert({ name: "Notes", autonomy_level: 2 });
      for (let count = 1; count <= 3; count++) {
        await store.task.insert({
          project_id: project.id,
          title: `Write notes/${count}.txt`,
          outcome: `notes/${count}.txt holds one line`,
          acceptance_criteria: ["it is done"],
          risk_tier: 0,
          status: "ready",
          priority: 5 - count,
          reason: "seed",
        });
        for (const figure of figures)
          for (const budget of [usd(0.01), usd(1), usd(5), usd(100)]) {
            const estimates: EstimatePort = {
              estimate: () =>
                ({ usdMicro: figure, reviewUsdMicro: 0 }) as ReturnType<EstimatePort["estimate"]>,
            };
            const check = await startCheck({ store, estimates }, project.id, budget);
            const what = `${count} task(s) at USD ${figure / 1_000_000}, budget USD ${budget / 1_000_000}`;
            expect(check.runnable.length > 0 || check.oversized !== null, what).toBe(true);
          }
      }
    } finally {
      await store.close();
    }
  });
});
