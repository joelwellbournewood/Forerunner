import { ForerunnerError } from "@forerunner/platform";
import { describe, expect, it } from "vitest";
import { DEFAULT_RESERVE_SHARE } from "../src/caps.ts";
import {
  capsFromUsd,
  DEFAULT_MONTHLY_CAP_USD,
  DEFAULT_SESSION_CAP_USD,
  defaultSessionCapUsdMicro,
} from "../src/defaults.ts";
import { EstimateTracker, MULTIPLIER_MAX, MULTIPLIER_MIN } from "../src/estimates.ts";
import { DEFAULT_PLAN_SHARE_CAP } from "../src/router.ts";

describe("EstimateTracker", () => {
  it("tracks mean absolute error and bias per specialist and task type", () => {
    const t = new EstimateTracker();
    t.record("coder", "code", 100, 150);
    t.record("coder", "code", 100, 50);
    expect(t.errorStats("coder", "code")).toEqual({ n: 2, meanAbsErrorRatio: 0.5, bias: 0 });
    t.record("coder", "test", 200, 300);
    expect(t.errorStats("coder")).toEqual({ n: 3, meanAbsErrorRatio: 0.5, bias: 0.5 / 3 });
    expect(t.errorStats("coder", "test")).toEqual({ n: 1, meanAbsErrorRatio: 0.5, bias: 0.5 });
    expect(t.errorStats("tester")).toEqual({ n: 0, meanAbsErrorRatio: 0, bias: 0 });
  });

  it("suggests a multiplier from the bias, shrunk toward 1 with few samples", () => {
    const t = new EstimateTracker();
    expect(t.suggestedMultiplier("coder")).toBe(1);
    for (let i = 0; i < 3; i++) t.record("coder", "code", 100, 150);
    expect(t.suggestedMultiplier("coder")).toBeCloseTo(1.25, 9);
    const many = new EstimateTracker({ shrinkage: 0 });
    many.record("coder", "code", 100, 150);
    expect(many.suggestedMultiplier("coder")).toBeCloseTo(1.5, 9);
  });

  it("clamps the multiplier to 0.5..3 and the ratio to -1..10", () => {
    const over = new EstimateTracker();
    for (let i = 0; i < 50; i++) over.record("coder", "code", 1, 1_000_000);
    expect(over.errorStats("coder").bias).toBe(10);
    expect(over.suggestedMultiplier("coder")).toBe(MULTIPLIER_MAX);
    const under = new EstimateTracker();
    for (let i = 0; i < 50; i++) under.record("coder", "code", 100, 0);
    expect(under.errorStats("coder").bias).toBe(-1);
    expect(under.suggestedMultiplier("coder")).toBe(MULTIPLIER_MIN);
    const zero = new EstimateTracker();
    expect(zero.record("coder", "code", 0, 5).ratio).toBe(5);
  });

  it("keeps only the newest samples per key", () => {
    const t = new EstimateTracker({ maxSamplesPerKey: 2 });
    t.record("coder", "code", 100, 100);
    t.record("coder", "code", 100, 200);
    t.record("coder", "code", 100, 300);
    t.record("coder", "test", 100, 100);
    expect(t.errorStats("coder", "code")).toEqual({ n: 2, meanAbsErrorRatio: 1.5, bias: 1.5 });
    expect(t.errorStats("coder").n).toBe(3);
  });

  it("round-trips through JSON and validates input", () => {
    const t = new EstimateTracker();
    t.record("coder", "code", 100, 120);
    t.record("writer", "docs", 50, 40);
    const copy = EstimateTracker.fromJSON(JSON.parse(JSON.stringify(t.toJSON())));
    expect(copy.errorStats("coder")).toEqual(t.errorStats("coder"));
    expect(copy.suggestedMultiplier("writer")).toBe(t.suggestedMultiplier("writer"));
    expect(() => t.record("", "code", 1, 1)).toThrow(ForerunnerError);
    expect(() => t.record("coder", "code", -1, 1)).toThrow(ForerunnerError);
    expect(() => t.record("coder", "code", 1.5, 1)).toThrow(ForerunnerError);
  });
});

describe("defaults", () => {
  it("fill in the caps nobody set and take the ones given, in micro-dollars", () => {
    expect(DEFAULT_MONTHLY_CAP_USD).toBe(150);
    expect(DEFAULT_SESSION_CAP_USD).toBe(5);
    expect(capsFromUsd({})).toEqual({
      monthUsdMicro: 150_000_000,
      sessionUsdMicro: 5_000_000,
      reserveShare: DEFAULT_RESERVE_SHARE,
      planShareCap: DEFAULT_PLAN_SHARE_CAP,
    });
    expect(defaultSessionCapUsdMicro()).toBe(5_000_000);
    expect(
      capsFromUsd({ projectUsd: 20, taskUsd: 1, runUsd: 0.5, reserveShare: 0.25 }),
    ).toMatchObject({
      projectUsdMicro: 20_000_000,
      taskUsdMicro: 1_000_000,
      runUsdMicro: 500_000,
      reserveShare: 0.25,
    });
    expect(capsFromUsd({ sessionUsd: 3 })).toMatchObject({
      monthUsdMicro: 150_000_000,
      sessionUsdMicro: 3_000_000,
    });
  });
});
