import { describe, expect, it } from "vitest";
import { MIGRATIONS, openStore } from "../src/index.ts";
import { MIGRATION_0017 } from "../src/migrations/0017-task-folder-work.ts";

describe("W1: whether a task's work is in the project's folder (migration 0017, ADR 0127)", () => {
  it("is a nullable column added at the end, on both dialects", () => {
    expect(MIGRATIONS[16]).toBe(MIGRATION_0017);
    expect(MIGRATION_0017).toEqual({
      version: 17,
      name: "task-folder-work",
      up: {
        sqlite: [`ALTER TABLE "task" ADD COLUMN "folder_work" TEXT`],
        postgres: [`ALTER TABLE "task" ADD COLUMN IF NOT EXISTS "folder_work" TEXT`],
      },
    });
  });

  it("is written without a new version, so a person's action on the task never conflicts with it", async () => {
    const store = await openStore({ url: "sqlite::memory:" });
    try {
      const project = await store.project.insert({ name: "Shop" });
      const task = await store.task.insert({ project_id: project.id, title: "Add a footer" });
      expect(task.folder_work).toBeNull();
      for (const state of ["in", "out", null] as const) {
        await store.task.setFolderWork(task.id, state);
        const now = await store.task.mustGet(task.id);
        expect([now.folder_work, now.version]).toEqual([state, task.version]);
      }
      // One that is gone meanwhile is nothing to write to, and no error.
      await store.task.setFolderWork("no-such-task", "in");
    } finally {
      await store.close();
    }
  });
});
