import { SimulatedClock } from "@forerunner/platform";
import { describe, expect, it } from "vitest";
import { MIGRATIONS, openStore } from "../src/index.ts";
import { MIGRATION_0018 } from "../src/migrations/0018-queue-item-message.ts";

describe("ADR 0129: a message to a task's agent, and what became of it (migration 0018)", () => {
  it("adds nullable columns at the end, on both dialects", () => {
    expect(MIGRATIONS[17]).toBe(MIGRATION_0018);
    expect(MIGRATION_0018.up.sqlite).toEqual([
      `ALTER TABLE "queue_item" ADD COLUMN "task_id" TEXT`,
      `ALTER TABLE "queue_item" ADD COLUMN "read_at" TEXT`,
      `ALTER TABLE "queue_item" ADD COLUMN "answer" TEXT`,
      `ALTER TABLE "queue_item" ADD COLUMN "answered_at" TEXT`,
    ]);
    expect(MIGRATION_0018.up.postgres).toEqual(
      MIGRATION_0018.up.sqlite.map((s) => s.replace("ADD COLUMN", "ADD COLUMN IF NOT EXISTS")),
    );
  });

  it("is read once, answered, and still consumed at the version its session briefed", async () => {
    const clock = new SimulatedClock();
    const store = await openStore({ url: "sqlite::memory:", clock });
    try {
      const human = await store.human.insert({ name: "Jo", email: "jo@example.com" });
      const agent = await store.agent.insert({
        name: "a",
        owner_human_id: human.id,
        kind: "principal",
      });
      const project = await store.project.insert({ name: "Shop" });
      const task = await store.task.insert({ project_id: project.id, title: "Add a footer" });
      const say = (text: string, task_id: string | null = task.id) =>
        store.queue.enqueue({
          project_id: project.id,
          human_id: human.id,
          kind: "note",
          text,
          task_id,
        });
      const first = await say("Use the blue of the logo");
      const back = await say("Forget the footer");
      await say("For everyone", null);
      expect([first.read_at, first.answer, first.answered_at]).toEqual([null, null, null]);
      expect((await store.queue.messagesFor(task.id)).map((q) => q.id)).toEqual([
        first.id,
        back.id,
      ]);

      // One taken back before the agent saw it is never marked as read.
      await store.queue.dismiss(back.id, back.version);
      expect(await store.queue.markRead([first.id, back.id])).toEqual([first.id]);
      expect(await store.queue.markRead([first.id])).toEqual([]);
      const read = await store.queue.mustGet(first.id);
      expect([read.read_at, read.version]).toEqual([clock.nowIso(), first.version]);

      await store.queue.setAnswer(first.id, "Done: the links are blue now.");
      const answered = await store.queue.mustGet(first.id);
      expect([answered.answer, answered.answered_at, answered.version]).toEqual([
        "Done: the links are blue now.",
        clock.nowIso(),
        first.version,
      ]);
      const session = await store.session.insert({
        agent_id: agent.id,
        project_id: project.id,
        trigger: "manual",
      } as never);
      expect((await store.queue.consume(first.id, first.version, session.id)).status).toBe(
        "consumed",
      );
      expect(await store.queue.messagesFor(task.id)).toEqual([]);
    } finally {
      await store.close();
    }
  });
});
