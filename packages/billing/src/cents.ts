/**
 * Money as a person reads and types it: US dollars, for everything (ADR 0128).
 *
 * Amounts are whole micro-dollars (1 USD = 1_000_000). A figure is shown to the nearest cent,
 * "$1,250.00", and an amount above zero under a cent reads "less than $0.01". Limits are
 * enforced on the exact micro-dollars, never on a figure. An amount the app offers to spend (a
 * Continue's budget, an "at most") is made whole cents before it is shown (`floorToCents`,
 * `ceilToCents`), so what a button says is what it spends.
 *
 * This file imports nothing, so the desktop's browser build (through
 * `@forerunner/runtime/session/money-words`) uses the same helpers as the daemon.
 */

/** Micro-dollars in one cent. */
export const MICRO_PER_CENT = 10_000;

function assertInteger(micro: number): void {
  if (!Number.isSafeInteger(micro))
    throw new Error(`money: not an integer micro amount: ${String(micro)}`);
}

/** `micro` in the whole cents it holds, toward zero: 4_986_712 gives 4_980_000. */
export function floorToCents(micro: number): number {
  assertInteger(micro);
  if (micro < 0) return -floorToCents(-micro);
  return micro - (micro % MICRO_PER_CENT);
}

/** `micro` up to the next whole cent, away from zero: 4_980_001 gives 4_990_000. */
export function ceilToCents(micro: number): number {
  assertInteger(micro);
  if (micro < 0) return -ceilToCents(-micro);
  const cut = floorToCents(micro);
  return cut === micro ? micro : cut + MICRO_PER_CENT;
}

/** `micro` to the nearest whole cent, half away from zero: the figure a person reads. */
export function roundToCents(micro: number): number {
  assertInteger(micro);
  if (micro < 0) return -roundToCents(-micro);
  // From the rest, never `micro` plus half a cent: "no limit" is the largest whole amount there is.
  const rest = micro % MICRO_PER_CENT;
  return micro - rest + (rest >= MICRO_PER_CENT / 2 ? MICRO_PER_CENT : 0);
}

/** True when `micro` is a whole number of cents (a budget a person can type). */
export function isWholeCents(micro: number): boolean {
  return Number.isSafeInteger(micro) && micro % MICRO_PER_CENT === 0;
}

/** "1,250.00", "-0.40": to the nearest cent, no sign for the currency. */
export function formatAmount(micro: number): string {
  const cents = roundToCents(micro) / MICRO_PER_CENT;
  const abs = Math.abs(cents);
  const whole = String(Math.floor(abs / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${cents < 0 ? "-" : ""}${whole}.${String(abs % 100).padStart(2, "0")}`;
}

/** "$1,250.00", "-$0.40". */
export function formatUsd(micro: number): string {
  const amount = formatAmount(micro);
  return amount.startsWith("-") ? `-$${amount.slice(1)}` : `$${amount}`;
}

/** "$5", "$12.50": without a trailing ".00". */
export function formatUsdShort(micro: number): string {
  return formatUsd(micro).replace(/\.00$/, "");
}

/** What an amount above zero under a cent reads as. */
export const UNDER_A_CENT = "less than $0.01";

/** A cost as a person reads it: never "$0.00" for money that was spent; "$0.00" for none. */
export function usdWords(micro: number): string {
  const amount = Number.isFinite(micro) ? Math.max(0, Math.round(micro)) : 0;
  return amount > 0 && amount < MICRO_PER_CENT ? UNDER_A_CENT : formatUsd(amount);
}

/** An estimate: "about $0.40", or "less than $0.01" ("about less than" says nothing more). */
export function aboutUsd(micro: number): string {
  const words = usdWords(micro);
  return words === UNDER_A_CENT ? words : `about ${words}`;
}

/** The same at the start of a sentence: "Less than $0.01." */
export function usdWordsFirst(micro: number): string {
  const words = usdWords(micro);
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** The refusal of a typed amount with more than two decimals. */
export const TWO_DECIMALS = "A dollar amount has at most two decimals, like 0.01 or 0.02.";
/** "1.250" is a thousand and more to some, one and a quarter to others: the figures it could be. */
function eitherAmount(text: string): string | null {
  const m = /^([1-9]\d{0,2})\.(\d\d)0$/.exec(bareAmount(text));
  if (!m) return null;
  return `"${text.trim()}" could be $${m[1]},${m[2]}0 or $${m[1]}.${m[2]}. Type the one you mean.`;
}
/** The refusal of an amount typed in another currency. */
export const DOLLARS_ONLY =
  'Forerunner counts in US dollars. Give the amount in dollars, like "$5".';

/** Commas between groups of three digits part thousands, but never after a leading zero: "0,015". */
const groupsThousands = (n: string) => /^-?[1-9]\d{0,2}(?:,\d{3})+(?:\.\d*)?$/.test(n);

/** A typed amount without its currency and thousands separators: "USD 1,250" gives "1250". */
function bareAmount(text: string): string {
  const bare = text
    .trim()
    .replace(/^(?:US\$|USD|\$)\s*/i, "")
    .replace(/\s*(?:USD|US\$|\$|(?:US\s+)?dollars?)$/i, "")
    .replace(/[' ](?=\d{3}(?:\D|$))/g, "");
  return groupsThousands(bare) ? bare.replace(/,/g, "") : bare;
}

/** An amount named in another currency: "CHF 5", "5 francs", "€5". */
export function otherCurrency(text: string): boolean {
  return /(?:^|[^a-z])(?:chf|eur|gbp|euros?|(?:swiss\s+)?francs?|franken|s?fr|pounds?)(?:[^a-z]|$)|[€£]/i.test(
    text,
  );
}

/** Whether a typed amount ("0.015", "$0.015") has more than two decimals, so it names no cent. */
export function hasMoreThanTwoDecimals(text: string): boolean {
  return /^-?\d*[.,]\d{3,}$/.test(bareAmount(text));
}

/** The same for a number (chat's and the commands' amounts). */
export function numberHasMoreThanTwoDecimals(value: number): boolean {
  if (!Number.isFinite(value)) return false;
  const micro = Math.round(value * 1_000_000);
  // Float noise (0.29 * 1e6 = 289999.99999999994) is within a micro of a whole cent.
  return Math.abs(value * 1_000_000 - micro) < 1e-3 ? !isWholeCents(micro) : true;
}

/**
 * A typed amount in micro-dollars: "5", "$5", "USD 5.50", "5,50" (a decimal comma), "1,250";
 * null when it is none (`amountProblem` says why).
 */
export function parseUsd(text: string): number | null {
  if (otherCurrency(text) || hasMoreThanTwoDecimals(text)) return null;
  const bare = bareAmount(text).replace(/^(\d+),(\d{1,2})$/, "$1.$2");
  if (!/^\d+(?:\.\d{0,2})?$|^\.\d{1,2}$/.test(bare)) return null;
  return Math.round(Number(bare) * 100) * MICRO_PER_CENT;
}

/** Why a typed amount cannot be read, when the app can say: its currency or its decimals. */
export function amountProblem(text: string): string | null {
  if (otherCurrency(text)) return DOLLARS_ONLY;
  return hasMoreThanTwoDecimals(text) ? (eitherAmount(text) ?? TWO_DECIMALS) : null;
}

const NUMBER = "(\\d{1,3}(?:,\\d{3})+(?:\\.\\d+)?|\\d+(?:[.,]\\d+)?)";
const NAMED_BEFORE = new RegExp(`(US\\$|\\$|€|£|\\b(?:USD|CHF|EUR|GBP))\\s*${NUMBER}`, "gi");
/** "1,250", with no currency beside it. */
const BARE_THOUSANDS = /(?<![\d.,])[1-9]\d{0,2}(?:,\d{3})+(?![\d,])/g;
/** What stands right before an amount in a command: "to 2k", "give it 1 250 dollars". */
const BEFORE_AMOUNT =
  "(?<=(?:\\b(?:to|auf|with|mit|it|him|her|them|ihm|ihr|ihnen|usd)\\s+|\\$\\s*))";
const SPACED = new RegExp(`${BEFORE_AMOUNT}[1-9]\\d{0,2}(?:[' ]\\d{3})+(?![\\d'])`, "gi");
const THOUSANDS = new RegExp(`${BEFORE_AMOUNT}(\\d+(?:[.,]\\d{1,2})?)\\s?k\\b`, "gi");
const CENTS = /(?<![\d.,])(\d+)\s*(?:cents?\b|¢)/gi;
const NAMED_AFTER = new RegExp(`${NUMBER}\\s*(?:US\\$|\\$|USD\\b|dollars?\\b)`, "gi");

/**
 * A line with each amount as "N dollars", the one form the typed commands match: "give it $1,250"
 * and "give it 1250 usd" give "give it 1250 dollars". Another currency keeps its name after the
 * number ("€20" gives "20 €"), so the command can say `DOLLARS_ONLY`. "2k", "1 250", "50 cents"
 * and "5 bucks" are the dollars they name.
 */
export function amountsInWords(line: string): string {
  const number = (n: string) => (groupsThousands(n) ? n.replace(/,/g, "") : n.replace(",", "."));
  return line
    .replace(SPACED, (n) => n.replace(/\D/g, ""))
    .replace(THOUSANDS, (_all, n: string) => String(Math.round(Number(n.replace(",", ".")) * 1000)))
    .replace(CENTS, (_all, n: string) => `${(Number(n) / 100).toFixed(2)} dollars`)
    .replace(/(\d)\s*bucks?\b/gi, "$1 dollars")
    .replace(NAMED_BEFORE, (_all, name: string, n: string) =>
      /\$|usd/i.test(name) ? `${n} dollars` : `${number(n)} ${name}`,
    )
    .replace(/dollars\s+dollars?\b/gi, "dollars")
    .replace(NAMED_AFTER, (_all, n: string) => `${number(n)} dollars`)
    .replace(BARE_THOUSANDS, (n) => n.replace(/,/g, ""));
}

/**
 * The parts of one total said apart, as the session log says each line's share: each is the
 * running total as it reads less the one before, so the figures add up to the total's.
 */
export function centShares(parts: readonly number[]): number[] {
  let run = 0;
  let before = 0;
  return parts.map((part) => {
    run += Math.max(0, Math.round(part));
    const at = run < MICRO_PER_CENT ? 0 : roundToCents(run);
    const share = at - before;
    before = at;
    return share;
  });
}

/** The parts of one total in words, adding up to it; a part above zero is never "$0.00". */
export function shareWords(parts: readonly number[]): string[] {
  const shares = centShares(parts);
  return parts.map((part, i) => {
    const share = shares[i] ?? 0;
    return share === 0 && part > 0 ? UNDER_A_CENT : formatUsd(share);
  });
}

/**
 * A total said beside its rows (a plan card's "About $0.25 for the 2 tasks."): the rows' figures
 * as each reads, added up, so the total is the sum of what the rows say. When every row reads
 * under a cent, the exact sum.
 */
export function rowsTotal(rows: readonly number[]): number {
  let exact = 0;
  let shown = 0;
  for (const row of rows) {
    const micro = Math.max(0, Math.round(row));
    exact += micro;
    shown += micro < MICRO_PER_CENT ? 0 : roundToCents(micro);
  }
  return shown > 0 ? shown : exact;
}
