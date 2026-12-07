import type { Migration } from "./types.ts";

/**
 * live-early fixup 2 (W8j-lce-factdates, N3): when a task's pull request was merged.
 * `merge_record.merged_at` is GitHub's `merged_at` where it was read (the watcher's merge on the
 * host, a restart's settle, a take-out's read of the merged pull request), else when Forerunner
 * recorded the merge (its own merge, a change that reached main through another). The chat's
 * facts and recall said a merged task's day from the record's `updated_at`, which every later
 * write moves (a take-out asked or closed, a rebuild owed), so "merged 4 Nov" became the day of
 * the take-out. A record queued again for a redo's new pull request clears it.
 *
 * One nullable column added at the end of the table, on both dialects (TEXT, as every
 * timestamp). No fill: a record merged before this migration reads NULL, and its day is said
 * from no record rather than from a later write. It touches neither `version` nor
 * `updated_at`. Written by hand and frozen.
 */
export const MIGRATION_0015: Migration = {
  version: 15,
  name: "merge-merged-at",
  up: {
    sqlite: [`ALTER TABLE "merge_record" ADD COLUMN "merged_at" TEXT`],
    postgres: [`ALTER TABLE "merge_record" ADD COLUMN IF NOT EXISTS "merged_at" TEXT`],
  },
};
