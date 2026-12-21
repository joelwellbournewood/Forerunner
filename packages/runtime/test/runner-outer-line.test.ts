import { SimulatedClock } from "@forerunner/platform";
import { openStore, type StateStore } from "@forerunner/state";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { OuterLine } from "../src/enforcement/budget.ts";
import { KillSwitch } from "../src/enforcement/killswitch.ts";
import { TokenIssuer } from "../src/enforcement/token.ts";
import { sessionEnded } from "../src/notifications/producers.ts";
import {
  type SessionResult,
  SessionRunner,
  type SessionRunnerDeps,
  StaticPlanner,
  type TaskExecutor,
} from "../src/session/runner.ts";

/**
 * R0-16 (U-116, spec I.5): past 80% of this month's cap, the project's budget or the
 * subscription's share the session finishes the task that runs and starts no new one. Before,
 * the caps checker's `finish_current` reached only the loop's warning, and the runner, which read
 * only the session's own line (`budget.noNewWork`), took the next task. Here the runner meets the
 * line both ways it is told: a run's model call noted it on the session budget (as
 * `EnforcementHooks.beforeModelCall` does; the subscription's share is known only so), and the
 * task boundary's fresh read of the month and the project (`deps.outerLine`, compose's
 * `outerLineOf`), which also lets a raised cap start the next task.
 */
interface World {
  store: StateStore;
  clock: SimulatedClock;
  human: string;
  alice: string;
  project: string;
}

async function world(): Promise<World> {
  const clock = new SimulatedClock("2026-03-02T07:00:00Z");
  const store = await openStore({ url: "sqlite::memory:", clock });
  const human = (
    await store.human.insert({
      name: "J",
      email: "j@example.test",
      timezone: "Europe/Zurich",
      notify_prefs: {},
      default_autonomy: 2,
      monthly_cap_usd_micro: 150_000_000,
      locale: "en",
    })
  ).id;
  const alice = (
    await store.agent.insert({
      name: "Alice",
      owner_human_id: human,
      model_config: {},
      memory_location: "local",
      status: "active",
      kind: "principal",
    })
  ).id;
  const project = (
    await store.project.insert({
      name: "Sample",
      goal: "Ship a sample service",
      repos: [],
      stage: "build",
      status: "active",
      budget_usd_micro: 50_000_000,
      autonomy_level: 2,
      summary_cache: {},
      data_assets: [],
      settings: { members: [alice] },
      small_project_mode: false,
      active: true,
    })
  ).id;
  return { store, clock, human, alice, project };
}

const grant = { allowedTools: ["echo"], allowedPaths: [], allowedDomains: [], grantedSecrets: [] };

/** Runs each task to done and records its title; `during` acts while the named task runs. */
function executor(
  ran: string[],
  during?: Record<string, (b: { noteOuterLine(l: OuterLine): void }) => void>,
): TaskExecutor {
  return {
    async execute(ctx) {
      ran.push(ctx.task.title);
      during?.[ctx.task.title]?.(ctx.budget);
      return { outcome: "done", summary: "done", costUsdMicro: 0, checksPassed: true };
    },
  };
}

function runner(w: World, over: Partial<SessionRunnerDeps>): SessionRunner {
  return new SessionRunner({
    store: w.store,
    clock: w.clock,
    tokens: new TokenIssuer({ now: () => w.clock.now() }),
    kill: new KillSwitch(),
    planner: new StaticPlanner(),
    chfPerUsd: () => 0.8,
    ...over,
  } as SessionRunnerDeps);
}

async function threeTasks(w: World): Promise<void> {
  for (const [title, priority] of [
    ["First", 9],
    ["Second", 5],
    ["Third", 1],
  ] as const)
    await w.store.task.insert({
      project_id: w.project,
      title,
      outcome: `${title} is done`,
      acceptance_criteria: ["done"],
      risk_tier: 0,
      status: "ready",
      priority,
      reason: "seed",
    });
}

async function start(
  w: World,
  r: SessionRunner,
  events: { type: string; payload: Record<string, unknown> }[],
) {
  const res = await r.start({
    agentId: w.alice,
    projectId: w.project,
    trigger: "manual",
    budgetCapUsdMicro: 5_000_000,
    grant,
    onEvent: (type, payload) => events.push({ type, payload }),
  });
  await w.clock.advance(60_000);
  return res;
}

/**
 * The session end's notification, built from the result as compose builds its facts. Review of
 * fix/s4-eighty (must-fix 2): the line's sentence is what the person does next, so it reaches
 * them whole; the body's 140 characters cut it at "raise its…" before.
 */
function endNote(w: World, res: SessionResult) {
  return sessionEnded(w.human, {
    sessionId: res.sessionId,
    status: res.status,
    stopReason: res.stopReason,
    ...(res.stopCapChfMicro !== undefined ? { stopCapChfMicro: res.stopCapChfMicro } : {}),
    summary: res.summary,
    news: res.news,
    spentUsdMicro: res.spentUsdMicro,
    ...(res.spentChfMicro !== undefined ? { spentChfMicro: res.spentChfMicro } : {}),
    completed: res.completed,
    needsHuman: res.needsHuman,
    failed: res.failed,
    retried: res.retried,
    inReview: res.inReview,
    skipped: res.skipped,
    projectId: w.project,
    projectName: "Sample",
  });
}

describe("R0-16 (U-116): the session runner at an outer limit's 80% line", () => {
  let w: World;
  beforeEach(async () => {
    w = await world();
    await threeTasks(w);
  });
  afterEach(() => w.store.close());

  it("a line a run's call noted (the subscription's share): the task finishes, no new one starts, the log, the result, the Update and the notification say why and what to do", async () => {
    const ran: string[] = [];
    const events: { type: string; payload: Record<string, unknown> }[] = [];
    const res = await start(
      w,
      runner(w, {
        executor: executor(ran, {
          First: (b) => b.noteOuterLine({ level: "plan", capUsdMicro: 1, spentUsdMicro: 0.85 }),
        }),
      }),
      events,
    );
    expect(ran).toEqual(["First"]);
    expect(res.status).toBe("completed");
    expect(res.stopReason).toBe("budget_plan_line");
    expect(res.skipped).toHaveLength(2);
    // Review of fix/s4-eighty (must-fix 2): nothing goes on by itself past the subscription's
    // line. The tasks it skipped are plain ready rows (no card, no wake), and the next session
    // has no note of the share until a call of its own meets it. So the words say what the
    // person does, never "it goes on once ...", the 100% stop's words for a paused card that
    // does wait for the reset. The share is the month's, against the subscription's allowance
    // (Settings -> Claude subscription allowance), so a reset of Claude's own usage limit does
    // not lift it: the allowance or next month does.
    const way = "press Start next month, or raise its allowance first";
    const said = events.filter((e) => e.type === "session.budget_line");
    expect(said).toHaveLength(1);
    expect(said[0]?.payload.text).toBe(
      `"Second" and "Third" did not start: no new task starts past 80% of your Claude subscription's share; ${way}.`,
    );
    const sentence = `No new task started past 80% of your Claude subscription's share: ${way}.`;
    expect(res.summary).toContain(sentence);
    expect(res.summary).toContain('"Second" and "Third" did not start.');
    expect(res.summary).not.toMatch(/ready to continue|goes on/);
    // The Inbox's Update says the same sentence, whole: the one line keeps at most 120
    // characters of what it adds after the gist (result.ts sessionUpdateLine), and a way out cut
    // at "wait for next…" would hide what to do.
    const updates = (await w.store.message.inbox({ humanId: w.human })).map((m) => m.body);
    expect(updates.join(" | ")).toContain(sentence);
    expect(updates.join(" | ")).not.toMatch(/…/);
    expect(updates.join(" | ")).not.toMatch(/goes on/);
    // The session's end notification carries the same sentence, whole.
    const note = endNote(w, res);
    expect(note.kind).toBe("session_ended");
    expect(note.title).toBe('Sample: did 1 task: "First"');
    expect(note.body).toContain(sentence);
    expect(note.body.length).toBeLessThanOrEqual(140);
    expect(`${note.title} ${note.body}`).not.toMatch(/goes on|…/);
    for (const title of ["Second", "Third"]) {
      const t = (await w.store.task.list({ project_id: w.project } as never)).find(
        (x) => x.title === title,
      );
      expect(t?.status, title).toBe("ready");
    }
  });

  it("after a subscription's line the next Start runs one task before its calls meet the line again: the share is read only in a run's calls", async () => {
    // The first session stops at the share's line after "First".
    const first = await start(
      w,
      runner(w, {
        executor: executor([], {
          First: (b) => b.noteOuterLine({ level: "plan", capUsdMicro: 1, spentUsdMicro: 0.85 }),
        }),
      }),
      [],
    );
    expect(first.stopReason).toBe("budget_plan_line");
    // A Start before the allowance is raised or the month turns: the new session has no note of the share and the boundary
    // reads only the month and the project, so "Second" starts; its call meets the line again,
    // and "Third" waits. Nothing started by itself in between.
    const ran: string[] = [];
    const again = await start(
      w,
      runner(w, {
        executor: executor(ran, {
          Second: (b) => b.noteOuterLine({ level: "plan", capUsdMicro: 1, spentUsdMicro: 0.86 }),
        }),
        outerLine: async () => null,
      }),
      [],
    );
    expect(ran).toEqual(["Second"]);
    expect(again.stopReason).toBe("budget_plan_line");
    expect(again.summary).toContain('"Third" did not start.');
  });

  it("the boundary's fresh read of the month: the next task waits once its line is passed, with the cap's amount", async () => {
    const ran: string[] = [];
    const events: { type: string; payload: Record<string, unknown> }[] = [];
    const line: OuterLine = { level: "month", capUsdMicro: 1_250_000, spentUsdMicro: 1_010_000 };
    const res = await start(
      w,
      runner(w, {
        executor: executor(ran),
        // Under the line until "First" has run, past it after.
        outerLine: async () => (ran.includes("First") ? line : null),
      }),
      events,
    );
    expect(ran).toEqual(["First"]);
    expect(res.stopReason).toBe("budget_month_line");
    expect(res.status).toBe("completed");
    expect(
      events.filter((e) => e.type === "session.budget_line").map((e) => e.payload.text),
    ).toEqual([
      '"Second" and "Third" did not start: no new task starts past 80% of this month\'s cap of CHF 1.00; raise it in Settings, or wait for next month.',
    ]);
    const sentence =
      "No new task started past 80% of this month's cap of CHF 1.00: raise it in Settings, or wait for next month.";
    expect(res.summary).toContain(sentence);
    // The end notification says it whole (before: cut at "wait for next…").
    const note = endNote(w, res);
    expect(note.body).toContain(sentence);
    expect(note.body.length).toBeLessThanOrEqual(140);
    expect(`${note.title} ${note.body}`).not.toMatch(/…/);
  });

  it("a project already past its line at Start: no task starts, and the session says so once, naming them", async () => {
    const ran: string[] = [];
    const events: { type: string; payload: Record<string, unknown> }[] = [];
    const line: OuterLine = { level: "project", capUsdMicro: 1_250_000, spentUsdMicro: 1_100_000 };
    const res = await start(
      w,
      runner(w, { executor: executor(ran), outerLine: async () => line }),
      events,
    );
    expect(ran).toEqual([]);
    expect(res.status).toBe("completed");
    expect(res.stopReason).toBe("budget_project_line");
    expect(res.skipped).toHaveLength(3);
    expect(
      events.filter((e) => e.type === "session.budget_line").map((e) => e.payload.text),
    ).toEqual([
      '"First", "Second" and "Third" did not start: no new task starts past 80% of the project\'s budget of CHF 1.00; raise it in Settings.',
    ]);
    const sentence =
      "No new task started past 80% of the project's budget of CHF 1.00: raise it in Settings.";
    expect(res.summary).toContain(sentence);
    expect(res.summary).not.toMatch(/ready to continue/);
    // Nothing ran: the end notification still says the sentence whole, never as a title cut at
    // 60 characters.
    const note = endNote(w, res);
    expect(note.body).toContain(sentence);
    expect(note.title.length).toBeLessThanOrEqual(60);
    expect(`${note.title} ${note.body}`).not.toMatch(/…/);
  });

  it("a cap raised while the task ran: the boundary reads it under its line, and the next task starts", async () => {
    const ran: string[] = [];
    const events: { type: string; payload: Record<string, unknown> }[] = [];
    const res = await start(
      w,
      runner(w, {
        executor: executor(ran, {
          // A call of the first run found the month past its line...
          First: (b) =>
            b.noteOuterLine({ level: "month", capUsdMicro: 1_250_000, spentUsdMicro: 1_010_000 }),
        }),
        // ...and the person raised the cap before the boundary.
        outerLine: async () => null,
      }),
      events,
    );
    expect(ran).toEqual(["First", "Second", "Third"]);
    expect(res.stopReason).toBe("completed");
    expect(events.some((e) => e.type === "session.budget_line")).toBe(false);
  });

  it("a boundary read that fails keeps what a call found and logs it; with nothing found the session goes on", async () => {
    const ran: string[] = [];
    const res = await start(
      w,
      runner(w, {
        executor: executor(ran),
        outerLine: async () => {
          throw new Error("store unavailable");
        },
      }),
      [],
    );
    expect(ran).toEqual(["First", "Second", "Third"]);
    expect(res.stopReason).toBe("completed");
  });
});
