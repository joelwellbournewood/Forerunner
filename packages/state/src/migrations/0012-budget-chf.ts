import type { Migration } from "./types.ts";

/**
 * w8j-chf-budgets (W8j-chf-project, W8j-chf-task; the decision of 2026-12-03 10:55 UTC, ADR 0008's
 * amendment of 2026-12-03): every budget a person sets is the CHF amount they set; what it allows
 * in US dollars follows the day's rate. A project budget and a task budget were stored in USD only
 * (`budget_usd_micro`, the project's CHF figure beside it in `settings.budget_chf_micro` since
 * W8i), so CHF 20.00 set at 0.80 CHF per USD read CHF 31.25 at 1.25 and CHF 17.50 at 0.70, and a
 * session stopped at a different CHF figure than the one set.
 *
 * `project.budget_chf_micro` and `task.budget_chf_micro` hold the CHF figure: the stored value.
 * Every reader takes the USD from one helper that builds it from this figure at the day's rate
 * (`budgetAt`; the store's project and task repositories rebuild `budget_usd_micro` with it as a
 * row is read). The fill, for each row with a budget (`budget_usd_micro` > 0) and no CHF figure yet:
 *   1. the stored CHF pair (`settings.budget_chf_micro`, a project's, written by budget.set since
 *      W8i), else
 *   2. the USD at the row's stored rate (a project whose settings keep a session-budget window
 *      also keep the rate it was set at, `settings.session_budget_override.rate_chf_per_usd`: the
 *      only rate a project or task row stores), else
 *   3. the USD at 0.80, the rate every install ran at unless FORERUNNER_CHF_PER_USD said otherwise.
 * So an old store at its usual rate still shows what it showed. Rounding is half away from zero
 * (SQLite's ROUND, Postgres's numeric ROUND), as `roundHalfUp` rounds a positive amount. A row
 * without a budget keeps 0.
 *
 * Two columns added at the end of their tables and two data UPDATEs, on both dialects; idempotent
 * (a second run fills nothing: every filled row has a CHF figure). It touches neither `version`
 * nor `updated_at`: the budget is the same budget, read in the currency it was set in. Written by
 * hand and frozen.
 */
export const MIGRATION_0012: Migration = {
  version: 12,
  name: "budget-chf",
  up: {
    sqlite: [
      `ALTER TABLE "project" ADD COLUMN "budget_chf_micro" INTEGER NOT NULL DEFAULT 0`,
      `ALTER TABLE "task" ADD COLUMN "budget_chf_micro" INTEGER NOT NULL DEFAULT 0`,
      `UPDATE "project" SET "budget_chf_micro" = CASE WHEN json_type("settings", '$.budget_chf_micro') IN ('integer', 'real') AND json_extract("settings", '$.budget_chf_micro') > 0 THEN CAST(ROUND(json_extract("settings", '$.budget_chf_micro')) AS INTEGER) WHEN json_type("settings", '$.session_budget_override.rate_chf_per_usd') IN ('integer', 'real') AND json_extract("settings", '$.session_budget_override.rate_chf_per_usd') > 0 THEN CAST(ROUND("budget_usd_micro" * json_extract("settings", '$.session_budget_override.rate_chf_per_usd')) AS INTEGER) ELSE CAST(ROUND("budget_usd_micro" * 0.8) AS INTEGER) END WHERE "budget_usd_micro" > 0 AND "budget_chf_micro" = 0`,
      `UPDATE "task" SET "budget_chf_micro" = CAST(ROUND("budget_usd_micro" * 0.8) AS INTEGER) WHERE "budget_usd_micro" > 0 AND "budget_chf_micro" = 0`,
    ],
    postgres: [
      `ALTER TABLE "project" ADD COLUMN IF NOT EXISTS "budget_chf_micro" BIGINT NOT NULL DEFAULT 0`,
      `ALTER TABLE "task" ADD COLUMN IF NOT EXISTS "budget_chf_micro" BIGINT NOT NULL DEFAULT 0`,
      `UPDATE "project" SET "budget_chf_micro" = CASE WHEN jsonb_typeof("settings"->'budget_chf_micro') = 'number' AND ("settings"->>'budget_chf_micro')::numeric > 0 THEN ROUND(("settings"->>'budget_chf_micro')::numeric)::bigint WHEN jsonb_typeof("settings"->'session_budget_override'->'rate_chf_per_usd') = 'number' AND ("settings"->'session_budget_override'->>'rate_chf_per_usd')::numeric > 0 THEN ROUND("budget_usd_micro" * ("settings"->'session_budget_override'->>'rate_chf_per_usd')::numeric)::bigint ELSE ROUND("budget_usd_micro" * 0.8)::bigint END WHERE "budget_usd_micro" > 0 AND "budget_chf_micro" = 0`,
      `UPDATE "task" SET "budget_chf_micro" = ROUND("budget_usd_micro" * 0.8)::bigint WHERE "budget_usd_micro" > 0 AND "budget_chf_micro" = 0`,
    ],
  },
};
