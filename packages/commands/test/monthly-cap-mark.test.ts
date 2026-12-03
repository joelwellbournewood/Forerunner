import { describe, expect, it } from "vitest";
import {
  type ConfirmationAnswer,
  capChfShown,
  type ExecuteResult,
  MONTHLY_CAP_DEFAULT_KEY,
} from "../src/index.ts";
import { world } from "./helpers.ts";

/**
 * w8i-carried-minor, wave 8 (W8i-wnc-capsibling, never cut: money figures that disagree; the
 * session lead's decision of 2026-12-03 03:50 UTC: "a monthly cap is never raised at start unless
 * it is known to be the untouched default"). The first start stores the default cap with a mark
 * (the USD amount it stored it at); at start only a marked cap still at that amount follows the
 * daemon's rate. A cap the person set is never the untouched default again: budget.set month and
 * its Undo take the mark off. The real daemon's cases are in apps/ui/test/real-daemon.test.ts
 * ('w8i-carried-minor, wave 8: the default monthly cap is stored again at a new rate').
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

  it("capChfShown: the stored CHF figure while it is the USD amount at the rate (half a centime either way), else the USD amount at the rate", () => {
    // CHF 100 set at 0.80 (USD 125): CHF 100 at 0.80, CHF 156.25 at 1.25, CHF 87.50 at 0.70.
    expect(capChfShown(125_000_000, 100_000_000, 0.8)).toBe(100_000_000);
    expect(capChfShown(125_000_000, 100_000_000, 1.25)).toBe(156_250_000);
    expect(capChfShown(125_000_000, 100_000_000, 0.7)).toBe(87_500_000);
    // The person's own figure, not the amount's rounding: CHF 100 for USD 142.857143 at 0.70.
    expect(capChfShown(142_857_143, 100_000_000, 0.7)).toBe(100_000_000);
    expect(capChfShown(142_857_143, 100_005_000, 0.7)).toBe(100_005_000);
    expect(capChfShown(142_857_143, 100_010_000, 0.7)).toBe(100_000_000);
    // No stored figure: the amount at the rate.
    expect(capChfShown(187_500_000, undefined, 0.8)).toBe(150_000_000);
    expect(capChfShown(187_500_000, null, 0.7)).toBe(131_250_000);
  });
});
