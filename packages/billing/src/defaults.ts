/**
 * Spec defaults (Open decisions): monthly cap CHF 150 per human, session cap CHF 5.
 * Caps are enforced in USD micro-units; CHF defaults are converted at the day's rate when
 * the caps are built, so a rate move changes the USD figure, not the CHF promise.
 */
import { type Caps, DEFAULT_RESERVE_SHARE } from "./caps.ts";
import { chfMicro, chfToUsdMicro } from "./money.ts";
import type { RateSource } from "./rates.ts";
import { DEFAULT_PLAN_SHARE_CAP } from "./router.ts";

export const DEFAULT_MONTHLY_CAP_CHF = 150;
export const DEFAULT_SESSION_CAP_CHF = 5;

/**
 * w8i-redo-words (W8i-chf-sessiondefault, ADR 0008 point 2): the default session budget in USD
 * micro-units, CHF 5.00 at the day's rate. The one place a session with no budget of its own gets
 * its cap (the daemon, the commands, the cloud runner), so the CHF 5.00 Settings says is the CHF a
 * session may spend at any rate (before, a USD constant: CHF 7.81 at 1.25).
 */
export function defaultSessionCapUsdMicro(rateChfPerUsd: number): number {
  return chfToUsdMicro(chfMicro(DEFAULT_SESSION_CAP_CHF), rateChfPerUsd);
}

export interface ChfCaps {
  monthlyChf?: number;
  sessionChf?: number;
  projectChf?: number;
  taskChf?: number;
  runChf?: number;
  reserveShare?: number;
  planShareCap?: number;
}

/** Build USD caps from CHF figures at a given rate (defaults filled in). */
export function capsFromChf(chf: ChfCaps, rateChfPerUsd: number): Caps {
  const toUsd = (c: number) => chfToUsdMicro(chfMicro(c), rateChfPerUsd);
  const caps: Caps = {
    monthUsdMicro: toUsd(chf.monthlyChf ?? DEFAULT_MONTHLY_CAP_CHF),
    sessionUsdMicro: toUsd(chf.sessionChf ?? DEFAULT_SESSION_CAP_CHF),
    reserveShare: chf.reserveShare ?? DEFAULT_RESERVE_SHARE,
    planShareCap: chf.planShareCap ?? DEFAULT_PLAN_SHARE_CAP,
  };
  if (chf.projectChf !== undefined) caps.projectUsdMicro = toUsd(chf.projectChf);
  if (chf.taskChf !== undefined) caps.taskUsdMicro = toUsd(chf.taskChf);
  if (chf.runChf !== undefined) caps.runUsdMicro = toUsd(chf.runChf);
  return caps;
}

/** Default caps at the rate for `dateIso`, with optional CHF overrides. */
export async function defaultCaps(
  rates: RateSource,
  dateIso: string,
  overrides: ChfCaps = {},
): Promise<Caps> {
  const rate = await rates.chfPerUsd(dateIso);
  return capsFromChf(overrides, rate);
}
