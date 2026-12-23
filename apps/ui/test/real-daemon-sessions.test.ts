// @vitest-environment node
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import {
  appDirs,
  errorMessage,
  ForerunnerError,
  join,
  SimulatedClock,
  SystemClock,
} from "@forerunner/platform";
import {
  KILL_ACTIVE_START_MESSAGE,
  NO_SUCH_PROJECT,
  type ProjectSessionsView as ProjectSessionsViewT,
} from "@forerunner/runtime/daemon/api-types";
import {
  type ComposeOptions,
  composeRuntime,
  type RuntimeApp,
} from "@forerunner/runtime/daemon/compose";
import { createDaemonApp } from "@forerunner/runtime/daemon/server";
import { handoverAgentId } from "@forerunner/runtime/jobs/handover";
import type { ModelRequest } from "@forerunner/runtime/provider/types";
import { fileBudgetStopCard } from "@forerunner/runtime/session/budget-card";
import { clockTime } from "@forerunner/runtime/session/credential-wait";
import { MemoryVault } from "@forerunner/vault";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  AcceptingCriticProvider,
  removeHomes,
  ScriptedProvider,
  settleSessions,
} from "../../../packages/runtime/test/helpers.ts";
import { humanRequestViews } from "../../../services/state-api/src/views.ts";
import { ModelCallLog } from "../../../testenv/src/bench/call-log.ts";
import { benchOptionsFromEnv, createRolePlayer } from "../../../testenv/src/bench/role-player.ts";
import { detectRole } from "../../../testenv/src/bench/roles.ts";
import {
  keyRule,
  messagesApiStandIn,
  standInFetch,
} from "../../../testenv/src/provider/messages-api.ts";
import { ApiError, createClient, type DaemonClient } from "../src/api/client.ts";
import { readSseStream } from "../src/api/sse.ts";
import { floorToCents } from "../src/lib/money.ts";
import { intakeCardOf, intakeCardTotal, personQuestionsOf } from "../src/pages/InboxPage.tsx";
import { goalFromBrief } from "../src/pages/NewProjectDialog.tsx";
import {
  closeWaitingRun,
  composeWithRolePlayer,
  composeWithWaitingRun,
  eventually,
  type FirstCallGate,
  firstCallGate,
  gatedFetch,
  inProcessFetch,
  NO_ENGINE,
  REGISTRY,
  ShiftedClock,
  WAITING_CALL,
  type WaitingRun,
} from "./real-daemon-harness.ts";

/**
 * The UI's own client against the real daemon (U-008 in docs/status/UPDATE-LOG.md). The screen
 * tests run against `fake-daemon.ts`, which answered routes the daemon never had (the
 * next-session queue, the docs, the import) and a session from `POST /sessions` where the daemon
 * answers the scheduler's outcome; the screens passed their tests and failed in the app
 * (U-003 to U-006). Here the whole runtime is composed as `fr daemon` composes it, the client
 * the screens use calls it through `app.request`, and every answer is parsed with the UI's
 * schemas: a route the daemon lacks or an answer of another shape fails this file.
 *
 * Here: sessions (Start, Stop, Stop all, Cancel, the Sessions list, the session
 * page, continuations and what a session that ended says).
 */

describe("the UI client against the real daemon: a task a session is running", () => {
  // W8h-flake-win: each case owns its daemon, its session and its model calls. Before, the three
  // cases shared one daemon and one script (calls 1, 3 and 4 waited): on a slow Windows runner the
  // first case's 3 s wait for a whole second task ran out, its session went on running, and the
  // next two cases' Start was queued behind it. Each wait is for the real state (the run in its
  // model call, the agent free again), bounded at 10 s or more with what it saw, and afterEach
  // ends whatever a case left before its daemon closes.
  let run: WaitingRun | undefined;
  let rt: RuntimeApp;
  let client: DaemonClient;
  let provider: ScriptedProvider;

  beforeEach(async () => {
    run = await composeWithWaitingRun();
    ({ rt, client, provider } = run);
  }, 120_000);
  afterEach(async () => {
    await closeWaitingRun(run);
    run = undefined;
  }, 60_000);

  it("Cancel on the running task: that task's run stops and the session goes on with the next (U-039)", async () => {
    const agentId = (await client.agents())[0]?.id ?? "";
    const project = await client.createProject({
      name: "Running",
      goal: "Keep going",
      autonomyLevel: 2,
    });
    const task = (title: string, priority: "low" | "medium" | "high") =>
      client.createTask(project.id, {
        title,
        outcome: `${title} is done`,
        acceptanceCriteria: [],
        riskTier: 0,
        priority,
        status: "ready",
        dependsOn: [],
        budgetUsdMicro: 0,
      });
    const first = await task("Long first task", "high");
    const second = await task("Second task", "low");
    const started = await client.startSession({ agentId, projectId: project.id });
    const sessionId = started.session?.id ?? "";
    expect(sessionId).not.toBe("");
    const tasks = () => client.tasks(project.id);
    const statusOf = async (id: string) => (await tasks()).find((t) => t.id === id)?.status;
    const seen = async () =>
      `session ${(await client.session(sessionId)).status}, ${provider.calls.length} model call(s), tasks ${(
        await tasks()
      )
        .map((t) => `${t.title}=${t.status}`)
        .join(", ")}`;
    // The first task's specialist is in its model call.
    await eventually(
      async () => (await statusOf(first.id)) === "in_progress" && provider.calls.length === 1,
      "the first task's run (at least 10 s of real time)",
      seen,
      10_000,
    );

    // The Tasks tab's Cancel: the version the row shows, the target, the reason.
    const row = (await tasks()).find((t) => t.id === first.id);
    const moved = await client.transitionTask(first.id, {
      version: row?.version ?? 0,
      to: "cancelled",
      reason: "Cancelled in the app",
    });
    expect(moved.status).toBe("cancelled");

    // The session goes on with the second task, a whole run (its folder, its commit, the critic):
    // the wait is for the agent to be free again, not for a few seconds of a fast machine.
    await settleSessions(rt, seen);
    expect((await client.session(sessionId)).status).toBe("completed");
    expect(await statusOf(first.id)).toBe("cancelled");
    expect(await statusOf(second.id)).toBe("done");
    // The result names the work done; the person's own Cancel is not echoed (design §5.11).
    // W14-6 (polish-words): an amount above zero never reads "$0.00".
    expect((await client.session(sessionId)).summary).toBe(
      'Did 1 task: "Second task".\nNothing left. Less than $0.01.',
    );
  });

  it("Start while a session runs: each waiting start says how many wait before it; none is replaced (U-043)", async () => {
    const agentId = (await client.agents())[0]?.id ?? "";
    const project = await client.createProject({ name: "Busy", goal: "One at a time" });
    const task = await client.createTask(project.id, {
      title: "Keeps the agent busy",
      outcome: "it is done",
      acceptanceCriteria: [],
      riskTier: 0,
      priority: "medium",
      status: "ready",
      dependsOn: [],
      budgetUsdMicro: 0,
    });
    const running = await client.startSession({ agentId, projectId: project.id });
    expect(running.result).toBe("started");
    expect(running.ahead).toBeUndefined();
    await eventually(
      async () => provider.calls.length === 1,
      "the running task's model call (at least 10 s of real time)",
      async () => `${provider.calls.length} model call(s)`,
      10_000,
    );
    // The Start dialog's call twice while the session runs.
    const first = await client.startSession({ agentId, projectId: project.id });
    const second = await client.startSession({ agentId, projectId: project.id });
    expect(first).toMatchObject({ result: "queued", ahead: 0, session: null });
    expect(second).toMatchObject({ result: "queued", ahead: 1, session: null });
    expect(rt.scheduler.pendingStarts(agentId).map((e) => e.id)).toEqual([
      first.startId,
      second.startId,
    ]);
    // Leave nothing behind for the next test: drop the two waiting starts (they only drain on a
    // scheduler tick, which this simulated clock fires whenever it happens to move), end the
    // running task, and wait until the agent is free.
    rt.scheduler.cancelPending(agentId, "test cleanup", second.startId);
    rt.scheduler.cancelPending(agentId, "test cleanup", first.startId);
    const row = (await client.tasks(project.id)).find((t) => t.id === task.id);
    await client.transitionTask(task.id, {
      version: row?.version ?? 0,
      to: "cancelled",
      reason: "Cancelled in the app",
    });
    await eventually(
      async () =>
        !rt.scheduler.isActive(agentId) && rt.scheduler.pendingStarts(agentId).length === 0,
      "the agent to be free",
      async () =>
        `active ${rt.scheduler.isActive(agentId)}, ${rt.scheduler.pendingStarts(agentId).length} waiting`,
      10_000,
    );
  });

  it("Stop on the running task: the row says Running with the agent's name; Stop ends that run and it is Paused by you (design §3.5)", async () => {
    const agentId = (await client.agents())[0]?.id ?? "";
    const project = await client.createProject({ name: "Stop it", goal: "Stop one task" });
    const task = await client.createTask(project.id, {
      title: "Long task to stop",
      outcome: "it is done",
      riskTier: 0,
    });
    const started = await client.startSession({ agentId, projectId: project.id });
    // Started at once, not queued behind something an earlier test left.
    expect(started.result).toBe("started");
    const sessionId = started.session?.id ?? "";
    const rowOf = async () => (await client.tasks(project.id)).find((t) => t.id === task.id);
    await eventually(
      async () => (await rowOf())?.display?.key === "running" && provider.calls.length === 1,
      "the task's run",
      async () => `${(await rowOf())?.status}, ${provider.calls.length} model call(s)`,
      10_000,
    );
    const running = await rowOf();
    expect(running?.display).toMatchObject({ label: "Running", agentName: "Alice" });
    expect(running?.display?.since).toEqual(expect.any(String));
    // The drawer lists the run while it goes.
    expect((await client.task(task.id)).runs[0]).toMatchObject({ outcome: "Running" });
    const stopped = await client.taskAction(task.id, {
      version: running?.version ?? 0,
      action: "stop",
    });
    expect(stopped.display?.label).toBe("Paused by you");
    expect(stopped.change?.sentence).toBe(
      'Stopped "Long task to stop": its run ended and it is paused until you press Resume.',
    );
    await settleSessions(rt, async () => `session ${(await client.session(sessionId)).status}`);
    expect((await client.session(sessionId)).status).not.toBe("running");
    expect((await rowOf())?.display?.label).toBe("Paused by you");
  });
});

describe("the UI client against the real daemon: a start waiting behind a session runs when it ends (wave 1-2 handoff)", () => {
  let rt: RuntimeApp;
  let client: DaemonClient;
  let provider: ScriptedProvider;

  beforeAll(async () => {
    ({ rt, client, provider } = await composeWithWaitingRun([WAITING_CALL]));
  }, 120_000);
  afterAll(async () => {
    await rt?.close();
  });

  it("'Starts after the current session' is true at once: the waiting start begins when the running one ends, with no scheduler tick", async () => {
    const agentId = (await client.agents())[0]?.id ?? "";
    const project = await client.createProject({ name: "Queued", goal: "One after the other" });
    const task = await client.createTask(project.id, {
      title: "Keeps the agent busy",
      outcome: "it is done",
      acceptanceCriteria: [],
      riskTier: 0,
      priority: "medium",
      status: "ready",
      dependsOn: [],
      budgetUsdMicro: 0,
    });
    const running = await client.startSession({ agentId, projectId: project.id });
    expect(running.result).toBe("started");
    await eventually(
      async () => provider.calls.length >= 1,
      "the running task's model call",
      async () => `${provider.calls.length} model call(s)`,
      10_000,
    );
    // The Start dialog's call while it runs: it waits its turn.
    const waiting = await client.startSession({ agentId, projectId: project.id });
    expect(waiting).toMatchObject({ result: "queued", ahead: 0, session: null });
    const sessionsOf = async () => (await client.sessions({ projectId: project.id })).length;
    expect(await sessionsOf()).toBe(1);
    // The person cancels the running task: the session ends. The simulated clock does not move,
    // so no scheduler tick runs; the waiting start begins all the same.
    const row = (await client.tasks(project.id)).find((t) => t.id === task.id);
    await client.transitionTask(task.id, {
      version: row?.version ?? 0,
      to: "cancelled",
      reason: "Cancelled in the app",
    });
    await eventually(
      async () => (await sessionsOf()) === 2 && rt.scheduler.pendingStarts(agentId).length === 0,
      "the waiting start to begin its session",
      async () =>
        `${await sessionsOf()} session(s), ${rt.scheduler.pendingStarts(agentId).length} waiting, active ${rt.scheduler.isActive(agentId)}`,
      10_000,
    );
    // Nothing is left running or waiting for the next test: the second session finds nothing
    // to run and ends.
    await eventually(
      async () => !rt.scheduler.isActive(agentId),
      "the agent to be free",
      async () => `active ${rt.scheduler.isActive(agentId)}`,
      10_000,
    );
  });
});

describe("the UI client against the real daemon: the Tasks tab's Stop while a session goes on", () => {
  let rt: RuntimeApp;
  let client: DaemonClient;
  let provider: ScriptedProvider;

  beforeAll(async () => {
    // The first task's run waits until it is stopped; every later call answers.
    ({ rt, client, provider } = await composeWithWaitingRun([WAITING_CALL, { text: "Done." }]));
  }, 120_000);
  afterAll(async () => {
    await rt?.close();
  });

  it("a task the person stopped is Paused by you, not 'needs your decision': the result and the Inbox do not echo the click (design §2, §5.11)", async () => {
    const me = await client.me();
    const agentId = (await client.agents())[0]?.id ?? "";
    const project = await client.createProject({ name: "Stop one", goal: "Two pages" });
    const task = (title: string, priority: "low" | "high") =>
      client.createTask(project.id, { title, outcome: `${title} exists`, riskTier: 0, priority });
    const first = await task("Long first task", "high");
    const second = await task("Second task", "low");
    const started = await client.startSession({ agentId, projectId: project.id });
    const sessionId = started.session?.id ?? "";
    const rowOf = async (id: string) => (await client.tasks(project.id)).find((t) => t.id === id);
    // W8h-flake-win: the waits are for the real state, 10 s or more of real time, with what
    // they saw (before, 3 s for a run's folder and for the whole second task after the Stop).
    await eventually(
      async () =>
        (await rowOf(first.id))?.display?.key === "running" && provider.calls.length === 1,
      "the first task's run (at least 10 s of real time)",
      async () => `${(await rowOf(first.id))?.status}, ${provider.calls.length} model call(s)`,
      10_000,
    );
    const running = await rowOf(first.id);
    const stopped = await client.taskAction(first.id, {
      version: running?.version ?? 0,
      action: "stop",
    });
    expect(stopped.display?.label).toBe("Paused by you");
    // The session goes on with the second task, a whole run, then ends: the agent free again.
    await settleSessions(
      rt,
      async () =>
        `session ${(await client.session(sessionId)).status}, ${provider.calls.length} model call(s)`,
    );
    expect((await client.session(sessionId)).status).not.toBe("running");
    expect((await rowOf(first.id))?.display?.label).toBe("Paused by you");
    expect((await rowOf(second.id))?.status).toBe("done");
    // The session went on with the second task; the person's own Stop is not news, and the
    // paused task has no card, so nothing says it needs a decision in the Inbox.
    const session = await client.session(sessionId);
    // W14-6 (polish-words): an amount above zero never reads "$0.00".
    expect(session.summary).toBe('Did 1 task: "Second task".\nLess than $0.01.');
    const inbox = await client.inbox(me.id);
    expect(inbox.requests.filter((r) => r.projectId === project.id)).toEqual([]);
    const lines = inbox.messages.filter((m) => m.projectId === project.id).map((m) => m.body);
    expect(lines).toContain('Stop one: did 1 task: "Second task".');
    expect(lines.filter((l) => /needs your decision/.test(l))).toEqual([]);
    // The Summary tab does not count it as an open question either.
    expect((await client.projectSummary(project.id)).openQuestions).toBe(0);
  });
});

describe("the UI client against the real daemon: Stop all and the chat's stop while a task runs", () => {
  // W8h-flake-win (a sibling): each case owns its daemon, so a case that failed half-way (Stop all
  // still in force, a session still running) never holds the next case's Start.
  let run: WaitingRun | undefined;
  let rt: RuntimeApp;
  let client: DaemonClient;
  let provider: ScriptedProvider;

  beforeEach(async () => {
    // Every specialist run waits until it is stopped.
    run = await composeWithWaitingRun([WAITING_CALL, WAITING_CALL]);
    ({ rt, client, provider } = run);
  }, 120_000);
  afterEach(async () => {
    await closeWaitingRun(run);
    run = undefined;
  }, 60_000);
  /** A project with two ready tasks and a session whose first task is in its model call. */
  async function runningSession(name: string) {
    const calls = provider.calls.length + 1;
    const agentId = (await client.agents())[0]?.id ?? "";
    const project = await client.createProject({ name, goal: "Two pages", autonomyLevel: 2 });
    const task = (title: string, priority: "low" | "medium" | "high") =>
      client.createTask(project.id, {
        title,
        outcome: `${title} exists`,
        acceptanceCriteria: [],
        riskTier: 0,
        priority,
        status: "ready",
        dependsOn: [],
        budgetUsdMicro: 0,
      });
    const one = await task("Write one.html", "high");
    const two = await task("Write two.html", "low");
    const started = await client.startSession({ agentId, projectId: project.id });
    const sessionId = started.session?.id ?? "";
    expect(sessionId).not.toBe("");
    const taskOf = async (id: string) => (await client.tasks(project.id)).find((t) => t.id === id);
    const seen = async () =>
      `session ${(await client.session(sessionId)).status}, ${provider.calls.length} model call(s)`;
    await eventually(
      async () =>
        (await taskOf(one.id))?.status === "in_progress" && provider.calls.length === calls,
      "the first task's run (at least 10 s of real time)",
      seen,
      10_000,
    );
    // The agent free again (the scheduler's own state), then the row says it ended.
    const ended = async () => {
      await settleSessions(rt, seen);
      expect(["running", "paused"]).not.toContain((await client.session(sessionId)).status);
    };
    return { agentId, project, one, two, sessionId, taskOf, ended };
  }

  it("the header's Stop all is the person's Stop all, not an error: the session, its task, its log and its result say so (design §4.9)", async () => {
    const { one, two, sessionId, taskOf, ended } = await runningSession("Stop all page");

    // The header's Stop all, with the body Shell.tsx sends (its own words, not the daemon's).
    const killed = await client.kill({ scope: "all", reason: "stop all from the UI" });
    expect(killed.killActive).toBe(true);
    await ended();
    const view = await client.session(sessionId);
    expect(view).toMatchObject({
      stopReason: "stop_all",
      statusText: "Stopped: Stop all",
      currentTask: null,
    });
    // w8-carried-tail (W8d-left-20): nothing spent, no money named (before, "... $0.00.").
    expect(view.summary.split("\n").at(-1)).toBe(
      'Stopped: Stop all. "Write one.html" and "Write two.html" are ready to continue.',
    );
    // Ready again, with whose stop it was; the next Start can take it.
    expect(await taskOf(one.id)).toMatchObject({ status: "ready", reason: "Stopped: Stop all" });
    expect((await taskOf(two.id))?.status).toBe("ready");
    // The log says who stopped it, in the person's words; no red error line.
    const events = await client.sessionEvents(sessionId);
    expect(events.map((e) => e.type)).not.toContain("session.error");
    expect(events.filter((e) => e.level === "error")).toEqual([]);
    const stopped = events.find((e) => e.type === "session.stopped");
    expect(stopped?.payload).toMatchObject({
      by: "stop_all",
      text: 'Stopped: Stop all during "Write one.html". It is ready again.',
    });
    // Stop all stays in force until Allow sessions again.
    expect((await client.health()).killActive).toBe(true);
    expect((await client.resume()).killActive).toBe(false);
  });

  it("'stop' in the chat is Stop now of the running session: 'Stopped by you', nothing frozen (design §3.9, §4.9)", async () => {
    const me = await client.me();
    const { agentId, project, one, sessionId, taskOf, ended } =
      await runningSession("Chat stop page");
    // The chat's line, as the Chat screen sends it.
    const reply = await client.chat({
      humanId: me.id,
      agentId,
      projectId: project.id,
      text: "stop",
      source: "text",
    });
    expect(reply.actions.map((a) => a.kind)).toEqual(["session.stop"]);
    expect(reply.reply).toBe(
      "Stopped the session on Chat stop page. What it wrote stays; the task it was on is ready again.",
    );
    await ended();
    const view = await client.session(sessionId);
    expect(view).toMatchObject({ stopReason: "you", statusText: "Stopped by you" });
    expect(await taskOf(one.id)).toMatchObject({ status: "ready", reason: "Stopped by you" });
    const events = await client.sessionEvents(sessionId);
    expect(events.map((e) => e.type)).not.toContain("session.error");
    expect(events.find((e) => e.type === "session.stopped")?.payload).toMatchObject({
      by: "you",
    });
    // Stop now, not Stop all: nothing is frozen, so the next start works (before, the chat's
    // stop froze the agent until Allow sessions again). "stop everything" is Stop all, and
    // "resume" lifts it, by chat as by the header.
    expect((await client.health()).killActive).toBe(false);
    const line = (text: string) =>
      client.chat({ humanId: me.id, agentId, projectId: project.id, text, source: "text" });
    await line("stop everything");
    expect((await client.health()).killActive).toBe(true);
    const resumed = await line("resume");
    expect(resumed.actions.map((a) => a.kind)).toEqual(["session.resume"]);
    expect((await client.health()).killActive).toBe(false);
  });
});

describe("the UI client against the real daemon: Continue where it stopped starts only what Stop all stopped (phase E, screens, later #60)", () => {
  /** The daemon on `home`, its specialist runs waiting until they are stopped. */
  async function compose(home: string) {
    const env = { FORERUNNER_HOME: home };
    const clock = new SimulatedClock("2026-03-05T08:00:00Z");
    const provider = new ScriptedProvider([WAITING_CALL, WAITING_CALL, WAITING_CALL], clock);
    const rt = await composeRuntime({
      env,
      dirs: appDirs({ env }),
      config: null,
      clock,
      stateUrl: `sqlite:${join(home, "state.sqlite")}`,
      vault: new MemoryVault(),
      provider: new AcceptingCriticProvider(provider),
      registryDir: REGISTRY,
      identity: { humanName: "J", timezone: "Europe/Zurich", agentName: "Alice" },
      appVersion: "0.0.0-ui-contract",
      sandboxDetection: NO_ENGINE,
    });
    const { app, token } = createDaemonApp(rt);
    const client = createClient(
      {
        baseUrl: "http://daemon.test",
        token,
        source: "env",
        installId: null,
        platform: null,
        shellVersion: null,
      },
      (input, init) => Promise.resolve(app.request(input, init)),
    );
    return { rt, client, provider };
  }

  /** Two projects with a ready task each; a session runs the first's task. */
  async function twoProjectsOneRunning(
    client: DaemonClient,
    provider: ScriptedProvider,
    name: string,
  ) {
    const agentId = (await client.agents())[0]?.id ?? "";
    const project = (n: string) =>
      client.createProject({ name: n, goal: "Two pages", autonomyLevel: 2 });
    const a = await project(`${name} A`);
    const b = await project(`${name} B`);
    for (const p of [a, b])
      await client.createTask(p.id, {
        title: `Write ${p.name}.html`,
        outcome: "the page exists",
        riskTier: 0,
      });
    const calls = provider.calls.length;
    const started = await client.startSession({ agentId, projectId: a.id });
    const sessionId = started.session?.id ?? "";
    expect(sessionId).not.toBe("");
    await eventually(
      async () => provider.calls.length > calls,
      "the first project's run",
      async () => `session ${(await client.session(sessionId)).status}`,
      10_000,
    );
    return { a, b, sessionId };
  }

  it("POST /kill/resume names the projects whose sessions Stop all ended, in this process and after a restart", async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-ui-real-continue-"));
    const first = await compose(home);
    let a = "";
    try {
      const one = await twoProjectsOneRunning(first.client, first.provider, "Now");
      await first.client.kill({ scope: "all", reason: "stop all from the UI" });
      await eventually(
        async () => (await first.client.session(one.sessionId)).stopReason === "stop_all",
        "the session to end by Stop all",
        async () => `session ${(await first.client.session(one.sessionId)).status}`,
        10_000,
      );
      // Only the project that ran: the other one has ready work too, and nothing stopped it.
      expect((await first.client.resume()).stoppedProjects).toEqual([one.a.id]);
      // Allowed again: a second resume names nothing.
      expect((await first.client.resume()).stoppedProjects).toEqual([]);

      // Stop all again, then the daemon stops and starts on the same home before Continue.
      const agentId = (await first.client.agents())[0]?.id ?? "";
      const calls = first.provider.calls.length;
      const again = await first.client.startSession({ agentId, projectId: one.a.id });
      await eventually(
        async () => first.provider.calls.length > calls,
        "the run again",
        async () => `session ${(await first.client.session(again.session?.id ?? "")).status}`,
        10_000,
      );
      await first.client.kill({ scope: "all", reason: "stop all from the UI" });
      a = one.a.id;
    } finally {
      await first.rt.close();
    }
    const second = await compose(home);
    try {
      expect((await second.client.resume()).stoppedProjects).toEqual([a]);
    } finally {
      await second.rt.close();
    }
  }, 60_000);

  it("a Stop all said in the chat is remembered as the header's: after a restart, POST /kill/resume names the project it stopped (answers + screens, later #60)", async () => {
    // 'answers' made the chat's "stop everything" write kill.json as POST /kill does, so the
    // freeze survives a restart; 'screens' made POST /kill keep the sessions it ended in that
    // file, so Continue where it stopped starts them after a restart. The chat's file must
    // carry them too, or a restart forgets what the chat's Stop all stopped.
    const home = mkdtempSync(join(tmpdir(), "fr-ui-real-continue-chat-"));
    const first = await compose(home);
    let a = "";
    try {
      const one = await twoProjectsOneRunning(first.client, first.provider, "Chat");
      const me = await first.client.me();
      const agentId = (await first.client.agents())[0]?.id ?? "";
      const said = await first.client.chat({
        humanId: me.id,
        agentId,
        projectId: one.a.id,
        projectTab: true,
        text: "stop everything",
        source: "text",
      });
      expect(said.actions.map((x) => x.kind)).toEqual(["session.stop"]);
      await eventually(
        async () => (await first.client.session(one.sessionId)).stopReason === "stop_all",
        "the session to end by the chat's Stop all",
        async () => JSON.stringify(await first.client.session(one.sessionId)),
        15_000,
      );
      a = one.a.id;
    } finally {
      await first.rt.close();
    }
    const second = await compose(home);
    try {
      expect((await second.client.resume()).stoppedProjects).toEqual([a]);
    } finally {
      await second.rt.close();
    }
  }, 60_000);

  it("a session the person undid is not started again: POST /kill/resume names only what Stop all stopped (review of later #60)", async () => {
    // Before: the undo of the chat's start stops its session with the freeze on, so the kill
    // switch counted it as stopped by Stop all; the next Stop all and Continue where it stopped
    // started the undone project again, and it spent.
    const home = mkdtempSync(join(tmpdir(), "fr-ui-real-continue-undo-"));
    const { rt, client, provider } = await compose(home);
    try {
      const agentId = (await client.agents())[0]?.id ?? "";
      const project = (n: string) =>
        client.createProject({ name: n, goal: "One page", autonomyLevel: 2 });
      const undone = await project("Undone start");
      const other = await project("Victor notes");
      for (const p of [undone, other])
        await client.createTask(p.id, {
          title: `Write ${p.name}.html`,
          outcome: "the page exists",
          riskTier: 0,
        });
      const sessionOf = async (projectId: string) =>
        (await client.sessions()).find(
          (s) => s.projectId === projectId && ["running", "paused", "planned"].includes(s.status),
        );

      // The chat starts a session on the first project, and its run begins.
      let calls = provider.calls.length;
      const asked = await client.executeCommands({
        commands: [{ name: "session.start", params: { project: undone.id, budgetUsd: 5 } }],
        wordsUsed: "start a session on Undone start",
        source: "text",
        projectId: undone.id,
      });
      const started =
        asked.status === "pending" && asked.pendingId
          ? await client.confirmCommand(asked.pendingId, { answer: "tap" })
          : asked;
      expect(started.status, JSON.stringify(started)).toBe("done");
      await eventually(
        async () => provider.calls.length > calls,
        "the chat's session to run its task",
        async () => `session ${(await sessionOf(undone.id))?.status ?? "none"}`,
        15_000,
      );
      const undoneSession = (await sessionOf(undone.id))?.id ?? "";
      expect(undoneSession).not.toBe("");

      // Changes → Undo stops it.
      await client.undoChange(started.changeLogId ?? "");
      await eventually(
        async () => (await client.session(undoneSession)).stopReason === "you",
        "the undone session to end, stopped by you",
        async () => JSON.stringify(await client.session(undoneSession)),
        15_000,
      );

      // A session on the other project, then Stop all.
      calls = provider.calls.length;
      const second = await client.startSession({ agentId, projectId: other.id });
      const otherSession = second.session?.id ?? "";
      await eventually(
        async () => provider.calls.length > calls,
        "the other project's run",
        async () => `session ${(await client.session(otherSession)).status}`,
        15_000,
      );
      await client.kill({ scope: "all", reason: "stop all from the UI" });
      await eventually(
        async () => (await client.session(otherSession)).stopReason === "stop_all",
        "the other session to end by Stop all",
        async () => `session ${(await client.session(otherSession)).status}`,
        15_000,
      );
      expect((await client.resume()).stoppedProjects).toEqual([other.id]);
    } finally {
      await rt.close();
    }
  }, 90_000);
});

describe("the UI client against the real daemon: a start on a project with nothing to run while another project's session runs (phase E, screens, later #38)", () => {
  let rt: RuntimeApp;
  let client: DaemonClient;
  let provider: ScriptedProvider;

  beforeAll(async () => {
    ({ rt, client, provider } = await composeWithWaitingRun([WAITING_CALL]));
  }, 120_000);
  afterAll(async () => {
    await rt?.close();
  });

  it("POST /sessions, the Start dialog and the chat refuse it in the start check's words; no session is queued for it", async () => {
    // Before: a running session of the agent made every start wait for it (`busy`), so the
    // start on the empty project was queued and became a session that ended with "Nothing
    // could run: no task is ready."; its Start dialog offered an enabled Start, "Starts after
    // the current session". Another project's work makes none of this project's tasks ready.
    const agentId = (await client.agents())[0]?.id ?? "";
    const me = await client.me();
    const busy = await client.createProject({ name: "Busy one", goal: "Keeps the agent busy" });
    await client.createTask(busy.id, {
      title: "Write the busy page",
      outcome: "it is done",
      riskTier: 0,
    });
    const empty = await client.createProject({ name: "Empty one", goal: "Nothing to do yet" });
    const running = await client.startSession({ agentId, projectId: busy.id });
    const runningId = running.session?.id ?? "";
    expect(runningId).not.toBe("");
    try {
      await eventually(
        async () => provider.calls.length >= 1,
        "the busy project's model call",
        async () => `${provider.calls.length} model call(s)`,
        10_000,
      );
      const check = await client.startCheck(empty.id);
      expect(check.busy).toBe(true);
      expect(check.blocked).toMatchObject({
        kind: "nothing_runnable",
        sentence: "Nothing can run: no task is ready.",
      });
      const refused = await client.startSession({ agentId, projectId: empty.id }).then(
        (r) => r,
        (e: unknown) => e,
      );
      // l4-cred-screens (L4-creds-21): a refusal in words is a 400 "validation".
      expect(refused, JSON.stringify(refused)).toMatchObject({
        code: "validation",
        status: 400,
        message: "Nothing can run: no task is ready.",
      });
      const reply = await client.chat({
        humanId: me.id,
        agentId: rt.agent.id,
        projectId: empty.id,
        projectTab: true,
        text: "start a session",
        source: "text",
      });
      expect(reply.reply).toMatch(/^Nothing can run: no task is ready\./);
      expect(reply.pendingConfirmation).toBeNull();
      expect(rt.scheduler.pendingStarts(agentId)).toEqual([]);
      // The busy project's own Start still waits its turn: that session's work is its own.
      expect((await client.startCheck(busy.id)).blocked).toBeNull();
    } finally {
      await client.stopSession(runningId, "stopped from the live view");
      await eventually(
        async () =>
          !rt.scheduler.isActive(agentId) && rt.scheduler.pendingStarts(agentId).length === 0,
        "the agent to be free, with nothing waiting",
        async () =>
          `active ${rt.scheduler.isActive(agentId)}, ${rt.scheduler.pendingStarts(agentId).length} waiting`,
        10_000,
      );
    }
    expect(await client.sessions({ projectId: empty.id })).toEqual([]);
  }, 60_000);
});

describe("the UI client against the real daemon: what the bench walks (phase E, bench)", () => {
  let rt: RuntimeApp;
  let client: DaemonClient;
  /** Holds the next specialist call until `release()`: a session is seen while it runs. */
  let hold: { armed: boolean; held: boolean; release: () => void; gate: Promise<void> } = {
    armed: false,
    held: false,
    release: () => undefined,
    gate: Promise.resolve(),
  };
  const arm = () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((r) => {
      release = r;
    });
    hold = { armed: true, held: false, release, gate };
  };

  beforeAll(async () => {
    // The bench's stand-in as `fr daemon --provider bench` runs it: the check task asks the
    // person first (FORERUNNER_BENCH_ASK), so a session ends with a task that needs them.
    const home = mkdtempSync(join(tmpdir(), "fr-ui-real-bench-"));
    const player = createRolePlayer(
      benchOptionsFromEnv(
        { FORERUNNER_BENCH_DELAY_MS: "0", FORERUNNER_BENCH_ASK: "Check that" },
        new ModelCallLog({ file: join(home, "model-calls.jsonl") }),
      ),
    );
    const stream = player.stream.bind(player);
    player.stream = async function* (req) {
      if (hold.armed && !hold.held && detectRole(req).role === "specialist") {
        hold.held = true;
        await hold.gate;
      }
      yield* stream(req);
    };
    ({ rt, client } = await composeWithRolePlayer({}, { provider: player }));
  }, 120_000);
  afterAll(async () => {
    hold.release();
    await rt?.close();
  });

  const BRIEF = "A page that shows a random quote";
  const planCard = async (name: string) => {
    const project = await client.createProject({
      name,
      goal: goalFromBrief(BRIEF),
      brief: BRIEF,
      intake: true,
    });
    await rt.intake.inFlight(project.id);
    const me = await client.me();
    const card = (await client.inbox(me.id)).requests.find(
      (r) => r.projectId === project.id && r.status === "open",
    );
    if (!card) throw new Error("no plan card");
    return { project, card, me };
  };
  /** The task titles the plan card shows (the Inbox's own reading of the card). */
  const shownTasks = (card: { changeCard?: unknown } | undefined) =>
    (intakeCardOf(card?.changeCard)?.milestones ?? []).flatMap((m) => m.tasks.map((t) => t.title));

  /**
   * sk-carried-nc (W8j-pm5-phoneplan): the phone reads the plan card from the state service, which
   * has no learned estimates. The daemon keeps on the card the figure each task had when it filed
   * it (`plan_figures`), the one GET /inbox prices it at, and the service's view
   * (`humanRequestViews`) carries those figures as the desktop's `planTasks` do, so the phone's card
   * (`intakeCardTotal`, the desktop's own reading) says each task's amount and the total the desktop's
   * card says. Before, the service's view had no `planTasks` and the phone listed no task.
   */
  it("sk-carried-nc (W8j-pm5-phoneplan): the state service's view of the plan card says each task's figure and the total the desktop's card says", async () => {
    const { card } = await planCard("Phone check");
    const desk = intakeCardOf(card.changeCard);
    if (!desk) throw new Error("not a plan card");
    const deskTasks = card.planTasks ?? [];
    expect(deskTasks.length).toBeGreaterThan(0);
    const row = await rt.store.humanRequest.get(card.id);
    if (!row) throw new Error("no card row");
    const [phone] = await humanRequestViews(rt.store, [row]);
    const tasks = [...desk.milestones.flatMap((m) => m.tasks), ...desk.looseTasks];
    // Each task's figure is the desktop's.
    expect(phone?.planTasks?.map((t) => [t.title, t.estimate])).toEqual(
      deskTasks.map((t) => [t.title, t.estimate]),
    );
    const phoneShown = intakeCardTotal(
      intakeCardOf(phone?.changeCard) as NonNullable<typeof desk>,
      phone?.planTasks,
    );
    const deskShown = intakeCardTotal(desk, card.planTasks);
    expect(tasks.map((t) => phoneShown.rowWords(t))).toEqual(
      tasks.map((t) => deskShown.rowWords(t)),
    );
    expect(tasks.some((t) => phoneShown.rowWords(t) !== null)).toBe(true);
    expect(phoneShown.totalWords).toBe(deskShown.totalWords);
    expect(phoneShown.totalWords).toMatch(/^About \$\d+\.\d\d for the \d+ tasks?\.$/);
  });

  it("Change the plan with the stand-in: the new plan card shows the change the person typed", async () => {
    const { project, card, me } = await planCard("Changed by words");
    const before = shownTasks(card);
    expect(before.some((t) => /^Check /.test(t))).toBe(true);
    // What the Inbox sends for Change the plan with the words in its text box.
    await client.answerRequest(card.id, {
      version: card.version,
      answer: { choice: "Change the plan", text: "drop the check and add a README task" },
    });
    await rt.intake.inFlight(project.id);
    const status = await client.intakeStatus(project.id);
    expect(status.state).toBe("pending");
    const next = (await client.inbox(me.id)).requests.find((r) => r.id === status.requestId);
    const after = shownTasks(next);
    expect(after).toContain(before[0]);
    expect(after.some((t) => /check/i.test(t))).toBe(false);
    expect(after.filter((t) => /README/.test(t))).toHaveLength(1);
    expect(next?.title).toBe(`Plan for "Changed by words": ${after.length} tasks`);
    // Nothing is left open for the next case: Reject writes nothing.
    await client.answerRequest(next?.id ?? "", { version: next?.version ?? 0, answer: "Reject" });
    expect(await client.tasks(project.id)).toEqual([]);
  }, 60_000);

  it("a session Approve and start began: Working now while it runs, then 'Ended: 1 task needs you', the files it changed, and the plan and its record among the decisions (rule 3)", async () => {
    const { project, card } = await planCard("Seen working");
    arm();
    await client.answerRequest(card.id, { version: card.version, answer: "Approve and start" });
    const tasks = await client.tasks(project.id);
    const build = tasks.find((t) => t.specialist === "coder");
    if (!build) throw new Error(`no coder task in ${tasks.map((t) => t.title).join(", ")}`);
    const states = async () =>
      `${(await client.tasks(project.id)).map((t) => `${t.title}=${t.status}`).join(", ")}; held=${hold.held}`;
    // The specialist's first call is held: the session runs the build task now.
    await eventually(async () => hold.held, "the build task's first model call", states, 30_000);
    const session = (await client.sessions({ projectId: project.id })).find(
      (s) => s.status === "running",
    );
    if (!session) throw new Error("no running session");
    const running = (await client.projects()).find((p) => p.id === project.id);
    expect(running?.working).toMatchObject({
      sessionId: session.id,
      agentName: "Alice",
      taskId: build.id,
      taskTitle: build.title,
    });
    expect(running?.working?.since).toBeTruthy();
    expect((await client.project(project.id)).working?.sessionId).toBe(session.id);
    hold.release();
    await eventually(
      async () => (await client.session(session.id)).status !== "running",
      "the session to end",
      states,
      60_000,
    );
    // The check task asked the person; the session finished with it waiting for them.
    const ended = await client.session(session.id);
    expect(ended.status).toBe("completed");
    expect(ended.statusText).toBe("Ended: 1 task needs you");
    expect((await client.project(project.id)).working).toBeNull();
    const summary = await client.projectSummary(project.id);
    expect(summary.lastSession?.id).toBe(session.id);
    expect(summary.lastSession?.changedFiles).toEqual(
      expect.arrayContaining(["index.html", "script.js", "styles.css"]),
    );
    // The plan the person approved and the decision record it wrote are decisions too.
    const decisions = await client.decisions(project.id);
    expect(decisions.find((d) => d.kind === "plan")).toMatchObject({
      id: card.id,
      question: "The plan for Seen working",
      chosen: "Approved.",
      decidedByName: "J",
      path: null,
    });
    expect(decisions.find((d) => d.kind === "record")).toMatchObject({
      question: "A plain static page, no build step",
      // W8-guide-3 (ADR 0121): the plan's decision record is named by the day it was made.
      chosen: "docs/decisions/2026-03-05-plain-static-page.md",
      path: "docs/decisions/2026-03-05-plain-static-page.md",
      decidedByName: null,
    });
  }, 120_000);
});

describe("the UI client against the real daemon: Cancel in the first moment of 'Being reviewed' (stops, L-8)", () => {
  it("the review stops at once: no critic call after the Cancel, its files leave the folder, the line is true", async () => {
    // Live check of phase C (2026-11-02), c9b: Cancel pressed about 0.1 s into "Being
    // reviewed" (the page was being opened in a browser): the kill switch stopped the review,
    // yet two critic calls ran after it to an accept ($0.03), and credits.html stayed in
    // Files about 6 s, until the review ended. 3 s in, it worked. The critic's own run never
    // got the review's signal: only a run already going was stopped.
    let release: () => void = () => undefined;
    let trying = false;
    const { rt, client, criticCalls } = await composeWithRolePlayer(
      {},
      {
        tryIt: {
          tryPages: (req) => {
            trying = true;
            // Opening the page takes a while; it ends when the test lets it.
            return new Promise((resolve) => {
              release = () =>
                resolve({
                  tried: req.pages.map((page) => ({
                    what: `opened ${page} in a browser`,
                    target: page,
                    ok: true,
                    blocking: false,
                    output: `opened ${page}`,
                    screenshots: [],
                  })),
                });
            });
          },
        },
      },
    );
    try {
      const project = await client.createProject({ name: "Quote page", goal: "Credits" });
      const page = await client.createTask(project.id, {
        title: "Credits page in credits.html",
        outcome: "credits.html names who made the page",
        riskTier: 1,
        specialist: "coder",
      });
      const agentId = (await client.agents())[0]?.id ?? "";
      const started = await client.startSession({ agentId, projectId: project.id });
      const row = async () => (await client.tasks(project.id)).find((t) => t.id === page.id);
      await eventually(
        async () => trying && (await row())?.display?.label === "Being reviewed",
        "the task to read Being reviewed",
        async () => `${(await row())?.status}`,
        30_000,
      );
      const files = async () => (await client.projectFiles(project.id)).entries.map((e) => e.path);
      expect(await files()).toContain("credits.html");
      // The row's Cancel, as the Tasks tab sends it.
      const shown = await row();
      const cancelled = await client.taskAction(page.id, {
        version: shown?.version ?? 0,
        action: "cancel",
      });
      expect(cancelled.change?.sentence).toMatch(
        /^Cancelled "Credits page in credits\.html": its review stopped and its changes are removed/,
      );
      // The browser step ends; the review must not go on to the critic's model.
      release();
      await eventually(
        async () => (await client.session(started.session?.id ?? "")).status !== "running",
        "the session to end",
        async () => `${(await row())?.status}, ${criticCalls.length} critic calls`,
        30_000,
      );
      expect(criticCalls).toHaveLength(0);
      expect((await row())?.display?.label).toBe("Cancelled");
      expect(await files()).not.toContain("credits.html");
      const detail = await client.task(page.id);
      expect(detail.review).toBeNull();
    } finally {
      await rt.close();
    }
  }, 120_000);
});

describe("the UI client against the real daemon: 'Skip the … task' in Chat cancels it (stops, L-10)", () => {
  it("read back as a cancel; Yes cancels it with the line the row's Cancel gives", async () => {
    // Live check of phase C (2026-11-02): "Skip the Credits page task" while it ran was read
    // back as 'Stop "Credits page in credits.html"? Its run stops now and it is paused', and
    // Yes left it "Paused by you".
    // Each specialist reply waits a minute, so the task stays Running while the chat is used.
    const { rt, client } = await composeWithRolePlayer({ FORERUNNER_BENCH_DELAY_MS: "60000" });
    try {
      const me = await client.me();
      const agentId = (await client.agents())[0]?.id ?? "";
      const project = await client.createProject({ name: "Quote page", goal: "Credits" });
      const page = await client.createTask(project.id, {
        title: "Credits page in credits.html",
        outcome: "credits.html names who made the page",
        riskTier: 1,
        specialist: "coder",
      });
      const started = await client.startSession({ agentId, projectId: project.id });
      const row = async () => (await client.tasks(project.id)).find((t) => t.id === page.id);
      await eventually(
        async () => (await row())?.display?.label === "Running",
        "the task to run",
        async () => `${(await row())?.status}`,
        30_000,
      );
      const say = (text: string) =>
        client.chat({
          humanId: me.id,
          agentId,
          projectId: project.id,
          projectTab: true,
          text,
          source: "text",
        });
      const asked = await say("Skip the Credits page task");
      expect(asked.pendingConfirmation?.readback).toBe(
        'Cancel "Credits page in credits.html"? Drops it. Its run stops and its changes are removed; Undo restores them unless the files changed.',
      );
      const yes = await say("yes");
      expect(yes.actions.map((a) => a.kind)).toEqual(["task.transition"]);
      // The same line as the row's Cancel (`POST /tasks/:id/action` with "cancel").
      expect(yes.reply).toBe(
        'Cancelled "Credits page in credits.html": its run stopped and its changes are removed; Undo restores them unless the files changed.',
      );
      expect((await row())?.display?.label).toBe("Cancelled");
      await eventually(
        async () => (await client.session(started.session?.id ?? "")).status !== "running",
        "the session to end",
        async () => `${(await row())?.status}`,
        30_000,
      );
    } finally {
      await rt.close();
    }
  }, 120_000);
});

describe("the UI client against the real daemon: Cancel promises a removal only while a review goes on (stops, L-7)", () => {
  it("a task being reviewed says whether its review goes on here; the chat's read-back and the line follow it", async () => {
    // Live check of phase C (2026-11-02): a task left "Being reviewed" with no review going
    // on (Forerunner had closed during it) got the Cancel dialog "Drops it. Its review stops
    // now and what it changed is removed; Undo brings it back." and nothing was removed. The
    // dialog was worded from the status, while only a review going on is stopped.
    // The critic's replies wait a minute: one task's review goes on while the test looks.
    const { rt, client } = await composeWithRolePlayer({
      FORERUNNER_BENCH_CRITIC_DELAY_MS: "60000",
    });
    try {
      const me = await client.me();
      const agentId = (await client.agents())[0]?.id ?? "";
      const project = await client.createProject({ name: "Garden club", goal: "Pages" });
      const running = await client.createTask(project.id, {
        title: "About page in about.html",
        outcome: "about.html tells the club's story",
        riskTier: 1,
        specialist: "coder",
        priority: "high",
      });
      // Left in review with no review going on here (what a closed Forerunner left before
      // L-1, or another computer's session).
      const left = await rt.store.task.insert({
        project_id: project.id,
        title: "Contact page in contact.html",
        outcome: "contact.html says how to reach the club",
        acceptance_criteria: ["contact.html exists"],
        risk_tier: 1,
        status: "in_review",
        priority: 1,
        specialist: "coder",
        reason: "Wrote contact.html.",
      } as never);
      const started = await client.startSession({ agentId, projectId: project.id });
      const view = async (id: string) => (await client.tasks(project.id)).find((t) => t.id === id);
      await eventually(
        async () => (await view(running.id))?.display?.label === "Being reviewed",
        "the About page's review to begin",
        async () => `${(await view(running.id))?.status}`,
        30_000,
      );
      // Its review goes on here; the other one's does not.
      expect((await view(running.id))?.display?.live).toBe(true);
      const idle = await view(left.id);
      expect(idle?.display?.label).toBe("Being reviewed");
      expect(idle?.display?.live).toBe(false);
      // The drawer reads the same view.
      expect((await client.task(left.id)).task.display?.live).toBe(false);
      // Chat's read-back promises nothing about its files; the reviewed one says its review stops.
      const say = (text: string) =>
        client.chat({
          humanId: me.id,
          agentId,
          projectId: project.id,
          projectTab: true,
          text,
          source: "text",
        });
      expect((await say("cancel the Contact page task")).pendingConfirmation?.readback).toBe(
        'Cancel "Contact page in contact.html"? Drops it.',
      );
      expect((await say("no")).reply).toBe("All right, nothing was changed.");
      expect((await say("cancel the About page task")).pendingConfirmation?.readback).toBe(
        'Cancel "About page in about.html"? Drops it. Its review stops and its changes are removed; Undo restores them unless the files changed.',
      );
      expect((await say("no")).reply).toBe("All right, nothing was changed.");
      // The row's Cancel on the one with nothing going on: the line says only that.
      const cancelled = await client.taskAction(left.id, {
        version: idle?.version ?? 0,
        action: "cancel",
      });
      expect(cancelled.change?.sentence).toBe('Cancelled "Contact page in contact.html".');
      // Stop now during the review: the task is Ready again, with nothing going on for it.
      await client.stopSession(started.session?.id ?? "");
      await eventually(
        async () => (await client.session(started.session?.id ?? "")).status !== "running",
        "the session to end",
        async () => `${(await view(running.id))?.status}`,
        30_000,
      );
      const after = await view(running.id);
      expect(after?.display?.label).toBe("Ready");
      expect(after?.display?.live).toBeUndefined();
    } finally {
      await rt.close();
    }
  }, 120_000);

  it("a task with a pull request: the chat's read-back says its pull request stays open, as the Yes line and the row's Cancel do", async () => {
    // Review of fix/stops: every task of a GitHub project carries its pull request from the
    // end of its run, before its review. "skip the About page task" during the review read back
    // 'It is dropped; its review stops now and what it changed is removed.', and Yes said
    // 'its review stopped; its pull request stays open.' (nothing is removed).
    const { rt, client } = await composeWithRolePlayer({
      FORERUNNER_BENCH_CRITIC_DELAY_MS: "60000",
    });
    try {
      const me = await client.me();
      const agentId = (await client.agents())[0]?.id ?? "";
      const project = await client.createProject({ name: "Garden club", goal: "Pages" });
      const page = await client.createTask(project.id, {
        title: "About page in about.html",
        outcome: "about.html tells the club's story",
        riskTier: 1,
        specialist: "coder",
      });
      const started = await client.startSession({ agentId, projectId: project.id });
      const view = async () => (await client.tasks(project.id)).find((t) => t.id === page.id);
      await eventually(
        async () => (await view())?.display?.label === "Being reviewed",
        "the About page's review to begin",
        async () => `${(await view())?.status}`,
        30_000,
      );
      // Its pull request, as the runner records it for a repository project.
      await rt.store.task.patch(page.id, { pr_url: "https://github.test/o/garden/pull/3" });
      const shown = await view();
      expect(shown?.prUrl).toBe("https://github.test/o/garden/pull/3");
      expect(shown?.display?.live).toBe(true);
      const say = (text: string) =>
        client.chat({
          humanId: me.id,
          agentId,
          projectId: project.id,
          projectTab: true,
          text,
          source: "text",
        });
      // L3-github-10 (run L3): the pull request is named, with what to do about it.
      expect((await say("skip the About page task")).pendingConfirmation?.readback).toBe(
        'Cancel "About page in about.html"? Drops it. Its review stops now; #3 stays open on GitHub: close it there if you do not want it.',
      );
      const yes = await say("yes");
      expect(yes.actions.map((a) => a.kind)).toEqual(["task.transition"]);
      expect(yes.reply).toBe(
        'Cancelled "About page in about.html": its review stopped; #3 stays open on GitHub: close it there if you do not want it.',
      );
      expect((await view())?.display?.label).toBe("Cancelled");
      await eventually(
        async () => (await client.session(started.session?.id ?? "")).status !== "running",
        "the session to end",
        async () => `${(await view())?.status}`,
        30_000,
      );
    } finally {
      await rt.close();
    }
  }, 120_000);
});

describe("w15-tail, wave 15 run B: a removed project starts nothing (W15B-02)", () => {
  const REMOVED = 'The project "Garden club" was removed, so nothing of it runs.';
  /** A call the test holds: `reached` once the stand-in got it, nothing answers until `release`. */
  function gate() {
    let reached!: () => void;
    let release!: () => void;
    const was = new Promise<void>((r) => {
      reached = r;
    });
    const released = new Promise<void>((r) => {
      release = r;
    });
    return { reached: was, arrive: () => reached(), released, release: () => release() };
  }
  type Gate = ReturnType<typeof gate>;
  /** The stand-in model with the first intake or specialist call held at a gate. */
  function gatedPlayer(gates: { intake?: Gate; specialist?: Gate }) {
    const player = createRolePlayer(
      benchOptionsFromEnv(
        { FORERUNNER_BENCH_DELAY_MS: "0" },
        new ModelCallLog({ file: join(mkdtempSync(join(tmpdir(), "fr-w15-tail-")), "c.jsonl") }),
      ),
    );
    const stream = player.stream.bind(player);
    player.stream = (req) => {
      const role = detectRole(req).role;
      const g = role === "intake" || role === "specialist" ? gates[role] : undefined;
      if (!g) return stream(req);
      gates[role as "intake" | "specialist"] = undefined;
      return (async function* () {
        g.arrive();
        await g.released;
        yield* stream(req);
      })();
    };
    return player;
  }
  /** A daemon on one home (sqlite on disk), composed again at will. */
  function persistedHome() {
    const home = mkdtempSync(join(tmpdir(), "fr-ui-real-w15-tail-removed-"));
    const env = { FORERUNNER_HOME: home };
    return {
      env,
      dirs: appDirs({ env }),
      stateUrl: `sqlite:${join(home, "state.sqlite")}`,
    };
  }
  /** New project as the dialog sends it, and the Changes row whose Undo removes it. */
  async function newProject(client: DaemonClient, extra: { brief?: string } = {}) {
    const before = (await client.changes({ limit: 200 })).map((c) => c.id);
    const created = await client.createProject({
      name: "Garden club",
      goal: "A page for the garden club",
      ...(extra.brief ? { brief: extra.brief, intake: true } : {}),
      switch: true,
    });
    const row = (await client.changes({ limit: 200 })).find(
      (c) => !before.includes(c.id) && c.projectId === created.id,
    );
    if (!row) throw new Error("no Changes row for the creation");
    return { project: created, creation: row };
  }
  const sessionsOf = async (rt: RuntimeApp, projectId: string) =>
    (await rt.store.session.list({ project_id: projectId } as never)).filter(
      (s) => s.summary !== "conversation" && !(s.plan as { intake?: unknown } | null)?.intake,
    );

  it("(a) the creation's Undo while the plan from the brief is being drafted: the plan is never filed for the removed project, also after a restart", async () => {
    const home = persistedHome();
    const intake = gate();
    let { rt, client } = await composeWithRolePlayer(
      {},
      { ...home, provider: gatedPlayer({ intake }) as never },
    );
    try {
      const me = (await client.me()).id;
      const { project, creation } = await newProject(client, {
        brief: "A one-page site for the garden club with the opening hours.",
      });
      await intake.reached;
      // The planning call is no session of the project's: the Undo goes through.
      const undone = await client.undoChange(creation.id);
      expect(undone.status).toBe("done");
      intake.release();
      await rt.intake.inFlight(project.id)?.catch(() => undefined);
      const plans = async (c: DaemonClient) =>
        (await c.inbox(me)).requests.filter((r) => r.projectId === project.id);
      // Before: the plan card was filed after the Undo, for a project that is gone.
      expect(await plans(client)).toEqual([]);
      expect(await rt.store.humanRequest.list({ project_id: project.id } as never)).toEqual([]);
      await rt.close();
      ({ rt, client } = await composeWithRolePlayer({}, home));
      expect(await plans(client)).toEqual([]);
      expect((await client.project(project.id)).status).toBe("archived");
    } finally {
      intake.release();
      await rt.close();
    }
  }, 120_000);

  it("(b) POST /sessions on a removed project is refused in one sentence before any session row, also after a restart; the chat's start says the same", async () => {
    const home = persistedHome();
    let { rt, client } = await composeWithRolePlayer({}, home);
    try {
      const me = (await client.me()).id;
      const agentId = (await client.agents())[0]?.id ?? "";
      const { project, creation } = await newProject(client);
      await client.createTask(project.id, {
        title: "Write the page in index.html",
        outcome: "index.html holds the page",
        riskTier: 1,
        specialist: "coder",
      });
      expect((await client.undoChange(creation.id)).status).toBe("done");
      expect((await client.project(project.id)).status).toBe("archived");
      // Before: the session started (and spent) on the removed project.
      await expect(client.startSession({ agentId, projectId: project.id })).rejects.toThrow(
        REMOVED,
      );
      expect(await sessionsOf(rt, project.id)).toEqual([]);
      // The chat's "start a session" on it (by its id) says the same at once.
      const said = await client.executeCommands({
        commands: [{ name: "session.start", params: { project: project.id } }],
        source: "ui",
      });
      expect(said.status).toBe("refused");
      expect(said.reason).toBe(REMOVED);
      expect(await sessionsOf(rt, project.id)).toEqual([]);
      await rt.close();
      ({ rt, client } = await composeWithRolePlayer({}, home));
      await expect(client.startSession({ agentId, projectId: project.id })).rejects.toThrow(
        REMOVED,
      );
      expect(await sessionsOf(rt, project.id)).toEqual([]);
      expect(me).toBeTruthy();
    } finally {
      await rt.close();
    }
  }, 120_000);

  it("(c) a removed project's kept credential wait: the wake starts nothing of it and drops the wait from the key, after a restart", async () => {
    const key = ["sk-ant-api03-", "w15tail", "6".repeat(40)].join(""); // not-a-secret
    const clock = new SimulatedClock("2026-11-09T08:00:00Z");
    const home = mkdtempSync(join(tmpdir(), "fr-ui-real-w15-tail-wake-"));
    const compose = async () => {
      const model = createRolePlayer(
        benchOptionsFromEnv(
          { FORERUNNER_BENCH_DELAY_MS: "0" },
          new ModelCallLog({ file: join(home, "model-calls.jsonl") }),
        ),
      );
      const standIn = messagesApiStandIn({ model, clock, answerFor: keyRule({}) });
      const rt = await composeRuntime({
        env: { FORERUNNER_HOME: home },
        dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
        config: null,
        clock,
        stateUrl: `sqlite:${join(home, "state.sqlite")}`,
        vault: new MemoryVault({ anthropic_api_key: key }),
        fetchImpl: standInFetch(standIn, {
          fallback: async () => new Response("not here", { status: 404 }),
        }),
        registryDir: REGISTRY,
        identity: { humanName: "J", timezone: "Europe/Zurich", agentName: "Alice" },
        appVersion: "0.0.0-ui-contract",
        sandboxDetection: NO_ENGINE,
        startServices: false,
      });
      const { app, token } = createDaemonApp(rt);
      const client = createClient(
        {
          baseUrl: "http://daemon.test",
          token,
          source: "env",
          installId: null,
          platform: null,
          shellVersion: null,
        },
        (input, init) => Promise.resolve(app.request(input, init)),
      );
      return { rt, client };
    };
    let { rt, client } = await compose();
    const waitsOnKey = async () => {
      const src = (await rt.store.billingSource.list({} as never, { limit: 20 })).find(
        (s) => s.kind === "api_key",
      );
      const list = Array.isArray(src?.limits.waiting) ? src.limits.waiting : [];
      return (list as { projectId: string }[]).map((w) => w.projectId);
    };
    try {
      const { project, creation } = await newProject(client);
      await client.createTask(project.id, {
        title: "Write the note",
        outcome: "The note is written",
        acceptanceCriteria: ["it is written"],
        priority: "medium",
        status: "ready",
        dependsOn: [],
        budgetUsdMicro: 0,
        specialist: "coder",
        riskTier: 0,
      });
      // The only key rests until 08:30 UTC; the person's Start is kept on the key for the reset
      // (d1109-starts-engine S-10, ADR 0118 point 10: before, a session ran to meet the wait).
      const src = (await rt.store.billingSource.list({} as never, { limit: 20 })).find(
        (s) => s.kind === "api_key",
      );
      if (!src) throw new Error("no api_key source");
      await rt.store.billingSource.patch(src.id, {
        limits: { ...src.limits, restingUntil: "2026-11-09T08:30:00Z" },
      });
      const agentId = (await client.agents())[0]?.id ?? "";
      const first = await client.startSession({ agentId, projectId: project.id });
      expect(first).toMatchObject({ result: "kept", session: null });
      expect(await waitsOnKey()).toEqual([project.id]);
      // The creation's Undo removes the project; its task stays ready, its wait on the key.
      expect((await client.undoChange(creation.id)).status).toBe("done");
      await rt.close();
      ({ rt, client } = await compose());
      // At the reset, the scheduler's tick wakes what waited: nothing of the removed project.
      clock.set(Date.parse("2026-11-09T08:31:00Z"));
      // Before: 1 (a session of the removed project started by itself and spent).
      expect(await rt.billing.waits.wake()).toBe(0);
      expect((await sessionsOf(rt, project.id)).map((s) => s.trigger)).toEqual([]);
      expect(await waitsOnKey()).toEqual([]);
      // The next tick finds nothing to try again.
      expect(await rt.billing.waits.wake()).toBe(0);
    } finally {
      await rt.kill.stop("all", "test over", { by: "you", freeze: false }).catch(() => undefined);
      await rt.close();
    }
  }, 120_000);

  it("(d) a removed project's handover schedule goes at the next tick, and a start from any trigger (its handover job, a credential's return) is refused with no session row, also after a restart", async () => {
    const home = persistedHome();
    let { rt, client } = await composeWithRolePlayer({}, { ...home, startServices: false });
    try {
      const agentId = (await client.agents())[0]?.id ?? "";
      const { project, creation } = await newProject(client);
      await client.createTask(project.id, {
        title: "Write the page in index.html",
        outcome: "index.html holds the page",
        riskTier: 1,
        specialist: "coder",
      });
      const row = await rt.store.project.mustGet(project.id);
      await rt.store.project.patch(project.id, {
        settings: { ...row.settings, handover: { enabled: true, day: 28, time: "23:00" } },
      });
      const handovers = () =>
        rt.scheduler
          .list()
          .filter((s) => s.id.startsWith("handover:"))
          .map((s) => s.projectId);
      await rt.scheduler.tick();
      expect(handovers()).toEqual([project.id]);
      expect((await client.undoChange(creation.id)).status).toBe("done");
      await rt.scheduler.tick();
      // Before: the archived row kept its monthly handover, which ran a session by itself.
      expect(handovers()).toEqual([]);
      const refused = async (req: Parameters<RuntimeApp["scheduler"]["requestStart"]>[0]) => {
        const entry = await rt.scheduler.requestStart(req);
        const outcome = await rt.scheduler.runOutcome(entry.id);
        return outcome && !outcome.ok ? errorMessage(outcome.error) : "ran";
      };
      expect(
        await refused({
          agentId: handoverAgentId(project.id),
          projectId: project.id,
          trigger: "schedule",
          reason: "monthly handover",
        }),
      ).toBe(REMOVED);
      expect(
        await refused({
          agentId,
          projectId: project.id,
          trigger: "budget_reset",
          reason: "a Claude credential it waited for can serve again",
        }),
      ).toBe(REMOVED);
      expect(await sessionsOf(rt, project.id)).toEqual([]);
      await rt.close();
      ({ rt, client } = await composeWithRolePlayer({}, { ...home, startServices: false }));
      await rt.scheduler.tick();
      expect(handovers()).toEqual([]);
      expect(
        await refused({ agentId, projectId: project.id, trigger: "message", reason: "chat" }),
      ).toBe(REMOVED);
      expect(await sessionsOf(rt, project.id)).toEqual([]);
    } finally {
      await rt.close();
    }
  }, 120_000);

  it("(e) the creation's Undo while a session of that project runs is refused with its sentence and changes nothing; once it ended, the Undo goes through", async () => {
    const home = persistedHome();
    const specialist = gate();
    const { rt, client } = await composeWithRolePlayer(
      {},
      { ...home, provider: gatedPlayer({ specialist }) as never },
    );
    try {
      const agentId = (await client.agents())[0]?.id ?? "";
      const { project, creation } = await newProject(client);
      await client.createTask(project.id, {
        title: "Write the page in index.html",
        outcome: "index.html holds the page",
        riskTier: 1,
        specialist: "coder",
      });
      const started = await client.startSession({ agentId, projectId: project.id });
      const sessionId = started.session?.id ?? "";
      await specialist.reached;
      const reason = "a session of Garden club is running. Stop it first";
      // Changes says why before any press; the press is refused with it.
      const listed = (await client.changes({ limit: 200 })).find((c) => c.id === creation.id);
      expect(listed?.undoable).toBe(false);
      expect(listed?.undoBlockedReason).toBe(reason);
      const refused = await client.undoChange(creation.id);
      expect(refused.status).toBe("refused");
      expect(refused.reason).toBe(reason);
      const still = await client.project(project.id);
      expect([still.status, still.name]).toEqual(["active", "Garden club"]);
      expect((await client.me()).activeProjectId).toBe(project.id);
      specialist.release();
      await eventually(
        async () => (await client.session(sessionId)).status !== "running",
        "the session to end (at least 60 s)",
        async () => (await client.session(sessionId)).status,
        60_000,
      );
      expect((await client.undoChange(creation.id)).status).toBe("done");
      expect((await client.project(project.id)).status).toBe("archived");
    } finally {
      specialist.release();
      await rt.close();
    }
  }, 120_000);

  it("(e, stopping after its task) the creation's Undo while a session of that project stops after its task says so; stopped now, the Undo goes through (review of fix/w15-tail)", async () => {
    // Review of fix/w15-tail (non-blocking): the line said "is running" for a session that was
    // stopping after its task (status paused, the session page's "Stopping after this task").
    // No restart here: a daemon that starts again ends the sessions the last one left (recovery).
    const { rt, client } = await composeWithRolePlayer({}, persistedHome());
    try {
      const agentId = (await client.agents())[0]?.id ?? "";
      const { project, creation } = await newProject(client);
      // A session of the project told "Stop after this task", as `session.pause` leaves it.
      const paused = await rt.store.session.insert({
        agent_id: agentId,
        project_id: project.id,
        trigger: "manual",
        plan: {},
        budget_cap_usd_micro: 1_000_000,
        step_cap: 100,
        spent_usd_micro: 0,
        steps: 0,
        status: "paused",
        summary: "",
        handoff: {},
        runner: "pc",
      });
      const reason =
        "a session of Garden club is stopping after its task. Stop it now, or wait for it to end";
      const listed = (await client.changes({ limit: 200 })).find((c) => c.id === creation.id);
      expect(listed?.undoable).toBe(false);
      expect(listed?.undoBlockedReason).toBe(reason);
      const refused = await client.undoChange(creation.id);
      expect(refused.status).toBe("refused");
      expect(refused.reason).toBe(reason);
      expect((await client.project(project.id)).status).toBe("active");
      await client.stopSession(paused.id);
      expect((await client.undoChange(creation.id)).status).toBe("done");
      expect((await client.project(project.id)).status).toBe("archived");
    } finally {
      await rt.close();
    }
  }, 120_000);
});

/**
 * d1109-oversize-start (U-089; the owner's D4 of 2026-11-09: "it should get a warning, but it
 * should get done anyway"). Before, a ready task whose estimate alone was more than the
 * session's work budget made the Start check say "Nothing can run within this budget" and
 * POST /sessions refused the start; now the check answers the larger task with its warning
 * (`oversized`) and the start runs it after the work that fits, with what is left.
 */
describe("d1109-oversize-start, run C", () => {
  /** A coder task of the project, ready, priced at `usd` (its own estimate). */
  const task = async (
    rt: RuntimeApp,
    client: DaemonClient,
    projectId: string,
    title: string,
    usd: number,
    priority: "high" | "medium" | "low" = "medium",
  ) => {
    const t = await client.createTask(projectId, {
      title,
      outcome: `${title} is done`,
      acceptanceCriteria: [],
      priority,
      status: "ready",
      dependsOn: [],
      budgetUsdMicro: 0,
      specialist: "coder",
      riskTier: 1,
    });
    await rt.store.task.patch(t.id, { est_cost_usd_micro: Math.round(usd * 1_000_000) });
    return t;
  };

  it("the only ready task is larger than the work budget: the check warns and is not blocked, POST /sessions starts a session that takes it and says so once", async () => {
    const { rt, client } = await composeWithRolePlayer({});
    try {
      const project = await client.createProject({ name: "Shop", goal: "A shop page" });
      const big = await task(rt, client, project.id, "Build the shop", 8);
      const check = await client.startCheck(project.id, { budgetUsdMicro: 2_000_000 });
      // Before: blocked "Nothing can run within this budget: ..." and Start off.
      expect(check.blocked).toBeNull();
      expect(check.runnable).toEqual([]);
      // d1116-budget-all (BA-6): its price holds its review part, $0.03 for a light review
      // (before: $8.00).
      expect(check.oversized).toEqual({
        taskId: big.id,
        title: "Build the shop",
        estimate: { usdMicro: 8_030_000 },
        room: { usdMicro: 1_600_000 },
        after: false,
        sentence:
          '"Build the shop" needs about $8.03, more than this session\'s work budget of $1.60: it works until that budget is used, keeps its work, and asks you to continue.',
        // d1109-oversize-pause (OP-0): nothing comes after it.
        comesAfter: [],
        afterSentence: null,
      });
      expect(check.overBudget.map((t) => [t.title, t.why])).toEqual([
        ["Build the shop", "oversized"],
      ]);
      // The start the Start dialog sends: no validation error, a session that runs it.
      const started = await client.startSession({
        agentId: rt.agent.id,
        projectId: project.id,
        trigger: "manual",
        budgetUsdMicro: 2_000_000,
      });
      expect(started.result).toBe("started");
      const sessionId = started.session?.id ?? "";
      expect(sessionId, JSON.stringify(started)).toBeTruthy();
      await eventually(
        async () =>
          !["planned", "running", "paused"].includes((await client.session(sessionId)).status),
        "the session to end (at least 10 s of real time)",
        async () => `${(await client.session(sessionId)).status}`,
        30_000,
      );
      const said = (await client.sessionEvents(sessionId))
        .filter((e) => e.audience === "person")
        .map((e) => e.text);
      // A01 (W8j-mgsk-leftcent): what is left when it takes the task is the whole $1.60 of the
      // check (the stand-in's planning spends nothing of the work budget).
      expect(
        said.filter((l) => l.startsWith('Took "Build the shop"')),
        said.join(" | "),
      ).toEqual([
        'Took "Build the shop", larger than this session\'s work budget, with about $1.60 left.',
      ]);
      const ended = await client.session(sessionId);
      expect(ended.summary ?? "").not.toContain("Nothing could run");
      expect(
        (await rt.store.run.forTask(big.id)).filter((r) => r.specialist !== "critic"),
      ).not.toHaveLength(0);
    } finally {
      await rt.close();
    }
  }, 90_000);

  it("with two tasks that fit first, the warning says what they leave; a second larger task comes after it", async () => {
    const { rt, client } = await composeWithRolePlayer({});
    try {
      const project = await client.createProject({ name: "Shop two", goal: "A shop page" });
      await task(rt, client, project.id, "Write the intro", 0.2, "high");
      await task(rt, client, project.id, "Write the about page", 0.2, "high");
      await task(rt, client, project.id, "Build the shop", 8);
      await task(rt, client, project.id, "Big two", 9, "low");
      const check = await client.startCheck(project.id, { budgetUsdMicro: 2_000_000 });
      expect(check.blocked).toBeNull();
      expect(check.runnable.map((t) => t.title)).toEqual([
        "Write the intro",
        "Write the about page",
      ]);
      // $1.60 less $0.46 (each task $0.20 and its review part $0.03, d1116-budget-all BA-6;
      // before: less $0.40, $1.20): $1.14.
      expect(check.oversized?.room).toEqual({ usdMicro: 1_140_000 });
      // d1109-oversize-pause (OP-0): the tasks before it by name, and the second larger task
      // after it (before: "after the other tasks", and "one_large" with 'one task that large
      // runs a session, so it waits for the next one.').
      expect(check.oversized?.sentence).toBe(
        '"Build the shop" needs about $8.03, more than this session\'s work budget of $1.60: after "Write the intro" and "Write the about page" it works with about $1.14, keeps its work, and asks you to continue.',
      );
      const second = check.overBudget.find((t) => t.title === "Big two");
      expect(second?.why).toBe("after_large");
      expect(second?.sentence).toBe(
        '"Big two" comes after it: it runs if "Build the shop" leaves budget, else in your next session.',
      );
    } finally {
      await rt.close();
    }
  }, 60_000);

  it("OS-5: GET /inbox: the plan card notes a task above the project's session work budget; a task that fits has none", async () => {
    const { rt, client } = await composeWithRolePlayer({ FORERUNNER_BENCH_PLAN: "research" });
    try {
      const me = await client.me();
      const brief =
        "Compare two static site generators and write a page that summarises them for a club website.";
      const project = await client.createProject({
        name: "Club plan",
        goal: goalFromBrief(brief),
        brief,
        intake: true,
      });
      await rt.intake.inFlight(project.id);
      const planTasks = async () =>
        (await client.inbox(me.id)).requests.find(
          (r) => r.projectId === project.id && r.status === "open",
        )?.planTasks ?? [];
      // Under the default session budget ($5.00) every task fits: no note.
      const first = await planTasks();
      expect(first.length).toBeGreaterThan(1);
      expect(first.every((t) => (t.oversized ?? null) === null)).toBe(true);
      // A session budget between the research task's figure and the others': the research
      // task (about ten times the others) is larger than a session's work budget.
      const research = first.find((t) => t.specialist === "researcher");
      const others = first.filter((t) => t !== research && (t.estimateUsdMicro ?? 0) > 0);
      const big = research?.estimateUsdMicro ?? 0;
      const small = Math.max(...others.map((t) => t.estimateUsdMicro ?? 0));
      expect(big).toBeGreaterThan(small);
      const work = Math.floor((big + small) / 2);
      const row = await rt.store.project.mustGet(project.id);
      await rt.store.project.patch(project.id, {
        settings: { ...row.settings, session_cap_usd_micro: Math.ceil(work / 0.8) },
      });
      const after = await planTasks();
      const workUsd = Math.floor(Math.ceil(work / 0.8) * 0.8);
      const note = `More than a session's work budget ($${(workUsd / 1_000_000).toFixed(2)}): it pauses with its work kept and asks you to continue.`;
      expect(after.find((t) => t.specialist === "researcher")?.oversized).toBe(note);
      expect(
        after.filter((t) => t.specialist !== "researcher").map((t) => t.oversized ?? null),
      ).toEqual(after.filter((t) => t.specialist !== "researcher").map(() => null));
    } finally {
      await rt.close();
    }
  }, 120_000);

  it("OS-6: 'start a session' in the chat reads the warning back with its question, and Yes starts the session (never refused)", async () => {
    const { rt, client } = await composeWithRolePlayer({});
    try {
      const project = await client.createProject({ name: "Shop chat", goal: "A shop page" });
      // $8.00 against the default session's work budget ($4.00 of its $5.00).
      await task(rt, client, project.id, "Build the shop", 8);
      const me = await client.me();
      const say = (text: string) =>
        client.chat({
          humanId: me.id,
          agentId: rt.agent.id,
          projectId: project.id,
          projectTab: true,
          text,
          source: "text",
        });
      const asked = await say("start a session");
      // Before: refused with "Nothing can run within this budget: "Build the shop" needs ...".
      expect(asked.reply).not.toMatch(/Nothing can run/);
      expect(asked.pendingConfirmation?.readback).toBe(
        'Start a session on Shop chat (up to $5.00)? "Build the shop" needs more than its work budget of $4.00: it pauses with its work kept and asks you to continue.',
      );
      const yes = await say("yes");
      expect(yes.reply).toMatch(/^Started a session on Shop chat/);
      const started = (await client.sessions({ projectId: project.id }))[0];
      expect(started).toBeDefined();
      await eventually(
        async () =>
          !["planned", "running", "paused"].includes(
            (await client.session(started?.id ?? "")).status,
          ),
        "the started session to end (at least 10 s of real time)",
        async () => (await client.session(started?.id ?? "")).status,
        30_000,
      );
    } finally {
      await rt.close();
    }
  }, 90_000);
});

describe("d1109-sessions, run C", () => {
  /**
   * A project lists its sessions (the owner's decision D2 of 2026-11-09, ADR 0116): the bench's
   * stand-in (the role-player) on a home on disk, so the same home can be composed again; its
   * model calls can be held per task title, as a session the person watches mid-task.
   */
  async function world(env: Record<string, string> = {}) {
    const home = mkdtempSync(join(tmpdir(), "fr-ui-real-d1109-sessions-"));
    const bench = benchOptionsFromEnv(
      { FORERUNNER_BENCH_DELAY_MS: "0", ...env },
      new ModelCallLog({ file: join(home, "model-calls.jsonl") }),
    );
    const provider = createRolePlayer(bench);
    const holds = new Map<string, Promise<void>>();
    /** Calls of a held title that still go through before the hold (`hold(title, after)`). */
    const passes = new Map<string, number>();
    const stream = provider.stream.bind(provider);
    provider.stream = (req) => {
      const label = req.origin?.label ?? "";
      const held = [...holds.entries()].find(([title]) => label.includes(` on ${title}`));
      if (!held) return stream(req);
      const [title, hold] = held;
      const left = passes.get(title) ?? 0;
      if (left > 0) {
        passes.set(title, left - 1);
        return stream(req);
      }
      return (async function* () {
        await hold;
        yield* stream(req);
      })();
    };
    const hold = (title: string, after = 0) => {
      passes.set(title, after);
      let open = () => {};
      holds.set(
        title,
        new Promise<void>((r) => {
          open = r;
        }),
      );
      return () => {
        holds.delete(title);
        open();
      };
    };
    const open = async (opts: { recover?: boolean } = {}) => {
      const rt = await composeRuntime({
        env: { FORERUNNER_HOME: home },
        dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
        config: null,
        clock: new SystemClock(),
        stateUrl: `sqlite:${join(home, "state.sqlite")}`,
        vault: new MemoryVault(),
        provider,
        registryDir: REGISTRY,
        identity: { humanName: "J", timezone: "Europe/Zurich", agentName: "Alice" },
        appVersion: "0.0.0-ui-contract",
        sandboxDetection: NO_ENGINE,
        ...(opts.recover !== undefined ? { recoverSessions: opts.recover } : {}),
      });
      const { app, token } = createDaemonApp(rt);
      const client = createClient(
        {
          baseUrl: "http://daemon.test",
          token,
          source: "env",
          installId: null,
          platform: null,
          shellVersion: null,
        },
        (input, init) => Promise.resolve(app.request(input, init)),
      );
      return { rt, client, app, token };
    };
    return { open, bench, hold, home };
  }

  const ENDED_STATES = ["completed", "stopped", "failed", "killed"];
  const endOf = async (client: DaemonClient, sessionId: string) => {
    await eventually(
      async () => ENDED_STATES.includes((await client.session(sessionId)).status),
      `session ${sessionId} to end`,
      async () => (await client.session(sessionId)).status,
      30_000,
    );
    return client.session(sessionId);
  };
  /** The project's sessions until none works; the newest one's id. */
  const allEnded = async (client: DaemonClient, projectId: string) =>
    eventually(
      async () =>
        (await client.sessions({ projectId })).every((s) => ENDED_STATES.includes(s.status)),
      "every session of the project to end",
      async () => JSON.stringify((await client.sessions({ projectId })).map((s) => s.status)),
      30_000,
    );
  const ID = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/;
  const readsPlain = (view: ProjectSessionsViewT) => {
    const said = JSON.stringify(
      [...view.working, ...view.rows].map((r) => [
        r.gist,
        r.countsWords,
        r.endedWords,
        r.spentWords,
        r.startedBy,
      ]),
    );
    expect(said).not.toMatch(ID);
    expect(said).not.toMatch(/intake|USD|needs_human|in_progress|budget_exceeded/);
  };
  const BRIEF = "A page that shows a quote.";

  it("SL-4, SL-8, SL-10: the list of a project's sessions, newest first, a page at a time, the same after a restart", async () => {
    const w = await world();
    const first = await w.open();
    let { rt, client } = first;
    try {
      const me = await client.me();
      const agentId = (await client.agents())[0]?.id ?? "";
      // The plan from the brief: a planning call of its own, then Approve and start.
      const project = await client.createProject({
        name: "Quote page",
        goal: "A quote page",
        brief: BRIEF,
        intake: true,
      });
      await rt.intake.inFlight(project.id);
      const planningRow = (await client.sessions({ projectId: project.id }))[0];
      // SL-10: the planning call's page carries its words, never "intake: Quote page (…)".
      const drafted = await client.session(planningRow?.id ?? "");
      expect(drafted.planning).toBe(true);
      expect(drafted.statusText).toBe("Plan drafted");
      expect(drafted.summary).toMatch(
        /^Drafted a plan of \d tasks?; it waits for your approval\.$/,
      );
      const card = (await client.inbox(me.id)).requests.find(
        (r) => r.projectId === project.id && r.status === "open",
      );
      const planned = Number(/plan of (\d)/.exec(drafted.summary)?.[1]);
      await client.answerRequest(card?.id ?? "", {
        version: card?.version ?? 0,
        answer: "Approve and start",
      });
      await eventually(
        async () => (await client.sessions({ projectId: project.id })).length >= 2,
        "Approve and start's session",
        async () => "",
        20_000,
      );
      await allEnded(client, project.id);
      const doneSession = (await client.sessions({ projectId: project.id })).find(
        (s) => !s.planning,
      );
      expect((await client.session(planningRow?.id ?? "")).summary).toBe(
        `Drafted a plan of ${planned} ${planned === 1 ? "task" : "tasks"}; you approved it.`,
      );
      // A session the person stops mid-task, before anything finished.
      await client.createTask(project.id, {
        title: "Write the notes in notes.md",
        outcome: "notes.md exists",
        riskTier: 1,
        specialist: "coder",
      });
      const releaseNotes = w.hold("Write the notes in notes.md");
      const stoppedStart = await client.startSession({ agentId, projectId: project.id });
      const stoppedId = stoppedStart.session?.id ?? "";
      await eventually(
        async () => (await rt.store.run.forSession(stoppedId)).length > 0,
        "the stopped session's run to begin",
        async () => (await client.session(stoppedId)).status,
        20_000,
      );
      await client.stopSession(stoppedId);
      releaseNotes();
      await endOf(client, stoppedId);
      // An automatic start that found nothing: not listed, not counted.
      const empty = await rt.store.session.insert({
        agent_id: rt.agent.id,
        project_id: project.id,
        trigger: "schedule",
        status: "planned",
        summary: "",
        handoff: {},
        runner: "pc",
      });
      const emptyRunning = await rt.store.session.setStatus(empty.id, empty.version, "running");
      await rt.store.session.setStatus(emptyRunning.id, emptyRunning.version, "completed", {
        handoff: { stop_reason: "nothing_runnable" } as never,
      });
      // One held mid-task, the first it runs.
      const third = await client.createTask(project.id, {
        title: "Task 3",
        outcome: "three.md exists",
        riskTier: 1,
        specialist: "coder",
        priority: "high",
      });
      const releaseThird = w.hold("Task 3");
      const heldStart = await client.startSession({ agentId, projectId: project.id });
      const heldId = heldStart.session?.id ?? "";
      await eventually(
        async () => (await rt.store.run.forSession(heldId)).some((r) => r.task_id === third.id),
        "the held session to run Task 3",
        async () => (await client.session(heldId)).status,
        20_000,
      );
      const view = await client.projectSessions(project.id);
      expect(view.working.map((r) => r.id)).toEqual([heldId]);
      // d1109-run-visible: the working row says what runs now in the run indicator's words (the
      // header's bar, Home, the Overview); it read 'Working on "Task 3" (2 of 4 done)'.
      expect(view.working[0]).toMatchObject({
        gist: 'Quote page · the coder works on "Task 3"',
        durationMs: null,
        working: true,
        endedWords: null,
      });
      // w8i-words-nc (W8e-left-73): no amount while it has spent nothing (before: "$0.00 so far").
      expect(view.working[0]?.spentWords).toMatch(/^((\$\d+\.\d{2}|less than \$0\.01) so far)?$/);
      expect(view.working[0]?.spentWords).not.toContain("$0.00");
      expect(view.rows.map((r) => r.id)).toEqual([stoppedId, doneSession?.id, planningRow?.id]);
      expect(view.count).toBe(4);
      expect(view).not.toHaveProperty("total");
      const [stopped, done, planning] = view.rows;
      expect(stopped).toMatchObject({
        gist: "Nothing finished.",
        countsWords: "",
        endedWords: "Stopped by you",
        working: false,
        planning: false,
      });
      expect(done?.gist).toMatch(new RegExp(`^Did ${planned} tasks?: "`));
      expect(done).toMatchObject({
        countsWords: `${planned} done`,
        endedWords: "Done",
        startedBy: null,
      });
      expect(done?.durationMs).toBeGreaterThanOrEqual(0);
      expect(planning).toMatchObject({
        gist: `Drafted a plan of ${planned} ${planned === 1 ? "task" : "tasks"}; you approved it.`,
        planning: true,
        endedWords: null,
      });
      // The stand-in pays from no credential: the figure alone.
      // w8i-words-nc (W8e-left-73): a session that spent nothing names no amount ("$0.00" before).
      for (const r of view.rows)
        expect(r.spentWords).toMatch(/^(\$\d+\.\d{2}|less than \$0\.01)?$/);
      readsPlain(view);
      // SL-8: the Overview counts what the list holds.
      expect((await client.projectSummary(project.id)).sessionCount).toBe(4);
      // A page at a time, in order, the last with no next.
      const paged: string[] = [];
      let before: string | null = null;
      for (let i = 0; i < 5; i++) {
        const page = await client.projectSessions(project.id, { limit: 1, before });
        paged.push(...page.rows.map((r) => r.id));
        if (i > 0) expect(page.working).toEqual([]);
        if (!page.next) break;
        before = page.next;
      }
      expect(paged).toEqual(view.rows.map((r) => r.id));
      const firstPage = await client.projectSessions(project.id, { limit: 1 });
      // SL-10: GET /sessions carries the planning words too.
      const listed = await client.sessions({ projectId: project.id });
      expect(JSON.stringify(listed.map((s) => [s.summary, s.statusText]))).not.toMatch(/intake/);
      // Refusals in one sentence, no stack.
      const missing = await client.projectSessions("no-such-project").catch((e: unknown) => e);
      expect(missing).toBeInstanceOf(ApiError);
      expect((missing as ApiError).status).toBe(404);
      // w8f-own-devices-tail (W8e-left-38): the one sentence every route gives for it.
      expect((missing as ApiError).message).toBe(NO_SUCH_PROJECT);
      const bad = await client
        .projectSessions(project.id, { before: "not-a-cursor" })
        .catch((e: unknown) => e);
      expect((bad as ApiError).status).toBe(400);
      expect((bad as ApiError).message).toBe(
        "This list cannot go on from there. Open Sessions again.",
      );
      expect((bad as ApiError).message).not.toMatch(/at \w+ \(|Error:/);

      // Stop the held one and close; the same home composed again reads the same list.
      await client.stopSession(heldId);
      releaseThird();
      await endOf(client, heldId);
      const beforeRestart = await client.projectSessions(project.id);
      await rt.close();
      ({ rt, client } = await w.open());
      const afterRestart = await client.projectSessions(project.id);
      expect(afterRestart).toEqual(beforeRestart);
      // A cursor taken before the restart (after the stopped session, while the held one still
      // worked) goes on after it, from where it was: the session that ended since is newer.
      expect(beforeRestart.rows.map((r) => r.id)).toEqual([
        heldId,
        stoppedId,
        doneSession?.id,
        planningRow?.id,
      ]);
      const next = await client.projectSessions(project.id, {
        limit: 1,
        before: firstPage.next,
      });
      expect(next.rows.map((r) => r.id)).toEqual([doneSession?.id]);
      expect((await client.projectSummary(project.id)).sessionCount).toBe(4);
    } finally {
      await rt.close();
    }
  }, 120_000);

  it("SL-5: one figure per session, the ledger's as booked, read when shown: a late booking and a restart change no screen apart", async () => {
    const w = await world();
    let { rt, client } = await w.open();
    try {
      const agentId = (await client.agents())[0]?.id ?? "";
      const project = await client.createProject({ name: "Figures", goal: "One figure" });
      await client.createTask(project.id, {
        title: "Write the page in index.html",
        outcome: "index.html exists",
        riskTier: 1,
        specialist: "coder",
      });
      const started = await client.startSession({ agentId, projectId: project.id });
      const sessionId = started.session?.id ?? "";
      await endOf(client, sessionId);
      const three = async () => {
        const row = (await client.projectSessions(project.id)).rows.find((r) => r.id === sessionId);
        const page = await client.session(sessionId);
        const last = (await client.projectSummary(project.id)).lastSession;
        const booked = await rt.store.costLedger.sum({ sessionId });
        return { row, page, last, booked };
      };
      const usdIn = (text: string | undefined) => {
        const m = /\$(\d+\.\d{2})\.\s*$/.exec(text ?? "");
        return m ? Math.round(Number(m[1]) * 100) : null;
      };
      // The figure said is the exact amount to the nearest cent.
      const cents = (micro: number) => Math.round(micro / 10_000);
      const check = async () => {
        const t = await three();
        expect(t.row?.spent.usdMicro).toBe(t.booked.usd_micro);
        expect(t.page.spent.usdMicro).toBe(t.booked.usd_micro);
        expect(t.last?.id).toBe(sessionId);
        expect(usdIn(t.last?.summary)).toBe(cents(t.booked.usd_micro));
        expect(usdIn(t.page.summary)).toBe(cents(t.booked.usd_micro));
        return t;
      };
      const before = await check();
      expect(before.booked.entries).toBeGreaterThan(0);
      // A stopped run's usage booked after the end (R-lateusage books it to the session's
      // ledger): every screen follows, the stored texts stay as they were written.
      const storedRow = await rt.store.session.mustGet(sessionId);
      const storedCache = JSON.stringify(
        ((await rt.store.project.mustGet(project.id)).summary_cache as { last_session?: unknown })
          .last_session,
      );
      const run = (await rt.store.run.forSession(sessionId))[0];
      await rt.store.costLedger.record({
        human_id: rt.human.id,
        agent_id: rt.agent.id,
        project_id: project.id,
        session_id: sessionId,
        task_id: run?.task_id ?? null,
        run_id: run?.id ?? null,
        kind: "api",
        usd_micro: 20_000,
        model: "fake",
      });
      const late = await check();
      expect(late.booked.usd_micro).toBe(before.booked.usd_micro + 20_000);
      expect(late.row?.spentWords).toBe(`$${(cents(late.booked.usd_micro) / 100).toFixed(2)}`);
      expect((await rt.store.session.mustGet(sessionId)).summary).toBe(storedRow.summary);
      expect(
        JSON.stringify(
          ((await rt.store.project.mustGet(project.id)).summary_cache as { last_session?: unknown })
            .last_session,
        ),
      ).toBe(storedCache);
      // After a restart, the same.
      await rt.close();
      ({ rt, client } = await w.open());
      const again = await check();
      expect(again.row).toEqual(late.row);
      // A row from before run C (its text has no such sentence): shown as stored.
      const old = await rt.store.session.insert({
        agent_id: rt.agent.id,
        project_id: project.id,
        trigger: "manual",
        status: "planned",
        summary: "",
        handoff: {},
        runner: "pc",
      });
      await rt.store.run.insert({ session_id: old.id, specialist: "coder", model: "fake" });
      const oldRunning = await rt.store.session.setStatus(old.id, old.version, "running");
      await rt.store.session.setStatus(oldRunning.id, oldRunning.version, "completed", {
        summary: "Did 1 task. Spent $0.04 in all.",
        handoff: { done: [], stop_reason: "completed" } as never,
      });
      await rt.store.costLedger.record({
        human_id: rt.human.id,
        project_id: project.id,
        session_id: old.id,
        kind: "api",
        usd_micro: 40_000,
        model: "fake",
      });
      expect((await client.session(old.id)).summary).toBe("Did 1 task. Spent $0.04 in all.");
      expect((await client.session(old.id)).spent.usdMicro).toBe(40_000);
    } finally {
      await rt.close();
    }
  }, 120_000);

  it("SL-9: the session page lists the tasks it worked on, what each did there and what it is now, each with its amount from the ledger", async () => {
    const w = await world({ FORERUNNER_BENCH_FAIL_MODE: "error" });
    const { rt, client } = await w.open();
    try {
      const me = await client.me();
      const agentId = (await client.agents())[0]?.id ?? "";
      const project = await client.createProject({ name: "Two tasks", goal: "Two pages" });
      const a = await client.createTask(project.id, {
        title: "Write page A in a.html",
        outcome: "a.html exists",
        riskTier: 1,
        specialist: "coder",
        priority: "high",
      });
      const b = await client.createTask(project.id, {
        title: "Write page B in b.html",
        outcome: "b.html exists",
        riskTier: 1,
        specialist: "coder",
      });
      w.bench.fail.push("Write page B");
      const s1 = (await client.startSession({ agentId, projectId: project.id })).session?.id ?? "";
      await endOf(client, s1);
      expect((await client.tasks(project.id)).find((t) => t.id === b.id)?.status).toBe("failed");
      // Try again on its card makes it ready again (d1109-starts-engine S-2: it starts nothing);
      // the person's Start runs it, and this time it works.
      w.bench.fail.length = 0;
      const card = (await client.inbox(me.id)).requests.find(
        (r) => r.taskId === b.id && r.status === "open",
      );
      await client.answerRequest(card?.id ?? "", {
        version: card?.version ?? 0,
        answer: "Try again",
      });
      expect(await client.sessions({ projectId: project.id })).toHaveLength(1);
      await client.startSession({ agentId, projectId: project.id });
      await eventually(
        async () => (await client.sessions({ projectId: project.id })).length >= 2,
        "the second session",
        async () => "",
        20_000,
      );
      await allEnded(client, project.id);
      const s2 =
        (await client.sessions({ projectId: project.id })).find((s) => s.id !== s1)?.id ?? "";
      const first = await client.sessionTasks(s1);
      expect(first.tasks.map((t) => [t.title, t.here, t.now])).toEqual([
        ["Write page A in a.html", "Done", null],
        ["Write page B in b.html", "Failed", "Done"],
      ]);
      const second = await client.sessionTasks(s2);
      expect(second.tasks.map((t) => [t.title, t.here, t.now])).toEqual([
        ["Write page B in b.html", "Done", null],
      ]);
      for (const [sessionId, view] of [
        [s1, first],
        [s2, second],
      ] as const)
        for (const t of view.tasks) {
          const booked = await rt.store.costLedger.sum({ sessionId, taskId: t.id });
          expect(t.spent.usdMicro).toBe(booked.usd_micro);
          expect(t.projectId).toBe(project.id);
        }
      expect(first.tasks[0]?.id).toBe(a.id);
      // Unknown session: 404.
      const missing = await client.sessionTasks("no-such-session").catch((e: unknown) => e);
      expect((missing as ApiError).status).toBe(404);
    } finally {
      await rt.close();
    }
  }, 120_000);

  it("SL-10: a planning call that failed reads the words the project page showed, after a restart too; it lists no tasks", async () => {
    const w = await world({ FORERUNNER_BENCH_INTAKE: "error" });
    let { rt, client } = await w.open();
    try {
      const project = await client.createProject({
        name: "Failing plan",
        goal: "A plan",
        brief: BRIEF,
        intake: true,
      });
      await rt.intake.inFlight(project.id)?.catch(() => undefined);
      const status = await client.intakeStatus(project.id);
      expect(status.state).toBe("failed");
      const words = status.error ?? "";
      expect(words.length).toBeGreaterThan(0);
      const read = async () => {
        const view = await client.projectSessions(project.id);
        const row = view.rows[0];
        const page = await client.session(row?.id ?? "");
        return { view, row, page };
      };
      const check = async () => {
        const { view, row, page } = await read();
        expect(view.count).toBe(1);
        expect(row).toMatchObject({ planning: true, endedWords: "Planning failed" });
        expect(row?.gist).toBe(
          `Planning failed: ${words}`.length <= 100
            ? `Planning failed: ${words}`
            : expect.stringMatching(/^Planning failed: .+…$/),
        );
        expect(page.summary).toBe(row?.gist);
        expect(page.statusText).toBe("Planning failed");
        expect(page.planning).toBe(true);
        expect((await client.sessionTasks(row?.id ?? "")).tasks).toEqual([]);
        readsPlain(view);
        return row;
      };
      const before = await check();
      await rt.close();
      ({ rt, client } = await w.open());
      expect(await check()).toEqual(before);
    } finally {
      await rt.close();
    }
  }, 120_000);

  it("SL-11: how a session ended and why it started, as the row and the page say it (rows seeded as the engine and older installs write them)", async () => {
    const w = await world();
    const { rt, client } = await w.open();
    try {
      const project = await client.createProject({ name: "Starts", goal: "Why each started" });
      const seed = async (
        fields: { trigger?: string; plan?: Record<string, unknown> },
        handoff: Record<string, unknown>,
      ) => {
        const row = await rt.store.session.insert({
          agent_id: rt.agent.id,
          project_id: project.id,
          trigger: fields.trigger ?? "manual",
          status: "planned",
          summary: "",
          handoff: {},
          runner: "pc",
          ...(fields.plan
            ? { plan: fields.plan, reason: "seeded", author_agent: rt.agent.id }
            : {}),
        });
        await rt.store.run.insert({ session_id: row.id, specialist: "coder", model: "fake" });
        const running = await rt.store.session.setStatus(row.id, row.version, "running");
        await rt.store.session.setStatus(running.id, running.version, "stopped", {
          handoff: handoff as never,
        });
        return row.id;
      };
      const wait = await seed({}, { stop_reason: "credential_wait" });
      const plan = await seed({}, { stop_reason: "plan_awaiting_approval" });
      const scheduled = await seed({ trigger: "schedule" }, { stop_reason: "completed" });
      const comment = await seed({ trigger: "pr_comment" }, { stop_reason: "completed" });
      const ci = await seed({ trigger: "ci" }, { stop_reason: "completed" });
      const bySchedule = await seed(
        { plan: { startedBy: { by: "schedule" } } },
        { stop_reason: "completed" },
      );
      const phone = await seed(
        { trigger: "remote", plan: { startedBy: { by: "person" } } },
        { stop_reason: "completed" },
      );
      const answered = await seed({ trigger: "message" }, { stop_reason: "completed" });
      const reset = await seed({ trigger: "budget_reset" }, { stop_reason: "completed" });
      const rows = new Map((await client.projectSessions(project.id)).rows.map((r) => [r.id, r]));
      expect(rows.get(wait)?.endedWords).toBe("Stopped to wait for a Claude credential");
      expect((await client.session(wait)).statusText).toBe(
        "Stopped to wait for a Claude credential",
      );
      expect(rows.get(plan)?.endedWords).toBe("Ended with a plan for you to approve");
      expect((await client.session(plan)).statusText).toBe("Ended with a plan for you to approve");
      expect(rows.get(scheduled)?.startedBy).toBe("started on its schedule");
      expect(rows.get(comment)?.startedBy).toBe("started by a pull request comment");
      expect(rows.get(ci)?.startedBy).toBe("started by CI");
      expect(rows.get(bySchedule)?.startedBy).toBe("started on its schedule");
      expect(rows.get(phone)?.startedBy).toBe("started from your phone");
      expect(rows.get(answered)?.startedBy).toBeNull();
      expect(rows.get(reset)?.startedBy).toBeNull();
      // A Start from the dialog says nothing of how it started.
      const agentId = (await client.agents())[0]?.id ?? "";
      await client.createTask(project.id, {
        title: "Write the page in index.html",
        outcome: "index.html exists",
        riskTier: 1,
        specialist: "coder",
      });
      const started =
        (await client.startSession({ agentId, projectId: project.id })).session?.id ?? "";
      await endOf(client, started);
      const own = (await client.projectSessions(project.id)).rows.find((r) => r.id === started);
      expect(own?.startedBy).toBeNull();
      expect(own?.endedWords).toBe("Done");
      // Chat about the project is one line under the list, never a session row (design §3.9).
      expect((await client.projectSessions(project.id)).chat).toBeNull();
      const before = (await client.projectSessions(project.id)).count;
      const me = await client.me();
      await client.chat({
        humanId: me.id,
        agentId,
        projectId: project.id,
        projectTab: true,
        text: "what is left to do?",
        source: "text",
      });
      const after = await client.projectSessions(project.id);
      expect(after.count).toBe(before);
      const booked = await rt.store.costLedger.chatSpendForProject(project.id);
      expect(booked.entries).toBeGreaterThan(0);
      expect(after.chat?.spent.usdMicro).toBe(booked.usd_micro);
      expect(after.chat?.words).toMatch(
        /^Chat about this project: (\$\d+\.\d{2}|less than \$0\.01)\.$/,
      );
    } finally {
      await rt.close();
    }
  }, 120_000);

  it("SL-9 while a task runs: its amount is the ledger's for the session and the task as each model call is booked, the figure the session's spend shows", async () => {
    // Review of d1109-sessions (bench step 11): the session page read "Running $0.00" for
    // the whole run while "Spent of this session's budget" grew. The page reads this route
    // again when the session's spend moves; this is what the route answers mid-run.
    const w = await world();
    const { rt, client } = await w.open();
    let release = () => {};
    try {
      const agentId = (await client.agents())[0]?.id ?? "";
      const project = await client.createProject({ name: "Live figure", goal: "One page" });
      const title = "Write the page in page.html";
      const task = await client.createTask(project.id, {
        title,
        outcome: "page.html exists",
        riskTier: 1,
        specialist: "coder",
      });
      // The run's first model call goes through and is booked; the next one waits.
      release = w.hold(title, 1);
      const sessionId =
        (await client.startSession({ agentId, projectId: project.id })).session?.id ?? "";
      const booked = async () => rt.store.costLedger.sum({ sessionId, taskId: task.id });
      await eventually(
        async () => (await booked()).entries > 0,
        "the run's first model call to be booked",
        async () => (await client.session(sessionId)).status,
        20_000,
      );
      const mid = await client.sessionTasks(sessionId);
      expect(mid.tasks.map((t) => [t.title, t.here, t.now])).toEqual([[title, "Running", null]]);
      const midBooked = await booked();
      expect(midBooked.usd_micro).toBeGreaterThan(0);
      expect(mid.tasks[0]?.spent.usdMicro).toBe(midBooked.usd_micro);
      // The session page's "Spent of this session's budget" and this row read one ledger.
      expect((await client.session(sessionId)).spent.usdMicro).toBe(
        (await rt.store.costLedger.sum({ sessionId })).usd_micro,
      );
      expect(mid.tasks[0]?.spentWords).toMatch(/^(\$\d+\.\d{2}|less than \$0\.01)$/);
      // The run goes on: the figure moves with each booking, and at the end equals the ledger.
      release();
      await endOf(client, sessionId);
      const end = await client.sessionTasks(sessionId);
      const endBooked = await booked();
      expect(endBooked.usd_micro).toBeGreaterThan(midBooked.usd_micro);
      expect(end.tasks.map((t) => [t.title, t.here])).toEqual([[title, "Done"]]);
      expect(end.tasks[0]?.spent.usdMicro).toBe(endBooked.usd_micro);
    } finally {
      release();
      await rt.close();
    }
  }, 120_000);
});

/**
 * d1109-oversize-pause (OP-0; the owner's answer 5 of 2026-11-09: "As i said, it should work on
 * tasks even when it cannot complete them, and be able to wrap up and continue next time"): the
 * routes the Start dialog, chat and the Inbox use, with the larger task in its turn in the plan's
 * order and the tasks after it taking only what it leaves.
 */
describe("d1109-oversize-pause, run C", () => {
  /** A coder task of the project, ready, priced at `usd` (its own estimate). */
  const task = async (
    rt: RuntimeApp,
    client: DaemonClient,
    projectId: string,
    title: string,
    usd: number,
    priority: "high" | "medium" | "low" = "medium",
  ) => {
    const t = await client.createTask(projectId, {
      title,
      outcome: `${title} is done`,
      acceptanceCriteria: [],
      priority,
      status: "ready",
      dependsOn: [],
      budgetUsdMicro: 0,
      specialist: "coder",
      riskTier: 1,
    });
    await rt.store.task.patch(t.id, { est_cost_usd_micro: Math.round(usd * 1_000_000) });
    return t;
  };

  it("OP-0: GET start-check names the task before the larger one and the one after it; POST /sessions runs them in that order, B with what the larger one leaves", async () => {
    const { rt, client } = await composeWithRolePlayer({
      FORERUNNER_BENCH_LONG: "Build the shop",
      FORERUNNER_BENCH_USAGE: "Build the shop:100000",
    });
    try {
      const project = await client.createProject({ name: "Shop order", goal: "A shop page" });
      const a = await task(rt, client, project.id, "Write the intro", 0.05, "high");
      const big = await task(rt, client, project.id, "Build the shop", 8);
      const b = await task(rt, client, project.id, "Write the notes", 0.05, "low");
      const check = await client.startCheck(project.id, { budgetUsdMicro: 2_000_000 });
      expect(check.blocked).toBeNull();
      expect(check.runnable.map((t) => t.title)).toEqual(["Write the intro"]);
      expect(check.oversized?.sentence).toMatch(
        // d1116-budget-all (BA-6): with its review part of $0.03 (before: $8.00). The work
        // budget is 80% of $2.00; the intro takes $0.05 and its own review part of it.
        /^"Build the shop" needs about \$8\.03, more than this session's work budget of \$1\.60: after "Write the intro" it works with about \$1\.52, keeps its work, and asks you to continue\.$/,
      );
      expect(check.oversized?.comesAfter).toEqual(["Write the notes"]);
      expect(check.oversized?.afterSentence).toBe(
        '"Write the notes" comes after it: it runs if "Build the shop" leaves budget, else in your next session.',
      );
      expect(check.overBudget.map((t) => [t.title, t.why])).toEqual([
        ["Build the shop", "oversized"],
        ["Write the notes", "after_large"],
      ]);
      expect(JSON.stringify(check)).not.toMatch(
        /after the other tasks|after the work that fits|one task that large/,
      );
      const started = await client.startSession({
        agentId: rt.agent.id,
        projectId: project.id,
        trigger: "manual",
        budgetUsdMicro: 2_000_000,
      });
      const sessionId = started.session?.id ?? "";
      expect(sessionId, JSON.stringify(started)).toBeTruthy();
      await eventually(
        async () =>
          !["planned", "running", "paused"].includes((await client.session(sessionId)).status),
        "the session to end (at least 10 s of real time)",
        async () => `${(await client.session(sessionId)).status}`,
        60_000,
      );
      const order = (await rt.store.event.list(sessionId))
        .filter((e) => e.type === "task.started")
        .map((e) => (e.payload as { taskId?: string }).taskId);
      // l4-money-pause (L4-money-102): B runs after the larger task with what its wrap-up left
      // of the work budget (before: B stayed ready, "used the rest of this one").
      expect(order).toEqual([a.id, big.id, b.id]);
      expect((await rt.store.task.mustGet(b.id)).status).toBe("done");
      const ended = await client.session(sessionId);
      expect(ended.summary ?? "").not.toContain("used the rest of this one");
    } finally {
      await rt.close();
    }
  }, 120_000);
  it("OP-0 continue next time: GET /inbox and the task row say the next Start takes it; GET start-check counts it; a plain POST /sessions runs it and closes its card; a pause at its own budget is not taken", async () => {
    const { rt, client } = await composeWithRolePlayer({});
    try {
      const project = await client.createProject({ name: "Shop next", goal: "A shop page" });
      const me = await client.me();
      const pausedTask = async (title: string, source: "session" | "task_budget") => {
        const t = await task(rt, client, project.id, title, 0.05);
        const row = await rt.store.task.mustGet(t.id);
        const waiting = await rt.store.task.transition(
          row.id,
          row.version,
          "needs_human",
          "paused",
          {
            agentId: rt.agent.id,
          },
        );
        const { request } = await fileBudgetStopCard({
          store: rt.store,
          task: waiting,
          session: null,
          humanId: me.id,
          agentId: rt.agent.id,
          runId: null,
          stop: {
            capUsdMicro: 1_000_000,
            spentUsdMicro: 300_000,
            source,
            specialist: "coder",
            stoppedBy: "wrap_up",
          },
          handoff: { stopped: "Half of it.", leftToDo: ["The rest"], stoppedBy: "wrap_up" },
          now: new Date().toISOString(),
        });
        return { task: t, card: request };
      };
      const next = await pausedTask("Build the shop", "session");
      const own = await pausedTask("Own budget task", "task_budget");
      const card = (await client.inbox(me.id)).requests.find((r) => r.id === next.card.id);
      expect(card?.choices?.[0]?.explain).toBe(
        "Starts a session now with $1.00; without it, your next Start takes it in its turn.",
      );
      const rows = await client.tasks(project.id);
      expect(rows.find((t) => t.id === next.task.id)?.display?.detail).toBe(
        "Your next Start goes on with it, or Continue in the Inbox.",
      );
      const check = await client.startCheck(project.id, { budgetUsdMicro: 2_000_000 });
      expect(check.runnable.map((t) => t.title)).toEqual(["Build the shop"]);
      expect(check.blocked).toBeNull();
      const started = await client.startSession({
        agentId: rt.agent.id,
        projectId: project.id,
        trigger: "manual",
        budgetUsdMicro: 2_000_000,
      });
      const sessionId = started.session?.id ?? "";
      expect(sessionId, JSON.stringify(started)).toBeTruthy();
      await eventually(
        async () =>
          !["planned", "running", "paused"].includes((await client.session(sessionId)).status),
        "the session to end (at least 10 s of real time)",
        async () => `${(await client.session(sessionId)).status}`,
        60_000,
      );
      const after = (await client.inbox(me.id)).requests;
      const closed = after.find((r) => r.id === next.card.id);
      expect(closed?.status).toBe("withdrawn");
      expect(closed?.outcome).toMatch(/^Your session of \d\d:\d\d went on with it\.$/);
      expect(after.find((r) => r.id === own.card.id)?.status).toBe("open");
      expect((await rt.store.task.mustGet(own.task.id)).status).toBe("needs_human");
    } finally {
      await rt.close();
    }
  }, 120_000);
});

describe("d1109-starts-engine, run C", () => {
  /** A coder task of the project, ready, priced at `usd` (its own estimate). */
  const readyTask = async (
    rt: RuntimeApp,
    client: DaemonClient,
    projectId: string,
    title: string,
    usd: number,
  ) => {
    const t = await client.createTask(projectId, {
      title,
      outcome: `${title} is done`,
      acceptanceCriteria: [],
      priority: "medium",
      status: "ready",
      dependsOn: [],
      budgetUsdMicro: 0,
      specialist: "coder",
      riskTier: 1,
    });
    await rt.store.task.patch(t.id, { est_cost_usd_micro: Math.round(usd * 1_000_000) });
    return t;
  };
  /** Wait for a session to end (its row leaves planned, running and paused). */
  const ended = async (client: DaemonClient, sessionId: string) =>
    eventually(
      async () =>
        !["planned", "running", "paused"].includes((await client.session(sessionId)).status),
      "the session to end (at least 10 s of real time)",
      async () => `${(await client.session(sessionId)).status}`,
      60_000,
    );

  // C2-left-2 (run C step 2's leftover): with only a pause that got no further waiting, the Start
  // dialog said "Nothing can run: no task is ready." and "Give your agent work first" instead of
  // naming the card that waits on the person (design §3.6: 'Nothing can run: "Step 3" needs your
  // answer [Open it]').
  it("C2-left-2: with only a paused task whose card asks, the start check names it and opens the Inbox", async () => {
    const { rt, client } = await composeWithRolePlayer({});
    try {
      const project = await client.createProject({ name: "Shop", goal: "A shop" });
      const shop = await readyTask(rt, client, project.id, "Build the shop", 0.05);
      await rt.store.task.patch(shop.id, { status: "needs_human", reason: "paused" });
      await fileBudgetStopCard({
        store: rt.store,
        task: await rt.store.task.mustGet(shop.id),
        session: null,
        humanId: rt.human.id,
        agentId: rt.agent.id,
        runId: null,
        stop: {
          capUsdMicro: 500_000,
          spentUsdMicro: 500_000,
          source: "project",
          specialist: "coder",
        },
        handoff: { stopped: "Half.", leftToDo: ["The rest"], stoppedBy: "budget" },
        now: rt.clock.nowIso(),
        noProgress: true,
      });
      const check = await client.startCheck(project.id);
      expect(check.blocked).toEqual({
        kind: "nothing_runnable",
        sentence: 'Nothing can run: "Build the shop" needs your answer.',
        action: { kind: "link", label: "Open it", to: "/inbox" },
        // fixup-l4-starts-carried: a task of the work holds it (no "Give your agent work first").
        holds: "answer",
      });
      // Its row says what its card says (C2-left-1).
      const row = (await client.tasks(project.id)).find((t) => t.id === shop.id);
      expect(row?.display?.label).toBe("Paused again without getting further");
      expect(row?.display?.detail).toBe("Its card in the Inbox asks what to do differently.");
    } finally {
      await rt.close();
    }
  }, 120_000);

  it("S-6: GET /projects/:id/start-check promises what the work budget holds: a follower it does not hold is in laterBeyond, not later", async () => {
    const { rt, client } = await composeWithRolePlayer({});
    try {
      const project = await client.createProject({ name: "Manual", goal: "A manual" });
      const intro = await readyTask(rt, client, project.id, "Write the intro", 0.05);
      const whole = await readyTask(rt, client, project.id, "Write the whole manual", 0.5);
      await client.setTaskDependencies(whole.id, {
        version: (await rt.store.task.mustGet(whole.id)).version,
        dependsOn: [intro.id],
      });
      // $0.20 a session: its work budget holds the intro, not the manual after it.
      const check = await client.startCheck(project.id, { budgetUsdMicro: 250_000 });
      expect(check.runnable.map((t) => t.title)).toEqual(["Write the intro"]);
      expect(check.later).toEqual([]);
      expect(check.laterBeyond.map((t) => t.title)).toEqual(["Write the whole manual"]);
      // A budget that holds both promises both.
      const roomy = await client.startCheck(project.id, { budgetUsdMicro: 2_000_000 });
      expect(roomy.later.map((t) => t.title)).toEqual(["Write the whole manual"]);
      expect(roomy.laterBeyond).toEqual([]);
    } finally {
      await rt.close();
    }
  }, 120_000);

  it("S-1: with quiet hours on now POST /sessions starts at once and its session says the person asked; a hands_off start is held", async () => {
    const { rt, client } = await composeWithRolePlayer({});
    try {
      const project = await client.createProject({ name: "Quote page", goal: "A quote page" });
      await readyTask(rt, client, project.id, "Write the intro", 0.05);
      const quiet = await client.executeCommands({
        commands: [
          {
            name: "settings.set",
            params: { key: "quiet_hours", value: { start: "00:00", end: "23:59" } },
          },
        ],
        source: "ui",
      });
      expect(quiet.status).toBe("done");
      // The settings route's change applies at the scheduler's next tick.
      await rt.scheduler.tick();
      expect(rt.quietHours.isQuiet(rt.clock.now())).toBe(true);
      const held = await rt.scheduler.requestStart({
        agentId: rt.agent.id,
        projectId: project.id,
        trigger: "message",
        by: "hands_off",
        reason: "work was made ready",
      });
      expect(held.result).toBe("deferred");
      rt.scheduler.cancelPending(rt.agent.id, "test", held.id);
      const started = await client.startSession({
        agentId: rt.agent.id,
        projectId: project.id,
        trigger: "manual",
      });
      expect(started.result).toBe("started");
      const sessionId = started.session?.id ?? "";
      expect(sessionId, JSON.stringify(started)).toBeTruthy();
      await ended(client, sessionId);
      const first = (await rt.store.event.list(sessionId)).find(
        (e) => e.type === "session.started",
      );
      expect(first?.payload).toMatchObject({ trigger: "manual", by: "person" });
      const row = await rt.store.session.mustGet(sessionId);
      expect((row.plan as { startedBy?: unknown }).startedBy).toEqual({ by: "person" });
    } finally {
      await rt.close();
    }
  }, 120_000);

  // Fix-up of the review (S-9, design §5 rules 4 and 9): the Inbox's Try again said "it runs at
  // your next Start" whatever was true when the card was shown; pressing it then joined the running
  // session, or started one under "Start a session by itself". The explain is read when the card is
  // shown, and pressing the option does what it said.
  it("S-9: GET /inbox's Try again says what pressing it does now (no session, the project's session running, the hands-off setting on), and the answer does that", async () => {
    // The specialist's first call of the second session is held, so the card is read while it runs.
    let gate: { armed: boolean; reached: () => void; released: Promise<void> } | null = null;
    let reachedP: Promise<void> = Promise.resolve();
    let release: () => void = () => undefined;
    const arm = () => {
      let reached!: () => void;
      reachedP = new Promise<void>((r) => {
        reached = r;
      });
      const released = new Promise<void>((r) => {
        release = r;
      });
      gate = { armed: true, reached, released };
    };
    const player = createRolePlayer(
      benchOptionsFromEnv(
        { FORERUNNER_BENCH_DELAY_MS: "0", FORERUNNER_BENCH_FAIL: "Fail me" },
        new ModelCallLog({ file: join(mkdtempSync(join(tmpdir(), "fr-s9-explain-")), "c.jsonl") }),
      ),
    );
    const stream = player.stream.bind(player);
    player.stream = (req) => {
      const g = gate;
      if (!g?.armed || detectRole(req).role !== "specialist") return stream(req);
      g.armed = false;
      return (async function* () {
        g.reached();
        await g.released;
        yield* stream(req);
      })();
    };
    const { rt, client } = await composeWithRolePlayer({}, { provider: player });
    try {
      const me = await client.me();
      const project = await client.createProject({ name: "Quote page", goal: "A quote page" });
      const failing = await readyTask(rt, client, project.id, "Fail me first", 0.01);
      const sessionsOf = async () => client.sessions({ projectId: project.id });
      const card = async () => {
        let found: Awaited<ReturnType<DaemonClient["inbox"]>>["requests"][number] | undefined;
        await eventually(
          async () => {
            found = (await client.inbox(me.id)).requests.find(
              (r) => r.taskId === failing.id && r.status === "open",
            );
            return !!found;
          },
          "the failed task's card (at least 10 s of real time)",
          async () => (await client.inbox(me.id)).requests.map((r) => r.title).join(" | "),
          60_000,
        );
        return found as NonNullable<typeof found>;
      };
      const tryAgain = (c: Awaited<ReturnType<typeof card>>) =>
        c.choices?.find((x) => x.label === "Try again")?.explain;

      // Nothing runs: the person's next Start runs it.
      const first = await client.startSession({ agentId: rt.agent.id, projectId: project.id });
      await ended(client, first.session?.id ?? "");
      const failed = await card();
      expect(tryAgain(failed)).toBe(
        "Tries again with your note, if any; it runs at your next Start.",
      );

      // A session of the project runs: it joins that session if it fits, and it does.
      await readyTask(rt, client, project.id, "Write the intro", 0.01);
      arm();
      const second = await client.startSession({ agentId: rt.agent.id, projectId: project.id });
      await reachedP;
      const shownWhileRunning = await card();
      expect(shownWhileRunning.id).toBe(failed.id);
      expect(tryAgain(shownWhileRunning)).toBe(
        "Tries again with your note, if any; it joins the running session if it fits.",
      );
      const joined = await client.answerRequest(shownWhileRunning.id, {
        version: shownWhileRunning.version,
        answer: { choice: "Try again" },
      });
      expect(joined.outcome).toBe(
        'Trying "Fail me first" again: it joins the session that is running.',
      );
      release();
      await ended(client, second.session?.id ?? "");
      expect(
        (await rt.store.event.list(second.session?.id ?? "")).some(
          (e) => e.type === "session.joined",
        ),
      ).toBe(true);

      // "Start a session by itself" on, nothing running: a session starts for it, and one does.
      const asked = await client.executeCommands({
        commands: [
          {
            name: "settings.set",
            params: { key: "start_by_itself", value: true, project: project.id },
          },
        ],
        source: "ui",
      });
      expect(asked.status).toBe("pending");
      expect((await client.confirmCommand(asked.pendingId ?? "", { answer: "yes" })).status).toBe(
        "done",
      );
      const again = await card();
      expect(again.id).not.toBe(failed.id);
      expect(tryAgain(again)).toBe(
        "Tries again with your note, if any; a session starts for it by itself.",
      );
      const before = (await sessionsOf()).length;
      const started = await client.answerRequest(again.id, {
        version: again.version,
        answer: { choice: "Try again" },
      });
      expect(started.outcome).toBe(
        'Trying "Fail me first" again: a session started for it (this project starts by itself when work is ready).',
      );
      await eventually(
        async () => (await sessionsOf()).length === before + 1,
        "the session the setting started (at least 10 s of real time)",
        async () => `${(await sessionsOf()).length} sessions`,
        60_000,
      );
      const third = (await sessionsOf()).find(
        (s) => s.id !== first.session?.id && s.id !== second.session?.id,
      );
      await ended(client, third?.id ?? "");
    } finally {
      release();
      await rt.close();
    }
  }, 240_000);
});

describe("d1109-run-visible, run C", () => {
  // D8 (the owner, 2026-11-09): "it should at least be very clear to a user when a run is
  // ongoing. That should also be very visually clear no matter where the person is." V-1: one run
  // state in the daemon's words, GET /running and /health.running, read through the UI client
  // across a session's life. Every model call waits at a gate the case opens, so each state is
  // read while it lasts (no wait on how long real work takes).
  class GatedProvider {
    readonly name: string;
    readonly held: { role: "critic" | "work"; open: () => void }[] = [];
    private passing = false;
    constructor(private readonly inner: AcceptingCriticProvider) {
      this.name = inner.name;
    }
    listModels() {
      return this.inner.listModels();
    }
    countTokens(text: string) {
      return this.inner.countTokens(text);
    }
    async *stream(req: ModelRequest) {
      const role = (req.tools ?? []).some((t) => t.name === "submit_review") ? "critic" : "work";
      if (!this.passing) await new Promise<void>((open) => this.held.push({ role, open }));
      yield* this.inner.stream(req);
    }
    /** Lets the oldest held call of `role` go on. */
    release(role: "critic" | "work") {
      const at = this.held.findIndex((h) => h.role === role);
      if (at >= 0) this.held.splice(at, 1)[0]?.open();
    }
    releaseAll() {
      for (const h of this.held.splice(0)) h.open();
    }
    /** Every call goes on from now (a case's end: nothing it started waits at the gate). */
    stopGating() {
      this.passing = true;
      this.releaseAll();
    }
  }
  const homes: string[] = [];
  afterAll(() => removeHomes(homes));

  async function compose(home = mkdtempSync(join(tmpdir(), "fr-ui-real-run-visible-"))) {
    if (!homes.includes(home)) homes.push(home);
    const clock = new SystemClock();
    const gated = new GatedProvider(
      new AcceptingCriticProvider(new ScriptedProvider([{ text: "Done." }], clock)),
    );
    const env = { FORERUNNER_HOME: home };
    const rt = await composeRuntime({
      env,
      dirs: appDirs({ env }),
      config: null,
      clock,
      stateUrl: `sqlite:${join(home, "state.sqlite")}`,
      vault: new MemoryVault(),
      provider: gated as never,
      registryDir: REGISTRY,
      identity: { humanName: "J", timezone: "Europe/Zurich", agentName: "Alice" },
      appVersion: "0.0.0-ui-contract",
      sandboxDetection: NO_ENGINE,
      startServices: false,
      // Design §4.10: the sessions a dead process left are ended at the start.
      recoverSessions: true,
    });
    const { app, token } = createDaemonApp(rt);
    const client = createClient(
      {
        baseUrl: "http://daemon.test",
        token,
        source: "env",
        installId: null,
        platform: null,
        shellVersion: null,
      },
      inProcessFetch(app),
    );
    return { rt, client, gated, home };
  }

  const addTask = (
    client: DaemonClient,
    projectId: string,
    title: string,
    priority: "low" | "medium" | "high" = "medium",
  ) =>
    client.createTask(projectId, {
      title,
      outcome: `${title} is done`,
      acceptanceCriteria: [],
      riskTier: 0,
      priority,
      status: "ready",
      dependsOn: [],
      budgetUsdMicro: 0,
      specialist: "coder",
    });

  it("GET /running and /health.running say what a session does now, in the daemon's words, from its first task to its end", async () => {
    const { rt, client, gated } = await compose();
    // The project frames the screens hear on /events (the review of d1109-run-visible, blocking
    // 4: a start queued behind another session sent none, so its project's line stayed stale).
    const events = new AbortController();
    const changed: string[] = [];
    try {
      const res = await client.raw({
        method: "GET",
        path: "/events",
        accept: "text/event-stream",
        signal: events.signal,
      });
      void (async () => {
        try {
          for await (const f of readSseStream(res))
            if (f.event === "project.changed")
              changed.push((JSON.parse(f.data) as { id: string }).id);
        } catch {
          // closed at the end of the test
        }
      })();
      expect(await client.running()).toEqual([]);
      expect((await client.health()).running).toBeNull();
      const project = await client.createProject({ name: "Quote page", goal: "Quotes" });
      const garden = await client.createProject({ name: "Garden site", goal: "Plants" });
      await addTask(client, project.id, "Write A", "high");
      await addTask(client, project.id, "Write B", "low");
      await addTask(client, garden.id, "Water the plants");
      const agentId = (await client.agents())[0]?.id ?? "";
      const started = await client.startSession({ agentId, projectId: project.id });
      const sessionId = started.session?.id ?? "";
      const texts = async () => (await client.running()).map((v) => v.text);
      const seen = async () =>
        `${JSON.stringify(await texts())}; held ${gated.held.map((h) => h.role).join(",")}`;
      // The coder's run of "A" is in its model call.
      await eventually(
        async () => gated.held.some((h) => h.role === "work"),
        "A's run",
        seen,
        20_000,
      );
      const [working] = await client.running();
      expect(working).toEqual({
        key: sessionId,
        sessionId,
        projectId: project.id,
        projectName: "Quote page",
        state: "working",
        what: 'the coder works on "Write A"',
        text: 'Quote page · the coder works on "Write A"',
        since: expect.any(String),
        stop: ["after", "now", "all"],
        cancel: false,
        nextProject: null,
        explain: null,
      });
      expect((await client.health()).running).toEqual({
        projectName: "Quote page",
        what: 'the coder works on "Write A"',
        text: 'Quote page · the coder works on "Write A"',
        waiting: false,
      });
      // The person presses Start on Garden site: it waits behind this session and is named.
      const heardBefore = changed.filter((id) => id === garden.id).length;
      const queued = await client.startSession({ agentId, projectId: garden.id });
      expect(queued.result).toBe("queued");
      expect(await texts()).toEqual([
        'Quote page · the coder works on "Write A" · then Garden site',
      ]);
      // V-3: Garden site's own line says when it starts, and the screens hear that it changed;
      // l4-starts-sessions (L4-money-209): with Cancel, which drops that one start.
      expect((await client.project(garden.id)).statusLine).toEqual({
        kind: "paused",
        text: 'Starts after the session on "Quote page"',
        action: {
          kind: "cancel",
          label: "Cancel",
          to: null,
          explain: "Cancel: it does not start after that session; its tasks wait for your Start.",
        },
      });
      await eventually(
        async () => changed.filter((id) => id === garden.id).length > heardBefore,
        "a project.changed frame for Garden site once its start waits (10 s)",
        async () => JSON.stringify(changed),
        10_000,
      );
      const heardQueued = changed.filter((id) => id === garden.id).length;
      rt.scheduler.cancelPending(agentId, "test cleanup", queued.startId);
      expect(await texts()).toEqual(['Quote page · the coder works on "Write A"']);
      // ... and again once that start is dropped (its line no longer says it starts after).
      await eventually(
        async () => changed.filter((id) => id === garden.id).length > heardQueued,
        "a project.changed frame for Garden site once its waiting start is dropped (10 s)",
        async () => JSON.stringify(changed),
        10_000,
      );
      expect((await client.project(garden.id)).statusLine?.text ?? "").not.toMatch(/^Starts after/);
      // The run ends; the critic checks it.
      gated.release("work");
      await eventually(
        async () => gated.held.some((h) => h.role === "critic"),
        "A's review",
        seen,
        20_000,
      );
      expect(await texts()).toEqual(['Quote page · the critic checks "Write A"']);
      // The review ends (the critic's calls go on); the session takes "B".
      await eventually(
        async () => {
          gated.release("critic");
          return (await texts())[0] === 'Quote page · the coder works on "Write B"';
        },
        "B's run",
        seen,
        20_000,
      );
      // Stop after this task: the indicator says so and offers Stop now and Stop all.
      await client.pauseSession(sessionId);
      const [stopping] = await client.running();
      expect(stopping).toMatchObject({
        state: "stopping",
        text: 'Quote page · stops after "Write B"',
        stop: ["now", "all"],
      });
      await eventually(
        async () => {
          gated.releaseAll();
          return !["running", "paused", "planned"].includes(
            (await client.session(sessionId)).status,
          );
        },
        "the session to end",
        seen,
        20_000,
      );
      await eventually(async () => (await client.running()).length === 0, "none", seen, 10_000);
      expect((await client.health()).running).toBeNull();
    } finally {
      events.abort();
      gated.stopGating();
      await settleSessions(rt);
      await rt.close();
    }
  }, 120_000);

  it("the critic's monthly check reads 'Forerunner · the critic's monthly check on known examples' with Stop now and Stop all and what it is for; Stop now stops it", async () => {
    const { rt, client, gated } = await compose();
    // What the screens hear on /events (the review of d1109-run-visible, blocking 2: the check
    // was sent on no run.changed frame, so the bar showed it only after a reload, and then kept
    // it with Stop after it had ended).
    const events = new AbortController();
    const frames: string[][] = [];
    try {
      const res = await client.raw({
        method: "GET",
        path: "/events",
        accept: "text/event-stream",
        signal: events.signal,
      });
      void (async () => {
        try {
          for await (const f of readSseStream(res))
            if (f.event === "run.changed")
              frames.push((JSON.parse(f.data) as { text: string }[]).map((v) => v.text));
        } catch {
          // closed at the end of the test
        }
      })();
      await rt.scheduler.request({
        agentId: "critic-calibration",
        trigger: "schedule",
        reason: "the critic's monthly check",
      } as never);
      await eventually(
        async () => gated.held.some((h) => h.role === "critic"),
        "the check's first review",
        async () => `${gated.held.length} held`,
        20_000,
      );
      const [check, ...more] = await client.running();
      expect(more).toEqual([]);
      expect(check).toMatchObject({
        projectId: null,
        projectName: "Forerunner",
        state: "calibrating",
        what: "the critic's monthly check on known examples",
        text: "Forerunner · the critic's monthly check on known examples",
        stop: ["now", "all"],
        cancel: false,
        nextProject: null,
        // The loop's source here is the API key's form: its own monthly budget ($8.00).
        explain:
          "Once a month the critic reviews examples whose right answers are known, so you see whether it still catches mistakes; it spends at most $8.00 a month of its own budget.",
      });
      expect(check?.explain).not.toMatch(/verdict|USD/);
      // The bar hears it start, with no reload: a run.changed frame names the check.
      await eventually(
        async () =>
          frames.some(
            (f) => f.join() === "Forerunner · the critic's monthly check on known examples",
          ),
        "a run.changed frame with the check while it runs (20 s)",
        async () => JSON.stringify(frames),
        20_000,
      );
      // Stop now (the indicator's Stop menu): the check's run stops and its row ends.
      await client.stopSession(check?.sessionId ?? "");
      gated.stopGating();
      await eventually(
        async () => (await client.running()).length === 0,
        "the check to end",
        async () => JSON.stringify(await client.running()),
        20_000,
      );
      const row = await rt.store.session.mustGet(check?.sessionId ?? "");
      expect(["running", "paused", "planned"]).not.toContain(row.status);
      // ...and hears it end: the last frame is empty, so the bar goes away.
      await eventually(
        async () => frames.length > 0 && (frames.at(-1) ?? ["x"]).length === 0,
        "a run.changed frame with nothing running after the check ended (20 s)",
        async () => JSON.stringify(frames),
        20_000,
      );
    } finally {
      events.abort();
      gated.stopGating();
      await settleSessions(rt);
      await rt.close();
    }
  }, 120_000);

  it("a plan being drafted is no running session: GET /running is empty and /health counts none", async () => {
    const { rt, client, gated } = await compose();
    try {
      const project = await client.createProject({
        name: "Planned",
        goal: "A page",
        brief: "A one-page site that shows a quote.",
        intake: true,
      });
      await eventually(
        async () => gated.held.length > 0,
        "the planning call",
        async () => `${gated.held.length} held`,
        20_000,
      );
      const rows = await rt.store.session.list({ project_id: project.id } as never, { limit: 5 });
      expect(rows.some((r) => ["running", "planned", "paused"].includes(r.status))).toBe(true);
      expect(await client.running()).toEqual([]);
      const health = await client.health();
      expect(health.activeSessions).toBe(0);
      expect(health.running).toBeNull();
    } finally {
      gated.stopGating();
      await settleSessions(rt);
      await rt.close();
    }
  }, 120_000);

  it("a session a dead process left is ended at the start, and GET /running is empty after the restart", async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-ui-real-run-visible-restart-"));
    const first = await compose(home);
    let projectId = "";
    try {
      projectId = (await first.client.createProject({ name: "Ghost", goal: "x" })).id;
      // A row a dead process left running (as a crash leaves it).
      await first.rt.store.session.insert({
        agent_id: first.rt.agent.id,
        project_id: projectId,
        trigger: "manual",
        plan: { items: [] },
        reason: "a session a crash left",
        budget_cap_usd_micro: 5_000_000,
        step_cap: 200,
        spent_usd_micro: 0,
        steps: 0,
        status: "running",
        summary: "",
        handoff: {},
        runner: "pc",
        started_at: first.rt.clock.nowIso(),
        author_agent: first.rt.agent.id,
      } as never);
      expect((await first.client.running()).map((v) => v.text)).toEqual([
        "Ghost · plans the session",
      ]);
    } finally {
      await first.rt.close();
    }
    const second = await compose(home);
    try {
      expect(await second.client.running()).toEqual([]);
      expect((await second.client.health()).running).toBeNull();
      expect((await second.client.project(projectId)).working ?? null).toBeNull();
    } finally {
      await second.rt.close();
    }
  }, 120_000);
});

describe("d1109-run-visible, run C: a person's session waiting to go on", () => {
  // V-1 (the owner's decision of 2026-11-09, last section): a session the person started that
  // ended to wait for its Claude credential goes on by itself at the reset, "shown on the run
  // indicator while it waits ('Waiting until 15:40, then it goes on', with Cancel)". Read through
  // the UI client, before and after the daemon starts again on the same home.
  const oauth = ["sk-ant-oat01-", "runvisible", "8".repeat(40)].join(""); // not-a-secret
  const apiKey = ["sk-ant-api03-", "runvisible", "9".repeat(40)].join(""); // not-a-secret
  const resetAt = "2026-03-05T10:40:00.000Z";
  const homes: string[] = [];
  afterAll(() => removeHomes(homes));

  /** Claude Code at the plan's limit on its first turn, then answering. */
  const claudeCode =
    (calls: string[]): NonNullable<ComposeOptions["sdkQuery"]> =>
    ({ prompt }) => {
      calls.push(prompt);
      const atLimit = calls.length <= 1;
      return (async function* () {
        yield { type: "system", subtype: "init", session_id: "sdk" };
        if (atLimit) {
          yield {
            type: "rate_limit_event",
            rate_limit_info: { status: "rejected", resetsAt: Date.parse(resetAt) / 1000 },
          };
          yield {
            type: "assistant",
            error: "rate_limit",
            message: { content: [{ type: "text", text: "You've hit your limit" }] },
          };
          yield { type: "result", subtype: "success", is_error: true, result: "limit" };
          return;
        }
        yield {
          type: "assistant",
          message: {
            id: `m${calls.length}`,
            content: [{ type: "text", text: "Wrote it. Lesson: none." }],
            usage: { input_tokens: 10, output_tokens: 5 },
          },
        };
        yield { type: "result", subtype: "success", is_error: false, result: "Wrote it." };
      })();
    };

  async function compose(home: string, calls: string[]) {
    if (!homes.includes(home)) homes.push(home);
    const clock = new SimulatedClock("2026-03-05T08:00:00Z");
    const env = { FORERUNNER_HOME: home };
    const rt = await composeRuntime({
      env,
      dirs: appDirs({ env }),
      config: null,
      clock,
      stateUrl: `sqlite:${join(home, "state.sqlite")}`,
      vault: new MemoryVault({ anthropic_subscription_token: oauth, anthropic_api_key: apiKey }),
      provider: new AcceptingCriticProvider(
        new ScriptedProvider([{ text: "Done on the API key. Lesson: none." }], clock),
      ),
      sdkQuery: claudeCode(calls),
      registryDir: REGISTRY,
      identity: { humanName: "J", timezone: "Europe/Zurich", agentName: "Alice" },
      appVersion: "0.0.0-ui-contract",
      sandboxDetection: NO_ENGINE,
      startServices: false,
    });
    const { app, token } = createDaemonApp(rt);
    const client = createClient(
      {
        baseUrl: "http://daemon.test",
        token,
        source: "env",
        installId: null,
        platform: null,
        shellVersion: null,
      },
      (input, init) => Promise.resolve(app.request(input, init)),
    );
    return { rt, client, clock };
  }

  it("reads 'waiting until 11:40, then it goes on' with Cancel and no Stop, names the end of the quiet hours when later, keeps it after a restart, and is gone after Cancel", async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-ui-real-run-visible-wait-"));
    const calls: string[] = [];
    let projectId = "";
    let sessionId = "";
    const first = await compose(home, calls);
    try {
      const { client, rt } = first;
      const project = await client.createProject({ name: "Quote page", goal: "A note" });
      projectId = project.id;
      await client.createTask(project.id, {
        title: "Write note A",
        outcome: "Note A is written",
        acceptanceCriteria: ["it is written"],
        priority: "medium",
        status: "ready",
        dependsOn: [],
        budgetUsdMicro: 0,
        specialist: "coder",
        riskTier: 0,
      });
      const agentId = (await client.agents())[0]?.id ?? "";
      const started = await client.startSession({ agentId, projectId: project.id });
      sessionId = started.session?.id ?? "";
      await eventually(
        async () =>
          !["running", "paused", "planned"].includes((await client.session(sessionId)).status),
        "the session to end at the limit",
        async () => (await client.session(sessionId)).status,
        20_000,
      );
      await settleSessions(rt);
      // 10:40 UTC is 11:40 in Zurich.
      expect(await client.running()).toEqual([
        {
          key: `wait:${project.id}`,
          sessionId,
          projectId: project.id,
          projectName: "Quote page",
          state: "waiting",
          what: "waiting until 11:40, then it goes on",
          text: "Quote page · waiting until 11:40, then it goes on",
          since: expect.any(String),
          stop: [],
          cancel: true,
          nextProject: null,
          explain: null,
        },
      ]);
      expect((await client.health()).running).toEqual({
        projectName: "Quote page",
        what: "waiting until 11:40, then it goes on",
        text: "Quote page · waiting until 11:40, then it goes on",
        waiting: true,
      });
      // V-3: the project's line says it too; its Cancel is the run indicator's entry's
      // (l4-starts-sessions, L4-money-208, D8: one wait, one Cancel beside the bar).
      expect((await client.project(project.id)).statusLine).toEqual({
        kind: "paused",
        text: "Waiting until 11:40 (your subscription's limit), then it goes on",
        action: null,
      });
      // The person's quiet hours cover the reset: it goes on when they end.
      const me = await rt.store.human.mustGet(rt.human.id);
      await rt.store.human.update(me.id, me.version, {
        notify_prefs: { ...me.notify_prefs, quiet_hours: { start: "11:00", end: "12:30" } },
      } as never);
      expect((await client.running()).map((v) => v.text)).toEqual([
        "Quote page · waiting until 12:30 (after your quiet hours), then it goes on",
      ]);
      await rt.store.human.update(me.id, me.version + 1, {
        notify_prefs: me.notify_prefs,
      } as never);
    } finally {
      await settleSessions(first.rt);
      await first.rt.close();
    }
    // The daemon starts again on the same home: the wait and its words are kept.
    const second = await compose(home, calls);
    try {
      expect((await second.client.running()).map((v) => [v.text, v.sessionId, v.cancel])).toEqual([
        ["Quote page · waiting until 11:40, then it goes on", sessionId, true],
      ]);
      expect((await second.client.project(projectId)).statusLine?.text).toBe(
        "Waiting until 11:40 (your subscription's limit), then it goes on",
      );
      // Cancel (POST /projects/:id/continuation/cancel): nothing waits to go on any more.
      expect((await second.client.cancelContinuation(projectId)).cancelled).toBe(true);
      expect(await second.client.running()).toEqual([]);
      expect((await second.client.health()).running).toBeNull();
      expect((await second.client.project(projectId)).statusLine?.text).toBe(
        // The tasks' own wait (the credential-wait rule): nothing goes on by itself now.
        "Waiting until 11:40 (your subscription's limit): 1 task",
      );
      // The person presses Start while the credential rests: the Start is kept for the reset,
      // said on the project's line with Cancel, never on the run indicator (nothing runs yet).
      const agentId = (await second.client.agents())[0]?.id ?? "";
      const kept = await second.client.startSession({ agentId, projectId });
      expect(kept.result).toBe("kept");
      expect((await second.client.project(projectId)).statusLine).toEqual({
        kind: "paused",
        text: "Starts at 11:40 (your subscription's limit)",
        action: { kind: "cancel", label: "Cancel", to: null },
      });
      expect(await second.client.running()).toEqual([]);
    } finally {
      await settleSessions(second.rt);
      await second.rt.close();
    }
    // And again after a restart; Cancel drops it.
    const third = await compose(home, calls);
    try {
      expect((await third.client.project(projectId)).statusLine?.text).toBe(
        "Starts at 11:40 (your subscription's limit)",
      );
      expect((await third.client.cancelContinuation(projectId)).cancelled).toBe(true);
      expect((await third.client.project(projectId)).statusLine?.text).toBe(
        // The tasks' own wait (the credential-wait rule): nothing goes on by itself now.
        "Waiting until 11:40 (your subscription's limit): 1 task",
      );
    } finally {
      await settleSessions(third.rt);
      await third.rt.close();
    }
  }, 120_000);
});

describe("d1109-run-visible, run C: the page of a session that ended to wait (V-5)", () => {
  // V-5 (the owner's decision of 2026-11-09: the person's session goes on by itself when its
  // Claude credential is back, shown with Cancel): GET /sessions/:id says what comes next for a
  // session that ended to wait, with its one button, as the session page shows it; C3-left-8: its
  // stored result stops promising that it goes on once nothing is kept.
  const oauth = ["sk-ant-oat01-", "runvisiblev5", "8".repeat(40)].join(""); // not-a-secret
  const apiKey = ["sk-ant-api03-", "runvisiblev5", "9".repeat(40)].join(""); // not-a-secret
  const resetAt = "2026-03-05T10:40:00.000Z";
  const homes: string[] = [];
  afterAll(() => removeHomes(homes));

  const atLimitFirst =
    (calls: string[]): NonNullable<ComposeOptions["sdkQuery"]> =>
    ({ prompt }) => {
      calls.push(prompt);
      const atLimit = calls.length <= 1;
      return (async function* () {
        yield { type: "system", subtype: "init", session_id: "sdk" };
        if (atLimit) {
          yield {
            type: "rate_limit_event",
            rate_limit_info: { status: "rejected", resetsAt: Date.parse(resetAt) / 1000 },
          };
          yield {
            type: "assistant",
            error: "rate_limit",
            message: { content: [{ type: "text", text: "You've hit your limit" }] },
          };
          yield { type: "result", subtype: "success", is_error: true, result: "limit" };
          return;
        }
        yield {
          type: "assistant",
          message: {
            id: `m${calls.length}`,
            content: [{ type: "text", text: "Wrote it. Lesson: none." }],
            usage: { input_tokens: 10, output_tokens: 5 },
          },
        };
        yield { type: "result", subtype: "success", is_error: false, result: "Wrote it." };
      })();
    };

  it("goes on: the wait with Cancel; after Cancel: stopped, with Continue and the budget left; Continue keeps a Start for the reset: starts again, with Cancel", async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-ui-real-run-visible-v5-"));
    homes.push(home);
    const open = async (start: string) => {
      const clock = new SimulatedClock(start);
      const env = { FORERUNNER_HOME: home };
      const rt = await composeRuntime({
        env,
        dirs: appDirs({ env }),
        config: null,
        clock,
        stateUrl: `sqlite:${join(home, "state.sqlite")}`,
        vault: new MemoryVault({ anthropic_subscription_token: oauth, anthropic_api_key: apiKey }),
        provider: new AcceptingCriticProvider(
          new ScriptedProvider([{ text: "Done on the API key. Lesson: none." }], clock),
        ),
        sdkQuery: atLimitFirst([]),
        registryDir: REGISTRY,
        identity: { humanName: "J", timezone: "Europe/Zurich", agentName: "Alice" },
        appVersion: "0.0.0-ui-contract",
        sandboxDetection: NO_ENGINE,
        startServices: false,
      });
      const { app, token } = createDaemonApp(rt);
      const client = createClient(
        {
          baseUrl: "http://daemon.test",
          token,
          source: "env",
          installId: null,
          platform: null,
          shellVersion: null,
        },
        (input, init) => Promise.resolve(app.request(input, init)),
      );
      return { rt, client };
    };
    let { rt, client } = await open("2026-03-05T08:00:00Z");
    // The places that show the session's stored result: the Overview's Last result and its Read
    // aloud, and the Inbox's Update line of the session (the review of d1109-run-visible,
    // blocking 3: after Cancel these still promised that the session goes on).
    const shown = async (projectId: string) => {
      const summary = await client.projectSummary(projectId);
      const inbox = await client.inbox(rt.human.id);
      return {
        last: (summary.lastSession?.summary ?? "").split("\n")[0],
        // w8i-carried-minor (W8i-wnc-waitfield): the sentence the Overview points to Working now.
        waitsToGoOn: summary.lastSession?.waitsToGoOn ?? null,
        spoken: summary.spoken,
        updates: inbox.messages.filter((m) => m.projectId === projectId).map((m) => m.body),
      };
    };
    try {
      const project = await client.createProject({ name: "Notes", goal: "Two notes" });
      for (const title of ["Write note A", "Write note B"])
        await client.createTask(project.id, {
          title,
          outcome: `${title} is written`,
          acceptanceCriteria: ["it is written"],
          priority: "medium",
          status: "ready",
          dependsOn: [],
          budgetUsdMicro: 0,
          specialist: "coder",
          riskTier: 0,
        });
      const agentId = (await client.agents())[0]?.id ?? "";
      const started = await client.startSession({ agentId, projectId: project.id });
      const sessionId = started.session?.id ?? "";
      await eventually(
        async () =>
          !["running", "paused", "planned"].includes((await client.session(sessionId)).status),
        "the session to end at the limit",
        async () => (await client.session(sessionId)).status,
        20_000,
      );
      await settleSessions(rt);
      const ended = await client.session(sessionId);
      const left = `$${(ended.budgetCap.usdMicro - ended.spent.usdMicro) / 1_000_000}`;
      expect(ended.waitBlock).toMatchObject({
        state: "goes_on",
        text: 'Waiting until 11:40 (your subscription\'s limit), then it goes on with "Write note A" and 1 more.',
        action: "cancel",
        explain: "Cancel: nothing starts when Claude is back; its tasks wait for your Start.",
        projectId: project.id,
      });
      expect(ended.summary.split("\n")[0]).toBe(
        "Waits until 11:40 (your subscription's limit); then your session goes on.",
      );
      // While it is kept to go on, every place says so.
      const before = await shown(project.id);
      expect(before.last).toBe(
        "Waits until 11:40 (your subscription's limit); then your session goes on.",
      );
      expect(before.waitsToGoOn).toBe(
        "Waits until 11:40 (your subscription's limit); then your session goes on.",
      );
      expect(before.spoken).toContain(
        "Last session: Waits until 11:40 (your subscription's limit); then your session goes on.",
      );
      expect(before.updates.join("\n")).toContain("then your session goes on.");
      // Cancel: nothing goes on by itself; the page offers Continue with what is left.
      await client.cancelContinuation(project.id);
      // C3-left-8: nothing that shows the result says it goes on; each says what is true now.
      const after = await shown(project.id);
      // Nothing waits to go on any more: no sentence to point to Working now.
      expect(after.waitsToGoOn).toBeNull();
      expect(after.last).toBe(
        "Waits until 11:40 (your subscription's limit); then it runs at your next Start.",
      );
      expect(after.spoken).not.toContain("then your session goes on");
      expect(after.spoken).toContain("then it runs at your next Start.");
      expect(after.updates.length).toBeGreaterThan(0);
      for (const u of after.updates) expect(u).not.toContain("then your session goes on");
      expect(after.updates.join("\n")).toContain("then it runs at your next Start.");
      // The same after a restart (what is kept is read from the store, not this process).
      await settleSessions(rt);
      await rt.close();
      ({ rt, client } = await open("2026-03-05T08:30:00Z"));
      expect(await shown(project.id)).toEqual(after);
      expect((await client.session(sessionId)).summary.split("\n")[0]).toBe(
        "Waits until 11:40 (your subscription's limit); then it runs at your next Start.",
      );
      const stopped = await client.session(sessionId);
      expect(stopped.waitBlock).toMatchObject({
        state: "stopped",
        text: 'Stopped to wait for your subscription\'s limit until 11:40: "Write note A" and 1 more wait.',
        action: "continue",
      });
      expect(stopped.waitBlock?.explain).toMatch(
        /^Opens Start with the rest of this session and the \$\d+\.\d{2} left of its budget\.$/,
      );
      expect(stopped.waitBlock?.budgetLeft.usdMicro).toBe(
        ended.budgetCap.usdMicro - ended.spent.usdMicro,
      );
      expect(left).toMatch(/^\$/);
      // C3-left-8: the result no longer promises that the session goes on.
      expect(stopped.summary.split("\n")[0]).toBe(
        "Waits until 11:40 (your subscription's limit); then it runs at your next Start.",
      );
      // ... and neither does its row in the project's Sessions list.
      const rows = (await client.projectSessions(project.id)).rows;
      expect(rows.find((r) => r.id === sessionId)?.gist ?? "").not.toContain(
        "then your session goes on",
      );
      // Continue (the Start dialog with `continues`): the credential still rests, so the Start is
      // kept for the reset, and the page says it starts again then, with Cancel.
      const kept = await client.startSession({
        agentId,
        projectId: project.id,
        continues: sessionId,
      });
      expect(kept.result).toBe("kept");
      expect((await client.session(sessionId)).waitBlock).toMatchObject({
        state: "starts_again",
        text: 'Starts again at 11:40 with "Write note A" and 1 more.',
        action: "cancel",
      });
    } finally {
      await settleSessions(rt);
      await rt.close();
    }
  }, 120_000);
});

describe("l4-starts-sessions, run L4", () => {
  const homes: string[] = [];
  afterAll(() => removeHomes(homes));
  const refusedKey = ["sk-ant-api03-", "refused", "5".repeat(40)].join(""); // not-a-secret
  const goodKey = ["sk-ant-api03-", "good", "4".repeat(40)].join(""); // not-a-secret
  const ENDED = ["completed", "stopped", "failed", "killed"];

  /**
   * The daemon as `fr daemon` composes it (no injected provider) over the vault's API key: the
   * Messages API stand-in answers a key holding "refused" with 401, and the bench's role-player
   * is the model behind it once a key serves. The home is on disk, so it can be composed again.
   */
  async function keyWorld(
    home: string,
    clock: SimulatedClock,
    key = refusedKey,
    gate: FirstCallGate | null = null,
  ) {
    if (!homes.includes(home)) homes.push(home);
    const model = createRolePlayer(
      benchOptionsFromEnv(
        { FORERUNNER_BENCH_DELAY_MS: "0" },
        new ModelCallLog({ file: join(home, "model-calls.jsonl") }),
      ),
    );
    const standIn = messagesApiStandIn({
      model,
      clock,
      answerFor: keyRule({ refuse: ["refused"] }),
    });
    const rt = await composeRuntime({
      env: { FORERUNNER_HOME: home },
      dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
      config: null,
      clock,
      stateUrl: `sqlite:${join(home, "state.sqlite")}`,
      vault: new MemoryVault({ anthropic_api_key: key }),
      fetchImpl: gatedFetch(
        standInFetch(standIn, {
          fallback: async () => new Response("not here", { status: 404 }),
        }),
        gate,
      ),
      registryDir: REGISTRY,
      identity: { humanName: "J", timezone: "Europe/Zurich", agentName: "Alice" },
      appVersion: "0.0.0-ui-contract",
      sandboxDetection: NO_ENGINE,
      startServices: false,
    });
    const { app, token } = createDaemonApp(rt);
    const client = createClient(
      {
        baseUrl: "http://daemon.test",
        token,
        source: "env",
        installId: null,
        platform: null,
        shellVersion: null,
      },
      (input, init) => Promise.resolve(app.request(input, init)),
    );
    const agentId = (await client.agents())[0]?.id ?? "";
    return { rt, client, agentId, standIn };
  }

  const readyTask = (client: DaemonClient, projectId: string, title: string) =>
    client.createTask(projectId, {
      title,
      outcome: `${title} is written`,
      acceptanceCriteria: ["it is written"],
      priority: "medium",
      status: "ready",
      dependsOn: [],
      budgetUsdMicro: 0,
      specialist: "coder",
      riskTier: 0,
    });

  const ended = (client: DaemonClient, sessionId: string, what: string) =>
    eventually(
      async () => ENDED.includes((await client.session(sessionId)).status),
      `${what} to end (20 s)`,
      async () => (await client.session(sessionId)).status,
      20_000,
    );

  /** The Sessions tab's rows as a person reads them: line 1, how it ended, why it started. */
  const listed = async (client: DaemonClient, projectId: string) => {
    const view = await client.projectSessions(projectId);
    return {
      count: view.count,
      rows: [...view.working, ...view.rows].map((r) => ({
        id: r.id,
        gist: r.gist,
        ended: r.endedWords,
        startedBy: r.startedBy,
      })),
    };
  };

  /** Marks the key refused the way live check 4's LC-C21 did before its Start: one call. */
  async function keyRefusedFirst(client: DaemonClient) {
    const planned = await client.createProject({
      name: "Plan first",
      goal: goalFromBrief("A page that shows a random quote."),
      brief: "A page that shows a random quote.",
      intake: true,
    });
    await eventually(
      async () => (await client.intakeStatus(planned.id)).state === "waiting",
      "the planning to wait for a new key (20 s)",
      async () => JSON.stringify(await client.intakeStatus(planned.id)),
      20_000,
    );
  }

  it("L4-money-201: a person's Start that stopped at once to wait for a new API key is listed and counted while it waits and after a restart", async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-ui-real-l4starts-201-"));
    const clock = new SimulatedClock("2026-03-05T08:00:00Z");
    let projectId = "";
    let waitingId = "";
    const gate = firstCallGate();
    const a = await keyWorld(home, clock, refusedKey, gate);
    try {
      // w8h-start-tests (W8f-left-35): the person's Start goes through POST /sessions, as the
      // Start dialog sends it (before: rt.scheduler.requestStart, an internal path). It is pressed
      // before the key's refusal is known, as in live check 4's LC-C21: the planning call that
      // meets the refusal is held at the API, and holds the agent, so the Start waits its turn
      // behind it; the refusal then comes back, and the session stops at once at the key's mark.
      const planning = keyRefusedFirst(a.client);
      await gate.reached;
      const project = await a.client.createProject({ name: "Field notes", goal: "A note" });
      projectId = project.id;
      await readyTask(a.client, project.id, "Write notes/today.md");
      const pressed = await a.client.startSession({
        agentId: a.agentId,
        projectId: project.id,
        trigger: "manual",
      });
      expect(pressed).toMatchObject({ result: "queued", session: null });
      gate.release();
      await planning;
      // The hold ended; the start that waited begins at the scheduler's next tick (this world
      // composes without the daemon's services, so the case runs the tick the daemon runs).
      await a.rt.scheduler.tick();
      await eventually(
        async () => (await a.client.sessions({ projectId: project.id })).length > 0,
        "the person's session to begin (20 s)",
        async () => JSON.stringify(await a.client.sessions({ projectId: project.id })),
        20_000,
      );
      waitingId = (await a.client.sessions({ projectId: project.id }))[0]?.id ?? "";
      expect(waitingId).not.toBe("");
      await ended(a.client, waitingId, "the person's session");
      await settleSessions(a.rt);
      // No run and no money: it met the key's mark, not the API.
      expect(await a.rt.store.run.forSession(waitingId)).toEqual([]);
      const view = await listed(a.client, project.id);
      expect(view.count, JSON.stringify(view)).toBe(1);
      expect(view.rows.map((r) => r.id)).toEqual([waitingId]);
      expect(view.rows[0]?.ended).toBe("Stopped to wait for a Claude credential");
      // What it did is true later too; how it ended says the wait (the session page has the rest).
      expect(view.rows[0]?.gist).toBe("Nothing finished.");
      expect((await a.client.session(waitingId)).summary?.split("\n")[0]).toBe(
        "Waits for a new API key: save one in Settings; then your session goes on.",
      );
      expect((await a.client.projectSummary(project.id)).sessionCount).toBe(1);
    } finally {
      await settleSessions(a.rt);
      await a.rt.close();
    }
    // The daemon starts again on the same home: still listed and counted.
    const b = await keyWorld(home, clock);
    try {
      const view = await listed(b.client, projectId);
      expect(view.count).toBe(1);
      expect(view.rows.map((r) => r.id)).toEqual([waitingId]);
      expect((await b.client.projectSummary(projectId)).sessionCount).toBe(1);
      // A working key is saved: the person's session goes on (S-10), and the list holds both,
      // the continuation naming the row above it by its start time.
      expect((await b.client.setupAnthropic(goodKey)).ok).toBe(true);
      await eventually(
        async () => (await b.client.tasks(projectId)).every((t) => t.status === "done"),
        "the session that goes on to finish the task (30 s)",
        async () => (await b.client.tasks(projectId)).map((t) => t.status).join(", "),
        30_000,
      );
      await settleSessions(b.rt);
      const after = await listed(b.client, projectId);
      expect(after.count, JSON.stringify(after)).toBe(2);
      expect(after.rows.map((r) => r.id)[1]).toBe(waitingId);
      const first = await b.rt.store.session.mustGet(waitingId);
      const at = clockTime(first.started_at ?? "", "Europe/Zurich", clock.now());
      expect(after.rows[0]?.startedBy).toBe(`goes on with your session of ${at}`);
      expect((await b.client.projectSummary(projectId)).sessionCount).toBe(2);
    } finally {
      await settleSessions(b.rt);
      await b.rt.close();
    }
  }, 120_000);

  // L4-money-202 (live check 4, LC-C18 and LC-C19): the questions card's Send answers had no line
  // and Go ahead without a fixed one, whether nothing ran or the hands-off setting started a
  // session at the press. Both now say what pressing them does when the card is shown (S-9), and
  // the press does that.
  it("L4-money-202: GET /inbox's questions card says under Send answers and Go ahead without what pressing does now, and the answer does that", async () => {
    const { rt, client } = await composeWithRolePlayer({
      FORERUNNER_BENCH_ASK: "phone number,rehearsal address",
    });
    try {
      const me = await client.me();
      const project = await client.createProject({ name: "Choir", goal: "A contact page" });
      for (const title of [
        "Add the choir's phone number to contact.html",
        "Add the choir's rehearsal address to contact.html",
      ])
        await readyTask(client, project.id, title);
      const first = await client.startSession({ agentId: rt.agent.id, projectId: project.id });
      await ended(client, first.session?.id ?? "", "the session that asks");
      await settleSessions(rt);
      const cards = async () =>
        (await client.inbox(me.id)).requests.filter(
          (r) => r.status === "open" && r.reply === "form" && r.projectId === project.id,
        );
      await eventually(
        async () => (await cards()).length === 2,
        "both questions cards (20 s)",
        async () => (await client.inbox(me.id)).requests.map((r) => r.title).join(" | "),
        20_000,
      );
      const lines = (c: Awaited<ReturnType<typeof cards>>[number]) => [
        c.submit?.label,
        c.submit?.explain,
        c.choices?.find((x) => x.label === "Go ahead without")?.explain,
      ];
      const [phone, address] = await cards();
      // Nothing runs and the setting is off: the person's next Start runs it.
      expect(lines(phone as NonNullable<typeof phone>)).toEqual([
        "Send answers",
        "The task goes on with your answers; it runs at your next Start.",
        "The specialist decides and says what it assumed; it runs at your next Start.",
      ]);
      const answer = (c: NonNullable<typeof phone>) =>
        client.answerRequest(c.id, {
          version: c.version,
          answer: {
            answers: [
              {
                question: personQuestionsOf(c.changeCard)?.questions[0] ?? "",
                answer: "079 123 45 67",
              },
            ],
          },
        });
      const before = (await client.sessions({ projectId: project.id })).length;
      const sent = await answer(phone as NonNullable<typeof phone>);
      expect(sent.outcome).toMatch(/; it runs at your next Start\.$/);
      // Nothing started and nothing waits to start (the setting is off).
      expect(rt.scheduler.isActive(rt.agent.id)).toBe(false);
      expect(rt.scheduler.pendingFor(rt.agent.id)).toBeUndefined();
      expect((await client.sessions({ projectId: project.id })).length).toBe(before);
      // "Start a session by itself" on: a session starts for it, and the press starts one.
      const asked = await client.executeCommands({
        commands: [
          {
            name: "settings.set",
            params: { key: "start_by_itself", value: true, project: project.id },
          },
        ],
        source: "ui",
      });
      expect((await client.confirmCommand(asked.pendingId ?? "", { answer: "yes" })).status).toBe(
        "done",
      );
      const shown = (await cards()).find((c) => c.id === address?.id);
      expect(lines(shown as NonNullable<typeof shown>)).toEqual([
        "Send answers",
        "The task goes on with your answers; a session starts for it by itself.",
        "The specialist decides and says what it assumed; a session starts for it by itself.",
      ]);
      await answer(shown as NonNullable<typeof shown>);
      await eventually(
        async () => (await client.sessions({ projectId: project.id })).length === before + 1,
        "the session the setting started (20 s)",
        async () => `${(await client.sessions({ projectId: project.id })).length} sessions`,
        20_000,
      );
      const started = (await client.sessions({ projectId: project.id })).find(
        (s) => s.id !== first.session?.id,
      );
      await ended(client, started?.id ?? "", "the session the setting started");
      await settleSessions(rt);
      // L4-money-205 (LC-C18, LC-C19): once both tasks are done, their Answered lines say only
      // that (before: "...; what waits on it joins the session that is running." with nothing
      // waiting, and "... is done; a session started for it (...)" after the hands-off start).
      const done = (await client.inbox(me.id)).requests.filter(
        (r) => r.projectId === project.id && r.reply === "form" && r.status === "answered",
      );
      expect(
        (await client.tasks(project.id)).map((t) => t.status),
        "both tasks done by the session the setting started",
      ).toEqual(["done", "done"]);
      expect(done.map((r) => r.outcome).sort()).toEqual([
        'Answers saved in the decision record; "Add the choir\'s phone number to contact.html" is done.',
        'Answers saved in the decision record; "Add the choir\'s rehearsal address to contact.html" is done.',
      ]);
      for (const r of done) expect(r.outcome).not.toMatch(/is done; a session started for it/);
      // L4-money-206 (LC-C19): its page's first line says who started it, as its row does.
      const firstLine = (await client.sessionEvents(started?.id ?? "")).find(
        (e) => e.audience === "person" && e.type === "session.started",
      );
      expect(firstLine?.text).toMatch(
        /^Started by itself when work was ready \(this project's setting\), with a budget of \$\d+\.\d{2}\.$/,
      );
      const row = (await client.projectSessions(project.id)).rows.find((r) => r.id === started?.id);
      expect(row?.startedBy).toBe("started by itself when work was ready");
    } finally {
      await settleSessions(rt);
      await rt.close();
    }
  }, 120_000);

  // L4-money-203 (live check 4, LC-C18): in a $1.00 session Make ready on a draft priced about
  // $1.10 said '... is ready. It joins this session if budget is left after its own tasks,
  // else your next Start.'; it could never join (the admit gave 'no_room' to a task above the
  // whole work budget and to one that only lacked room now).
  it("L4-money-203: Make ready on a draft larger than the running session's budget says it runs at your next Start, and the session never runs it", async () => {
    let reached: () => void = () => undefined;
    const reachedP = new Promise<void>((r) => {
      reached = r;
    });
    let release: () => void = () => undefined;
    const released = new Promise<void>((r) => {
      release = r;
    });
    let armed = true;
    const player = createRolePlayer(
      benchOptionsFromEnv(
        { FORERUNNER_BENCH_DELAY_MS: "0" },
        new ModelCallLog({
          file: join(mkdtempSync(join(tmpdir(), "fr-l4starts-203-")), "c.jsonl"),
        }),
      ),
    );
    const stream = player.stream.bind(player);
    player.stream = (req) => {
      if (!armed || detectRole(req).role !== "specialist") return stream(req);
      armed = false;
      return (async function* () {
        reached();
        await released;
        yield* stream(req);
      })();
    };
    const { rt, client } = await composeWithRolePlayer({}, { provider: player });
    try {
      const project = await client.createProject({ name: "Garden club", goal: "A club page" });
      const intro = await readyTask(client, project.id, "Write the intro");
      await rt.store.task.patch(intro.id, { est_cost_usd_micro: 50_000 });
      // $1.00 a session (its work budget a fifth less).
      const capUsdMicro = 1_000_000;
      const started = await client.startSession({
        agentId: rt.agent.id,
        projectId: project.id,
        budgetUsdMicro: capUsdMicro,
      });
      const sessionId = started.session?.id ?? "";
      await reachedP;
      const draft = await client.createTask(project.id, {
        title: "Research local garden suppliers",
        outcome: "suppliers.md lists five suppliers",
        acceptanceCriteria: ["it lists five"],
        priority: "medium",
        status: "draft",
        dependsOn: [],
        budgetUsdMicro: 0,
        specialist: "coder",
        riskTier: 0,
      });
      // Priced above the $0.80 work budget however the learned estimate weighs it.
      await rt.store.task.patch(draft.id, { est_cost_usd_micro: 5_000_000 });
      const row = await rt.store.task.mustGet(draft.id);
      const made = await client.taskAction(draft.id, {
        version: row.version,
        action: "make_ready",
      });
      expect(made.change?.sentence).toBe(
        '"Research local garden suppliers" is ready. It is larger than this session\'s budget, so it runs at your next Start.',
      );
      expect(made.change?.sentence).not.toMatch(/joins/);
      release();
      await ended(client, sessionId, "the $1.00 session");
      await settleSessions(rt);
      // It never ran here, and the session stayed within its budget.
      expect(
        (await client.task(draft.id)).runs,
        JSON.stringify((await rt.store.event.list(sessionId)).map((e) => [e.type, e.payload])),
      ).toEqual([]);
      expect((await client.task(draft.id)).task.status).toBe("ready");
      const s = await client.session(sessionId);
      expect(s.summary ?? "").toMatch(
        /Left for your next Start: "Research local garden suppliers" \(about \$\d+\.\d{2}\)/,
      );
      expect((await rt.store.session.mustGet(sessionId)).spent_usd_micro).toBeLessThanOrEqual(
        capUsdMicro,
      );
    } finally {
      release();
      await settleSessions(rt);
      await rt.close();
    }
  }, 120_000);

  // L4-money-204 (live check 4, L3-run-10): ten seconds after the person raised the project's
  // budget, the Start dialog said 'Nothing can run: "X" needs your answer.'; the task paused at
  // the budget went on only at the scheduler's next tick (up to 30 s).
  it("L4-money-204: right after a raise in Settings the Start dialog's check runs the paused task, its card is closed, and the change says so", async () => {
    const { rt, client } = await composeWithRolePlayer({});
    try {
      const me = await client.me();
      const project = await client.createProject({ name: "Club motto", goal: "A motto" });
      const motto = await readyTask(client, project.id, "Write the club motto in motto.txt");
      // Paused at the project's budget of $0.06, as the run left it.
      await rt.store.project.patch(project.id, { budget_usd_micro: 60_000 });
      await rt.store.task.patch(motto.id, { status: "needs_human", reason: "paused" });
      await fileBudgetStopCard({
        store: rt.store,
        task: await rt.store.task.mustGet(motto.id),
        session: null,
        humanId: rt.human.id,
        agentId: rt.agent.id,
        runId: null,
        stop: {
          capUsdMicro: 60_000,
          spentUsdMicro: 20_000,
          source: "project",
          specialist: "coder",
        },
        handoff: { stopped: "Half of it.", leftToDo: ["The rest"], stoppedBy: "budget" },
        now: rt.clock.nowIso(),
      });
      // l4-starts-carried (L4g-left-1): before the raise the check says the limit and what
      // changes it (it said "needs your answer" though the card asks nothing).
      // fixup-w8-l4-leftovers (L4i-left-28): $0.02 of the $0.06 was spent, so its card says
      // it paused before the budget ran out (before: "paused at the project's budget of $0.06").
      expect((await client.startCheck(project.id)).blocked?.sentence).toBe(
        'Nothing can run: "Write the club motto in motto.txt" paused before the project\'s budget ran out; raise it in Settings.',
      );
      // Settings: Project budget to $0.50, with its yes.
      const asked = await client.executeCommands({
        commands: [
          { name: "budget.set", params: { scope: "project", amountUsd: 0.5, project: project.id } },
        ],
        wordsUsed: "Settings: Project budget to 0.50",
        source: "ui",
        projectId: project.id,
      });
      const done =
        asked.status === "pending"
          ? await client.confirmCommand(asked.pendingId ?? "", { answer: "yes" })
          : asked;
      expect(done.status, JSON.stringify(done)).toBe("done");
      expect((done as { sentence?: string }).sentence ?? "").toMatch(
        / 1 paused task is ready again: it runs at your next Start\. Undo\.$/,
      );
      // No tick: the check right after the raise runs it.
      const check = await client.startCheck(project.id);
      expect(check.blocked).toBeNull();
      expect(check.runnable.map((t) => t.title)).toEqual(["Write the club motto in motto.txt"]);
      const card = (await client.inbox(me.id)).requests.find((r) => r.taskId === motto.id);
      expect(card?.status).toBe("withdrawn");
      expect(card?.outcome).toBe(
        '"Write the club motto in motto.txt" is ready again: its limit has room; it runs at your next Start.',
      );
      // The wake prepared it and started nothing (the hands-off setting is off).
      expect(rt.scheduler.isActive(rt.agent.id)).toBe(false);
      expect(rt.scheduler.pendingFor(rt.agent.id)).toBeUndefined();
      expect(await client.sessions({ projectId: project.id })).toEqual([]);
    } finally {
      await settleSessions(rt);
      await rt.close();
    }
  }, 120_000);

  it("L4-money-208: while a session works, the project's line is the bar's words with the count, and nothing has ended yet", async () => {
    // Live check 4 (C5L-12): 'Working on "Create index.html" (0 of 7 done)' on the header beside
    // the bar's 'the coder works on "Create index.html"'; one fact, the bar's words.
    const home = mkdtempSync(join(tmpdir(), "fr-ui-real-l4starts-208-"));
    homes.push(home);
    const model = createRolePlayer(
      benchOptionsFromEnv(
        { FORERUNNER_BENCH_DELAY_MS: "0" },
        new ModelCallLog({ file: join(home, "model-calls.jsonl") }),
      ),
    );
    let release = () => {};
    const gate = new Promise<void>((r) => {
      release = r;
    });
    const stream = model.stream.bind(model);
    // The specialist's calls wait until the case has read the line: the session is mid-task.
    model.stream = (req) =>
      detectRole(req).role === "specialist"
        ? (async function* () {
            await gate;
            yield* stream(req);
          })()
        : stream(req);
    const { rt, client } = await composeWithRolePlayer({}, { provider: model });
    let sessionId = "";
    try {
      const project = await client.createProject({ name: "Club site", goal: "A note" });
      await readyTask(client, project.id, "Write the club motto");
      await readyTask(client, project.id, "Write the club rules");
      const agentId = (await client.agents())[0]?.id ?? "";
      const started = await client.startSession({ agentId, projectId: project.id });
      expect(started.result, JSON.stringify(started)).toBe("started");
      sessionId = started.session?.id ?? "";
      await eventually(
        async () =>
          (await client.running()).some((v) => v.sessionId === sessionId && v.state === "working"),
        "the session to work on its first task (20 s)",
        async () => JSON.stringify(await client.running()),
        20_000,
      );
      const entry = (await client.running()).find((v) => v.sessionId === sessionId);
      expect(entry?.what).toMatch(/^the coder works on "Write the club (motto|rules)"$/);
      const what = entry?.what ?? "";
      const card = await client.project(project.id);
      expect(card.statusLine).toEqual({
        kind: "working",
        text: `${what.charAt(0).toUpperCase()}${what.slice(1)} (0 of 2 done)`,
        action: {
          kind: "link",
          label: "Open running session",
          to: `/sessions/${encodeURIComponent(sessionId)}`,
        },
      });
      // The Overview's Last result reads "Running now: Open the session" from these two.
      expect(card.working?.sessionId).toBe(sessionId);
      expect((await client.projectSummary(project.id)).lastSession ?? null).toBeNull();
    } finally {
      release();
      if (sessionId) await ended(client, sessionId, "the held session");
      await settleSessions(rt);
      await rt.close();
    }
  }, 120_000);

  it("L4-money-209: a start waiting behind another project's session is one start, said on its project, and Cancel drops it", async () => {
    // Live check 4 / run C (C5L-17): the header still offered Start session while the start
    // waited, and each press queued one more.
    const home = mkdtempSync(join(tmpdir(), "fr-ui-real-l4starts-209-"));
    homes.push(home);
    const model = createRolePlayer(
      benchOptionsFromEnv(
        { FORERUNNER_BENCH_DELAY_MS: "0" },
        new ModelCallLog({ file: join(home, "model-calls.jsonl") }),
      ),
    );
    let release = () => {};
    const gate = new Promise<void>((r) => {
      release = r;
    });
    const stream = model.stream.bind(model);
    model.stream = (req) =>
      detectRole(req).role === "specialist"
        ? (async function* () {
            await gate;
            yield* stream(req);
          })()
        : stream(req);
    const { rt, client } = await composeWithRolePlayer({}, { provider: model });
    let firstId = "";
    try {
      const club = await client.createProject({ name: "Club site", goal: "A note" });
      await readyTask(client, club.id, "Write the club motto");
      const birds = await client.createProject({ name: "Bird notes", goal: "A note" });
      await readyTask(client, birds.id, "Write notes/wren.md");
      const agentId = (await client.agents())[0]?.id ?? "";
      const first = await client.startSession({ agentId, projectId: club.id });
      expect(first.result, JSON.stringify(first)).toBe("started");
      firstId = first.session?.id ?? "";
      const queued = await client.startSession({ agentId, projectId: birds.id });
      expect(queued.result, JSON.stringify(queued)).toBe("queued");
      const card = await client.project(birds.id);
      expect(card.startsAfter).toBe("Club site");
      expect(card.statusLine).toEqual({
        kind: "paused",
        text: 'Starts after the session on "Club site"',
        action: {
          kind: "cancel",
          label: "Cancel",
          to: null,
          explain: "Cancel: it does not start after that session; its tasks wait for your Start.",
        },
      });
      // A second press keeps the one start.
      const again = await client.startSession({ agentId, projectId: birds.id });
      expect(again).toMatchObject({
        result: "queued",
        startId: queued.startId,
        session: null,
        sentence: 'A session of Bird notes already starts after the session on "Club site".',
      });
      const inLine = () =>
        rt.scheduler.pendingStarts(rt.agent.id).filter((e) => e.req.projectId === birds.id);
      expect(inLine()).toHaveLength(1);
      // Cancel on its line drops it; nothing starts for it when the other session ends.
      expect(await client.cancelContinuation(birds.id)).toEqual({
        cancelled: true,
        sentence:
          "Cancelled: the session of Bird notes does not start; its tasks wait for your Start.",
      });
      expect(inLine()).toEqual([]);
      expect((await client.project(birds.id)).startsAfter ?? null).toBeNull();
      release();
      await ended(client, firstId, "the session of Club site");
      await settleSessions(rt);
      expect(await client.sessions({ projectId: birds.id })).toEqual([]);
    } finally {
      release();
      await settleSessions(rt);
      await rt.close();
    }
  }, 120_000);

  it("L4-money-213: a Sessions row of a session that ended on questions says what still waits once, beside what needed the person", async () => {
    // Live check 4 (L4-session-12): '2 needed you · Ended: 1 task needs you'.
    const { rt, client } = await composeWithRolePlayer({
      FORERUNNER_BENCH_ASK: "phone number,rehearsal address",
    });
    try {
      const me = await client.me();
      const project = await client.createProject({ name: "Choir rows", goal: "A contact page" });
      for (const title of [
        "Add the choir's phone number to contact.html",
        "Add the choir's rehearsal address to contact.html",
      ])
        await readyTask(client, project.id, title);
      const first = await client.startSession({ agentId: rt.agent.id, projectId: project.id });
      const sessionId = first.session?.id ?? "";
      await ended(client, sessionId, "the session that asks");
      await settleSessions(rt);
      const cards = async () =>
        (await client.inbox(me.id)).requests.filter(
          (r) => r.status === "open" && r.reply === "form" && r.projectId === project.id,
        );
      await eventually(
        async () => (await cards()).length === 2,
        "both questions cards (20 s)",
        async () => (await client.inbox(me.id)).requests.map((r) => r.title).join(" | "),
        20_000,
      );
      const row = async () =>
        (await client.projectSessions(project.id)).rows.find((r) => r.id === sessionId);
      expect(await row()).toMatchObject({
        countsWords: "2 needed you",
        endedWords: "2 still need you",
      });
      const [phone] = await cards();
      await client.answerRequest(phone?.id ?? "", {
        version: phone?.version ?? 0,
        answer: {
          answers: [
            {
              question: personQuestionsOf(phone?.changeCard)?.questions[0] ?? "",
              answer: "079 123 45 67",
            },
          ],
        },
      });
      const after = await row();
      expect(after).toMatchObject({ countsWords: "2 needed you", endedWords: "1 still needs you" });
      expect(`${after?.countsWords} · ${after?.endedWords}`).not.toMatch(/Ended: 1 task needs you/);
      // The session page's badge keeps L-21's words.
      expect((await client.session(sessionId)).statusText).toBe("Ended: 1 task needs you");
    } finally {
      await settleSessions(rt);
      await rt.close();
    }
  }, 120_000);

  it("L4-money-207: once a later session of the project began, the crash Update offers no Continue, and a Continue sent after it gets only what is left", async () => {
    // Review of run L4g (bench walk 7): a session interrupted by a crash; Continue, then Stop
    // now on the continuation (its task Ready again): the Update offered 'the $1.00 left of
    // its budget' again for the interrupted session, and a second Continue started another
    // session with all of it, so the two could spend more than was left.
    const home = mkdtempSync(join(tmpdir(), "fr-ui-real-l4starts-207-"));
    homes.push(home);
    const env = { FORERUNNER_HOME: home };
    const dirs = appDirs({ env });
    const stateUrl = `sqlite:${join(home, "state.sqlite")}`;
    // The first review holds where the live one was (opening the page in a browser), so Quit
    // leaves the session for the next start to end as interrupted.
    let trying = false;
    const first = await composeWithRolePlayer(
      {},
      {
        env,
        dirs,
        stateUrl,
        tryIt: {
          tryPages: () => {
            trying = true;
            return new Promise(() => undefined);
          },
        },
      },
    );
    let projectId = "";
    let taskId = "";
    try {
      const project = await first.client.createProject({ name: "Bakery site", goal: "Pages" });
      projectId = project.id;
      const page = await first.client.createTask(project.id, {
        title: "Welcome page in welcome.html",
        outcome: "welcome.html greets the bakery's visitors",
        riskTier: 1,
        specialist: "coder",
      });
      taskId = page.id;
      const started = await first.client.startSession({ agentId: first.rt.agent.id, projectId });
      expect(started.result, JSON.stringify(started)).toBe("started");
      await eventually(
        async () =>
          trying &&
          (await first.client.tasks(projectId)).find((t) => t.id === taskId)?.display?.label ===
            "Being reviewed",
        "the task to read Being reviewed (30 s)",
        async () => (await first.client.tasks(projectId)).map((t) => t.status).join(", "),
        30_000,
      );
      const { app, token } = createDaemonApp(first.rt, { onShutdown: () => undefined });
      const quit = await app.request("/shutdown", {
        method: "POST",
        headers: { authorization: `Bearer ${token}` },
      });
      expect(quit.status).toBe(202);
    } finally {
      await first.rt.close();
    }

    // Forerunner starts again an hour later.
    const clock = new ShiftedClock("2026-03-05T09:00:00Z");
    const second = await composeWithRolePlayer({}, { env, dirs, stateUrl, tryIt: false, clock });
    try {
      const me = await second.client.me();
      const crash = async () =>
        (await second.client.inbox(me.id)).messages.find((m) =>
          m.body.startsWith("Your last session was interrupted when Forerunner closed."),
        );
      const offered = (await crash())?.action;
      expect(offered).toMatchObject({ kind: "continue", label: "Continue", projectId });
      const interruptedId = offered?.sessionId ?? "";
      const interrupted = await second.client.session(interruptedId);
      // A01 (W8j-mgsk-leftcent): what is left is the amount set less the amount booked, cut to whole
      // cents (before: the USD cap less the USD spent).
      const left = floorToCents(interrupted.budgetCap.usdMicro - interrupted.spent.usdMicro);
      expect(offered?.budgetLeft?.usdMicro).toBe(left);
      // F102 (ADR 0131): its own page offers the same Continue (before: "Interrupted: ..." with
      // no button, and Start on the Overview was the only way on).
      expect(interrupted.waitBlock).toMatchObject({
        text: 'Forerunner closed while this ran: "Welcome page in welcome.html" waits.',
        action: "continue",
        projectId,
        budgetLeft: { usdMicro: left },
      });
      // The Continue, as the Start dialog sends it; the critic takes its time, so the
      // continuation is still at work when the person presses Stop now on its page.
      second.bench.criticDelayMs = 60_000;
      const goesOn = await second.client.startSession({
        agentId: second.rt.agent.id,
        projectId,
        continues: interruptedId,
      });
      expect(goesOn.result, JSON.stringify(goesOn)).toBe("started");
      const continuationId = goesOn.session?.id ?? "";
      expect(goesOn.session?.budgetCap.usdMicro).toBe(left);
      const row = async () => (await second.client.tasks(projectId)).find((t) => t.id === taskId);
      // w8h-own-devices-rest (W8h-ghwd-recovery; changed for the design): the finished work was
      // kept for its review through the crash, so the continuation reviews it with no coder call
      // (before, the coder ran again and paid twice: that was the spend this case read). The
      // critic's call under way is what the continuation spends: Stop now waits for it to start.
      await eventually(
        async () =>
          (await row())?.display?.key === "review" &&
          (await second.client.sessionEvents(continuationId)).some(
            (e) => e.type === "critic.review_started",
          ),
        "the continuation's critic to review the task with its call under way (20 s)",
        async () => `${(await row())?.display?.label}`,
        20_000,
      );
      await second.client.stopSession(continuationId, "stopped from the live view");
      await ended(second.client, continuationId, "the stopped continuation");
      second.bench.criticDelayMs = 0;
      await settleSessions(second.rt);
      expect((await row())?.display?.label).toBe("Ready");
      // A later session of the project began: the Update offers no Continue (before: the same
      // Continue with all of the interrupted session's budget again), only Mark read.
      const update = await crash();
      expect(update?.body).toMatch(/^Your last session was interrupted when Forerunner closed\./);
      expect(update?.action).toBeUndefined();
      expect((await second.client.session(interruptedId)).waitBlock ?? null).toBeNull();
      // A Continue of the interrupted session sent after that (a Start dialog left open, the
      // phone) goes on with what is left of its promise: the continuation's spend is taken from
      // it, never the whole of it again.
      const spentByContinuation = (await second.client.session(continuationId)).spent.usdMicro;
      expect(spentByContinuation).toBeGreaterThan(0);
      const again = await second.client.startSession({
        agentId: second.rt.agent.id,
        projectId,
        continues: interruptedId,
      });
      expect(again.result, JSON.stringify(again)).toBe("started");
      expect(again.session?.budgetCap.usdMicro).toBe(
        floorToCents(
          interrupted.budgetCap.usdMicro - interrupted.spent.usdMicro - spentByContinuation,
        ),
      );
      await ended(second.client, again.session?.id ?? "", "the second continuation");
    } finally {
      second.bench.criticDelayMs = 0;
      await settleSessions(second.rt);
      await second.rt.close();
    }
  }, 120_000);
});

describe("l4-starts-carried, run L4", () => {
  const readyTask = (
    client: DaemonClient,
    projectId: string,
    title: string,
    dependsOn: string[] = [],
  ) =>
    client.createTask(projectId, {
      title,
      outcome: `${title} is written`,
      acceptanceCriteria: ["it is written"],
      priority: "medium",
      status: "ready",
      dependsOn,
      budgetUsdMicro: 0,
      specialist: "coder",
      riskTier: 0,
    });

  /** A task paused at the project's budget with its card, as a run leaves it (no room). */
  async function pausedAtProjectBudget(rt: RuntimeApp, taskId: string) {
    await rt.store.task.patch(taskId, { status: "needs_human", reason: "paused" });
    await fileBudgetStopCard({
      store: rt.store,
      task: await rt.store.task.mustGet(taskId),
      session: null,
      humanId: rt.human.id,
      agentId: rt.agent.id,
      runId: null,
      stop: { capUsdMicro: 60_000, spentUsdMicro: 60_000, source: "project", specialist: "coder" },
      handoff: { stopped: "Half of it.", leftToDo: ["The rest"], stoppedBy: "budget" },
      now: rt.clock.nowIso(),
    });
  }

  // L4g-left-1 (sibling of L4-money-204): a task paused at an outer limit that has no room
  // (nobody raised it) made the Start dialog and chat's start say 'Nothing can run: "X" needs
  // your answer.' with Open it, though the card asks nothing: only a raised limit helps.
  it("L4g-left-1: with a task paused at the project's budget and no room, the Start check and chat's start say the limit and that Settings changes it", async () => {
    const { rt, client } = await composeWithRolePlayer({});
    try {
      const project = await client.createProject({ name: "Club motto", goal: "A motto" });
      const motto = await readyTask(client, project.id, "Write the club motto");
      await rt.store.project.patch(project.id, { budget_usd_micro: 60_000 });
      await pausedAtProjectBudget(rt, motto.id);
      const said =
        'Nothing can run: "Write the club motto" paused at the project\'s budget of $0.06; raise it in Settings.';
      const check = await client.startCheck(project.id);
      expect(check.blocked).toEqual({
        kind: "nothing_runnable",
        sentence: said,
        action: { kind: "link", label: "Open Settings", to: "/settings#other-settings" },
        // fixup-l4-starts-carried: the work exists; only the limit holds it.
        holds: "limit",
      });
      // Chat's start says the same sentence (it read "no task is ready" before: no card fact).
      const asked = await client.executeCommands({
        commands: [{ name: "session.start", params: { project: project.id } }],
        wordsUsed: "start a session",
        source: "text",
        projectId: project.id,
      });
      expect(asked.status).toBe("refused");
      expect((asked as { reason?: string }).reason).toBe(said);
      // A task that waits on it names the limit too, never "needs your answer".
      const rules = await readyTask(client, project.id, "Write the club rules", [motto.id]);
      const waiting = await client.startCheck(project.id);
      expect(waiting.blocked?.sentence).toBe(
        'Nothing can run: "Write the club rules" waits on "Write the club motto", paused at the project\'s budget of $0.06; raise it in Settings.',
      );
      expect(waiting.blocked?.action).toEqual({
        kind: "link",
        label: "Open Settings",
        to: "/settings#other-settings",
      });
      // A dependency the person paused (no card) is said as theirs, never "needs your answer".
      await rt.store.task.patch(rules.id, { status: "cancelled" });
      const mine = await readyTask(client, project.id, "Write the club song");
      const after = await readyTask(client, project.id, "Sing the club song", [mine.id]);
      await client.taskAction(mine.id, { version: mine.version, action: "pause" });
      const paused = await client.startCheck(project.id);
      expect(paused.blocked?.sentence).toBe(
        'Nothing can run: "Sing the club song" waits on "Write the club song", which you paused.',
      );
      expect(paused.blocked?.action).toEqual({
        kind: "link",
        label: "Open Tasks",
        to: `/projects/${project.id}/tasks`,
      });
      expect(after.status).toBe("ready");
      // Nothing started or was spent.
      expect(await client.sessions({ projectId: project.id })).toEqual([]);
    } finally {
      await settleSessions(rt);
      await rt.close();
    }
  }, 120_000);

  // fixup-l4-starts-carried (the review's blocking 1 and 2): the Start dialog showed "Give your
  // agent work first" under the limit's sentence (the work exists; only the limit holds it), and
  // its waiting list said '"B" waits on "A", which needs your answer, so it cannot run. Answer
  // it in the Inbox ...' for a dependency paused at the project's budget and for one the person
  // paused (no card): the check sent only the stored status.
  it("L4g-left-1 (fixup): the Start check marks a held task's blocker and words each waiting dependency by what holds it, never 'needs your answer' without a card", async () => {
    const { rt, client } = await composeWithRolePlayer({});
    try {
      const project = await client.createProject({ name: "Club motto", goal: "A motto" });
      const motto = await readyTask(client, project.id, "Write the club motto");
      await rt.store.project.patch(project.id, { budget_usd_micro: 60_000 });
      await pausedAtProjectBudget(rt, motto.id);
      // Nothing else: the blocker names the limit and says a task holds the work.
      const alone = await client.startCheck(project.id);
      expect(alone.blocked?.holds).toBe("limit");
      // A task that waits on it: the list says the limit and what changes it.
      const rules = await readyTask(client, project.id, "Write the club rules", [motto.id]);
      const byLimit = (await client.startCheck(project.id)).waiting.find(
        (w) => w.taskId === rules.id,
      );
      expect(byLimit?.waitsOn).toEqual([
        {
          taskId: motto.id,
          title: "Write the club motto",
          status: "needs_human",
          held: {
            why: "limit",
            state: "paused at the project's budget of $0.06",
            advice:
              "Raise the project's budget in Settings, or change what it waits for on the Tasks tab.",
          },
        },
      ]);
      // A dependency the person paused (no card).
      const song = await readyTask(client, project.id, "Write the club song");
      const sing = await readyTask(client, project.id, "Sing the club song", [song.id]);
      await client.taskAction(song.id, { version: song.version, action: "pause" });
      // A dependency a run left paused with no card, not the person's pause.
      const flag = await readyTask(client, project.id, "Draw the club flag");
      const wave = await readyTask(client, project.id, "Wave the club flag", [flag.id]);
      await rt.store.task.patch(flag.id, {
        status: "needs_human",
        reason: "paused",
        author_human: null,
        author_agent: rt.agent.id,
      } as never);
      // A dependency whose card asks (Continue at its own budget).
      const logo = await readyTask(client, project.id, "Draw the club logo");
      const print = await readyTask(client, project.id, "Print the club logo", [logo.id]);
      await rt.store.task.patch(logo.id, { status: "needs_human", reason: "paused" });
      await fileBudgetStopCard({
        store: rt.store,
        task: await rt.store.task.mustGet(logo.id),
        session: null,
        humanId: rt.human.id,
        agentId: rt.agent.id,
        runId: null,
        stop: {
          capUsdMicro: 60_000,
          spentUsdMicro: 60_000,
          source: "task_budget",
          specialist: "coder",
        },
        handoff: { stopped: "Half of it.", leftToDo: ["The rest"], stoppedBy: "budget" },
        now: rt.clock.nowIso(),
      });
      const check = await client.startCheck(project.id);
      const heldOf = (taskId: string) =>
        check.waiting.find((w) => w.taskId === taskId)?.waitsOn[0]?.held;
      expect(heldOf(sing.id)).toEqual({
        why: "paused",
        state: "which you paused",
        advice: 'Resume "Write the club song", or change what it waits for on the Tasks tab.',
      });
      expect(heldOf(wave.id)).toEqual({
        why: "paused",
        state: "which is paused",
        advice: 'Resume "Draw the club flag", or change what it waits for on the Tasks tab.',
      });
      expect(heldOf(print.id)).toEqual({
        why: "answer",
        state: "which needs your answer",
        advice: "Answer it in the Inbox, or change what it waits for on the Tasks tab.",
      });
      expect(check.blocked?.holds).toBe("limit");
      expect(await client.sessions({ projectId: project.id })).toEqual([]);
    } finally {
      await settleSessions(rt);
      await rt.close();
    }
  }, 120_000);

  // L4g-left-2 (sibling of L4-money-203): while a $1.00 session ran, chat's read-back of
  // "make it ready" for a draft larger than its whole work budget said 'It joins this session if
  // budget is left after its own tasks, else your next Start.': the preview had no estimate.
  it("L4g-left-2: chat's Make ready on a draft larger than the running session's budget happens at once and says it runs at your next Start, as the press does", async () => {
    let reached: () => void = () => undefined;
    const reachedP = new Promise<void>((r) => {
      reached = r;
    });
    let release: () => void = () => undefined;
    const released = new Promise<void>((r) => {
      release = r;
    });
    let armed = true;
    const player = createRolePlayer(
      benchOptionsFromEnv(
        { FORERUNNER_BENCH_DELAY_MS: "0" },
        new ModelCallLog({
          file: join(mkdtempSync(join(tmpdir(), "fr-l4carried-left2-")), "c.jsonl"),
        }),
      ),
    );
    const stream = player.stream.bind(player);
    player.stream = (req) => {
      if (!armed || detectRole(req).role !== "specialist") return stream(req);
      armed = false;
      return (async function* () {
        reached();
        await released;
        yield* stream(req);
      })();
    };
    const { rt, client } = await composeWithRolePlayer({}, { provider: player });
    try {
      const me = await client.me();
      const project = await client.createProject({ name: "Garden club", goal: "A club page" });
      const intro = await readyTask(client, project.id, "Write the intro");
      await rt.store.task.patch(intro.id, { est_cost_usd_micro: 50_000 });
      const started = await client.startSession({
        agentId: rt.agent.id,
        projectId: project.id,
        budgetUsdMicro: 1_000_000,
      });
      const sessionId = started.session?.id ?? "";
      await reachedP;
      const draft = async (title: string, est: number) => {
        const t = await client.createTask(project.id, {
          title,
          outcome: `${title} is written`,
          acceptanceCriteria: ["it is written"],
          priority: "medium",
          status: "draft",
          dependsOn: [],
          budgetUsdMicro: 0,
          specialist: "coder",
          riskTier: 0,
        });
        await rt.store.task.patch(t.id, { est_cost_usd_micro: est });
        return t;
      };
      await draft("Research local garden suppliers", 5_000_000);
      await draft("Write the club motto", 20_000);
      const say = (text: string) =>
        client.chat({
          humanId: me.id,
          agentId: rt.agent.id,
          projectId: project.id,
          projectTab: true,
          text,
          source: "text",
        });
      const large = await say(
        'tool: task_transition {"task": "Research local garden suppliers", "to": "ready"}',
      );
      expect(large.pendingConfirmation).toBeNull();
      expect(large.actions.map((x) => x.summary)).toEqual([
        '"Research local garden suppliers" is ready. It is larger than this session\'s budget, so it runs at your next Start.',
      ]);
      // One that fits joins the session now.
      const small = await say(
        'tool: task_transition {"task": "Write the club motto", "to": "ready"}',
      );
      expect(small.pendingConfirmation).toBeNull();
      expect(small.actions.map((x) => x.summary)).toEqual([
        '"Write the club motto" is ready. It joins the session that is running.',
      ]);
      release();
      await eventually(
        async () =>
          ["completed", "stopped", "failed", "killed"].includes(
            (await client.session(sessionId)).status,
          ),
        "the $1.00 session to end (30 s)",
        async () => (await client.session(sessionId)).status,
        30_000,
      );
    } finally {
      release();
      await settleSessions(rt);
      await rt.close();
    }
  }, 120_000);

  // L4d-left-2 (the session lead's decision at the L4d merge, 2026-11-23; the owner can
  // overrule): a start under a refused credential is refused in words outright, also with no
  // session kept, with the Start dialog's sentence. Before, POST /sessions (the Start the API,
  // the phone and Continue send) started a session that met the refusal and ended to wait,
  // while the dialog's Start was off and the user guide promised "every Start says the same".
  it("L4d-left-2: with the API key refused and no session kept, POST /sessions is refused with the Start dialog's sentence and starts nothing", async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-ui-real-l4carried-refused-"));
    const clock = new SimulatedClock("2026-03-05T08:00:00Z");
    const refusedKey = ["sk-ant-api03-", "refused", "6".repeat(40)].join(""); // not-a-secret
    const model = createRolePlayer(
      benchOptionsFromEnv(
        { FORERUNNER_BENCH_DELAY_MS: "0" },
        new ModelCallLog({ file: join(home, "model-calls.jsonl") }),
      ),
    );
    const standIn = messagesApiStandIn({
      model,
      clock,
      answerFor: keyRule({ refuse: ["refused"] }),
    });
    const rt = await composeRuntime({
      env: { FORERUNNER_HOME: home },
      dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
      config: null,
      clock,
      stateUrl: `sqlite:${join(home, "state.sqlite")}`,
      vault: new MemoryVault({ anthropic_api_key: refusedKey }),
      fetchImpl: standInFetch(standIn, {
        fallback: async () => new Response("not here", { status: 404 }),
      }),
      registryDir: REGISTRY,
      identity: { humanName: "J", timezone: "Europe/Zurich", agentName: "Alice" },
      appVersion: "0.0.0-ui-contract",
      sandboxDetection: NO_ENGINE,
      startServices: false,
    });
    const { app, token } = createDaemonApp(rt);
    const client = createClient(
      {
        baseUrl: "http://daemon.test",
        token,
        source: "env",
        installId: null,
        platform: null,
        shellVersion: null,
      },
      (input, init) => Promise.resolve(app.request(input, init)),
    );
    try {
      // The key's refusal is known: the plan from a brief met it first (live check 4's LC-C21).
      const planned = await client.createProject({
        name: "Plan first",
        goal: goalFromBrief("A page that shows a random quote."),
        brief: "A page that shows a random quote.",
        intake: true,
      });
      await eventually(
        async () => (await client.intakeStatus(planned.id)).state === "waiting",
        "the planning to wait for a new key (20 s)",
        async () => JSON.stringify(await client.intakeStatus(planned.id)),
        20_000,
      );
      const project = await client.createProject({ name: "Field notes", goal: "A note" });
      await readyTask(client, project.id, "Write notes/today.md");
      const dialog = (await client.startCheck(project.id)).blocked;
      expect(dialog?.sentence).toBe("Nothing can run until you save a new API key in Settings.");
      const agentId = (await client.agents())[0]?.id ?? "";
      const refused = await client.startSession({ agentId, projectId: project.id }).then(
        () => null,
        (e: unknown) => e,
      );
      expect(refused).toBeInstanceOf(ApiError);
      expect((refused as ApiError).status).toBe(400);
      expect((refused as ApiError).message).toBe(dialog?.sentence);
      // Chat's start says the same sentence (L4-creds-8).
      const chat = await client.executeCommands({
        commands: [{ name: "session.start", params: { project: project.id } }],
        wordsUsed: "start a session",
        source: "text",
        projectId: project.id,
      });
      expect((chat as { reason?: string }).reason).toBe(dialog?.sentence);
      // Nothing started, nothing is kept, nothing was spent; the task stays ready.
      expect(await client.sessions({ projectId: project.id })).toEqual([]);
      expect(rt.scheduler.isActive(rt.agent.id)).toBe(false);
      expect(await rt.continuations.waiting(project.id)).toBeNull();
      expect((await client.tasks(project.id)).map((t) => t.status)).toEqual(["ready"]);
      // The phone's start meets the same refusal (the daemon's one check for a person's start).
      expect(await rt.refusedStart(project.id)).toBe(dialog?.sentence);
      // fixup-l4-starts-carried (the review's notes): with Stop all on, the API's Start says Stop
      // all's sentence, as the dialog does, not the key's; the phone's Start (which lifts Stop
      // all only when it can start) still meets the key's sentence, before it lifts anything
      // (the watcher's row: packages/runtime/test/remote-watcher.test.ts).
      await client.kill({ scope: "all", reason: "stop all from the UI" });
      const killed = await client.startSession({ agentId, projectId: project.id }).then(
        () => null,
        (e: unknown) => e,
      );
      expect((killed as ApiError).message).toBe(KILL_ACTIVE_START_MESSAGE);
      expect(await rt.refusedStart(project.id)).toBeNull();
      expect(await rt.refusedStart(project.id, { evenStopped: true })).toBe(dialog?.sentence);
      expect(rt.kill.isFrozen({ agentId: rt.agent.id })).toBe(true);
      expect(await client.sessions({ projectId: project.id })).toEqual([]);
    } finally {
      await settleSessions(rt);
      await rt.close();
      removeHomes([home]);
    }
  }, 120_000);

  // L4a-left-5 (L4-creds-8 part 3, never on the cut line since L4a): chat's "run it now" while
  // the subscription rests read back 'Start a session on Map notes (up to $5.00)?' and the
  // session then ended at once to wait (nothing moved or was spent). The Start dialog keeps such
  // a start for the reset ("Start at 11:40"); chat's start does the same, with its own read-back
  // and an Undo that drops it.
  it("L4a-left-5: chat's start while the subscription rests is kept for its reset with its own read-back, Undo drops it, and kept again it starts once at the reset", async () => {
    const clock = new SimulatedClock("2026-03-05T08:00:00Z");
    const home = mkdtempSync(join(tmpdir(), "fr-ui-real-l4carried-kept-"));
    const resetAt = "2026-03-05T10:40:00.000Z";
    const oauth = ["sk-ant-oat01-", "keptchat", "8".repeat(40)].join(""); // not-a-secret
    const apiKey = ["sk-ant-api03-", "keptchat", "9".repeat(40)].join(""); // not-a-secret
    const sdkCalls: string[] = [];
    const sdkQuery: NonNullable<ComposeOptions["sdkQuery"]> = ({ prompt }) => {
      sdkCalls.push(prompt);
      const atLimit = sdkCalls.length <= 1;
      return (async function* () {
        yield { type: "system", subtype: "init", session_id: "sdk" };
        if (atLimit) {
          yield {
            type: "rate_limit_event",
            rate_limit_info: { status: "rejected", resetsAt: Date.parse(resetAt) / 1000 },
          };
          yield {
            type: "assistant",
            error: "rate_limit",
            message: { content: [{ type: "text", text: "You've hit your limit" }] },
          };
          yield { type: "result", subtype: "success", is_error: true, result: "limit" };
          return;
        }
        yield {
          type: "assistant",
          message: {
            id: `m${sdkCalls.length}`,
            content: [{ type: "text", text: "Wrote it. Lesson: none." }],
            usage: { input_tokens: 10, output_tokens: 5 },
          },
        };
        yield { type: "result", subtype: "success", is_error: false, result: "Wrote it." };
      })();
    };
    const onKey = new ScriptedProvider([{ text: "Done on the API key. Lesson: none." }], clock);
    const rt = await composeRuntime({
      env: { FORERUNNER_HOME: home },
      dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
      config: null,
      clock,
      stateUrl: "sqlite::memory:",
      vault: new MemoryVault({ anthropic_subscription_token: oauth, anthropic_api_key: apiKey }),
      provider: new AcceptingCriticProvider(onKey),
      sdkQuery,
      registryDir: REGISTRY,
      identity: { humanName: "J", timezone: "Europe/Zurich", agentName: "Alice" },
      appVersion: "0.0.0-ui-contract",
      sandboxDetection: NO_ENGINE,
      startServices: false,
    });
    const { app, token } = createDaemonApp(rt);
    const client = createClient(
      {
        baseUrl: "http://daemon.test",
        token,
        source: "env",
        installId: null,
        platform: null,
        shellVersion: null,
      },
      (input, init) => Promise.resolve(app.request(input, init)),
    );
    const ended = (s: { status: string }) => !["running", "paused", "planned"].includes(s.status);
    try {
      const project = await client.createProject({ name: "Map notes", goal: "A note" });
      await readyTask(client, project.id, "Write notes/map.md");
      const agentId = (await client.agents())[0]?.id ?? "";
      // The first Start meets the limit (10:40 UTC, 11:40 in Zurich) and ends to wait; the
      // person cancels that wait: the subscription still rests and nothing is kept.
      const first = await client.startSession({ agentId, projectId: project.id });
      const firstId = first.session?.id ?? "";
      await eventually(
        async () => ended(await client.session(firstId)),
        "the first session to end (20 s)",
        async () => (await client.session(firstId)).status,
        20_000,
      );
      expect((await client.cancelContinuation(project.id)).cancelled).toBe(true);
      const say = () =>
        client.executeCommands({
          commands: [{ name: "session.start", params: { project: project.id } }],
          wordsUsed: "run it now",
          source: "text",
          projectId: project.id,
        });
      const asked = await say();
      expect(asked.status, JSON.stringify(asked)).toBe("pending");
      expect((asked as { readback?: string }).readback).toMatch(
        /^Start a session on Map notes at 11:40 \(up to \$\d+\.\d{2}\)\?$/,
      );
      const done = await client.confirmCommand(asked.pendingId ?? "", { answer: "tap" });
      expect(done.status, JSON.stringify(done)).toBe("done");
      expect((done as { sentence?: string }).sentence).toBe(
        "A session of Map notes starts at 11:40.",
      );
      // Kept, not started: one session so far, nothing runs, the project says its start waits.
      expect(await client.sessions({ projectId: project.id })).toHaveLength(1);
      expect(rt.scheduler.isActive(rt.agent.id)).toBe(false);
      expect((await client.project(project.id)).startWait).toBe("kept");
      expect(await rt.continuations.waiting(project.id)).toBe(
        "A session of Map notes starts at 11:40.",
      );
      // Undo drops it: nothing starts at the reset.
      await client.undoChange(done.changeLogId ?? "");
      expect(await rt.continuations.waiting(project.id)).toBeNull();
      expect((await client.project(project.id)).startWait ?? null).toBeNull();
      // Kept again, it starts once at the reset, by the person.
      const again = await say();
      const keptAgain = await client.confirmCommand(again.pendingId ?? "", { answer: "tap" });
      expect((keptAgain as { sentence?: string }).sentence).toBe(
        "A session of Map notes starts at 11:40.",
      );
      clock.set(Date.parse("2026-03-05T10:41:00Z"));
      await rt.scheduler.tick();
      await eventually(
        async () => (await client.tasks(project.id)).every((t) => t.status === "done"),
        "the session kept for the reset to finish the task (30 s)",
        async () => (await client.tasks(project.id)).map((t) => t.status).join(", "),
        30_000,
      );
      const sessions = await client.sessions({ projectId: project.id });
      expect(sessions).toHaveLength(2);
    } finally {
      await settleSessions(rt);
      await rt.close();
      removeHomes([home]);
    }
  }, 120_000);

  // fixup-l4-starts-carried (the review's blocking 3): the Undo of a start kept from chat was
  // never refused. Once that start had run at the reset, its Undo still answered "Undone: a
  // session on Map notes on your PC is back to no session.", and it dropped whatever the project
  // had kept then (a Start kept later from the dialog, or the person's session waiting to go on).
  it("L4a-left-5 (fixup): the Undo of a start kept from chat drops only that start, after a restart too, and once it ran or was cancelled the Undo is refused in words", async () => {
    const clock = new SimulatedClock("2026-03-05T08:00:00Z");
    const home = mkdtempSync(join(tmpdir(), "fr-ui-real-l4carried-keptundo-"));
    const resetAt = "2026-03-05T10:40:00.000Z";
    const oauth = ["sk-ant-oat01-", "keptundo", "8".repeat(40)].join(""); // not-a-secret
    const apiKey = ["sk-ant-api03-", "keptundo", "9".repeat(40)].join(""); // not-a-secret
    let calls = 0;
    const sdkQuery: NonNullable<ComposeOptions["sdkQuery"]> = () => {
      calls += 1;
      const atLimit = calls <= 1;
      return (async function* () {
        yield { type: "system", subtype: "init", session_id: "sdk" };
        if (atLimit) {
          yield {
            type: "rate_limit_event",
            rate_limit_info: { status: "rejected", resetsAt: Date.parse(resetAt) / 1000 },
          };
          yield {
            type: "assistant",
            error: "rate_limit",
            message: { content: [{ type: "text", text: "You've hit your limit" }] },
          };
          yield { type: "result", subtype: "success", is_error: true, result: "limit" };
          return;
        }
        yield {
          type: "assistant",
          message: {
            id: `m${calls}`,
            content: [{ type: "text", text: "Wrote it. Lesson: none." }],
            usage: { input_tokens: 10, output_tokens: 5 },
          },
        };
        yield { type: "result", subtype: "success", is_error: false, result: "Wrote it." };
      })();
    };
    // The same home and state file for both boots: the kept start's id is read back after it.
    const boot = async () => {
      const onKey = new ScriptedProvider([{ text: "Done on the API key. Lesson: none." }], clock);
      const rt = await composeRuntime({
        env: { FORERUNNER_HOME: home },
        dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
        config: null,
        clock,
        stateUrl: `sqlite:${join(home, "state.sqlite")}`,
        vault: new MemoryVault({ anthropic_subscription_token: oauth, anthropic_api_key: apiKey }),
        provider: new AcceptingCriticProvider(onKey),
        sdkQuery,
        registryDir: REGISTRY,
        identity: { humanName: "J", timezone: "Europe/Zurich", agentName: "Alice" },
        appVersion: "0.0.0-ui-contract",
        sandboxDetection: NO_ENGINE,
        startServices: false,
      });
      const { app, token } = createDaemonApp(rt);
      const client = createClient(
        {
          baseUrl: "http://daemon.test",
          token,
          source: "env",
          installId: null,
          platform: null,
          shellVersion: null,
        },
        (input, init) => Promise.resolve(app.request(input, init)),
      );
      return { rt, client };
    };
    const ended = (s: { status: string }) => !["running", "paused", "planned"].includes(s.status);
    const gone =
      "the start kept for the reset has already run or was cancelled; there is nothing to undo";
    let { rt, client } = await boot();
    try {
      const project = await client.createProject({ name: "Map notes", goal: "A note" });
      await readyTask(client, project.id, "Write notes/map.md");
      const agentId = (await client.agents())[0]?.id ?? "";
      const first = await client.startSession({ agentId, projectId: project.id });
      const firstId = first.session?.id ?? "";
      await eventually(
        async () => ended(await client.session(firstId)),
        "the first session to end to wait (20 s)",
        async () => (await client.session(firstId)).status,
        20_000,
      );
      expect((await client.cancelContinuation(project.id)).cancelled).toBe(true);
      const keepFromChat = async () => {
        const asked = await client.executeCommands({
          commands: [{ name: "session.start", params: { project: project.id } }],
          wordsUsed: "run it now",
          source: "text",
          projectId: project.id,
        });
        const done = await client.confirmCommand(asked.pendingId ?? "", { answer: "tap" });
        expect((done as { sentence?: string }).sentence).toBe(
          "A session of Map notes starts at 11:40.",
        );
        return done.changeLogId ?? "";
      };
      const row = async (id: string) =>
        (await client.changes({ projectId: project.id })).find((c) => c.id === id);
      // Kept from chat, then the daemon restarts: the Undo still drops that start.
      const beforeRestart = await keepFromChat();
      await settleSessions(rt);
      await rt.close();
      ({ rt, client } = await boot());
      expect((await row(beforeRestart))?.undoable).toBe(true);
      const undone = await client.undoChange(beforeRestart);
      expect(undone.status, JSON.stringify(undone)).toBe("done");
      expect(await rt.continuations.waiting(project.id)).toBeNull();
      // Kept from chat, then cancelled on the project's line; the person then keeps a Start from
      // the dialog. The chat's Undo is refused and the dialog's kept Start stays.
      const fromChat = await keepFromChat();
      expect((await client.cancelContinuation(project.id)).cancelled).toBe(true);
      const fromDialog = await client.startSession({ agentId, projectId: project.id });
      expect(fromDialog.result).toBe("kept");
      expect((await row(fromChat))?.undoBlockedReason).toBe(gone);
      const stale = await client.undoChange(fromChat);
      expect(stale.status, JSON.stringify(stale)).toBe("refused");
      expect((stale as { reason?: string }).reason).toBe(gone);
      expect(await rt.continuations.waiting(project.id)).toBe(
        "A session of Map notes starts at 11:40.",
      );
      expect((await row(fromChat))?.undoState).toBe("irreversible");
      // The dialog's Start is cancelled; one kept from chat runs at the reset; its Undo is then
      // refused, never "Undone".
      expect((await client.cancelContinuation(project.id)).cancelled).toBe(true);
      const ran = await keepFromChat();
      clock.set(Date.parse("2026-03-05T10:41:00Z"));
      await rt.scheduler.tick();
      await eventually(
        async () => (await client.tasks(project.id)).every((t) => t.status === "done"),
        "the start kept from chat to run at the reset and finish the task (30 s)",
        async () => (await client.tasks(project.id)).map((t) => t.status).join(", "),
        30_000,
      );
      await settleSessions(rt);
      expect((await row(ran))?.undoBlockedReason).toBe(gone);
      const late = await client.undoChange(ran);
      expect(late.status, JSON.stringify(late)).toBe("refused");
      expect((late as { reason?: string }).reason).toBe(gone);
      expect((await row(ran))?.undoState).toBe("irreversible");
    } finally {
      await settleSessions(rt);
      await rt.close();
      removeHomes([home]);
    }
  }, 120_000);
});

/**
 * fixup-w8-l4-leftovers, wave 8 (L4i-left-31, the review's blocking item 1): GET /sessions/:id
 * and GET /projects/:id/sessions, read by the UI's client, say a done task whose review waits
 * for room as its row says it. The session is stored as the runner leaves it (the composed run
 * is packages/runtime/test/task-budget-all.test.ts' 'w8-l4-leftovers, wave 8' case). Before, the
 * badge read "Ended: 1 paused" and the row "1 done, 1 paused · Ended: 1 paused".
 */
describe("w8-l4-leftovers, wave 8: a review that waits is said one way on the session page and the Sessions row (L4i-left-31)", () => {
  it("the badge, the counts and the end words say the review waits for room", async () => {
    const { rt, client } = await composeWithRolePlayer({});
    try {
      const project = await client.createProject({ name: "Pond notes", goal: "Notes" });
      const pond = await client.createTask(project.id, {
        title: "Write the pond notes",
        outcome: "notes/pond.md exists",
        riskTier: 1,
        specialist: "coder",
      });
      const frog = await client.createTask(project.id, {
        title: "Write the frog notes",
        outcome: "notes/frogs.md exists",
        riskTier: 1,
        specialist: "coder",
      });
      await rt.store.task.patch(pond.id, { status: "needs_human" } as never);
      await rt.store.task.patch(frog.id, { status: "done" } as never);
      const row = await rt.store.session.insert({
        agent_id: rt.agent.id,
        project_id: project.id,
        trigger: "manual",
        plan: { startedBy: { by: "person" } } as never,
        reason: "who asked for the session",
        author_agent: rt.agent.id,
        budget_cap_usd_micro: 5_000_000,
        step_cap: 100,
        spent_usd_micro: 20_000,
        steps: 15,
        status: "planned",
        summary: "",
        handoff: {},
        runner: "pc",
      });
      const running = await rt.store.session.setStatus(row.id, row.version, "running");
      await rt.store.session.setStatus(running.id, running.version, "completed", {
        handoff: {
          stop_reason: "completed",
          done: [frog.id],
          blocked: [pond.id],
          paused: [pond.id],
          review_waits: [pond.id],
          outcome: {
            done: [{ id: frog.id, title: frog.title }],
            failed: [],
            needsYou: [],
            paused: [
              {
                id: pond.id,
                title: pond.title,
                limit: "its budget of $0.01",
                reviewWaits: true,
              },
            ],
            leftOver: [],
            waiting: [],
            waitingForDocker: [],
            stopReason: "completed",
            spentUsdMicro: 20_000,
          },
        } as never,
      });
      expect((await client.session(row.id)).statusText).toBe("Ended: 1 review waits for room");
      const listed = (await client.projectSessions(project.id)).rows.find((r) => r.id === row.id);
      expect(listed).toMatchObject({
        countsWords: "1 done, 1 review waits for room",
        endedWords: "Ended: 1 review waits for room",
        tasks: { done: 1, paused: 0, reviewWaits: 1 },
      });
      // Once the person answered its card (the task no longer waits), the badge says Done.
      await rt.store.task.patch(pond.id, { status: "done" } as never);
      expect((await client.session(row.id)).statusText).toBe("Done");
    } finally {
      await settleSessions(rt);
      await rt.close();
    }
  }, 60_000);
});

// w8f-own-devices-tail, wave 8 (W8e-left-40, W8b-left-30): the Sessions list left out a session
// that stopped to wait for the plan's approval and one another session goes on with, when they
// had run nothing and spent nothing. Both are listed through GET /projects/:id/sessions, and
// still after the daemon starts again on the same home.
describe("w8f-own-devices-tail, wave 8: the Sessions list shows every stopped session the person meets (W8e-left-40)", () => {
  const homes: string[] = [];
  afterAll(() => removeHomes(homes));

  it("a session stopped for the plan's approval and one a later session continues are listed, before and after a restart", async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-ui-real-w8f-listed-"));
    homes.push(home);
    const open = async () => {
      const clock = new SimulatedClock("2026-11-30T08:00:00Z");
      const rt = await composeRuntime({
        env: { FORERUNNER_HOME: home },
        dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
        config: null,
        clock,
        stateUrl: `sqlite:${join(home, "state.sqlite")}`,
        vault: new MemoryVault(),
        provider: new ScriptedProvider([{ text: "ok" }], clock),
        registryDir: REGISTRY,
        identity: { humanName: "Ada", agentName: "Alice" },
        appVersion: "0.0.0-ui-contract",
        sandboxDetection: NO_ENGINE,
        startServices: false,
      });
      const { app, token } = createDaemonApp(rt);
      const client = createClient(
        {
          baseUrl: "http://daemon.test",
          token,
          source: "env",
          installId: null,
          platform: null,
          shellVersion: null,
        },
        (input, init) => Promise.resolve(app.request(input, init)),
      );
      return { rt, client, clock };
    };
    const a = await open();
    let projectId = "";
    const expected: string[] = [];
    try {
      const project = await a.client.createProject({ name: "Quote page", goal: "Quotes" });
      projectId = project.id;
      const ended = async (fields: Record<string, unknown>, handoff: Record<string, unknown>) => {
        await a.clock.advance(1_000);
        const row = await a.rt.store.session.insert({
          agent_id: a.rt.agent.id,
          project_id: project.id,
          reason: "who asked for the session",
          author_agent: a.rt.agent.id,
          ...fields,
        } as never);
        const on = await a.rt.store.session.setStatus(row.id, row.version, "running");
        await a.rt.store.session.setStatus(on.id, on.version, "stopped", {
          handoff: handoff as never,
        });
        return row.id;
      };
      const awaits = await ended(
        { trigger: "schedule", plan: {} },
        { stop_reason: "plan_awaiting_approval" },
      );
      const continued = await ended(
        { trigger: "message", plan: {} },
        { stop_reason: "budget_exhausted" },
      );
      const goesOn = await ended(
        { trigger: "manual", plan: { startedBy: { by: "continuation", continues: continued } } },
        { stop_reason: "done" },
      );
      expected.push(goesOn, continued, awaits);
      const view = await a.client.projectSessions(project.id);
      expect(view.rows.map((r) => r.id)).toEqual(expected);
      expect(view.count).toBe(3);
    } finally {
      await a.rt.close();
    }
    const b = await open();
    try {
      const view = await b.client.projectSessions(projectId);
      expect(view.rows.map((r) => r.id)).toEqual(expected);
      expect(view.count).toBe(3);
    } finally {
      await b.rt.close();
    }
  }, 60_000);
});

// w8g-start-money, wave 8 (W8f-left-32): GET /projects/:id/sessions through the UI's client, for
// a continuation that plans now (its row as the runner writes it at its first write, with
// `plan.startedBy` 'continuation', and its first two log lines): the working row reads 'Notes ·
// plans the session' with 'goes on with your session of 10:00' as why it started. The composed
// case that the runner writes it so is continuation.test.ts' W8f-left-32 case.
describe("w8g-start-money, wave 8: a continuation's Sessions row while it plans (W8f-left-32)", () => {
  it("the working row says it goes on with the person's earlier session, exact text", async () => {
    const { rt, client } = await composeWithRolePlayer({}, {});
    try {
      const project = await client.createProject({ name: "Notes", goal: "Notes" });
      const earlier = await rt.store.session.insert({
        agent_id: rt.agent.id,
        project_id: project.id,
        trigger: "manual",
        plan: { startedBy: { by: "person" } },
        reason: "who asked for the session",
        author_agent: rt.agent.id,
        budget_cap_usd_micro: 5_000_000,
        step_cap: 10,
        spent_usd_micro: 0,
        steps: 0,
      } as never);
      const going = await rt.store.session.insert({
        agent_id: rt.agent.id,
        project_id: project.id,
        trigger: "budget_reset",
        plan: { startedBy: { by: "continuation", continues: earlier.id, continuesAt: "10:00" } },
        reason: "who asked for the session",
        author_agent: rt.agent.id,
        budget_cap_usd_micro: 4_000_000,
        step_cap: 10,
        spent_usd_micro: 0,
        steps: 0,
        started_at: rt.clock.nowIso(),
        status: "planned",
      } as never);
      await rt.store.session.start(going.id, going.version);
      await rt.store.event.append(going.id, "session.continues", {
        continues: earlier.id,
        at: "10:00",
      });
      await rt.store.event.append(going.id, "session.started", {
        trigger: "budget_reset",
        by: "continuation",
        continues: earlier.id,
        budgetCapUsdMicro: 4_000_000,
      });
      const listed = await client.projectSessions(project.id);
      const row = listed.working.find((r) => r.id === going.id);
      expect({ gist: row?.gist, startedBy: row?.startedBy }).toEqual({
        gist: "Notes · plans the session",
        startedBy: "goes on with your session of 10:00",
      });
      // w8h-words-redo (W8g-sm2-runbar): the run bar (GET /running) says whose session it goes on
      // with while it plans, as the row does (before: 'Notes · plans the session').
      const bar = (await client.running()).find((v) => v.sessionId === going.id);
      expect({ text: bar?.text, what: bar?.what }).toEqual({
        text: "Notes · goes on with your session of 10:00",
        what: "goes on with your session of 10:00",
      });
    } finally {
      await settleSessions(rt);
      await rt.close();
    }
  }, 60_000);
});

// w8i-words-nc, wave 8 (W8e-left-73; design section 5 rule 5): a session that spent nothing named
// "$0.00" on its Sessions row (GET /projects/:id/sessions spentWords) beside a summary that
// names no money. Its row names no amount now; one that spent something keeps its figure. (The
// real-daemon regexes that accepted "$0.00" elsewhere accept "" now.)
describe("w8i-words-nc, wave 8: a session that spent nothing (W8e-left-73)", () => {
  it("GET /projects/:id/sessions: no amount for the session that spent nothing; the figure for one that spent", async () => {
    const { rt, client } = await composeWithRolePlayer({}, { startServices: false });
    try {
      const project = await client.createProject({ name: "Garden club", goal: "A page" });
      const insert = (spent: number) =>
        rt.store.session.insert({
          agent_id: rt.agent.id,
          project_id: project.id,
          trigger: "manual",
          // The person's own Start: listed even when it ran and spent nothing (W8e-left-40).
          plan: { startedBy: { by: "person" } },
          reason: "the person's Start",
          author_human: rt.human.id,
          budget_cap_usd_micro: 5_000_000,
          step_cap: 100,
          spent_usd_micro: spent,
          steps: 0,
          status: "completed",
          summary: "Nothing finished.",
          handoff: {},
          runner: "pc",
          ended_at: rt.clock.nowIso(),
        } as never);
      const none = await insert(0);
      const some = await insert(400_000);
      const rows = (await client.projectSessions(project.id)).rows;
      expect(rows.find((r) => r.id === none.id)?.spentWords).toBe("");
      expect(rows.find((r) => r.id === some.id)?.spentWords).toMatch(/^\$0\.\d{2}$/);
      expect(JSON.stringify(rows)).not.toContain("$0.00");
    } finally {
      await settleSessions(rt);
      await rt.close();
    }
  });
});

// w8i-tests-carried, wave 8 (W8e-left-74; W8d-left-20's "Nothing ran.", which the user guide
// promised for "a session that did nothing at all"): no path through the daemon was found that
// ends a session with nothing to say. The closest, a session that ends on an error before its
// first task, says what is ready to continue (the leftover line), with no money; the guide now
// says that, and "Nothing ran." stays only as the result's last resort (session/result.ts).
// w8i-redo-minor-b (W8i-tc-failedresult): it also says it stopped on an error, and what to do.
describe("w8i-tests-carried, wave 8: a session that did nothing at all (W8e-left-74)", () => {
  it("a session that ended on an error before any task: the Overview's Last result says it stopped on an error and its task is ready to continue, no amount; its Sessions row names no amount", async () => {
    const { rt, client } = await composeWithRolePlayer({});
    try {
      const project = await client.createProject({ name: "Quiet notes", goal: "Notes in files" });
      await client.createTask(project.id, {
        title: "Write quiet.txt with one line",
        outcome: "quiet.txt holds one line",
        specialist: "coder",
      });
      const agentId = (await client.agents())[0]?.id ?? "";
      // The store does not answer the session's first read of its messages: it ends before any
      // task, with nothing run and nothing spent.
      const unanswered = vi
        .spyOn(rt.store.message, "unacknowledged")
        .mockRejectedValueOnce(new ForerunnerError("unavailable", "the store did not answer"));
      const started = await client.startSession({ agentId, projectId: project.id });
      const id = started.session?.id ?? "";
      await eventually(
        async () => !["running", "paused"].includes((await client.session(id)).status),
        "the session to end (20 s)",
        async () => (await client.session(id)).status,
        20_000,
      );
      await settleSessions(rt);
      unanswered.mockRestore();
      const summary = await client.projectSummary(project.id);
      expect(summary.lastSession?.summary, JSON.stringify(summary.lastSession)).toBe(
        'The session stopped on an error before its first task: press Start to try again. "Write quiet.txt with one line" is ready to continue.',
      );
      const row = (await client.projectSessions(project.id)).rows.find((r) => r.id === id);
      expect(row?.spentWords).toBe("");
      expect(JSON.stringify(summary.lastSession)).not.toContain("$0.00");
      // Its page's log ends without an amount either.
      const ended = (await client.sessionEvents(id)).filter((e) => e.audience === "person");
      expect(ended.at(-1)?.text).not.toMatch(/\$/);
    } finally {
      await settleSessions(rt);
      await rt.close();
    }
  }, 60_000);
});

// w8i-fake-drift, wave 8 (W8f-left-34, W8c-left-21 b; L4a-left-4): the person's own session that
// waited for its credential goes on after another project's session ("Goes on after the session
// on ..."), said on its project's line by GET /projects/:id. Only a unit case (project-status.test.ts)
// had it: here through the UI's client against the real daemon, the waiting start being the
// continuation the scheduler holds (by "continuation"), while Quote page's session works. Every
// model call waits at a gate the case opens, so the state is read while it lasts.
describe("w8i-fake-drift, wave 8: the queued continuation's status line through the real daemon (W8f-left-34)", () => {
  class Gate {
    readonly name: string;
    readonly held: (() => void)[] = [];
    private passing = false;
    constructor(private readonly inner: AcceptingCriticProvider) {
      this.name = inner.name;
    }
    listModels() {
      return this.inner.listModels();
    }
    countTokens(text: string) {
      return this.inner.countTokens(text);
    }
    async *stream(req: ModelRequest) {
      if (!this.passing) await new Promise<void>((open) => this.held.push(open));
      yield* this.inner.stream(req);
    }
    stopGating() {
      this.passing = true;
      for (const open of this.held.splice(0)) open();
    }
  }
  const homes: string[] = [];
  afterAll(() => removeHomes(homes));

  it("GET /projects/:id: 'Goes on after the session on \"Quote page\"' with Cancel, for the continuation that waits behind it; gone once it is cancelled", async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-ui-real-w8i-goes-on-"));
    homes.push(home);
    const clock = new SystemClock();
    const gate = new Gate(
      new AcceptingCriticProvider(new ScriptedProvider([{ text: "Done." }], clock)),
    );
    const env = { FORERUNNER_HOME: home };
    const rt = await composeRuntime({
      env,
      dirs: appDirs({ env }),
      config: null,
      clock,
      stateUrl: `sqlite:${join(home, "state.sqlite")}`,
      vault: new MemoryVault(),
      provider: gate as never,
      registryDir: REGISTRY,
      identity: { humanName: "J", timezone: "Europe/Zurich", agentName: "Alice" },
      appVersion: "0.0.0-ui-contract",
      sandboxDetection: NO_ENGINE,
      startServices: false,
    });
    const { app, token } = createDaemonApp(rt);
    const client = createClient(
      {
        baseUrl: "http://daemon.test",
        token,
        source: "env",
        installId: null,
        platform: null,
        shellVersion: null,
      },
      (input, init) => Promise.resolve(app.request(input, init)),
    );
    const task = (projectId: string, title: string) =>
      client.createTask(projectId, {
        title,
        outcome: `${title} is done`,
        acceptanceCriteria: [],
        riskTier: 0,
        priority: "medium",
        status: "ready",
        dependsOn: [],
        budgetUsdMicro: 0,
        specialist: "coder",
      });
    try {
      const quote = await client.createProject({ name: "Quote page", goal: "Quotes" });
      const garden = await client.createProject({ name: "Garden site", goal: "Plants" });
      await task(quote.id, "Write A");
      await task(garden.id, "Water the plants");
      const agentId = (await client.agents())[0]?.id ?? "";
      await client.startSession({ agentId, projectId: quote.id });
      await eventually(
        async () => gate.held.length > 0,
        "Quote page's first model call at the gate (20 s)",
        async () => JSON.stringify(await client.running()),
        20_000,
      );
      // Garden site's session that waited for its credential goes on: the scheduler holds its
      // continuation behind Quote page's session.
      const waiting = await rt.scheduler.requestStart({
        agentId,
        projectId: garden.id,
        trigger: "manual",
        reason: "the credential is back",
        by: "continuation",
      });
      expect(waiting.result).toBe("queued");
      expect((await client.project(garden.id)).statusLine).toEqual({
        kind: "paused",
        text: 'Goes on after the session on "Quote page"',
        action: {
          kind: "cancel",
          label: "Cancel",
          to: null,
          explain: "Cancel: it does not start after that session; its tasks wait for your Start.",
        },
      });
      // A person's plain start waiting there is said as a new start, not as going on.
      rt.scheduler.cancelPending(agentId, "test: the person's own start next", waiting.id);
      expect((await client.project(garden.id)).statusLine?.text ?? "").not.toMatch(/^Goes on/);
    } finally {
      rt.scheduler.cancelPending(rt.agent.id, "test over");
      gate.stopGating();
      await settleSessions(rt);
      await rt.close();
    }
  }, 60_000);
});

/**
 * w8i-redo-minor-b, wave 8 (W8i-tc-failedresult, design section 5 rule 8: say what happened and
 * what to do): a session that ended on an error before its first task read only '"Write quiet.txt
 * with one line" is ready to continue.', as if it had not got to it. The Last result says it
 * stopped on an error and to press Start, and keeps the ready line; the outcome keeps the mark,
 * so the words are the same after the daemon starts again.
 */
describe("w8i-redo-minor-b, wave 8: a session that ended on an error says so (W8i-tc-failedresult)", () => {
  it("POST /sessions, the store fails the first read: GET /projects/:id/summary says the error, what to do and the ready line; the same after a restart", async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-ui-real-w8i-failed-"));
    const env = { FORERUNNER_HOME: home };
    const persisted = {
      env,
      dirs: appDirs({ env }),
      stateUrl: `sqlite:${join(home, "state.sqlite")}`,
    };
    let { rt, client } = await composeWithRolePlayer({}, persisted);
    try {
      const project = await client.createProject({ name: "Quiet notes", goal: "Notes in files" });
      await client.createTask(project.id, {
        title: "Write quiet.txt with one line",
        outcome: "quiet.txt holds one line",
        specialist: "coder",
      });
      const agentId = (await client.agents())[0]?.id ?? "";
      const unanswered = vi
        .spyOn(rt.store.message, "unacknowledged")
        .mockRejectedValueOnce(new ForerunnerError("unavailable", "the store did not answer"));
      const started = await client.startSession({ agentId, projectId: project.id });
      const id = started.session?.id ?? "";
      await eventually(
        async () => !["running", "paused"].includes((await client.session(id)).status),
        "the session to end (20 s)",
        async () => (await client.session(id)).status,
        20_000,
      );
      await settleSessions(rt);
      unanswered.mockRestore();
      const said =
        'The session stopped on an error before its first task: press Start to try again. "Write quiet.txt with one line" is ready to continue.';
      // Before: '"Write quiet.txt with one line" is ready to continue.'
      const summary = await client.projectSummary(project.id);
      expect(summary.lastSession?.summary, JSON.stringify(summary.lastSession)).toBe(said);
      expect(summary.lastSession?.summary).not.toMatch(/failed|unavailable|error code/i);

      await settleSessions(rt);
      await rt.close();
      ({ rt, client } = await composeWithRolePlayer({}, persisted));
      expect((await client.projectSummary(project.id)).lastSession?.summary).toBe(said);
    } finally {
      await settleSessions(rt);
      await rt.close();
      rmSync(home, { recursive: true, force: true });
    }
  }, 120_000);
});

// w8j-start-truth, wave 8 (W8i-mb-alldone). A Start pressed while a session runs waits its turn;
// when that session does the project's last task, the waiting one finds every task done. Before,
// the Overview's Last result said "Nothing could run: no task is ready." beside the header's
// "Done: 1 task.", as if something were missing; now one sentence says nothing was left.
describe("w8j-start-truth, wave 8: a Start that finds every task done says nothing was left to run (W8i-mb-alldone)", () => {
  let run: WaitingRun | undefined;
  afterEach(async () => {
    await closeWaitingRun(run);
    run = undefined;
  }, 60_000);

  it("a Start that waited for the session that did the last task: Last result says only that nothing was left to run", async () => {
    // The first model call answers once a simulated minute has passed (the clock moves only
    // when the case moves it); every later call answers at once.
    run = await composeWithWaitingRun([
      { ttftMs: 60_000, text: "Wrote it. Lesson: none." },
      { text: "Wrote it. Lesson: none." },
    ]);
    const { rt, client, provider } = run;
    const clock = rt.clock as SimulatedClock;
    const agentId = (await client.agents())[0]?.id ?? "";
    const project = await client.createProject({ name: "Last page", goal: "One page" });
    await client.createTask(project.id, {
      title: "Write the last page",
      outcome: "the last page exists",
      acceptanceCriteria: [],
      riskTier: 0,
      priority: "medium",
      status: "ready",
      dependsOn: [],
      budgetUsdMicro: 0,
    });
    const running = await client.startSession({ agentId, projectId: project.id });
    expect(running.result).toBe("started");
    await eventually(
      async () => provider.calls.length >= 1,
      "the running task's model call (at least 10 s of real time)",
      async () => `${provider.calls.length} model call(s)`,
      10_000,
    );
    // The person presses Start again while it runs: it waits its turn.
    const waiting = await client.startSession({ agentId, projectId: project.id });
    expect(waiting).toMatchObject({ result: "queued", ahead: 0, session: null });
    // The running session does the last task; the waiting start then runs and finds it done.
    await clock.advance(60_000);
    const sessionsOf = async () => client.sessions({ projectId: project.id });
    await eventually(
      async () =>
        (await sessionsOf()).length === 2 &&
        (await sessionsOf()).every((s) => !!s.endedAt) &&
        !rt.scheduler.isActive(agentId),
      "both sessions to end (at least 20 s of real time)",
      async () =>
        `${(await sessionsOf()).map((s) => s.status).join(", ")}; active ${rt.scheduler.isActive(agentId)}`,
      20_000,
    );
    await settleSessions(rt);
    const card = await client.project(project.id);
    expect(card.statusLine?.text).toBe("Done: 1 task.");
    const last = (await client.projectSummary(project.id)).lastSession;
    // Before: "Nothing could run: no task is ready." beside the header's Done line.
    expect(last?.summary).toBe("Nothing was left to run.");
    expect(last?.summary).not.toContain("Done");
  }, 120_000);
});

/**
 * w8j-plain-words, wave 8: what the person reads says what is true, in dollars as set, with no ids
 * or raw codes. Never-cut items first: the session page's status of a Start that found every
 * task done (W8j-rvst-nothingran), the start check's work budget (W8j-fxst-floorfirst)
 * and the first log line of a session an earlier version started (W8j-mg3-startedline).
 */
describe("w8j-plain-words, wave 8: one sentence for one fact, the amount as set (W8j-rvst-nothingran, W8j-fxst-floorfirst, W8j-mg3-startedline)", () => {
  const homes: string[] = [];
  afterAll(() => removeHomes(homes));

  /** The daemon on `home` (a start of the app). */
  async function composeAt(
    home: string,
    clock: SimulatedClock,
    script: ConstructorParameters<typeof ScriptedProvider>[0] = [
      { text: "Wrote it. Lesson: none." },
    ],
  ) {
    if (!homes.includes(home)) homes.push(home);
    const env = { FORERUNNER_HOME: home };
    const provider = new ScriptedProvider(script, clock);
    const rt = await composeRuntime({
      env,
      dirs: appDirs({ env }),
      config: null,
      clock,
      stateUrl: `sqlite:${join(home, "state.sqlite")}`,
      vault: new MemoryVault(),
      provider: new AcceptingCriticProvider(provider),
      registryDir: REGISTRY,
      identity: { humanName: "J", timezone: "Europe/Zurich", agentName: "Alice" },
      appVersion: "0.0.0-ui-contract",
      sandboxDetection: NO_ENGINE,
      startServices: false,
    });
    const { app, token } = createDaemonApp(rt);
    const client = createClient(
      {
        baseUrl: "http://daemon.test",
        token,
        source: "env",
        installId: null,
        platform: null,
        shellVersion: null,
      },
      (input, init) => Promise.resolve(app.request(input, init)),
    );
    return { rt, client, provider };
  }

  // W8j-rvst-nothingran (never cut; review of w8j-start-truth NB4): a Start that waited for the
  // session that did the project's last task ran nothing. Its result says "Nothing was left to
  // run." (W8i-mb-alldone); its session page's status said "Ended: nothing could run", the words
  // for a project with open tasks that cannot run, so it read as a problem. Before: the badge
  // "Ended: nothing could run" and the log's end line "Ended: nothing could run: nothing done.".
  it("a Start that found every task done: the session page, its Sessions row and its log's end line say nothing was left to run", async () => {
    const run = await composeWithWaitingRun([
      { ttftMs: 60_000, text: "Wrote it. Lesson: none." },
      { text: "Wrote it. Lesson: none." },
    ]);
    try {
      const { rt, client, provider } = run;
      const clock = rt.clock as SimulatedClock;
      const agentId = (await client.agents())[0]?.id ?? "";
      const project = await client.createProject({ name: "Last page", goal: "One page" });
      await client.createTask(project.id, {
        title: "Write the last page",
        outcome: "the last page exists",
        acceptanceCriteria: [],
        riskTier: 0,
        priority: "medium",
        status: "ready",
        dependsOn: [],
        budgetUsdMicro: 0,
      });
      const first = await client.startSession({ agentId, projectId: project.id });
      expect(first.result).toBe("started");
      await eventually(
        async () => provider.calls.length >= 1,
        "the running task's model call (at least 10 s of real time)",
        async () => `${provider.calls.length} model call(s)`,
        10_000,
      );
      const waiting = await client.startSession({ agentId, projectId: project.id });
      expect(waiting).toMatchObject({ result: "queued", ahead: 0, session: null });
      await clock.advance(60_000);
      const sessionsOf = async () => client.sessions({ projectId: project.id });
      await eventually(
        async () =>
          (await sessionsOf()).length === 2 &&
          (await sessionsOf()).every((s) => !!s.endedAt) &&
          !rt.scheduler.isActive(agentId),
        "both sessions to end (at least 20 s of real time)",
        async () =>
          `${(await sessionsOf()).map((s) => s.status).join(", ")}; active ${rt.scheduler.isActive(agentId)}`,
        20_000,
      );
      await settleSessions(rt);
      const second = (await sessionsOf()).find((s) => s.id !== first.session?.id);
      if (!second) throw new Error("no second session");
      const page = await client.session(second.id);
      expect(page.summary).toBe("Nothing was left to run.");
      expect(page.statusText).toBe("Ended: nothing was left to run");
      const listed = await client.projectSessions(project.id);
      const row = listed.rows.find((r) => r.id === second.id);
      expect(row).toBeDefined();
      expect(JSON.stringify(row)).not.toMatch(/nothing could run/i);
      const log = (await client.sessionEvents(second.id))
        .filter((e) => e.audience === "person")
        .map((e) => e.text);
      expect(log.at(-1)).toBe("Ended: nothing was left to run.");
      expect(log.join("\n")).not.toMatch(/nothing could run/i);
      // The session that did the task still reads as it did.
      expect((await client.session(first.session?.id ?? "")).statusText).toBe("Done");
    } finally {
      await closeWaitingRun(run);
    }
  }, 120_000);

  // W8j-fxst-floorfirst (never cut: money; the w8j-start-truth fixup on the bench). The start
  // check's work budget was once a micro short of the $6.40 the person's $8.00 leaves. It is
  // exactly the budget set less the fifth kept for reviews.
  it.each([
    [5_000_000, 4_000_000],
    [8_000_000, 6_400_000],
  ])(
    "GET start-check with a session budget of %i micro-dollars: the work budget is exactly %i",
    async (usdAsked, workUsd) => {
      const home = mkdtempSync(join(tmpdir(), "fr-ui-real-pw-floor-"));
      const clock = new SimulatedClock("2026-03-05T08:00:00Z");
      const { rt, client } = await composeAt(home, clock);
      try {
        const project = await client.createProject({ name: "Quote page", goal: "A note" });
        await client.createTask(project.id, {
          title: "Write the page",
          outcome: "the page exists",
          acceptanceCriteria: [],
          riskTier: 0,
          priority: "medium",
          status: "ready",
          dependsOn: [],
          budgetUsdMicro: 0,
        });
        // $5.00 is the project's default: asked without a figure, as the dialog opens.
        const check =
          usdAsked === 5_000_000
            ? await client.startCheck(project.id)
            : await client.startCheck(project.id, { budgetUsdMicro: usdAsked });
        expect(check.sessionBudget.usdMicro).toBe(usdAsked);
        expect(check.workBudget.usdMicro).toBe(workUsd);
        // What the work may use is the session's budget less the reserve, never more.
        expect(check.workBudget.usdMicro).toBe(
          Math.floor(check.sessionBudget.usdMicro * (1 - 0.2)),
        );
      } finally {
        await settleSessions(rt);
        await rt.close();
      }
    },
    60_000,
  );

  // W8j-mg3-startedline (never cut: money and a false sentence; merge-3's old-store check). The
  // first log line said another amount than the meter beside it: both say the budget the
  // session was set to.
  it("a session's first log line says the budget it was set to, as its meter does, before and after a restart", async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-ui-real-pw-started-"));
    const clock = new SimulatedClock("2026-03-05T08:00:00Z");
    let sessionId = "";
    for (const when of ["first start", "after a restart"]) {
      const { rt, client } = await composeAt(home, clock);
      try {
        if (!sessionId) {
          const project = await client.createProject({ name: "Notes", goal: "Notes" });
          const row = await rt.store.session.insert({
            agent_id: rt.agent.id,
            project_id: project.id,
            trigger: "manual",
            plan: { startedBy: { by: "person" } },
            reason: "who asked for the session",
            author_agent: rt.agent.id,
            budget_cap_usd_micro: 7_000_000,
            step_cap: 10,
            spent_usd_micro: 0,
            steps: 0,
          } as never);
          sessionId = row.id;
          await rt.store.event.append(row.id, "session.started", {
            trigger: "manual",
            by: "person",
            budgetCapUsdMicro: 7_000_000,
            stepCap: 10,
            autonomy: 1,
          });
        }
        const page = await client.session(sessionId);
        expect(page.budgetCap?.usdMicro).toBe(7_000_000);
        const started = (await client.sessionEvents(sessionId)).find(
          (e) => e.type === "session.started",
        );
        expect(started?.text, when).toBe("You started the session with a budget of $7.00.");
      } finally {
        await settleSessions(rt);
        await rt.close();
      }
    }
  }, 60_000);
});

describe("Continue after Forerunner closed on a session (the review of 2026-12-23, ADR 0131)", () => {
  const homes: string[] = [];
  afterAll(() => {
    removeHomes(homes);
  });

  /** A project whose session a dead process left, as its rows stand after a crash. */
  const cutSession = async (
    rt: RuntimeApp,
    name: string,
    tasks: Array<{ title: string; status: "ready" | "in_progress" | "done" }>,
  ) => {
    const project = await rt.store.project.insert({
      name,
      goal: "Pages",
      stage: "build",
      status: "active",
      budget_usd_micro: 50_000_000,
      autonomy_level: 2,
    } as never);
    const ids: string[] = [];
    for (const t of tasks)
      ids.push(
        (
          await rt.store.task.insert({
            project_id: project.id,
            title: t.title,
            outcome: `${t.title} is written`,
            acceptance_criteria: ["it is written"],
            risk_tier: 1,
            specialist: "coder",
            status: "ready",
          } as never)
        ).id,
      );
    const planned = await rt.store.session.insert({
      agent_id: rt.agent.id,
      project_id: project.id,
      trigger: "manual",
      plan: { promise: { taskIds: ids } },
      reason: "the plan",
      budget_cap_usd_micro: 5_000_000,
      step_cap: 200,
      status: "planned",
      runner: "pc",
      author_agent: rt.agent.id,
    } as never);
    const session = await rt.store.session.start(planned.id, planned.version);
    for (const [i, t] of tasks.entries()) {
      if (t.status === "ready") continue;
      const claim = await rt.store.task.claim(ids[i] ?? "", rt.agent.id, 3_600_000);
      if (!claim.ok) throw new Error("not claimed");
      let row = await rt.store.task.transition(
        claim.task.id,
        claim.task.version,
        "in_progress",
        "started work",
      );
      if (t.status !== "done") continue;
      row = await rt.store.task.transition(row.id, row.version, "in_review", "written");
      await rt.store.task.transition(row.id, row.version, "done", "accepted");
    }
    return { projectId: project.id, sessionId: session.id, taskIds: ids };
  };

  it("is offered for the promised rest, is one start however often it is pressed, says that it waits and can be cancelled; a removed project offers none", async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-ui-real-continue-"));
    homes.push(home);
    const env = { FORERUNNER_HOME: home };
    const dirs = appDirs({ env });
    const stateUrl = `sqlite:${join(home, "state.sqlite")}`;
    const first = await composeWithRolePlayer({}, { env, dirs, stateUrl });
    // The crash fell between two tasks: the first was accepted, the second not begun.
    const between = await cutSession(first.rt, "Quote page", [
      { title: "Welcome page in welcome.html", status: "done" },
      { title: "Prices page in prices.html", status: "ready" },
    ]);
    // The task it cut is cancelled by the person afterwards; the other promised one waits.
    const cancelled = await cutSession(first.rt, "Bakery site", [
      { title: "Welcome page in welcome.html", status: "in_progress" },
      { title: "Opening hours in hours.html", status: "ready" },
    ]);
    await first.rt.close();

    const { rt, client, bench } = await composeWithRolePlayer(
      {},
      { env, dirs, stateUrl, tryIt: false },
    );
    try {
      const me = await client.me();
      const page = async (id: string) => (await client.session(id)).waitBlock ?? null;
      const offers = async () =>
        (await client.inbox(me.id)).messages.flatMap((m) => (m.action ? [m.action.kind] : []));
      expect(await page(between.sessionId)).toMatchObject({
        text: 'Forerunner closed while this ran: "Prices page in prices.html" waits.',
        action: "continue",
        budgetLeft: { usdMicro: 5_000_000 },
      });
      const cut = await rt.store.task.mustGet(cancelled.taskIds[0] ?? "");
      await rt.store.task.transition(cut.id, cut.version, "cancelled", "Cancelled by you");
      expect(await page(cancelled.sessionId)).toMatchObject({
        text: 'Forerunner closed while this ran: "Opening hours in hours.html" waits.',
        action: "continue",
      });

      // Another project's session works, its review under way.
      const other = await client.createProject({ name: "Garden site", goal: "Pages" });
      await client.createTask(other.id, {
        title: "Garden page in garden.html",
        outcome: "garden.html shows the garden",
        riskTier: 1,
        specialist: "coder",
      });
      bench.criticDelayMs = 60_000;
      const works = await client.startSession({ agentId: rt.agent.id, projectId: other.id });
      expect(works.result, JSON.stringify(works)).toBe("started");
      const press = () =>
        client.startSession({
          agentId: rt.agent.id,
          projectId: between.projectId,
          continues: between.sessionId,
        });
      const pressed = [await press(), await press()];
      expect(pressed.map((p) => p.result)).toEqual(["queued", "queued"]);
      // Before: each press queued one more session, each with all that was left.
      expect(pressed[1]?.startId).toBe(pressed[0]?.startId);
      expect(pressed[1]?.sentence).toBe(
        'A session of Quote page already starts after the session on "Garden site".',
      );
      const inLine = () => rt.scheduler.pendingStarts(rt.agent.id).length;
      expect(inLine()).toBe(1);
      expect(await page(between.sessionId)).toMatchObject({
        state: "goes_on",
        text: 'Goes on with "Prices page in prices.html" after the session on "Garden site".',
        action: "cancel",
      });
      // Cancelled: offered again, and pressed again it is one start again.
      expect((await client.cancelContinuation(between.projectId)).cancelled).toBe(true);
      expect(inLine()).toBe(0);
      expect(await page(between.sessionId)).toMatchObject({ action: "continue" });
      await press();
      await press();
      bench.criticDelayMs = 0;
      await client.stopSession(works.session?.id ?? "", "stopped from the live view");
      const rest = async () =>
        (await rt.store.session.forProject(between.projectId)).filter(
          (s) => s.id !== between.sessionId,
        );
      await eventually(
        async () => (await rest()).some((s) => s.ended_at),
        "the continuation to end (60 s)",
        async () => JSON.stringify((await rest()).map((s) => s.status)),
        60_000,
      );
      await settleSessions(rt);
      expect((await rest()).map((s) => s.budget_cap_usd_micro)).toEqual([5_000_000]);
      expect(await page(between.sessionId)).toBeNull();

      // Removed: a Start of it is refused, so nothing is offered.
      const row = await rt.store.project.mustGet(cancelled.projectId);
      await rt.store.project.update(row.id, row.version, {
        status: "archived",
        active: false,
        settings: { ...row.settings, removed_name: row.name },
      } as never);
      expect(await page(cancelled.sessionId)).toBeNull();
      expect(await offers()).toEqual([]);
    } finally {
      bench.criticDelayMs = 0;
      await settleSessions(rt);
      await rt.close();
    }
  }, 180_000);
});
