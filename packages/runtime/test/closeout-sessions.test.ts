import { SimulatedClock } from "@forerunner/platform";
import { openStore, type StateStore } from "@forerunner/state";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { projectSummary } from "../src/daemon/views.ts";
import { KillSwitch } from "../src/enforcement/killswitch.ts";
import { TokenIssuer } from "../src/enforcement/token.ts";
import {
  SessionRunner,
  StaticPlanner,
  type TaskExecutionResult,
  type TaskExecutor,
} from "../src/session/runner.ts";
import { pauseMessageBody, sessionPausePorts } from "../src/wiring/session-ports.ts";

/**
 * Requirements close-out for the session runner (spec A.6, C.1, C.6, C.7, D.17, E.4, F.7): the
 * clauses the existing suites exercise only in passing, asserted one by one against the real
 * `SessionRunner` on an in-memory store with a fake executor and the simulated clock.
 */

interface World {
  store: StateStore;
  clock: SimulatedClock;
  human: string;
  alice: string;
  bob: string;
  project: string;
}

const CHF_PER_USD = 0.8;
const COST_PER_TASK = 300_000;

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
  const principal = (name: string) =>
    store.agent.insert({
      name,
      owner_human_id: human,
      model_config: {},
      memory_location: "local",
      status: "active",
      kind: "principal",
    });
  const alice = (await principal("Alice")).id;
  const bob = (await principal("Bob")).id;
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
      settings: { members: [alice, bob] },
      small_project_mode: false,
      active: true,
    })
  ).id;
  return { store, clock, human, alice, bob, project };
}

async function addTask(w: World, title: string, over: Record<string, unknown> = {}) {
  return w.store.task.insert({
    project_id: w.project,
    title,
    outcome: `${title} done`,
    acceptance_criteria: ["works"],
    risk_tier: 0,
    status: "ready",
    priority: 5,
    depends_on: [],
    budget_usd_micro: 1_000_000,
    est_cost_usd_micro: 400_000,
    actual_cost_usd_micro: 0,
    attempt: 0,
    reason: "seed",
    author_agent: w.bob,
    ...over,
  });
}

interface Seen {
  title: string;
  specialist: string;
  depth: number;
  maxDepth: number;
}

/**
 * An executor that answers per task title (default `done`), records the cost of every task in
 * the ledger, and runs an optional hook before answering (to send a message mid-task).
 */
function executorByTitle(
  w: World,
  outcomes: Record<string, Partial<TaskExecutionResult>> = {},
  before: (title: string) => Promise<void> = async () => undefined,
): TaskExecutor & { seen: Seen[] } {
  const seen: Seen[] = [];
  return {
    seen,
    async execute({ task, session, budget, item, token }) {
      seen.push({
        title: task.title,
        specialist: item.specialist,
        depth: token.claims.depth,
        maxDepth: token.claims.maxDepth,
      });
      await before(task.title);
      budget.record(`run-${task.id}`, COST_PER_TASK);
      await w.store.costLedger.record({
        human_id: w.human,
        agent_id: session.agent_id,
        project_id: w.project,
        session_id: session.id,
        task_id: task.id,
        run_id: `run-${task.id}`,
        billing_source_id: null,
        kind: "api",
        usd_micro: COST_PER_TASK,
        chf_micro: Math.round(COST_PER_TASK * CHF_PER_USD),
        rate_chf_per_usd: CHF_PER_USD,
        model: "fake-sonnet",
        tokens_in: 100,
        tokens_out: 50,
        cache_read_tokens: 0,
        cache_write_tokens: 0,
        occurred_at: w.clock.nowIso(),
      });
      const over = outcomes[task.title] ?? {};
      const outcome = over.outcome ?? "done";
      return {
        outcome,
        summary: over.summary ?? `${task.title}: ${outcome}`,
        costUsdMicro: COST_PER_TASK,
        checksPassed: outcome === "done",
        ...over,
      };
    },
  };
}

function runnerFor(w: World, executor: TaskExecutor): SessionRunner {
  return new SessionRunner({
    store: w.store,
    clock: w.clock,
    tokens: new TokenIssuer({ now: () => w.clock.now() }),
    kill: new KillSwitch(),
    planner: new StaticPlanner(),
    executor,
  });
}

const grant = { allowedTools: ["echo"], allowedPaths: [], allowedDomains: [], grantedSecrets: [] };

function stopFrom(w: World) {
  return w.store.message.send({
    from_agent_id: w.bob,
    to_agent_id: w.alice,
    type: "request",
    body: "stop please, I need the branch",
    requires_ack: false,
    author_agent: w.bob,
  });
}

/**
 * Seven tasks in priority order: one closes (tier 0), one goes to review (tier 1), one needs
 * the human and sends a "stop" while it runs, so the last four are never started.
 */
async function mixedSession(w: World) {
  const done = await addTask(w, "Done", { priority: 9 });
  const review = await addTask(w, "Review", { priority: 8, risk_tier: 1 });
  const ask = await addTask(w, "Ask", { priority: 7 });
  const rest = [];
  for (const [i, title] of ["Four", "Five", "Six", "Seven"].entries()) {
    rest.push(await addTask(w, title, { priority: 6 - i }));
  }
  const exec = executorByTitle(w, { Ask: { outcome: "needs_human" } }, async (title) => {
    if (title === "Ask") await stopFrom(w);
  });
  const res = await runnerFor(w, exec).start({
    agentId: w.alice,
    projectId: w.project,
    trigger: "manual",
    budgetCapUsdMicro: 20_000_000,
    grant,
  });
  return { done, review, ask, rest, res };
}

describe("closeout: the project summary is refreshed at session end and readable aloud (A.6)", () => {
  let w: World;
  beforeEach(async () => {
    w = await world();
  });
  afterEach(() => w.store.close());

  it("session end writes goal, stage, last session, the next three steps, open questions and spend; the summary view speaks every field", async () => {
    const { done, review, ask, rest, res } = await mixedSession(w);
    expect(res.stopReason).toBe("stopped_by_message");
    expect(res.completed).toEqual([done.id]);
    expect(res.inReview).toEqual([review.id]);
    expect(res.needsHuman).toEqual([ask.id]);
    expect(res.skipped).toEqual(rest.map((t) => t.id));

    const cache = (await w.store.project.mustGet(w.project)).summary_cache as {
      goal: string;
      stage: string;
      last_session: { id: string; ended_at: string; summary: string; stop_reason: string };
      next_steps: string[];
      open_questions: number;
      spend_usd_micro: number;
    };
    expect(cache).toMatchObject({
      goal: "Ship a sample service",
      stage: "build",
      // What is next, true now (design §3.4): the ready tasks by title; before, the ids of the
      // planned tasks the session skipped, which read "Nothing planned" whenever the plan ran.
      next_steps: ["Four", "Five", "Six"],
      open_questions: 1,
      spend_usd_micro: 3 * COST_PER_TASK,
    });
    expect(cache.last_session).toMatchObject({
      id: res.sessionId,
      ended_at: w.clock.nowIso(),
      stop_reason: "stopped_by_message",
    });
    // The result in at most three lines (design §5): what needs you, what happened, what next.
    expect(cache.last_session.summary).toBe(
      `"Ask" needs your decision (Inbox).\nDid 1 task: "Done". "Review" waits for review.\nStopped after the task, as asked. "Four", "Five", "Six" and 1 more are ready to continue. CHF 0.72.`,
    );

    const view = await projectSummary(w.store, w.project, CHF_PER_USD);
    expect(view).toMatchObject({
      goal: "Ship a sample service",
      stage: "build",
      nextSteps: ["Four", "Five", "Six"],
      openQuestions: 1,
      spend: { usdMicro: 3 * COST_PER_TASK, chfMicro: Math.round(3 * COST_PER_TASK * CHF_PER_USD) },
    });
    expect(view.lastSession).toMatchObject({ id: res.sessionId, stopReason: "stopped_by_message" });
    expect(view.nextSteps).toHaveLength(3);
    // Readable aloud: one string, every field of the screen in it, nothing else to look up.
    expect(view.spoken).toContain("Sample.");
    expect(view.spoken).toContain("Goal: Ship a sample service.");
    expect(view.spoken).toContain("Stage: build.");
    expect(view.spoken).toContain('Last session: "Ask" needs your decision (Inbox).');
    expect(view.spoken).toContain("Next: Four; Five; Six.");
    expect(view.spoken).toContain("1 open question.");
    expect(view.spoken).toContain("Spent 0.72 francs.");
  });
});

describe("closeout: the handoff note at session end (F.7)", () => {
  let w: World;
  beforeEach(async () => {
    w = await world();
  });
  afterEach(() => w.store.close());

  it("carries done, in flight, blocked and next, and reaches the peer as a handoff that needs an ack", async () => {
    const { done, review, ask, rest, res } = await mixedSession(w);
    const session = await w.store.session.mustGet(res.sessionId);
    expect(session.handoff).toMatchObject({
      done: [done.id],
      in_flight: [review.id],
      blocked: [ask.id],
      next: rest.map((t) => t.id),
      stop_reason: "stopped_by_message",
    });
    expect(res.handoff).toEqual(session.handoff);
    const handoffs = await w.store.message.list({ to_agent_id: w.bob, type: "handoff" } as never);
    expect(handoffs).toHaveLength(1);
    expect(handoffs[0]?.requires_ack).toBe(true);
    // The peer reads the session's result (design §5): what needs the person, what was done,
    // what is in review and what is left, by name.
    expect(handoffs[0]?.body).toBe(
      `"Ask" needs your decision (Inbox).\nDid 1 task: "Done". "Review" waits for review.\nStopped after the task, as asked. "Four", "Five", "Six" and 1 more are ready to continue. CHF 0.72.`,
    );
  });
});

describe("closeout: solo and paired mode (C.7)", () => {
  let w: World;
  beforeEach(async () => {
    w = await world();
  });
  afterEach(() => w.store.close());

  it("solo: a project whose only member is the agent hands off to nobody and still notifies the human", async () => {
    await w.store.project.patch(w.project, { settings: { members: [w.alice] } as never });
    await addTask(w, "Only");
    const res = await runnerFor(w, executorByTitle(w)).start({
      agentId: w.alice,
      projectId: w.project,
      trigger: "manual",
      budgetCapUsdMicro: 5_000_000,
      grant,
    });
    expect(res.status).toBe("completed");
    expect(await w.store.message.list({ type: "handoff" } as never)).toEqual([]);
    const toHuman = await w.store.message.list({ to_human_id: w.human } as never);
    expect(toHuman).toHaveLength(1);
    expect(toHuman[0]?.from_agent_id).toBe(w.alice);
  });

  it("paired: every other member of the project gets the handoff", async () => {
    const carol = (
      await w.store.agent.insert({
        name: "Carol",
        owner_human_id: w.human,
        model_config: {},
        memory_location: "local",
        status: "active",
        kind: "principal",
      })
    ).id;
    await w.store.project.patch(w.project, {
      settings: { members: [w.alice, w.bob, carol] } as never,
    });
    await addTask(w, "Shared");
    await runnerFor(w, executorByTitle(w)).start({
      agentId: w.alice,
      projectId: w.project,
      trigger: "manual",
      budgetCapUsdMicro: 5_000_000,
      grant,
    });
    const handoffs = await w.store.message.list({ type: "handoff" } as never);
    expect(handoffs.map((m) => m.to_agent_id).sort()).toEqual([w.bob, carol].sort());
    expect(handoffs.every((m) => m.from_agent_id === w.alice && m.requires_ack)).toBe(true);
  });
});

describe("closeout: the PM in code picks the specialist and caps the depth (C.1, C.6)", () => {
  let w: World;
  beforeEach(async () => {
    w = await world();
  });
  afterEach(() => w.store.close());

  it("plan items carry each task's specialist (coder by default) and the principal's token starts at depth 0 with max depth 2", async () => {
    const tests = await addTask(w, "Write tests", { priority: 9, specialist: "tester" });
    const fix = await addTask(w, "Fix bug", { priority: 5 });
    const exec = executorByTitle(w);
    const started: Record<string, unknown>[] = [];
    const res = await runnerFor(w, exec).start({
      agentId: w.alice,
      projectId: w.project,
      trigger: "manual",
      budgetCapUsdMicro: 5_000_000,
      grant,
      onEvent: (type, payload) => {
        if (type === "task.started") started.push(payload);
      },
    });
    expect(res.plan?.items.map((i) => [i.taskId, i.specialist])).toEqual([
      [tests.id, "tester"],
      [fix.id, "coder"],
    ]);
    expect(exec.seen).toEqual([
      { title: "Write tests", specialist: "tester", depth: 0, maxDepth: 2 },
      { title: "Fix bug", specialist: "coder", depth: 0, maxDepth: 2 },
    ]);
    expect(started.map((p) => p.specialist)).toEqual(["tester", "coder"]);
    // The plan the agent acted on is the one on the session row, with its author and reason (B.5).
    const session = await w.store.session.mustGet(res.sessionId);
    expect(
      (session.plan as { items: { specialist: string }[] }).items.map((i) => i.specialist),
    ).toEqual(["tester", "coder"]);
    expect(session.author_agent).toBe(w.alice);
    // W15-60: plurals as the number says (before: "task(s)").
    expect(session.reason).toBe("2 ready tasks in priority order");
  });
});

describe("closeout: a run that times out (D.17)", () => {
  let w: World;
  beforeEach(async () => {
    w = await world();
  });
  afterEach(() => w.store.close());

  it("leaves the task failed with the partial summary as the reason, lists it as blocked in the handoff, and the session goes on", async () => {
    const slow = await addTask(w, "Slow", { priority: 9 });
    const quick = await addTask(w, "Quick", { priority: 5 });
    const partial = "partial: wrote half of the test file before the deadline";
    const exec = executorByTitle(w, { Slow: { outcome: "timeout", summary: partial } });
    const res = await runnerFor(w, exec).start({
      agentId: w.alice,
      projectId: w.project,
      trigger: "manual",
      budgetCapUsdMicro: 5_000_000,
      grant,
    });
    expect(res.status).toBe("completed");
    expect(res.failed).toEqual([slow.id]);
    expect(res.completed).toEqual([quick.id]);
    const task = await w.store.task.mustGet(slow.id);
    expect(task.status).toBe("failed");
    expect(task.reason).toBe(partial);
    expect(task.claimed_by).toBeNull();
    expect(res.handoff.blocked).toEqual([slow.id]);
    expect(res.summary.split("\n")[0]).toBe(
      `"Slow" failed: ${partial.charAt(0).toLowerCase()}${partial.slice(1).replace(/[.\s]+$/, "")}.`,
    );
    // The retry policy (D.2) takes it from here: a failed task goes back to ready as the next attempt.
    const retried = await w.store.task.transition(task.id, task.version, "ready", "retry", {
      agentId: w.alice,
    });
    expect(retried.attempt).toBe(1);
  });
});

/**
 * E.4 has two clauses. The first (re-checked between every task) is asserted here. The second
 * (before any write to shared state) holds for the claim of the next task, asserted here at the
 * moment of the claim, and for the session-end writes (summary cache, handoffs, the note to the
 * human), asserted in the next block with messages that land during the last task.
 */
describe("closeout: the inbox is re-checked between tasks (E.4)", () => {
  let w: World;
  beforeEach(async () => {
    w = await world();
  });
  afterEach(() => {
    vi.restoreAllMocks();
    return w.store.close();
  });

  it("a message that arrives during a task is delivered and read before the next task is claimed", async () => {
    const a = await addTask(w, "A", { priority: 9 });
    const b = await addTask(w, "B", { priority: 5 });
    let noteId = "";
    // What the inbox looked like at the moment of each claim (the next task's first write to
    // shared state): `read_at` of the note, or `undefined` when the note did not exist yet.
    const noteAtClaim = new Map<string, string | null | undefined>();
    const realClaim = w.store.task.claim.bind(w.store.task);
    vi.spyOn(w.store.task, "claim").mockImplementation(async (...args) => {
      const note = noteId ? await w.store.message.get(noteId) : undefined;
      noteAtClaim.set(args[0], note?.read_at);
      return realClaim(...args);
    });
    const exec = executorByTitle(w, {}, async (title) => {
      if (title !== "A") return;
      noteId = (
        await w.store.message.send({
          from_agent_id: w.bob,
          to_agent_id: w.alice,
          type: "info",
          body: "fyi: I renamed the config module",
          requires_ack: false,
          author_agent: w.bob,
        })
      ).id;
      await w.clock.advance(1_000);
    });
    const res = await runnerFor(w, exec).start({
      agentId: w.alice,
      projectId: w.project,
      trigger: "manual",
      budgetCapUsdMicro: 5_000_000,
      grant,
    });
    expect(res.completed).toEqual([a.id, b.id]);
    const log = await w.store.event.list(res.sessionId);
    const seqOf = (pred: (e: (typeof log)[number]) => boolean) => log.find(pred)?.seq ?? -1;
    const startedA = seqOf((e) => e.type === "task.started" && payloadTaskId(e.payload) === a.id);
    const startedB = seqOf((e) => e.type === "task.started" && payloadTaskId(e.payload) === b.id);
    const read = seqOf((e) => e.type === "inbox.message" && payloadId(e.payload) === noteId);
    expect(startedA).toBeGreaterThan(0);
    expect(read).toBeGreaterThan(startedA);
    expect(startedB).toBeGreaterThan(read);
    const note = await w.store.message.mustGet(noteId);
    expect(note.delivered_at).not.toBeNull();
    expect(note.read_at).not.toBeNull();
    // B's claim (its first write to shared state) came after the read: at the moment the claim
    // ran, the note was already marked read. (A was claimed before the note existed.)
    expect(noteAtClaim.get(a.id)).toBeUndefined();
    expect(noteAtClaim.get(b.id)).toBe(note.read_at);
    expect(noteAtClaim.get(b.id)).not.toBeNull();
    expect(w.store.task.claim).toHaveBeenCalledTimes(2);
  });
});

/**
 * live-early (W8j-stf-pausesender): the brief's inbox take-in leaves this session's pause message
 * unread so the re-check before the first task stops the session on it (sk-stopfix: Stop after
 * this task pressed while the session prepared). Only the session's own agent sends that message
 * (the pause port sends it from and to the principal agent; resumeSession withdraws only those).
 * Before, the take-in left any pause-shaped message naming the session unread, whoever sent it: a
 * peer's message "pause: … (session <id>)" stopped the session before its first task, and the
 * person read "Stopped after the task, as asked." when nobody asked.
 */
describe("live-early: a pause message read while the session prepares counts only from its own agent (W8j-stf-pausesender)", () => {
  let w: World;
  beforeEach(async () => {
    w = await world();
  });
  afterEach(() => w.store.close());

  /** A session whose skills read runs `during` (the window before the brief reads the inbox). */
  function runWithPrep(during: (sessionId: string) => Promise<void>) {
    return runnerFor(w, executorByTitle(w)).start({
      agentId: w.alice,
      projectId: w.project,
      trigger: "manual",
      budgetCapUsdMicro: 5_000_000,
      grant,
      readSkills: async () => {
        const [running] = await w.store.session.active(w.alice);
        if (!running) throw new Error("no running session");
        await during(running.id);
        return { claims: [], readFailed: false };
      },
    });
  }

  it("a peer's pause-shaped message naming the session is read at the take-in and stops nothing: the task runs and the session ends done", async () => {
    const only = await addTask(w, "Only");
    let peerId = "";
    const res = await runWithPrep(async (sessionId) => {
      peerId = (
        await w.store.message.send({
          from_agent_id: w.bob,
          to_agent_id: w.alice,
          type: "request",
          body: pauseMessageBody(sessionId, "lunch"),
          requires_ack: false,
          author_agent: w.bob,
        })
      ).id;
    });
    const peer = await w.store.message.mustGet(peerId);
    expect(peer.body).toBe(`pause: lunch (session ${res.sessionId})`);
    expect(peer.read_at).not.toBeNull();
    expect(res.completed).toEqual([only.id]);
    expect(res.stopReason).toBe("completed");
    expect(res.status).toBe("completed");
    expect(res.summary).not.toContain("Stopped after the task");
    const types = (await w.store.event.list(res.sessionId)).map((e) => e.type);
    expect(types).toContain("task.started");
  });

  it("the session's own pause, sent by the pause port while it prepares, still stops it before its first task", async () => {
    await addTask(w, "Only");
    const ports = sessionPausePorts({
      store: w.store,
      kill: { activeCount: () => 1 },
      agentId: w.alice,
      humanId: w.human,
    });
    const res = await runWithPrep(async (sessionId) => {
      await ports.pauseSession?.(sessionId, "lunch");
    });
    expect(res.completed).toEqual([]);
    expect(res.stopReason).toBe("stopped_by_message");
    expect(res.summary).toContain("Stopped after the task, as asked.");
    const types = (await w.store.event.list(res.sessionId)).map((e) => e.type);
    expect(types).not.toContain("task.started");
  });
});

describe("closeout: the inbox is re-checked before the session-end writes (E.4)", () => {
  let w: World;
  beforeEach(async () => {
    w = await world();
  });
  afterEach(() => {
    vi.restoreAllMocks();
    return w.store.close();
  });

  /**
   * Records `read_at` of the message `watched()` names at the moment of each session-end write:
   * the summary cache patch and every handoff or note the runner sends after the last task.
   */
  function watchEndWrites(watched: () => string) {
    const at: { cache?: string | null; handoff?: string | null; human?: string | null } = {};
    const readAt = async () => (await w.store.message.get(watched()))?.read_at ?? null;
    const realPatch = w.store.project.patch.bind(w.store.project);
    vi.spyOn(w.store.project, "patch").mockImplementation(async (...args) => {
      if ("summary_cache" in (args[1] as object)) at.cache = await readAt();
      return realPatch(...args);
    });
    const realSend = w.store.message.send.bind(w.store.message);
    vi.spyOn(w.store.message, "send").mockImplementation(async (...args) => {
      const m = args[0];
      if (m.from_agent_id === w.alice && m.type === "handoff") at.handoff = await readAt();
      if (m.from_agent_id === w.alice && m.to_human_id === w.human) at.human = await readAt();
      return realSend(...args);
    });
    return at;
  }

  async function run(exec: TaskExecutor) {
    return runnerFor(w, exec).start({
      agentId: w.alice,
      projectId: w.project,
      trigger: "manual",
      budgetCapUsdMicro: 5_000_000,
      grant,
    });
  }

  it("a requires_ack stop sent during the last task is read before the summary cache and the handoff are written, and the session ends stopped on it", async () => {
    const a = await addTask(w, "A", { priority: 9 });
    const b = await addTask(w, "B", { priority: 5 });
    let stopId = "";
    const at = watchEndWrites(() => stopId);
    const exec = executorByTitle(w, {}, async (title) => {
      if (title !== "B") return;
      stopId = (
        await w.store.message.send({
          from_agent_id: w.bob,
          to_agent_id: w.alice,
          type: "request",
          body: "stop: I need the branch for a hotfix",
          requires_ack: true,
          author_agent: w.bob,
        })
      ).id;
      await w.clock.advance(1_000);
    });
    const res = await run(exec);
    // Both tasks ran and their states stand as written; nothing was left to skip.
    expect(res.completed).toEqual([a.id, b.id]);
    expect(res.skipped).toEqual([]);
    for (const t of [a, b]) {
      const row = await w.store.task.mustGet(t.id);
      expect(row.status).toBe("done");
      expect(row.claimed_by).toBeNull();
    }
    // The stop was read (and, being obeyed, acted on) before any session-end write.
    const stop = await w.store.message.mustGet(stopId);
    expect(stop.delivered_at).not.toBeNull();
    expect(stop.read_at).not.toBeNull();
    expect(stop.acted_at).not.toBeNull();
    expect(at.cache).toBe(stop.read_at);
    expect(at.handoff).toBe(stop.read_at);
    expect(at.human).toBe(stop.read_at);
    // The session ends stopped on it, and every record names it.
    expect(res.stopReason).toBe("stopped_by_message");
    expect(res.status).toBe("stopped");
    expect((await w.store.session.mustGet(res.sessionId)).status).toBe("stopped");
    const entry = { id: stopId, type: "request", from: w.bob, kind: "stop" };
    expect(res.handoff).toMatchObject({
      done: [a.id, b.id],
      next: [],
      stop_reason: "stopped_by_message",
      end_inbox: {
        read: [entry],
        stopped_by: entry,
        // What was and was not written after the stop was read: the record of the session is
        // written with the stop named; no further task was claimed (no docs port here).
        after_stop: {
          written: ["task_states", "summary_cache", "handoffs", "human_note", "session_record"],
          not_written: ["task_claims", "status_doc", "memory", "lesson_warning", "promotions"],
        },
      },
    });
    expect(JSON.stringify(res.handoff)).not.toContain("hotfix");
    expect((await w.store.session.mustGet(res.sessionId)).handoff).toEqual(res.handoff);
    // The result says how it ended in words; which message stopped it is in the handoff.
    expect(res.summary).toContain("Stopped after the task, as asked.");
    expect(res.summary).not.toContain(stopId);
    const cache = (await w.store.project.mustGet(w.project)).summary_cache as {
      last_session: { stop_reason: string; summary: string };
    };
    expect(cache.last_session.stop_reason).toBe("stopped_by_message");
    expect(cache.last_session.summary).toBe(res.summary);
    const handoffs = await w.store.message.list({ to_agent_id: w.bob, type: "handoff" } as never);
    expect(handoffs).toHaveLength(1);
    // The peer reads the result; the stop's message id is in the handoff's `end_inbox`.
    expect(handoffs[0]?.body).toBe(res.summary);
    expect(handoffs[0]?.body).toContain("Stopped after the task, as asked.");
    const log = await w.store.event.list(res.sessionId);
    const end = log.find((e) => e.type === "session.end_inbox");
    expect(end?.payload).toMatchObject({
      read: [stopId],
      interrupt: { id: stopId, kind: "stop" },
      stopped: true,
    });
    // The stop was obeyed there: the next session's brief does not carry it.
    const next = await run(executorByTitle(w));
    expect(next.brief.inbox.unread.some((m) => m.id === stopId)).toBe(false);
  });

  it("an ordinary message sent during the last task is read before the writes and named in the handoff; the session still completes", async () => {
    const only = await addTask(w, "Only");
    let noteId = "";
    const at = watchEndWrites(() => noteId);
    const exec = executorByTitle(w, {}, async () => {
      noteId = (
        await w.store.message.send({
          from_agent_id: w.bob,
          to_agent_id: w.alice,
          type: "info",
          body: "fyi: I renamed the config module",
          requires_ack: true,
          author_agent: w.bob,
        })
      ).id;
      await w.clock.advance(1_000);
    });
    const res = await run(exec);
    expect(res.completed).toEqual([only.id]);
    expect(res.status).toBe("completed");
    expect(res.stopReason).toBe("completed");
    const note = await w.store.message.mustGet(noteId);
    expect(note.read_at).not.toBeNull();
    // No plan follows to take it in: read, not acted on; the next session's brief carries it.
    expect(note.acted_at).toBeNull();
    expect(at.cache).toBe(note.read_at);
    expect(at.handoff).toBe(note.read_at);
    expect(res.handoff).toMatchObject({
      done: [only.id],
      end_inbox: {
        read: [{ id: noteId, type: "info", from: w.bob, kind: "message" }],
        stopped_by: null,
      },
    });
    expect((res.handoff as { end_inbox: object }).end_inbox).not.toHaveProperty("after_stop");
    // The peers' handoff message is the summary: the message is summarised there.
    const handoffs = await w.store.message.list({ to_agent_id: w.bob, type: "handoff" } as never);
    // The result names the work, not the messages read (they are in the handoff above).
    expect(handoffs[0]?.body).toBe(res.summary);
    expect(res.summary).toBe('Did 1 task: "Only".\nNothing left. CHF 0.24.');
    expect(res.summary).not.toContain("Stopped");

    // The next session's brief carries the message once (read, so not in the unread count) and
    // its startup acts on it, as an ack-required info message taken into the plan.
    await addTask(w, "Next");
    const next = await run(executorByTitle(w));
    const carried = next.brief.inbox.unread.filter((m) => m.id === noteId);
    expect(carried).toEqual([
      expect.objectContaining({ id: noteId, type: "info", readAtLastSessionEnd: true }),
    ]);
    expect((await w.store.message.mustGet(noteId)).acted_at).not.toBeNull();
    expect(next.handoff).not.toHaveProperty("end_inbox");
    // Carried once: the session after that does not see it again.
    await addTask(w, "After");
    const after = await run(executorByTitle(w));
    expect(after.brief.inbox.unread.some((m) => m.id === noteId)).toBe(false);
  });

  it("a pause from the pause port during the last task is acknowledged and the row ends stopped, not left paused", async () => {
    const only = await addTask(w, "Only");
    const ports = sessionPausePorts({
      store: w.store,
      kill: { activeCount: () => 1 },
      agentId: w.alice,
      humanId: w.human,
    });
    const exec = executorByTitle(w, {}, async () => {
      const [running] = await w.store.session.active(w.alice);
      if (!running) throw new Error("no running session");
      await ports.pauseSession?.(running.id, "lunch");
      expect((await w.store.session.mustGet(running.id)).status).toBe("paused");
    });
    const res = await run(exec);
    expect(res.completed).toEqual([only.id]);
    expect(res.skipped).toEqual([]);
    const [pause] = (await w.store.message.inbox({ agentId: w.alice })).filter(
      (m) => m.body === pauseMessageBody(res.sessionId, "lunch"),
    );
    expect(pause?.read_at).not.toBeNull();
    expect(pause?.acted_at).toBeNull(); // the port sends it without requires_ack
    expect(res.stopReason).toBe("stopped_by_message");
    expect((await w.store.session.mustGet(res.sessionId)).status).toBe("stopped");
    expect(res.handoff).toMatchObject({
      next: [],
      end_inbox: { stopped_by: { id: pause?.id, from: w.alice, kind: "pause" } },
    });
    expect(res.summary).toContain("Stopped after the task, as asked.");
    expect(res.summary).not.toContain(String(pause?.id));
  });

  it("a session already stopped for another reason keeps its reason; the stop read at the end is named but not its cause", async () => {
    await addTask(w, "Spend", { priority: 9 });
    await addTask(w, "Later", { priority: 5 });
    let stopId = "";
    const exec = executorByTitle(w, { Spend: { outcome: "budget_exceeded" } }, async (title) => {
      if (title !== "Spend") return;
      stopId = (await stopFrom(w)).id;
    });
    const res = await run(exec);
    expect(res.stopReason).toBe("budget_exceeded");
    expect((await w.store.message.mustGet(stopId)).read_at).not.toBeNull();
    expect(res.handoff).toMatchObject({
      stop_reason: "budget_exceeded",
      end_inbox: { read: [{ id: stopId, kind: "stop" }], stopped_by: null },
    });
    // It keeps its own reason in words; the stop read at the end does not replace it.
    expect(res.summary).toContain("The session's budget is used.");
    expect(res.summary).not.toContain("Stopped after the task");
  });

  it("a stop read at the end names the memory write that followed it in after_stop", async () => {
    await addTask(w, "Learn");
    const recorded: string[] = [];
    let stopId = "";
    const exec = executorByTitle(
      w,
      { Learn: { lessons: [{ text: "Run the linter first" }] } },
      async () => {
        stopId = (await stopFrom(w)).id;
      },
    );
    const res = await new SessionRunner({
      store: w.store,
      clock: w.clock,
      tokens: new TokenIssuer({ now: () => w.clock.now() }),
      kill: new KillSwitch(),
      planner: new StaticPlanner(),
      executor: exec,
      memory: {
        recall: async () => ({ block: "", tokens: 0, lessonIds: [], denied: [], warnings: [] }),
        record: async (req) => {
          recorded.push(...req.lessons.map((l) => l.text));
          return { recorded: req.lessons.length, merged: 0, rejected: [] };
        },
      },
    }).start({
      agentId: w.alice,
      projectId: w.project,
      trigger: "manual",
      budgetCapUsdMicro: 5_000_000,
      grant,
    });
    expect(recorded).toEqual(["Run the linter first"]);
    expect(res.stopReason).toBe("stopped_by_message");
    const account = (res.handoff as { end_inbox: { after_stop: Record<string, string[]> } })
      .end_inbox.after_stop;
    expect(account.written).toContain("memory");
    expect(account.not_written).not.toContain("memory");
    expect(account.not_written).toEqual([
      "task_claims",
      "status_doc",
      "lesson_warning",
      "promotions",
    ]);
    expect((await w.store.session.mustGet(res.sessionId)).handoff).toEqual(res.handoff);
    expect(stopId).not.toBe("");
  });

  it("a pause read at the end of a session that fails does not leave the row paused; the next session starts", async () => {
    await addTask(w, "Only");
    const ports = sessionPausePorts({
      store: w.store,
      kill: { activeCount: () => 1 },
      agentId: w.alice,
      humanId: w.human,
    });
    const res = await new SessionRunner({
      store: w.store,
      clock: w.clock,
      tokens: new TokenIssuer({ now: () => w.clock.now() }),
      kill: new KillSwitch(),
      planner: {
        async plan(ctx) {
          await ports.pauseSession?.(ctx.session.id, "lunch");
          throw new Error("planner unavailable");
        },
      },
      executor: executorByTitle(w),
    }).start({
      agentId: w.alice,
      projectId: w.project,
      trigger: "manual",
      budgetCapUsdMicro: 5_000_000,
      grant,
    });
    expect(res.status).toBe("failed");
    const row = await w.store.session.mustGet(res.sessionId);
    expect(row.status).toBe("failed");
    expect(row.ended_at).not.toBeNull();
    expect(res.handoff).toMatchObject({
      end_inbox: { read: [{ kind: "pause" }], stopped_by: null },
    });
    expect(await w.store.session.active(w.alice)).toEqual([]);
    const next = await run(executorByTitle(w));
    expect(next.status).toBe("completed");
  });

  it("a message read at the end is carried past a session that ended before its startup receipts", async () => {
    await addTask(w, "First");
    let noteId = "";
    await run(
      executorByTitle(w, {}, async () => {
        noteId = (
          await w.store.message.send({
            from_agent_id: w.bob,
            to_agent_id: w.alice,
            type: "info",
            body: "fyi: the staging host moved",
            requires_ack: true,
            author_agent: w.bob,
          })
        ).id;
      }),
    );
    expect((await w.store.message.mustGet(noteId)).read_at).not.toBeNull();
    await w.clock.advance(1_000);
    // The next session fails at startup, after its brief but before its receipts.
    const failed = await new SessionRunner({
      store: w.store,
      clock: w.clock,
      tokens: new TokenIssuer({ now: () => w.clock.now() }),
      kill: new KillSwitch(),
      planner: new StaticPlanner(),
      executor: executorByTitle(w),
      peersOf: async () => {
        throw new Error("peer list unavailable");
      },
    }).start({
      agentId: w.alice,
      projectId: w.project,
      trigger: "manual",
      budgetCapUsdMicro: 5_000_000,
      grant,
    });
    expect(failed.status).toBe("failed");
    expect(failed.handoff).toMatchObject({
      carried_forward: [{ id: noteId, type: "info", from: w.bob, kind: "message" }],
    });
    expect((await w.store.message.mustGet(noteId)).acted_at).toBeNull();
    await w.clock.advance(1_000);
    await addTask(w, "Second");
    const next = await run(executorByTitle(w));
    expect(next.brief.inbox.unread.filter((m) => m.id === noteId)).toEqual([
      expect.objectContaining({ id: noteId, readAtLastSessionEnd: true }),
    ]);
    expect((await w.store.message.mustGet(noteId)).acted_at).not.toBeNull();
    expect(next.handoff).not.toHaveProperty("carried_forward");
    await w.clock.advance(1_000);
    const after = await run(executorByTitle(w));
    expect(after.brief.inbox.unread.some((m) => m.id === noteId)).toBe(false);
  });

  it("nothing waiting at the end: no event, no handoff field, no summary line", async () => {
    await addTask(w, "Quiet");
    const res = await run(executorByTitle(w));
    expect(res.handoff).not.toHaveProperty("end_inbox");
    expect(res.summary).not.toContain("Read before the session-end writes");
    const log = await w.store.event.list(res.sessionId);
    expect(log.some((e) => e.type === "session.end_inbox")).toBe(false);
  });
});

function payloadTaskId(payload: unknown): string | undefined {
  return (payload as { taskId?: string } | null)?.taskId;
}

function payloadId(payload: unknown): string | undefined {
  return (payload as { id?: string } | null)?.id;
}
