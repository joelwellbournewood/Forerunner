import { chfToUsdMicro } from "@forerunner/billing";
import { monthlyCapAt } from "@forerunner/commands";
import type { RuntimeApp } from "../src/daemon/compose.ts";
import { createDaemonApp } from "../src/daemon/server.ts";

/**
 * w8i-fake-drift, wave 8 (W8i-chf-anchor, never cut: money; ADR 0008 point 2): the monthly cap as
 * the person sets it, in CHF through the route Settings sends it to (POST /commands/execute,
 * budget.set month): a lowering with a tap, a raise confirmed on this computer. The cap is the CHF
 * figure, and its USD amount is built at the day's rate wherever a cap is built, so a case that
 * lowered the cap by its USD amount alone sets the same figure at its own rate instead (USD 2.00
 * at 0.80 is CHF 1.60) and keeps its intent: no start or run above the cap.
 */
export async function setMonthlyCapChf(rt: RuntimeApp, amountChf: number): Promise<void> {
  const { app, token } = createDaemonApp(rt);
  const post = async (path: string, body: unknown) => {
    const res = await app.request(path, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    return (await res.json()) as { status?: string; pendingId?: string };
  };
  // A raise waits for this computer's OK; a lowering is confirmed with a tap.
  const human = await rt.store.human.mustGet(rt.human.id);
  const raise = amountChf * 1_000_000 > monthlyCapAt(human, rt.chfPerUsd()).chfMicro;
  const sent = await post("/commands/execute", {
    commands: [{ name: "budget.set", params: { scope: "month", amountChf } }],
    source: "ui",
    ...(raise ? {} : { confirm: "tap" }),
  });
  const done =
    sent.status === "pending"
      ? await post(`/commands/${sent.pendingId}/confirm`, { answer: "device" })
      : sent;
  if (done.status !== "done")
    throw new Error(`budget.set month CHF ${amountChf} was not done: ${JSON.stringify(done)}`);
}

/**
 * A01 (W8j-lce-budgetround; ADR 0008, amendment of 2026-12-09): a monthly cap stored off a
 * centime, as one set before the whole-centime rule is (the person can no longer type one: the
 * route refuses "0.0353" in words). Written as `budget.set month` writes it: the CHF figure is the
 * cap and its USD is built at today's rate. For a case that needs the cap a few micro-CHF above
 * what the month spent; every other case sets it through the route (`setMonthlyCapChf`).
 */
export async function storeMonthlyCapChf(rt: RuntimeApp, chfMicro: number): Promise<void> {
  const human = await rt.store.human.mustGet(rt.human.id);
  await rt.store.human.update(human.id, human.version, {
    notify_prefs: { ...human.notify_prefs, monthly_cap_chf_micro: chfMicro },
    monthly_cap_usd_micro: chfToUsdMicro(chfMicro, rt.chfPerUsd()),
  });
}
