import { formatChf } from "@forerunner/billing";
import {
  CHF_TWO_DECIMALS,
  hasMoreThanTwoDecimals,
  numberHasMoreThanTwoDecimals,
} from "@forerunner/billing/cents";
import { ForerunnerError } from "@forerunner/platform";
import { BUDGET_FILL_CHF_PER_USD, budgetUsdOfChf } from "@forerunner/state/budget-chf";

/**
 * The subscription's plan allowance (ADR 0044): the estimated API-equivalent usage, in USD per
 * UTC month, that the plan usage share is computed against. The provider reports no plan usage
 * to the Agent SDK, so the daemon estimates the share as the month's "subscription" ledger rows
 * at list price over this allowance, and the caps stop subscription work at `planShareCap` of
 * it (spec I.1, I.5). It is a first-class setup input: the interactive question and
 * `fr setup --plan-chf-monthly` (in CHF, kept as `config.json`'s `subscription.planChfMonthly`,
 * its USD at the day's rate: w8j-carried-rest), Settings (the same), or an operator's explicit
 * USD (`fr setup --plan-usd-monthly`, `FORERUNNER_PLAN_USD_MONTHLY`, `planUsdMonthly` alone);
 * when nothing says, a conservative default applies so the plan level always exists. The value
 * is never a secret.
 */
export const PLAN_USD_MONTHLY_ENV = "FORERUNNER_PLAN_USD_MONTHLY";

/**
 * The default allowance, CHF of API-equivalent usage per month, when no input sets one: the
 * price of a mid plan, deliberately low so an unconfigured install stops subscription work
 * (and asks) early rather than late. Raise it in Settings or with `fr setup --plan-chf-monthly`.
 *
 * sk-carried-nc (W8j-rvcr-allowdefault; ADR 0008 point 2, amended 2026-12-04): a budget the
 * person is offered is CHF, so the default is CHF 40.00 at every rate and its USD is built at the
 * day's rate (`planAllowanceOfChf`), as the job defaults are (`DEFAULT_CALIBRATION_RUN_CHF`).
 * Before, it was the USD 50 below said at the day's rate: CHF 62.50 at 1.25, CHF 35.00 at 0.70.
 */
export const DEFAULT_PLAN_CHF_MONTHLY = 40;

/**
 * The default an earlier version used, USD per month (CHF 40.00 at the fill rate 0.80): a
 * subscription row that holds exactly this USD with no CHF beside it was seeded with that default
 * (`isEarlierDefault`), so the next start gives it the CHF default.
 */
export const DEFAULT_PLAN_USD_MONTHLY = 50;

/** The row's limits of an earlier version's default allowance: USD 50 and no CHF set. */
export function isEarlierDefault(limits: {
  planUsdMicro?: unknown;
  planChfMicro?: unknown;
}): boolean {
  return (
    limits.planUsdMicro === DEFAULT_PLAN_USD_MONTHLY * 1_000_000 &&
    limits.planChfMicro === undefined
  );
}

/**
 * "CHF 160.00 a month" (W8j-rvcr-allowformat, design section 5): an allowance in CHF as the setup
 * question, the setup summary and Settings say it.
 */
export function chfAMonth(chfMicro: number): string {
  return `${formatChf(chfMicro)} a month`;
}

/** Where the allowance in force came from, most explicit first. */
export type PlanAllowanceOrigin = "flag" | "option" | "env" | "prompt" | "config" | "default";

export interface PlanAllowance {
  usdMonthly: number;
  /** The same in usd_micro: the subscription row's `limits.planUsdMicro`. */
  usdMicro: number;
  /**
   * w8j-chf-budgets (ADR 0008's amendment of 2026-12-03): the CHF the person set in Settings,
   * the value kept (`config.json`'s `subscription.planChfMonthly`, the row's
   * `limits.planChfMicro`); the USD above is it at the day's rate. The setup question and
   * `--plan-chf-monthly` set it the same way (w8j-carried-rest). Absent for an allowance given in
   * USD (`--plan-usd-monthly`, the environment, the default).
   */
  chfMicro?: number;
  origin: PlanAllowanceOrigin;
}

/**
 * A positive finite number of USD from a flag, an environment value or a config field; null
 * for anything else (absent, empty, not a plain decimal, zero, negative). Never throws.
 */
export function parsePlanUsdMonthly(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) && value > 0 ? value : null;
  if (typeof value !== "string") return null;
  const text = value.trim();
  if (!/^\d+(\.\d+)?$/.test(text)) return null;
  const n = Number(text);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/**
 * A01 fixup1 (W8j-lce-budgetround; ADR 0008 amendment of 2026-12-09, point 3): a typed allowance
 * with more than two decimals ("160.005", "160,005", 160.005), which names no centime. The setup
 * question and `--plan-chf-monthly` refuse it in `CHF_TWO_DECIMALS`, as Settings does.
 */
export function planChfHasMoreThanTwoDecimals(value: unknown): boolean {
  if (typeof value === "number") return numberHasMoreThanTwoDecimals(value);
  return typeof value === "string" && hasMoreThanTwoDecimals(value);
}

/**
 * w8j-carried-rest (W8j-chf-setupallowance): a positive amount of CHF a month as the person types
 * it at the setup question or in `fr setup --plan-chf-monthly`: "160", "160.50", "160,50" or
 * "CHF 160"; null for anything else. Never throws.
 *
 * A01 fixup1 (W8j-lce-budgetround): more than two decimals is null (`planChfHasMoreThanTwoDecimals`
 * says why). Before, it was rounded to the centime: "160.005" was kept as CHF 160.01 and
 * "99.999" as CHF 100.00, more than the person typed.
 */
export function parsePlanChfMonthly(value: unknown): number | null {
  if (planChfHasMoreThanTwoDecimals(value)) return null;
  const text =
    typeof value === "string"
      ? value
          .trim()
          .replace(/^chf\s*/i, "")
          .replace(/^(\d+),(\d{1,2})$/, "$1.$2")
      : value;
  const n = parsePlanUsdMonthly(text);
  if (n === null) return null;
  const chf = Math.round(n * 100) / 100;
  return chf > 0 ? chf : null;
}

/** `parsePlanChfMonthly`, or a `validation` error naming the input (never echoing it). */
export function assertPlanChfMonthly(value: unknown, what: string): number {
  const n = parsePlanChfMonthly(value);
  if (n === null) {
    if (planChfHasMoreThanTwoDecimals(value)) {
      throw new ForerunnerError("validation", `${what}: ${CHF_TWO_DECIMALS}`, {
        details: { reason: "chf_decimals" },
      });
    }
    throw new ForerunnerError(
      "validation",
      `${what} must be a positive amount of CHF per month, e.g. 160`,
    );
  }
  return n;
}

/**
 * w8j-carried-rest (W8j-chf-setupallowance): the CHF per USD a setup run builds the USD beside a
 * CHF allowance at, for an earlier version that reads only `planUsdMonthly`:
 * FORERUNNER_CHF_PER_USD, else 0.80. The daemon starts at the same rate
 * (`configuredChfPerUsd`) and reads the CHF at its rate of the day, so this USD is never what
 * the plan share is worked out on.
 */
export function chfPerUsdOfEnv(env: Record<string, string | undefined>): number {
  const fromEnv = Number(env.FORERUNNER_CHF_PER_USD);
  return Number.isFinite(fromEnv) && fromEnv > 0 ? fromEnv : BUDGET_FILL_CHF_PER_USD;
}

/** `parsePlanUsdMonthly`, or a `validation` error naming the input (never echoing it). */
export function assertPlanUsdMonthly(value: unknown, what: string): number {
  const n = parsePlanUsdMonthly(value);
  if (n === null) {
    throw new ForerunnerError(
      "validation",
      `${what} must be a positive number of USD per month, e.g. 100`,
    );
  }
  return n;
}

export function planAllowanceOf(usdMonthly: number, origin: PlanAllowanceOrigin): PlanAllowance {
  return { usdMonthly, usdMicro: Math.round(usdMonthly * 1_000_000), origin };
}

/**
 * w8j-chf-budgets: the allowance the person set as `chfMonthly` CHF, its USD at `chfPerUsd` (the
 * day's rate), as the store builds the row's `planUsdMicro` from `planChfMicro`.
 */
export function planAllowanceOfChf(
  chfMonthly: number,
  chfPerUsd: number,
  origin: PlanAllowanceOrigin,
): PlanAllowance {
  const chfMicro = Math.round(chfMonthly * 1_000_000);
  const usdMicro = budgetUsdOfChf(chfMicro, chfPerUsd);
  return { usdMonthly: usdMicro / 1_000_000, usdMicro, chfMicro, origin };
}

/**
 * `config.json`'s allowance as a `resolvePlanAllowance` candidate value: the CHF set in Settings
 * (`planChfMonthly`) at the day's rate when there is one, else the USD stored
 * (`planUsdMonthly`, from `fr setup` or an earlier version).
 */
export function configPlanAllowance(
  subscription: { planUsdMonthly?: unknown; planChfMonthly?: unknown } | undefined,
  chfPerUsd: number,
): PlanAllowance | null {
  const chf = parsePlanUsdMonthly(subscription?.planChfMonthly);
  if (chf !== null && chfPerUsd > 0) return planAllowanceOfChf(chf, chfPerUsd, "config");
  const usd = parsePlanUsdMonthly(subscription?.planUsdMonthly);
  return usd !== null ? planAllowanceOf(usd, "config") : null;
}

/**
 * The allowance in force: the first candidate that parses, in the order given (callers list
 * them most explicit first: a flag, the environment, the prompt's answer, the config file),
 * else the default.
 */
export function resolvePlanAllowance(
  candidates: readonly ({ value: unknown; origin: PlanAllowanceOrigin } | PlanAllowance | null)[],
  /** The day's rate the default's USD is built at (sk-carried-nc); the fill rate when absent. */
  chfPerUsd: number = BUDGET_FILL_CHF_PER_USD,
): PlanAllowance {
  for (const c of candidates) {
    if (c === null) continue;
    // w8j-chf-budgets: an allowance already worked out (the CHF set in Settings at the day's rate).
    if ("usdMicro" in c) return c;
    const n = parsePlanUsdMonthly(c.value);
    if (n !== null) return planAllowanceOf(n, c.origin);
  }
  return planAllowanceOfChf(
    DEFAULT_PLAN_CHF_MONTHLY,
    chfPerUsd > 0 ? chfPerUsd : BUDGET_FILL_CHF_PER_USD,
    "default",
  );
}

/**
 * One line for a setup summary or a status view: the amount, and where it came from. An
 * allowance set in CHF (the setup question, `--plan-chf-monthly`, Settings) is said in the CHF
 * set, as Settings says it ("CHF 160.00 a month"; the default is CHF too, sk-carried-nc); one
 * given in USD (`--plan-usd-monthly`, the environment) in that USD.
 */
export function describePlanAllowance(a: PlanAllowance): string {
  const amount =
    a.chfMicro !== undefined
      ? `plan allowance ${chfAMonth(a.chfMicro)}`
      : `plan allowance USD ${a.usdMonthly}/month`;
  switch (a.origin) {
    case "default":
      return `${amount} (default; set it with fr setup --plan-chf-monthly or in Settings, Claude subscription allowance)`;
    case "flag":
      return `${amount} from ${a.chfMicro !== undefined ? "--plan-chf-monthly" : "--plan-usd-monthly"}`;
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
