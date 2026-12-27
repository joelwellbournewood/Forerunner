import { SimulatedClock } from "@forerunner/platform";
import { openStore, type StateStore, type TaskRow } from "@forerunner/state";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { LoopAgentDriver } from "../src/agent/loop.ts";
import { ToolRegistry } from "../src/agent/tools.ts";
import { describeEvent } from "../src/daemon/views.ts";
import type { SessionBudget } from "../src/enforcement/budget.ts";
import { KillSwitch } from "../src/enforcement/killswitch.ts";
import { TokenIssuer } from "../src/enforcement/token.ts";
import type { CriticPort } from "../src/loop/ports.ts";
import {
  SessionRunner,
  type SessionRunnerDeps,
  StaticPlanner,
  type TaskExecutionResult,
  type TaskExecutor,
} from "../src/session/runner.ts";
import { STOP_NOW_REASON } from "../src/session/stop-words.ts";
import { seedWorld } from "./context-helpers.ts";
import { budget, echoTool, harness, issue, ScriptedProvider } from "./helpers.ts";

/** ADR 0136: the session's tasks side by side, and one at a time where the rules say so. */
const grant = { allowedTools: ["echo"], allowedPaths: [], allowedDomains: [], grantedSecrets: [] };
type Ctx = Parameters<TaskExecutor["execute"]>[0];

describe("a session works on tasks side by side (ADR 0136)", () => {
  let store: StateStore;
  let clock: SimulatedClock;
  let w: { human: string; agent: string; project: string };
  /** What happened, in order: "+a" the agent on a began, "-a" it ended; "~" in its own copy. */
  let log: string[];
  let atOnce: number;
  let most: number;
  let kill: KillSwitch;
  let events: { type: string; p: Record<string, unknown>; cost: number }[];

  beforeEach(async () => {
    clock = new SimulatedClock("2026-12-24T09:00:00Z");
    store = await openStore({ url: "sqlite::memory:", clock });
    w = await seedWorld(store, {}, { session: false });
    [log, atOnce, most, kill, events] = [[], 0, 0, new KillSwitch(), []];
  });
  afterEach(() => store.close());

  const add = (title: string, files: string[] | null, over: Partial<TaskRow> = {}) =>
    store.task.insert({
      ...{ project_id: w.project, title, outcome: `${title} done`, reason: "seed", files },
      ...{ acceptance_criteria: ["works"], risk_tier: 0, status: "ready", priority: 5 },
      est_cost_usd_micro: 100_000,
      ...over,
    });
  const done: TaskExecutionResult = {
    ...{ outcome: "done", summary: "did it", costUsdMicro: 0, checksPassed: true },
  };
  const beat = (ms = 25) => new Promise<void>((r) => setTimeout(r, ms));
  const executor = (
    does: (ctx: Ctx) => Promise<Partial<TaskExecutionResult> | undefined> = async () => undefined,
    may: (t: TaskRow) => boolean = () => true,
  ): TaskExecutor => ({
    canWorkBeside: async (t) => may(t),
    execute: async (ctx) => {
      log.push(`+${ctx.beside ? "~" : ""}${ctx.task.title}`);
      most = Math.max(most, ++atOnce);
      try {
        await beat();
        return { ...done, ...(await does(ctx)) };
      } finally {
        atOnce--;
        log.push(`-${ctx.task.title}`);
      }
    },
  });
  const start = async (
    ex: TaskExecutor,
    over: Partial<SessionRunnerDeps> = {},
    cap = 5_000_000,
  ) => {
    const r = await new SessionRunner({
      ...{ store, clock, kill, tokens: new TokenIssuer({ now: () => clock.now() }) },
      ...{ planner: new StaticPlanner(), executor: ex, ...over },
    }).start({
      ...{ agentId: w.agent, projectId: w.project, trigger: "manual" },
      ...{ budgetCapUsdMicro: cap, grant },
    });
    events = (await store.event.list(r.sessionId)).map((e) => ({
      ...{ type: e.type, p: e.payload as Record<string, unknown>, cost: e.cost_usd_micro },
    }));
    return r;
  };
  const atMost = async (n: number) => {
    const p = await store.project.mustGet(w.project);
    await store.project.patch(p.id, { settings: { ...p.settings, side_by_side: n } });
  };

  it("two that change different files work at once; what needs both comes after both", async () => {
    const a = await add("about", ["about.html"]);
    const b = await add("menu", ["menu.html"]);
    await add("check", ["check.md"], { depends_on: [a.id, b.id] });
    const r = await start(executor());
    expect(log.slice(0, 2)).toEqual(["+~about", "+~menu"]);
    expect(log.slice(-2)).toEqual(["+check", "-check"]);
    expect(most).toBe(2);
    expect([r.status, r.completed.length]).toEqual(["completed", 3]);
    const rows = await store.task.forProject(w.project, {}, { limit: 10 });
    expect(rows.map((t) => [t.status, t.claimed_by, t.attempt])).toEqual(
      rows.map(() => ["done", null, 0]),
    );
  });

  it("the same file, no files named, or a folder that is not copied: one after the other", async () => {
    await add("a", ["index.html"]);
    await add("b", ["index.html"]);
    await add("c", null);
    await start(executor());
    expect(log).toEqual(["+a", "-a", "+b", "-b", "+c", "-c"]);
    await add("d", ["d"]);
    await add("e", ["e"]);
    log = [];
    await start(executor(undefined, () => false));
    expect(log).toEqual(["+d", "-d", "+e", "-e"]);
  });

  it("the person's number: 1 is never; at 3 a freed place is taken at once", async () => {
    for (const t of ["a", "b", "c", "d"]) await add(t, [t]);
    await atMost(1);
    await start(executor());
    expect([most, log.filter((l) => l.includes("~"))]).toEqual([1, []]);
    for (const t of ["e", "f", "g", "h"]) await add(t, [t]);
    await atMost(3);
    log = [];
    await start(
      executor(async ({ task }) => {
        if (task.title !== "e") await beat(120);
        return undefined;
      }),
    );
    expect(most).toBe(3);
    // e ends first, and h begins while f and g still work.
    expect(log.slice(0, 5)).toEqual(["+~e", "+~f", "+~g", "-e", "+~h"]);
  });

  it("both changed the same lines: the second is done once more, alone, with no try counted; the log says so with its cost", async () => {
    await add("red", ["a"]);
    const blue = await add("blue", ["b"]);
    let clashed = 0;
    const r = await start(
      executor(async ({ task, beside, onStep }) => {
        onStep?.({ kind: "model", costUsdMicro: 20_000 } as never);
        if (task.title === "blue" && beside && ++clashed)
          return { costUsdMicro: 20_000, clash: ["index.html"] };
        return { costUsdMicro: 20_000 };
      }),
    );
    expect(clashed).toBe(1);
    expect(log.slice(-2)).toEqual(["+blue", "-blue"]);
    expect(r.completed).toHaveLength(2);
    expect(await store.task.mustGet(blue.id)).toMatchObject({
      ...{ status: "done", attempt: 0, actual_cost_usd_micro: 40_000 },
    });
    const line = events.find((e) => e.type === "task.clash");
    expect(line?.cost).toBe(20_000);
    expect(describeEvent("task.clash", line?.p ?? {})).toBe(
      'While "blue" was being done, the same lines of index.html were changed in the project\'s folder. Nothing was overwritten: its work was not added and it is done once more now, by itself.',
    );
  });

  it("reviews stay one at a time, and a task the critic is reading does not hold up the other's work", async () => {
    await add("a", ["a"], { risk_tier: 1 });
    await add("b", ["b"], { risk_tier: 1 });
    let reading = 0;
    let both = false;
    const critic = {
      reviewTask: async (req: { task: TaskRow }) => {
        both ||= ++reading > 1;
        log.push(`?${req.task.title}`);
        await beat(60);
        reading--;
        const t = await store.task.mustGet(req.task.id);
        await store.task.transition(t.id, t.version, "done", "accepted", { agentId: w.agent });
        return { reviewId: "r", tier: 1, verdict: "accept", grade: 90, decision: "done" };
      },
    } as unknown as CriticPort;
    await start(
      executor(async ({ task }) => {
        if (task.title === "b") await beat(40);
        return undefined;
      }),
      { critic },
    );
    expect(both).toBe(false);
    expect(log).toEqual(["+~a", "+~b", "-a", "?a", "-b", "?b"]);
  });

  it("Stop now stops both: each is ready again and has its own line", async () => {
    const a = await add("a", ["a"]);
    const b = await add("b", ["b"]);
    const r = await start(
      executor(async ({ signal, session }) => {
        if (atOnce === 2)
          setTimeout(
            () =>
              void kill.stop({ sessionId: session.id }, STOP_NOW_REASON, {
                ...{ freeze: false, by: "you" },
              }),
            5,
          );
        await new Promise<void>((go) =>
          signal.aborted ? go() : signal.addEventListener("abort", () => go(), { once: true }),
        );
        return { outcome: "killed" };
      }),
    );
    expect(r.status).toBe("killed");
    for (const t of [a, b])
      expect(await store.task.mustGet(t.id)).toMatchObject({
        ...{ status: "ready", claimed_by: null, attempt: 0 },
      });
    const lines = events.filter((e) => e.type === "session.stopped").map((e) => e.p.text);
    expect(lines).toHaveLength(2);
    expect(lines.join(" ")).toContain('during "a"');
    expect(lines.join(" ")).toContain('during "b"');
  });

  it("a person cancels one of the two: the other goes on", async () => {
    const a = await add("a", ["a"]);
    await add("b", ["b"]);
    const r = await start(
      executor(async ({ task, signal }) => {
        if (task.title === "b") return beat(80).then(() => undefined);
        const t = await store.task.mustGet(a.id);
        await store.task.transition(t.id, t.version, "cancelled", "by you", { humanId: w.human });
        kill.stopTask(a.id, "cancelled");
        expect(signal.aborted).toBe(true);
        return { outcome: "killed" };
      }),
    );
    expect(r.status).toBe("completed");
    expect((await store.task.mustGet(a.id)).status).toBe("cancelled");
    expect(r.completed).toHaveLength(1);
  });

  it("one fails while the other works: the other is finished first, nothing stays claimed", async () => {
    await add("a", ["a"]);
    await add("b", ["b"]);
    await add("c", ["c"]);
    await start(
      executor(async ({ task }) => {
        if (task.title === "a") throw new Error("the disk is full");
        await beat(60);
        return undefined;
      }),
    );
    const rows = await store.task.forProject(w.project, {}, { limit: 10 });
    expect(rows.map((t) => [t.title, t.status, t.claimed_by]).sort()).toEqual([
      ["a", "failed", null],
      ["b", "done", null],
      ["c", "done", null],
    ]);
  });

  it("one spending limit for all: a call starts only while it fits beside the others' calls under way", async () => {
    await add("a", ["a"]);
    await add("b", ["b"]);
    const answers: string[] = [];
    await start(
      executor(async ({ task, budget }) => {
        try {
          budget.precheck(`run-${task.title}`, 1_000_000, 600_000, "work");
          answers.push("may");
        } catch {
          answers.push("not");
        }
        await beat(50);
        return undefined;
      }),
      {},
      1_000_000,
    );
    expect(answers).toEqual(["may", "not"]);
  });

  // What the review of 2026-12-27 found.
  const until = (signal: AbortSignal) =>
    new Promise<void>((go) => {
      if (signal.aborted) go();
      else signal.addEventListener("abort", () => go(), { once: true });
    });
  const accepts = async (task: TaskRow) => {
    const t = await store.task.mustGet(task.id);
    await store.task.transition(t.id, t.version, "done", "accepted", { agentId: w.agent });
    return {
      ...{ reviewId: "r", task: await store.task.mustGet(t.id), findings: [], openFindings: 0 },
      ...{ summary: "", criteria: [], confidence: 1, tier: 1, verdict: "accept", grade: 90 },
      ...{ decision: "accepted", retry: null, attempt: 0 },
      ...{ resolvedFindingIds: [], quarantinedLessons: [] },
    };
  };
  const stopNow = (sessionId: string) =>
    kill.stop({ sessionId }, STOP_NOW_REASON, { freeze: false, by: "you" });

  it("Stop now while the second one ends before the first: no error is left that nobody handles", async () => {
    await add("a", ["a"]);
    await add("b", ["b"]);
    const unhandled: unknown[] = [];
    const seen = (e: unknown) => void unhandled.push(e);
    const others = process.listeners("unhandledRejection");
    process.removeAllListeners("unhandledRejection").on("unhandledRejection", seen);
    try {
      await start(
        executor(async ({ signal, session, task }) => {
          if (atOnce === 2) setTimeout(() => void stopNow(session.id), 5);
          await until(signal);
          if (task.title === "a") await beat(150);
          return { outcome: "killed" };
        }),
      );
      await beat();
    } finally {
      process.removeListener("unhandledRejection", seen);
      for (const l of others) process.on("unhandledRejection", l);
    }
    expect(unhandled).toEqual([]);
  });

  it("two together leave the money kept for reviews", async () => {
    await add("a", ["a"]);
    await add("b", ["b"]);
    let left = 0;
    await start(
      executor(async ({ task, budget }) => {
        const [id, cap] = [`run-${task.title}`, budget.workRemainingUsdMicro()];
        const spends = async () => {
          for (;;) {
            budget.precheck(id, cap, 50_000, "work");
            await beat(2);
            budget.record(id, 50_000);
          }
        };
        await expect(spends()).rejects.toThrow("budget would be exceeded");
        left = budget.remainingUsdMicro();
        return undefined;
      }),
      {},
      1_000_000,
    );
    expect(left).toBeGreaterThanOrEqual(150_000);
  });

  it.each([false, true])(
    "finished work that waits for the other's review is not paid for again after a stop (claims given back: %s)",
    async (released) => {
      await add("a", ["a"], { risk_tier: 1 });
      await add("b", ["b"], { risk_tier: 1 });
      if (released)
        kill = new KillSwitch(undefined, async (_s, reason) => {
          for (const t of await store.task.claimedBy(w.agent))
            await store.task.releaseClaim(t.id, w.agent, reason, t.claimed_device ?? null);
        });
      let [sid, stopped] = ["", false];
      const critic = {
        reviewTask: async ({ task }: { task: TaskRow }) => {
          log.push(`?${task.title}`);
          await beat(120);
          if (stopped) return accepts(task);
          stopped = true;
          await stopNow(sid);
          throw new Error("stopped");
        },
      } as unknown as CriticPort;
      const ex = Object.assign(
        executor(async ({ task, session }) => {
          sid = session.id;
          const run = await store.run.insert({
            ...{ session_id: sid, task_id: task.id, specialist: "coder", outcome: "completed" },
            ...{ model: "m", provider: "p", effort: "low" },
          } as never);
          if (task.title === "b") await beat(40);
          return { costUsdMicro: 300_000, runId: run.id, worktree: process.cwd() };
        }),
        { prepareReview: async () => ({ worktree: process.cwd() }) },
      );
      await start(ex, { critic });
      expect(log.filter((l) => l.startsWith("+")).sort()).toEqual(["+~a", "+~b"]);
      log = [];
      await start(ex, { critic });
      expect(log.filter((l) => l.startsWith("+"))).toEqual([]);
      const rows = await store.task.forProject(w.project, {}, { limit: 9 });
      expect(rows.map((t) => t.status)).toEqual(["done", "done"]);
    },
  );

  it("a step the other one books while the plan is written does not end the session", async () => {
    await add("a", ["a"]);
    const b = await add("b", ["b"]);
    await add("c", ["c"], { depends_on: [b.id] });
    const real = store.session.setPlan.bind(store.session);
    let met = 0;
    store.session.setPlan = async (...x) => {
      const busy = await store.task.forProject(w.project, { status: ["in_progress"] }, {});
      if (busy.length && met++ < 2) await store.session.recordSpend(x[0], 1, 1);
      return real(...x);
    };
    const r = await start(
      executor(async ({ task }) => {
        if (task.title === "a") await beat(100);
        return undefined;
      }),
    );
    expect(met).toBeGreaterThan(0);
    expect([r.status, r.completed.length]).toEqual(["completed", 3]);
  });

  it("a finished run holds no money while the other one is reviewed", async () => {
    await add("a", ["a"], { risk_tier: 1 });
    await add("b", ["b"], { risk_tier: 1 });
    const may: string[] = [];
    const critic = {
      reviewTask: async (r: { task: TaskRow; budget: SessionBudget }) => {
        await beat(60);
        r.budget.precheck(`critic-${r.task.title}`, 5_000_000, 100_000, "review");
        may.push(r.task.title);
        return accepts(r.task);
      },
    } as unknown as CriticPort;
    await start(
      executor(async ({ task, budget }) => {
        const id = `run-${task.title}`;
        if (task.title === "b") {
          await beat(20);
          budget.precheck(id, 1_000_000, 100_000, "work");
          budget.record(id, 10_000);
          // The Agent SDK's run is checked once more after its last message.
          budget.precheck(id, 1_000_000, 100_000, "work");
        }
        return { runId: id };
      }),
      { critic },
      290_000,
    );
    expect(may.sort()).toEqual(["a", "b"]);
  });

  it("a second try is promised only where it comes in this session", async () => {
    await add("a", ["a"]);
    await add("b", ["b"]);
    await start(
      executor(async ({ task, beside, budget }) => {
        if (task.title !== "b" || !beside) return undefined;
        budget.record("rb", 850_000);
        await beat(60);
        return { runId: "rb", costUsdMicro: 850_000, clash: ["index.html"] };
      }),
      {},
      1_000_000,
    );
    expect(log.filter((l) => l.startsWith("+") && l.endsWith("b"))).toHaveLength(1);
    const clash = events.find((e) => e.type === "task.clash");
    expect(clash?.p.text).toContain("it is done once more at the next Start.");
    for (const t of await store.task.forProject(w.project, { status: ["ready"] }, {}))
      await store.task.transition(t.id, t.version, "cancelled", "over", { humanId: w.human });
    await add("c", ["c"]);
    await add("d", ["d"]);
    await start(
      executor(async ({ task }) => {
        if (task.title === "c") return { outcome: "budget_exceeded" };
        await beat(80);
        return { outcome: "failed", errorCode: "provider_error", summary: "No answer." };
      }),
    );
    const retry = events.find((e) => e.type === "task.retrying");
    expect(retry?.p.text).toBe('No answer. "d" is tried again at the next Start.');
  });
});

describe("two runs share one limit (ADR 0136)", () => {
  const pricing = {
    estimate: (i: number, o: number) => i * 5 + o * 25,
    cost: (u: { input_tokens: number; output_tokens: number }) =>
      u.input_tokens * 5 + u.output_tokens * 25,
  };
  const go = async (cap: number) => {
    const h = harness();
    const b = budget("sess-1", cap, h.clock);
    b.shareCap(2);
    const one = (id: string) => {
      let n = 0;
      const provider = new ScriptedProvider([], h.clock);
      Object.assign(provider, {
        stream: async function* (req: { model: string }) {
          const last = ++n === 6;
          yield { type: "message_start", model: req.model };
          await new Promise((r) => setTimeout(r, 5));
          yield { type: "text_delta", text: last ? "Done." : "Working." };
          if (!last) {
            yield { type: "tool_use_start", id: `${id}${n}`, name: "write_file" };
            yield { type: "tool_use_delta", id: `${id}${n}`, partial_json: '{"text":"x"}' };
            yield { type: "tool_use_end", id: `${id}${n}`, input: { text: "x" } };
          }
          const usage = { input_tokens: 2000, output_tokens: 300 };
          const cache = { cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
          const stop_reason = last ? "end_turn" : "tool_use";
          yield { type: "message_end", stop_reason, usage: { ...usage, ...cache } };
        },
      });
      const tools = new ToolRegistry();
      tools.register({ ...echoTool, name: "write_file" } as never);
      return new LoopAgentDriver({ hooks: h.hooks, kill: h.kill, clock: h.clock }).run({
        token: issue(h, {
          ...{ runId: id, budgetUsdMicro: b.workRemainingUsdMicro() },
          allowedTools: ["write_file"],
        }),
        ...{ budget: b, provider, model: "fake-haiku", billingSourceId: "bs", system: "t" },
        messages: [{ role: "user", content: "do" }],
        ...{ tools, pricing: pricing as never, timeoutMs: 60_000, maxTokensPerCall: 4096 },
        wrapUp: "WRAP",
      });
    };
    const r = await Promise.all([one("a"), one("b")]);
    return { outcomes: r.map((x) => x.outcome), noNewWork: b.noNewWork };
  };
  it.each([500_000, 800_000, 1_000_000, 2_000_000])(
    "a budget of %i that is enough for both one after the other is enough for both at once",
    async (cap) => {
      const r = await go(cap);
      expect(r.outcomes).toEqual(["completed", "completed"]);
      if (cap > 500_000) expect(r.noNewWork).toBe(false);
    },
  );
});
