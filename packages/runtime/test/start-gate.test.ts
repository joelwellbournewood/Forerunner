import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { usdToChfMicro } from "@forerunner/billing";
import { appDirs, join, Logger, type LogRecord, SimulatedClock } from "@forerunner/platform";
import type { DeviceRow, HumanRequestRow } from "@forerunner/state";
import { MemoryVault } from "@forerunner/vault";
import { afterEach, describe, expect, it } from "vitest";
import type { QueryLike } from "../src/agent/sdk.ts";
import { composeRuntime, type RuntimeApp } from "../src/daemon/compose.ts";
import { createDaemonApp } from "../src/daemon/server.ts";
import { fileBudgetStopCard } from "../src/session/budget-card.ts";
import { CREDENTIAL_ASK_KEY } from "../src/session/credential-ask.ts";
import { startPendingOf } from "../src/session/prepared-work.ts";
import { startBudgetAt } from "../src/session/triggers.ts";
import { SECRET_NAMES } from "../src/setup/wizard.ts";
import { credWorld, startSession as pressedSession, seedProject, setPolicy } from "./cred-world.ts";
import {
  AcceptingCriticProvider,
  removeHomes,
  ScriptedProvider,
  settleSessions,
} from "./helpers.ts";
import { setMonthlyCapChf } from "./month-cap.ts";

/**
 * w8-start-money (L4i-left-1, D-W8-21; ADR 0118 amended 2026-11-30): the one start check. Every
 * start the person asks for (POST /sessions, the phone's plain start, chat's session.start) is
 * refused in the same sentence: a budget above what is left of the month's cap, nothing to run,
 * the project's session already waiting to go on. A refused phone start runs nothing and lifts no
 * Stop all; a phone start that would only meet a resting credential is kept for the reset, also
 * after a restart. The starts nobody pressed (a hands-off start, a kept start firing) never run
 * above the month's cap. Composed daemon on a file database, the person's routes and the phone's
 * remote command rows; the clock is simulated and nothing waits on real time but the store.
 */
const REGISTRY = join(process.cwd(), "evals", "registry");
// Credential-shaped fixtures, built by concatenation so no scanner sees a token.
const OAUTH = ["sk-ant-oat01-", "startgate", "7".repeat(40)].join(""); // not-a-secret
const API_KEY = ["sk-ant-api03-", "startgate", "8".repeat(40)].join(""); // not-a-secret
/** 09:00Z is 10:00 in Zurich; the subscription's limit resets at 14:00Z, 15:00 in Zurich. */
const START = "2026-10-31T09:00:00Z";
const RESET = "2026-10-31T14:00:00.000Z";
const BUDGET = 5_000_000;

/** The stand-in Claude Code: the first `limited` calls meet the plan's usage limit. */
function claudeCode(calls: string[], limited: number): QueryLike {
  return ({ prompt }) => {
    calls.push(prompt);
    const hit = calls.length <= limited;
    return (async function* () {
      yield { type: "system", subtype: "init", session_id: "sdk-gate" };
      if (!hit) {
        yield {
          type: "assistant",
          message: {
            id: `m${calls.length}`,
            content: [{ type: "text", text: "Wrote it on the subscription. Lesson: none." }],
            usage: { input_tokens: 10, output_tokens: 5 },
          },
        };
        yield { type: "result", subtype: "success", is_error: false, result: "Wrote it." };
        return;
      }
      yield {
        type: "rate_limit_event",
        rate_limit_info: {
          status: "rejected",
          resetsAt: Date.parse(RESET) / 1000,
          rateLimitType: "five_hour",
        },
      };
      yield {
        type: "assistant",
        error: "rate_limit",
        message: { content: [{ type: "text", text: "You've hit your limit · resets 3pm" }] },
      };
      yield { type: "result", subtype: "success", is_error: true, result: "You've hit your limit" };
    })();
  };
}

interface World {
  rt: RuntimeApp;
  home: string;
  clock: SimulatedClock;
  phone: DeviceRow;
  post: <T>(path: string, body?: unknown) => Promise<{ status: number; json: T }>;
  get: <T>(path: string) => Promise<{ status: number; json: T }>;
}

const homes: string[] = [];
const open: RuntimeApp[] = [];

async function compose(
  opts: {
    home?: string;
    clock?: SimulatedClock;
    limited?: number;
    calls?: string[];
    /** false: no services (no phone rows; the scheduler's tick alone moves the clock's work). */
    services?: boolean;
  } = {},
): Promise<World> {
  const home = opts.home ?? mkdtempSync(join(tmpdir(), "fr-start-gate-"));
  if (!opts.home) homes.push(home);
  const clock = opts.clock ?? new SimulatedClock(START);
  const provider = new ScriptedProvider([{ text: "Done on the API key. Lesson: none." }], clock);
  const rt = await composeRuntime({
    env: { FORERUNNER_HOME: home },
    dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
    config: null,
    clock,
    stateUrl: `sqlite:${join(home, "state.sqlite")}`,
    vault: new MemoryVault({
      [SECRET_NAMES.anthropicOauth]: OAUTH,
      [SECRET_NAMES.anthropic]: API_KEY,
    }),
    provider: new AcceptingCriticProvider(provider),
    sdkQuery: claudeCode(opts.calls ?? [], opts.limited ?? 0),
    registryDir: REGISTRY,
    identity: { humanName: "J", timezone: "Europe/Zurich", agentName: "Alice" },
    appVersion: "0.1.0-test",
    sandboxDetection: { engine: "none", reason: "test: no engine", checkedAt: clock.nowIso() },
    ...(opts.services === false
      ? { startServices: false }
      : {
          remote: {
            enabled: true,
            pollMs: 3_600_000,
            heartbeatMs: 3_600_000,
            deviceName: "J's PC",
          },
        }),
  });
  open.push(rt);
  const { app, token } = createDaemonApp(rt);
  const post = async <T>(path: string, body?: unknown) => {
    const res = await app.request(path, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify(body ?? {}),
    });
    return { status: res.status, json: (await res.json()) as T };
  };
  const get = async <T>(path: string) => {
    const res = await app.request(path, { headers: { authorization: `Bearer ${token}` } });
    return { status: res.status, json: (await res.json()) as T };
  };
  const devices = await rt.store.device.list({ owner_human_id: rt.human.id } as never, {
    limit: 20,
  });
  const phone =
    devices.find((d) => d.kind === "phone") ??
    (await rt.store.device.register({
      owner_human_id: rt.human.id,
      name: "J's phone",
      platform: "android",
      public_key: ["pk-", "G".repeat(40)].join(""), // not-a-secret
      kind: "phone",
    }));
  return { rt, home, clock, phone, post, get };
}

afterEach(async () => {
  const failures: unknown[] = [];
  for (const rt of open.splice(0)) {
    await settleSessions(rt).catch((e: unknown) => failures.push(e));
    await rt.close().catch(() => undefined);
  }
  try {
    removeHomes(homes.splice(0));
  } catch (e) {
    failures.push(e);
  }
  if (failures.length > 0) throw failures[0];
});

async function closeWorld(w: World) {
  await settleSessions(w.rt);
  await w.rt.close();
  open.splice(open.indexOf(w.rt), 1);
}

async function changelog(rt: RuntimeApp, name = "Limits") {
  const project = await rt.store.project.insert({ name, goal: "Keep working", autonomy_level: 2 });
  const task = await rt.store.task.insert({
    project_id: project.id,
    title: "Write the changelog",
    outcome: "the changelog is written",
    acceptance_criteria: ["it is written"],
    risk_tier: 0,
    status: "ready",
    priority: 5,
    est_cost_usd_micro: 100_000,
    reason: "seed",
  });
  return { project, task };
}

/** Waits on the store (never on time): up to 20 s, then fails with what it waited for. */
async function until(what: string, fn: () => Promise<boolean>): Promise<void> {
  const end = Date.now() + 20_000;
  while (!(await fn())) {
    if (Date.now() > end) throw new Error(`still waiting after 20 s for ${what}`);
    await new Promise((r) => setTimeout(r, 25));
  }
}

/** A plain start the paired phone sends, picked up by the daemon's next poll. */
async function fromPhone(w: World, params: Record<string, unknown>) {
  const row = await w.rt.store.remoteCommand.enqueue({
    device_id: w.phone.id,
    target: "pc",
    command: "start",
    params: params as never,
  });
  await w.rt.remote.watcher?.drain();
  return w.rt.store.remoteCommand.mustGet(row.id);
}

/** The Start dialog's press (POST /sessions), its status and sentence. */
async function pressStart(w: World, projectId: string, budgetUsdMicro?: number) {
  const r = await w.post<{ error?: { message?: string }; message?: string; result?: string }>(
    "/sessions",
    {
      agentId: w.rt.agent.id,
      projectId,
      trigger: "manual",
      ...(budgetUsdMicro ? { budgetUsdMicro } : {}),
    },
  );
  return r;
}

const messageOf = (json: unknown): string => {
  const j = json as { error?: { message?: string } | string; message?: string };
  return typeof j.error === "object" ? (j.error?.message ?? "") : (j.message ?? String(j.error));
};

/** Chat's "start a session on X" as the command registry runs it. */
async function chatStart(w: World, projectName: string) {
  const r = await w.post<{ status: string; reason?: string; sentence?: string }>(
    "/commands/execute",
    { commands: [{ name: "session.start", params: { project: projectName } }] },
  );
  return r.json;
}

const sessionsOf = async (rt: RuntimeApp, projectId: string) =>
  rt.store.session.forProject(projectId, { limit: 50 });

describe("w8-start-money, wave 8: the one start check (L4i-left-1)", () => {
  it("above the month's cap: the phone's Start, POST /sessions and chat say the same sentence; nothing runs and Stop all stays on", async () => {
    const w = await compose();
    const { project } = await changelog(w.rt);
    await setMonthlyCapChf(w.rt, 1.6);
    const said =
      "That is more than what is left of your monthly cap (CHF 1.60). Give the session less, or raise the cap in Settings.";
    const dialog = await pressStart(w, project.id, BUDGET);
    expect(dialog.status).toBe(409);
    expect(messageOf(dialog.json)).toBe(said);
    // The phone's start with the same budget, while Stop all is on.
    expect((await w.post("/kill", { scope: "all", reason: "stop all from the UI" })).status).toBe(
      200,
    );
    const row = await fromPhone(w, { projectId: project.id, budgetUsdMicro: BUDGET });
    expect(row.status).toBe("failed");
    expect((row.result as { error?: string }).error).toBe(said);
    expect(w.rt.kill.isFrozen({ agentId: w.rt.agent.id })).toBe(true);
    await w.post("/kill/resume", {});
    const chat = await chatStart(w, "Limits");
    expect(chat.status).toBe("refused");
    expect(chat.reason).toBe(said);
    expect(await sessionsOf(w.rt, project.id)).toEqual([]);
  });

  it("nothing to run: the phone's Start, POST /sessions and chat say the dialog's sentence and start nothing", async () => {
    const w = await compose();
    const empty = await w.rt.store.project.insert({
      name: "Empty",
      goal: "Nothing yet",
      autonomy_level: 2,
    });
    const said = "Nothing can run: no task is ready.";
    const dialog = await pressStart(w, empty.id, BUDGET);
    expect(dialog.status).toBe(400);
    expect(messageOf(dialog.json)).toBe(said);
    const row = await fromPhone(w, { projectId: empty.id });
    expect(row.status).toBe("failed");
    expect((row.result as { error?: string }).error).toBe(said);
    const chat = await chatStart(w, "Empty");
    expect(chat.status).toBe("refused");
    expect(chat.reason).toBe(said);
    expect(await sessionsOf(w.rt, empty.id)).toEqual([]);
  });

  it("one wait per project: while the person's session waits to go on, the phone's Start says when, as POST /sessions and chat do", async () => {
    const w = await compose({ limited: 1 });
    const { project } = await changelog(w.rt);
    const first = await pressStart(w, project.id, BUDGET);
    expect(first.status, JSON.stringify(first.json)).toBe(202);
    await until("the person's session to end to wait", async () => {
      const all = await sessionsOf(w.rt, project.id);
      return all.length === 1 && !["running", "planned", "paused"].includes(String(all[0]?.status));
    });
    const said = "Your session of 10:00 goes on by itself at 15:00.";
    const dialog = await pressStart(w, project.id, BUDGET);
    expect(dialog.status).toBe(409);
    expect(messageOf(dialog.json)).toBe(said);
    const row = await fromPhone(w, { projectId: project.id });
    expect(row.status).toBe("failed");
    expect((row.result as { error?: string }).error).toBe(said);
    const chat = await chatStart(w, "Limits");
    expect(chat.status).toBe("refused");
    expect(chat.reason).toBe(said);
    await settleSessions(w.rt);
    expect(await sessionsOf(w.rt, project.id)).toHaveLength(1);
  });

  it("a phone Start while the credential rests is kept for the reset, as the Start dialog keeps it, also after a restart; it starts once then, by the person", async () => {
    const clock = new SimulatedClock(START);
    const w1 = await compose({ clock });
    const { project } = await changelog(w1.rt);
    const sub = (await w1.rt.store.billingSource.list({} as never, { limit: 20 })).find(
      (s) => s.kind === "subscription",
    );
    if (!sub) throw new Error("no subscription source");
    await w1.rt.store.billingSource.patch(sub.id, {
      limits: { ...sub.limits, restingUntil: RESET },
    });
    const row = await fromPhone(w1, { projectId: project.id, budgetUsdMicro: BUDGET });
    expect(row.status).toBe("done");
    expect(row.result).toMatchObject({
      kind: "start",
      result: "kept",
      sentence: "A session of Limits starts at 15:00.",
    });
    expect(await sessionsOf(w1.rt, project.id)).toEqual([]);
    await closeWorld(w1);
    const w2 = await compose({ home: w1.home, clock });
    expect(await w2.rt.continuations.waiting(project.id)).toBe(
      "A session of Limits starts at 15:00.",
    );
    // A second press from the phone keeps nothing new: one wait per project.
    const again = await fromPhone(w2, { projectId: project.id });
    expect(again.status).toBe("failed");
    expect((again.result as { error?: string }).error).toBe("A session of Limits starts at 15:00.");
    // At the reset (a daemon without background services, so the tick alone moves it).
    await closeWorld(w2);
    const w3 = await compose({ home: w1.home, clock, services: false });
    clock.set(Date.parse("2026-10-31T14:01:00Z"));
    await w3.rt.scheduler.tick();
    await until(
      "the kept start's session",
      async () => (await sessionsOf(w3.rt, project.id)).length > 0,
    );
    await settleSessions(w3.rt);
    const all = await sessionsOf(w3.rt, project.id);
    expect(all).toHaveLength(1);
    expect((all[0]?.plan as { startedBy?: unknown } | null)?.startedBy).toEqual({ by: "person" });
  });

  it("starts nobody pressed never run above the month's cap: a hands-off start and a kept start firing start nothing", async () => {
    const clock = new SimulatedClock(START);
    const w1 = await compose({ clock });
    const { project } = await changelog(w1.rt);
    // A Start kept for the reset, under the cap when it was pressed.
    const sub = (await w1.rt.store.billingSource.list({} as never, { limit: 20 })).find(
      (s) => s.kind === "subscription",
    );
    if (!sub) throw new Error("no subscription source");
    await w1.rt.store.billingSource.patch(sub.id, {
      limits: { ...sub.limits, restingUntil: RESET },
    });
    const kept = await pressStart(w1, project.id, BUDGET);
    expect(kept.json.result).toBe("kept");
    // A month's cap set since leaves less than that start's budget (CHF 4.00) by the reset.
    await setMonthlyCapChf(w1.rt, 2.4);
    // Quit and open again before the reset: the kept start is read back from the store.
    await closeWorld(w1);
    const w = await compose({ home: w1.home, clock, services: false });
    clock.set(Date.parse("2026-10-31T14:01:00Z"));
    await w.rt.scheduler.tick();
    await settleSessions(w.rt);
    expect(await sessionsOf(w.rt, project.id)).toEqual([]);
    // The kept start is left out; the work waits for the person's next Start.
    expect(await w.rt.continuations.waiting(project.id)).toBeNull();
    expect((await w.rt.store.task.readyTasks(project.id)).map((t) => t.title)).toEqual([
      "Write the changelog",
    ]);
    // A hands-off start the scheduler is asked for (the project starts by itself) starts nothing.
    const handsOff = await w.rt.scheduler.requestStart({
      agentId: w.rt.agent.id,
      projectId: project.id,
      trigger: "message",
      by: "hands_off",
      reason: "test: a hands-off start",
    });
    const outcome = await w.rt.scheduler.runOutcome(handsOff.id);
    expect(outcome?.ok).toBe(false);
    await settleSessions(w.rt);
    expect(await sessionsOf(w.rt, project.id)).toEqual([]);
  });

  it("Continue on a budget card above the month's cap starts nothing; its answered line says why, in the start check's words", async () => {
    const w = await compose();
    const project = await w.rt.store.project.insert({
      name: "Report",
      goal: "Write it",
      autonomy_level: 2,
    });
    const task = await w.rt.store.task.insert({
      project_id: project.id,
      title: "Long report",
      outcome: "report.md is written",
      status: "needs_human",
      budget_usd_micro: 50_000_000,
      reason: '"Long report" paused at this session\'s budget of CHF 2.00.',
    });
    const session = await w.rt.store.session.insert({
      agent_id: w.rt.agent.id,
      project_id: project.id,
      trigger: "manual",
      status: "completed",
      runner: "pc",
      budget_cap_usd_micro: 2_500_000,
    });
    const { request } = await fileBudgetStopCard({
      store: w.rt.store,
      task,
      session,
      humanId: w.rt.human.id,
      agentId: w.rt.agent.id,
      runId: null,
      stop: {
        capUsdMicro: 2_500_000,
        spentUsdMicro: 2_500_000,
        source: "session",
        specialist: "coder",
        stoppedBy: "wrap_up",
      },
      handoff: {
        stopped: "report.md has its first part.",
        leftToDo: ["write the rest"],
        stoppedBy: "wrap_up",
      },
      now: w.clock.nowIso(),
      chfPerUsd: 0.8,
    });
    // What is left of the month (CHF 0.80) is less than the CHF 2.00 the button names.
    await setMonthlyCapChf(w.rt, 0.8);
    const answered = await w.post(`/requests/${request.id}/answer`, {
      version: request.version,
      answer: "Continue (CHF 2.00 more)",
    });
    expect(answered.status).toBe(200);
    await w.rt.syncApprovals();
    await settleSessions(w.rt);
    expect(await sessionsOf(w.rt, project.id)).toHaveLength(1);
    const inbox = await w.get<{ requests: { id: string; outcome?: string }[] }>("/inbox");
    expect(inbox.json.requests.find((r) => r.id === request.id)?.outcome).toBe(
      'Gave "Long report" CHF 2.00 more: no session started, as it needs more than what is left of your monthly cap (CHF 0.80).',
    );
  });
});

/**
 * The phone's own Start button (the Remote screen's "Start a session on my PC", confirmed on its
 * change card) sends a plan envelope: command "start" with one `session.start` step, which the
 * PC runs through its command registry (`RemoteCommandWatcher.runPlan`). The plain `start` rows
 * above are the approvals web's shape.
 */
let planClient = 0;
async function fromPhonePlan(
  w: World,
  projectId: string,
  opts: { budgetChf?: number } = {},
): Promise<Awaited<ReturnType<typeof fromPhone>>> {
  planClient += 1;
  const row = await w.rt.store.remoteCommand.enqueue({
    device_id: w.phone.id,
    target: "pc",
    command: "start",
    params: {
      v: 1,
      kind: "plan",
      plan: [
        {
          name: "session.start",
          params: {
            runner: "pc",
            project: projectId,
            ...(opts.budgetChf !== undefined ? { budgetChf: opts.budgetChf } : {}),
          },
        },
      ],
      wordsUsed: "start a session on my PC",
      clientId: `c-phone-plan-${planClient}`,
      confirmedAt: w.clock.nowIso(),
    } as never,
  });
  await w.rt.remote.watcher?.drain();
  return w.rt.store.remoteCommand.mustGet(row.id);
}

const stopAll = async (w: World) => {
  expect((await w.post("/kill", { scope: "all", reason: "stop all from the UI" })).status).toBe(
    200,
  );
  expect(w.rt.kill.isFrozen({ agentId: w.rt.agent.id })).toBe(true);
};

/**
 * fixup-w8-start-money (the review's first finding; L4i-left-1, D-W8-21): the phone's own Start
 * lifted Stop all before the one start check refused it, so a refused start turned Stop all off.
 * The check is asked first now: a refused plan fails its row with POST /sessions' sentence and
 * lifts nothing; a start that passes lifts Stop all and starts, as before (ADR 0033).
 */
describe("fixup-w8-start-money, wave 8: the phone's plan start (L4i-left-1)", () => {
  it("above the month's cap with Stop all on: the plan's row fails with POST /sessions' sentence, nothing starts and Stop all stays on", async () => {
    const w = await compose();
    const { project } = await changelog(w.rt);
    await setMonthlyCapChf(w.rt, 1.6);
    const said =
      "That is more than what is left of your monthly cap (CHF 1.60). Give the session less, or raise the cap in Settings.";
    const dialog = await pressStart(w, project.id, BUDGET);
    expect(dialog.status).toBe(409);
    expect(messageOf(dialog.json)).toBe(said);
    await stopAll(w);
    // CHF 4.00 named on the phone, and the project's own session budget when it names none.
    for (const opts of [{ budgetChf: 4 }, {}]) {
      const row = await fromPhonePlan(w, project.id, opts);
      expect(row.status, JSON.stringify(row.result)).toBe("failed");
      expect((row.result as { error?: string }).error).toBe(said);
      expect(w.rt.kill.isFrozen({ agentId: w.rt.agent.id })).toBe(true);
    }
    expect(await sessionsOf(w.rt, project.id)).toEqual([]);
  });

  it("nothing to run with Stop all on: the plan's row fails with the dialog's sentence and Stop all stays on", async () => {
    const w = await compose();
    const empty = await w.rt.store.project.insert({
      name: "Empty",
      goal: "Nothing yet",
      autonomy_level: 2,
    });
    const said = "Nothing can run: no task is ready.";
    const dialog = await pressStart(w, empty.id, BUDGET);
    expect(dialog.status).toBe(400);
    expect(messageOf(dialog.json)).toBe(said);
    await stopAll(w);
    const row = await fromPhonePlan(w, empty.id);
    expect(row.status, JSON.stringify(row.result)).toBe("failed");
    expect((row.result as { error?: string }).error).toBe(said);
    expect(w.rt.kill.isFrozen({ agentId: w.rt.agent.id })).toBe(true);
    expect(await sessionsOf(w.rt, empty.id)).toEqual([]);
  });

  it("one wait per project: while the person's session waits to go on, the plan's row says when and starts nothing", async () => {
    // Stop all drops every session kept to go on (S-10), so this wait is read with sessions allowed.
    const w = await compose({ limited: 1 });
    const { project } = await changelog(w.rt);
    const first = await pressStart(w, project.id, BUDGET);
    expect(first.status, JSON.stringify(first.json)).toBe(202);
    await until("the person's session to end to wait", async () => {
      const all = await sessionsOf(w.rt, project.id);
      return all.length === 1 && !["running", "planned", "paused"].includes(String(all[0]?.status));
    });
    const said = "Your session of 10:00 goes on by itself at 15:00.";
    const dialog = await pressStart(w, project.id, BUDGET);
    expect(dialog.status).toBe(409);
    expect(messageOf(dialog.json)).toBe(said);
    const row = await fromPhonePlan(w, project.id);
    expect(row.status, JSON.stringify(row.result)).toBe("failed");
    expect((row.result as { error?: string }).error).toBe(said);
    await settleSessions(w.rt);
    expect(await sessionsOf(w.rt, project.id)).toHaveLength(1);
  });

  it("a plan start the check lets through lifts Stop all and starts one session, by the person", async () => {
    const w = await compose();
    const { project } = await changelog(w.rt);
    await stopAll(w);
    const row = await fromPhonePlan(w, project.id, { budgetChf: 4 });
    expect(row.status, JSON.stringify(row.result)).toBe("done");
    expect(w.rt.kill.isFrozen({ agentId: w.rt.agent.id })).toBe(false);
    await until("the phone's session", async () => (await sessionsOf(w.rt, project.id)).length > 0);
    await settleSessions(w.rt);
    const all = await sessionsOf(w.rt, project.id);
    expect(all).toHaveLength(1);
    expect((all[0]?.plan as { startedBy?: unknown } | null)?.startedBy).toEqual({ by: "person" });
  });
});

/** The one line the start check writes for a start nobody pressed (`StartGate.moneyRefusal`). */
const NOT_STARTED = "a start nobody pressed did not start";
let stopListening: (() => void) | null = null;
function startLines(): LogRecord[] {
  const seen: LogRecord[] = [];
  Logger.setLevel("info");
  stopListening = Logger.addSink((r) => {
    if (r.msg === NOT_STARTED) seen.push(r);
  });
  return seen;
}
afterEach(() => {
  stopListening?.();
  stopListening = null;
});

const OVER_MONTH =
  "That is more than what is left of your monthly cap (CHF 1.60). Give the session less, or raise the cap in Settings.";
// W8i-chf-anchor: the cap as the person sets it, CHF 1.60 (USD 2.00 at 0.80).
const lowCap = (rt: RuntimeApp) => setMonthlyCapChf(rt, 1.6);

/** A task the person has not made ready yet. */
async function draftTask(rt: RuntimeApp) {
  const project = await rt.store.project.insert({
    name: "Quote page",
    goal: "A quote page",
    autonomy_level: 2,
  });
  const task = await rt.store.task.insert({
    project_id: project.id,
    title: "Write the intro",
    outcome: "the intro is written",
    acceptance_criteria: ["it is written"],
    risk_tier: 0,
    status: "draft",
    priority: 5,
    est_cost_usd_micro: 100_000,
    reason: "seed",
  });
  return { project, task };
}

/** Make ready on the Tasks row, as the app sends it; the row's sentence. */
async function makeReady(w: World, taskId: string) {
  const task = await w.rt.store.task.mustGet(taskId);
  const r = await w.post<{ change: { sentence: string } | null }>(`/tasks/${taskId}/action`, {
    version: task.version,
    action: "make_ready",
  });
  expect(r.status, JSON.stringify(r.json)).toBe(200);
  return r.json.change?.sentence ?? "";
}

/** A setting changed in Settings, with its yes when it asks one. */
async function setting(w: World, params: Record<string, unknown>) {
  const asked = await w.post<{ status: string; pendingId?: string }>("/commands/execute", {
    commands: [{ name: "settings.set", params }],
    source: "ui",
  });
  if (asked.json.status === "done") return;
  expect(asked.json.status, JSON.stringify(asked.json)).toBe("pending");
  const yes = await w.post<{ status: string }>(`/commands/${asked.json.pendingId}/confirm`, {
    answer: "yes",
  });
  expect(yes.json.status, JSON.stringify(yes.json)).toBe("done");
}

/**
 * fixup-w8-start-money (the review's second finding; L4i-left-1's acceptance: "the others start
 * nothing above the month's cap or on a removed project and write one log line"): each start
 * nobody pressed at that moment, as the person's routes reach it, above what is left of the
 * month's cap (and one on a removed project): no session, the work waits for the next Start, and
 * the one log line names its caller and the reason.
 */
describe("fixup-w8-start-money, wave 8: the starts nobody pressed (L4i-left-1)", () => {
  it("prepared work under 'Start a session by itself' above the month's cap starts nothing, writes one log line, and the task waits for the next Start", async () => {
    const lines = startLines();
    const w = await compose({ services: false });
    const { project, task } = await draftTask(w.rt);
    await setting(w, { key: "start_by_itself", value: true, project: project.id });
    await lowCap(w.rt);
    expect(await makeReady(w, task.id)).toBe(
      '"Write the intro" is ready. The session did not start; it runs at your next Start.',
    );
    await w.rt.scheduler.tick();
    await settleSessions(w.rt);
    expect(await sessionsOf(w.rt, project.id)).toEqual([]);
    expect((await w.rt.store.task.mustGet(task.id)).status).toBe("ready");
    expect(startPendingOf(await w.rt.store.project.mustGet(project.id))).toBeNull();
    expect(lines.map((r) => r.data)).toEqual([
      { caller: "prepared work", projectId: project.id, why: OVER_MONTH },
    ]);
  });

  it("the 'Start a session by itself' sweep after quiet hours, after a restart, above the month's cap: nothing starts, the kept start is dropped, one log line", async () => {
    const lines = startLines();
    const clock = new SimulatedClock(START);
    const w1 = await compose({ clock, services: false });
    const { project, task } = await draftTask(w1.rt);
    await setting(w1, { key: "start_by_itself", value: true, project: project.id });
    // 09:30 to 12:00 in Zurich holds now (10:00): the start is kept on the project.
    await setting(w1, { key: "quiet_hours", value: { start: "09:30", end: "12:00" } });
    expect(await makeReady(w1, task.id)).toBe(
      '"Write the intro" is ready. It runs after your quiet hours.',
    );
    expect(startPendingOf(await w1.rt.store.project.mustGet(project.id))).toMatchObject({
      why: "deferred",
    });
    await lowCap(w1.rt);
    await closeWorld(w1);
    const w2 = await compose({ home: w1.home, clock, services: false });
    // 11:01Z is 12:01 in Zurich: the quiet hours ended.
    clock.set(Date.parse("2026-10-31T11:01:00Z"));
    await w2.rt.scheduler.tick();
    await settleSessions(w2.rt);
    expect(await sessionsOf(w2.rt, project.id)).toEqual([]);
    expect(startPendingOf(await w2.rt.store.project.mustGet(project.id))).toBeNull();
    expect((await w2.rt.store.task.mustGet(task.id)).status).toBe("ready");
    expect(lines.map((r) => r.data)).toEqual([
      { caller: "start by itself", projectId: project.id, why: OVER_MONTH },
    ]);
    // A later tick asks nothing again.
    await w2.rt.scheduler.tick();
    expect(lines).toHaveLength(1);
  });

  it("the resume after a credential came back (the ask card's Use API key) above the month's cap: no session, the kept session is dropped, one log line, and the card does not say it goes on", async () => {
    const lines = startLines();
    const clock = new SimulatedClock(START);
    const world = credWorld({ clock, prefix: "fr-start-gate-cred-" });
    homes.push(world.home);
    world.limitSubscription(Date.parse(RESET));
    const { rt, req } = await world.compose();
    open.push(rt);
    await setPolicy(rt, "subscription_then_ask");
    const { project, tasks } = await seedProject(rt, "Quote page", ["Style the page"]);
    await pressedSession(rt, project.id);
    await settleSessions(rt);
    expect(await sessionsOf(rt, project.id)).toHaveLength(1);
    const asks = (await rt.store.humanRequest.open({ humanId: rt.human.id }, { limit: 50 })).filter(
      (r) => (r.change_card as { key?: unknown } | null)?.key === CREDENTIAL_ASK_KEY,
    );
    expect(asks).toHaveLength(1);
    expect(await rt.continuations.waiting(project.id)).not.toBeNull();
    await lowCap(rt);
    const ask = asks[0] as HumanRequestRow;
    const answered = await req<{ outcome?: string }>(`/requests/${ask.id}/answer`, {
      answer: "Use API key",
      version: ask.version,
    });
    expect(answered.status, JSON.stringify(answered.body)).toBe(200);
    expect(answered.body.outcome).toBe(
      "Your API key does the work until 15:00; the waiting work runs at your next Start.",
    );
    await settleSessions(rt);
    expect(await sessionsOf(rt, project.id)).toHaveLength(1);
    expect(world.keyCalls()).toHaveLength(0);
    expect((await rt.store.task.mustGet(tasks[0]?.id ?? "")).status).toBe("ready");
    // The kept session is left out: the work waits for the person's next Start.
    expect(await rt.continuations.waiting(project.id)).toBeNull();
    expect(lines.map((r) => (r.data as { caller?: unknown }).caller)).toEqual(["credential back"]);
    expect(lines[0]?.data).toMatchObject({ projectId: project.id, why: OVER_MONTH });
  });

  it("the plan-approval sync above the month's cap, and on a project removed since: no second session, the person is told, one log line each", async () => {
    const lines = startLines();
    const w = await compose();
    const plans: { projectId: string; request: HumanRequestRow }[] = [];
    for (const name of ["Assisted", "Removed later"]) {
      const project = await w.rt.store.project.insert({
        name,
        goal: `Ship ${name}`,
        autonomy_level: 1,
        settings: { members: [w.rt.agent.id] },
      });
      await w.rt.store.task.insert({
        project_id: project.id,
        title: "Write the readme",
        outcome: "the readme is written",
        acceptance_criteria: ["it is written"],
        risk_tier: 0,
        status: "ready",
        budget_usd_micro: 1_000_000,
        reason: "seed",
        owner_agent_id: w.rt.agent.id,
      });
      const filed = await pressStart(w, project.id, BUDGET);
      expect(filed.status, JSON.stringify(filed.json)).toBe(202);
      let request: HumanRequestRow | undefined;
      await until("the session's plan to be filed", async () => {
        request = (await w.rt.store.humanRequest.open({ humanId: w.rt.human.id })).find(
          (r) => r.project_id === project.id,
        );
        return !!request;
      });
      await settleSessions(w.rt);
      plans.push({ projectId: project.id, request: request as HumanRequestRow });
    }
    const [assisted, removed] = plans as [(typeof plans)[0], (typeof plans)[0]];
    // Above the month's cap: the approved plan's budget (CHF 4.00) is more than CHF 1.60.
    await lowCap(w.rt);
    const answered = await w.post(`/requests/${assisted.request.id}/answer`, {
      version: assisted.request.version,
      answer: "approve",
    });
    expect(answered.status, JSON.stringify(answered.json)).toBe(200);
    await settleSessions(w.rt);
    expect(await sessionsOf(w.rt, assisted.projectId)).toHaveLength(1);
    expect((await w.rt.store.humanRequest.mustGet(assisted.request.id)).change_card).toMatchObject({
      outcome: "start_failed",
    });
    // A project removed after its plan was answered on another device (the answer reaches the
    // store, the next sync applies it): nothing of it starts.
    await w.rt.store.human.patch(w.rt.human.id, { monthly_cap_usd_micro: 0 } as never);
    const current = await w.rt.store.humanRequest.mustGet(removed.request.id);
    await w.rt.store.humanRequest.answer(current.id, current.version, "approve", w.rt.human.id);
    await w.rt.store.project.patch(removed.projectId, { status: "archived" });
    await w.rt.syncApprovals();
    await settleSessions(w.rt);
    expect(await sessionsOf(w.rt, removed.projectId)).toHaveLength(1);
    expect(lines.map((r) => r.data)).toEqual([
      { caller: "plan approval", projectId: assisted.projectId, why: OVER_MONTH },
      {
        caller: "plan approval",
        projectId: removed.projectId,
        why: 'The project "Removed later" was removed, so nothing of it runs.',
      },
    ]);
    // The person is told in the warning a plan's failed start sends, with one full stop.
    // w8g-start-money (W8f-left-29): two sentences, one thing to do (the refusal's own).
    const warnings = (
      await w.rt.store.message.list({ to_human_id: w.rt.human.id } as never, { limit: 50 })
    )
      .filter((m) => m.type === "warning" && m.project_id === assisted.projectId)
      .map((m) => m.body);
    expect(warnings).toEqual([
      `The plan you approved for ${(await w.rt.store.project.mustGet(assisted.projectId)).name} could not be started: that is more than what is left of your monthly cap (CHF 1.60). Give the session less, or raise the cap in Settings.`,
    ]);
  });
});

/**
 * w8f-start-money (W8e-left-9): a Start kept for the credential's reset whose budget is above what
 * is left of the month's cap at that reset never starts, and nothing says it still will: the
 * wake drops it with one log line and the project's line and Next say it did not start and why.
 * One compose, the simulated clock, no recompose before the reset tick (before, only a fresh
 * compose dropped it; the wake's own path kept saying 'A session of X starts at 15:00.').
 */
describe("w8f-start-money, wave 8: a kept start the month's cap refuses at its reset (W8e-left-9)", () => {
  it("one compose, services on: at the reset the kept start is dropped, the project's line and Next say it did not start and why, one log line; nothing runs, and a restart keeps the words until the next start", async () => {
    const clock = new SimulatedClock(START);
    const w = await compose({ clock });
    const { project } = await changelog(w.rt);
    const sub = (await w.rt.store.billingSource.list({} as never, { limit: 20 })).find(
      (s) => s.kind === "subscription",
    );
    if (!sub) throw new Error("no subscription source");
    await w.rt.store.billingSource.patch(sub.id, {
      // The subscription rests until 09:02Z (10:02 in Zurich): its reset comes two minutes on.
      limits: { ...sub.limits, restingUntil: "2026-10-31T09:02:00.000Z" },
    });
    const kept = await pressStart(w, project.id, BUDGET);
    expect(kept.json.result).toBe("kept");
    // A month's cap set since leaves CHF 2.40, less than that start's CHF 4.00.
    await setMonthlyCapChf(w.rt, 2.4);
    const seen = startLines();
    // The reset tick (the scheduler's refresh runs the credential waits' wake), no recompose.
    await clock.set(Date.parse("2026-10-31T09:03:00Z"));
    await w.rt.scheduler.tick();
    await settleSessions(w.rt);
    expect(await sessionsOf(w.rt, project.id)).toEqual([]);
    expect(await w.rt.continuations.waiting(project.id)).toBeNull();
    // w8g-start-money (W8f-left-26): the line says what to do; the figure is Next's.
    const line = "Not started at 10:02: raise this month's cap in Settings";
    const next =
      "Your Start at 10:02 did not run: this month's cap has CHF 2.40 left, below its CHF 4.00 budget.";
    const card = await w.get<{ statusLine?: { text: string } }>(`/projects/${project.id}`);
    expect(card.json.statusLine?.text).toBe(line);
    const summary = await w.get<{ next: string[] }>(`/projects/${project.id}/summary`);
    expect(summary.json.next[0]).toBe(next);
    expect(seen.map((r) => (r.data as { caller?: string }).caller)).toEqual(["kept start"]);
    // Quit and open again: the words stay until the next start.
    await closeWorld(w);
    const again = await compose({ home: w.home, clock, services: false });
    expect(
      (await again.get<{ statusLine?: { text: string } }>(`/projects/${project.id}`)).json
        .statusLine?.text,
    ).toBe(line);
    expect(
      (await again.get<{ next: string[] }>(`/projects/${project.id}/summary`)).json.next[0],
    ).toBe(next);
  });
});

/**
 * fixup-w8f-start-money (W8e-left-9, the review of w8f-start-money): the words of a kept start the
 * month's cap refused at its reset are computed when shown (design §5 rule 4), from what is left
 * of the cap at that moment. Before, they were written once at the reset and kept saying "this
 * month's cap has CHF 2.40 left" after the person raised the cap, and after the month turned,
 * until the project's next session started. One compose, the simulated clock.
 */
describe("fixup-w8f-start-money, wave 8: a missed kept start's words are true when shown (W8e-left-9)", () => {
  // w8g-start-money (W8f-left-26): the line says what to do; the figure left now is Next's.
  const LINE = "Not started at 10:02: raise this month's cap in Settings";
  const NEXT = (left: string) =>
    `Your Start at 10:02 did not run: this month's cap has ${left} left, below its CHF 4.00 budget.`;

  /** A Start kept for the reset (10:02 in Zurich by default) that the month's cap refuses then. */
  async function missedAtReset(
    capUsdMicro: number,
    spentUsdMicro = 0,
    times = {
      start: START,
      reset: "2026-10-31T09:02:00.000Z",
      tick: "2026-10-31T09:03:00Z",
    },
  ) {
    const clock = new SimulatedClock(times.start);
    const w = await compose({ clock });
    const { project } = await changelog(w.rt);
    const sub = (await w.rt.store.billingSource.list({} as never, { limit: 20 })).find(
      (s) => s.kind === "subscription",
    );
    if (!sub) throw new Error("no subscription source");
    await w.rt.store.billingSource.patch(sub.id, {
      limits: { ...sub.limits, restingUntil: times.reset },
    });
    const kept = await pressStart(w, project.id, BUDGET);
    expect(kept.json.result).toBe("kept");
    if (spentUsdMicro > 0)
      await w.rt.store.costLedger.record({
        human_id: w.rt.human.id,
        agent_id: w.rt.agent.id,
        billing_source_id: sub.id,
        kind: "api",
        usd_micro: spentUsdMicro,
        chf_micro: Math.round(spentUsdMicro * 0.8),
        rate_chf_per_usd: 0.8,
        model: "claude-sonnet-5-5",
        tokens_in: 0,
        tokens_out: 0,
        cache_read_tokens: 0,
        cache_write_tokens: 0,
        occurred_at: w.rt.clock.nowIso(),
      } as never);
    // W8i-chf-anchor: set as the person sets it, the same figure in CHF at 0.80.
    await setMonthlyCapChf(w.rt, (capUsdMicro * 0.8) / 1_000_000);
    await clock.set(Date.parse(times.tick));
    await w.rt.scheduler.tick();
    await settleSessions(w.rt);
    expect(await sessionsOf(w.rt, project.id)).toEqual([]);
    const shown = async () => ({
      line: (await w.get<{ statusLine?: { text: string } }>(`/projects/${project.id}`)).json
        .statusLine?.text,
      next: (await w.get<{ next: string[] }>(`/projects/${project.id}/summary`)).json.next,
    });
    return { w, clock, project, shown };
  }

  it("the cap changes after the reset: the figure is what is left now; raised in Settings above the budget, the line goes back to Ready and Next keeps the missed fact with no figure; the next start clears it", async () => {
    // USD 3.00 cap, nothing spent: CHF 2.40 left, less than the start's CHF 4.00.
    const { w, project, shown } = await missedAtReset(3_000_000);
    let now = await shown();
    expect(now.line).toBe(LINE);
    expect(now.next[0]).toBe(NEXT("CHF 2.40"));
    // A cap moved since: the figure is the one left now.
    await setMonthlyCapChf(w.rt, 3.2);
    now = await shown();
    expect(now.line).toBe(LINE);
    expect(now.next[0]).toBe(NEXT("CHF 3.20"));
    // Raised as Settings raises it (this computer's OK): CHF 80.00, more than the budget.
    const raise = await w.post<{ status: string; pendingId?: string }>("/commands/execute", {
      commands: [{ name: "budget.set", params: { scope: "month", amountChf: 80 } }],
      source: "ui",
    });
    expect(raise.json.status).toBe("pending");
    const ok = await w.post<{ status: string }>(`/commands/${raise.json.pendingId}/confirm`, {
      answer: "device",
    });
    expect(ok.json.status).toBe("done");
    now = await shown();
    expect(now.line).toBe("Ready: 1 task waits for your Start");
    expect(now.next[0]).toBe(
      "Your Start at 10:02 did not run: the month's cap had too little left then.",
    );
    expect(JSON.stringify(now)).not.toContain("CHF 2.40");
    // The next start of the project clears it.
    const started = await pressStart(w, project.id, BUDGET);
    expect(["started", "queued"]).toContain(started.json.result);
    await settleSessions(w.rt);
    now = await shown();
    expect(now.line).not.toContain("Not started");
    expect(now.next.join(" ")).not.toContain("did not run");
  });

  it("the month turns after the reset: what is left is the new month's, so the line names no old figure and Next keeps the missed fact", async () => {
    // USD 6.00 cap with USD 3.00 spent in October: CHF 2.40 left, less than the CHF 4.00 budget.
    // The reset is minutes before the month's end (the cap's month is UTC's; 00:52 in Zurich).
    const { clock, shown } = await missedAtReset(6_000_000, 3_000_000, {
      start: "2026-10-31T23:50:00Z",
      reset: "2026-10-31T23:52:00.000Z",
      tick: "2026-10-31T23:53:00Z",
    });
    let now = await shown();
    expect(now.line).toBe("Not started at 00:52: raise this month's cap in Settings");
    expect(now.next[0]).toBe(
      "Your Start at 00:52 did not run: this month's cap has CHF 2.40 left, below its CHF 4.00 budget.",
    );
    // November: the whole cap (CHF 4.80) is left, more than the budget.
    await clock.set(Date.parse("2026-11-01T00:05:00Z"));
    now = await shown();
    expect(now.line).toBe("Ready: 1 task waits for your Start");
    expect(now.next[0]).toBe(
      "Your Start at 00:52 did not run: the month's cap had too little left then.",
    );
  });
});

/**
 * fixup-w8f-start-money (rule 8 sibling of W8e-left-8): a start that names no budget and is kept
 * for the credential's reset ("Start at 10:02") is measured at its time against the project's
 * session budget, so it never pauses at the cap: either it starts then or it does not start.
 * Before, its answer said "the work pauses there", which was not what happened.
 */
describe("fixup-w8f-start-money, wave 8: a kept start that names no budget says what the cap does at its time", () => {
  it("POST /sessions without a budget, kept for the reset above what is left: its answer says it starts then only if the cap covers its budget; at the reset it does not start and the project says why", async () => {
    const clock = new SimulatedClock(START);
    const w = await compose({ clock });
    const { project } = await changelog(w.rt);
    const sub = (await w.rt.store.billingSource.list({} as never, { limit: 20 })).find(
      (s) => s.kind === "subscription",
    );
    if (!sub) throw new Error("no subscription source");
    await w.rt.store.billingSource.patch(sub.id, {
      limits: { ...sub.limits, restingUntil: "2026-10-31T09:02:00.000Z" },
    });
    // CHF 2.40 left this month; the project's session budget is CHF 5.00.
    await setMonthlyCapChf(w.rt, 2.4);
    const kept = await w.post<{ result?: string; monthPause?: string }>("/sessions", {
      agentId: w.rt.agent.id,
      projectId: project.id,
      trigger: "manual",
    });
    expect(kept.json.result).toBe("kept");
    expect(kept.json.monthPause).toBe(
      "It starts then only if this month's cap has its CHF 5.00 budget left (CHF 2.40 now).",
    );
    await clock.set(Date.parse("2026-10-31T09:03:00Z"));
    await w.rt.scheduler.tick();
    await settleSessions(w.rt);
    expect(await sessionsOf(w.rt, project.id)).toEqual([]);
    expect(
      (await w.get<{ statusLine?: { text: string } }>(`/projects/${project.id}`)).json.statusLine
        ?.text,
    ).toBe("Not started at 10:02: raise this month's cap in Settings");
  });
});

/**
 * w8i-fake-drift, wave 8 (W8f-left-38, W8e-left-22, W8b-left-32): the Start dialog's check reads
 * which ready tasks only the stopped first choice can do (`waitingTasksNow`, a billing pick per
 * ready task) only where its line names them: the first choice stopped under "then the other
 * one". Before, every GET start-check picked a source for every ready task, so the log said
 * "billing source picked" once per ready task each time the dialog opened. The dialog's words
 * are unchanged (real-daemon-core.test.ts L4i-left-32's cases name the waiting tasks).
 */
describe("w8i-fake-drift, wave 8: the start check picks no billing source per ready task (W8f-left-38)", () => {
  it("three ready tasks, nothing stopped: each GET start-check picks once, not once per ready task; the line is the same", async () => {
    const w = await compose({ services: false });
    const { project } = await changelog(w.rt);
    for (const title of ["Write the readme", "Write the licence"])
      await w.rt.store.task.insert({
        project_id: project.id,
        title,
        outcome: `${title} is done`,
        acceptance_criteria: ["it is written"],
        risk_tier: 0,
        status: "ready",
        priority: 5,
        est_cost_usd_micro: 100_000,
        reason: "seed",
      });
    const picks: LogRecord[] = [];
    Logger.setLevel("info");
    stopListening = Logger.addSink((r) => {
      if (r.msg === "billing source picked") picks.push(r);
    });
    const first = await w.get<{ credential?: { line?: string | null } | null }>(
      `/projects/${project.id}/start-check`,
    );
    const second = await w.get<{ credential?: { line?: string | null } | null }>(
      `/projects/${project.id}/start-check`,
    );
    // One pick per open: the wait probe (`waits.now`) stops at the first ready task that runs.
    // Before: 4 per open (8 here), the probe's one and one for every ready task.
    expect(picks).toHaveLength(2);
    expect(second.json.credential?.line ?? null).toBe(first.json.credential?.line ?? null);
  });
});

/**
 * fixup2 of helpers-visible (money, never cut): a Continue goes on with the USD left of the
 * session it continues, its CHF at the rate of now (`start-gate.ts`), and the scheduler reads the
 * start through `startBudgetAt`. Before, the CHF alone was read back, and at CHF 0.80 a USD a CHF
 * micro cannot reach came back one micro-USD more than was left (real-daemon-sessions.test.ts
 * L4-money-207: 6236933 for 6236932 left).
 */
describe("fixup2 of helpers-visible: a start's USD that is its CHF's at the rate stands", () => {
  it("a Continue's rest never grows in the CHF round trip; a USD of another rate gives way to the CHF", () => {
    const rate = 0.8;
    // 7 micro-USD is CHF 0.000006 at 0.8 (5.6 rounded), which reads back as 8 (7.5 rounded).
    expect(startBudgetAt({ budgetUsdMicro: 7, budgetChfMicro: 6 }, rate)).toEqual({
      usdMicro: 7,
      chfMicro: 6,
    });
    expect(startBudgetAt({ budgetUsdMicro: 6_236_932, budgetChfMicro: 4_989_546 }, rate)).toEqual({
      usdMicro: 6_236_932,
      chfMicro: 4_989_546,
    });
    // Every USD left in a range, as the start check hands it on: never more after the read.
    for (let left = 1; left <= 2_000; left++) {
      const chfMicro = Math.round(left * rate);
      expect(
        startBudgetAt({ budgetUsdMicro: left, budgetChfMicro: chfMicro }, rate)?.usdMicro,
      ).toBe(left);
    }
    // A start kept at another rate: its CHF is the budget, its USD built at the rate of now.
    expect(startBudgetAt({ budgetUsdMicro: 5_000_000, budgetChfMicro: 4_000_000 }, 0.9)).toEqual({
      usdMicro: 4_444_444,
      chfMicro: 4_000_000,
    });
    // The CHF typed alone, and the USD alone, as before.
    expect(startBudgetAt({ budgetChfMicro: 4_000_000 }, rate)).toEqual({
      usdMicro: 5_000_000,
      chfMicro: 4_000_000,
    });
    expect(startBudgetAt({ budgetUsdMicro: 7 }, rate)).toEqual({ usdMicro: 7, chfMicro: 6 });
  });
});

/**
 * A01 (SK-hv-2, rule continue-budget-chf-roundtrip, never cut: money; ADR 0008's amendment of
 * 2026-12-09): the continuation a credential wait keeps carries the CHF alone, the whole
 * centimes its page named (the CHF figure is the budget); at the reset its session runs on the
 * USD that CHF allows at that day's rate. The edge: that USD, spent to the last micro and booked
 * at the same rate as the ledger books it, never comes to more CHF than was kept, for every whole
 * centime up to CHF 100.00 at 0.70, 0.80 and 1.25.
 */
describe("A01: a continuation kept as CHF alone runs on a USD that never books more CHF (SK-hv-2)", () => {
  it.each([0.7, 0.8, 1.25])("at %s, every whole centime up to CHF 100.00", (rate) => {
    for (let centimes = 1; centimes <= 10_000; centimes++) {
      const chfMicro = centimes * 10_000;
      const budget = startBudgetAt({ budgetChfMicro: chfMicro }, rate);
      expect(budget?.chfMicro).toBe(chfMicro);
      const usd = budget?.usdMicro ?? 0;
      if (usdToChfMicro(usd, rate) > chfMicro)
        throw new Error(`CHF ${chfMicro} at ${rate}: USD ${usd} books ${usdToChfMicro(usd, rate)}`);
    }
  });
});
