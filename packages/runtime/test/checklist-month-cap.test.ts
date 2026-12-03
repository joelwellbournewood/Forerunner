import { SimulatedClock } from "@forerunner/platform";
import { openStore } from "@forerunner/state";
import { describe, expect, it } from "vitest";
import { renderStateBrief } from "../src/session/brief.ts";
import { runStartupChecklist } from "../src/session/checklist.ts";

/**
 * w8i-fake-drift, wave 8 (W8i-chf-anchor, never cut: money; ADR 0008 point 2): a session's start
 * builds the month's cap from the CHF figure the person set, at the day's rate, for the brief's
 * budget line and the 80% warning. Before, it read the row's USD amount as stored (USD 125 for
 * CHF 100 set at 0.80), so at 1.25 the brief named a cap of USD 125 (CHF 156.25) and no warning
 * came at CHF 80.00 spent.
 */
describe("startup checklist: the month's cap at the day's rate (W8i-chf-anchor)", () => {
  it("CHF 100 set at 0.80, a session started at 1.25: the brief's month cap is USD 80 and USD 64 spent (CHF 80.00) is the 80% line", async () => {
    const clock = new SimulatedClock("2026-12-03T07:00:00Z");
    const store = await openStore({ url: "sqlite::memory:", clock });
    try {
      const human = await store.human.insert({
        name: "J",
        email: "j@example.test",
        notify_prefs: { monthly_cap_chf_micro: 100_000_000 },
        monthly_cap_usd_micro: 125_000_000,
      });
      const agent = await store.agent.insert({ name: "Alice", owner_human_id: human.id });
      const project = await store.project.insert({ name: "Sample" });
      await store.costLedger.record({
        human_id: human.id,
        agent_id: agent.id,
        kind: "api",
        usd_micro: 64_000_000,
        chf_micro: 80_000_000,
        rate_chf_per_usd: 1.25,
        model: "claude-sonnet-5-5",
        tokens_in: 0,
        tokens_out: 0,
        cache_read_tokens: 0,
        cache_write_tokens: 0,
        occurred_at: clock.nowIso(),
      } as never);
      const brief = await runStartupChecklist({
        store,
        clock,
        agentId: agent.id,
        projectId: project.id,
        appVersion: "0.1.0",
        sessionCapUsdMicro: 5_000_000,
        chfPerUsd: 1.25,
      });
      expect(brief.budget.monthCapUsdMicro).toBe(80_000_000);
      expect(brief.warnings).toContain("monthly cap at 80% or more");
      expect(renderStateBrief(brief)).toContain("Budget: month $64.00 of $80.00 (80%)");
    } finally {
      await store.close();
    }
  });
});
