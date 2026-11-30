import type { Migration } from "./types.ts";

/**
 * w8-own-devices (W8-own-4, D-W8-42; ADR 0123): a claim names the runtime that holds it as well
 * as the agent. One person's desktop and cloud runner run as the same principal agent, so a claim
 * by agent alone let the desktop, waking after the cloud runner took its lapsed claim, renew it,
 * move the task and push as if it still held it. `task.claimed_device` is the device row id of
 * the desktop or the cloud runner that claimed the task; claim, renewClaim, releaseClaim, the
 * runner's task watch and transition's expected holder check it beside the agent.
 *
 * One nullable column added at the end of the table, on both dialects; existing claims keep
 * their holder and read `claimed_device` NULL (a claim written before this migration), which only
 * the same agent with no device of its own, or a lapse, takes over. Written by hand and frozen.
 */
export const MIGRATION_0011: Migration = {
  version: 11,
  name: "task-claim-device",
  up: {
    sqlite: [`ALTER TABLE "task" ADD COLUMN "claimed_device" TEXT`],
    postgres: [`ALTER TABLE "task" ADD COLUMN IF NOT EXISTS "claimed_device" TEXT`],
  },
};
