import { rowsTotal, usdToChfMicro } from "@forerunner/billing";
import { planEstimateOf, planEstimateRowsOf } from "@forerunner/critic";
import { describe, expect, it } from "vitest";
import { describeEvent } from "../src/daemon/views.ts";

/**
 * A01 with W8f-left-24 and W15-72 (never cut: money; ADR 0008 amendment of 2026-12-09). The plan
 * card says its total as its rows read, each cut to whole centimes and added up ("About CHF 0.25
 * for the 2 tasks." beside CHF 0.12 and CHF 0.13), and Approve and start's start line must say
 * the card's figure. Before, the start line cut the sum of the estimates instead: two tasks of
 * CHF 0.1255 and CHF 0.1350 (USD 0.156875 and USD 0.16875 at 0.80) read "about CHF 0.25" on the
 * card and "It promised 2 tasks, about CHF 0.26." in the session (real-daemon-start-check
 * 'learned estimate: Approve and start's start line ...'), and the review's "against an
 * estimate of" said the start line's figure. All three now say the rows' total (`rowsTotal`).
 */
describe("A01: a promise's figure is its tasks' figures as each reads, added up (W8f-left-24)", () => {
  // USD at 0.80: CHF 0.1255 and CHF 0.1350, CHF 0.2605 in all.
  const rowA = 156_875;
  const rowB = 168_750;
  const rows = [rowA, rowB];
  /**
   * A long plan at real prices (Sonnet 5.5: USD 3 per million tokens in, 15 out; Haiku 5.5: 1 and
   * 5), each task's estimate with its review part: twelve tasks, several of them a half-centime
   * or a part of a centime past a whole one at some rate.
   */
  const tokensAndPrices: [number, number, number, number][] = [
    [41_200, 6_300, 3, 15],
    [18_750, 2_100, 3, 15],
    [9_400, 1_250, 1, 5],
    [63_000, 9_875, 3, 15],
    [12_500, 700, 1, 5],
    [27_300, 4_410, 3, 15],
    [5_200, 980, 1, 5],
    [88_100, 12_050, 3, 15],
    [14_000, 2_000, 3, 15],
    [3_125, 625, 1, 5],
    [36_900, 5_555, 3, 15],
    [21_875, 3_125, 3, 15],
  ];
  const longPlan = tokensAndPrices.map(
    ([tokensIn, tokensOut, priceIn, priceOut]) => tokensIn * priceIn + tokensOut * priceOut,
  );
  /** What the rows say at a rate, each cut to whole centimes on its own, in centimes. */
  const centimesOfRows = (usd: readonly number[], rate: number) =>
    usd.reduce((s, u) => s + Math.floor(usdToChfMicro(u, rate) / 10_000), 0);

  it("rowsTotal: the rows cut to whole centimes, added up; under a centime in all, the exact sum", () => {
    expect(rowsTotal([125_500, 135_000])).toBe(250_000);
    expect(rowsTotal([444_000, 444_000, 444_000])).toBe(1_320_000);
    expect(rowsTotal([1_600, 1_600])).toBe(3_200);
    expect(rowsTotal([])).toBe(0);
  });

  it("the start line says the rows' total, CHF 0.25, never the sum cut (CHF 0.26)", () => {
    const sum = rowA + rowB;
    expect(
      describeEvent(
        "session.promised",
        { taskIds: ["t1", "t2"], estimateUsdMicro: sum, estimatesUsdMicro: rows },
        0.8,
      ),
    ).toBe("It promised 2 tasks, about CHF 0.25.");
    // A start line written before the rows were kept reads its sum, cut, as before.
    expect(
      describeEvent("session.promised", { taskIds: ["t1", "t2"], estimateUsdMicro: sum }, 0.8),
    ).toBe("It promised 2 tasks, about CHF 0.26.");
  });

  for (const rate of [0.7, 0.8, 1.25])
    it(`a twelve-task promise at ${rate}: the start line and the review say the rows' total, as the plan card adds it`, () => {
      const cents = centimesOfRows(longPlan, rate);
      const words = `CHF ${(cents / 100).toFixed(2)}`;
      const sum = longPlan.reduce((s, u) => s + u, 0);
      const ids = longPlan.map((_, i) => `t${i + 1}`);
      expect(
        describeEvent(
          "session.promised",
          { taskIds: ids, estimateUsdMicro: sum, estimatesUsdMicro: longPlan },
          rate,
        ),
      ).toBe(`It promised 12 tasks, about ${words}.`);
      const metrics = {
        plannedTasks: 12,
        plannedDoneTasks: 12,
        estimateUsdMicro: sum,
        estimateRowsUsdMicro: longPlan,
        actualUsdMicro: sum,
        workUsdMicro: sum,
        reviewsUsdMicro: 0,
      };
      expect(describeEvent("critic.session_review_metrics", { metrics }, rate)).toContain(
        `against an estimate of ${words}.`,
      );
      // The rows' total is never more than the sum cut, and at most one centime a row below it.
      const cut = Math.floor(usdToChfMicro(sum, rate) / 10_000);
      expect(cents).toBeLessThanOrEqual(cut);
      expect(cut - cents).toBeLessThan(longPlan.length);
    });

  it("the review's measured line sets the work against the same CHF 0.25", () => {
    const metrics = {
      plannedTasks: 2,
      plannedDoneTasks: 2,
      estimateUsdMicro: rowA + rowB,
      estimateRowsUsdMicro: rows,
      actualUsdMicro: 300_000,
      workUsdMicro: 300_000,
      reviewsUsdMicro: 0,
    };
    expect(describeEvent("critic.session_review_metrics", { metrics }, 0.8)).toBe(
      "Session review measured: 2 of 2 planned tasks done; the work cost CHF 0.24 against an estimate of CHF 0.25.",
    );
  });

  it("the review's rows are the promise's, then each task that joined it once", () => {
    const plan = {
      promise: {
        taskIds: ["t1", "t2"],
        estimateUsdMicro: rowA + rowB,
        estimatesUsdMicro: rows,
      },
    };
    const items = [
      { taskId: "t1", estimateUsdMicro: rowA },
      { taskId: "t2", estimateUsdMicro: rowB },
      { taskId: "t3", estimateUsdMicro: 40_000 },
      { taskId: "t3", estimateUsdMicro: 40_000, again: true },
    ];
    const got = planEstimateRowsOf(plan, items);
    expect(got).toEqual([...rows, 40_000]);
    // The rows add up to the figure the review measures against.
    expect((got ?? []).reduce((s, r) => s + r, 0)).toBe(planEstimateOf(plan, items));
    // A promise written before it carried its rows: none, the total reads as before.
    expect(
      planEstimateRowsOf({ promise: { taskIds: ["t1"], estimateUsdMicro: rowA } }, items),
    ).toBeUndefined();
  });
});

/**
 * A01 fixup1 (W8j-lce-reviewround, never cut: money; ADR 0008 amendment of 2026-12-09): the
 * review's measured line says the parts of what the session spent as shares of one total, cut to
 * whole centimes as the log's shares are, so they add up to the session's cost (CHF 0.18 here:
 * the work USD 0.19375 is CHF 0.155 at 0.80, the reviews USD 0.03125 CHF 0.025). Before, each was
 * cut on its own and the two read CHF 0.15 and CHF 0.02, a centime short of the CHF 0.18 spent.
 */
describe("A01 fixup1: the measured line's parts add up to what the session spent", () => {
  const spentCentimes = Math.floor(usdToChfMicro(225_000, 0.8) / 10_000);

  it("work and reviews: CHF 0.15 and CHF 0.03 of CHF 0.18", () => {
    const line = describeEvent(
      "critic.session_review_metrics",
      {
        metrics: {
          plannedTasks: 2,
          plannedDoneTasks: 2,
          estimateUsdMicro: 243_750,
          actualUsdMicro: 225_000,
          workUsdMicro: 193_750,
          reviewsUsdMicro: 31_250,
        },
      },
      0.8,
    );
    expect(line).toBe(
      "Session review measured: 2 of 2 planned tasks done; the work cost CHF 0.15 against an estimate of CHF 0.19, and the reviews CHF 0.03.",
    );
    expect(15 + 3).toBe(spentCentimes);
  });

  it("the planned tasks and the session's own checks: CHF 0.15 and CHF 0.03 of CHF 0.18", () => {
    const line = describeEvent(
      "critic.session_review_metrics",
      {
        metrics: {
          plannedTasks: 2,
          plannedDoneTasks: 2,
          counts: "all",
          estimateUsdMicro: 243_750,
          estimateRowsUsdMicro: [109_375, 134_375],
          actualUsdMicro: 225_000,
          tasksUsdMicro: 193_750,
          otherUsdMicro: 31_250,
        },
      },
      0.8,
    );
    expect(line).toBe(
      "Session review measured: 2 of 2 planned tasks done; the planned tasks cost CHF 0.15 against an estimate of CHF 0.18, and the session's own checks CHF 0.03.",
    );
  });
});
