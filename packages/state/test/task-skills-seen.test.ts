import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, SimulatedClock } from "@forerunner/platform";
import { afterEach, describe, expect, it } from "vitest";
import { openSqlite } from "../src/db/sqlite.ts";
import { MIGRATION_0016 } from "../src/migrations/0016-task-skills-seen.ts";
import { MIGRATIONS, migrate } from "../src/migrations/index.ts";
import { openStore } from "../src/store.ts";

const dirs: string[] = [];
const tempDb = () => {
  const dir = mkdtempSync(join(tmpdir(), "fr-task-skills-seen-"));
  dirs.push(dir);
  return join(dir, "state.sqlite");
};
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

/**
 * F20 (ADR 0124's amendment of 2026-12-10): beside a task's named skills (`task.skills`), what
 * was on for its specialist when they were named (`task.skills_seen`, migration 0016), so a skill
 * added for that specialist later joins the task's runs. NULL for a task stored before, which
 * keeps its list as it was; an object as written, read back after the store is opened again.
 */
describe("F20: what was on when a task's skills were named (migration 0016)", () => {
  it("is the sixteenth migration: one nullable column at the end of the task table", () => {
    expect(MIGRATIONS[15]).toBe(MIGRATION_0016);
    expect(MIGRATION_0016).toEqual({
      version: 16,
      name: "task-skills-seen",
      up: {
        sqlite: [`ALTER TABLE "task" ADD COLUMN "skills_seen" TEXT`],
        postgres: [`ALTER TABLE "task" ADD COLUMN IF NOT EXISTS "skills_seen" JSONB`],
      },
    });
  });

  it("migrates a v15 store to v16 keeping every task: an old task's list stays, it reads null, its version and time unchanged", async () => {
    const db = await openSqlite(":memory:");
    try {
      const clock = new SimulatedClock("2026-12-10T09:00:00.000Z");
      const at = clock.nowIso();
      expect(
        (await migrate(db, { clock, migrations: MIGRATIONS.filter((m) => m.version <= 15) }))
          .version,
      ).toBe(15);
      await db.query(
        `INSERT INTO "project" ("id", "created_at", "updated_at", "name") VALUES (?, ?, ?, ?)`,
        ["p1", at, at, "Kite club season"],
      );
      await db.query(
        `INSERT INTO "task" ("id", "created_at", "updated_at", "version", "project_id", "title", "specialist", "skills") VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          "t1",
          at,
          at,
          3,
          "p1",
          "Write the season page's tests",
          "tester",
          JSON.stringify(["kite-house-style"]),
        ],
      );
      expect(await migrate(db, { clock })).toEqual({
        applied: [16, 17, 18, 19, 20, 21],
        version: 21,
      });
      expect(
        await db.query(`SELECT "id", "skills", "skills_seen", "version", "updated_at" FROM "task"`),
      ).toEqual([
        {
          id: "t1",
          skills: JSON.stringify(["kite-house-style"]),
          skills_seen: null,
          version: 3,
          updated_at: at,
        },
      ]);
      // A second run applies nothing.
      expect(await migrate(db, { clock })).toEqual({ applied: [], version: 21 });
    } finally {
      await db.close();
    }
  });

  it("keeps null and what was on as written, read back after the store is opened again; an Edit of another field keeps it", async () => {
    const url = `sqlite:${tempDb()}`;
    const clock = new SimulatedClock("2026-12-10T09:00:00.000Z");
    const seen = { specialist: "tester", on: ["kite-house-style", "kite-style-notes"] };
    const ids: Record<string, string> = {};
    {
      const store = await openStore({ url, clock });
      try {
        const p = await store.project.insert({ name: "Kite club season" });
        ids.planned = (
          await store.task.insert({
            project_id: p.id,
            title: "Write the season page's tests",
            specialist: "tester",
            skills: ["kite-house-style"],
            skills_seen: seen,
          })
        ).id;
        ids.chat = (
          await store.task.insert({ project_id: p.id, title: "Write the trips page's tests" })
        ).id;
        const planned = await store.task.mustGet(ids.planned);
        await store.task.edit(ids.planned, planned.version, { title: "The season tests" }, "short");
      } finally {
        await store.close();
      }
    }
    const store = await openStore({ url, clock });
    try {
      const planned = await store.task.mustGet(ids.planned);
      expect(planned.skills_seen).toEqual(seen);
      expect(planned.skills).toEqual(["kite-house-style"]);
      expect(planned.title).toBe("The season tests");
      expect((await store.task.mustGet(ids.chat)).skills_seen).toBeNull();
    } finally {
      await store.close();
    }
  });
});
