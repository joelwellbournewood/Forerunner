import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, SimulatedClock } from "@forerunner/platform";
import { afterEach, describe, expect, it } from "vitest";
import { openSqlite } from "../src/db/sqlite.ts";
import { MIGRATION_0014 } from "../src/migrations/0014-task-skills.ts";
import { MIGRATIONS, migrate } from "../src/migrations/index.ts";
import { openStore } from "../src/store.ts";

const dirs: string[] = [];
const tempDb = () => {
  const dir = mkdtempSync(join(tmpdir(), "fr-task-skills-"));
  dirs.push(dir);
  return join(dir, "state.sqlite");
};
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

/**
 * skills-agents, wave 44 (SK-27): the skills the project manager named for a task are stored on
 * the task (`task.skills`, migration 0014): NULL for every skill on for its specialist (a task a
 * person or chat wrote, and every task stored before), [] for none, a list for those names. The
 * three are kept as written and read back the same after the store is opened again.
 */
describe("skills-agents, wave 44: a task's skills (SK-27)", () => {
  it("is the fourteenth migration: one nullable column at the end of the task table", () => {
    expect(MIGRATIONS[13]).toBe(MIGRATION_0014);
    expect(MIGRATION_0014).toEqual({
      version: 14,
      name: "task-skills",
      up: {
        sqlite: [`ALTER TABLE "task" ADD COLUMN "skills" TEXT`],
        postgres: [`ALTER TABLE "task" ADD COLUMN IF NOT EXISTS "skills" JSONB`],
      },
    });
  });

  it("migrates a v13 store to v14 keeping every task: an old task reads null, its version and time unchanged", async () => {
    const db = await openSqlite(":memory:");
    try {
      const clock = new SimulatedClock("2026-12-05T09:00:00.000Z");
      const at = clock.nowIso();
      expect(
        (await migrate(db, { clock, migrations: MIGRATIONS.filter((m) => m.version <= 13) }))
          .version,
      ).toBe(13);
      await db.query(
        `INSERT INTO "project" ("id", "created_at", "updated_at", "name") VALUES (?, ?, ?, ?)`,
        ["p1", at, at, "Club site"],
      );
      await db.query(
        `INSERT INTO "task" ("id", "created_at", "updated_at", "version", "project_id", "title", "specialist") VALUES (?, ?, ?, ?, ?, ?, ?)`,
        ["t1", at, at, 4, "p1", "Write the release notes", "writer-marketing"],
      );
      expect(await migrate(db, { clock })).toEqual({
        applied: [14, 15, 16, 17, 18, 19, 20, 21],
        version: 21,
      });
      expect(await db.query(`SELECT "id", "skills", "version", "updated_at" FROM "task"`)).toEqual([
        { id: "t1", skills: null, version: 4, updated_at: at },
      ]);
      // A second run applies nothing.
      expect(await migrate(db, { clock })).toEqual({ applied: [], version: 21 });
    } finally {
      await db.close();
    }
  });

  it("keeps null, [] and a list as written, read back after the store is opened again", async () => {
    const url = `sqlite:${tempDb()}`;
    const clock = new SimulatedClock("2026-12-05T09:00:00.000Z");
    const ids: Record<string, string> = {};
    {
      const store = await openStore({ url, clock });
      try {
        const p = await store.project.insert({ name: "Club site" });
        const task = (title: string, skills: string[] | null | undefined) =>
          store.task.insert({
            project_id: p.id,
            title,
            specialist: "writer-marketing",
            ...(skills === undefined ? {} : { skills }),
          });
        ids.all = (await task("Every skill on", null)).id;
        ids.none = (await task("No skill", [])).id;
        ids.named = (await task("Release notes", ["release-notes"])).id;
        ids.unsaid = (await task("Written by a person", undefined)).id;
        // A person's Edit of another field keeps the list.
        const named = await store.task.mustGet(ids.named);
        await store.task.edit(ids.named, named.version, { title: "The release notes" }, "clearer");
      } finally {
        await store.close();
      }
    }
    const store = await openStore({ url, clock });
    try {
      const read = async (id: string) => (await store.task.mustGet(id)).skills;
      expect(await read(ids.all)).toBeNull();
      expect(await read(ids.none)).toEqual([]);
      expect(await read(ids.named)).toEqual(["release-notes"]);
      expect(await read(ids.unsaid)).toBeNull();
      expect((await store.task.mustGet(ids.named)).title).toBe("The release notes");
    } finally {
      await store.close();
    }
  });
});
