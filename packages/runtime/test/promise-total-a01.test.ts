import { rowsTotal, usdWords } from "@forerunner/billing";
import { planEstimateOf, planEstimateRowsOf } from "@forerunner/critic";
import { describe, expect, it } from "vitest";
import { describeEvent } from "../src/daemon/views.ts";

/**
 * A01 with W8f-left-24 and W15-72 (never cut: money; ADR 0128). The plan card says its total as
 * its rows read, each to the nearest cent and added up ("About $0.25 for the 2 tasks." beside
 * $0.12 and $0.13), and Approve and start's start line must say the card's figure. Before, the
 * start line said the sum of the estimates instead: two tasks of $0.124 and $0.134 read "about
 * $0.25" on the card and "It promised 2 tasks, about $0.26." in the session
 * (real-daemon-start-check 'learned estimate: Approve and start's start line ...'), and the
 * review's "against an estimate of" said the start line's figure. All three now say the rows'
 * total (`rowsTotal`).
 */
describe("A01: a promise's figure is its tasks' figures as each reads, added up (W8f-left-24)", () => {
  // $0.124 and $0.134 read $0.12 and $0.13; $0.258 in all reads $0.26.
  const rowA = 124_000;
  const rowB = 134_000;
  const rows = [rowA, rowB];
  /**
   * A long plan at two price levels ($3 per million tokens in and $15 out; $1 and $5), each
   * task's estimate with its review part: twelve tasks, one of them under a cent, most of them a
   * part of a cent past a whole one.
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

  it("rowsTotal: the rows to the nearest cent, added up; under a cent in all, the exact sum", () => {
    expect(rowsTotal([124_000, 134_000])).toBe(250_000);
    expect(rowsTotal([126_000, 135_000])).toBe(270_000);
    expect(rowsTotal([444_000, 444_000, 444_000])).toBe(1_320_000);
    expect(rowsTotal([1_600, 1_600])).toBe(3_200);
    expect(rowsTotal([])).toBe(0);
  });

  it("the start line says the rows' total, $0.25, never the sum's own $0.26", () => {
    const sum = rowA + rowB;
    expect(
      describeEvent("session.promised", {
        taskIds: ["t1", "t2"],
        estimateUsdMicro: sum,
        estimatesUsdMicro: rows,
      }),
    ).toBe("It promised 2 tasks, about $0.25.");
    // A start line written before the rows were kept reads its sum.
    expect(
      describeEvent("session.promised", { taskIds: ["t1", "t2"], estimateUsdMicro: sum }),
    ).toBe("It promised 2 tasks, about $0.26.");
  });

  it("a twelve-task promise: the start line and the review say the rows' total, as the plan card adds it", () => {
    // The rows in cents: 21.81, 8.775, 1.565, 33.7125, 1.6, 14.805, 1.01, 44.505, 7.2, 0.625
    // (under a cent, so it adds none), 19.4025 and 11.25.
    const cents = 22 + 9 + 2 + 34 + 2 + 15 + 1 + 45 + 7 + 0 + 19 + 11;
    expect(cents).toBe(167);
    expect(rowsTotal(longPlan)).toBe(cents * 10_000);
    const sum = longPlan.reduce((s, u) => s + u, 0);
    // The sum's own figure would be $1.66.
    expect(sum).toBe(1_662_600);
    const ids = longPlan.map((_, i) => `t${i + 1}`);
    expect(
      describeEvent("session.promised", {
        taskIds: ids,
        estimateUsdMicro: sum,
        estimatesUsdMicro: longPlan,
      }),
    ).toBe("It promised 12 tasks, about $1.67.");
    const metrics = {
      plannedTasks: 12,
      plannedDoneTasks: 12,
      estimateUsdMicro: sum,
      estimateRowsUsdMicro: longPlan,
      actualUsdMicro: sum,
      workUsdMicro: sum,
      reviewsUsdMicro: 0,
    };
    expect(describeEvent("critic.session_review_metrics", { metrics })).toContain(
      "against an estimate of $1.67.",
    );
  });

  it("the review's measured line sets the work against the same $0.25", () => {
    const metrics = {
      plannedTasks: 2,
      plannedDoneTasks: 2,
      estimateUsdMicro: rowA + rowB,
      estimateRowsUsdMicro: rows,
      actualUsdMicro: 240_000,
      workUsdMicro: 240_000,
      reviewsUsdMicro: 0,
    };
    expect(describeEvent("critic.session_review_metrics", { metrics })).toBe(
      "Session review measured: 2 of 2 planned tasks done; the work cost $0.24 against an estimate of $0.25.",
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
 * A01 fixup1 (W8j-lce-reviewround, never cut: money; ADR 0128): the review's measured line says
 * the parts of what the session spent as shares of one total, as the log's shares are, so they
 * add up to the session's cost ($0.225 here, which reads $0.23: the work $0.19375, the reviews
 * $0.03125). Before, each was rounded on its own and the two read $0.19 and $0.03, a cent short of
 * the $0.23 spent.
 */
describe("A01 fixup1: the measured line's parts add up to what the session spent", () => {
  it("work and reviews: $0.19 and $0.04 of $0.23", () => {
    const line = describeEvent("critic.session_review_metrics", {
      metrics: {
        plannedTasks: 2,
        plannedDoneTasks: 2,
        estimateUsdMicro: 243_750,
        actualUsdMicro: 225_000,
        workUsdMicro: 193_750,
        reviewsUsdMicro: 31_250,
      },
    });
    expect(line).toBe(
      "Session review measured: 2 of 2 planned tasks done; the work cost $0.19 against an estimate of $0.24, and the reviews $0.04.",
    );
    expect(usdWords(225_000)).toBe("$0.23");
  });

  it("the planned tasks and the session's own checks: $0.19 and $0.04 of $0.23", () => {
    const line = describeEvent("critic.session_review_metrics", {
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
    });
    expect(line).toBe(
      "Session review measured: 2 of 2 planned tasks done; the planned tasks cost $0.19 against an estimate of $0.24, and the session's own checks $0.04.",
    );
  });
});
