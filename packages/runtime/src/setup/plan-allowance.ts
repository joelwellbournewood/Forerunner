import {
  formatUsd,
  hasMoreThanTwoDecimals,
  parseUsd,
  TWO_DECIMALS,
} from "@forerunner/billing/cents";
import { ForerunnerError } from "@forerunner/platform";

/**
 * The subscription's plan allowance (ADR 0044): the estimated API-equivalent usage, in US dollars
 * per UTC month, that the plan usage share is computed against. The provider reports no plan usage
 * to the Agent SDK, so the daemon estimates the share as the month's "subscription" ledger rows
 * at list price over this allowance, and the caps stop subscription work at `planShareCap` of
 * it (spec I.1, I.5). It is a first-class setup input: the interactive question, Settings,
 * `fr setup --plan-usd-monthly` (each kept as `config.json`'s `subscription.planUsdMonthly`) or
 * `FORERUNNER_PLAN_USD_MONTHLY`; when nothing says, a conservative default applies so the plan
 * level always exists. The value is never a secret.
 */
export const PLAN_USD_MONTHLY_ENV = "FORERUNNER_PLAN_USD_MONTHLY";

/**
 * The default allowance per month when no input sets one: the price of a mid plan, deliberately
 * low so an unconfigured install stops subscription work (and asks) early rather than late.
 */
export const DEFAULT_PLAN_USD_MONTHLY = 40;

/**
 * "$160.00 a month" (W8j-rvcr-allowformat, design section 5): an allowance as the setup question,
 * the setup summary and Settings say it.
 */
export function usdAMonth(usdMicro: number): string {
  return `${formatUsd(usdMicro)} a month`;
}

/** Where the allowance in force came from, most explicit first. */
export type PlanAllowanceOrigin = "flag" | "option" | "env" | "prompt" | "config" | "default";

export interface PlanAllowance {
  usdMonthly: number;
  /** The same in usd_micro: the subscription row's `limits.planUsdMicro`. */
  usdMicro: number;
  origin: PlanAllowanceOrigin;
}

/**
 * A typed allowance with more than two decimals ("160.005", 160.005), which names no
 * cent: the setup question and `--plan-usd-monthly` refuse it in `TWO_DECIMALS`, as Settings does
 * (A01 fixup1, W8j-lce-budgetround).
 */
export function planUsdHasMoreThanTwoDecimals(value: unknown): boolean {
  return typeof value === "number" || typeof value === "string"
    ? hasMoreThanTwoDecimals(String(value))
    : false;
}

/**
 * A positive amount of dollars a month from the setup question, a flag, an environment value or a
 * config field: 160, "160", "160.50", "160,50" or "$160"; null for anything else (absent, empty,
 * zero, negative, more than two decimals, another currency). Never throws.
 */
export function parsePlanUsdMonthly(value: unknown): number | null {
  if (typeof value !== "number" && typeof value !== "string") return null;
  const micro = parseUsd(String(value));
  return micro !== null && micro > 0 ? micro / 1_000_000 : null;
}

/** `parsePlanUsdMonthly`, or a `validation` error naming the input (never echoing it). */
export function assertPlanUsdMonthly(value: unknown, what: string): number {
  const n = parsePlanUsdMonthly(value);
  if (n !== null) return n;
  if (planUsdHasMoreThanTwoDecimals(value))
    throw new ForerunnerError("validation", `${what}: ${TWO_DECIMALS}`, {
      details: { reason: "usd_decimals" },
    });
  throw new ForerunnerError(
    "validation",
    `${what} must be a positive amount of dollars per month, e.g. 160`,
  );
}

export function planAllowanceOf(usdMonthly: number, origin: PlanAllowanceOrigin): PlanAllowance {
  return { usdMonthly, usdMicro: Math.round(usdMonthly * 1_000_000), origin };
}

/** A figure from a file or the environment with more decimals than cents, to the nearest cent. */
function keptPlanUsd(c: { value: unknown; origin: PlanAllowanceOrigin }): number | null {
  if (c.origin !== "config" && c.origin !== "env") return null;
  const cents = planUsdHasMoreThanTwoDecimals(c.value) ? Math.round(Number(c.value) * 100) : 0;
  return cents > 0 ? cents / 100 : null;
}

/**
 * The allowance in force: the first candidate that parses, in the order given (callers list
 * them most explicit first: a flag, the environment, the prompt's answer, the config file),
 * else the default. A figure kept with more than two decimals (an earlier version wrote the dollars it
 * worked out) counts to the nearest cent: nobody is there to be asked again.
 */
export function resolvePlanAllowance(
  candidates: readonly ({ value: unknown; origin: PlanAllowanceOrigin } | null)[],
): PlanAllowance {
  for (const c of candidates) {
    const n = c ? (parsePlanUsdMonthly(c.value) ?? keptPlanUsd(c)) : null;
    if (c && n !== null) return planAllowanceOf(n, c.origin);
  }
  return planAllowanceOf(DEFAULT_PLAN_USD_MONTHLY, "default");
}

/** One line for a setup summary or a status view: the amount, and where it came from. */
export function describePlanAllowance(a: PlanAllowance): string {
  const amount = `plan allowance ${usdAMonth(a.usdMicro)}`;
  switch (a.origin) {
    case "default":
      return `${amount} (default; set it with fr setup --plan-usd-monthly or in Settings, Claude subscription allowance)`;
    case "flag":
      return `${amount} from --plan-usd-monthly`;
    case "option":
      return `${amount} from the composition`;
    case "env":
      return `${amount} from ${PLAN_USD_MONTHLY_ENV}`;
    case "prompt":
      return `${amount} as entered`;
    case "config":
      return `${amount} from config.json`;
  }
}
