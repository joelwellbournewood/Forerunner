import type { Migration } from "./types.ts";

/**
 * W1 (ADR 0127): whether a task's work is in the project's folder on this computer. A task of a
 * project worked on in a folder can be taken out of it again ("Take this work out") and put back;
 * the git that does it keeps what each task changed, and this column is what every reader of a
 * task needs of that: its row, its drawer, the project page and Chat.
 *
 * `task.folder_work` is 'in' (its work is in the folder and can be taken out), 'out' (the person
 * took it out; it can be put back), or NULL: a task of a GitHub project, one that changed no
 * file, one whose cancel set its work aside, and every task stored before this migration.
 *
 * One nullable column added at the end of the table, on both dialects. No fill. It touches
 * neither `version` nor `updated_at`. Written by hand and frozen.
 */
export const MIGRATION_0017: Migration = {
  version: 17,
  name: "task-folder-work",
  up: {
    sqlite: [`ALTER TABLE "task" ADD COLUMN "folder_work" TEXT`],
    postgres: [`ALTER TABLE "task" ADD COLUMN IF NOT EXISTS "folder_work" TEXT`],
  },
};
