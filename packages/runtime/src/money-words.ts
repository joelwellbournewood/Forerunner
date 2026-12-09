/**
 * Money as a person reads it (U-074): CHF, never USD. Amounts are kept in USD micro-units
 * (AGENTS.md); a text that has no day's rate at hand (a refusal, an estimate on a card) converts
 * at `DEFAULT_CHF_PER_USD`, the rate the billing package falls back to.
 */
import { DEFAULT_CHF_PER_USD, formatChf, usdToChfMicro } from "@forerunner/billing";
import { aboutWords, moneyWords } from "./session/money-words.ts";

/** "CHF 1.20" for a USD micro amount, at `chfPerUsd` (the default rate without one). */
export function chfText(usdMicro: number, chfPerUsd: number = DEFAULT_CHF_PER_USD): string {
  const usd = Number.isFinite(usdMicro) ? Math.max(0, Math.round(usdMicro)) : 0;
  return formatChf(usdToChfMicro(usd, chfPerUsd));
}

/**
 * A01 fix-up 2 (ADR 0008, amendment of 2026-12-09, point 1): an amount in CHF micro as the person
 * reads it, in the whole centimes it holds, and "less than CHF 0.01" above zero under a centime
 * (`moneyWords`), never "CHF 0.00" for money that was spent. Nothing stays "CHF 0.00". The one
 * helper for a figure formatted from CHF micro outside the session log's own words: the run's
 * line in the task drawer, the credential switch lines, the calibration report, chat's facts.
 */
export function chfMicroWords(chfMicro: number): string {
  const amount = Number.isFinite(chfMicro) ? Math.max(0, Math.round(chfMicro)) : 0;
  return moneyWords(formatChf(amount), amount);
}

/**
 * The same for a USD micro amount at `rate` (`usdToChfMicro`); with `"about"`, an estimate:
 * "about CHF 0.40", or "less than CHF 0.01" (`aboutWords`). Before (A01 fix-up 2), a plan
 * approval's step read "(coder, about CHF 0.00)" for an estimate of CHF 0.006.
 */
export function chfWordsAt(usdMicro: number, rate: number, about?: "about"): string {
  const usd = Number.isFinite(usdMicro) ? Math.max(0, Math.round(usdMicro)) : 0;
  const chf = usdToChfMicro(usd, rate);
  return about ? aboutWords(formatChf(chf), chf) : moneyWords(formatChf(chf), chf);
}
