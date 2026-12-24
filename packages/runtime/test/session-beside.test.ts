import { SimulatedClock } from "@forerunner/platform";
import { openStore, type StateStore, type TaskRow } from "@forerunner/state";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { describeEvent } from "../src/daemon/views.ts";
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
});
