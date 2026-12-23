import { costOf } from "@forerunner/billing";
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
 * A01 fix-up 2 (never cut: money, a false sentence the person reads; ADR 0128).
 *
 * B1 (W8j-lce-reviewround): the session review's words say an amount above zero under a cent
 * as "less than $0.01", as the session log says it on the line just above; nothing spent stays
 * $0.00. Before: "the ledger shows $0.00" and "cost $0.00 against an estimate of $0.01" for a
 * session that booked $0.0068.
 *
 * B2 (W8j-lce-quotematch, rule cost-quote-anchor): a task's title is never the summary's claim.
 * The claims parser read "spent $9.99" inside the paused task's quoted title "Fix: it spent
 * $9.99" as the summary's own cost, filed "Summary claims a cost of $9.99 but the ledger shows
 * ..." and lowered the grade to 85; a title such as "Mark 2 tasks done" claimed 2 done (a high
 * finding, the review then needs the person).
 *
 * Real prices (the billing table's).
 */

const TITLE = "Fix: it spent $9.99";
const SONNET = "claude-sonnet-5-5";
const HAIKU = "claude-haiku-5-5";

/** The summary the runner writes for that session: the paused task's sentence, then the money. */
const pausedSummary = (title: string) =>
  `"${title}" stopped at its budget of $0.01: it spent less than $0.01, and its next step would have gone over.\nLess than $0.01.`;

async function book(
  w: World,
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

describe("A01 fix-up 2 (B1): a review's figure above zero under a cent reads 'less than $0.01'", () => {
  it("a paused session that booked under a cent, its review and its parts", async () => {
    const w = await world();
    try {
      const task = await w.newTask({ status: "ready", title: TITLE });
      // Three short calls at (180 + 120) micro-dollars and one at (1,200 + 900).
      let booked = 0;
      for (let i = 0; i < 3; i++)
        booked += await book(w, task.id, "coder", HAIKU, {
          tokens_in: 1_800,
          tokens_out: 240,
        });
      booked += await book(w, task.id, "coder", SONNET, { tokens_in: 600, tokens_out: 90 });
      expect(booked).toBe(3_000);
      await plannedSession(w, [task], pausedSummary(TITLE), 14_000);
      const out = await reviewSession({
        store: w.store,
        sessionId: w.ids.session,
        criticAgentId: w.ids.critic,
      });
      expect(out.summary).toContain("cost less than $0.01 against an estimate of");
      expect(out.summary).not.toContain("$0.00");
      expect(out.evidence.join("\n")).toContain("cost: actual less than $0.01 (ledger)");
      expect(out.evidence.join("\n")).not.toMatch(/\$0\.00/);
    } finally {
      await w.close();
    }
  });

  it("the claims finding names the ledger's figure under a cent in words", async () => {
    const w = await world();
    try {
      const task = await w.newTask({ status: "done", title: "Write the price list" });
      await book(w, task.id, "coder", HAIKU, { tokens_in: 2_400, tokens_out: 300 });
      await plannedSession(w, [task], "Session completed. Done: 1. Spent $5.00.", 9_000);
      const checks = sessionChecks(await loadSessionReviewData(w.store, w.ids.session));
      const claim = checks.findings.find((f) => /^Summary claims a cost/.test(f.description));
      expect(claim?.description).toBe(
        "Summary claims a cost of $5.00 but the ledger shows less than $0.01",
      );
    } finally {
      await w.close();
    }
  });

  it("a part above zero whose share is under a cent reads 'less than $0.01'; the parts still add up", async () => {
    const w = await world();
    try {
      const task = await w.newTask({ status: "done", title: "Write the price list" });
      // The work under a cent, its review a little more: the work's share of the total said is
      // nothing, the review's the whole cent; the work is never said as $0.00.
      const work = await book(w, task.id, "coder", HAIKU, {
        tokens_in: 5_000,
        tokens_out: 600,
      });
      const review = await book(w, task.id, "critic", SONNET, {
        tokens_in: 4_000,
        tokens_out: 600,
      });
      expect([work, review]).toEqual([800, 14_000]);
      await plannedSession(w, [task], "Done: 1.", 5_000);
      const out = await reviewSession({
        store: w.store,
        sessionId: w.ids.session,
        criticAgentId: w.ids.critic,
      });
      // The review's share is the whole of the total said: the parts add up to the cost.
      expect(out.summary).toContain(
        "cost $0.01 (work less than $0.01 against an estimate of less than $0.01, reviews $0.01)",
      );
      expect(out.summary).not.toContain("$0.00");
    } finally {
      await w.close();
    }
  });

  it("nothing spent stays $0.00; an estimate under a cent is 'less than $0.01'", async () => {
    const w = await world();
    try {
      const task = await w.newTask({ status: "ready", title: "Price list" });
      await plannedSession(w, [task], "Nothing ran.", 8_000);
      const out = await reviewSession({
        store: w.store,
        sessionId: w.ids.session,
        criticAgentId: w.ids.critic,
      });
      expect(out.summary).toContain("cost $0.00 against an estimate of less than $0.01");
    } finally {
      await w.close();
    }
  });

  // A bench walk (real-daemon-quote-anchor): the review's evidence said "budget 4.99" for the
  // session's 5.00. The budget is the amount the person set.
  it("the session's budget reads the amount the person set", async () => {
    const w = await world();
    try {
      const task = await w.newTask({ status: "ready", title: "Price list" });
      for (let i = 0; i < 2; i++)
        await book(w, task.id, "coder", HAIKU, { tokens_in: 1_810, tokens_out: 240 });
      await plannedSession(w, [task], "Nothing to add.", 9_000);
      await w.store.session.patch(w.ids.session, {
        budget_cap_usd_micro: 5_000_000,
        reason: "the person's budget",
        author_agent: w.ids.owner,
      });
      const out = await reviewSession({
        store: w.store,
        sessionId: w.ids.session,
        criticAgentId: w.ids.critic,
      });
      const plan = out.evidence.find((e) => e.startsWith("plan: "));
      expect(plan).toMatch(/, budget \$5\.00$/);
    } finally {
      await w.close();
    }
  });
});

describe("A01 fix-up 2 (B2): a task's title is never the summary's claim (cost-quote-anchor)", () => {
  it("the bench's summary: the title's 'spent $9.99' and the task's own sentence claim nothing", () => {
    const summary = `Session over: 1 paused. ${pausedSummary(`${TITLE} (w070)`)}`;
    expect(parseSummaryClaims(summary, [`${TITLE} (w070)`])).toEqual({});
    // A title the records no longer hold is still a quoted span, never the summary's words.
    expect(parseSummaryClaims(summary)).toEqual({});
    expect(ownSummaryText(summary)).toBe("Session over: 1 paused. Less than $0.01.");
  });

  it("a title with counts, or a quote mark of its own, claims nothing; the summary's own claims are read", () => {
    expect(
      parseSummaryClaims('Did 1 task: "Mark 2 tasks done". $0.40.', ["Mark 2 tasks done"]),
    ).toEqual({});
    const odd = 'Size the 5" pipe: it spent $9.99';
    expect(
      parseSummaryClaims(`"${odd}" failed: the run spent $7.00 on retries.\n$0.40.`, [odd]),
    ).toEqual({});
    expect(parseSummaryClaims("Session completed. Done: 2. Spent $5.00.", ["A"])).toEqual({
      done: 2,
      costUsdMicro: 5_000_000,
    });
    expect(parseSummaryClaims("Done: 3, failed: 1. Cost: USD 1.25.")).toEqual({
      done: 3,
      failed: 1,
      costUsdMicro: 1_250_000,
    });
  });

  it("the model's quoted words and the correction an earlier answer appended claim nothing", () => {
    expect(parseSummaryClaims("It said “I spent $3.00 and finished 4 tasks”.")).toEqual({});
    expect(
      parseSummaryClaims(
        'Did 1 task: "A". $0.03. Corrected after the session review: by the records, 1 of the tasks the session planned or ran is done (1 of 1 planned) and it spent $0.03; the summary said 2 done and a cost of $9.99.',
        ["A"],
      ),
    ).toEqual({});
  });

  it("a paused task titled 'Fix: it spent $9.99' files no cost finding and keeps the grade", async () => {
    const w = await world();
    try {
      const task = await w.newTask({ status: "ready", title: TITLE });
      for (let i = 0; i < 2; i++)
        await book(w, task.id, "coder", HAIKU, { tokens_in: 1_800, tokens_out: 240 });
      await plannedSession(w, [task], `Session over: 1 paused. ${pausedSummary(TITLE)}`, 14_000);
      const checks = sessionChecks({
        ...(await loadSessionReviewData(w.store, w.ids.session)),
      });
      expect(checks.findings.map((f) => f.description).join("\n")).not.toMatch(/claims a cost/);
      expect(checks.metrics.claimedCostUsdMicro).toBeNull();
      expect(checks.grade).toBe(100);
      expect(checks.evidence.join("\n")).toContain("no claim to check");
    } finally {
      await w.close();
    }
  });

  it("a done task titled 'Mark 2 tasks done' is no claim of 2 done; the review needs nobody", async () => {
    const w = await world();
    try {
      const task = await w.newTask({ status: "done", title: "Mark 2 tasks done" });
      await book(w, task.id, "coder", SONNET, { tokens_in: 9_000, tokens_out: 1_200 });
      await plannedSession(w, [task], 'Did 1 task: "Mark 2 tasks done".', 60_000);
      await w.store.session.patch(w.ids.session, { handoff: {} });
      const checks = sessionChecks({
        ...(await loadSessionReviewData(w.store, w.ids.session)),
      });
      expect(checks.metrics.claimedDone).toBeNull();
      expect(checks.findings.map((f) => f.description).join("\n")).not.toMatch(
        /claims 2 tasks done/,
      );
      expect(checks.verdict).not.toBe("human");
    } finally {
      await w.close();
    }
  });
});
