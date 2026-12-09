import { chfToUsdMicro, floorToCents } from "@forerunner/billing";
import { budgetChfOfUsd } from "@forerunner/state/budget-chf";
import type { Money } from "./api-types.ts";

/**
 * A01 (W8j-mgsk-leftcent, never cut: money; ADR 0008's amendment of 2026-12-09): what is left of
 * a budget, as every screen and every Continue says it. The CHF set less the CHF booked, cut to
 * whole centimes toward zero (`floorToCents`): a figure of what is left is never more than what
 * is left, and it is the figure a Continue starts with, so the start has exactly what its line
 * named. Its USD is that CHF at the day's rate (the CHF figure is the budget, W8i-chf-anchor).
 * Before, the desktop's Update rounded 4,986,712 micro-CHF half-up to CHF 4.99 while the phone's
 * card floored it to CHF 4.98, and a Continue started with the USD left turned back into CHF at
 * the day's rate (another figure again once the rate moved).
 */
export function leftMoney(capChfMicro: number, spentChfMicro: number, chfPerUsd: number): Money {
  const chfMicro = floorToCents(Math.max(0, Math.round(capChfMicro - spentChfMicro)));
  return { chfMicro, usdMicro: chfMicro > 0 ? chfToUsdMicro(chfMicro, chfPerUsd) : 0 };
}

/**
 * The CHF a ledger sum booked (ADR 0008 point 2: each entry keeps the CHF of its day); a sum with
 * no entry, or entries an earlier version wrote without CHF, reads `usdMicro` at `chfPerUsd`.
 */
export function bookedChfOf(
  sum: { usd_micro: number; chf_micro: number; entries: number } | null | undefined,
  usdMicro: number,
  chfPerUsd: number,
): number {
  return sum && sum.entries > 0 && (sum.chf_micro > 0 || sum.usd_micro === 0)
    ? sum.chf_micro
    : budgetChfOfUsd(usdMicro, chfPerUsd);
}

/** A session's budget in CHF: the figure set, or (a row an earlier version wrote) its USD at the rate. */
export function sessionCapChf(
  s: { budget_cap_usd_micro: number; budget_cap_chf_micro?: number | null },
  chfPerUsd: number,
): number {
  const chf = s.budget_cap_chf_micro ?? 0;
  return chf > 0 ? chf : budgetChfOfUsd(s.budget_cap_usd_micro, chfPerUsd);
}
