import type { JsonObject } from "@forerunner/state";
import { describe, expect, it } from "vitest";
import {
  type ConfirmationAnswer,
  type ExecuteResult,
  MONTHLY_CAP_DEFAULT_KEY,
  monthlyCapAt,
} from "../src/index.ts";
import { world } from "./helpers.ts";

/**
 * w8i-carried-minor, wave 8 (W8i-wnc-capsibling): an earlier version stored the default cap with a
 * mark (the USD amount it stored it at). budget.set month and its Undo take the mark off.
 *
 * w8i-fake-drift, wave 8 (W8i-chf-anchor, never cut: money; ADR 0008 point 2 and the session
 * lead's decision of 2026-12-03 08:15 UTC, which replaces the 03:50 one): the monthly cap is the
 * CHF figure the person set, and its USD amount is built from it at the day's rate wherever a cap
 * is built, so the mark changes nothing (the daemon's start takes it off). The real daemon's cases
 * are in apps/ui/test/real-daemon-budgets.test.ts ('w8i-fake-drift, wave 8: the monthly cap is the
 * CHF figure the person set, at any rate').
 */

function done(r: ExecuteResult): Extract<ExecuteResult, { status: "done" }> {
  if (r.status !== "done") throw new Error(`expected done, got ${r.status}: ${JSON.stringify(r)}`);
  return r;
}
function pending(r: ExecuteResult): Extract<ExecuteResult, { status: "pending" }> {
  if (r.status !== "pending")
    throw new Error(`expected pending, got ${r.status}: ${JSON.stringify(r)}`);
  return r;
}

/** The default as the first start stores it at 0.80: CHF 150, USD 187.50, marked. */
async function marked() {
  const w = await world();
  await w.store.human.patch(w.human.id, {
    monthly_cap_usd_micro: 187_500_000,
    notify_prefs: { monthly_cap_chf_micro: 150_000_000, [MONTHLY_CAP_DEFAULT_KEY]: 187_500_000 },
  });
  return w;
}

describe("w8i-carried-minor, wave 8: a monthly cap the person set carries no default mark (W8i-wnc-capsibling)", () => {
  it("budget.set month takes the mark off, also when the person sets the default's own figure again", async () => {
    const w = await marked();
    // A raise of the month's cap is confirmed on this PC (the desktop device), a lowering by a tap.
    const set = async (amountChf: number, confirmation: ConfirmationAnswer) =>
      done(
        await w.executor.execute({
          name: "budget.set",
          params: { scope: "month", amountChf },
          ctx: w.ctx({ source: "ui" }),
          confirmation,
        }),
      );
    await set(100, { kind: "tap", by: { kind: "human", id: w.human.id } });
    let human = await w.store.human.mustGet(w.human.id);
    expect(human.monthly_cap_usd_micro).toBe(125_000_000);
    // Before (without the clear in run): the mark stayed at 187_500_000.
    expect(MONTHLY_CAP_DEFAULT_KEY in human.notify_prefs).toBe(false);
    // Back to CHF 150 at the rate the default was stored at: the same pair as the default, but
    // the person's own cap.
    await set(150, { kind: "device", deviceId: w.desktop.id, biometric: true });
    human = await w.store.human.mustGet(w.human.id);
    expect(human.monthly_cap_usd_micro).toBe(187_500_000);
    expect(human.notify_prefs.monthly_cap_chf_micro).toBe(150_000_000);
    expect(MONTHLY_CAP_DEFAULT_KEY in human.notify_prefs).toBe(false);
  });

  it("the Undo of a budget.set month takes the mark off whatever the store holds when it runs (a change an earlier version made left the mark on)", async () => {
    const w = await marked();
    const lowered = done(
      await w.executor.execute({
        name: "budget.set",
        params: { scope: "month", amountChf: 100 },
        ctx: w.ctx({ source: "ui" }),
        confirmation: { kind: "tap", by: { kind: "human", id: w.human.id } },
      }),
    );
    // A version before the mark knew nothing of it, so its change kept it: put it back.
    const h = await w.store.human.mustGet(w.human.id);
    await w.store.human.patch(h.id, {
      notify_prefs: { ...h.notify_prefs, [MONTHLY_CAP_DEFAULT_KEY]: 187_500_000 },
    });
    // The Undo puts CHF 150 (USD 187.50) back: a raise, confirmed on this PC.
    const undo = pending(await w.executor.undo(lowered.changeLogId, w.ctx({ source: "ui" })));
    const r = done(
      await w.executor.confirmFromDevice(undo.pendingId, {
        deviceId: w.desktop.id,
        biometric: false,
      }),
    );
    expect(r.sentence).toBe("Undone: the monthly cap is back to CHF 150.00.");
    const human = await w.store.human.mustGet(w.human.id);
    expect(human.monthly_cap_usd_micro).toBe(187_500_000);
    expect(human.notify_prefs.monthly_cap_chf_micro).toBe(150_000_000);
    // Before (without the clear in undo): the mark was still 187_500_000, so the next start at
    // another rate stored the cap again as if the person had never touched it.
    expect(MONTHLY_CAP_DEFAULT_KEY in human.notify_prefs).toBe(false);
  });

  it("monthlyCapAt: the CHF figure the person set, its USD amount at the day's rate; a row with no CHF figure keeps its USD amount; 0 is none", () => {
    const capOf = (usd: number, chf?: number) => ({
      monthly_cap_usd_micro: usd,
      notify_prefs: (chf === undefined ? {} : { monthly_cap_chf_micro: chf }) as JsonObject,
    });
    // CHF 100 set at 0.80 (USD 125): CHF 100 at every rate, USD 80 at 1.25 and 142.857143 at 0.70.
    // Before (capChfShown): CHF 156.25 at 1.25 and CHF 87.50 at 0.70, the USD 125 kept.
    expect(monthlyCapAt(capOf(125_000_000, 100_000_000), 0.8)).toEqual({
      usdMicro: 125_000_000,
      chfMicro: 100_000_000,
    });
    expect(monthlyCapAt(capOf(125_000_000, 100_000_000), 1.25)).toEqual({
      usdMicro: 80_000_000,
      chfMicro: 100_000_000,
    });
    expect(monthlyCapAt(capOf(125_000_000, 100_000_000), 0.7)).toEqual({
      usdMicro: 142_857_143,
      chfMicro: 100_000_000,
    });
    // No CHF figure (a store from before it was kept): its USD amount, said at the rate.
    expect(monthlyCapAt(capOf(187_500_000), 0.7)).toEqual({
      usdMicro: 187_500_000,
      chfMicro: 131_250_000,
    });
    // A figure that is not a whole number of micro-francs is no figure.
    expect(monthlyCapAt(capOf(187_500_000, 1.5), 0.8)).toEqual({
      usdMicro: 187_500_000,
      chfMicro: 150_000_000,
    });
    // No cap set (0): none, whatever figure is beside it.
    expect(monthlyCapAt(capOf(0, 100_000_000), 0.8)).toEqual({ usdMicro: 0, chfMicro: 0 });
  });

  it("budget.set month at a moved rate: the change reads from the CHF figure the person set, and stores the new figure with its USD at the day's rate", async () => {
    const w = await world();
    await w.executor.execute({
      name: "budget.set",
      params: { scope: "month", amountChf: 100 },
      ctx: w.ctx({ source: "ui" }),
      confirmation: { kind: "tap", by: { kind: "human", id: w.human.id } },
    });
    expect((await w.store.human.mustGet(w.human.id)).monthly_cap_usd_micro).toBe(125_000_000);
    // The rate moves from 0.80 to 1.25.
    w.ports.chfPerUsd = async () => 1.25;
    const lowered = done(
      await w.executor.execute({
        name: "budget.set",
        params: { scope: "month", amountChf: 90 },
        ctx: w.ctx({ source: "ui" }),
        confirmation: { kind: "tap", by: { kind: "human", id: w.human.id } },
      }),
    );
    // Before: "Lowered the monthly cap from CHF 156.25 to CHF 90.00."
    expect(lowered.sentence).toMatch(/^Lowered the monthly cap from CHF 100\.00 to CHF 90\.00\./);
    const human = await w.store.human.mustGet(w.human.id);
    expect(human.notify_prefs.monthly_cap_chf_micro).toBe(90_000_000);
    expect(human.monthly_cap_usd_micro).toBe(72_000_000);
    // The same figure again is refused as unchanged, at this rate too.
    const again = await w.executor.execute({
      name: "budget.set",
      params: { scope: "month", amountChf: 90 },
      ctx: w.ctx({ source: "ui" }),
      confirmation: { kind: "tap", by: { kind: "human", id: w.human.id } },
    });
    expect(JSON.stringify(again)).toContain("The monthly cap is already CHF 90.00.");
  });
});
