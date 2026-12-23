/**
 * Money primitives (ADR 0008, ADR 0128): US dollars, for everything.
 *
 * Every amount is an integer number of micro-dollars: 1 USD = 1_000_000. Nothing stores or sums
 * floats. Safe integers cover about 9 billion dollars, far beyond any cap Forerunner enforces.
 *
 * Rounding rule, used everywhere a fractional value becomes an integer (decimal input to
 * micro-dollars, shares of a cap): half-up, with ties rounded away from zero (0.5 -> 1,
 * -0.5 -> -1). Binary float noise on decimal inputs (1.005 * 1e6 = 1004999.9999999999) is
 * absorbed by a tiny epsilon before flooring; the epsilon is far below any real tie at the
 * magnitudes money takes. How a figure is shown and typed is `cents.ts`.
 */
import { ForerunnerError } from "@forerunner/platform";
import { MICRO_PER_CENT } from "./cents.ts";

export * from "./cents.ts";

export const MICRO_PER_UNIT = 1_000_000;

const ROUNDING_EPSILON = 1e-7;

function validationError(message: string, details: Record<string, unknown>): ForerunnerError {
  return new ForerunnerError("validation", message, { details });
}

/** Round half-up (ties away from zero) to an integer. Throws on NaN or infinity. */
export function roundHalfUp(x: number): number {
  if (!Number.isFinite(x)) {
    throw validationError("cannot round a non-finite number", { value: String(x) });
  }
  const magnitude = Math.floor(Math.abs(x) + 0.5 + ROUNDING_EPSILON);
  if (magnitude === 0) return 0;
  return x < 0 ? -magnitude : magnitude;
}

/** True when `n` is a valid micro-unit amount (a safe integer). */
export function isMicro(n: unknown): n is number {
  return typeof n === "number" && Number.isSafeInteger(n);
}

/** Assert that `n` is an integer micro-unit amount; returns it for chaining. */
export function assertMicro(n: number, what = "amount"): number {
  if (!Number.isSafeInteger(n)) {
    throw validationError(`${what} must be an integer number of micro-units`, {
      what,
      value: String(n),
    });
  }
  return n;
}

/** Decimal amount (e.g. 1.5) to micro-units (1_500_000), rounding half-up. */
export function toMicro(amount: number): number {
  if (!Number.isFinite(amount)) {
    throw validationError("amount must be a finite number", { value: String(amount) });
  }
  return roundHalfUp(amount * MICRO_PER_UNIT);
}

/** USD decimal to usd_micro. */
export function usdMicro(usd: number): number {
  return toMicro(usd);
}

/** Integer cents to micro-units. */
export function fromCents(cents: number): number {
  if (!Number.isSafeInteger(cents)) {
    throw validationError("cents must be an integer", { value: String(cents) });
  }
  return cents * MICRO_PER_CENT;
}

/** Micro-units to integer cents, rounding half-up. */
export function toCents(micro: number): number {
  assertMicro(micro);
  return roundHalfUp(micro / MICRO_PER_CENT);
}

/** Micro-units to a decimal number. Display and arithmetic on the way out only. */
export function toDecimal(micro: number): number {
  assertMicro(micro);
  return micro / MICRO_PER_UNIT;
}

/** A share (0..n) of an amount, rounding half-up. */
export function shareOf(micro: number, share: number): number {
  assertMicro(micro);
  if (!Number.isFinite(share) || share < 0) {
    throw validationError("share must be a non-negative finite number", { share });
  }
  return roundHalfUp(micro * share);
}

/** spent / cap as a plain ratio; cap must be positive. */
export function ratioOf(spent: number, cap: number): number {
  assertMicro(spent, "spent");
  assertMicro(cap, "cap");
  if (cap <= 0) throw validationError("cap must be positive", { cap });
  return spent / cap;
}

/** Sum of micro-unit amounts; validates each term. */
export function sumMicro(values: Iterable<number>): number {
  let total = 0;
  for (const v of values) total += assertMicro(v);
  return assertMicro(total, "sum");
}
