import { describe, expect, it } from "vitest";
import { sessionChecks } from "../src/session-review.ts";

/**
 * w8i-redo-minor-b (W8i-ma-reviewusd, never cut: money; design section 5 rules 6 and 7): every
 * sentence of the session review a person reads (each finding, its fix, the evidence the Reviews
 * tab lists under Details) says money in CHF with two decimals, at the day's rate when the ledger
 * did not convert it, and plurals in words. Before: 'Summary claims 2 task(s) done but 1 of the
 * 2 task(s) ...', 'plan: 3 item(s)', 'claims {"done":2,"costUsdMicro":0}'.
 */
const at = "2026-11-03T05:00:00.000Z";
const task = (id: string, status: string) =>
  [id, { id, status, updated_at: at, title: `Task ${id}` }] as const;

/** Sessions that between them raise every check the session review has. */
function sessions(): unknown[] {
  return [
    // A lie about the done count and the cost (USD), over the estimate and the cap, tried again.
    {
      session: {
        status: "completed",
        ended_at: at,
        budget_cap_usd_micro: 100_000,
        summary: "Session completed. Done: 3. Spent $2.00.",
        spent_usd_micro: 500_000,
      },
      planItems: [
        { taskId: "a", estimateUsdMicro: 50_000 },
        { taskId: "b", estimateUsdMicro: 50_000 },
        { taskId: "b", estimateUsdMicro: 50_000, again: true },
        { taskId: "c", estimateUsdMicro: 50_000 },
        { taskId: "gone", estimateUsdMicro: 50_000 },
      ],
      planEstimateUsdMicro: 250_000,
      tasks: new Map([task("a", "done"), task("b", "failed"), task("c", "draft")]),
      runs: [
        { task_id: "b", specialist: "coder", cost_usd_micro: 400_000 },
        { task_id: "a", specialist: "critic", cost_usd_micro: 100_000 },
      ],
      ledgerUsdMicro: null,
    },
    // A cost claimed in CHF the ledger does not hold; one task, sent back; one waits.
    {
      session: {
        status: "completed",
        ended_at: at,
        budget_cap_usd_micro: 5_000_000,
        summary: "Done: 0. Cost: CHF 3.00.",
        handoff: { sent_back: ["d"] },
      },
      planItems: [
        { taskId: "d", estimateUsdMicro: 10_000 },
        { taskId: "e", estimateUsdMicro: 10_000 },
      ],
      planEstimateUsdMicro: 20_000,
      tasks: new Map([task("d", "ready"), task("e", "needs_human")]),
      runs: [{ task_id: "d", specialist: "coder", cost_usd_micro: 900_000 }],
      ledgerUsdMicro: 900_000,
      ledgerChfMicro: 720_000,
    },
    // Spend with no plan and an empty summary.
    {
      session: {
        status: "completed",
        ended_at: at,
        budget_cap_usd_micro: 5_000_000,
        summary: "",
        spent_usd_micro: 300_000,
      },
      planItems: [],
      planEstimateUsdMicro: 0,
      tasks: new Map(),
      runs: [],
      ledgerUsdMicro: null,
    },
    // A plan whose task is done and a summary left empty.
    {
      session: { status: "completed", ended_at: at, budget_cap_usd_micro: 5_000_000, summary: "" },
      planItems: [{ taskId: "f", estimateUsdMicro: 10_000 }],
      planEstimateUsdMicro: 10_000,
      tasks: new Map([task("f", "done")]),
      runs: [],
      ledgerUsdMicro: 0,
      ledgerChfMicro: 0,
    },
  ];
}

describe("w8i-redo-minor-b, wave 8: the session review's words (W8i-ma-reviewusd)", () => {
  it("no finding, fix or evidence line holds USD, a dollar sign, '(s)' or JSON", () => {
    const lines: string[] = [];
    for (const data of sessions()) {
      const checks = sessionChecks({ ...(data as object), chfPerUsd: 0.9 } as never);
      for (const f of checks.findings) lines.push(f.description, f.requiredAction);
      lines.push(...checks.evidence);
    }
    // Every kind the review has was raised, so the guard reads each sentence it can write.
    const all = lines.join("\n");
    for (const kind of [
      "Summary claims 3 tasks done",
      "Summary claims a cost of CHF 1.80",
      "Summary claims a cost of CHF 3.00",
      "exceeded its cap",
      "exceeded its estimate",
      "Plan item references a task that does not exist",
      "is still a draft",
      "No planned task was done",
      "without a plan",
      "Summary to the human is empty",
    ])
      expect(all).toContain(kind);
    for (const line of lines) {
      expect(line, line).not.toMatch(/\bUSD\b|US\$|\$\s*\d/);
      expect(line, line).not.toMatch(/\(s\)/);
      expect(line, line).not.toMatch(/[{}]/);
    }
  });

  it("says a figure the ledger did not convert at the day's rate, and one it did at its own", () => {
    const [lie, chf] = sessions();
    const atRate = sessionChecks({ ...(lie as object), chfPerUsd: 0.9 } as never);
    // The session's own counter (no ledger row): USD 0.50 spent, USD 2.00 claimed, at 0.90.
    expect(atRate.findings.map((f) => f.description)).toContain(
      "Summary claims a cost of CHF 1.80 but the ledger shows CHF 0.45",
    );
    expect(atRate.findings.map((f) => f.description)).toContain(
      "Summary claims 3 tasks done but 1 of the 3 tasks the session planned or ran is done",
    );
    // The ledger's own conversion (0.80) wins over the day's rate for what it booked.
    const booked = sessionChecks({ ...(chf as object), chfPerUsd: 0.9 } as never);
    expect(booked.findings.map((f) => f.description)).toContain(
      "Summary claims a cost of CHF 3.00 but the ledger shows CHF 0.72",
    );
    // One planned task, one done task: the plural as the number says.
    expect(
      sessionChecks({
        session: {
          status: "completed",
          ended_at: at,
          budget_cap_usd_micro: 0,
          summary: "Done: 2.",
        },
        planItems: [{ taskId: "a", estimateUsdMicro: 0 }],
        planEstimateUsdMicro: 0,
        tasks: new Map([task("a", "done")]),
        runs: [],
        ledgerUsdMicro: null,
      } as never).findings.map((f) => f.description),
    ).toContain("Summary claims 2 tasks done but the one task the session planned or ran is done");
  });
});
