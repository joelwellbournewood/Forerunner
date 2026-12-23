import { openStore, type StateStore } from "@forerunner/state";
import { afterEach, describe, expect, it } from "vitest";
import {
  dropStartOwed,
  keepStartOwed,
  type PrepareDeps,
  preparedContextOf,
  prepareWork,
  previewWork,
  startOwedOf,
} from "../src/session/prepared-work.ts";
import type { StartRequest } from "../src/session/triggers.ts";
import { harness } from "./helpers.ts";

/**
 * ADR 0132: "Approve and start" on a plan whose work waits on the person's answers. On the
 * installed app (2026-12-23) the card said "the work starts once you answer its questions", and
 * after the last answer nothing ran: "it runs at your next Start". The start the person gave is
 * kept until the last answer; ADR 0118 stands for every other answer.
 */
const stores: StateStore[] = [];
afterEach(async () => {
  for (const s of stores.splice(0)) await s.close();
});

/** An approved plan: two questions for the person, a page that waits on each. */
async function world(over: Partial<PrepareDeps> = {}) {
  const h = harness();
  const store = await openStore({ url: "sqlite::memory:", clock: h.clock });
  stores.push(store);
  const project = await store.project.insert({ name: "Bookshop", goal: "A site" });
  const add = (title: string, more: Record<string, unknown> = {}) =>
    store.task.insert({
      project_id: project.id,
      title,
      outcome: `${title}.`,
      status: "ready",
      ...more,
    } as never);
  const hours = await add("Give the hours", { specialist: "person" });
  const menu = await add("Give the menu", { specialist: "person" });
  const hoursPage = await add("Hours page", { depends_on: [hours.id] });
  const menuPage = await add("Menu page", { depends_on: [menu.id] });
  const plan = [hours, menu, hoursPage, menuPage].map((t) => t.id);
  const starts: StartRequest[] = [];
  const deps: PrepareDeps = {
    store,
    startOwed: async (req) => {
      starts.push(req);
      return { id: "s", result: "started" };
    },
    now: () => h.clock.nowIso(),
    ...over,
  };
  const done = async (id: string) => {
    for (const to of ["claimed", "in_progress", "in_review", "done"] as const) {
      const t = await store.task.mustGet(id);
      await store.task.transition(id, t.version, to, "answered", { agentId: "a1" });
    }
  };
  const answer = (taskIds?: string[]) =>
    prepareWork(deps, {
      agentId: "a1",
      projectId: project.id,
      ...(taskIds ? { taskIds } : {}),
      reason: "your answers",
      by: "person",
    });
  const owed = async () => startOwedOf(await store.project.get(project.id));
  const keep = () => keepStartOwed(store, project.id, { since: h.clock.nowIso(), tasks: plan });
  const context = async () =>
    (await preparedContextOf(deps, { agentId: "a1", projectId: project.id })).startOwed;
  return {
    store,
    project,
    add,
    deps,
    starts,
    done,
    answer,
    owed,
    keep,
    context,
    hours,
    menu,
    hoursPage,
    menuPage,
  };
}

describe("the start given with a plan whose work waits on answers", () => {
  it("the last answer starts it, as the person's own start, once", async () => {
    const w = await world();
    expect(await w.keep()).toBe(true);
    expect(await w.context()).toEqual({ questions: [w.hours.id, w.menu.id] });
    await w.done(w.hours.id);
    expect(await w.answer([w.hoursPage.id])).toEqual({
      outcome: "waits_answers",
      line: "Ready: it starts once you answer the plan's other questions.",
    });
    expect(w.starts).toEqual([]);
    expect(await w.context()).toEqual({ questions: [w.menu.id] });
    await w.done(w.menu.id);
    const req = { agentId: "a1", projectId: w.project.id, taskIds: [w.menuPage.id] };
    expect(await previewWork(w.deps, { ...req, by: "person" })).toBe(
      "A session starts for it, as you approved with the plan.",
    );
    expect(await w.answer([w.menuPage.id])).toEqual({
      outcome: "started",
      line: "A session started.",
    });
    expect(w.starts).toMatchObject([{ by: "person", projectId: w.project.id }]);
    expect(await w.owed()).toBeNull();
    // The next answer prepares, as ADR 0118 says.
    expect((await w.answer([w.menuPage.id]))?.outcome).toBe("waits_start");
    expect(w.starts).toHaveLength(1);
  });

  it("nothing is kept for a plan with no open question, and a session that started meanwhile was that start", async () => {
    const w = await world();
    await w.keep();
    await dropStartOwed(w.store, w.project.id);
    await w.done(w.hours.id);
    expect((await w.answer([w.hoursPage.id]))?.outcome).toBe("waits_start");
    await w.done(w.menu.id);
    expect(await w.keep()).toBe(false);
    expect(await w.owed()).toBeNull();
    expect(w.starts).toEqual([]);
  });

  it("work outside the plan, and what an agent prepared, never brings it", async () => {
    const w = await world();
    await w.keep();
    await w.done(w.hours.id);
    await w.done(w.menu.id);
    const other = await w.add("Write the README");
    expect((await w.answer([other.id]))?.outcome).toBe("waits_start");
    const byAgent = await prepareWork(w.deps, {
      agentId: "a1",
      projectId: w.project.id,
      taskIds: [w.menuPage.id],
      reason: "an agent's change",
      by: "agent",
    });
    expect(byAgent?.outcome).toBe("waits_start");
    expect(w.starts).toEqual([]);
    expect(await w.owed()).not.toBeNull();
  });

  it("Stop all and a refused start are said, and nothing comes by itself later", async () => {
    const stopped = await world({ frozen: () => true });
    await stopped.keep();
    await stopped.done(stopped.hours.id);
    await stopped.done(stopped.menu.id);
    expect((await stopped.answer())?.outcome).toBe("stopped_all");
    expect(stopped.starts).toEqual([]);
    expect(await stopped.owed()).toBeNull();

    const refused = await world({
      startOwed: async () => {
        throw Object.assign(new Error("That is more than what is left of your monthly cap ($1)."), {
          details: { startRefused: true },
        });
      },
    });
    await refused.keep();
    await refused.done(refused.hours.id);
    await refused.done(refused.menu.id);
    expect(await refused.answer()).toEqual({
      outcome: "refused",
      refused: "That is more than what is left of your monthly cap ($1).",
      line: "Ready, but no session started. That is more than what is left of your monthly cap ($1).",
    });
    expect(await refused.owed()).toBeNull();
  });
});
