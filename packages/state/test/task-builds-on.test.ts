import { describe, expect, it } from "vitest";
import { buildsOn, MIGRATIONS, openStore } from "../src/index.ts";
import { MIGRATION_0019 } from "../src/migrations/0019-task-builds-on.ts";

describe("W4: what a task's branch started from (migration 0019, ADR 0130)", () => {
  it("is a nullable column added at the end, on both dialects", () => {
    expect(MIGRATIONS[18]).toBe(MIGRATION_0019);
    expect(MIGRATION_0019).toEqual({
      version: 19,
      name: "task-builds-on",
      up: {
        sqlite: [`ALTER TABLE "task" ADD COLUMN "builds_on" TEXT`],
        postgres: [`ALTER TABLE "task" ADD COLUMN IF NOT EXISTS "builds_on" JSONB`],
      },
    });
  });

  it("is written without a new version, and is read together with what the task waits for", async () => {
    const store = await openStore({ url: "sqlite::memory:" });
    try {
      const project = await store.project.insert({ name: "Shop" });
      const books = await store.task.insert({ project_id: project.id, title: "Books page" });
      const hours = await store.task.insert({ project_id: project.id, title: "Hours page" });
      const task = await store.task.insert({
        project_id: project.id,
        title: "Add a footer",
        depends_on: [books.id],
      });
      expect(task.builds_on).toBeNull();
      expect(buildsOn(task)).toEqual([books.id]);

      await store.task.setBuildsOn(task.id, [hours.id, books.id]);
      const now = await store.task.mustGet(task.id);
      expect([now.builds_on, now.depends_on, now.version]).toEqual([
        [hours.id, books.id],
        [books.id],
        task.version,
      ]);
      expect(buildsOn(now)).toEqual([books.id, hours.id]);

      await store.task.setBuildsOn(task.id, []);
      expect((await store.task.mustGet(task.id)).builds_on).toBeNull();
      // One that is gone meanwhile is nothing to write to, and no error.
      await store.task.setBuildsOn("no-such-task", [books.id]);
    } finally {
      await store.close();
    }
  });
});
