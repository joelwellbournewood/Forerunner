import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { appDirs, join, SimulatedClock } from "@forerunner/platform";
import type { DeviceRow } from "@forerunner/state";
import { MemoryVault } from "@forerunner/vault";
import { afterEach, describe, expect, it } from "vitest";
import type { QueryLike } from "../src/agent/sdk.ts";
import { composeRuntime, type RuntimeApp } from "../src/daemon/compose.ts";
import { createDaemonApp } from "../src/daemon/server.ts";
import { fileBudgetStopCard } from "../src/session/budget-card.ts";
import { SECRET_NAMES } from "../src/setup/wizard.ts";
import {
  AcceptingCriticProvider,
  removeHomes,
  ScriptedProvider,
  settleSessions,
} from "./helpers.ts";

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
    await w.rt.store.human.patch(w.rt.human.id, { monthly_cap_usd_micro: 2_000_000 } as never);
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
    await w1.rt.store.human.patch(w1.rt.human.id, { monthly_cap_usd_micro: 3_000_000 } as never);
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
    await w.rt.store.human.patch(w.rt.human.id, { monthly_cap_usd_micro: 1_000_000 } as never);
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
      'Gave "Long report" CHF 2.00 more: no session started. That is more than what is left of your monthly cap (CHF 0.80). Give the session less, or raise the cap in Settings.',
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
    await w.rt.store.human.patch(w.rt.human.id, { monthly_cap_usd_micro: 2_000_000 } as never);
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
