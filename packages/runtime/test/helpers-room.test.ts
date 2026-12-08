import type { EventRow } from "@forerunner/state";
import { afterEach, describe, expect, it } from "vitest";
import type { ModelRequest } from "../src/provider/types.ts";
import type { ScriptReply } from "./helpers.ts";
import {
  closeWorlds,
  coderTask,
  defaultReply,
  isHelper,
  moneyHolds,
  runSession,
  turnOf,
  type World,
  world,
} from "./helpers-world.ts";

/**
 * fixup2 of helpers-visible (item G, ADR 0125): the Start dialog says "The coder may use helpers,
 * ..." only when one of the coder's tasks there has room for a helper. A helper may spend at most
 * a quarter of what its parent's run has left when it asks (HL-4); the parent's first call comes
 * before any ask; below the least a helper's first call can cost, `ask_helper` is refused
 * `helper_no_room` whatever the brief says. The review saw a CHF 0.02 task refused while the
 * dialog promised helpers.
 *
 * Both boundaries are found through the runtime itself, never from its own arithmetic: the
 * smallest task budget whose Start check says the sentence (the daemon's route), and the smallest
 * budget at which a session's coder, asking with the least brief `ask_helper` takes, gets a
 * helper (its Run row, its log line). The coder's own calls are priced near nothing, so its run
 * has all of its cap left when it asks: the most room a run of that budget can have.
 */
const LEAST_ASK = {
  goal: "Draft one test file.",
  contextLinks: ["src/sum.ts"],
  returns: "a patch.!!",
  acceptance: ["runs."],
  tools: [],
};

const TINY = { input_tokens: 1, output_tokens: 1 };

/** The coder asks with the least brief, then says it is done; its calls cost next to nothing. */
function leastAsk(w: World, req: ModelRequest): ScriptReply | undefined {
  if (isHelper(req)) return undefined;
  if (turnOf(req) === 0) return { usage: TINY, tools: [{ name: "ask_helper", input: LEAST_ASK }] };
  return { ...defaultReply(w, req), usage: TINY, tools: [], text: "Done. Lesson: none." };
}

async function startLines(w: World): Promise<string[]> {
  const r = await w.call<{ helpers: string[] }>(`/projects/${w.projectId}/start-check`);
  expect(r.status).toBe(200);
  return r.json.helpers;
}

/** A fresh coder task of this budget, run alone: whether its coder got a helper. */
async function helperStarts(w: World, budgetUsdMicro: number) {
  const task = await coderTask(w, "Draft the tests for sum", budgetUsdMicro);
  const sessionId = await runSession(w);
  const helpers = (await w.rt.store.run.forTask(task.id)).filter((r) => r.parent_run_id);
  const events = await w.rt.store.event.list(sessionId, 0, 1000);
  const started = events.filter((e: EventRow) => e.type === "helper.started").length;
  // Every way it went, the money holds (a refused ask spends nothing).
  await moneyHolds(w, sessionId, task.id);
  expect(started).toBe(helpers.length);
  await w.rt.store.task.patch(task.id, { status: "cancelled" });
  return { started: helpers.length > 0, helpers, task };
}

afterEach(closeWorlds);

describe("fixup2 of helpers-visible (item G): the Start dialog promises a helper only where one has room", () => {
  it("the dialog says the sentence only for a task budget at which the coder can get a helper, and near that boundary, found by running sessions on each side", async () => {
    const probe = await world({ reply: leastAsk });
    const task = await coderTask(probe, "Draft the tests for sum", 3_000_000);
    // A budget that holds a helper says the sentence.
    expect(await startLines(probe)).toEqual([
      "The coder may use helpers, paid from each task's budget.",
    ]);
    // The smallest budget whose dialog says it, through the route.
    let lo = 1;
    let hi = 3_000_000;
    while (hi - lo > 1) {
      const mid = Math.floor((lo + hi) / 2);
      await probe.rt.store.task.patch(task.id, { budget_usd_micro: mid });
      if ((await startLines(probe)).length > 0) hi = mid;
      else lo = mid;
    }
    await probe.rt.store.task.patch(task.id, { budget_usd_micro: lo });
    expect(await startLines(probe)).toEqual([]);
    await probe.rt.store.task.patch(task.id, { budget_usd_micro: hi });
    expect(await startLines(probe)).toHaveLength(1);
    await probe.rt.store.task.patch(task.id, { status: "cancelled" });

    // The smallest budget at which a helper starts, by running sessions.
    expect((await helperStarts(probe, 3_000_000)).started).toBe(true);
    let runLo = 1;
    let runHi = 3_000_000;
    while (runHi - runLo > 1) {
      const mid = Math.floor((runLo + runHi) / 2);
      if ((await helperStarts(probe, mid)).started) runHi = mid;
      else runLo = mid;
    }
    expect((await helperStarts(probe, runLo)).started).toBe(false);
    const at = await helperStarts(probe, runHi);
    expect(at.started).toBe(true);
    // Its cap was a quarter of the run's room at most, and it never passed the task's budget.
    expect(at.helpers[0]?.cost_usd_micro ?? 0).toBeLessThanOrEqual(Math.floor(runHi / 4));
    expect(at.task.budget_usd_micro).toBe(runHi);

    // The sentence is never said for a budget at which no helper can start (the review's CHF
    // 0.02 task among them): its boundary is at or above the helpers' ...
    expect(hi).toBeGreaterThanOrEqual(runHi);
    expect((await helperStarts(probe, lo)).started).toBe(runHi <= lo);
    // ... and close to it: it leaves the sentence out only where the run's first message may
    // be larger than the least the dialog can read (its date, git and context lines, and the
    // lessons recalled for it), never for every small budget.
    expect(hi).toBeLessThan(2 * runHi);
  }, 300_000);

  it("the sentence's check moves no other figure: the Start check's estimates, refusals and budgets are the same with helpers offered and not; only its helper lines differ", async () => {
    const on = await world({ reply: leastAsk });
    const off = await world({ reply: leastAsk, offered: false });
    const view = async (w: World) => {
      const ids: string[] = [w.projectId];
      for (const budget of [20_000, 3_000_000, 90_000_000])
        ids.push((await coderTask(w, `Draft the tests for sum at ${budget}`, budget)).id);
      const r = await w.call<Record<string, unknown>>(`/projects/${w.projectId}/start-check`);
      expect(r.status).toBe(200);
      const { helpers, ...rest } = r.json;
      let text = JSON.stringify(rest);
      ids.forEach((id, i) => {
        text = text.split(id).join(`id${i}`);
      });
      return { helpers, rest: JSON.parse(text) as unknown };
    };
    const a = await view(on);
    const b = await view(off);
    expect(a.rest).toEqual(b.rest);
    // The task of CHF 0.02 or so has no room, the others do: one sentence; none without helpers.
    expect(a.helpers).toEqual(["The coder may use helpers, paid from each task's budget."]);
    expect(b.helpers).toEqual([]);
  }, 120_000);
});
