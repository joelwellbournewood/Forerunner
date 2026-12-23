import { describe, expect, it } from "vitest";
import { type World, world } from "./helpers.ts";

/**
 * ADR 0129: "try the translation again, and add a task to write the German strings first" is one
 * request a person makes of a failed task. Before, chat was refused both halves: reopen took only
 * cancelled and done tasks, and nothing could be added before a failed one.
 */
async function failed(w: World, title: string) {
  return w.store.task.insert({
    project_id: w.pharma.id,
    title,
    outcome: `${title} is done`,
    acceptance_criteria: ["it works"],
    risk_tier: 1,
    status: "failed",
    priority: 5,
    reason: "the German strings file was empty",
    author_agent: w.agent.id,
  } as never);
}

describe("a failed task tried again in words", () => {
  it("task.reopen on a failed task is its Try again, at once (D10)", async () => {
    const w = await world();
    const task = await failed(w, "Translate the page");
    const r = await w.executor.execute({
      name: "task.reopen",
      params: { task: "Translate the page" },
      ctx: w.ctx(),
    });
    expect(r.status === "done" ? r.sentence : r).toContain(
      '"Translate the page" is ready to try again',
    );
    expect((await w.store.task.mustGet(task.id)).status).toBe("ready");
  });

  it("a new step goes before a failed task, which waits for it when it is tried again", async () => {
    const w = await world();
    const task = await failed(w, "Translate the page");
    const r = await w.executor.execute({
      name: "task.create",
      params: { title: "Write the German strings", before: ["Translate the page"] },
      ctx: w.ctx(),
    });
    expect(r.status).toBe("done");
    const now = await w.store.task.mustGet(task.id);
    expect(now.status).toBe("failed");
    const steps = await w.store.task.forProject(w.pharma.id, {}, { limit: 100 });
    expect(now.depends_on).toEqual([steps.find((t) => t.title === "Write the German strings")?.id]);
  });
});

/**
 * D10 (ADR 0129): said in chat, a small change that can be undone happens at once, with Undo; an
 * important one is asked first.
 */
describe("which changes said in chat ask first (D10)", () => {
  async function say(name: string, params: Record<string, unknown>, status = "ready") {
    const w = await world();
    const task = await w.store.task.insert({
      project_id: w.pharma.id,
      title: "Contact page",
      status,
      risk_tier: 2,
      budget_usd_micro: 1_000_000,
    } as never);
    const r = await w.executor.execute({
      name,
      params: { task: task.id, ...params },
      ctx: w.ctx(),
    });
    const undone = r.status === "done" ? await w.executor.undo(r.changeLogId, w.ctx()) : null;
    const now = await w.store.task.mustGet(task.id);
    await w.store.close();
    return { r, undone, now };
  }

  it.each([
    ["a new title", "task.update", { title: "Contact and map page" }, "ready"],
    ["a new criterion", "task.update", { acceptance_criteria: ["it has a map"] }, "ready"],
    ["a lower budget", "task.update", { budget_usd_micro: 500_000 }, "ready"],
    ["a fuller review", "task.update", { risk_tier: 3 }, "ready"],
    ["pause", "task.pause", {}, "ready"],
    ["resume", "task.resume", {}, "needs_human"],
    ["reopen a cancelled task", "task.reopen", {}, "cancelled"],
    ["try a failed task again", "task.reopen", {}, "failed"],
  ])("%s: at once, and Undo puts it back", async (_what, name, params, status) => {
    const { r, undone, now } = await say(name, params, status);
    expect(r.status).toBe("done");
    expect(undone?.status).toBe("done");
    expect(now).toMatchObject({ title: "Contact page", risk_tier: 2, budget_usd_micro: 1_000_000 });
  });

  it.each([
    ["a higher budget", "task.update", { budget_usd_micro: 1_010_000 }, "ready"],
    [
      "a budget raised among other edits",
      "task.update",
      { title: "Contact us", budget_usd_micro: 9_000_000 },
      "ready",
    ],
    ["a lighter review", "task.update", { risk_tier: 1 }, "ready"],
    ["cancel", "task.transition", { to: "cancelled" }, "ready"],
    ["redo finished work", "task.reopen", {}, "done"],
  ])("%s: asked first, nothing changed before the yes", async (_what, name, params, status) => {
    const { r, now } = await say(name, params, status);
    expect(r.status === "refused" ? r.reason : r.status).toBe("pending");
    expect(now).toMatchObject({
      status,
      title: "Contact page",
      risk_tier: 2,
      budget_usd_micro: 1_000_000,
    });
  });
});
