import type { EventRow } from "@forerunner/state";
import { afterEach, describe, expect, it } from "vitest";
import {
  type QueryLike,
  type SdkServerTool,
  type SdkToolServerFactory,
  sdkToolServer,
} from "../src/agent/sdk.ts";
import type { ModelRequest } from "../src/provider/types.ts";
import { SDK_RUN_PROVIDER } from "../src/session/executor.ts";
import { type ScriptReply, settleSessions } from "./helpers.ts";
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

/**
 * fixup2 of helpers-visible (item G, the second part): a session of `sessionUsdMicro` (the
 * person's budget for it), started as the Start button starts one; a start the runtime refuses
 * starts nothing.
 */
async function runSessionAt(w: World, sessionUsdMicro: number): Promise<string | null> {
  const grant = await w.rt.sessionGrant(w.projectId);
  try {
    const result = await w.rt.runner.start({
      agentId: w.rt.agent.id,
      projectId: w.projectId,
      trigger: "manual",
      budgetCapUsdMicro: sessionUsdMicro,
      grant,
    });
    await settleSessions(w.rt);
    return result.sessionId;
  } catch {
    await settleSessions(w.rt);
    return null;
  }
}

/** The smallest of (lo, hi] where `holds` is true, `holds(hi)` being true (`holds` grows). */
async function smallest(lo: number, hi: number, holds: (n: number) => Promise<boolean>) {
  let a = lo;
  let b = hi;
  while (b - a > 1) {
    const mid = Math.floor((a + b) / 2);
    if (await holds(mid)) b = mid;
    else a = mid;
  }
  return { below: a, at: b };
}

type Hook = (input: Record<string, unknown>) => Promise<Record<string, unknown>>;
const hookOf = (options: Record<string, unknown>, event: "PreToolUse" | "PostToolUse"): Hook => {
  const hooks = options.hooks as Record<string, { hooks: Hook[] }[]>;
  const h = hooks[event]?.[0]?.hooks[0];
  if (!h) throw new Error(`no ${event} hook`);
  return h;
};

/**
 * Claude Code on the subscription, as a fake: the coder asks with the least brief through
 * Forerunner's own tool server (the real one) and then says it is done; its helper answers at
 * once; every message costs next to nothing, so the coder asks with all of its run's cap left.
 */
function leastClaudeCode() {
  const served: SdkServerTool[][] = [];
  const toolServer: SdkToolServerFactory = async (name, tools, built) => {
    served.push(tools);
    return sdkToolServer(name, tools, built);
  };
  const q: QueryLike = ({ options }) => {
    const o = options ?? {};
    const tools = served.at(-1) ?? [];
    const helper = String((o.systemPrompt as { prompt?: string }).prompt ?? "").startsWith(
      "# Helper",
    );
    return (async function* () {
      yield { type: "system", subtype: "init", session_id: helper ? "sdk-helper" : "sdk-coder" };
      if (helper) {
        const text = "An answer. Lesson: none.";
        yield {
          type: "assistant",
          message: { id: "h1", content: [{ type: "text", text }], usage: TINY },
        };
        yield { type: "result", subtype: "success", is_error: false, result: text };
        return;
      }
      const pre = hookOf(o, "PreToolUse");
      const post = hookOf(o, "PostToolUse");
      yield {
        type: "assistant",
        message: { id: "c1", content: [{ type: "text", text: "Asking." }], usage: TINY },
      };
      await pre({
        tool_name: "mcp__forerunner__ask_helper",
        tool_use_id: "a1",
        tool_input: LEAST_ASK,
      });
      const out = await tools.find((t) => t.name === "ask_helper")?.handler(LEAST_ASK);
      await post({
        tool_name: "mcp__forerunner__ask_helper",
        tool_use_id: "a1",
        tool_input: LEAST_ASK,
        tool_response: out?.content,
      });
      const done = "Done. Lesson: none.";
      yield {
        type: "assistant",
        message: { id: "c2", content: [{ type: "text", text: done }], usage: TINY },
      };
      yield { type: "result", subtype: "success", is_error: false, result: done };
    })();
  };
  return { q, toolServer };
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

  it("the Start estimate counts what helpers cost: after one task whose helper ran, the next task's figure is dearer than after the same task with helpers off, by the samples, which hold the helper's rows", async () => {
    // The same scripted coder in both: it asks one helper (refused as no tool where none is
    // offered), writes the test and says it is done; the helper's two calls are its only extra.
    const on = await world();
    const off = await world({ offered: false });
    const figure = async (w: World) => {
      const first = await coderTask(w);
      await runSession(w);
      const helperCost = (await w.rt.store.run.forTask(first.id))
        .filter((r) => r.parent_run_id)
        .reduce((s, r) => s + r.cost_usd_micro, 0);
      const next = await coderTask(w, "Draft more tests for sum");
      const r = await w.call<{ runnable: { taskId: string; estimate: { usdMicro: number } }[] }>(
        `/projects/${w.projectId}/start-check`,
      );
      expect(r.status).toBe(200);
      const row = r.json.runnable.find((t) => t.taskId === next.id);
      expect(row, "the next task is in the Start dialog's plan").toBeDefined();
      return { estimate: row?.estimate.usdMicro ?? 0, helperCost };
    };
    const a = await figure(on);
    const b = await figure(off);
    expect(a.helperCost).toBeGreaterThan(0);
    expect(b.helperCost).toBe(0);
    expect(a.estimate).toBeGreaterThan(b.estimate);
  }, 120_000);

  it("the session's budget caps the run, so it caps the promise: a coder task of USD 3 in a session too small for a helper hears no sentence, and that session starts none; the boundary is found by starting sessions", async () => {
    const probe = await world({ reply: leastAsk });
    const task = await coderTask(probe, "Draft the tests for sum", 3_000_000);
    const saysAt = async (session: number) => {
      const r = await probe.call<{ helpers: string[] }>(
        `/projects/${probe.projectId}/start-check?budgetUsdMicro=${session}`,
      );
      expect(r.status).toBe(200);
      return r.json.helpers.length > 0;
    };
    expect(await saysAt(6_000_000)).toBe(true);
    const said = await smallest(1, 6_000_000, saysAt);
    expect(await saysAt(said.below)).toBe(false);
    await probe.rt.store.task.patch(task.id, { status: "cancelled" });

    // The smallest session budget at which the task's coder gets a helper, by starting sessions.
    const startsAt = async (session: number) => {
      const t = await coderTask(probe, "Draft the tests for sum", 3_000_000);
      const sessionId = await runSessionAt(probe, session);
      const helpers = (await probe.rt.store.run.forTask(t.id)).filter((r) => r.parent_run_id);
      if (sessionId) {
        const events = await probe.rt.store.event.list(sessionId, 0, 1000);
        expect(events.filter((e: EventRow) => e.type === "helper.started")).toHaveLength(
          helpers.length,
        );
        await moneyHolds(probe, sessionId, t.id);
      }
      await probe.rt.store.task.patch(t.id, { status: "cancelled" });
      return helpers.length > 0;
    };
    expect(await startsAt(6_000_000)).toBe(true);
    const runs = await smallest(1, 6_000_000, startsAt);
    // Never said for a session budget at which no helper starts ...
    expect(said.at).toBeGreaterThanOrEqual(runs.at);
    // ... and not left out of every budget that has room.
    expect(said.at).toBeLessThan(2 * runs.at);
  }, 600_000);

  /**
   * fixup3 of helpers-visible (item G): the plan card's helper lines (GET /inbox `planHelpers`)
   * are the Start dialog's room read for the plan's tasks, in the project's session budget. A
   * plan's coder task with no budget of its own runs within the session's budget, so the card
   * says the coder's line only where the dialog would say it for that task: the dialog's
   * boundary is found through its own route first, then the card is read with the project's
   * session budget set well below it and well above it (as Settings sends it). Before, the
   * card's call could drop the plan's tasks or the session's budget and every test passed.
   */
  it("the plan card says the coder's line only where its task has room in the project's session budget, on the same side of the boundary as the Start dialog", async () => {
    const w = await world({ reply: leastAsk });
    const plan = [
      {
        key: "tests",
        title: "Draft the tests for sum",
        outcome: "test/sum.test.ts checks sum",
        acceptanceCriteria: ["test/sum.test.ts checks sum(1, 2) is 3"],
        specialist: "coder",
        riskTier: 0,
      },
    ];
    await w.rt.store.humanRequest.insert({
      human_id: w.rt.human.id,
      project_id: w.projectId,
      kind: "approval",
      why: "The plan for Sums",
      steps: [],
      options: ["Approve and start", "Change the plan", "Reject"],
      blocking: true,
      risk: "low",
      change_card: {
        key: `intake:${w.projectId}`,
        applied_at: null,
        proposal: {
          plan: { tasks: plan },
          firstSession: { items: plan.map((t) => ({ key: t.key, estimateUsdMicro: 100_000 })) },
        },
      } as never,
    });
    // The dialog's boundary for the same task written (no budget of its own), by session budget.
    const task = await coderTask(w, "Draft the tests for sum", 0);
    const saysAt = async (session: number) => {
      const r = await w.call<{ helpers: string[] }>(
        `/projects/${w.projectId}/start-check?budgetUsdMicro=${session}`,
      );
      expect(r.status).toBe(200);
      return r.json.helpers.length > 0;
    };
    expect(await saysAt(6_000_000)).toBe(true);
    const said = await smallest(1, 6_000_000, saysAt);
    await w.rt.store.task.patch(task.id, { status: "cancelled" });
    const check = await w.call<{ workBudget: { usdMicro: number; chfMicro: number } }>(
      `/projects/${w.projectId}/start-check?budgetUsdMicro=6000000`,
    );
    const rate = check.json.workBudget.chfMicro / check.json.workBudget.usdMicro;
    // The project's session budget, as Settings, Budgets sends it, and its yes when asked.
    // A01 (W8j-lce-budgetround): Settings sends whole centimes, so the CHF is cut to the centime
    // on the side of the boundary the case is on (below it down, above it up).
    const sessionBudget = async (usdMicro: number, above: boolean) => {
      const cents = (above ? Math.ceil : Math.floor)((usdMicro * rate) / 10_000);
      const amountChf = cents / 100;
      const set = await w.call<Record<string, unknown>>("/commands/execute", {
        method: "POST",
        body: JSON.stringify({
          commands: [
            { name: "budget.set", params: { scope: "session", amountChf, project: w.projectId } },
          ],
          source: "ui",
          projectId: w.projectId,
        }),
      });
      let result = set.json;
      if (result.status === "pending")
        result = (
          await w.call<Record<string, unknown>>(`/commands/${String(result.pendingId)}/confirm`, {
            method: "POST",
            body: JSON.stringify({ answer: "tap" }),
          })
        ).json;
      expect(result.status, JSON.stringify(result)).toBe("done");
    };
    const card = async () => {
      const r = await w.call<{ requests: { planTasks?: unknown; planHelpers?: string[] }[] }>(
        "/inbox",
      );
      expect(r.status).toBe(200);
      const found = r.json.requests.find((x) => x.planTasks);
      if (!found) throw new Error("no plan card");
      return found.planHelpers ?? [];
    };
    for (const session of [Math.floor(said.below / 2), 2 * said.at, Math.floor(said.below / 2)]) {
      await sessionBudget(session, session > said.at);
      expect(await card(), `a session budget of ${session} micro-USD`).toEqual(
        session > said.at ? ["The coder may use helpers, paid from each task's budget."] : [],
      );
    }
  }, 300_000);

  it("on the subscription (Claude Code, whose first call holds its own long prompt), the dialog's boundary is the subscription's: never said for a task budget at which its coder's helper cannot start", async () => {
    const cc = leastClaudeCode();
    const probe = await world({ sdk: cc });
    const task = await coderTask(probe, "Draft the tests for sum", 3_000_000);
    expect(await startLines(probe)).toEqual([
      "The coder may use helpers, paid from each task's budget.",
    ]);
    const said = await smallest(1, 3_000_000, async (budget) => {
      await probe.rt.store.task.patch(task.id, { budget_usd_micro: budget });
      return (await startLines(probe)).length > 0;
    });
    await probe.rt.store.task.patch(task.id, { status: "cancelled" });
    const runs = await smallest(1, 3_000_000, async (budget) => {
      const r = await helperStarts(probe, budget);
      return r.started;
    });
    // The runs were Claude Code's: the coder's and its helper's run rows say so.
    const last = await coderTask(probe, "Draft the tests for sum", runs.at);
    await runSession(probe);
    const own = (await probe.rt.store.run.forTask(last.id)).filter((r) =>
      r.specialist.startsWith("coder"),
    );
    expect(own.map((r) => r.specialist).sort()).toEqual(["coder", "coder-helper"]);
    for (const r of own) expect(r.provider).toBe(SDK_RUN_PROVIDER);
    expect(said.at).toBeGreaterThanOrEqual(runs.at);
    expect(said.at).toBeLessThan(2 * runs.at);
  }, 600_000);
});
