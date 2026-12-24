import type { Migration } from "./types.ts";

/**
 * Tasks side by side (ADR 0136): `task.files`, the files and folders a task is expected to change,
 * as its plan named them; NULL when nobody said, and the task then runs alone.
 *
 * A nullable column added at the end of the table, on both dialects. No fill. Written by hand and
 * frozen.
 */
export const MIGRATION_0021: Migration = {
  version: 21,
  name: "task-files",
  up: {
    sqlite: [`ALTER TABLE "task" ADD COLUMN "files" TEXT`],
    postgres: [`ALTER TABLE "task" ADD COLUMN IF NOT EXISTS "files" JSONB`],
  },
};
