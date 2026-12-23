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
 * w8i-fake-drift, wave 8 (W8i-chf-anchor, never cut: money; ADR 0128): each budget check reads the
 * month's cap the person set, so no more than it is spent, and a cap changed since is read again.
 */
describe("DynamicCaps: the month's cap is the figure the person set (W8i-chf-anchor)", () => {
  it("a cap of $80: a call that would pass it is stopped; raised to $142.86, the check reads the new one", async () => {
    const clock = new SimulatedClock("2026-12-03T10:00:00Z");
    const store = await openStore({ url: "sqlite::memory:", clock });
    try {
      const human = await store.human.insert({
        name: "J",
        email: "j@x.test",
        timezone: "UTC",
        notify_prefs: {},
        default_autonomy: 2,
        monthly_cap_usd_micro: 80_000_000,
        locale: "en",
      });
      const ledger = new StateLedgerStore(store);
      const checker = new CapChecker({
        query: ledger,
        clock,
        caps: { monthUsdMicro: Number.MAX_SAFE_INTEGER, sessionUsdMicro: Number.MAX_SAFE_INTEGER },
      });
      const caps = new DynamicCaps(store, checker, clock);
      const scope = { humanId: human.id };
      // Nothing spent: the room is the 80% line of $80 less one micro-dollar.
      expect(await caps.roomUsdMicro(scope, { phase: "work" })).toBe(63_999_999);
      expect((await caps.check(scope, 1, { phase: "work" })).capUsdMicro).toBe(80_000_000);
      // $79 spent: a call of $2 would pass $80.
      await ledger.record({
        human_id: human.id,
        project_id: null,
        billing_source_id: null,
        kind: "api",
        usd_micro: 79_000_000,
        model: "claude-sonnet-5-5",
        tokens_in: 1,
        tokens_out: 1,
        cache_read_tokens: 0,
        cache_write_tokens: 0,
        occurred_at: clock.nowIso(),
      });
      expect((await caps.check(scope, 2_000_000, { phase: "work" })).decision).toBe("stop");
      // The person raises it (read again, as after the minute's cache).
      const now = await store.human.mustGet(human.id);
      await store.human.update(now.id, now.version, { monthly_cap_usd_micro: 142_860_000 });
      caps.forget(scope);
      expect((await caps.check(scope, 2_000_000, { phase: "work" })).capUsdMicro).toBe(142_860_000);
    } finally {
      await store.close();
    }
  });
});
