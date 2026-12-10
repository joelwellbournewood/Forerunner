import type { Migration } from "./types.ts";

/**
 * F20 (the real project of 2026-12-10; ADR 0124's amendment of 2026-12-10): the skills that were
 * on for a task's specialist when its skills were named. `task.skills` (0014) narrows a run to
 * the names the plan gave; a skill the person fetched or switched on for that specialist later was
 * outside that list for good, even after Redo, and nothing said so. With what was on at the time
 * kept beside the list, a skill on now that was not on then joins the task's next run, and one the
 * plan saw and left out stays out (a version update keeps its name, so it stays out too).
 *
 * `task.skills_seen` is `{ "specialist": "<registry name>", "on": ["<skill>", ...] }`, written
 * once with a list (an approved plan, POST /projects/:id/plan, a split's parts copy it), NULL
 * otherwise: for a task whose `skills` is NULL (every skill on joins already), and for every task
 * stored before this migration (nothing recorded what was on then, so its list stays as it was).
 *
 * One nullable column added at the end of the table, on both dialects (TEXT holding JSON in
 * SQLite, JSONB in Postgres, as every json column). No fill. It touches neither `version` nor
 * `updated_at`. Written by hand and frozen.
 */
export const MIGRATION_0016: Migration = {
  version: 16,
  name: "task-skills-seen",
  up: {
    sqlite: [`ALTER TABLE "task" ADD COLUMN "skills_seen" TEXT`],
    postgres: [`ALTER TABLE "task" ADD COLUMN IF NOT EXISTS "skills_seen" JSONB`],
  },
};
