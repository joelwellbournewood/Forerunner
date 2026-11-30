import { describe, expect, it } from "vitest";
import {
  EstimateModel,
  emptyRunTally,
  GITHUB_BRIEF_ARTIFACT_KEY,
  GITHUB_SECTION_USD_MICRO_PER_TOKEN,
  githubSectionsTokens,
  githubSectionsUsdMicro,
  tallyRun,
  workCostOf,
} from "../src/estimates/model.ts";

/**
 * w8-start-money (W8c-left-1): the brief's GitHub sections are priced as input tokens of the
 * task on top of its work and review parts, unscaled by the learned ratio; the tokens a run's
 * brief carried are kept on its Run row and taken out of the work's cost when the sample is
 * folded, so a learned ratio does not count them twice.
 */
const run = (cost: number, tokens?: number) => ({
  specialist: "coder",
  model: "claude-sonnet-5-5",
  outcome: "completed" as const,
  cost_usd_micro: cost,
  duration_ms: 1_000,
  updated_at: "2026-11-30T09:00:00.000Z",
  ...(tokens ? { artifacts: [{ [GITHUB_BRIEF_ARTIFACT_KEY]: { tokens } }] } : {}),
});

describe("w8-start-money, wave 8: the brief's GitHub sections in the estimate (W8c-left-1)", () => {
  it("prices the sections' tokens at the work model's input price, about four characters a token", () => {
    expect(GITHUB_SECTION_USD_MICRO_PER_TOKEN).toBe(3);
    expect(githubSectionsTokens("")).toBe(0);
    expect(githubSectionsTokens("x".repeat(4_001))).toBe(1_001);
    expect(githubSectionsUsdMicro(1_001)).toBe(3_003);
    expect(githubSectionsUsdMicro(0)).toBe(0);
  });

  it("a run whose brief carried the sections folds to the same work cost as one without them", () => {
    const withSections = tallyRun(emptyRunTally(), run(13_000, 1_000));
    const without = tallyRun(emptyRunTally(), run(10_000));
    expect(withSections.github).toBe(3_000);
    expect(workCostOf(withSections, undefined)).toBe(10_000);
    expect(workCostOf(withSections, 13_000)).toBe(10_000);
    expect(workCostOf(without, undefined)).toBe(10_000);
  });

  it("cold start and learned: the sections add their price once, never scaled by the ratio", () => {
    const task = {
      specialist: "coder",
      risk_tier: 1,
      outcome: "index.html is written",
      acceptance_criteria: ["index.html exists"],
    };
    const cold = new EstimateModel();
    const base = cold.estimate(task);
    const counted = cold.estimate({ ...task, githubTokens: 1_000 });
    expect(counted.usdMicro - base.usdMicro).toBe(3_000);
    expect(counted.githubUsdMicro).toBe(3_000);
    // A learned key (the work cost twice its estimate): the sections are still 3,000 on top.
    const learned = new EstimateModel();
    for (let i = 0; i < 4; i++)
      learned.observe({
        specialist: "coder",
        kind: base.kind,
        estimateUsdMicro: 100_000,
        actualUsdMicro: 200_000,
        estimateWallMs: 1_000,
        actualWallMs: 1_000,
        at: `2026-11-2${i}T09:00:00.000Z`,
        taskId: `t${i}`,
      });
    const lb = learned.estimate(task);
    const lc = learned.estimate({ ...task, githubTokens: 1_000 });
    expect(lb.basis).toBe("learned");
    expect(lb.costRatio).toBeGreaterThan(1);
    expect(lc.usdMicro - lb.usdMicro).toBe(3_000);
  });
});
