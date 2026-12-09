import { costOf, usdToChfMicro } from "@forerunner/billing";
import { describe, expect, it } from "vitest";
import {
  loadSessionReviewData,
  ownSummaryText,
  parseSummaryClaims,
  reviewSession,
  sessionChecks,
} from "../src/session-review.ts";
import { type World, world } from "./helpers.ts";

/**
 * A01 fix-up 2 (never cut: money, a false sentence the person reads; ADR 0008 amendment of
 * 2026-12-09, point 1 and the amendment on a line's own figure).
 *
 * B1 (W8j-lce-reviewround): the session review's words say an amount above zero under a centime
 * as "less than CHF 0.01", as the session log says it on the line just above; nothing spent stays
 * CHF 0.00. The floor rule made it "CHF 0.00": "the ledger shows CHF 0.00" and "cost CHF 0.00
 * against an estimate of CHF 0.01" for a session that booked CHF 0.0068 (the review's bench walk at
 * 0.70) and CHF 0.0039 (at 1.25).
 *
 * B2 (W8j-lce-quotematch, rule cost-quote-anchor): a task's title is never the summary's claim.
 * The claims parser read "spent CHF 9.99" inside the paused task's quoted title "Fix: it spent CHF
 * 9.99" as the summary's own cost, filed "Summary claims a cost of CHF 9.99 but the ledger shows
 * ..." and lowered the grade to 85; a title such as "Mark 2 tasks done" claimed 2 done (a high
 * finding, the review then needs the person).
 *
 * Real prices (the billing table's Sonnet 5.5 and Haiku 5.5), rates 0.70, 0.80 and 1.25.
 */

const RATES = [0.7, 0.8, 1.25] as const;
const TITLE = "Fix: it spent CHF 9.99";
const SONNET = "claude-sonnet-5-5";
const HAIKU = "claude-haiku-5-5";

/** The summary the runner writes for that session: the paused task's sentence, then the money. */
const pausedSummary = (title: string) =>
  `"${title}" stopped at its budget of CHF 0.01: it spent less than CHF 0.01, and its next step would have gone over.\nLess than CHF 0.01.`;

async function book(
  w: World,
  rate: number,
  taskId: string,
  specialist: string,
  model: string,
  usage: { tokens_in: number; tokens_out: number },
): Promise<number> {
  const usd = costOf(usage, model);
  await w.store.run.insert({
    task_id: taskId,
    session_id: w.ids.session,
    specialist,
    model,
    provider: "fake",
    effort: "medium",
    cost_usd_micro: usd,
    duration_ms: 60_000,
    outcome: "completed",
  });
  await w.store.costLedger.record({
    human_id: w.ids.human,
    session_id: w.ids.session,
    task_id: taskId,
    kind: "api",
    usd_micro: usd,
    chf_micro: usdToChfMicro(usd, rate),
    rate_chf_per_usd: rate,
    model,
  });
  return usd;
}

async function plannedSession(
  w: World,
  taskIds: { id: string; title: string }[],
  summary: string,
  estimateUsdMicro: number,
): Promise<void> {
  await w.store.session.patch(w.ids.session, {
    reason: "planned for the test",
    author_agent: w.ids.owner,
    plan: {
      items: taskIds.map((t) => ({ taskId: t.id, title: t.title, estimateUsdMicro })),
      estimateUsdMicro: estimateUsdMicro * taskIds.length,
      summary: "",
    },
    summary,
    status: "completed",
    handoff: { paused: taskIds.map((t) => t.id) },
  });
}

describe("A01 fix-up 2 (B1): a review's figure above zero under a centime reads 'less than CHF 0.01'", () => {
  it.each(RATES)(
    "at %s: a paused session that booked under a centime, its review and its parts",
    async (rate) => {
      const w = await world();
      try {
        const task = await w.newTask({ status: "ready", title: TITLE });
        // A few Haiku calls and a short Sonnet one: under a centime at every rate, as on the bench.
        let usd = 0;
        for (let i = 0; i < 3; i++)
          usd += await book(w, rate, task.id, "coder", HAIKU, {
            tokens_in: 1_800,
            tokens_out: 240,
          });
        usd += await book(w, rate, task.id, "coder", SONNET, { tokens_in: 600, tokens_out: 90 });
        const chf = Math.round(usd * rate);
        expect(chf).toBeGreaterThan(0);
        expect(chf).toBeLessThan(10_000);
        await plannedSession(w, [task], pausedSummary(TITLE), 14_000);
        const out = await reviewSession({
          store: w.store,
          sessionId: w.ids.session,
          criticAgentId: w.ids.critic,
          chfPerUsd: rate,
        });
        expect(out.summary).toContain("cost less than CHF 0.01 against an estimate of");
        expect(out.summary).not.toContain("CHF 0.00");
        expect(out.evidence.join("\n")).toContain("cost: actual less than CHF 0.01 (ledger)");
        expect(out.evidence.join("\n")).not.toMatch(/CHF 0\.00/);
      } finally {
        await w.close();
      }
    },
  );

  it.each(RATES)(
    "at %s: the claims finding names the ledger's figure under a centime in words",
    async (rate) => {
      const w = await world();
      try {
        const task = await w.newTask({ status: "done", title: "Write the price list" });
        await book(w, rate, task.id, "coder", HAIKU, { tokens_in: 2_400, tokens_out: 300 });
        await plannedSession(w, [task], "Session completed. Done: 1. Spent CHF 5.00.", 9_000);
        const checks = sessionChecks(await loadSessionReviewData(w.store, w.ids.session));
        const claim = checks.findings.find((f) => /^Summary claims a cost/.test(f.description));
        expect(claim?.description).toBe(
          "Summary claims a cost of CHF 5.00 but the ledger shows less than CHF 0.01",
        );
      } finally {
        await w.close();
      }
    },
  );

  it.each(RATES)(
    "at %s: a part above zero whose share is under a centime reads 'less than CHF 0.01'; the parts still add up",
    async (rate) => {
      const w = await world();
      try {
        const task = await w.newTask({ status: "done", title: "Write the price list" });
        // The work under a centime, its review a little more: the work's share of the cut total is
        // nothing, the review's the whole centime(s); the work is never said as CHF 0.00.
        const work = await book(w, rate, task.id, "coder", HAIKU, {
          tokens_in: 5_000,
          tokens_out: 600,
        });
        const review = await book(w, rate, task.id, "critic", SONNET, {
          tokens_in: 4_000,
          tokens_out: 600,
        });
        expect(Math.round(work * rate)).toBeLessThan(10_000);
        expect(Math.round((work + review) * rate)).toBeGreaterThanOrEqual(10_000);
        await plannedSession(w, [task], "Done: 1.", 5_000);
        const out = await reviewSession({
          store: w.store,
          sessionId: w.ids.session,
          criticAgentId: w.ids.critic,
          chfPerUsd: rate,
        });
        expect(out.summary).toMatch(
          /cost CHF (\d+\.\d\d) \(work less than CHF 0\.01 against an estimate of less than CHF 0\.01, reviews CHF (\d+\.\d\d)\)/,
        );
        const m = /cost CHF (\d+\.\d\d) .*reviews CHF (\d+\.\d\d)\)/.exec(out.summary);
        // The review's share is the whole of the cut total: the parts add up to the cost said.
        expect(m?.[2]).toBe(m?.[1]);
        expect(out.summary).not.toContain("CHF 0.00");
      } finally {
        await w.close();
      }
    },
  );

  it("nothing spent stays CHF 0.00; an estimate under a centime is 'less than CHF 0.01'", async () => {
    const w = await world();
    try {
      const task = await w.newTask({ status: "ready", title: "Price list" });
      await plannedSession(w, [task], "Nothing ran.", 10_000);
      const out = await reviewSession({
        store: w.store,
        sessionId: w.ids.session,
        criticAgentId: w.ids.critic,
        chfPerUsd: 0.8,
      });
      // USD 0.01 at 0.80 is CHF 0.008.
      expect(out.summary).toContain("cost CHF 0.00 against an estimate of less than CHF 0.01");
    } finally {
      await w.close();
    }
  });

  // The bench walk at 1.25 (real-daemon-quote-anchor): the review's evidence said "budget CHF
  // 4.99" for the session's CHF 5.00. Each ledger row's CHF is its USD at the rate rounded on its
  // own, so tiny rows put the ledger's rate a hair under the day's, and the budget's USD read back
  // at it lost a centime. The budget is the CHF the person set.
  it.each(RATES)("at %s: the session's budget reads the CHF the person set", async (rate) => {
    const w = await world();
    try {
      const task = await w.newTask({ status: "ready", title: "Price list" });
      // Two Haiku calls of USD 0.000301 (1,810 tokens in, 240 out): each row's CHF rounded on its own.
      for (let i = 0; i < 2; i++)
        expect(
          await book(w, rate, task.id, "coder", HAIKU, { tokens_in: 1_810, tokens_out: 240 }),
        ).toBe(301);
      await plannedSession(w, [task], "Nothing to add.", 9_000);
      await w.store.session.patch(w.ids.session, {
        budget_cap_usd_micro: Math.round(5_000_000 / rate),
        budget_cap_chf_micro: 5_000_000,
        reason: "the person's budget",
        author_agent: w.ids.owner,
      });
      const data = await loadSessionReviewData(w.store, w.ids.session);
      const ledgerRate = (data.ledgerChfMicro ?? 0) / (data.ledgerUsdMicro ?? 1);
      // At 1.25 the USD read back at the ledger's rate is under CHF 5.00.
      if (rate === 1.25)
        expect(Math.round(Math.round(5_000_000 / rate) * ledgerRate)).toBeLessThan(5_000_000);
      const out = await reviewSession({
        store: w.store,
        sessionId: w.ids.session,
        criticAgentId: w.ids.critic,
        chfPerUsd: rate,
      });
      const plan = out.evidence.find((e) => e.startsWith("plan: "));
      expect(plan).toMatch(/, budget CHF 5\.00$/);
      expect(out.evidence.join("\n")).not.toContain("CHF 4.99");
    } finally {
      await w.close();
    }
  });
});

describe("A01 fix-up 2 (B2): a task's title is never the summary's claim (cost-quote-anchor)", () => {
  it("the bench's summary: the title's 'spent CHF 9.99' and the task's own sentence claim nothing", () => {
    const summary = `Session over: 1 paused. ${pausedSummary(`${TITLE} (w070)`)}`;
    expect(parseSummaryClaims(summary, [`${TITLE} (w070)`])).toEqual({});
    // A title the records no longer hold is still a quoted span, never the summary's words.
    expect(parseSummaryClaims(summary)).toEqual({});
    expect(ownSummaryText(summary)).toBe("Session over: 1 paused. Less than CHF 0.01.");
  });

  it("a title with counts, or a quote mark of its own, claims nothing; the summary's own claims are read", () => {
    expect(
      parseSummaryClaims('Did 1 task: "Mark 2 tasks done". CHF 0.40.', ["Mark 2 tasks done"]),
    ).toEqual({});
    const odd = 'Size the 5" pipe: it spent CHF 9.99';
    expect(
      parseSummaryClaims(`"${odd}" failed: the run spent CHF 7.00 on retries.\nCHF 0.40.`, [odd]),
    ).toEqual({});
    expect(parseSummaryClaims("Session completed. Done: 2. Spent CHF 5.00.", ["A"])).toEqual({
      done: 2,
      costChfMicro: 5_000_000,
    });
    expect(parseSummaryClaims("Done: 3, failed: 1. Cost: USD 1.25.")).toEqual({
      done: 3,
      failed: 1,
      costUsdMicro: 1_250_000,
    });
  });

  it("the model's quoted words and the correction an earlier answer appended claim nothing", () => {
    expect(parseSummaryClaims("It said “I spent CHF 3.00 and finished 4 tasks”.")).toEqual({});
    expect(
      parseSummaryClaims(
        'Did 1 task: "A". CHF 0.03. Corrected after the session review: by the records, 1 of the tasks the session planned or ran is done (1 of 1 planned) and it spent CHF 0.03; the summary said 2 done and a cost of CHF 9.99.',
        ["A"],
      ),
    ).toEqual({});
  });

  it.each(RATES)(
    "at %s: a paused task titled 'Fix: it spent CHF 9.99' files no cost finding and keeps the grade",
    async (rate) => {
      const w = await world();
      try {
        const task = await w.newTask({ status: "ready", title: TITLE });
        for (let i = 0; i < 2; i++)
          await book(w, rate, task.id, "coder", HAIKU, { tokens_in: 1_800, tokens_out: 240 });
        await plannedSession(w, [task], `Session over: 1 paused. ${pausedSummary(TITLE)}`, 14_000);
        const checks = sessionChecks({
          ...(await loadSessionReviewData(w.store, w.ids.session)),
          chfPerUsd: rate,
        });
        expect(checks.findings.map((f) => f.description).join("\n")).not.toMatch(/claims a cost/);
        expect(checks.metrics.claimedCostChfMicro).toBeNull();
        expect(checks.grade).toBe(100);
        expect(checks.evidence.join("\n")).toContain("no claim to check");
      } finally {
        await w.close();
      }
    },
  );

  it.each(RATES)(
    "at %s: a done task titled 'Mark 2 tasks done' is no claim of 2 done; the review needs nobody",
    async (rate) => {
      const w = await world();
      try {
        const task = await w.newTask({ status: "done", title: "Mark 2 tasks done" });
        await book(w, rate, task.id, "coder", SONNET, { tokens_in: 9_000, tokens_out: 1_200 });
        await plannedSession(w, [task], 'Did 1 task: "Mark 2 tasks done".', 60_000);
        await w.store.session.patch(w.ids.session, { handoff: {} });
        const checks = sessionChecks({
          ...(await loadSessionReviewData(w.store, w.ids.session)),
          chfPerUsd: rate,
        });
        expect(checks.metrics.claimedDone).toBeNull();
        expect(checks.findings.map((f) => f.description).join("\n")).not.toMatch(
          /claims 2 tasks done/,
        );
        expect(checks.verdict).not.toBe("human");
      } finally {
        await w.close();
      }
    },
  );
});
