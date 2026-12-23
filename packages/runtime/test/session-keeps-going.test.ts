import { reviewSession } from "@forerunner/critic";
import { Logger, type LogRecord, SimulatedClock } from "@forerunner/platform";
import { openStore, type StateStore, type TaskRow } from "@forerunner/state";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { describeEvent } from "../src/daemon/views.ts";
import { KillSwitch } from "../src/enforcement/killswitch.ts";
import { TokenIssuer } from "../src/enforcement/token.ts";
import type { CriticPort, TaskReviewOutcome } from "../src/loop/ports.ts";
import { CREDENTIAL_WAIT_REASON } from "../src/session/credential-wait.ts";
import {
  SessionRunner,
  type SessionRunnerDeps,
  StaticPlanner,
  type TaskExecutionResult,
  type TaskExecutor,
} from "../src/session/runner.ts";
import { STOP_NOW_REASON } from "../src/session/stop-words.ts";
import { sessionPausePorts } from "../src/wiring/session-ports.ts";
import { seedWorld } from "./context-helpers.ts";

/**
 * How a session behaves (core-experience design §4; ADR 0102). Before, a session planned once
 * from the tasks ready when it started and ran that fixed list: a 7-task chain took 7 Starts,
 * a task the critic sent back waited for the next Start, a person's Stop read as an error and
 * "kill switch", a model error was reported as the model's first remark, the notes left for
 * the session were used up by a session that ran nothing, and the result was a paragraph that
 * listed tasks just done as "(ready)" with six zero counts.
 */
const grant = { allowedTools: ["echo"], allowedPaths: [], allowedDomains: [], grantedSecrets: [] };

interface World {
  store: StateStore;
  clock: SimulatedClock;
  human: string;
  agent: string;
  project: string;
}

describe("a session keeps going until nothing it can run is left (design §4.2, §4.3)", () => {
  let w: World;
  let ran: string[];
  const add = (title: string, over: Record<string, unknown> = {}) =>
    w.store.task.insert({
      project_id: w.project,
      title,
      outcome: `${title} done`,
      acceptance_criteria: ["works"],
      risk_tier: 0,
      status: "ready",
      priority: 5,
      est_cost_usd_micro: 100_000,
      reason: "seed",
      ...over,
    });
  const doneExecutor: TaskExecutor = {
    async execute({ task }) {
      ran.push(task.title);
      return { outcome: "done", summary: "did it", costUsdMicro: 0, checksPassed: true };
    },
  };
  const runner = (over: Partial<SessionRunnerDeps> = {}) =>
    new SessionRunner({
      store: w.store,
      clock: w.clock,
      tokens: new TokenIssuer({ now: () => w.clock.now() }),
      kill: new KillSwitch(),
      planner: new StaticPlanner(),
      executor: doneExecutor,
      ...over,
    });
  const start = (r: SessionRunner, onEvent?: (t: string, p: Record<string, unknown>) => void) =>
    r.start({
      agentId: w.agent,
      projectId: w.project,
      trigger: "manual",
      budgetCapUsdMicro: 5_000_000,
      grant,
      ...(onEvent ? { onEvent } : {}),
    });

  beforeEach(async () => {
    const clock = new SimulatedClock("2026-11-01T09:00:00Z");
    const store = await openStore({ url: "sqlite::memory:", clock });
    const seeded = await seedWorld(store, {}, { session: false });
    w = { store, clock, ...seeded };
    ran = [];
  });
  afterEach(async () => {
    await w.store.close();
  });

  it("one Start runs a whole chain: each task that becomes ready is taken in the same session", async () => {
    const a = await add("Create index.html");
    const b = await add("Add script.js", { depends_on: [a.id] });
    const c = await add("Style the page", { depends_on: [b.id] });
    await add("Write the README", { depends_on: [c.id], priority: 1 });
    const r = await start(runner());
    expect(ran).toEqual([
      "Create index.html",
      "Add script.js",
      "Style the page",
      "Write the README",
    ]);
    expect(r.status).toBe("completed");
    expect(r.completed).toHaveLength(4);
    expect(await w.store.session.forProject(w.project)).toHaveLength(1);
    // The plan on the row grew with what the session took, with the reason.
    const row = await w.store.session.mustGet(r.sessionId);
    expect((row.plan as { items: unknown[] }).items).toHaveLength(4);
    // The result: at most three lines, names not ids, dollars, no "(ready)", no zero counts.
    const lines = r.summary.split("\n");
    expect(lines.length).toBeLessThanOrEqual(3);
    // w8-carried-tail (W8d-left-20): the stand-in's calls cost nothing, and a session that spent
    // nothing names no money (before, "Nothing left. $0.00.").
    expect(r.summary).toBe(
      'Did 4 tasks: "Create index.html", "Add script.js", "Style the page" and 1 more.\nNothing left.',
    );
    expect(r.summary).not.toContain("(ready)");
    expect(r.summary).not.toMatch(/: 0\b/);
    expect(r.summary).not.toContain("$");
  });

  it("a task the critic sends back is tried again in the same session, and the rework is accepted", async () => {
    const t = await add("Style the page", { risk_tier: 1 });
    let reviews = 0;
    const critic: CriticPort = {
      async reviewTask(req) {
        reviews++;
        const task = await w.store.task.mustGet(req.task.id);
        if (reviews === 1) {
          // What the critic's follow-up does for "revise": back to ready, one attempt more.
          const f = await w.store.task.transition(
            task.id,
            task.version,
            "failed",
            "critic revise",
            {
              agentId: w.agent,
            },
          );
          const back = await w.store.task.transition(
            f.id,
            f.version,
            "ready",
            "retry after critic revise",
            { agentId: w.agent },
          );
          return outcomeOf(back, "revise", reviews);
        }
        const done = await w.store.task.transition(task.id, task.version, "done", "accepted", {
          agentId: w.agent,
        });
        return outcomeOf(done, "accepted", reviews);
      },
      async reviewSession() {
        throw new Error("not under test");
      },
    };
    const r = await start(runner({ critic }));
    expect(ran).toEqual(["Style the page", "Style the page"]);
    expect(r.retried).toEqual([t.id]);
    expect(r.completed).toEqual([t.id]);
    expect((await w.store.task.mustGet(t.id)).status).toBe("done");
    expect(await w.store.session.forProject(w.project)).toHaveLength(1);
  });

  it("Stop now: the task goes back to ready with 'Stopped by you', and no error line", async () => {
    const t = await add("Create the page skeleton");
    const kill = new KillSwitch();
    const executor: TaskExecutor = {
      execute({ signal, session }) {
        ran.push("started");
        return new Promise<TaskExecutionResult>((resolve) => {
          signal.addEventListener("abort", () =>
            resolve({ outcome: "killed", summary: "stopped", costUsdMicro: 0 }),
          );
          // As the session page's Stop now asks for it (`POST /sessions/:id/stop`).
          void kill.stop({ sessionId: session.id }, STOP_NOW_REASON, { freeze: false, by: "you" });
        });
      },
    };
    const events: string[] = [];
    const lines: Record<string, unknown>[] = [];
    const r = await start(runner({ kill, executor }), (type, p) => {
      events.push(type);
      if (type === "session.stopped") lines.push(p);
    });
    expect(r.stopReason).toBe("you");
    const task = await w.store.task.mustGet(t.id);
    expect(task.status).toBe("ready");
    expect(task.reason).toBe("Stopped by you");
    expect(events).not.toContain("session.error");
    expect(lines[0]?.text).toBe(
      'Stopped by you during "Create the page skeleton". It is ready again.',
    );
    // W8d-left-20: nothing spent, no money named (before, "... ready to continue. $0.00.").
    expect(r.summary.split("\n").at(-1)).toBe(
      'Stopped by you. "Create the page skeleton" is ready to continue.',
    );
    const row = await w.store.session.mustGet(r.sessionId);
    expect((row.handoff as { stop_reason?: string }).stop_reason).toBe("you");
    // The kill switch is not frozen by a session's Stop now: the next Start works.
    expect(kill.isFrozen({ agentId: w.agent })).toBe(false);
    // A session the person stopped before anything finished: their own click is not news, so
    // the Inbox gets no Update echoing it (design §3.8, §5.11); the session page says it.
    expect(await w.store.message.inbox({ humanId: w.human })).toEqual([]);
  });

  it("a transient error is tried again once at once; a lasting one fails with the error in words", async () => {
    const t = await add("Create the page skeleton");
    let calls = 0;
    const flaky: TaskExecutor = {
      async execute() {
        calls++;
        if (calls === 1)
          return {
            outcome: "failed",
            summary: "Claude did not answer (model call failed).",
            costUsdMicro: 0,
            errorCode: "provider_error",
          };
        return { outcome: "done", summary: "ok", costUsdMicro: 0, checksPassed: true };
      },
    };
    const r = await start(runner({ executor: flaky }));
    expect(calls).toBe(2);
    expect(r.completed).toEqual([t.id]);
    expect((await w.store.task.mustGet(t.id)).attempt).toBe(0);

    const u = await add("Add script.js");
    calls = 0;
    const broken: TaskExecutor = {
      async execute() {
        calls++;
        return {
          outcome: "failed",
          summary: "Claude did not answer (model call failed).",
          costUsdMicro: 0,
          errorCode: "provider_error",
        };
      },
    };
    const r2 = await start(runner({ executor: broken }));
    expect(calls).toBe(2);
    expect(r2.failed).toEqual([u.id]);
    const row = await w.store.task.mustGet(u.id);
    expect(row.status).toBe("failed");
    expect(row.reason).toBe("Claude did not answer (model call failed).");
    // A name keeps its capital ("Claude", not "claude"); a plain word after the colon does not.
    expect(r2.summary.split("\n")[0]).toBe(
      '"Add script.js" failed: Claude did not answer (model call failed).',
    );
  });

  it("a run that ends on an error nobody planned for fails its task, and the log names the task and the cause", async () => {
    const t = await add("Create the page skeleton");
    const lines: LogRecord[] = [];
    const off = Logger.addSink((r) => lines.push(r));
    try {
      const r = await start(
        runner({
          executor: {
            async execute() {
              throw new Error("cannot lock ref 'refs/heads/fr/page'");
            },
          },
        }),
      );
      expect(r.failed).toEqual([t.id]);
    } finally {
      off();
    }
    expect(lines.filter((l) => l.level === "warn" && l.data?.taskId === t.id)).toMatchObject([
      { data: { code: "internal", error: "cannot lock ref 'refs/heads/fr/page'" } },
    ]);
  });

  it("nothing runnable: nothing is consumed, reviewed or graded, and the result says why", async () => {
    const failedDep = await add("Import the data", { status: "failed" });
    await add("Build the report", { depends_on: [failedDep.id] });
    const note = await w.store.queue.enqueue({
      project_id: w.project,
      human_id: w.human,
      kind: "note",
      text: "Use plain HTML",
      priority: 1,
    });
    let reviewed = 0;
    const critic: CriticPort = {
      async reviewTask() {
        throw new Error("no task runs");
      },
      async reviewSession() {
        reviewed++;
        throw new Error("a session that ran nothing is not reviewed");
      },
    };
    const r = await start(runner({ critic }));
    expect(ran).toEqual([]);
    expect(r.stopReason).toBe("nothing_runnable");
    expect(reviewed).toBe(0);
    expect((await w.store.queue.mustGet(note.id)).status).toBe("queued");
    expect(r.summary.split("\n")[0]).toBe(
      'Nothing could run: "Build the report" waits on "Import the data", which failed.',
    );
    // No Update for a session that ran nothing.
    const updates = await w.store.message.inbox({ humanId: w.human });
    expect(updates).toEqual([]);
  });

  it("notes are used up only by work that finished: a stopped session leaves them for the next", async () => {
    const t = await add("Create the page skeleton");
    const note = await w.store.queue.enqueue({
      project_id: w.project,
      human_id: w.human,
      kind: "note",
      text: "The greeting says good evening after 6 pm",
      priority: 1,
    });
    const kill = new KillSwitch();
    const briefs: string[] = [];
    const stopping: TaskExecutor = {
      execute({ signal, notes, session }) {
        briefs.push((notes ?? []).map((n) => n.text).join("|"));
        return new Promise<TaskExecutionResult>((resolve) => {
          signal.addEventListener("abort", () =>
            resolve({ outcome: "killed", summary: "stopped", costUsdMicro: 0 }),
          );
          // As the session page's Stop now asks for it (`POST /sessions/:id/stop`).
          void kill.stop({ sessionId: session.id }, STOP_NOW_REASON, { freeze: false, by: "you" });
        });
      },
    };
    await start(runner({ kill, executor: stopping }));
    expect((await w.store.queue.mustGet(note.id)).status).toBe("queued");
    // The next session gives the note again, and uses it up once the task is done.
    const giving: TaskExecutor = {
      async execute({ notes }) {
        briefs.push((notes ?? []).map((n) => n.text).join("|"));
        return { outcome: "done", summary: "ok", costUsdMicro: 0, checksPassed: true };
      },
    };
    const r = await start(runner({ executor: giving }));
    expect(r.completed).toEqual([t.id]);
    expect(briefs).toEqual([
      "The greeting says good evening after 6 pm",
      "The greeting says good evening after 6 pm",
    ]);
    expect((await w.store.queue.mustGet(note.id)).status).toBe("consumed");
  });

  it("live: each model call and tool result moves the session's steps and spend and logs a step line while the task runs (design §4.14)", async () => {
    await add("Create index.html");
    let midRun: { steps: number; spent: number; lines: string[] } | null = null;
    const executor: TaskExecutor = {
      async execute({ session, onStep }) {
        onStep?.({ kind: "model", costUsdMicro: 1_200 });
        onStep?.({ kind: "tool", name: "list_dir", input: { path: "." }, isError: false });
        onStep?.({ kind: "tool", name: "read_file", input: { path: "README.md" }, isError: false });
        onStep?.({ kind: "model", costUsdMicro: 800 });
        onStep?.({
          kind: "tool",
          name: "write_file",
          input: { path: "index.html" },
          isError: false,
        });
        onStep?.({
          kind: "tool",
          name: "run_command",
          input: { command: "node --check script.js" },
          isError: true,
        });
        // Read back while the task still runs, as the session page does.
        await new Promise((r) => setTimeout(r, 20));
        const row = await w.store.session.mustGet(session.id);
        const lines = (await w.store.event.list(session.id))
          .filter((e) => e.type === "task.step")
          .map((e) => String((e.payload as { text?: string }).text));
        midRun = { steps: row.steps, spent: row.spent_usd_micro, lines };
        return { outcome: "done", summary: "ok", costUsdMicro: 2_000, checksPassed: true };
      },
    };
    await start(runner({ executor }));
    expect(midRun).toEqual({
      steps: 6,
      spent: 2_000,
      lines: [
        "looked at the folder",
        "read README.md",
        "wrote index.html",
        "ran node --check script.js: failed",
      ],
    });
  });

  it("Stop after this task: the task in flight finishes, no other starts, nothing is an error (design §4.9)", async () => {
    const a = await add("Create index.html", { priority: 9 });
    const b = await add("Write the README", { priority: 1 });
    const kill = new KillSwitch();
    const executor: TaskExecutor = {
      async execute({ task, session }) {
        ran.push(task.title);
        // What POST /sessions/:id/pause does while the task runs (the pause port).
        await sessionPausePorts({
          store: w.store,
          kill,
          agentId: w.agent,
          humanId: w.human,
        }).pauseSession?.(session.id, "stop after this task");
        return { outcome: "done", summary: "ok", costUsdMicro: 0, checksPassed: true };
      },
    };
    const events: string[] = [];
    const r = await start(runner({ kill, executor }), (type) => events.push(type));
    expect(ran).toEqual(["Create index.html"]);
    expect(r.completed).toEqual([a.id]);
    expect((await w.store.task.mustGet(b.id)).status).toBe("ready");
    expect(r.status).toBe("stopped");
    expect(events).not.toContain("session.error");
    expect(r.summary.split("\n").at(-1)).toMatch(
      /^Stopped after the task, as asked\. "Write the README" is ready to continue\./,
    );
    const row = await w.store.session.mustGet(r.sessionId);
    expect(row.status).toBe("stopped");
  });

  it("done means done: a milestone whose tasks are all done closes, and the project's stage reads done (design §4.13)", async () => {
    const milestone = await w.store.milestone.insert({
      project_id: w.project,
      name: "First version",
      status: "active",
      reason: "the plan",
      author_agent: w.agent,
    });
    const other = await w.store.milestone.insert({
      project_id: w.project,
      name: "Later",
      status: "planned",
      reason: "the plan",
      author_agent: w.agent,
    });
    const a = await add("Create index.html", { milestone_id: milestone.id });
    await add("Write the README", { milestone_id: milestone.id, depends_on: [a.id] });
    const later = await add("Add a share button", { milestone_id: other.id, status: "draft" });
    await start(runner());
    expect((await w.store.milestone.mustGet(milestone.id)).status).toBe("done");
    expect((await w.store.milestone.mustGet(other.id)).status).toBe("planned");
    // A draft is left: the project is not done yet.
    expect((await w.store.project.mustGet(w.project)).stage).toBe("build");
    await w.store.task.transition(later.id, later.version, "cancelled", "not needed", {
      agentId: w.agent,
    });
    const last = await add("Check the page", { milestone_id: other.id });
    const r = await start(runner());
    expect(r.completed).toEqual([last.id]);
    expect((await w.store.milestone.mustGet(other.id)).status).toBe("done");
    const project = await w.store.project.mustGet(w.project);
    expect(project.stage).toBe("done");
    expect((project.summary_cache as { stage?: string }).stage).toBe("done");
  });

  it("the Overview's last result is true now: a structured outcome and next steps from the tasks left", async () => {
    const blocker = await add("Import the data", {
      status: "failed",
      reason: "the file is missing",
    });
    await add("Build the report", { depends_on: [blocker.id] });
    const a = await add("Create index.html");
    const r = await start(runner());
    expect(r.completed).toEqual([a.id]);
    const cache = (await w.store.project.mustGet(w.project)).summary_cache as {
      last_session: { outcome: Record<string, unknown> };
      next_steps: string[];
    };
    expect(cache.last_session.outcome).toMatchObject({
      done: [{ id: a.id, title: "Create index.html" }],
      failed: [],
      needsYou: [],
      waiting: [{ title: "Build the report", waitsOn: ['"Import the data", which failed'] }],
      stopReason: "completed",
    });
    expect(cache.next_steps).toEqual(["Build the report"]);
    // One Update line in the Inbox, naming the project.
    const updates = await w.store.message.inbox({ humanId: w.human });
    expect(updates.map((m) => m.body)).toEqual(['P: did 1 task: "Create index.html".']);
  });

  // The leftovers of wave 7 (W5-20): the start line was written before the executor picked the
  // credential and the specialist, so a run handed to the web-reader read "The researcher
  // started …", and a task whose credential pick waited read "The coder started …" although
  // nothing ran, right before its wait line. Under "Wait" the session then ended there.
  it("the start line names who runs, when the run starts; a task whose credential pick waits gets none and the session goes on", async () => {
    await add("Write the changelog", { specialist: "coder", priority: 9 });
    await add("Compare hosting offers", { specialist: "researcher", priority: 5 });
    const exec: TaskExecutor = {
      async execute({ task, onStarted }) {
        ran.push(task.title);
        if (task.title === "Write the changelog")
          // Its first choice rests: the pick waits, no run starts.
          return {
            outcome: "usage_limit",
            summary:
              '"Write the changelog" waits until 15:00 (your subscription\'s limit) and starts by itself.',
            costUsdMicro: 0,
            credentialWait: {
              reason: "limit",
              sourceId: "sub",
              kind: "subscription",
              until: "2026-11-01T14:00:00.000Z",
            },
          };
        // Handed to a specialist that reaches the web: the executor says who runs.
        onStarted?.({ specialist: "web-reader" });
        return {
          outcome: "done",
          summary: "did it",
          costUsdMicro: 0,
          checksPassed: true,
          specialist: "web-reader",
        };
      },
    };
    const events: { type: string; payload: Record<string, unknown> }[] = [];
    const r = await start(runner({ executor: exec }), (type, payload) =>
      events.push({ type, payload }),
    );
    expect(ran).toEqual(["Write the changelog", "Compare hosting offers"]);
    expect(r.completed).toHaveLength(1);
    expect(r.stopReason).toBe("credential_wait");
    const started = events
      .filter((e) => e.type === "task.started")
      .map((e) => [e.payload.title, e.payload.specialist]);
    expect(started).toEqual([["Compare hosting offers", "web-reader"]]);
    // The waiting task's row reason is the credential wait's (its row alone says it waits).
    const tasks = await w.store.task.list({ project_id: w.project } as never, { limit: 10 });
    expect(tasks.find((t) => t.title === "Write the changelog")?.reason).toBe(
      CREDENTIAL_WAIT_REASON,
    );
  });

  // The leftovers of wave 7 (R-planunit): a stop at the share of the subscription stored the
  // share's cap (a fraction, 0..1, carried as the run's cap) converted as if it were USD in
  // `stopCapUsdMicro`, on the result and on the project's last session: wrong-unit state that
  // only the readers' care kept off the screen.
  it("a stop at the subscription's share keeps no dollar amount; a stop at the project's budget keeps its amount", async () => {
    const pausedAt =
      (source: "plan" | "project", capUsdMicro: number): TaskExecutor["execute"] =>
      async () => ({
        outcome: "paused",
        summary: "The run stopped at a limit.",
        costUsdMicro: 0,
        budgetStop: { capUsdMicro, spentUsdMicro: 0, source, specialist: "coder" },
        handoff: { stopped: "", leftToDo: [], stoppedBy: "budget" },
      });
    await add("Write the changelog");
    const plan = await start(runner({ executor: { execute: pausedAt("plan", 1) } }));
    expect(plan.stopReason).toBe("budget_plan");
    expect(plan.stopCapUsdMicro).toBeUndefined();
    const cache = async () =>
      (
        (await w.store.project.mustGet(w.project)).summary_cache as {
          last_session: { outcome: Record<string, unknown> };
        }
      ).last_session.outcome;
    expect((await cache()).stopCapUsdMicro).toBeUndefined();

    await add("Write the release notes");
    const project = await start(runner({ executor: { execute: pausedAt("project", 2_000_000) } }));
    expect(project.stopReason).toBe("budget_project");
    expect(project.stopCapUsdMicro).toBeGreaterThan(0);
    expect((await cache()).stopCapUsdMicro).toBe(project.stopCapUsdMicro);
  });
});

function outcomeOf(task: TaskRow, decision: TaskReviewOutcome["decision"], n: number) {
  return {
    reviewId: `review-${n}`,
    tier: 1 as const,
    verdict: decision === "accepted" ? ("accept" as const) : ("revise" as const),
    grade: decision === "accepted" ? 90 : 40,
    confidence: 0.9,
    summary: decision,
    findings: [],
    openFindings: 0,
    decision,
    attempt: task.attempt,
    costUsdMicro: 0,
    resolvedFindingIds: [],
    lessonProposals: [],
    quarantinedLessons: [],
    task,
  } as TaskReviewOutcome;
}

describe("l3-money-engine, run L3", () => {
  let w: World;
  beforeEach(async () => {
    const clock = new SimulatedClock("2026-11-15T09:00:00Z");
    const store = await openStore({ url: "sqlite::memory:", clock });
    const seeded = await seedWorld(store, {}, { session: false });
    w = { store, clock, ...seeded };
  });
  afterEach(async () => {
    await w.store.close();
  });

  it("L3-run-2: a task the critic sends back once is one planned task: the session review sets the work against the plan's figure the person saw, with no finding for the retry", async () => {
    // Live check 3: the Start dialog, the plan line and the start line said about $0.11; the
    // runner's re-plan added the retry's estimate to the plan's figure, and the session review
    // said "against an estimate of $0.21" with "Plan lists the same task twice".
    const t = await w.store.task.insert({
      project_id: w.project,
      title: "Write the Swiss pairing tool with tests",
      outcome: "the tool and its tests",
      acceptance_criteria: ["works"],
      risk_tier: 1,
      status: "ready",
      priority: 5,
      est_cost_usd_micro: 110_000,
      reason: "seed",
    });
    let reviews = 0;
    const critic: CriticPort = {
      async reviewTask(req) {
        reviews++;
        const task = await w.store.task.mustGet(req.task.id);
        if (reviews === 1) {
          const f = await w.store.task.transition(
            task.id,
            task.version,
            "failed",
            "critic revise",
            {
              agentId: w.agent,
            },
          );
          const back = await w.store.task.transition(
            f.id,
            f.version,
            "ready",
            "retry after critic revise",
            {
              agentId: w.agent,
            },
          );
          return outcomeOf(back, "revise", reviews);
        }
        const done = await w.store.task.transition(task.id, task.version, "done", "accepted", {
          agentId: w.agent,
        });
        return outcomeOf(done, "accepted", reviews);
      },
      // The real tier-0 session review (no model), as the composed critic runs it.
      async reviewSession(req) {
        const out = await reviewSession({
          store: w.store,
          sessionId: req.sessionId,
          criticAgentId: w.agent,
          clock: w.clock,
        });
        return {
          reviewId: out.reviewId ?? null,
          tier: 0,
          verdict: out.verdict,
          grade: out.grade,
          confidence: out.confidence,
          summary: out.summary,
          findings: out.findings.map((f) => ({
            severity: f.severity,
            description: f.description,
            requiredAction: f.requiredAction,
          })),
          costUsdMicro: 0,
        };
      },
    };
    const executor: TaskExecutor = {
      async execute() {
        return { outcome: "done", summary: "did it", costUsdMicro: 60_000, checksPassed: true };
      },
    };
    const r = await new SessionRunner({
      store: w.store,
      clock: w.clock,
      tokens: new TokenIssuer({ now: () => w.clock.now() }),
      kill: new KillSwitch(),
      planner: new StaticPlanner(),
      executor,
      critic,
    }).start({
      agentId: w.agent,
      projectId: w.project,
      trigger: "manual",
      budgetCapUsdMicro: 5_000_000,
      grant,
    });
    expect(r.completed).toEqual([t.id]);
    expect(reviews).toBe(2);
    // What the person reads under Details, line by line (the session page's log).
    const lines = (await w.store.event.list(r.sessionId)).map((e) => ({
      type: e.type,
      text: describeEvent(e.type, e.payload as Record<string, unknown>),
    }));
    const said = (type: string) => lines.filter((l) => l.type === type).map((l) => l.text);
    // l4-money-pause, run L4 (L4-github-110): the plan's figure the person saw is the promise's,
    // said once (before: "Plan: 1 task, about $0.11." beside "It promised 1 task, ...").
    expect(said("session.planned")).toEqual(["Plan: 1 ready task in priority order."]);
    expect(said("session.promised")).toEqual(["It promised 1 task, about $0.11."]);
    // d1116-budget-all (BA-8): the plan's estimate holds the review, so the planned task's whole
    // cost is set against it (before: 'the work cost $x against an estimate of $0.11').
    expect(said("critic.session_review_metrics")).toEqual([
      expect.stringMatching(
        /^Session review measured: 1 of 1 planned task done; the planned tasks cost \$\d+\.\d{2} against an estimate of \$0\.11\.$/,
      ),
    ]);
    expect(said("critic.session_review")).toEqual([
      "Session review: accepted (grade 100, 0 findings).",
    ]);
    const review = await w.store.review.list({ session_id: r.sessionId });
    expect(review.map((x) => x.grade)).toEqual([100]);
    const findings = await w.store.finding.list({ review_id: review[0]?.id ?? "" });
    expect(findings.map((f) => f.description)).not.toContainEqual(
      expect.stringContaining("Plan lists the same task twice"),
    );
    // The row keeps what ran: the second attempt is an item of its own, marked as taken again,
    // and the plan's figure stays the one the person was shown.
    const plan = (await w.store.session.mustGet(r.sessionId)).plan as {
      items: { taskId: string; again?: boolean }[];
      estimateUsdMicro: number;
    };
    expect(plan.items.map((i) => [i.taskId, i.again ?? false])).toEqual([
      [t.id, false],
      [t.id, true],
    ]);
    expect(plan.estimateUsdMicro).toBe(110_000);
  });

  it("L3-run-8 sibling: a session whose only task failed and waits on its card says the work waits for your decision, not 'sent back for changes'", async () => {
    const t = await w.store.task.insert({
      project_id: w.project,
      title: "Import the members",
      outcome: "members.csv imported",
      acceptance_criteria: ["works"],
      risk_tier: 1,
      status: "ready",
      priority: 5,
      est_cost_usd_micro: 50_000,
      reason: "seed",
    });
    const critic: CriticPort = {
      async reviewTask() {
        throw new Error("a failed run is not reviewed");
      },
      async reviewSession(req) {
        const out = await reviewSession({
          store: w.store,
          sessionId: req.sessionId,
          criticAgentId: w.agent,
          clock: w.clock,
        });
        return {
          reviewId: out.reviewId ?? null,
          tier: 0,
          verdict: out.verdict,
          grade: out.grade,
          confidence: out.confidence,
          summary: out.summary,
          findings: out.findings.map((f) => ({
            severity: f.severity,
            description: f.description,
            requiredAction: f.requiredAction,
          })),
          costUsdMicro: 0,
        };
      },
    };
    const executor: TaskExecutor = {
      async execute() {
        return {
          outcome: "failed",
          summary: "The members file is not in the folder.",
          costUsdMicro: 20_000,
        };
      },
    };
    const r = await new SessionRunner({
      store: w.store,
      clock: w.clock,
      tokens: new TokenIssuer({ now: () => w.clock.now() }),
      kill: new KillSwitch(),
      planner: new StaticPlanner(),
      executor,
      critic,
    }).start({
      agentId: w.agent,
      projectId: w.project,
      trigger: "manual",
      budgetCapUsdMicro: 5_000_000,
      grant,
    });
    expect(r.failed).toEqual([t.id]);
    // The failed task's one card (Try again, Mark done anyway, Cancel task) is open.
    const cards = await w.store.humanRequest.list({ task_id: t.id, status: "open" } as never);
    expect(cards).toHaveLength(1);
    const said = (await w.store.event.list(r.sessionId))
      .filter((e) => e.type === "critic.session_review")
      .map((e) => describeEvent(e.type, e.payload as Record<string, unknown>));
    expect(said).toEqual([
      expect.stringMatching(
        /^Session review: the work waits for your decision \(grade \d+, \d+ findings?\)\.$/,
      ),
    ]);
  });
});
