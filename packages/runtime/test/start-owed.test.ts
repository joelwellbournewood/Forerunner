import { openStore, type StateStore } from "@forerunner/state";
import { afterEach, describe, expect, it } from "vitest";
import {
  dropStartsOwed,
  keepStartOwed,
  type PrepareDeps,
  preparedContextOf,
  prepareWork,
  settleStartsOwed,
  startsOwedOf,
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
  const allPages = await add("Link the pages", { depends_on: [hoursPage.id, menuPage.id] });
  const plan = [hours, menu, hoursPage, menuPage, allPages].map((t) => t.id);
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
  /** The person's task answered: it is done, and what waits on it is prepared. */
  const answer = async (question: { id: string }, page: { id: string }) => {
    await done(question.id);
    return prepareWork(deps, {
      agentId: "a1",
      projectId: project.id,
      taskIds: [page.id],
      answered: question.id,
      reason: "your answers",
      by: "person",
    });
  };
  const cancel = async (question: { id: string }) => {
    const t = await store.task.mustGet(question.id);
    await store.task.transition(t.id, t.version, "cancelled", "you cancelled it", {
      agentId: "a1",
    });
    await settleStartsOwed(store, project.id);
  };
  /** Work of the project prepared by anything but an answer. */
  const prepare = (by: "person" | "system" | "agent", taskIds?: string[]) =>
    prepareWork(deps, {
      agentId: "a1",
      projectId: project.id,
      ...(taskIds ? { taskIds } : {}),
      reason: "a task change",
      by,
    });
  const owed = async () => startsOwedOf(await store.project.get(project.id));
  const keep = () => keepStartOwed(store, project.id, { since: h.clock.nowIso(), tasks: plan });
  const context = async () =>
    (await preparedContextOf(deps, { agentId: "a1", projectId: project.id })).startsOwed;
  return {
    store,
    project,
    add,
    deps,
    starts,
    done,
    answer,
    cancel,
    prepare,
    owed,
    keep,
    context,
    hours,
    menu,
    hoursPage,
    menuPage,
    allPages,
  };
}

describe("the start given with a plan whose work waits on answers", () => {
  it("the last answer starts it, as the person's own start, once", async () => {
    const w = await world();
    const tidy = await w.add("Tidy the photos");
    expect(await w.keep()).toBe(true);
    expect(await w.context()).toEqual([[w.hours.id, w.menu.id]]);
    expect(await w.answer(w.hours, w.hoursPage)).toEqual({
      outcome: "waits_answers",
      line: "Ready: it starts once you answer the plan's other questions.",
    });
    expect(w.starts).toEqual([]);
    expect(await w.context()).toEqual([[w.menu.id]]);
    expect(await w.answer(w.menu, w.menuPage)).toEqual({
      outcome: "started",
      line: "A session started.",
    });
    // For the plan's own work, its later steps too: another ready task is not taken along.
    expect(w.starts).toMatchObject([
      {
        by: "person",
        projectId: w.project.id,
        taskIds: expect.arrayContaining([w.hoursPage.id, w.menuPage.id, w.allPages.id]),
      },
    ]);
    expect(w.starts[0]?.taskIds).not.toContain(tidy.id);
    expect(await w.owed()).toEqual([]);
    // Whatever is prepared next only waits, as ADR 0118 says.
    expect((await w.prepare("person", [w.menuPage.id]))?.outcome).toBe("waits_start");
    expect(w.starts).toHaveLength(1);
  });

  it("the last answer starts the plan's other work too when nothing waits on that answer alone", async () => {
    const w = await world();
    await w.keep();
    await w.answer(w.hours, w.hoursPage);
    const page = await w.store.task.mustGet(w.menuPage.id);
    await w.store.task.transition(page.id, page.version, "cancelled", "not wanted", {
      agentId: "a1",
    });
    expect((await w.answer(w.menu, w.menuPage))?.outcome).toBe("started");
  });

  it("with sessions that start by themselves, the first answer's work waits for no other answer", async () => {
    const byThemselves: StartRequest[] = [];
    const w = await world({
      start: async (req) => {
        byThemselves.push(req);
        return { id: "s", result: "started" };
      },
    });
    const p = await w.store.project.mustGet(w.project.id);
    await w.store.project.update(p.id, p.version, { settings: { start_by_itself: true } } as never);
    await w.keep();
    expect((await w.answer(w.hours, w.hoursPage))?.outcome).toBe("started");
    expect(byThemselves).toMatchObject([{ by: "hands_off" }]);
    expect(w.starts).toEqual([]);
    // The last one is still the person's own start.
    expect((await w.answer(w.menu, w.menuPage))?.outcome).toBe("started");
    expect(w.starts).toMatchObject([{ by: "person" }]);
  });

  it("two last answers at one moment make one start", async () => {
    const w = await world();
    await w.keep();
    await w.done(w.hours.id);
    const both = await Promise.all([
      w.answer(w.menu, w.menuPage),
      prepareWork(w.deps, {
        agentId: "a1",
        projectId: w.project.id,
        taskIds: [w.hoursPage.id],
        answered: w.hours.id,
        reason: "your answers",
        by: "person",
      }),
    ]);
    expect(both.filter((r) => r?.outcome === "started").length).toBeLessThanOrEqual(1);
    expect(w.starts.length).toBeLessThanOrEqual(1);
  });

  it("a cancelled question starts nothing, and with no question left the start is gone", async () => {
    const w = await world();
    await w.keep();
    await w.answer(w.hours, w.hoursPage);
    await w.cancel(w.menu);
    expect(await w.owed()).toEqual([]);
    expect((await w.prepare("system"))?.outcome).toBe("waits_start");
    expect(w.starts).toEqual([]);
    // One question cancelled and the other still open: its answer still brings the start.
    const other = await world();
    await other.keep();
    await other.cancel(other.menu);
    expect(await other.owed()).toHaveLength(1);
    expect((await other.answer(other.hours, other.hoursPage))?.outcome).toBe("started");
  });

  it("two plans that wait for answers each keep their own start", async () => {
    const w = await world();
    await w.keep();
    const prices = await w.add("Give the prices", { specialist: "person" });
    const pricePage = await w.add("Price page", { depends_on: [prices.id] });
    await keepStartOwed(w.store, w.project.id, {
      since: "2026-12-23T10:00:00.000Z",
      tasks: [prices.id, pricePage.id],
    });
    expect(await w.context()).toEqual([[w.hours.id, w.menu.id], [prices.id]]);
    await w.answer(w.hours, w.hoursPage);
    expect((await w.answer(w.menu, w.menuPage))?.outcome).toBe("started");
    // The session that starts takes only its own plan's start along.
    await settleStartsOwed(w.store, w.project.id);
    expect(await w.context()).toEqual([[prices.id]]);
    expect((await w.answer(prices, pricePage))?.outcome).toBe("started");
    expect(w.starts.map((s) => s.taskIds?.includes(pricePage.id))).toEqual([false, true]);
    expect(await w.owed()).toEqual([]);
  });

  it("nothing is kept for a plan with no open question, and a session that started meanwhile was that start", async () => {
    const w = await world();
    await w.keep();
    expect(await dropStartsOwed(w.store, w.project.id)).toBe(true);
    expect(await dropStartsOwed(w.store, w.project.id)).toBe(false);
    expect((await w.answer(w.hours, w.hoursPage))?.outcome).toBe("waits_start");
    await w.done(w.menu.id);
    expect(await w.keep()).toBe(false);
    expect(await w.owed()).toEqual([]);
    expect(w.starts).toEqual([]);
  });

  it("only an answer brings it: no other change, whoever made it, and no work outside the plan", async () => {
    const w = await world();
    await w.keep();
    await w.done(w.hours.id);
    await w.done(w.menu.id);
    const other = await w.add("Write the README");
    for (const by of ["person", "system", "agent"] as const) {
      expect((await w.prepare(by))?.outcome, by).toBe("waits_start");
      expect((await w.prepare(by, [w.menuPage.id, other.id]))?.outcome, by).toBe("waits_start");
    }
    const asked = await w.add("Give the prices", { specialist: "person" });
    expect((await w.answer(asked, other))?.outcome).toBe("waits_start");
    expect(w.starts).toEqual([]);
  });

  it("an answer while a session of the project runs joins its work there, and nothing starts later", async () => {
    const admitted: string[][] = [];
    const live = {
      forProject: () => ({
        admit: async (ids: string[]) => {
          admitted.push(ids);
          return new Map(ids.map((id) => [id, "no_room" as const]));
        },
      }),
    };
    const w = await world({ live: live as never });
    await w.keep();
    await w.answer(w.hours, w.hoursPage);
    expect((await w.answer(w.menu, w.menuPage))?.outcome).toBe("no_room");
    expect(admitted.at(-1)).toEqual(expect.arrayContaining([w.hoursPage.id, w.menuPage.id]));
    expect(await w.owed()).toEqual([]);
    expect(w.starts).toEqual([]);
  });

  it("Stop all and a refused start are said, and nothing comes by itself later", async () => {
    const stopped = await world({ frozen: () => true });
    await stopped.keep();
    await stopped.answer(stopped.hours, stopped.hoursPage);
    expect((await stopped.answer(stopped.menu, stopped.menuPage))?.outcome).toBe("stopped_all");
    expect(stopped.starts).toEqual([]);
    expect(await stopped.owed()).toEqual([]);

    const refused = await world({
      startOwed: async () => {
        throw Object.assign(new Error("That is more than what is left of your monthly cap ($1)."), {
          details: { startRefused: true },
        });
      },
    });
    await refused.keep();
    await refused.answer(refused.hours, refused.hoursPage);
    expect(await refused.answer(refused.menu, refused.menuPage)).toEqual({
      outcome: "refused",
      refused: "That is more than what is left of your monthly cap ($1).",
      line: "Ready, but no session started. That is more than what is left of your monthly cap ($1).",
    });
    expect(await refused.owed()).toEqual([]);
  });
});
