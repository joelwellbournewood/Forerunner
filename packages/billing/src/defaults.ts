/** The defaults of the plan's open decisions: $150 a month per person, $5 a session (ADR 0128). */
import { type Caps, DEFAULT_RESERVE_SHARE } from "./caps.ts";
import { usdMicro } from "./money.ts";
import { DEFAULT_PLAN_SHARE_CAP } from "./router.ts";

export const DEFAULT_MONTHLY_CAP_USD = 150;
export const DEFAULT_SESSION_CAP_USD = 5;

/**
 * The default session budget in micro-dollars: the one place a session with no budget of its own
 * gets its cap (the daemon, the commands, the cloud runner).
 */
export function defaultSessionCapUsdMicro(): number {
  return usdMicro(DEFAULT_SESSION_CAP_USD);
}

export interface UsdCaps {
  monthlyUsd?: number;
  sessionUsd?: number;
  projectUsd?: number;
  taskUsd?: number;
  runUsd?: number;
  reserveShare?: number;
  planShareCap?: number;
}

/** Caps in micro-dollars from dollar figures, the defaults filled in. */
export function capsFromUsd(usd: UsdCaps = {}): Caps {
  const caps: Caps = {
    monthUsdMicro: usdMicro(usd.monthlyUsd ?? DEFAULT_MONTHLY_CAP_USD),
    sessionUsdMicro: usdMicro(usd.sessionUsd ?? DEFAULT_SESSION_CAP_USD),
    reserveShare: usd.reserveShare ?? DEFAULT_RESERVE_SHARE,
    planShareCap: usd.planShareCap ?? DEFAULT_PLAN_SHARE_CAP,
  };
  if (usd.projectUsd !== undefined) caps.projectUsdMicro = usdMicro(usd.projectUsd);
  if (usd.taskUsd !== undefined) caps.taskUsdMicro = usdMicro(usd.taskUsd);
  if (usd.runUsd !== undefined) caps.runUsdMicro = usdMicro(usd.runUsd);
  return caps;
}
