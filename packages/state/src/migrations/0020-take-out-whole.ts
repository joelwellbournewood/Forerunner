import type { Migration } from "./types.ts";

/**
 * Taking a task's work out, whole, and putting it back on GitHub too (ADR 0130's amendment of
 * 2026-12-23, the walk's points 3, 4 and 15).
 *
 * - `merge_record.earlier_merges`: a redone task has one record, of its newest pull request; the
 *   merges before it whose work is still in the project, oldest first, NULL for none.
 * - `merge_record.put_back_pr_number` and `put_back_pr_url`: the open pull request that brings work
 *   back that was taken out.
 * - `task.folder_left`: the files of a task taken out of its folder that still hold some of its work,
 *   because later work changed the same lines; NULL when all of it is out.
 * - `task.taken_out_by`: the task an agent does by hand to take this one's work out, where git
 *   cannot; NULL for none.
 *
 * Nullable columns added at the end of their tables, on both dialects. No fill. Written by hand
 * and frozen.
 */
export const MIGRATION_0020: Migration = {
  version: 20,
  name: "take-out-whole",
  up: {
    sqlite: [
      `ALTER TABLE "merge_record" ADD COLUMN "earlier_merges" TEXT`,
      `ALTER TABLE "merge_record" ADD COLUMN "put_back_pr_number" INTEGER`,
      `ALTER TABLE "merge_record" ADD COLUMN "put_back_pr_url" TEXT`,
      `ALTER TABLE "task" ADD COLUMN "folder_left" TEXT`,
      `ALTER TABLE "task" ADD COLUMN "taken_out_by" TEXT`,
    ],
    postgres: [
      `ALTER TABLE "merge_record" ADD COLUMN IF NOT EXISTS "earlier_merges" JSONB`,
      `ALTER TABLE "merge_record" ADD COLUMN IF NOT EXISTS "put_back_pr_number" BIGINT`,
      `ALTER TABLE "merge_record" ADD COLUMN IF NOT EXISTS "put_back_pr_url" TEXT`,
      `ALTER TABLE "task" ADD COLUMN IF NOT EXISTS "folder_left" JSONB`,
      `ALTER TABLE "task" ADD COLUMN IF NOT EXISTS "taken_out_by" TEXT`,
    ],
  },
};
