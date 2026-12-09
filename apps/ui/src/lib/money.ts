/**
 * Money display. The daemon sends USD micro-units plus CHF micro-units computed at the day's
 * rate (ADR 0008, ADR 0011); the UI shows CHF with two decimals and never USD, a tooltip included
 * (design section 5 rule 7; w8i-redo-words, W8i-wnc-usdtip). A figure reads the whole centimes it
 * holds, never more (A01, ADR 0008 amendment of 2026-12-09): the one helper is the billing
 * package's dependency-free `cents.ts`, reached through `@forerunner/runtime/session/money-words`
 * because the rest of billing pulls in Node-only modules.
 */
import {
  CHF_TWO_DECIMALS,
  floorToCents,
  hasMoreThanTwoDecimals,
  rowsTotal,
  unitsDown,
} from "@forerunner/runtime/session/money-words";

export { CHF_TWO_DECIMALS, floorToCents, hasMoreThanTwoDecimals, rowsTotal };

export interface MoneyLike {
  usdMicro: number;
  chfMicro: number;
}

const MICRO = 1_000_000;

function roundHalfUp(value: number): number {
  return value < 0 ? -Math.round(-value) : Math.round(value);
}

/**
 * "12.34" from chf micro-units: the places it holds, never more (4,986,712 reads "4.98"; A01).
 * Throws on a non-integer.
 */
export function formatAmount(micro: number, decimals = 2): string {
  if (!Number.isInteger(micro)) throw new Error(`money: not an integer micro amount: ${micro}`);
  const units = unitsDown(micro, decimals);
  const negative = units < 0;
  const abs = Math.abs(units);
  const divisor = 10 ** decimals;
  const whole = Math.floor(abs / divisor);
  const frac = abs % divisor;
  const wholeStr = String(whole).replace(/\B(?=(\d{3})+(?!\d))/g, "'");
  const fracStr = decimals > 0 ? `.${String(frac).padStart(decimals, "0")}` : "";
  return `${negative ? "-" : ""}${wholeStr}${fracStr}`;
}

/** "CHF 12.34". */
export function formatChf(chfMicro: number): string {
  return `CHF ${formatAmount(chfMicro)}`;
}

/**
 * An amount as a person reads it (the daemon's `moneyWords`, design §5 rule 7, W15-74): above
 * zero it never reads "CHF 0.00" (a running task's spend, a meter beside "Less than CHF 0.01."),
 * but "less than CHF 0.01"; nothing spent stays "CHF 0.00".
 */
export function chfWords(chfMicro: number): string {
  const formatted = formatChf(chfMicro);
  return chfMicro > 0 && formatted === "CHF 0.00" ? "less than CHF 0.01" : formatted;
}

/** An estimate in words (W15-74): "about CHF 0.40", or "less than CHF 0.01" under a centime. */
export function aboutChf(chfMicro: number): string {
  const words = chfWords(chfMicro);
  return words === formatChf(chfMicro) ? `about ${words}` : words;
}

/** The display string for a Money value: CHF only, never "CHF 0.00" above zero (`chfWords`). */
export function formatMoney(money: MoneyLike): string {
  return chfWords(money.chfMicro);
}

/** 0..1 share of `spent` against `cap`; 0 when the cap is zero; clamps above 1 to 1. */
export function spendRatio(spent: MoneyLike, cap: MoneyLike): number {
  if (cap.chfMicro <= 0) return 0;
  return Math.min(1, Math.max(0, spent.chfMicro / cap.chfMicro));
}

/** Whole percent for a bar label. */
export function percent(ratio: number): string {
  return `${Math.round(ratio * 100)}%`;
}

/**
 * CHF decimal input ("12.5", or "1,50" with a decimal comma, as typed in Switzerland and
 * Germany; design §6) to micro-units; null when not a finite non-negative number. A comma is a
 * decimal comma only when it is the one separator and one or two digits follow it: "1,250" is
 * refused rather than read as 1.25 or 1250.
 */
export function chfToMicro(input: string): number | null {
  // A01 (W8j-lce-budgetround): CHF has two decimals; "0.015" names no centime and is refused
  // (`chfInputProblem` says why) rather than rounded to one the person did not type.
  if (hasMoreThanTwoDecimals(input)) return null;
  let trimmed = input
    .trim()
    .replace(/^CHF\s*/i, "")
    .replace(/'/g, "");
  if (trimmed.length === 0) return null;
  if (trimmed.includes(",")) {
    if (!/^\d+,\d{1,2}$/.test(trimmed)) return null;
    trimmed = trimmed.replace(",", ".");
  }
  const value = Number(trimmed);
  if (!Number.isFinite(value) || value < 0) return null;
  return roundHalfUp(value * MICRO);
}

/**
 * A01 (W8j-lce-budgetround): why a typed CHF amount cannot be read as one, when the reason is its
 * decimals: more than two name no centime (CHF 0.015). Null otherwise (empty, a whole-centime
 * amount, or one the field refuses in its own words).
 */
export function chfInputProblem(input: string): string | null {
  return hasMoreThanTwoDecimals(input) ? CHF_TWO_DECIMALS : null;
}

/**
 * CHF micro-units to USD micro-units at the rate implied by a Money pair (usd/chf), or the
 * documented default rate (ADR 0008: 0.80 CHF per USD) when the pair carries no CHF.
 */
export const DEFAULT_CHF_PER_USD = 0.8;

/**
 * USD micro-units to CHF micro-units at the rate a Money pair implies, or the default rate:
 * for the few amounts the daemon sends in USD only (an intake card's estimates, an eval
 * budget), so the person still reads CHF (U-074).
 */
export function usdMicroToChfMicro(usdMicro: number, reference?: MoneyLike): number {
  const rate =
    reference && reference.chfMicro > 0 && reference.usdMicro > 0
      ? reference.chfMicro / reference.usdMicro
      : DEFAULT_CHF_PER_USD;
  return roundHalfUp(Math.max(0, usdMicro) * rate);
}
/**
 * W8h-st2-typedbudget: the first Money pair that carries the daemon's rate (both figures above
 * zero), for a CHF amount the person types: the project's `rate` first (one US dollar at the
 * daemon's rate), then any other pair. A budget of 0/0 carries none; undefined when no pair does,
 * and then the conversions above use the documented default.
 */
export function rateOf(...pairs: (MoneyLike | null | undefined)[]): MoneyLike | undefined {
  return pairs.find((m): m is MoneyLike => !!m && m.usdMicro > 0 && m.chfMicro > 0);
}
export function chfMicroToUsdMicro(chfMicro: number, reference?: MoneyLike): number {
  const rate =
    reference && reference.chfMicro > 0 && reference.usdMicro > 0
      ? reference.chfMicro / reference.usdMicro
      : DEFAULT_CHF_PER_USD;
  return roundHalfUp(chfMicro / rate);
}
