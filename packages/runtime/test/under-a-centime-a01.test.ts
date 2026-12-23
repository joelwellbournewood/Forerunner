import { aboutUsd, costOf, formatUsd } from "@forerunner/billing";
import type { EventRow, ProjectRow } from "@forerunner/state";
import { describe, expect, it } from "vitest";
import { lastSessionBlock } from "../src/conversation/project-facts.ts";
import { describeEvent, eventView } from "../src/daemon/views.ts";
import { type ModelWatchReport, summarizeReport } from "../src/models/watch.ts";
import { criticCalibration } from "../src/notifications/producers.ts";
import { usdWords } from "../src/session/money-words.ts";

/**
 * A01 fix-up 2 (never cut: money, a false sentence the person reads; ADR 0128). An amount above
 * zero under a cent reads "less than $0.01", never "$0.00" and never "$0.01". Before, every reader
 * that printed a figure without the one helper said money that was spent as none: the critic's
 * review line in the session log ("..., 0 findings, $0.00."), the start line ("It promised 1 task,
 * about $0.00."), the line of a task made ready while a session ran, the chat's "Spent: $0.00"
 * about the last session, the calibration notice's cost and the model watch's eval cost. The
 * session review's own words are packages/critic/test/session-review-a01-fixup2.test.ts; the
 * boundary the person reads is apps/ui/test/real-daemon-quote-anchor.test.ts. Real prices (the
 * billing table's); nothing spent still reads $0.00.
 */

const HAIKU = "claude-haiku-5-5";
const SONNET = "claude-sonnet-5-5";
/** A light review: 5,000 tokens in, 600 out ($0.0008). */
const lightReview = costOf({ tokens_in: 5_000, tokens_out: 600 }, HAIKU);
/** A small task's estimate: 2,000 tokens in, 200 out ($0.006). */
const smallEstimate = costOf({ tokens_in: 2_000, tokens_out: 200 }, SONNET);

function row(type: string, payload: Record<string, unknown>, cost: number): EventRow {
  return {
    id: "ev_1",
    session_id: "sess_1",
    seq: 1,
    type,
    payload,
    cost_usd_micro: cost,
    redacted: false,
    created_at: "2026-12-09T09:00:00.000Z",
    updated_at: "2026-12-09T09:00:00.000Z",
    author_agent: null,
    author_human: null,
    version: 1,
  } as EventRow;
}

describe("A01 fix-up 2: a figure above zero under a cent reads 'less than $0.01'", () => {
  it("the prices this file leans on are under a cent and above zero", () => {
    expect(lightReview).toBe(800);
    expect(smallEstimate).toBe(6_000);
    // What the plain figure says of them, to the nearest cent: none, and a whole cent.
    expect(formatUsd(lightReview)).toBe("$0.00");
    expect(formatUsd(smallEstimate)).toBe("$0.01");
  });

  it("the one helper: usdWords, and aboutUsd for an estimate", () => {
    expect(usdWords(1)).toBe("less than $0.01");
    expect(usdWords(smallEstimate)).toBe("less than $0.01");
    expect(usdWords(9_999)).toBe("less than $0.01");
    expect(usdWords(10_000)).toBe("$0.01");
    // From a cent up, the nearest cent.
    expect(usdWords(14_999)).toBe("$0.01");
    expect(usdWords(15_000)).toBe("$0.02");
    expect(usdWords(lightReview)).toBe("less than $0.01");
    expect(usdWords(0)).toBe("$0.00");
    // An estimate: "about $X", or "less than $0.01" alone (never "about $0.00").
    expect(aboutUsd(smallEstimate)).toBe("less than $0.01");
    expect(aboutUsd(0)).toBe("about $0.00");
    // 41,200 x 2 + 6,300 x 10 = 145,400 micro-dollars.
    const big = costOf({ tokens_in: 41_200, tokens_out: 6_300 }, SONNET);
    expect(big).toBe(145_400);
    expect(aboutUsd(big)).toBe("about $0.15");
  });

  it("the critic's review line in the session log, and the place its part is said", () => {
    const view = eventView(
      row(
        "critic.review",
        {
          taskId: "task_1",
          subject: "task",
          tier: 1,
          verdict: "accept",
          grade: 92,
          findings: 0,
          costUsdMicro: lightReview,
        },
        lightReview,
      ),
    );
    expect(view.text).toBe(
      "Critic review of the task (a light review): accepted, grade 92, 0 findings, less than $0.01.",
    );
    expect(view.text).not.toContain("$0.00");
    // The session page says the line's part where its sentence says its figure.
    expect(view.costQuote).toBe("less than $0.01");
    expect(view.text.startsWith("less than $0.01", view.costQuoteAt ?? -1)).toBe(true);
    // A review that cost a cent or more keeps its figure.
    const full = costOf({ tokens_in: 60_000, tokens_out: 4_000 }, SONNET);
    const fullView = eventView(
      row(
        "critic.review",
        {
          subject: "task",
          tier: 2,
          verdict: "accept",
          grade: 91,
          findings: 0,
          costUsdMicro: full,
        },
        full,
      ),
    );
    // 60,000 x 2 + 4,000 x 10 = 160,000 micro-dollars.
    expect(full).toBe(160_000);
    expect(fullView.text.endsWith(", $0.16.")).toBe(true);
    expect(fullView.costQuote).toBe("$0.16");
  });

  it("the start line and a task made ready while the session ran", () => {
    // With its rows (the plan card's figures), and as a start line before rows were kept.
    expect(
      describeEvent("session.promised", {
        taskIds: ["t1"],
        estimateUsdMicro: smallEstimate,
        estimatesUsdMicro: [smallEstimate],
      }),
    ).toBe("It promised 1 task, less than $0.01.");
    expect(
      describeEvent("session.promised", { taskIds: ["t1"], estimateUsdMicro: smallEstimate }),
    ).toBe("It promised 1 task, less than $0.01.");
    // Two rows under a cent each, under a cent in all.
    expect(
      describeEvent("session.promised", {
        taskIds: ["t1", "t2"],
        estimateUsdMicro: smallEstimate + lightReview,
        estimatesUsdMicro: [smallEstimate, lightReview],
      }),
    ).toBe("It promised 2 tasks, less than $0.01.");
    expect(
      describeEvent("session.joined", { title: "Fix the footer", estimateUsdMicro: smallEstimate }),
    ).toBe('Took "Fix the footer", made ready while it ran (less than $0.01).');
    // A larger estimate keeps "about".
    const big = costOf({ tokens_in: 41_200, tokens_out: 6_300 }, SONNET);
    expect(
      describeEvent("session.joined", { title: "Fix the footer", estimateUsdMicro: big }),
    ).toBe('Took "Fix the footer", made ready while it ran (about $0.15).');
  });

  it("the chat's facts about the last session say its spend", () => {
    const spent = lightReview + smallEstimate;
    const block = lastSessionBlock({
      summary_cache: {
        last_session: {
          summary: '"Fix the footer" is done.\nLess than $0.01.',
          outcome: { done: [{ id: "t1", title: "Fix the footer" }], spentUsdMicro: spent },
        },
      },
    } as unknown as ProjectRow);
    expect(block.split("\n")).toContain("Spent: less than $0.01");
    expect(block).not.toContain("$0.00");
  });

  it("the calibration notice's cost", () => {
    const n = criticCalibration("human_1", {
      date: "2026-12-09",
      sessionId: null,
      catchRate: 1,
      passRate: 1,
      counts: { cleanReviewed: 1, cleanAccepted: 1, seededReviewed: 1, defectsCaught: 1 },
      model: HAIKU,
      tier: 1,
      reviews: 2,
      costUsdMicro: lightReview,
      file: null,
    });
    const text = JSON.stringify(n);
    expect(text).toContain(`Review level 1 on ${HAIKU}, 2 reviews, less than $0.01.`);
    expect(text).not.toContain("$0.00");
    const none = JSON.stringify(
      criticCalibration("human_1", {
        date: "2026-12-09",
        sessionId: null,
        model: HAIKU,
        tier: 1,
        reviews: 0,
        costUsdMicro: 0,
      }),
    );
    expect(none).toContain("0 reviews, $0.00.");
  });

  it("the model watch's summary says its eval cost", () => {
    const report = {
      generated_at: "2026-12-09T09:00:00.000Z",
      baseline_providers: [],
      providers: [],
      diff: { new_models: [], retired_models: [], repriced: [], unpriced: [] },
      evals: [{ skipped_reason: null }],
      eval_cost_usd_micro: lightReview,
      recommendations: [],
      price_list: { error: null },
      skipped: [],
    } as unknown as ModelWatchReport;
    expect(summarizeReport(report)).toContain("1 eval run(s) for less than $0.01.");
    expect(summarizeReport({ ...report, eval_cost_usd_micro: 0 })).toContain(
      "1 eval run(s) for $0.00.",
    );
  });
});
