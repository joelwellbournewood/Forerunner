import { CapChecker } from "@forerunner/billing";
import { SimulatedClock } from "@forerunner/platform";
import { openStore } from "@forerunner/state";
import { describe, expect, it } from "vitest";
import { DynamicCaps } from "../src/daemon/compose.ts";
import { StateLedgerStore } from "../src/wiring/billing-ports.ts";

/**
 * The daemon's outer caps (`DynamicCaps`): the human's month and the project's budget read live
 * from state, the session level unbounded (SessionBudget enforces it in-process). Its room is
 * what the loop sizes a max-effort call's output cap with (ADR 0028, amendment of 2026-10-26).
 */
describe("DynamicCaps.roomUsdMicro", () => {
  const setup = async (monthCap: number, projectBudget: number, projectSpent: number) => {
    const clock = new SimulatedClock("2026-10-20T10:00:00Z");
    const store = await openStore({ url: "sqlite::memory:", clock });
    const human = (
      await store.human.insert({
        name: "J",
        email: "j@x.test",
        timezone: "UTC",
        notify_prefs: {},
        default_autonomy: 2,
        monthly_cap_usd_micro: monthCap,
        locale: "en",
      })
    ).id;
    const project = (
      await store.project.insert({
        name: "P",
        goal: "g",
        repos: [],
        stage: "s",
        status: "active",
        budget_usd_micro: projectBudget,
        autonomy_level: 2,
        summary_cache: {},
        data_assets: [],
        settings: {},
        small_project_mode: false,
        active: true,
      })
    ).id;
    const ledger = new StateLedgerStore(store);
    if (projectSpent > 0) {
      await ledger.record({
        human_id: human,
        project_id: project,
        billing_source_id: null,
        kind: "api",
        usd_micro: projectSpent,
        chf_micro: Math.round(projectSpent * 0.8),
        rate_chf_per_usd: 0.8,
        model: "claude-sonnet-5-5",
        tokens_in: 1,
        tokens_out: 1,
        cache_read_tokens: 0,
        cache_write_tokens: 0,
        occurred_at: clock.nowIso(),
      });
    }
    // As composeRuntime builds it.
    const checker = new CapChecker({
      query: ledger,
      clock,
      caps: { monthUsdMicro: Number.MAX_SAFE_INTEGER, sessionUsdMicro: Number.MAX_SAFE_INTEGER },
    });
    return { store, human, project, caps: new DynamicCaps(store, checker, clock) };
  };

  it("with the month cap unset, the project's 80% line bounds the room, never the session", async () => {
    const w = await setup(0, 10_000_000, 7_500_000);
    try {
      const scope = { humanId: w.human, projectId: w.project, sessionId: "s", runId: "r" };
      const room = await w.caps.roomUsdMicro(scope, { phase: "work" });
      expect(room).toBe(499_999);
      expect((await w.caps.check(scope, room ?? 0, { phase: "work" })).decision).toBe("allow");
      expect((await w.caps.check(scope, (room ?? 0) + 1, { phase: "work" })).decision).toBe(
        "finish_current",
      );
    } finally {
      await w.store.close();
    }
  });

  it("with no project budget and no month cap, nothing bounds the room in practice", async () => {
    const w = await setup(0, 0, 0);
    try {
      const room = await w.caps.roomUsdMicro(
        { humanId: w.human, projectId: w.project, sessionId: "s" },
        { phase: "review" },
      );
      expect(room).toBeGreaterThan(1e15);
    } finally {
      await w.store.close();
    }
  });

  it("a month cap set on the human bounds the room too", async () => {
    const w = await setup(5_000_000, 0, 1_000_000);
    try {
      // 80% of 5 USD less 1 USD spent this month, less one micro-USD.
      expect(
        await w.caps.roomUsdMicro({ humanId: w.human, projectId: w.project }, { phase: "review" }),
      ).toBe(2_999_999);
    } finally {
      await w.store.close();
    }
  });
});

/**
 * w8i-fake-drift, wave 8 (W8i-chf-anchor, never cut: money; ADR 0008 point 2): each budget check
 * builds the month's cap from the CHF figure the person set, at the day's rate. CHF 100 set at
 * 0.80 is USD 125 on the row; at 1.25 the check compares the month's spend with USD 80, so no
 * more than CHF 100.00 is spent. Before, the check read the row's USD 125 (CHF 156.25 at 1.25).
 */
describe("DynamicCaps: the month's cap is the CHF figure the person set, at the day's rate (W8i-chf-anchor)", () => {
  it("CHF 100 set at 0.80: at 1.25 the cap is USD 80 and a call that would pass CHF 100.00 is stopped; at 0.70 the cap is USD 142.86", async () => {
    const clock = new SimulatedClock("2026-12-03T10:00:00Z");
    const store = await openStore({ url: "sqlite::memory:", clock });
    try {
      const human = await store.human.insert({
        name: "J",
        email: "j@x.test",
        timezone: "UTC",
        notify_prefs: { monthly_cap_chf_micro: 100_000_000 },
        default_autonomy: 2,
        monthly_cap_usd_micro: 125_000_000,
        locale: "en",
      });
      const ledger = new StateLedgerStore(store);
      const checker = new CapChecker({
        query: ledger,
        clock,
        caps: { monthUsdMicro: Number.MAX_SAFE_INTEGER, sessionUsdMicro: Number.MAX_SAFE_INTEGER },
      });
      let rate = 1.25;
      const caps = new DynamicCaps(store, checker, clock, () => rate);
      const scope = { humanId: human.id };
      // Nothing spent: the room is the 80% line of USD 80 less one micro-USD.
      expect(await caps.roomUsdMicro(scope, { phase: "work" })).toBe(63_999_999);
      expect((await caps.check(scope, 1, { phase: "work" })).capUsdMicro).toBe(80_000_000);
      // USD 79 spent: CHF 98.75 at 1.25; a call of USD 2 would pass CHF 100.00.
      await ledger.record({
        human_id: human.id,
        project_id: null,
        billing_source_id: null,
        kind: "api",
        usd_micro: 79_000_000,
        chf_micro: 98_750_000,
        rate_chf_per_usd: 1.25,
        model: "claude-sonnet-5-5",
        tokens_in: 1,
        tokens_out: 1,
        cache_read_tokens: 0,
        cache_write_tokens: 0,
        occurred_at: clock.nowIso(),
      });
      expect((await caps.check(scope, 2_000_000, { phase: "work" })).decision).not.toBe("allow");
      // At 0.70 (read again, as after the minute's cache): USD 142.857143.
      rate = 0.7;
      caps.forget(scope);
      expect((await caps.check(scope, 2_000_000, { phase: "work" })).capUsdMicro).toBe(142_857_143);
    } finally {
      await store.close();
    }
  });
});
