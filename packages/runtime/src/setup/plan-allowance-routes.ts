import { writeFileSync } from "node:fs";
import { CHF_TWO_DECIMALS } from "@forerunner/billing/cents";
import type { AppDirs, Clock } from "@forerunner/platform";
import type { StateStore } from "@forerunner/state";
import type { Vault } from "@forerunner/vault";
import { Hono } from "hono";
import { updateSourceLimits } from "../wiring/billing-pick.ts";
import {
  configPlanAllowance,
  PLAN_USD_MONTHLY_ENV,
  type PlanAllowance,
  type PlanAllowanceOrigin,
  parsePlanUsdMonthly,
  planAllowanceOfChf,
  resolvePlanAllowance,
} from "./plan-allowance.ts";
import { PlanAllowanceBody, type PlanAllowanceView } from "./types.ts";
import { configPath, readConfig, runSetup, SECRET_NAMES } from "./wizard.ts";

/**
 * Settings → Claude subscription allowance (U-052): the plan allowance (ADR 0044) as a field in
 * the app. 1.0.4 took it only from `fr setup --plan-usd-monthly`, `FORERUNNER_PLAN_USD_MONTHLY`
 * or `config.json`, none of which the installed app offers, so every install ran on the USD 50
 * default and a Max subscriber's work stopped early.
 *
 * The person enters CHF per month, and the CHF is what is kept (w8j-chf-budgets, ADR 0008's
 * amendment of 2026-12-03): `config.json`'s `subscription.planChfMonthly` (what the next start
 * resolves, at that day's rate) and the subscription billing row's `limits.planChfMicro` (the
 * store builds `limits.planUsdMicro`, what the next pick and the plan share read, from it at the
 * day's rate), so it takes effect at once and after a restart, and a later rate never changes
 * the CHF the field shows. `planUsdMonthly` is written beside it at the day's rate for an
 * earlier version that reads only the USD.
 *   GET  /settings/plan-allowance               -> PlanAllowanceView
 *   POST /settings/plan-allowance { chfMonthly } -> PlanAllowanceView
 */
export interface PlanAllowanceRoutesDeps {
  dirs: AppDirs;
  env: NodeJS.ProcessEnv;
  vault: Vault;
  clock: Clock;
  store: Pick<StateStore, "billingSource" | "auditLog">;
  humanId: string;
  chfPerUsd: () => number;
  /** The allowance the runtime composed with (an `option` or `env` origin wins over the field). */
  current: () => PlanAllowance;
  /** Called with the allowance the field set, so the running runtime reports it. */
  onChanged?: (a: PlanAllowance) => void;
  /**
   * l4-cred-engine L4-creds-1 (CE-6): after the allowance is stored, the work that waited for
   * the subscription's share goes on as the stop's end decides; the line it returns says what
   * (null when nothing waited or the stop did not end).
   */
  onRaised?: () => Promise<string | null>;
}

/** The row's stop line when it has none (ADR 0044: `SEEDED_PLAN_SHARE_CAP`). */
const DEFAULT_STOP_SHARE = 0.95;

const round2 = (n: number) => Math.round(n * 100) / 100;

/** The audit row a Settings save writes (below): the CHF typed, and the USD stored at the rate. */
const PLAN_ALLOWANCE_TOOL = "settings.plan_allowance";
const SAVED_CHF = /^chf_monthly: (\d+(?:\.\d+)?)$/;
const SAVED_USD = /^usd_monthly: (\d+(?:\.\d+)?) at /;

/**
 * w8j-chf-budgets (the old-store check of 2026-12-04): an allowance an earlier version's Settings
 * saved is in config.json as USD only (`planUsdMonthly`: the CHF typed at that day's rate), so
 * at another rate the field read another CHF amount (CHF 160 saved at 0.80 read CHF 250.00 at
 * 1.25). The CHF typed is in the save's audit row ("chf_monthly: 160", "usd_monthly: 200 at
 * 0.8 CHF/USD"): when the newest save stored the USD config.json holds, its CHF is the
 * allowance set, written to config.json as `planChfMonthly` (the daemon's start calls this
 * before it resolves the allowance, so the billing row keeps the CHF too). A USD given another
 * way (`fr setup --plan-usd-monthly`) matches no save and stays the USD given. Returns the
 * subscription block written, or null when nothing changed.
 */
export async function fillPlanChfOfSettingsSave(deps: {
  dirs: AppDirs;
  store: Pick<StateStore, "auditLog">;
  humanId: string;
}): Promise<{ planUsdMonthly: number; planChfMonthly: number } | null> {
  const config = readConfig(deps.dirs);
  const subscription = config?.subscription;
  if (!config || !subscription || subscription.planChfMonthly !== undefined) return null;
  const usd = parsePlanUsdMonthly(subscription.planUsdMonthly);
  if (usd === null) return null;
  const saved = await deps.store.auditLog.latest({
    humanId: deps.humanId,
    tool: PLAN_ALLOWANCE_TOOL,
    allowed: true,
  });
  const chf = Number(SAVED_CHF.exec(saved?.input_summary ?? "")?.[1]);
  const savedUsd = Number(SAVED_USD.exec(saved?.result_summary ?? "")?.[1]);
  if (!(chf > 0) || !(savedUsd > 0) || round2(savedUsd) !== round2(usd)) return null;
  const filled = { planUsdMonthly: usd, planChfMonthly: round2(chf) };
  writeFileSync(
    configPath(deps.dirs),
    `${JSON.stringify({ ...config, subscription: filled }, null, 2)}\n`,
  );
  return filled;
}

export function createPlanAllowanceRoutes(deps: PlanAllowanceRoutesDeps): Hono {
  const app = new Hono();
  const overriding = (origin: PlanAllowanceOrigin) => origin === "option" || origin === "env";

  const subscriptionRow = async () =>
    (await deps.store.billingSource.list({ human_id: deps.humanId }, { limit: 100 })).find(
      (r) => r.credential_ref === SECRET_NAMES.anthropicOauth,
    );

  async function view(): Promise<PlanAllowanceView> {
    const composed = deps.current();
    const rate = deps.chfPerUsd();
    const inForce = overriding(composed.origin)
      ? composed
      : resolvePlanAllowance(
          [configPlanAllowance(readConfig(deps.dirs)?.subscription, rate)],
          rate,
        );
    const row = await subscriptionRow();
    const cap = row?.limits.planShareCap;
    return {
      subscription: await deps.vault.has(SECRET_NAMES.anthropicOauth),
      usdMonthly: round2(inForce.usdMonthly),
      // w8j-chf-budgets: the CHF set, as set; an allowance given in USD at the day's rate.
      chfMonthly:
        inForce.chfMicro !== undefined
          ? inForce.chfMicro / 1_000_000
          : round2(inForce.usdMonthly * rate),
      chfPerUsd: rate,
      origin: inForce.origin,
      overridden: overriding(composed.origin),
      stopShare: typeof cap === "number" && cap > 0 ? cap : DEFAULT_STOP_SHARE,
    };
  }

  app.get("/settings/plan-allowance", async (c) => c.json(await view()));

  app.post("/settings/plan-allowance", async (c) => {
    const parsed = PlanAllowanceBody.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) {
      // A01 fixup1 (W8j-lce-budgetround): more than two decimals is refused in the one sentence
      // every typed CHF gets; before, 160.005 was kept as CHF 160.01 (round2, half-up).
      if (parsed.error.issues.some((i) => i.message === CHF_TWO_DECIMALS)) {
        return c.json(
          { code: "validation", message: CHF_TWO_DECIMALS, details: { reason: "chf_decimals" } },
          400,
        );
      }
      return c.json(
        {
          code: "validation",
          message: "Enter the allowance as a positive amount of CHF per month, e.g. 160.",
          details: {},
        },
        400,
      );
    }
    const composed = deps.current();
    if (overriding(composed.origin)) {
      return c.json(
        {
          code: "validation",
          message: `${PLAN_USD_MONTHLY_ENV} is set on this computer and decides the allowance; remove it to set the allowance here.`,
          details: { origin: composed.origin },
        },
        409,
      );
    }
    const rate = deps.chfPerUsd();
    // w8j-chf-budgets: the CHF typed is the value kept; its USD at the day's rate.
    const next = planAllowanceOfChf(round2(parsed.data.chfMonthly), rate, "config");
    const usd = round2(next.usdMonthly);
    if (!(usd > 0) || !(next.chfMicro && next.chfMicro > 0)) {
      return c.json(
        { code: "validation", message: "The allowance is too small to store.", details: {} },
        400,
      );
    }
    // config.json: what the next start resolves (created as `fr setup` would when missing).
    if (!readConfig(deps.dirs)) {
      await runSetup(deps.vault, {
        nonInteractive: false,
        installRecord: false,
        dirs: deps.dirs,
        env: Object.fromEntries(
          Object.entries(deps.env).filter(([k]) => !/TOKEN|KEY|PLAN_USD/.test(k)),
        ),
      });
    }
    const config = readConfig(deps.dirs);
    if (config) {
      writeFileSync(
        configPath(deps.dirs),
        `${JSON.stringify(
          {
            ...config,
            subscription: { planUsdMonthly: usd, planChfMonthly: next.chfMicro / 1_000_000 },
          },
          null,
          2,
        )}\n`,
      );
    }
    // The billing row: what the next pick and the plan share read, so it applies at once.
    // Written with the version check (R-limitsrmw), so a rest or a wait written meanwhile stays.
    const row = await subscriptionRow();
    if (row)
      await updateSourceLimits(deps.store, row.id, (limits) => ({
        ...limits,
        planUsdMicro: next.usdMicro,
        planChfMicro: next.chfMicro ?? 0,
        // L4-creds-1: the shares worked out with the earlier allowance stop counting from now
        // (w8j-chf-budgets: a change of the CHF set; the same CHF saved again is none).
        ...((
          limits.planChfMicro !== undefined
            ? limits.planChfMicro !== next.chfMicro
            : limits.planUsdMicro !== next.usdMicro
        )
          ? { planAllowanceSetAt: deps.clock.nowIso() }
          : {}),
      }));
    deps.onChanged?.(next);
    const changeLine = deps.onRaised ? await deps.onRaised().catch(() => null) : null;
    await deps.store.auditLog
      .append({
        tool: PLAN_ALLOWANCE_TOOL,
        allowed: true,
        human_id: deps.humanId,
        input_summary: `chf_monthly: ${parsed.data.chfMonthly}`,
        result_summary: `usd_monthly: ${usd} at ${rate} CHF/USD`,
        occurred_at: deps.clock.nowIso(),
      })
      .catch(() => undefined);
    return c.json({ ...(await view()), changeLine } satisfies PlanAllowanceView);
  });

  return app;
}
