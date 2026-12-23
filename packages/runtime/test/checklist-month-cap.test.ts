import { SimulatedClock } from "@forerunner/platform";
import { openStore } from "@forerunner/state";
import { describe, expect, it } from "vitest";
import { renderStateBrief } from "../src/session/brief.ts";
import { runStartupChecklist } from "../src/session/checklist.ts";

/**
 * w8i-fake-drift, wave 8 (W8i-chf-anchor, never cut: money; ADR 0128): a session's start reads the
 * month's cap the person set for the brief's budget line and the 80% warning.
 */
describe("startup checklist: the month's cap the person set (W8i-chf-anchor)", () => {
  it("a cap of $100 with $80 spent: the brief says both, and 80% is the warning's line", async () => {
    const clock = new SimulatedClock("2026-12-03T07:00:00Z");
    const store = await openStore({ url: "sqlite::memory:", clock });
    try {
      const human = await store.human.insert({
        name: "J",
        email: "j@example.test",
        monthly_cap_usd_micro: 100_000_000,
      });
      const agent = await store.agent.insert({ name: "Alice", owner_human_id: human.id });
      const project = await store.project.insert({ name: "Sample" });
      await store.costLedger.record({
        human_id: human.id,
        agent_id: agent.id,
        kind: "api",
        usd_micro: 80_000_000,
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
      });
      expect(brief.budget.monthCapUsdMicro).toBe(100_000_000);
      expect(brief.warnings).toContain("monthly cap at 80% or more");
      expect(renderStateBrief(brief)).toContain("Budget: month $80.00 of $100.00 (80%)");
    } finally {
      await store.close();
    }
  });
});
