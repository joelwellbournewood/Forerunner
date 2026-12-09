import { describe, expect, it } from "vitest";
import {
  aboutChf,
  CHF_TWO_DECIMALS,
  chfInputProblem,
  chfMicroToUsdMicro,
  chfToMicro,
  chfWords,
  floorToCents,
  formatAmount,
  formatChf,
  formatMoney,
  percent,
  spendRatio,
} from "../src/lib/money.ts";

describe("money formatting", () => {
  it("shows CHF with two decimals from chfMicro", () => {
    expect(formatChf(0)).toBe("CHF 0.00");
    expect(formatChf(12_340_000)).toBe("CHF 12.34");
    expect(formatChf(5_000)).toBe("CHF 0.00");
    expect(formatChf(4_999)).toBe("CHF 0.00");
    expect(formatChf(-1_500_000)).toBe("CHF -1.50");
  });

  // A01 (W8j-mgsk-leftcent, W8j-lce-budgetround; ADR 0008 amendment of 2026-12-09): one rule with
  // the billing package: a figure reads the whole centimes it holds, never more.
  it("reads whole centimes toward zero like the billing package, never more than the amount", () => {
    expect(formatAmount(1_005_000)).toBe("1.00");
    expect(formatAmount(1_004_999)).toBe("1.00");
    expect(formatAmount(-1_005_000)).toBe("-1.00");
    expect(formatAmount(1_234_567, 4)).toBe("1.2345");
    expect(formatAmount(1_234_567, 0)).toBe("1");
  });

  it("A01: 4,986,712 micro-CHF reads CHF 4.98; CHF 0.015 reads CHF 0.01; CHF 0.008 and 0.005 read less than CHF 0.01", () => {
    expect(formatChf(4_986_712)).toBe("CHF 4.98");
    expect(formatAmount(4_986_712)).toBe("4.98");
    expect(chfWords(15_000)).toBe("CHF 0.01");
    expect(chfWords(8_000)).toBe("less than CHF 0.01");
    expect(chfWords(5_000)).toBe("less than CHF 0.01");
    expect(formatMoney({ usdMicro: 370_000, chfMicro: 296_000 })).toBe("CHF 0.29");
    expect(aboutChf(449_999)).toBe("about CHF 0.44");
    expect(floorToCents(4_986_712)).toBe(4_980_000);
  });

  it("A01 (W8j-lce-budgetround): a typed amount with more than two decimals is refused, and the reason says why", () => {
    expect(chfToMicro("0.015")).toBeNull();
    expect(chfToMicro("0,015")).toBeNull();
    expect(chfToMicro("4.986")).toBeNull();
    expect(chfToMicro("4.98")).toBe(4_980_000);
    expect(chfToMicro("4.9")).toBe(4_900_000);
    expect(chfInputProblem("0.015")).toBe(CHF_TWO_DECIMALS);
    expect(chfInputProblem("0.01")).toBeNull();
    expect(CHF_TWO_DECIMALS).toBe("A CHF amount has at most two decimals, like 0.01 or 0.02.");
  });

  it("groups thousands with the Swiss apostrophe", () => {
    expect(formatChf(1_234_567_000_000)).toBe("CHF 1'234'567.00");
  });

  it("refuses non-integer micro amounts", () => {
    expect(() => formatChf(1.5)).toThrow(/integer/);
  });

  // w8i-redo-words (W8i-wnc-usdtip, design section 5 rule 7): USD is never shown, a tooltip
  // included (moneyTooltip, the USD tooltip, is gone; redo-words-w8i.test.tsx checks the pages).
  it("never puts USD in the display string", () => {
    const value = { usdMicro: 10_000_000, chfMicro: 8_000_000 };
    expect(formatMoney(value)).toBe("CHF 8.00");
    expect(formatMoney(value)).not.toContain("USD");
  });

  it("computes the spend ratio against the cap and clamps it", () => {
    const cap = { usdMicro: 125_000_000, chfMicro: 100_000_000 };
    expect(spendRatio({ usdMicro: 0, chfMicro: 25_000_000 }, cap)).toBe(0.25);
    expect(spendRatio({ usdMicro: 0, chfMicro: 150_000_000 }, cap)).toBe(1);
    expect(spendRatio({ usdMicro: 0, chfMicro: 1 }, { usdMicro: 0, chfMicro: 0 })).toBe(0);
    expect(percent(0.256)).toBe("26%");
  });

  it("parses CHF input into micro-units", () => {
    expect(chfToMicro("5")).toBe(5_000_000);
    expect(chfToMicro(" 4.50 ")).toBe(4_500_000);
    expect(chfToMicro("1'250.10")).toBe(1_250_100_000);
    expect(chfToMicro("")).toBeNull();
    expect(chfToMicro("-1")).toBeNull();
    expect(chfToMicro("abc")).toBeNull();
  });

  it('takes a decimal comma, as typed in Switzerland (design §6; the walk\'s "1,50" was refused)', () => {
    expect(chfToMicro("1,50")).toBe(1_500_000);
    expect(chfToMicro("2,5")).toBe(2_500_000);
    expect(chfToMicro("CHF 0,80")).toBe(800_000);
    // Not a decimal comma: refused rather than guessed.
    expect(chfToMicro("1,250")).toBeNull();
    expect(chfToMicro("1,250.10")).toBeNull();
  });

  it("converts CHF to USD micro at the rate implied by a Money pair, else the default 0.80", () => {
    expect(chfMicroToUsdMicro(4_000_000, { usdMicro: 125_000_000, chfMicro: 100_000_000 })).toBe(
      5_000_000,
    );
    expect(chfMicroToUsdMicro(4_000_000)).toBe(5_000_000);
    expect(chfMicroToUsdMicro(4_000_000, { usdMicro: 0, chfMicro: 0 })).toBe(5_000_000);
  });
});
