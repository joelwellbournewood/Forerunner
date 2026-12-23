import type { Migration } from "./types.ts";

/**
 * A message to one task's agent (ADR 0129): what the person tells the agent of a task, while it
 * works or before it starts, is a queued item that names its task, and the item keeps what became
 * of it. Chat, the timeline and the agents read the one record.
 *
 * `queue_item.task_id` is the task it is for (NULL: for the project's next session, as every item
 * stored before this migration; one of those that names a task in its words is still matched by
 * them); `read_at` is when an agent was given it; `answer` and `answered_at` are what the agent
 * answered the person, and when.
 *
 * Four nullable columns added at the end of the table, on both dialects. No fill. It touches
 * neither `version` nor `updated_at`. Written by hand and frozen.
 */
const COLUMNS = [
  ["task_id", "TEXT"],
  ["read_at", "TEXT"],
  ["answer", "TEXT"],
  ["answered_at", "TEXT"],
] as const;

export const MIGRATION_0018: Migration = {
  version: 18,
  name: "queue-item-message",
  up: {
    sqlite: COLUMNS.map(([c, t]) => `ALTER TABLE "queue_item" ADD COLUMN "${c}" ${t}`),
    postgres: COLUMNS.map(
      ([c, t]) => `ALTER TABLE "queue_item" ADD COLUMN IF NOT EXISTS "${c}" ${t}`,
    ),
  },
};
