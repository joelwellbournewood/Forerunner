import { SimulatedClock } from "@forerunner/platform";
import { describe, expect, it } from "vitest";
import { openSqlite } from "../src/db/sqlite.ts";
import { MIGRATION_0015 } from "../src/migrations/0015-merge-merged-at.ts";
import { MIGRATIONS, migrate } from "../src/migrations/index.ts";
import { openStore } from "../src/store.ts";

/**
 * live-early fixup 2 (W8j-lce-factdates, N3): a merged task's day is when its pull request was
 * merged (`merge_record.merged_at`, migration 0015), never the record's `updated_at`, which every
 * later write moves (a take-out asked or closed, a rebuild owed). The repository writes it at the
 * move to merged (the caller's time, GitHub's where it read one, else now), keeps it through
 * later writes, and clears it when a redo's new pull request queues the record again.
 */
describe("live-early fixup 2 (W8j-lce-factdates, N3): when a pull request was merged", () => {
  it("is the fifteenth migration: one nullable TEXT column at the end of merge_record", () => {
    expect(MIGRATIONS[14]).toBe(MIGRATION_0015);
    expect(MIGRATION_0015).toEqual({
      version: 15,
      name: "merge-merged-at",
      up: {
        sqlite: [`ALTER TABLE "merge_record" ADD COLUMN "merged_at" TEXT`],
        postgres: [`ALTER TABLE "merge_record" ADD COLUMN IF NOT EXISTS "merged_at" TEXT`],
      },
    });
  });

  it("migrates a v14 store to v15: a record merged before reads no day, its version and time unchanged", async () => {
    const db = await openSqlite(":memory:");
    try {
      const clock = new SimulatedClock("2026-11-04T09:00:00.000Z");
      const at = clock.nowIso();
      expect(
        (await migrate(db, { clock, migrations: MIGRATIONS.filter((m) => m.version <= 14) }))
          .version,
      ).toBe(14);
      await db.query(
        `INSERT INTO "human" ("id", "created_at", "updated_at", "name", "email") VALUES (?, ?, ?, ?, ?)`,
        ["h1", at, at, "Ada", "ada@example.test"],
      );
      await db.query(
        `INSERT INTO "agent" ("id", "created_at", "updated_at", "name", "owner_human_id") VALUES (?, ?, ?, ?, ?)`,
        ["a1", at, at, "Alice", "h1"],
      );
      await db.query(
        `INSERT INTO "project" ("id", "created_at", "updated_at", "name") VALUES (?, ?, ?, ?)`,
        ["p1", at, at, "Quote Page"],
      );
      await db.query(
        `INSERT INTO "task" ("id", "created_at", "updated_at", "project_id", "title", "status") VALUES (?, ?, ?, ?, ?, ?)`,
        ["t1", at, at, "p1", "Write the guide", "done"],
      );
      // Written days after the merge (a take-out closed on 11 Nov).
      const later = "2026-11-11T09:00:00.000Z";
      await db.query(
        `INSERT INTO "merge_record" ("id", "created_at", "updated_at", "version", "task_id", "project_id", "agent_id", "pr_number", "pr_url", "reviewed_head_sha", "state", "merge_sha", "method", "take_out_state") VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          "m1",
          at,
          later,
          5,
          "t1",
          "p1",
          "a1",
          4,
          "https://github.com/o/r/pull/4",
          "a".repeat(40),
          "merged",
          "e".repeat(40),
          "merge",
          "closed",
        ],
      );
      expect(await migrate(db, { clock })).toEqual({
        applied: [15, 16, 17, 18, 19, 20, 21],
        version: 21,
      });
      expect(
        await db.query(`SELECT "id", "merged_at", "version", "updated_at" FROM "merge_record"`),
      ).toEqual([{ id: "m1", merged_at: null, version: 5, updated_at: later }]);
      expect(await migrate(db, { clock })).toEqual({ applied: [], version: 21 });
    } finally {
      await db.close();
    }
  });

  it("is written at the move to merged and kept through later writes; a redo's new pull request clears it", async () => {
    const clock = new SimulatedClock("2026-11-04T09:00:00.000Z");
    const store = await openStore({ url: "sqlite::memory:", clock });
    try {
      const ada = await store.human.insert({ name: "Ada", email: "ada@example.test" });
      const alice = await store.agent.insert({ name: "Alice", owner_human_id: ada.id });
      const p = await store.project.insert({ name: "Quote Page" });
      const pin = async (title: string, pr: number) => {
        const t = await store.task.insert({ project_id: p.id, title });
        return store.mergeRecord.pin({
          task_id: t.id,
          project_id: p.id,
          agent_id: alice.id,
          pr_number: pr,
          pr_url: `https://github.com/o/r/pull/${pr}`,
          reviewed_head_sha: "a".repeat(40),
        });
      };

      // Forerunner's own merge: now.
      const own = await pin("Write the guide", 4);
      expect(own.merged_at).toBeNull();
      const ownMerged = await store.mergeRecord.move(own.id, "merged", {
        merge_sha: "e".repeat(40),
      });
      expect(ownMerged.merged_at).toBe("2026-11-04T09:00:00.000Z");

      // A merge read from GitHub keeps GitHub's time, not the day it was read.
      const read = await pin("Add the footer", 5);
      const readMerged = await store.mergeRecord.move(read.id, "merged", {
        merge_sha: "f".repeat(40),
        merged_at: "2026-11-02T15:30:00Z",
      });
      expect(readMerged.merged_at).toBe("2026-11-02T15:30:00Z");

      // A week later: a take-out asked and closed, and a second move to merged with another
      // time, change the record's updated_at but never when it was merged.
      await clock.advance(7 * 24 * 3600_000);
      await store.mergeRecord.patch(own.id, {
        take_out_pr_number: 9,
        take_out_pr_url: "https://github.com/o/r/pull/9",
        take_out_state: "open",
      });
      const closed = await store.mergeRecord.patch(own.id, { take_out_state: "closed" });
      expect(closed.updated_at).toBe("2026-11-11T09:00:00.000Z");
      expect(closed.merged_at).toBe("2026-11-04T09:00:00.000Z");
      const again = await store.mergeRecord.move(own.id, "merged", {
        merged_at: "2026-11-10T08:00:00Z",
      });
      expect(again.merged_at).toBe("2026-11-04T09:00:00.000Z");
      // A merge pinned again for the same pull request stays as it is.
      expect((await store.mergeRecord.pin({ ...pinOf(own) })).merged_at).toBe(
        "2026-11-04T09:00:00.000Z",
      );

      // A redo's new pull request queues the record again: no merge, so no day.
      const redo = await store.mergeRecord.pin({
        ...pinOf(own),
        pr_number: 12,
        pr_url: "https://github.com/o/r/pull/12",
        reviewed_head_sha: "b".repeat(40),
      });
      expect(redo).toMatchObject({ state: "queued", merged_at: null });

      // A record written merged in one go (a take-out of a pull request merged on GitHub
      // before any record): GitHub's time when read, no day when not, now when the caller says
      // nothing.
      const inserted = async (title: string, mergedAt?: string | null) => {
        const t = await store.task.insert({ project_id: p.id, title });
        return store.mergeRecord.insert({
          task_id: t.id,
          project_id: p.id,
          agent_id: alice.id,
          pr_number: 20,
          pr_url: "https://github.com/o/r/pull/20",
          reviewed_head_sha: "",
          state: "merged",
          ...(mergedAt === undefined ? {} : { merged_at: mergedAt }),
        });
      };
      expect((await inserted("Read on GitHub", "2026-11-09T10:00:00Z")).merged_at).toBe(
        "2026-11-09T10:00:00Z",
      );
      expect((await inserted("Not read", null)).merged_at).toBeNull();
      expect((await inserted("Said nothing")).merged_at).toBe("2026-11-11T09:00:00.000Z");
      // A record that is not merged never says when.
      const t = await store.task.insert({ project_id: p.id, title: "Queued" });
      const queued = await store.mergeRecord.insert({
        task_id: t.id,
        agent_id: alice.id,
        pr_number: 21,
        pr_url: "https://github.com/o/r/pull/21",
        reviewed_head_sha: "c".repeat(40),
      });
      expect(queued.merged_at).toBeNull();

      // A record merged before migration 15 (no day) learns GitHub's time at a later move.
      const old = await pin("Merged long ago", 30);
      await store.mergeRecord.move(old.id, "merged", { merge_sha: "1".repeat(40) });
      await store.mergeRecord.patch(old.id, { merged_at: null });
      const learnt = await store.mergeRecord.move(old.id, "merged", {
        merged_at: "2026-10-20T12:00:00Z",
      });
      expect(learnt.merged_at).toBe("2026-10-20T12:00:00Z");
    } finally {
      await store.close();
    }
  });
});

function pinOf(r: {
  task_id: string;
  project_id: string | null;
  agent_id: string;
  pr_number: number;
  pr_url: string;
  reviewed_head_sha: string;
}) {
  return {
    task_id: r.task_id,
    project_id: r.project_id ?? undefined,
    agent_id: r.agent_id,
    pr_number: r.pr_number,
    pr_url: r.pr_url,
    reviewed_head_sha: r.reviewed_head_sha,
  };
}
