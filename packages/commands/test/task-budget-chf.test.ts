import { describe, expect, it } from "vitest";
import type { z } from "zod";
import { TASK_BUDGET_CHF_PARAM, taskCreate, taskUpdate } from "../src/commands/task.ts";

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
