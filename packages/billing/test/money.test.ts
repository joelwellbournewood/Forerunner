import { ForerunnerError } from "@forerunner/platform";
import { describe, expect, it } from "vitest";
import {
  aboutUsd,
  amountProblem,
  amountsInWords,
  assertMicro,
  ceilToCents,
  DOLLARS_ONLY,
  floorToCents,
  formatAmount,
  formatUsd,
  formatUsdShort,
  fromCents,
  isWholeCents,
  numberHasMoreThanTwoDecimals,
  parseUsd,
  ratioOf,
  roundedApart,
  roundHalfUp,
  roundToCents,
  rowsTotal,
  shareOf,
  sumMicro,
  TWO_DECIMALS,
  toCents,
  toDecimal,
  usdMicro,
  usdWords,
  usdWordsFirst,
} from "../src/money.ts";

describe("roundHalfUp", () => {
  it("rounds ties away from zero", () => {
    expect(roundHalfUp(0.5)).toBe(1);
    expect(roundHalfUp(1.5)).toBe(2);
    expect(roundHalfUp(2.5)).toBe(3);
    expect(roundHalfUp(-0.5)).toBe(-1);
    expect(roundHalfUp(-2.5)).toBe(-3);
    expect(roundHalfUp(0.49)).toBe(0);
    expect(roundHalfUp(-0.49)).toBe(0);
    expect(Object.is(roundHalfUp(-0.2), 0)).toBe(true);
  });

  it("rejects non-finite input", () => {
    expect(() => roundHalfUp(Number.NaN)).toThrow(ForerunnerError);
    expect(() => roundHalfUp(Number.POSITIVE_INFINITY)).toThrow(/non-finite/);
  });
});

describe("micro-unit conversion", () => {
  it("converts decimals to micro-units without float noise", () => {
    expect(usdMicro(1.5)).toBe(1_500_000);
    expect(usdMicro(1.005)).toBe(1_005_000);
    expect(usdMicro(0.1 + 0.2)).toBe(300_000);
    expect(usdMicro(0.0000005)).toBe(1);
    expect(usdMicro(-0.0000005)).toBe(-1);
    expect(usdMicro(0.0000004)).toBe(0);
  });

  it("converts cents both ways", () => {
    expect(fromCents(123)).toBe(1_230_000);
    expect(toCents(1_235_000)).toBe(124);
    expect(toCents(1_234_999)).toBe(123);
    expect(() => fromCents(1.5)).toThrow(ForerunnerError);
    expect(toDecimal(2_500_000)).toBe(2.5);
  });

  it("only accepts integers as micro-units", () => {
    expect(assertMicro(5)).toBe(5);
    expect(() => assertMicro(1.5)).toThrow(/integer/);
    expect(() => assertMicro(Number.NaN)).toThrow(ForerunnerError);
    expect(() => sumMicro([1, 2.5])).toThrow(ForerunnerError);
    expect(sumMicro([1, 2, 3])).toBe(6);
  });
});

describe("a figure as a person reads it (ADR 0128)", () => {
  it("is US dollars to the nearest cent, never cut down", () => {
    expect(formatUsd(0)).toBe("$0.00");
    expect(formatUsd(1_234_567)).toBe("$1.23");
    expect(formatUsd(1_234_999)).toBe("$1.23");
    expect(formatUsd(1_235_000)).toBe("$1.24");
    expect(formatUsd(4_986_712)).toBe("$4.99");
    expect(formatUsd(449_999)).toBe("$0.45");
    expect(formatUsd(-1_500_000)).toBe("-$1.50");
    expect(formatUsd(-1_505_000)).toBe("-$1.51");
    expect(formatUsd(-4_000)).toBe("$0.00");
    expect(() => formatUsd(1.5)).toThrow(/integer/);
  });

  it("has a comma between the thousands, and no .00 where a round amount is said", () => {
    expect(formatUsd(1_250_000_000)).toBe("$1,250.00");
    expect(formatUsd(1_234_567_890_000)).toBe("$1,234,567.89");
    expect(formatAmount(1_250_000_000)).toBe("1,250.00");
    expect(formatUsdShort(5_000_000)).toBe("$5");
    expect(formatUsdShort(1_250_500_000)).toBe("$1,250.50");
  });

  it("never says $0.00 for money that was spent, and never says less than about", () => {
    expect(usdWords(0)).toBe("$0.00");
    expect(usdWords(1)).toBe("less than $0.01");
    expect(usdWords(9_999)).toBe("less than $0.01");
    expect(usdWords(10_000)).toBe("$0.01");
    expect(usdWords(15_000)).toBe("$0.02");
    expect(usdWordsFirst(4_000)).toBe("Less than $0.01");
    expect(usdWordsFirst(400_000)).toBe("$0.40");
    expect(aboutUsd(400_000)).toBe("about $0.40");
    expect(aboutUsd(4_000)).toBe("less than $0.01");
  });

  it("an amount the app offers to spend is made whole cents first", () => {
    expect(floorToCents(4_986_712)).toBe(4_980_000);
    expect(floorToCents(4_980_000)).toBe(4_980_000);
    expect(floorToCents(9_999)).toBe(0);
    expect(floorToCents(-15_000)).toBe(-10_000);
    expect(ceilToCents(4_980_001)).toBe(4_990_000);
    expect(ceilToCents(4_980_000)).toBe(4_980_000);
    expect(roundToCents(15_000)).toBe(20_000);
    expect(roundToCents(14_999)).toBe(10_000);
    expect(isWholeCents(4_980_000)).toBe(true);
    expect(isWholeCents(15_000)).toBe(false);
    expect(() => floorToCents(1.5)).toThrow(/integer/);
  });

  it("a list whose figures read as another total than theirs is known, so the screen says why", () => {
    // Three times $0.015 reads three times $0.02, beside $0.05 (F113, F123: each keeps its own).
    expect(roundedApart([15_000, 15_000, 15_000], 45_000)).toBe(true);
    expect(roundedApart([20_000, 30_000], 50_000)).toBe(false);
    // "less than $0.01" beside "$3.00", under "$3.01".
    expect(roundedApart([6_000, 3_000_000], 3_006_000)).toBe(true);
    // Under a cent, in one row or in three: nothing on the screen differs (the review of
    // 2026-12-23: a session of $0.004 had the line about rounding).
    expect(roundedApart([4_000], 4_000)).toBe(false);
    expect(roundedApart([4_000, 4_000, 4_000], 12_000)).toBe(false);
    // A list that does not hold the whole total is no rounding matter.
    expect(roundedApart([15_000], 45_000)).toBe(false);
  });

  it("a total beside its rows is the sum of what the rows say", () => {
    // $0.13 and $0.13: the total says $0.26, not the $0.25 of the exact sum.
    expect(rowsTotal([125_000, 125_000])).toBe(260_000);
    expect(rowsTotal([125_000, 4_000])).toBe(130_000);
    expect(rowsTotal([4_000, 4_000])).toBe(8_000);
    expect(rowsTotal([])).toBe(0);
  });
});

describe("an amount as a person types it (ADR 0128)", () => {
  it.each([
    ["5", 5_000_000],
    [" 4.50 ", 4_500_000],
    ["$5", 5_000_000],
    ["USD 5.50", 5_500_000],
    ["5.50 dollars", 5_500_000],
    ["1,50", 1_500_000],
    ["2,5", 2_500_000],
    ["1,250", 1_250_000_000],
    ["1,250.10", 1_250_100_000],
    ["1'250.10", 1_250_100_000],
    [".5", 500_000],
    ["0", 0],
  ])("%s is %i micro-dollars", (typed, micro) => {
    expect(parseUsd(typed)).toBe(micro);
    expect(amountProblem(typed)).toBeNull();
  });

  it.each(["", "abc", "-1", "5 or 6", "1,2,3", "1,250,50", "12,50,000"])(
    "%j is no amount",
    (typed) => {
      expect(parseUsd(typed)).toBeNull();
      expect(amountProblem(typed)).toBeNull();
    },
  );

  it.each(["0.015", "0,015", "0,0155", "$4.986", "0.001", "0.250"])(
    "%s names no cent and is refused",
    (typed) => {
      expect(parseUsd(typed)).toBeNull();
      expect(amountProblem(typed)).toBe(TWO_DECIMALS);
    },
  );

  it("a point before three digits could be thousands or cents: both are named, neither is taken", () => {
    expect(parseUsd("1.250")).toBeNull();
    expect(amountProblem("1.250")).toBe('"1.250" could be $1,250 or $1.25. Type the one you mean.');
    expect(amountProblem("$2.000")).toBe(
      '"$2.000" could be $2,000 or $2.00. Type the one you mean.',
    );
  });

  it.each([
    "CHF 5",
    "5 francs",
    "5 Franken",
    "€5",
    "20 euros",
    "£3",
    "5 eur",
    "20 Fr.",
    "Fr. 20",
    "sfr 20",
  ])("%s is another currency: it is never taken as dollars", (typed) => {
    expect(parseUsd(typed)).toBeNull();
    expect(amountProblem(typed)).toBe(DOLLARS_ONLY);
  });

  it("a number with more than two decimals is told from float noise", () => {
    expect(numberHasMoreThanTwoDecimals(0.015)).toBe(true);
    expect(numberHasMoreThanTwoDecimals(0.29)).toBe(false);
    expect(numberHasMoreThanTwoDecimals(1250)).toBe(false);
  });

  it.each([
    ["gib ihm 0,015 Dollar", "gib ihm 0.015 dollars"],
    ["give it $1,250 tonight", "give it 1250 dollars tonight"],
    ["set it to 1,250", "set it to 1250"],
    ["set it to 1,250.50", "set it to 1250.50"],
    ["set it to 1,5", "set it to 1,5"],
    ["give it 20 usd", "give it 20 dollars"],
    ["give it US$5,50", "give it 5.50 dollars"],
    ["give it 5 dollars", "give it 5 dollars"],
    ["give it €20", "give it 20 €"],
    ["give it CHF 20", "give it 20 CHF"],
    ["give it 20 francs", "give it 20 francs"],
    ["set it to 50 cents", "set it to 0.50 dollars"],
    ["give the game 5 cents", "give the game 0.05 dollars"],
    ["give it 5 bucks", "give it 5 dollars"],
    ["set it to 2k", "set it to 2000"],
    ["give it $2.5k", "give it 2500 dollars"],
    ["set it to 1 250", "set it to 1250"],
    ["give it 1'250 dollars", "give it 1250 dollars"],
    // Not one number: a project's name before the amount, a name with a k in it.
    ["give Phase 2 100 dollars", "give Phase 2 100 dollars"],
    ["start working on 2k images", "start working on 2k images"],
  ])("a sentence's amounts read one way: %s", (typed, read) => {
    expect(amountsInWords(typed)).toBe(read);
  });
});

describe("shares", () => {
  it("computes shares and ratios", () => {
    expect(shareOf(1_000_000, 0.2)).toBe(200_000);
    expect(shareOf(5, 0.5)).toBe(3);
    expect(ratioOf(800_000, 1_000_000)).toBe(0.8);
    expect(() => ratioOf(1, 0)).toThrow(ForerunnerError);
  });
});
