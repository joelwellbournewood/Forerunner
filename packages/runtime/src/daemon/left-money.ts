import type { SessionRow, StateStore } from "@forerunner/state";
import type { Money } from "./api-types.ts";

const CENT_USD_MICRO = 10_000;

/**
 * What is left of a budget, as every screen and every Continue says it (A01): the amount set less
 * the amount booked, exactly; under a cent, nothing. It is shown to the nearest cent, as every
 * amount is (D3, ADR 0128), and a Continue starts with the exact amount. Before the walk of
 * 2026-12-23 it was cut to whole cents: $0.02 spent of $0.59 left "$0.56".
 */
export function leftMoney(capUsdMicro: number, spentUsdMicro: number): Money {
  const usdMicro = Math.round(capUsdMicro - spentUsdMicro);
  return { usdMicro: usdMicro >= CENT_USD_MICRO ? usdMicro : 0 };
}

/** What a ledger sum booked; a sum with no entry reads `usdMicro`, the caller's own count. */
export function bookedUsdOf(
  sum: { usd_micro: number; entries: number } | null | undefined,
  usdMicro: number,
): number {
  return sum && sum.entries > 0 ? sum.usd_micro : usdMicro;
}

/** A session's budget, in micro-dollars. */
export function sessionCapUsd(s: { budget_cap_usd_micro: number }): number {
  return s.budget_cap_usd_micro;
}

/**
 * A01 (SK-hv-2, rule continue-budget-chf-roundtrip, never cut: money; ADR 0008's amendment of
 * 2026-12-09): what is left of a session's budget, from its row and its ledger's sum, the one
 * figure its page's wait block, its Continue and its credential-wait continuation name. The amount
 * set (`sessionCapUsd`) less what its ledger booked (`bookedUsdOf`; a sum that could not be read:
 * the row's spend; `leftMoney`); a session that spent nothing has exactly the
 * amount the person set left (w8j-start-truth). Before, the runner kept its continuation with the
 * amount set less the row's live counter, which misses what only the ledger books (the critic's
 * review of a finished task): it went on with more than its page named.
 */
export function sessionLeftOf(
  s: {
    budget_cap_usd_micro: number;
    spent_usd_micro: number;
  },
  booked: { usd_micro: number; entries: number } | null | undefined,
): Money {
  return leftMoney(
    sessionCapUsd(s),
    bookedUsdOf(booked, booked ? booked.usd_micro : s.spent_usd_micro),
  );
}

/** The session a session goes on with (S-10, `plan.startedBy.continues`), or null. */
function continuesOf(s: { plan: unknown }): string | null {
  const continues = (s.plan as { startedBy?: { continues?: unknown } } | null)?.startedBy
    ?.continues;
  return typeof continues === "string" ? continues : null;
}

/**
 * What a Continue of `earlier` goes on with: what is left of its budget, less what the sessions
 * that already went on with it took (a running one its whole budget, an ended one what it spent;
 * l4-starts-sessions), so a second Continue never takes all of it again.
 */
export async function leftToGoOnWith(
  store: Pick<StateStore, "session" | "costLedger">,
  earlier: SessionRow,
): Promise<Money> {
  const booked = async (s: SessionRow) =>
    bookedUsdOf(
      await store.costLedger.sum({ sessionId: s.id }).catch(() => null),
      s.spent_usd_micro,
    );
  let taken = 0;
  if (earlier.project_id)
    for (const s of await store.session.forProject(earlier.project_id))
      if (s.id !== earlier.id && continuesOf(s) === earlier.id)
        taken += s.ended_at ? await booked(s) : sessionCapUsd(s);
  return leftMoney(sessionCapUsd(earlier), (await booked(earlier)) + taken);
}
