import type { TaskRow } from "@forerunner/state";
import { beforeEach, describe, expect, it } from "vitest";
import type { ExecuteResult } from "../src/index.ts";
import { type World, world } from "./helpers.ts";

/**
 * "Do the footer first" (ADR 0129). Before, chat could only set High: with other High tasks in
 * the project the footer stayed where it was, and chat said it came first.
 */

let w: World;
beforeEach(async () => {
  w = await world();
});

const task = (title: string, over: Partial<TaskRow> = {}) =>
  w.store.task.insert({
    project_id: w.pharma.id,
    title,
    outcome: `${title} is done`,
    status: "ready",
    priority: 10,
    ...over,
  });
const update = (id: string, params: Record<string, unknown>) =>
  w.executor.execute({
    name: "task.update",
    params: { task: id, ...params },
    ctx: w.ctx({ source: "ui", activeProjectId: w.pharma.id }),
  });
const sentence = (r: ExecuteResult) => {
  if (r.status !== "done") throw new Error(`expected done, got ${JSON.stringify(r)}`);
  return r.sentence;
};
/** What a Start takes first. */
const next = async () => (await w.store.task.readyTasks(w.pharma.id))[0]?.title;

describe("a task moved to the front", () => {
  it("runs before the other High tasks, says so, and Undo puts it back", async () => {
    await task("Add a copy button");
    const footer = await task("Fix the footer", { priority: 5 });
    expect(await next()).toBe("Add a copy button");
    const r = await update(footer.id, { first: true });
    expect(sentence(r)).toBe(
      'Moved "Fix the footer" to the front. It runs first at your next Start.',
    );
    expect(await next()).toBe("Fix the footer");
    if (r.status !== "done") return;
    await w.executor.undo(r.changeLogId, w.ctx({ source: "ui" }));
    expect(await next()).toBe("Add a copy button");
    expect((await w.store.task.mustGet(footer.id)).priority).toBe(5);
  });

  it("the last one moved is the first; a later High and an edit saved as High pass neither", async () => {
    const a = await task("Add a copy button", { priority: 5 });
    const b = await task("Fix the footer", { priority: 1 });
    await update(a.id, { first: true });
    await update(b.id, { first: true });
    expect(await next()).toBe("Fix the footer");
    const c = await task("Tidy the styles", { priority: 1 });
    await update(c.id, { priority: "high" });
    expect(sentence(await update(b.id, { priority: "high", title: "Fix the page footer" }))).toBe(
      'Changed "Fix the footer": the title to "Fix the page footer".',
    );
    expect(await next()).toBe("Fix the page footer");
    expect((await update(b.id, { first: true })).status).not.toBe("done");
  });

  it("one that waits for another task says what it waits for", async () => {
    const button = await task("Add a copy button");
    const share = await task("Add a share link", { depends_on: [button.id] });
    expect(sentence(await update(share.id, { first: true, title: "Add the share link" }))).toBe(
      'Moved "Add a share link" to the front and changed the title to "Add the share link". It still waits for "Add a copy button": it runs first once that is done.',
    );
  });

  it("while a session runs it is the next one", async () => {
    await task("Add a copy button");
    const footer = await task("Fix the footer", { priority: 5 });
    const s = await w.store.session.insert({
      agent_id: w.agent.id,
      project_id: w.pharma.id,
      trigger: "manual",
      plan: {},
      budget_cap_usd_micro: 3_000_000,
      step_cap: 200,
      status: "planned",
      summary: "",
      handoff: {},
      runner: "pc",
    } as never);
    await w.store.session.start(s.id, s.version);
    expect(sentence(await update(footer.id, { first: true }))).toBe(
      'Moved "Fix the footer" to the front. It runs next, when the task that runs now is done, if the session\'s budget has room for it.',
    );
  });
});
