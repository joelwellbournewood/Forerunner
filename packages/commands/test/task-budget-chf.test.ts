import { describe, expect, it } from "vitest";
import type { z } from "zod";
import { settingSpec } from "../src/commands/settings.ts";
import { TASK_BUDGET_USD_PARAM, taskCreate, taskUpdate } from "../src/commands/task.ts";
import { defaultRegistry, type ExecuteResult } from "../src/index.ts";
import { world } from "./helpers.ts";

function done(r: ExecuteResult): Extract<ExecuteResult, { status: "done" }> {
  if (r.status !== "done") throw new Error(`expected done, got ${r.status}: ${JSON.stringify(r)}`);
  return r;
}

/**
 * W8j-chf-task: the model passes a task's own budget as the amount the person said. The
 * parameter's words are model-facing text, so they are asserted word for word, on both commands
 * that take it.
 */
describe("the task budget the model passes is the amount the person said", () => {
  it("task.create and task.update describe budget_usd_micro in these exact words", () => {
    expect(TASK_BUDGET_USD_PARAM).toBe(
      "The task's own budget in micro-dollars, the amount the person said ($2.40 is 2400000); 0: none of its own.",
    );
    for (const spec of [taskCreate, taskUpdate]) {
      const shape = (spec.params as unknown as z.ZodObject<Record<string, z.ZodType>>).shape;
      // The words as the model reads them, in the tool's schema.
      expect(defaultRegistry().schemaJson(spec.name), spec.name).toMatchObject({
        properties: { budget_usd_micro: { description: TASK_BUDGET_USD_PARAM } },
      });
      // A whole number of micro-dollars, none below zero, and optional.
      expect(shape.budget_usd_micro?.safeParse(2_400_000).success, spec.name).toBe(true);
      expect(shape.budget_usd_micro?.safeParse(undefined).success, spec.name).toBe(true);
      expect(shape.budget_usd_micro?.safeParse(-1).success, spec.name).toBe(false);
      expect(shape.budget_usd_micro?.safeParse(2.4).success, spec.name).toBe(false);
    }
  });
});

/** Money: an Undo never takes back a budget the person set after the change it undoes. */
describe("undoing a task's budget change after the budget was changed again", () => {
  it("is refused in words, and the later budget stays", async () => {
    const w = await world();
    const task = await w.store.task.insert({
      project_id: w.pharma.id,
      title: "Write the guide",
      outcome: "guide.md",
      status: "ready",
      budget_usd_micro: 1_000_000,
    } as never);
    const set = async (budget_usd_micro: number) =>
      done(
        await w.executor.execute({
          name: "task.update",
          params: { task: task.id, budget_usd_micro },
          ctx: w.ctx({ source: "ui" }),
          confirmation: { kind: "tap", by: { kind: "human", id: w.human.id } },
        }),
      );
    const first = await set(2_000_000);
    await set(3_000_000);
    const undo = await w.executor.undo(first.changeLogId, w.ctx({ source: "ui" }));
    expect(undo).toMatchObject({
      status: "refused",
      reason: expect.stringContaining('"Write the guide" was changed again since'),
    });
    expect((await w.store.task.mustGet(task.id)).budget_usd_micro).toBe(3_000_000);
    await w.store.close();
  });
});

/**
 * W8j-chf-credcap: a monthly job's run cap (the model's `budget_usd`, `fr settings`) is kept as
 * the amount given. The model-facing words name the amount field.
 */
describe("a monthly job's run cap is kept as the amount given", () => {
  it("settings.set calibration and handover store budget_usd as given, its cents too", async () => {
    const w = await world();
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
    });
    done(
      await w.executor.execute({
        name: "settings.set",
        params: {
          key: "handover",
          value: { enabled: true, budget_usd: 4 },
          project: "game",
        },
        ctx: w.ctx(),
        confirmation: tap,
      }),
    );
    expect((await w.store.project.mustGet(w.game.id)).settings.handover).toEqual({
      enabled: true,
      budget_usd: 4,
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
    });
    await w.store.close();
  });

  it("the calibration's and the handover test's descriptions name the run cap in dollars", () => {
    expect(settingSpec("calibration").description).toBe(
      "Monthly critic calibration over the golden eval sets: enabled (default on), day of month, local time, budget_usd (the run's cap in dollars), tier, specialists.",
    );
    expect(settingSpec("handover").description).toBe(
      "Monthly handover test on the project: a fresh agent with only the repo and docs makes a seeded change; where it got stuck becomes a docs task. enabled, day, time, budget_usd (the run's cap in dollars), seed.",
    );
  });
});
