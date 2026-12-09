/**
 * One rounding rule for every money figure a person reads (A01: W8j-mgsk-leftcent,
 * W8j-lce-budgetround, W8j-lce-reviewround; ADR 0008, amendment of 2026-12-09).
 *
 * A figure is shown in the whole centimes it holds, never more: 4,986,712 micro-CHF left reads
 * CHF 4.98, a budget of CHF 0.015 reads CHF 0.01, and an amount under a centime reads "less than
 * CHF 0.01" (`moneyWords`). Before, display rounded half-up, so "the CHF 4.99 left" promised a
 * centime that was not there and a Continue that starts with what it says could not start with
 * it. A body the app builds from a computed figure (a Continue's budget left) is floored the same
 * way before it is sent, so a start runs on exactly the figure it names. A budget a person types
 * has at most two decimals (`CHF_TWO_DECIMALS`).
 *
 * This file imports nothing, so the desktop's browser build (through
 * `@forerunner/runtime/session/money-words`) uses the same helper as the daemon.
 */

/** Micro-units in one centime (CHF 0.01). */
export const MICRO_PER_CENT = 10_000;

/** The refusal of a typed amount with more than two decimals (design section 5: what to do). */
export const CHF_TWO_DECIMALS = "A CHF amount has at most two decimals, like 0.01 or 0.02.";

/**
 * `micro` (an integer amount in micro-units) in the whole centimes it holds, toward zero:
 * 4_986_712 gives 4_980_000, 15_000 gives 10_000, 9_999 gives 0. Throws on a non-integer.
 */
export function floorToCents(micro: number): number {
  if (!Number.isSafeInteger(micro))
    throw new Error(`money: not an integer micro amount: ${String(micro)}`);
  if (micro < 0) return -floorToCents(-micro);
  return micro - (micro % MICRO_PER_CENT);
}

/** True when `micro` is a whole number of centimes (a budget a person can type). */
export function isWholeCents(micro: number): boolean {
  return Number.isSafeInteger(micro) && micro % MICRO_PER_CENT === 0;
}

/**
 * `micro` at `decimals` places, toward zero, as an integer count of those places (whole units
 * at 0, centimes at 2): the digits a figure shows, never more than the amount.
 */
export function unitsDown(micro: number, decimals: number): number {
  if (!Number.isSafeInteger(micro))
    throw new Error(`money: not an integer micro amount: ${String(micro)}`);
  const scale = 10 ** (6 - decimals);
  const abs = Math.abs(micro);
  const units = (abs - (abs % scale)) / scale;
  return micro < 0 ? -units : units;
}

/**
 * Whether a typed amount ("0.015", "1,005", "CHF 0.015") has more than two decimals, so it names
 * no whole centime. A comma counts as the decimal comma here; an amount that is not a number at
 * all is the caller's own refusal.
 */
export function hasMoreThanTwoDecimals(text: string): boolean {
  const t = text
    .trim()
    .replace(/^CHF\s*/i, "")
    .replace(/'/g, "");
  return /^-?\d*[.,]\d{3,}$/.test(t);
}

/** A typed amount (a number) with more than two decimals (chat's `amountChf`, `budgetChf`). */
export function numberHasMoreThanTwoDecimals(value: number): boolean {
  if (!Number.isFinite(value)) return false;
  const micro = Math.round(value * 1_000_000);
  // Float noise (0.29 * 1e6 = 289999.99999999994) is within a micro of a whole centime.
  return Math.abs(value * 1_000_000 - micro) < 1e-3 ? !isWholeCents(micro) : true;
}

/**
 * A01 (W8j-lce-reviewround): the figures of one total said apart, as the session log says each
 * line's share: each is the running total cut to whole centimes less the one before, so the
 * figures add up to the total cut to whole centimes (the header's figure), and none is more than
 * its part plus what the parts before it carried. Before, each part was rounded on its own: two
 * parts of CHF 0.005 read CHF 0.01 each beside a total of CHF 0.01.
 */
export function centShares(parts: readonly number[]): number[] {
  let run = 0;
  let before = 0;
  return parts.map((part) => {
    run += Math.max(0, Math.round(part));
    const cut = floorToCents(run);
    const share = cut - before;
    before = cut;
    return share;
  });
}

/**
 * A01 with W15-72 and W8f-left-24: a total of estimates said beside its rows (the plan card's
 * "About CHF 0.25 for the 2 tasks.", a session's "It promised 2 tasks, about CHF 0.25." and the
 * review's "against an estimate of CHF 0.25"): the rows' figures as each reads, cut to whole
 * centimes, added up, so the total is the sum of what the rows say. When every row reads under a
 * centime, the exact sum (its words say "less than CHF 0.01"). Before, the card added the rows'
 * cut figures and the start line cut the sum: CHF 0.125 and CHF 0.135 read CHF 0.25 on the card
 * and CHF 0.26 in the session's start line.
 */
export function rowsTotal(rows: readonly number[]): number {
  let exact = 0;
  let shown = 0;
  for (const row of rows) {
    const micro = Math.max(0, Math.round(row));
    exact += micro;
    shown += floorToCents(micro);
  }
  return shown > 0 ? shown : exact;
}
