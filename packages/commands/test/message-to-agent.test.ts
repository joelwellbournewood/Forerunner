import type { TaskStatus } from "@forerunner/state";
import { describe, expect, it } from "vitest";
import type { ExecuteResult } from "../src/index.ts";
import { type World, world } from "./helpers.ts";

/**
 * ADR 0129 (D10, F78, F94): "tell the agent on the contact page to use the blue of the logo" is a
 * message to that one task's agent. It names the task by its record, not by words that could match
 * another, and what the person is told depends on whether an agent works on it now.
 */

const TEXT = "Use the blue of the logo";

async function told(w: World, status: TaskStatus, params: Record<string, unknown> = {}) {
  const task = await w.store.task.insert({
    project_id: w.pharma.id,
    title: "Contact page",
    status,
  } as never);
  const out: ExecuteResult = await w.executor.execute({
    name: "note.add",
    params: { text: TEXT, task: "contact page", ...params },
    ctx: w.ctx(),
  });
  const [item] = await w.store.queue.list({ task_id: task.id } as never);
  return { task, out, item };
}

describe("a message to one task's agent", () => {
  it.each([
    ["in_progress", "Sent to", "It reads this at its next step and answers here."],
    ["claimed", "Sent to", "It reads this at its next step and answers here."],
    [
      "in_review",
      "Kept for",
      "Its work is being reviewed: it reads this if the review sends the work back.",
    ],
    ["ready", "Kept for", "It reads this when the task starts."],
    ["needs_human", "Kept for", "It reads this when the task goes on."],
    ["failed", "Kept for", "It reads this when the task is tried again."],
  ] as const)(
    "a task that is %s: the person is told when it is read",
    async (status, lead, when) => {
      const w = await world();
      const { task, out, item } = await told(w, status);
      expect(out).toMatchObject({
        status: "done",
        sentence: `${lead} the agent on "Contact page": "${TEXT}". ${when} Undo.`,
      });
      expect(item).toMatchObject({
        task_id: task.id,
        project_id: w.pharma.id,
        text: `About "Contact page": ${TEXT}`,
        status: "queued",
        author_human: w.human.id,
        read_at: null,
      });
      await w.store.close();
    },
  );

  it.each([
    ["done", "Redo it with this message"],
    ["cancelled", "Reopen it with this message"],
  ] as const)("a task that is %s has no agent: refused, with what to do", async (status, what) => {
    const w = await world();
    const { out, item } = await told(w, status);
    expect(out).toMatchObject({
      status: "refused",
      reason: `"Contact page" is ${status}, so no agent works on it. ${what}, or add a new task for it.`,
    });
    expect(item).toBeUndefined();
    await w.store.close();
  });

  it("Undo takes back a message no agent has read, and says so once one has", async () => {
    const w = await world();
    const first = await told(w, "in_progress");
    if (first.out.status !== "done" || !first.item) throw new Error("not sent");
    expect((await w.executor.undo(first.out.changeLogId, w.ctx())).status).toBe("done");
    expect((await w.store.queue.mustGet(first.item.id)).status).toBe("dismissed");
    const again = await w.executor.execute({
      name: "note.add",
      params: { text: TEXT, task: first.task.id },
      ctx: w.ctx(),
    });
    if (again.status !== "done") throw new Error("not sent");
    const [item] = await w.store.queue.messagesFor(first.task.id);
    await w.store.queue.markRead([item?.id as string]);
    expect(await w.executor.undo(again.changeLogId, w.ctx())).toMatchObject({
      status: "refused",
      reason: "the agent already read the message; it cannot be taken back",
    });
    await w.store.close();
  });

  it("a note with no task stays a note for the project's next session", async () => {
    const w = await world();
    const out = await w.executor.execute({
      name: "note.add",
      params: { text: TEXT },
      ctx: w.ctx(),
    });
    expect(out).toMatchObject({
      status: "done",
      sentence: expect.stringMatching(/^Noted for the next session on /),
    });
    expect((await w.store.queue.pending(w.pharma.id)).map((q) => q.task_id)).toEqual([null]);
    await w.store.close();
  });

  it("a note given with Redo is a message to that task's agent too", async () => {
    const w = await world();
    const task = await w.store.task.insert({
      project_id: w.pharma.id,
      title: "Contact page",
      status: "done",
    } as never);
    const out = await w.executor.execute({
      name: "task.reopen",
      params: { task: task.id, note: TEXT },
      ctx: w.ctx(),
    });
    expect(["done", "pending"]).toContain(out.status);
    if (out.status === "pending")
      await w.executor.confirmByText(out.pendingId, "yes", { kind: "human", id: w.human.id });
    expect((await w.store.queue.messagesFor(task.id)).map((q) => q.text)).toEqual([
      `About "Contact page": ${TEXT}`,
    ]);
    await w.store.close();
  });
});
