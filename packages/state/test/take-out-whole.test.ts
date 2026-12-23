import { describe, expect, it } from "vitest";
import { folderWorkNow, openStore } from "../src/index.ts";

/**
 * Taking a task's work out whole (migration 0020, ADR 0130's amendment of 2026-12-23; the walk's
 * points 3, 4 and 15): what the store keeps of a redone task's earlier merges, of a folder that
 * still holds some of a work, and of the task that takes a work out by hand.
 */
async function world() {
  const store = await openStore({ url: "sqlite::memory:" });
  const human = await store.human.insert({ name: "Ada", email: "a@example.test" });
  const agent = await store.agent.insert({ name: "Alice", owner_human_id: human.id });
  const project = await store.project.insert({ name: "Shop" });
  const task = await store.task.insert({
    project_id: project.id,
    title: "Add the shelf",
    status: "done",
  });
  const pin = (n: number, head: string) =>
    store.mergeRecord.pin({
      task_id: task.id,
      project_id: project.id,
      agent_id: agent.id,
      pr_number: n,
      pr_url: `https://github.com/o/shop/pull/${n}`,
      reviewed_head_sha: head,
      author_agent: agent.id,
    });
  return { store, project, task, pin };
}

describe("a redone task's record remembers the merges before it", () => {
  it("each redo adds the merge it replaces, oldest first; the same pull request accepted again adds nothing", async () => {
    const { store, pin } = await world();
    try {
      const first = await pin(4, "h4");
      expect(first.earlier_merges).toBeNull();
      await store.mergeRecord.move(first.id, "merged", { merge_sha: "m4", method: "merge" });
      expect((await pin(4, "h4")).earlier_merges).toBeNull();
      const second = await pin(7, "h7");
      const four = {
        number: 4,
        url: "https://github.com/o/shop/pull/4",
        mergeSha: "m4",
        headSha: "h4",
        through: false,
      };
      expect(second.earlier_merges).toEqual([four]);
      // Reviewed again before it is merged: nothing new was merged.
      expect((await pin(7, "h7b")).earlier_merges).toEqual([four]);
      await store.mergeRecord.move(second.id, "merged", {
        merge_sha: "m7",
        method: "merge",
        last_outcome: "merged_through",
      });
      expect((await pin(9, "h9")).earlier_merges).toMatchObject([
        { number: 4 },
        { number: 7, mergeSha: "m7", through: true },
      ]);
    } finally {
      await store.close();
    }
  });

  it("work that was taken out before the redo is not this task's to take out again", async () => {
    const { store, pin } = await world();
    try {
      const first = await pin(4, "h4");
      await store.mergeRecord.move(first.id, "merged", {
        merge_sha: "m4",
        take_out_state: "merged",
        take_out_pr_number: 5,
        put_back_pr_number: 6,
        put_back_pr_url: "https://github.com/o/shop/pull/6",
      });
      expect(await pin(7, "h7")).toMatchObject({
        earlier_merges: null,
        take_out_state: null,
        put_back_pr_number: null,
        put_back_pr_url: null,
      });
    } finally {
      await store.close();
    }
  });
});

describe("a work that is out of the folder", () => {
  it("keeps which files still hold some of it, and forgets them and the task that took it out once it is back", async () => {
    const { store, project, task } = await world();
    try {
      const hand = await store.task.insert({ project_id: project.id, title: "Take out" });
      await store.task.setTakenOutBy(task.id, hand.id);
      await store.task.setFolderWork(task.id, "out", ["index.html"]);
      expect(await store.task.mustGet(task.id)).toMatchObject({
        folder_work: "out",
        folder_left: ["index.html"],
        taken_out_by: hand.id,
        version: task.version,
      });
      await store.task.setFolderWork(task.id, "out");
      expect((await store.task.mustGet(task.id)).folder_left).toBeNull();
      await store.task.setFolderWork(task.id, "in", ["index.html"]);
      expect(await store.task.mustGet(task.id)).toMatchObject({
        folder_work: "in",
        folder_left: null,
        taken_out_by: null,
      });
    } finally {
      await store.close();
    }
  });

  it("is out as soon as the task that takes it out by hand is done and in the folder, and back when that one is taken out", () => {
    const work = { folder_work: "in" } as const;
    const hand = (status: "done" | "in_progress", folder_work: "in" | "out") =>
      folderWorkNow(work, { status, folder_work });
    expect(folderWorkNow(work, undefined)).toBe("in");
    expect(hand("in_progress", "in")).toBe("in");
    expect(hand("done", "in")).toBe("out");
    expect(hand("done", "out")).toBe("in");
    expect(folderWorkNow({ folder_work: null }, { status: "done", folder_work: "in" })).toBeNull();
  });
});
