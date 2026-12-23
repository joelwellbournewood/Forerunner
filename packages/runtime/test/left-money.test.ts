import { describe, expect, it } from "vitest";
import { sessionLeftOf } from "../src/daemon/left-money.ts";

/**
 * A01 (SK-hv-2, never cut: money; ADR 0128). What is left of a session's budget, the one figure its
 * wait block, its Continue and its credential-wait continuation name: the amount set less the
 * amount its ledger booked, cut down to whole cents, because a button offers to spend it.
 */
describe("A01: sessionLeftOf, the amount left of a session's budget (SK-hv-2)", () => {
  const row = (cap: number, spent: number) => ({
    budget_cap_usd_micro: cap,
    spent_usd_micro: spent,
  });
  const sum = (usd: number, entries = 3) => ({ usd_micro: usd, entries });

  it("$8.00 less the amount booked, cut to whole cents; the row's live counter, which missed the review, plays no part", () => {
    // 8,000,000 less 164,800 booked is 7,835,200; the row's counter read 11,800 only.
    expect(sessionLeftOf(row(8_000_000, 11_800), sum(164_800))).toEqual({ usdMicro: 7_830_000 });
  });

  it("the half-cent: $4.984712 booked of $8.00 leaves $3.015288, said $3.01, never $3.02", () => {
    expect(sessionLeftOf(row(8_000_000, 4_984_712), sum(4_984_712))).toEqual({
      usdMicro: 3_010_000,
    });
  });

  it("less than a cent left is nothing left: no figure to go on with", () => {
    expect(sessionLeftOf(row(50_000, 45_001), sum(45_001))).toEqual({ usdMicro: 0 });
    // Booked over the amount set (a review after the last line): still nothing, never below zero.
    expect(sessionLeftOf(row(50_000, 50_000), sum(56_000))).toEqual({ usdMicro: 0 });
  });

  it("a session that spent nothing has exactly the amount the person set left", () => {
    expect(sessionLeftOf(row(8_000_000, 0), sum(0, 0))).toEqual({ usdMicro: 8_000_000 });
  });

  it("a ledger that could not be read: the row's own spend counts", () => {
    expect(sessionLeftOf(row(8_000_000, 164_800), null)).toEqual({ usdMicro: 7_830_000 });
  });
});
