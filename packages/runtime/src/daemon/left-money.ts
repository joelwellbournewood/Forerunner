import { floorToCents } from "@forerunner/billing";

import type { Money } from "./api-types.ts";

/**
 * A01 (W8j-mgsk-leftcent, never cut: money; ADR 0008's amendment of 2026-12-09): what is left of
 * a budget, as every screen and every Continue says it. The amount set less the amount booked, cut
 * to whole cents toward zero (`floorToCents`): a figure of what is left is never more than what is
 * left, and it is the figure a Continue starts with, so the start has exactly what its line named.
 * Before, the desktop's Update rounded 4,986,712 micro-dollars half-up to $4.99 while the phone's
 * card floored it to $4.98.
 */
export function leftMoney(capUsdMicro: number, spentUsdMicro: number): Money {
  const usdMicro = floorToCents(Math.max(0, Math.round(capUsdMicro - spentUsdMicro)));
  return { usdMicro: usdMicro > 0 ? usdMicro : 0 };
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
 * the row's spend), cut to whole cents (`leftMoney`); a session that spent nothing has exactly the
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
