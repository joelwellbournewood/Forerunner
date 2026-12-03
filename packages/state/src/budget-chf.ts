/**
 * w8j-chf-budgets (W8j-chf-project, W8j-chf-task; the decision of 2026-12-03 10:55 UTC, ADR 0008's
 * amendment of 2026-12-03): every budget a person sets is the CHF amount they set; what it allows
 * in US dollars follows the day's exchange rate. A project's and a task's budget keep their CHF
 * figure (`budget_chf_micro`, migration 0012) as the stored value, and `budgetAt` is the one helper
 * that builds the USD it allows at the day's rate: the store's project and task repositories call
 * it as each row is read, and a reader that pairs the two figures for a screen calls it with the
 * rate it shows.
 *
 * It lives here, below `@forerunner/billing`, because the store calls it; billing re-exports it.
 * Its rounding is billing's `roundHalfUp` (half away from zero, with the same epsilon), kept equal
 * by a unit test.
 */

/** The rate a CHF figure is filled at where none is known (migration 0012; the default rate). */
export const BUDGET_FILL_CHF_PER_USD = 0.8;

const ROUNDING_EPSILON = 1e-7;

function roundHalfUp(x: number): number {
  const magnitude = Math.floor(Math.abs(x) + 0.5 + ROUNDING_EPSILON);
  if (magnitude === 0) return 0;
  return x < 0 ? -magnitude : magnitude;
}

function usableRate(rate: number | null | undefined): number | null {
  return typeof rate === "number" && Number.isFinite(rate) && rate > 0 ? rate : null;
}

/** CHF micro-units at `rate` CHF per USD for `usdMicro`, rounding half-up. */
export function budgetChfOfUsd(usdMicro: number, rate: number): number {
  return roundHalfUp(usdMicro * rate);
}

/** USD micro-units at `rate` CHF per USD for `chfMicro`, rounding half-up. */
export function budgetUsdOfChf(chfMicro: number, rate: number): number {
  return roundHalfUp(chfMicro / rate);
}

/** A budget as stored: its CHF figure (the value set) and the USD stored beside it. */
export interface StoredBudget {
  budget_usd_micro: number;
  budget_chf_micro: number;
}

/** A budget at one rate: the CHF set and the USD it allows at that rate. */
export interface BudgetAt {
  usdMicro: number;
  chfMicro: number;
}

/**
 * The budget at `rate` CHF per USD: the CHF figure as set, and the USD it allows at that rate.
 *  - A CHF figure (> 0) is the budget. The USD is built from it at `rate`; the USD stored beside
 *    it stands when it is that figure's at `rate` already (a write at this rate keeps its exact
 *    USD: a USD-only write, and the 1-micro round trip of a USD built from CHF, read the same).
 *  - No CHF figure (0): the stored USD stands, and its CHF is that USD at `rate` (a row written by
 *    a store with no rate and no fill; 0 for no budget).
 * With no usable rate the stored pair is returned as it is.
 */
export function budgetAt(row: StoredBudget, rate: number | null | undefined): BudgetAt {
  const usd = row.budget_usd_micro ?? 0;
  const chf = row.budget_chf_micro ?? 0;
  const r = usableRate(rate);
  if (r === null) return { usdMicro: usd, chfMicro: chf };
  if (chf > 0) {
    if (usd > 0 && budgetChfOfUsd(usd, r) === chf) return { usdMicro: usd, chfMicro: chf };
    return { usdMicro: budgetUsdOfChf(chf, r), chfMicro: chf };
  }
  return { usdMicro: usd, chfMicro: usd > 0 ? budgetChfOfUsd(usd, r) : 0 };
}

/**
 * The columns a budget write stores, from a patch that names one figure or both: a CHF figure
 * alone gets its USD at `rate` (else at the fill rate); a USD figure alone (a writer that
 * computed USD, an older caller) gets its CHF at `rate` (else at the fill rate), so the CHF
 * column is always the value. Both stand as given. A patch naming neither is returned unchanged.
 */
export function budgetWrite<P extends Partial<StoredBudget>>(
  patch: P,
  rate: number | null | undefined,
): P {
  const hasUsd = typeof patch.budget_usd_micro === "number";
  const hasChf = typeof patch.budget_chf_micro === "number";
  if (hasUsd === hasChf) return patch;
  const r = usableRate(rate) ?? BUDGET_FILL_CHF_PER_USD;
  if (hasChf) {
    const chf = patch.budget_chf_micro as number;
    return { ...patch, budget_usd_micro: chf > 0 ? budgetUsdOfChf(chf, r) : 0 };
  }
  const usd = patch.budget_usd_micro as number;
  return { ...patch, budget_chf_micro: usd > 0 ? budgetChfOfUsd(usd, r) : 0 };
}
