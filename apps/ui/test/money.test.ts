import { describe, expect, it } from "vitest";
import { aboutUsd, formatMoney, percent, spendRatio } from "../src/lib/money.ts";

// How a figure is written and typed has one home, the billing package's cents.ts, and its cases
// are in packages/billing/test/money.test.ts. Here: what the screens add to it (ADR 0128).
describe("money on the screens", () => {
  it("shows a value's dollars to the nearest cent, and never $0.00 for money that was spent", () => {
    expect(formatMoney({ usdMicro: 0 })).toBe("$0.00");
    expect(formatMoney({ usdMicro: 4_986_712 })).toBe("$4.99");
    expect(formatMoney({ usdMicro: 8_000 })).toBe("less than $0.01");
    expect(aboutUsd(445_000)).toBe("about $0.45");
  });

  it("computes the spend ratio against the cap and clamps it", () => {
    const of = (micro: number) => ({ usdMicro: micro });
    expect(spendRatio(of(25_000_000), of(100_000_000))).toBe(0.25);
    expect(spendRatio(of(150_000_000), of(100_000_000))).toBe(1);
    expect(spendRatio(of(1), of(0))).toBe(0);
    expect(percent(0.256)).toBe("26%");
  });
});
