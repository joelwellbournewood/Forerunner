import { chfToUsdMicro, floorToCents } from "@forerunner/billing";
import { budgetChfOfUsd } from "@forerunner/state/budget-chf";
import type { Money } from "./api-types.ts";

/**
 * A01 (W8j-mgsk-leftcent, never cut: money; ADR 0008's amendment of 2026-12-09): what is left of
 * a budget, as every screen and every Continue says it. The CHF set less the CHF booked, cut to
 * whole centimes toward zero (`floorToCents`): a figure of what is left is never more than what
 * is left, and it is the figure a Continue starts with, so the start has exactly what its line
 * named. Its USD is that CHF at the day's rate (the CHF figure is the budget, W8i-chf-anchor).
 * Before, the desktop's Update rounded 4,986,712 micro-CHF half-up to CHF 4.99 while the phone's
 * card floored it to CHF 4.98, and a Continue started with the USD left turned back into CHF at
 * the day's rate (another figure again once the rate moved).
 */
export function leftMoney(capChfMicro: number, spentChfMicro: number, chfPerUsd: number): Money {
  const chfMicro = floorToCents(Math.max(0, Math.round(capChfMicro - spentChfMicro)));
  return { chfMicro, usdMicro: chfMicro > 0 ? chfToUsdMicro(chfMicro, chfPerUsd) : 0 };
}

/**
 * The CHF a ledger sum booked (ADR 0008 point 2: each entry keeps the CHF of its day); a sum with
 * no entry, or entries an earlier version wrote without CHF, reads `usdMicro` at `chfPerUsd`.
 */
export function bookedChfOf(
  sum: { usd_micro: number; chf_micro: number; entries: number } | null | undefined,
  usdMicro: number,
  chfPerUsd: number,
): number {
  return sum && sum.entries > 0 && (sum.chf_micro > 0 || sum.usd_micro === 0)
    ? sum.chf_micro
    : budgetChfOfUsd(usdMicro, chfPerUsd);
}

/** A session's budget in CHF: the figure set, or (a row an earlier version wrote) its USD at the rate. */
export function sessionCapChf(
  s: { budget_cap_usd_micro: number; budget_cap_chf_micro?: number | null },
  chfPerUsd: number,
): number {
  const chf = s.budget_cap_chf_micro ?? 0;
  return chf > 0 ? chf : budgetChfOfUsd(s.budget_cap_usd_micro, chfPerUsd);
}

/**
 * A01 (SK-hv-2, rule continue-budget-chf-roundtrip, never cut: money; ADR 0008's amendment of
 * 2026-12-09): what is left of a session's budget, from its row and its ledger's sum, the one
 * figure its page's wait block, its Continue and its credential-wait continuation name. The CHF
 * set (`sessionCapChf`) less the CHF its ledger booked (`bookedChfOf`; a sum that could not be
 * read: the row's spend at the rate), cut to whole centimes (`leftMoney`); a session that spent
 * nothing has exactly the CHF the person set left (w8j-start-truth). Before, the runner
 * kept its continuation with the CHF set less the row's live USD counter at the rate of the
 * moment, and that counter misses what only the ledger books (the critic's review of a finished
 * task): the continuation went on with more than its page named and than was left of the CHF.
 */
export function sessionLeftOf(
  s: {
    budget_cap_usd_micro: number;
    budget_cap_chf_micro?: number | null;
    spent_usd_micro: number;
  },
  booked: { usd_micro: number; chf_micro: number; entries: number } | null | undefined,
  chfPerUsd: number,
): Money {
  return leftMoney(
    sessionCapChf(s, chfPerUsd),
    bookedChfOf(booked, booked ? booked.usd_micro : s.spent_usd_micro, chfPerUsd),
    chfPerUsd,
  );
}

/**
 * sk-carried-nc (W8j-mg4-loglines), A01 part (b): the rate a session's log lines read their USD
 * at (ADR 0008's amendment of 2026-12-04, point 2), on the desktop and on the phone alike: its
 * ledger's CHF over its USD; with nothing booked, the rate of the day it started as its start line
 * stored it (its budget's CHF over the USD built for it); else `chfPerUsd`. Before, the state
 * service read the phone's log at its own rate, so a review's cost said another CHF there.
 */
export async function sessionBookedRate(
  store: {
    costLedger: {
      sum(filter: {
        sessionId: string;
      }): Promise<{ usd_micro: number; chf_micro: number; entries: number }>;
    };
    event: {
      ofTypes(
        sessionId: string,
        types: string[],
        opts?: { limit?: number },
      ): Promise<readonly { payload: unknown }[]>;
    };
  },
  sessionId: string,
  chfPerUsd: number,
): Promise<number> {
  const sum = await store.costLedger
    .sum({ sessionId })
    .catch(() => ({ usd_micro: 0, chf_micro: 0, entries: 0 }));
  if (sum.entries > 0) {
    return sum.usd_micro > 0 && sum.chf_micro > 0 ? sum.chf_micro / sum.usd_micro : chfPerUsd;
  }
  const [started] = await store.event
    .ofTypes(sessionId, ["session.started"], { limit: 1 })
    .catch(() => []);
  const p = (started?.payload ?? {}) as Record<string, unknown>;
  const capUsd = p.budgetCapUsdMicro;
  const capChf = p.budgetCapChfMicro;
  return typeof capUsd === "number" && typeof capChf === "number" && capUsd > 0 && capChf > 0
    ? capChf / capUsd
    : chfPerUsd;
}
