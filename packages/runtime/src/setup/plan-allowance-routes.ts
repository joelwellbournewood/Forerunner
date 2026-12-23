import { writeFileSync } from "node:fs";
import { TWO_DECIMALS } from "@forerunner/billing/cents";
import type { AppDirs, Clock } from "@forerunner/platform";
import type { StateStore } from "@forerunner/state";
import type { Vault } from "@forerunner/vault";
import { Hono } from "hono";
import { updateSourceLimits } from "../wiring/billing-pick.ts";
import {
  PLAN_USD_MONTHLY_ENV,
  type PlanAllowance,
  type PlanAllowanceOrigin,
  planAllowanceOf,
  resolvePlanAllowance,
} from "./plan-allowance.ts";
import { PlanAllowanceBody, type PlanAllowanceView } from "./types.ts";
import { configPath, readConfig, runSetup, SECRET_NAMES } from "./wizard.ts";

/**
 * Settings → Claude subscription allowance (U-052): the plan allowance (ADR 0044) as a field in
 * the app. 1.0.4 took it only from `fr setup --plan-usd-monthly`, `FORERUNNER_PLAN_USD_MONTHLY`
 * or `config.json`, none of which the installed app offers, so every install ran on the
 * default and a Max subscriber's work stopped early.
 *
 * The person enters dollars per month: `config.json`'s `subscription.planUsdMonthly` (what the next
 * start resolves) and the subscription billing row's `limits.planUsdMicro` (what the next pick and
 * the plan share read), so it takes effect at once and after a restart.
 *   GET  /settings/plan-allowance               -> PlanAllowanceView
 *   POST /settings/plan-allowance { usdMonthly } -> PlanAllowanceView
 */
export interface PlanAllowanceRoutesDeps {
  dirs: AppDirs;
  env: NodeJS.ProcessEnv;
  vault: Vault;
  clock: Clock;
  store: Pick<StateStore, "billingSource" | "auditLog">;
  humanId: string;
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

/** The audit row a Settings save writes (below). */
const PLAN_ALLOWANCE_TOOL = "settings.plan_allowance";

export function createPlanAllowanceRoutes(deps: PlanAllowanceRoutesDeps): Hono {
  const app = new Hono();
  const overriding = (origin: PlanAllowanceOrigin) => origin === "option" || origin === "env";

  const subscriptionRow = async () =>
    (await deps.store.billingSource.list({ human_id: deps.humanId }, { limit: 100 })).find(
      (r) => r.credential_ref === SECRET_NAMES.anthropicOauth,
    );

  async function view(): Promise<PlanAllowanceView> {
    const composed = deps.current();
    const inForce = overriding(composed.origin)
      ? composed
      : resolvePlanAllowance([
          { value: readConfig(deps.dirs)?.subscription?.planUsdMonthly, origin: "config" },
        ]);
    const row = await subscriptionRow();
    const cap = row?.limits.planShareCap;
    return {
      subscription: await deps.vault.has(SECRET_NAMES.anthropicOauth),
      usdMonthly: round2(inForce.usdMonthly),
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
      // every typed amount gets; before, 160.005 was kept as $160.01 (round2, half-up).
      if (parsed.error.issues.some((i) => i.message === TWO_DECIMALS)) {
        return c.json(
          { code: "validation", message: TWO_DECIMALS, details: { reason: "usd_decimals" } },
          400,
        );
      }
      return c.json(
        {
          code: "validation",
          message: "Enter the allowance as a positive amount of dollars per month, e.g. 160.",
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
    const next = planAllowanceOf(round2(parsed.data.usdMonthly), "config");
    if (!(next.usdMicro > 0)) {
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
            subscription: { planUsdMonthly: next.usdMonthly },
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
        // L4-creds-1: the shares worked out with the earlier allowance stop counting from now
        // (the same amount saved again is no change).
        ...(limits.planUsdMicro !== next.usdMicro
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
        input_summary: `usd_monthly: ${parsed.data.usdMonthly}`,
        result_summary: `usd_monthly: ${next.usdMonthly}`,
        occurred_at: deps.clock.nowIso(),
      })
      .catch(() => undefined);
    return c.json({ ...(await view()), changeLine } satisfies PlanAllowanceView);
  });

  return app;
}
