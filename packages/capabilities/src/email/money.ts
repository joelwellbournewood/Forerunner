/**
 * Minimal money helpers for the email module (micro-units, ADR 0008). They mirror the
 * conventions of @forerunner/billing (integer micro-units, half-up rounding, CHF display) so
 * the orchestrator can pass billing's rate source and estimator straight into the ports.
 */
import { ForerunnerError } from "@forerunner/platform";

export const MICRO_PER_UNIT = 1_000_000;

export function roundHalfUp(x: number): number {
  return x < 0 ? -Math.floor(-x + 0.5) : Math.floor(x + 0.5);
}

function assertRate(rate: number): number {
  if (!Number.isFinite(rate) || rate <= 0) {
    throw new ForerunnerError("validation", "exchange rate must be a positive number", {
      details: { rate },
    });
  }
  return rate;
}

export function chfToUsdMicro(chfMicro: number, rateChfPerUsd: number): number {
  return roundHalfUp(chfMicro / assertRate(rateChfPerUsd));
}

export function usdToChfMicro(usdMicro: number, rateChfPerUsd: number): number {
  return roundHalfUp(usdMicro * assertRate(rateChfPerUsd));
}

/**
 * "CHF 5.00" from micro-units, two decimals, in the whole centimes it holds, toward zero (A01;
 * ADR 0008, amendment of 2026-12-09): before, half-up, so CHF 4.986 read CHF 4.99.
 */
export function formatChfMicro(chfMicro: number): string {
  const m = Math.round(chfMicro);
  const cents = (m - (m % 10_000)) / 10_000;
  const negative = cents < 0;
  const abs = Math.abs(cents);
  return `${negative ? "-" : ""}CHF ${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, "0")}`;
}

/** Format a USD micro amount as CHF at the given rate. */
export function formatUsdMicroAsChf(usdMicro: number, rateChfPerUsd: number): string {
  return formatChfMicro(usdToChfMicro(usdMicro, rateChfPerUsd));
}

/**
 * A cost or an estimate as the person reads it in a mail (A01 fix-up 2; ADR 0008, amendment of
 * 2026-12-09, point 1): above zero under a centime "less than CHF 0.01", as every screen says it
 * (the runtime's `moneyWords`); nothing spent stays "CHF 0.00". Before, the floor made a task that
 * booked CHF 0.0068 mail "Cost: CHF 0.00". A cap the person typed has whole centimes and keeps
 * `formatChfMicro`.
 */
export function chfMicroWords(chfMicro: number): string {
  const m = Math.round(chfMicro);
  const text = formatChfMicro(m);
  return m > 0 && text === "CHF 0.00" ? "less than CHF 0.01" : text;
}

/** The same for a USD micro amount at the given rate. */
export function usdMicroAsChfWords(usdMicro: number, rateChfPerUsd: number): string {
  return chfMicroWords(usdToChfMicro(usdMicro, rateChfPerUsd));
}

/** Local calendar day (YYYY-MM-DD) of an instant in an IANA time zone; UTC when the zone is unknown. */
export function localDayKey(ms: number, timeZone: string): string {
  return dayFormatter(timeZone).format(new Date(ms));
}

const formatters = new Map<string, Intl.DateTimeFormat>();

function dayFormatter(timeZone: string): Intl.DateTimeFormat {
  const cached = formatters.get(timeZone);
  if (cached) return cached;
  let fmt: Intl.DateTimeFormat;
  try {
    fmt = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
  } catch {
    fmt = new Intl.DateTimeFormat("en-CA", {
      timeZone: "UTC",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
  }
  formatters.set(timeZone, fmt);
  return fmt;
}
