import type { Migration } from "./types.ts";

/**
 * W4 (ADR 0130): what a task's branch started from beyond the tasks it waits for. A task of a
 * GitHub project starts from the project with all accepted work in it; the accepted tasks whose
 * pull requests were still open then are in its branch, so its own pull request merges after
 * theirs and follows them when they are redone, closed or cancelled.
 *
 * `task.builds_on` lists those tasks' ids, NULL when there were none, for a task of a project in a
 * folder, and for every task stored before this migration (its branch holds the tasks in
 * `depends_on` alone).
 *
 * One nullable column added at the end of the table, on both dialects. No fill. It touches
 * neither `version` nor `updated_at`. Written by hand and frozen.
 */
export const MIGRATION_0019: Migration = {
  version: 19,
  name: "task-builds-on",
  up: {
    sqlite: [`ALTER TABLE "task" ADD COLUMN "builds_on" TEXT`],
    postgres: [`ALTER TABLE "task" ADD COLUMN IF NOT EXISTS "builds_on" JSONB`],
  },
};
