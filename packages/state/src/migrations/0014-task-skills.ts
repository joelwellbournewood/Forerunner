import type { Migration } from "./types.ts";

/**
 * skills-agents, wave 44 (SK-27; ADR 0124's amendment of 2026-12-06): the skills the project
 * manager named for a task, from the specialist's skills on in the project. `task.skills` is
 * NULL for every skill on for the task's specialist (a task a person or chat wrote, and every
 * task stored before this migration), [] for none, and a list of skill names for those. The run
 * loads only names that are on for its specialist when it starts.
 *
 * One nullable column added at the end of the table, on both dialects (TEXT holding JSON in
 * SQLite, JSONB in Postgres, as every json column). No fill: an old task reads NULL, which is
 * what it ran with before. It touches neither `version` nor `updated_at`. Written by hand and
 * frozen.
 */
export const MIGRATION_0014: Migration = {
  version: 14,
  name: "task-skills",
  up: {
    sqlite: [`ALTER TABLE "task" ADD COLUMN "skills" TEXT`],
    postgres: [`ALTER TABLE "task" ADD COLUMN IF NOT EXISTS "skills" JSONB`],
  },
};
