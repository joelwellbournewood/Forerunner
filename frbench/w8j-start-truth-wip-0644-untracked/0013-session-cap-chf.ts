import type { Migration } from "./types.ts";

/**
 * w8j-start-truth (W8j-rvchf-sessioncap, never cut; ADR 0008 point 2 and its amendment of
 * 2026-12-04): a session's budget is the CHF the person typed; what it allows in US dollars
 * follows the day's rate. A session's cap was stored in USD only (`budget_cap_usd_micro`, built
 * from the CHF typed at the rate of the moment it started), so CHF 8.00 typed at 0.80 read CHF
 * 12.50 on the session's page after a restart at 1.25 and CHF 7.00 at 0.70.
 *
 * `session.budget_cap_chf_micro` holds the CHF figure: the stored value. The store's session
 * repository rebuilds `budget_cap_usd_micro` from it at the day's rate as each row is read
 * (`budgetAt`, the one helper of migration 0012), and a write that names only the USD figure gets
 * its CHF at the day's rate (`budgetWrite`). The fill, for each row with a cap and no CHF figure
 * yet: the USD at 0.80, the rate every install ran at unless FORERUNNER_CHF_PER_USD said otherwise
 * (`BUDGET_FILL_CHF_PER_USD`, as 0012 filled a task's budget), rounded half away from zero. A row
 * without a cap (a conversation's, 0) keeps 0.
 *
 * One column added at the end of the table and one data UPDATE, on both dialects; idempotent (a
 * second run fills nothing: every filled row has a CHF figure). It touches neither `version` nor
 * `updated_at`: the cap is the same cap, read in the currency it was set in. Written by hand and
 * frozen.
 */
export const MIGRATION_0013: Migration = {
  version: 13,
  name: "session-cap-chf",
  up: {
    sqlite: [
      `ALTER TABLE "session" ADD COLUMN "budget_cap_chf_micro" INTEGER NOT NULL DEFAULT 0`,
      `UPDATE "session" SET "budget_cap_chf_micro" = CAST(ROUND("budget_cap_usd_micro" * 0.8) AS INTEGER) WHERE "budget_cap_usd_micro" > 0 AND "budget_cap_chf_micro" = 0`,
    ],
    postgres: [
      `ALTER TABLE "session" ADD COLUMN IF NOT EXISTS "budget_cap_chf_micro" BIGINT NOT NULL DEFAULT 0`,
      `UPDATE "session" SET "budget_cap_chf_micro" = ROUND("budget_cap_usd_micro" * 0.8)::bigint WHERE "budget_cap_usd_micro" > 0 AND "budget_cap_chf_micro" = 0`,
    ],
  },
};
