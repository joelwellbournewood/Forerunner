import { costOf, formatChf, usdToChfMicro } from "@forerunner/billing";
import type { EventRow, ProjectRow } from "@forerunner/state";
import { describe, expect, it } from "vitest";
import { lastSessionBlock } from "../src/conversation/project-facts.ts";
import { describeEvent, eventView } from "../src/daemon/views.ts";
import { type ModelWatchReport, summarizeReport } from "../src/models/watch.ts";
import { chfMicroWords, chfWordsAt } from "../src/money-words.ts";
import { criticCalibration } from "../src/notifications/producers.ts";

/**
 * A01 fix-up 2 (never cut: money, a false sentence the person reads; ADR 0008 amendment of
 * 2026-12-09, point 1). The floor rule cut an amount of 5,000 to 9,999 micro-CHF to "CHF 0.00"
 * where it had read "CHF 0.01" (half-up), so every reader that printed a figure without
 * `moneyWords` said money that was spent as none: the critic's review line in the session log
 * ("..., 0 findings, CHF 0.00."), the start line ("It promised 1 task, about CHF 0.00."), the line
 * of a task made ready while a session ran, the chat's "Spent: CHF 0.00" about the last session,
 * the calibration notice's cost and the model watch's eval cost. The session review's own words
 * are packages/critic/test/session-review-a01-fixup2.test.ts; the boundary the person reads is
 * apps/ui/test/real-daemon-quote-anchor.test.ts. Real prices (the billing table's Haiku 5.5 and
 * Sonnet 5.5), the rates 0.70, 0.80 and 1.25; nothing spent still reads CHF 0.00.
 */

const RATES = [0.7, 0.8, 1.25] as const;
const HAIKU = "claude-haiku-5-5";
const SONNET = "claude-sonnet-5-5";
/** A light review on Haiku: 5,000 tokens in, 600 out (USD 0.0008, under a centime at each rate). */
const lightReview = costOf({ tokens_in: 5_000, tokens_out: 600 }, HAIKU);
/** A small task's estimate on Sonnet: 2,000 tokens in, 200 out (USD 0.006). */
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

describe("A01 fix-up 2: a figure above zero under a centime reads 'less than CHF 0.01'", () => {
  it("the prices this file leans on are under a centime at every rate, and above zero", () => {
    expect(lightReview).toBe(800);
    expect(smallEstimate).toBe(6_000);
    for (const rate of RATES) {
      for (const usd of [lightReview, smallEstimate]) {
        const chf = usdToChfMicro(usd, rate);
        expect(chf, `${usd} at ${rate}`).toBeGreaterThan(0);
        expect(chf, `${usd} at ${rate}`).toBeLessThan(10_000);
        expect(formatChf(chf)).toBe("CHF 0.00");
      }
    }
  });

  it.each(RATES)("the one helper: chfMicroWords and chfWordsAt, at %s", (rate) => {
    const chf = usdToChfMicro(lightReview, rate);
    expect(chfMicroWords(chf)).toBe("less than CHF 0.01");
    expect(chfMicroWords(0)).toBe("CHF 0.00");
    expect(chfMicroWords(9_999)).toBe("less than CHF 0.01");
    expect(chfMicroWords(10_000)).toBe("CHF 0.01");
    // A half-centime past a whole one is cut, never rounded up.
    expect(chfMicroWords(15_000)).toBe("CHF 0.01");
    expect(chfWordsAt(lightReview, rate)).toBe("less than CHF 0.01");
    expect(chfWordsAt(0, rate)).toBe("CHF 0.00");
    // An estimate: "about CHF x", or "less than CHF 0.01" alone (never "about CHF 0.00").
    expect(chfWordsAt(smallEstimate, rate, "about")).toBe("less than CHF 0.01");
    expect(chfWordsAt(0, rate, "about")).toBe("about CHF 0.00");
    const big = costOf({ tokens_in: 41_200, tokens_out: 6_300 }, SONNET);
    expect(chfWordsAt(big, rate, "about")).toBe(`about ${formatChf(usdToChfMicro(big, rate))}`);
  });

  it.each(RATES)(
    "the critic's review line in the session log, and the place its part is said, at %s",
    (rate) => {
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
        rate,
      );
      expect(view.text).toBe(
        "Critic review of the task (a light review): accepted, grade 92, 0 findings, less than CHF 0.01.",
      );
      expect(view.text).not.toContain("CHF 0.00");
      // The session page says the line's part where its sentence says its figure.
      expect(view.costQuote).toBe("less than CHF 0.01");
      expect(view.text.startsWith("less than CHF 0.01", view.costQuoteAt ?? -1)).toBe(true);
      // A review that cost a centime or more keeps its figure.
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
        rate,
      );
      const figure = formatChf(usdToChfMicro(full, rate));
      expect(fullView.text.endsWith(`, ${figure}.`)).toBe(true);
      expect(fullView.costQuote).toBe(figure);
    },
  );

  it.each(RATES)("the start line and a task made ready while the session ran, at %s", (rate) => {
    // With its rows (the plan card's figures), and as a start line before rows were kept.
    expect(
      describeEvent(
        "session.promised",
        { taskIds: ["t1"], estimateUsdMicro: smallEstimate, estimatesUsdMicro: [smallEstimate] },
        rate,
      ),
    ).toBe("It promised 1 task, less than CHF 0.01.");
    expect(
      describeEvent("session.promised", { taskIds: ["t1"], estimateUsdMicro: smallEstimate }, rate),
    ).toBe("It promised 1 task, less than CHF 0.01.");
    // Two rows under a centime each, under a centime in all.
    expect(
      describeEvent(
        "session.promised",
        {
          taskIds: ["t1", "t2"],
          estimateUsdMicro: smallEstimate + lightReview,
          estimatesUsdMicro: [smallEstimate, lightReview],
        },
        rate,
      ),
    ).toBe("It promised 2 tasks, less than CHF 0.01.");
    expect(
      describeEvent(
        "session.joined",
        { title: "Fix the footer", estimateUsdMicro: smallEstimate },
        rate,
      ),
    ).toBe('Took "Fix the footer", made ready while it ran (less than CHF 0.01).');
    // A larger estimate keeps "about".
    const big = costOf({ tokens_in: 41_200, tokens_out: 6_300 }, SONNET);
    expect(
      describeEvent("session.joined", { title: "Fix the footer", estimateUsdMicro: big }, rate),
    ).toBe(
      `Took "Fix the footer", made ready while it ran (about ${formatChf(usdToChfMicro(big, rate))}).`,
    );
  });

  it.each(RATES)("the chat's facts about the last session say its spend, at %s", (rate) => {
    const spent = usdToChfMicro(lightReview + smallEstimate, rate);
    const block = lastSessionBlock({
      summary_cache: {
        last_session: {
          summary: '"Fix the footer" is done.\nLess than CHF 0.01.',
          outcome: { done: [{ id: "t1", title: "Fix the footer" }], spentChfMicro: spent },
        },
      },
    } as unknown as ProjectRow);
    expect(block.split("\n")).toContain("Spent: less than CHF 0.01");
    expect(block).not.toContain("CHF 0.00");
  });

  it.each(RATES)("the calibration notice's cost, at %s", (rate) => {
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
      chfPerUsd: rate,
      file: null,
    });
    const text = JSON.stringify(n);
    expect(text).toContain(`Review level 1 on ${HAIKU}, 2 reviews, less than CHF 0.01.`);
    expect(text).not.toContain("CHF 0.00");
    const none = JSON.stringify(
      criticCalibration("human_1", {
        date: "2026-12-09",
        sessionId: null,
        model: HAIKU,
        tier: 1,
        reviews: 0,
        costUsdMicro: 0,
        chfPerUsd: rate,
      }),
    );
    expect(none).toContain("0 reviews, CHF 0.00.");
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
    expect(summarizeReport(report)).toContain("1 eval run(s) for less than CHF 0.01.");
    expect(summarizeReport({ ...report, eval_cost_usd_micro: 0 })).toContain(
      "1 eval run(s) for CHF 0.00.",
    );
  });
});
