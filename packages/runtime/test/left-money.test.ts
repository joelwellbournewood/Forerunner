import { describe, expect, it } from "vitest";
import { sessionLeftOf } from "../src/daemon/left-money.ts";

/**
 * A01 (SK-hv-2, rule continue-budget-chf-roundtrip, never cut: money; ADR 0008's amendment of
 * 2026-12-09). What is left of a session's budget, the one figure its wait block, its Continue and
 * its credential-wait continuation name: the CHF set less the CHF its ledger booked (each entry at
 * the rate of its day, whatever the rate now), cut to whole centimes, its USD at today's rate.
 */
describe("A01: sessionLeftOf, the CHF left of a session's budget (SK-hv-2)", () => {
  const row = (capChf: number, capUsd: number, spentUsd: number) => ({
    budget_cap_chf_micro: capChf,
    budget_cap_usd_micro: capUsd,
    spent_usd_micro: spentUsd,
  });
  const sum = (usd: number, chf: number, entries = 3) => ({
    usd_micro: usd,
    chf_micro: chf,
    entries,
  });

  it.each([0.7, 0.8, 1.25])(
    "at %s: CHF 8.00 less the CHF booked at 1.25 (its day), cut to whole centimes; the row's live counter, which missed the review, plays no part",
    (rate) => {
      // Booked: USD 0.131840 at 1.25 is CHF 0.164800; the row's counter read USD 0.011800 only.
      const left = sessionLeftOf(row(8_000_000, 6_400_000, 11_800), sum(131_840, 164_800), rate);
      expect(left.chfMicro).toBe(7_830_000);
      expect(left.usdMicro).toBe(Math.round(7_830_000 / rate));
    },
  );

  it("the half-centime: CHF 4.984712 booked of CHF 8.00 leaves CHF 3.015288, said CHF 3.01, never CHF 3.02", () => {
    const left = sessionLeftOf(
      row(8_000_000, 10_000_000, 6_230_890),
      sum(6_230_890, 4_984_712),
      0.8,
    );
    expect(left.chfMicro).toBe(3_010_000);
  });

  it("less than a centime left is nothing left: no figure to go on with", () => {
    expect(sessionLeftOf(row(50_000, 62_500, 50_000), sum(50_000, 45_001), 0.8)).toEqual({
      chfMicro: 0,
      usdMicro: 0,
    });
    // Booked over the CHF set (a review after the last line): still nothing, never below zero.
    expect(sessionLeftOf(row(50_000, 62_500, 50_000), sum(70_000, 56_000), 0.8)).toEqual({
      chfMicro: 0,
      usdMicro: 0,
    });
  });

  it("a session that spent nothing has exactly the CHF the person set left, at every rate", () => {
    for (const rate of [0.7, 0.8, 1.25])
      expect(sessionLeftOf(row(8_000_000, 10_000_000, 0), sum(0, 0, 0), rate)).toEqual({
        chfMicro: 8_000_000,
        usdMicro: Math.round(8_000_000 / rate),
      });
  });

  it("a ledger that could not be read: the row's spend at today's rate; a row an earlier version wrote without CHF: its USD at today's rate", () => {
    expect(sessionLeftOf(row(8_000_000, 6_400_000, 131_840), null, 1.25).chfMicro).toBe(7_830_000);
    expect(sessionLeftOf(row(0, 6_400_000, 0), sum(0, 0, 0), 1.25).chfMicro).toBe(8_000_000);
    expect(sessionLeftOf(row(0, 10_000_000, 0), sum(0, 0, 0), 0.7).chfMicro).toBe(7_000_000);
  });
});
