import { describe, expect, it } from "vitest";
import type { z } from "zod";
import { settingSpec } from "../src/commands/settings.ts";
import { TASK_BUDGET_CHF_PARAM, taskCreate, taskUpdate } from "../src/commands/task.ts";
import type { ExecuteResult } from "../src/index.ts";
import { world } from "./helpers.ts";

function done(r: ExecuteResult): Extract<ExecuteResult, { status: "done" }> {
  if (r.status !== "done") throw new Error(`expected done, got ${r.status}: ${JSON.stringify(r)}`);
  return r;
}

/**
 * w8j-chf-budgets, wave 8 (W8j-chf-task; ADR 0008's amendment of 2026-12-03): the model passes a
 * task's own budget as the CHF the person said. The parameter's words are model-facing text, so
 * they are asserted word for word, on both commands that take it.
 */
describe("w8j-chf-budgets, wave 8: the task budget the model passes is the CHF the person said", () => {
  it("task.create and task.update describe budget_chf_micro in these exact words", () => {
    expect(TASK_BUDGET_CHF_PARAM).toBe(
      "The task's own budget in micro-CHF, the CHF amount the person said (CHF 2.40 is 2400000); 0: none of its own. Use this, not budget_usd_micro, for a budget the person gives.",
    );
    for (const spec of [taskCreate, taskUpdate]) {
      const shape = (spec.params as unknown as z.ZodObject<Record<string, z.ZodType>>).shape;
      expect(shape.budget_chf_micro?.description, spec.name).toBe(TASK_BUDGET_CHF_PARAM);
      // A whole number of micro-CHF, none below zero, and optional (USD alone stays accepted).
      expect(shape.budget_chf_micro?.safeParse(2_400_000).success, spec.name).toBe(true);
      expect(shape.budget_chf_micro?.safeParse(undefined).success, spec.name).toBe(true);
      expect(shape.budget_chf_micro?.safeParse(-1).success, spec.name).toBe(false);
      expect(shape.budget_chf_micro?.safeParse(2.4).success, spec.name).toBe(false);
    }
  });
});

/**
 * w8j-chf-budgets, wave 8 (W8j-chf-credcap; the old-store check of 2026-12-04): a monthly job's
 * run cap given as USD alone (the model's `budget_usd`, `fr settings`) is kept as its CHF at the
 * day's rate, beside the USD, so a later rate never changes the CHF it reads as. Before, it was
 * kept as USD alone and Settings read it at each day's rate (USD 10.00 set at 1.25: CHF 12.50 that
 * day, CHF 7.00 at 0.70). The model-facing words name the CHF field.
 */
describe("w8j-chf-budgets, wave 8: a monthly job's run cap given in USD is kept as its CHF", () => {
  it("settings.set calibration and handover with budget_usd alone at 1.25 store budget_chf at that rate; a budget_chf given stays as given", async () => {
    const w = await world();
    w.ports.chfPerUsd = async () => 1.25;
    const tap = { kind: "tap" as const, by: { kind: "human" as const, id: w.human.id } };
    done(
      await w.executor.execute({
        name: "settings.set",
        params: { key: "calibration", value: { enabled: true, budget_usd: 10 } },
        ctx: w.ctx(),
        confirmation: tap,
      }),
    );
    expect((await w.store.human.mustGet(w.human.id)).notify_prefs.calibration).toEqual({
      enabled: true,
      budget_usd: 10,
      budget_chf: 12.5,
    });
    done(
      await w.executor.execute({
        name: "settings.set",
        params: {
          key: "handover",
          value: { enabled: true, budget_usd: 5, budget_chf: 4 },
          project: "game",
        },
        ctx: w.ctx(),
        confirmation: tap,
      }),
    );
    expect((await w.store.project.mustGet(w.game.id)).settings.handover).toEqual({
      enabled: true,
      budget_usd: 5,
      budget_chf: 4,
    });
    done(
      await w.executor.execute({
        name: "settings.set",
        params: { key: "handover", value: { enabled: true, budget_usd: 3.33 }, project: "game" },
        ctx: w.ctx(),
        confirmation: tap,
      }),
    );
    expect((await w.store.project.mustGet(w.game.id)).settings.handover).toEqual({
      enabled: true,
      budget_usd: 3.33,
      budget_chf: 4.16,
    });
    await w.store.close();
  });

  it("the calibration's and the handover test's descriptions name the run cap in CHF", () => {
    expect(settingSpec("calibration").description).toBe(
      "Monthly critic calibration over the golden eval sets: enabled (default on), day of month, local time, budget_chf (the run's cap in CHF), tier, specialists.",
    );
    expect(settingSpec("handover").description).toBe(
      "Monthly handover test on the project: a fresh agent with only the repo and docs makes a seeded change; where it got stuck becomes a docs task. enabled, day, time, budget_chf (the run's cap in CHF), seed.",
    );
  });
});
