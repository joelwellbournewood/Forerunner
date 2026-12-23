/**
 * Money display (ADR 0128): the daemon sends whole micro-dollars and the UI says them with the one
 * formatter, the billing package's dependency-free `cents.ts`, reached through
 * `@forerunner/runtime/session/money-words` because the rest of billing pulls in Node-only modules.
 */
import { usdWords } from "@forerunner/runtime/session/money-words";

export * from "@forerunner/runtime/session/money-words";

/** Said beside a list whose figures, each to the cent, do not add up to its total as it reads. */
export const ROUNDED_NOTE =
  "Each figure is rounded to the cent, so a list can differ from the total by a few cents.";

export interface MoneyLike {
  usdMicro: number;
}

/** The display string for a Money value (`usdWords`). */
export function formatMoney(money: MoneyLike): string {
  return usdWords(money.usdMicro);
}

/** 0..1 share of `spent` against `cap`; 0 when the cap is zero; clamps above 1 to 1. */
export function spendRatio(spent: MoneyLike, cap: MoneyLike): number {
  if (cap.usdMicro <= 0) return 0;
  return Math.min(1, Math.max(0, spent.usdMicro / cap.usdMicro));
}

/** Whole percent for a bar label. */
export function percent(ratio: number): string {
  return `${Math.round(ratio * 100)}%`;
}
