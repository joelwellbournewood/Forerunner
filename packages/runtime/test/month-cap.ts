import type { RuntimeApp } from "../src/daemon/compose.ts";
import { createDaemonApp } from "../src/daemon/server.ts";

/**
 * w8i-fake-drift, wave 8 (never cut: money; ADR 0128): the monthly cap as the person sets it, in
 * dollars through the route Settings sends it to (POST /commands/execute, budget.set month): a
 * lowering with a tap, a raise confirmed on this computer.
 */
export async function setMonthlyCapUsd(rt: RuntimeApp, amountUsd: number): Promise<void> {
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
  const raise = amountUsd * 1_000_000 > human.monthly_cap_usd_micro;
  const sent = await post("/commands/execute", {
    commands: [{ name: "budget.set", params: { scope: "month", amountUsd } }],
    source: "ui",
    ...(raise ? {} : { confirm: "tap" }),
  });
  const done =
    sent.status === "pending"
      ? await post(`/commands/${sent.pendingId}/confirm`, { answer: "device" })
      : sent;
  if (done.status !== "done")
    throw new Error(`budget.set month $${amountUsd} was not done: ${JSON.stringify(done)}`);
}

/**
 * A01 (W8j-lce-budgetround; ADR 0128): a monthly cap stored off a cent, as one set before the
 * whole-cent rule is (the person can no longer type one: the route refuses "0.0353" in words).
 * For a case that needs the cap a few micro-dollars above what the month spent; every other case
 * sets it through the route (`setMonthlyCapUsd`).
 */
export async function storeMonthlyCapUsd(rt: RuntimeApp, usdMicro: number): Promise<void> {
  const human = await rt.store.human.mustGet(rt.human.id);
  await rt.store.human.update(human.id, human.version, { monthly_cap_usd_micro: usdMicro });
}
