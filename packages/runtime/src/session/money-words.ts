/**
 * A01 (ADR 0008, amendment of 2026-12-09): the one rounding rule for money a person reads, from
 * the billing package's dependency-free module, so the desktop's browser build uses the same
 * helper as the daemon (`apps/ui/src/lib/money.ts` imports it from here).
 */
export {
  CHF_TWO_DECIMALS,
  centShares,
  floorToCents,
  hasMoreThanTwoDecimals,
  isWholeCents,
  MICRO_PER_CENT,
  numberHasMoreThanTwoDecimals,
  rowsTotal,
  unitsDown,
} from "@forerunner/billing/cents";

/**
 * One money rule for what a person reads (W14-6, polish-words; design §5 rule 7): an amount above
 * zero never reads "CHF 0.00", which beside a budget with no room read as a contradiction
 * ("Ended before the project's budget of CHF 0.01 ran out. CHF 0.00."); below a centime it is "less than
 * CHF 0.01". Nothing spent stays "CHF 0.00". `formatted` is the amount as the caller words it
 * ("CHF 0.00"), `amount` the same amount in micro units of any currency.
 */
export function moneyWords(formatted: string, amount: number): string {
  return amount > 0 && /^CHF 0\.00$/.test(formatted.trim()) ? "less than CHF 0.01" : formatted;
}

/**
 * An estimate in words (W15-74): "about CHF 0.40", or "less than CHF 0.01" for one under a
 * centime ("about less than" says nothing more), never "about CHF 0.00" for an amount above zero.
 */
export function aboutWords(formatted: string, amount: number): string {
  const w = moneyWords(formatted, amount);
  return w === formatted ? `about ${formatted}` : w;
}

/** The same at the start of a sentence: "Less than CHF 0.01." */
export function moneyWordsFirst(formatted: string, amount: number): string {
  const w = moneyWords(formatted, amount);
  return w.charAt(0).toUpperCase() + w.slice(1);
}
