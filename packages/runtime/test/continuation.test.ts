import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { appDirs, join, SimulatedClock } from "@forerunner/platform";
import { MemoryVault } from "@forerunner/vault";
import { Command } from "commander";
import { afterEach, describe, expect, it } from "vitest";
import { claudeCodeToolNames } from "../src/agent/cc-tools.ts";
import type { QueryLike } from "../src/agent/sdk.ts";
import type { ContinuationCancelView } from "../src/daemon/api-types.ts";
import { composeRuntime, type RuntimeApp } from "../src/daemon/compose.ts";
import { createDaemonApp } from "../src/daemon/server.ts";
import { describeEvent } from "../src/daemon/views.ts";
import { registerJobsCli } from "../src/jobs/cli.ts";
import { handoverAgentId } from "../src/jobs/handover.ts";
import {
  type CredentialWait,
  HANDOVER_CLAUDE_STOP,
  handoverStopSentence,
  stoppedRunSentence,
  waitSentence,
} from "../src/session/credential-wait.ts";
import { CONTINUES_EVENT } from "../src/session/runner.ts";
import { sessionStatusText } from "../src/session/stop-words.ts";
import { SECRET_NAMES } from "../src/setup/wizard.ts";
import { keptContinuationOf } from "../src/wiring/billing-pick.ts";
import {
  AcceptingCriticProvider,
  removeHomes,
  ScriptedProvider,
  settleSessions,
} from "./helpers.ts";

/**
 * d1109-starts-engine S-10 (ADR 0118 amending 0100; the owner, 2026-11-09: "A session the person
 * started keeps going by itself until its work is done, including after a credential wait inside
 * it"). A session the person started that ended to wait for its Claude credential goes on by
 * itself once at the reset: a continuation (`by: "continuation"`), with the rest of its promise
 * and of its budget, its first line naming the session it goes on with. Quiet hours hold it, Cancel
 * and Stop all drop it, none is kept for a session the person stopped or for work outside a
 * session they started, one wait per project, and it survives a restart without going on twice.
 * Composed daemon on a file database, the person's routes, the stand-in SDK meeting the
 * subscription's limit once; no real time is waited on (the clock is simulated, waits are on
 * the store with a 20 s deadline and a message).
 */
const REGISTRY = join(process.cwd(), "evals", "registry");
// Credential-shaped fixtures, built by concatenation so no scanner sees a token.
const OAUTH = ["sk-ant-oat01-", "continues", "7".repeat(40)].join(""); // not-a-secret
const API_KEY = ["sk-ant-api03-", "continues", "8".repeat(40)].join(""); // not-a-secret
/** 09:00Z is 10:00 in Zurich; the subscription's limit resets at 14:00Z, 15:00 in Zurich. */
const START = "2026-10-31T09:00:00Z";
const RESET = "2026-10-31T14:00:00.000Z";
const BUDGET = 5_000_000;

/**
 * The stand-in Claude Code: the first `limited` calls meet the plan's usage limit (`limitedAt`:
 * the calls that do, by their number from 1, instead).
 */
function claudeCode(
  calls: string[],
  opts: { limited?: number; limitedAt?: number[]; onCall?: () => Promise<void> } = {},
) {
  const query: QueryLike = ({ prompt }) => {
    calls.push(prompt);
    const limited = opts.limitedAt
      ? opts.limitedAt.includes(calls.length)
      : calls.length <= (opts.limited ?? 1);
    return (async function* () {
      yield { type: "system", subtype: "init", session_id: "sdk-continues" };
      await opts.onCall?.();
      if (!limited) {
        yield {
          type: "assistant",
          message: {
            id: `m${calls.length}`,
            content: [{ type: "text", text: "Wrote it on the subscription. Lesson: none." }],
            usage: { input_tokens: 10, output_tokens: 5 },
          },
        };
        yield {
          type: "result",
          subtype: "success",
          is_error: false,
          result: "Wrote it on the subscription. Lesson: none.",
        };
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
  return query;
}

interface World {
  rt: RuntimeApp;
  home: string;
  clock: SimulatedClock;
  calls: string[];
  post: <T>(path: string, body?: unknown) => Promise<{ status: number; json: T }>;
  get: <T>(path: string) => Promise<{ status: number; json: T }>;
  close: () => Promise<void>;
}

const homes: string[] = [];
const open: RuntimeApp[] = [];

async function compose(
  opts: {
    home?: string;
    clock?: SimulatedClock;
    calls?: string[];
    limited?: number;
    limitedAt?: number[];
    onCall?: (w: World) => Promise<void>;
    /** The day's CHF per USD (default: the configured 0.80). */
    chfPerUsd?: number;
    /** The input tokens each critic review call reports (default 100). */
    reviewTokensIn?: number;
  } = {},
): Promise<World> {
  const home = opts.home ?? mkdtempSync(join(tmpdir(), "fr-continues-"));
  if (!opts.home) homes.push(home);
  const clock = opts.clock ?? new SimulatedClock(START);
  const calls = opts.calls ?? [];
  let world: World | undefined;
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
    ...(opts.chfPerUsd !== undefined ? { chfPerUsd: opts.chfPerUsd } : {}),
    provider: new AcceptingCriticProvider(provider, 0, opts.reviewTokensIn ?? 100),
    sdkQuery: claudeCode(calls, {
      ...(opts.limited !== undefined ? { limited: opts.limited } : {}),
      ...(opts.limitedAt !== undefined ? { limitedAt: opts.limitedAt } : {}),
      ...(opts.onCall
        ? {
            onCall: () => (world ? (opts.onCall?.(world) ?? Promise.resolve()) : Promise.resolve()),
          }
        : {}),
    }),
    registryDir: REGISTRY,
    identity: { humanName: "J", timezone: "Europe/Zurich", agentName: "Alice" },
    appVersion: "0.1.0-test",
    sandboxDetection: { engine: "none", reason: "test: no engine", checkedAt: clock.nowIso() },
    startServices: false,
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
  world = {
    rt,
    home,
    clock,
    calls,
    post,
    get,
    close: async () => {
      await settleSessions(rt);
      await rt.close();
      open.splice(open.indexOf(rt), 1);
    },
  };
  return world;
}

afterEach(async () => {
  // Every daemon is closed and every home removed; then the first failure, if any, fails the test.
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

async function changelog(rt: RuntimeApp) {
  const project = await rt.store.project.insert({
    name: "Limits",
    goal: "Keep working",
    autonomy_level: 2,
  });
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

const sessionsOf = async (rt: RuntimeApp, projectId: string) =>
  (await rt.store.session.forProject(projectId, { limit: 50 })).reverse();

/**
 * w8-two-homes (L4i-left-18, L4-money-211): a count of sessions is read only once the agent's
 * session ended and no start waits in the scheduler's queue; counting right after "task done"
 * passed while a mistaken second start could still be queued.
 */
async function nothingMore(rt: RuntimeApp): Promise<void> {
  await settleSessions(rt);
  expect(rt.scheduler.pendingFor(rt.agent.id), "a start still waits in the queue").toBeUndefined();
}

/** The person presses Start (POST /sessions); the session ends to wait for its credential. */
async function personStartsAndWaits(w: World, projectId: string) {
  const started = await w.post<{ result: string; session: { id: string } | null }>("/sessions", {
    agentId: w.rt.agent.id,
    projectId,
    trigger: "manual",
    budgetUsdMicro: BUDGET,
  });
  expect(started.status, JSON.stringify(started.json)).toBe(202);
  expect(started.json.result).toBe("started");
  await until("the person's session to end", async () => {
    const all = await sessionsOf(w.rt, projectId);
    return all.length === 1 && !["running", "planned", "paused"].includes(String(all[0]?.status));
  });
  const [first] = await sessionsOf(w.rt, projectId);
  if (!first) throw new Error("no session");
  return first;
}

async function atTheReset(w: World, iso = "2026-10-31T14:01:00Z") {
  w.clock.set(Date.parse(iso));
  await w.rt.scheduler.tick();
}

describe("d1109-starts-engine S-10: the person's session goes on after its credential wait", () => {
  it("goes on once at the reset, as a continuation with the rest of its budget, and its first line names the session it goes on with", async () => {
    const w = await compose();
    const { project, task } = await changelog(w.rt);
    const first = await personStartsAndWaits(w, project.id);
    expect(first.summary?.split("\n")[0]).toBe(
      "Waits until 15:00 (your subscription's limit); then your session goes on.",
    );
    expect(await w.rt.continuations.waiting(project.id)).toBe(
      "Your session of 10:00 goes on by itself at 15:00.",
    );
    // One wait per project: a Start pressed while it waits keeps nothing new and says when.
    const again = await w.post<{ error?: { message?: string } }>("/sessions", {
      agentId: w.rt.agent.id,
      projectId: project.id,
      trigger: "manual",
    });
    expect(again.status).toBe(409);
    expect(JSON.stringify(again.json)).toContain(
      "Your session of 10:00 goes on by itself at 15:00.",
    );
    expect(await sessionsOf(w.rt, project.id)).toHaveLength(1);

    await atTheReset(w);
    await until(
      "the task to be done",
      async () => (await w.rt.store.task.mustGet(task.id)).status === "done",
    );
    await nothingMore(w.rt);
    const all = await sessionsOf(w.rt, project.id);
    expect(all).toHaveLength(2);
    const second = all[1];
    expect((second?.plan as { startedBy?: unknown } | null)?.startedBy).toMatchObject({
      by: "continuation",
      continues: first.id,
      continuesAt: "10:00",
    });
    // The rest of its budget, never more.
    expect(second?.budget_cap_usd_micro).toBe(BUDGET - first.spent_usd_micro);
    const events = await w.rt.store.event.list(second?.id ?? "");
    const continues = events.find((e) => e.type === CONTINUES_EVENT);
    expect(continues).toBeDefined();
    expect(
      describeEvent(CONTINUES_EVENT, (continues?.payload ?? {}) as Record<string, unknown>),
    ).toBe("Goes on with your session of 10:00.");
    // Fix-up of the review: it is the session log's first line, before the budget line.
    expect(events[0]?.type).toBe(CONTINUES_EVENT);
    expect(events[1]?.type).toBe("session.started");
    // w8i-words-nc (W8e-left-67, one place per fact): the budget line says the budget only; the
    // two first lines say "goes on" once (before: 'It goes on with a budget of CHF ...').
    const firstTwo = events
      .slice(0, 2)
      .map((e) => describeEvent(e.type, (e.payload ?? {}) as Record<string, unknown>));
    expect(firstTwo[1]).toMatch(/^It has CHF \d+\.\d{2} left of its budget\.$/);
    expect(firstTwo.filter((l) => /goes on/i.test(l))).toEqual([
      "Goes on with your session of 10:00.",
    ]);
    // Once: the next ticks start nothing more, and nothing waits any longer.
    await atTheReset(w, "2026-10-31T14:30:00Z");
    await atTheReset(w, "2026-10-31T15:30:00Z");
    await nothingMore(w.rt);
    expect(await sessionsOf(w.rt, project.id)).toHaveLength(2);
    expect(await w.rt.continuations.waiting(project.id)).toBeNull();
  }, 60_000);

  it("quiet hours hold it: nothing starts in them, the sentence names their end, and it goes on once they end", async () => {
    const w = await compose();
    const { project, task } = await changelog(w.rt);
    await personStartsAndWaits(w, project.id);
    // 14:30 to 17:00 in Zurich covers the reset (15:00); set in Settings, it holds at once.
    const set = await w.post<{ status: string }>("/commands/execute", {
      commands: [
        {
          name: "settings.set",
          params: { key: "quiet_hours", value: { start: "14:30", end: "17:00" } },
        },
      ],
      source: "ui",
      confirm: "tap",
    });
    expect(set.json.status, JSON.stringify(set.json)).toBe("done");
    expect(await w.rt.continuations.waiting(project.id)).toBe(
      "Your session of 10:00 goes on by itself at 17:00.",
    );
    await atTheReset(w);
    expect(await sessionsOf(w.rt, project.id)).toHaveLength(1);
    expect((await w.rt.store.task.mustGet(task.id)).status).toBe("ready");
    // 16:01Z is 17:01 in Zurich: the quiet hours ended.
    await atTheReset(w, "2026-10-31T16:01:00Z");
    await until(
      "the task to be done",
      async () => (await w.rt.store.task.mustGet(task.id)).status === "done",
    );
    await nothingMore(w.rt);
    const all = await sessionsOf(w.rt, project.id);
    expect(all).toHaveLength(2);
    expect((all[1]?.plan as { startedBy?: { by?: string } } | null)?.startedBy?.by).toBe(
      "continuation",
    );
  }, 60_000);

  // Fix-up of the review (S-10: "every sentence that says when it goes on names the later of the
  // stop's end and the end of the quiet hours"): with quiet hours set before the session met its
  // limit, the session's end sentence, the task's row and the log named the reset (15:00) while
  // the continuation went on at 17:00.
  it("quiet hours over the reset, set before the session: its end sentence, the task's row, the log and the Start check name their end", async () => {
    const w = await compose();
    const { project, task } = await changelog(w.rt);
    const set = await w.post<{ status: string }>("/commands/execute", {
      commands: [
        {
          name: "settings.set",
          params: { key: "quiet_hours", value: { start: "14:30", end: "17:00" } },
        },
      ],
      source: "ui",
      confirm: "tap",
    });
    expect(set.json.status, JSON.stringify(set.json)).toBe("done");
    const first = await personStartsAndWaits(w, project.id);
    const said = "Waits until 17:00 (after your quiet hours); then your session goes on.";
    expect(first.summary?.split("\n")[0]).toBe(said);
    const rows = await w.get<{ id: string; display?: { label?: string; detail?: string } }[]>(
      `/projects/${project.id}/tasks`,
    );
    expect(rows.json.find((t) => t.id === task.id)?.display).toMatchObject({
      label: "Waits until 17:00 (after your quiet hours)",
      detail: "Then your session goes on.",
    });
    const log = (await w.rt.store.event.list(first.id))
      .map((e) => describeEvent(e.type, (e.payload ?? {}) as Record<string, unknown>))
      .filter((l): l is string => typeof l === "string" && /Waits until|waits until/.test(l));
    expect(log.length, log.join("\n")).toBeGreaterThan(1);
    expect(
      log.some((l) => l.endsWith("then your session goes on.")),
      log.join("\n"),
    ).toBe(true);
    for (const line of log) {
      expect(line).toContain("until 17:00 (after your quiet hours)");
      expect(line).not.toContain("15:00");
    }
    const check = await w.get<{ blocked: { sentence?: string } | null }>(
      `/projects/${project.id}/start-check`,
    );
    // d1109-cred-screens (CS-3): with the API key able to serve, the Start dialog names the
    // waiting session and when it goes on by itself (the quiet hours' end, 17:00), the same words
    // a Start answers with (before: "Nothing can run until 17:00 (after your quiet hours); then
    // your session goes on.").
    expect(check.json.blocked?.sentence).toBe("Your session of 10:00 goes on by itself at 17:00.");
    expect(await w.rt.continuations.waiting(project.id)).toBe(
      "Your session of 10:00 goes on by itself at 17:00.",
    );
  }, 60_000);

  // Fix-up of the review (S-10, "Start at 15:40"): a Start pressed while the subscription rested
  // and nothing was kept ran a session that only met the wait and became a continuation, which
  // quiet hours then held although the person chose the time; the project's status never said
  // when it starts. The Start is kept for the reset now and starts once then, by the person.
  it("a Start pressed while the credential is out is kept: nothing runs now, the status says when, and it starts once at the reset by the person, quiet hours not holding it, also after a restart", async () => {
    const clock = new SimulatedClock(START);
    const calls: string[] = [];
    const w1 = await compose({ clock, calls, limited: 0 });
    const { project, task } = await changelog(w1.rt);
    // The subscription rests until the reset (another session met its limit earlier).
    const sub = (await w1.rt.store.billingSource.list({} as never, { limit: 20 })).find(
      (s) => s.kind === "subscription",
    );
    if (!sub) throw new Error("no subscription source");
    await w1.rt.store.billingSource.patch(sub.id, {
      limits: { ...sub.limits, restingUntil: RESET },
    });
    const check = await w1.get<{ blocked: Record<string, unknown> | null }>(
      `/projects/${project.id}/start-check`,
    );
    // d1109-cred-screens (CS-3, C3-left-9; intent kept): with the API key saved and serving, the
    // dialog offers "Use API key" beside "Start at 15:00", so its sentence is the stop alone
    // ("Nothing can run until 15:00" would not be true); the kept start is unchanged.
    expect(check.json.blocked).toMatchObject({
      sentence: "Your subscription is at its limit until 15:00.",
      startable: true,
      startLabel: "Start at 15:00",
    });
    const pressed = await w1.post<{ result: string; session: unknown; sentence?: string }>(
      "/sessions",
      {
        agentId: w1.rt.agent.id,
        projectId: project.id,
        trigger: "manual",
        budgetUsdMicro: BUDGET,
        note: "Keep it to one paragraph.",
      },
    );
    expect(pressed.status, JSON.stringify(pressed.json)).toBe(202);
    expect(pressed.json).toMatchObject({
      result: "kept",
      session: null,
      sentence: "A session of Limits starts at 15:00.",
    });
    // Nothing ran: no session, no model call.
    expect(await sessionsOf(w1.rt, project.id)).toEqual([]);
    expect(calls).toEqual([]);
    const card = await w1.get<{ statusLine?: { text?: string } }>(`/projects/${project.id}`);
    // d1109-run-visible (V-3): the kept Start is said with Cancel, without ": 1 task".
    expect(card.json.statusLine?.text).toBe("Starts at 15:00 (your subscription's limit)");
    expect(
      (
        await w1.get<{ blocked: Record<string, unknown> | null }>(
          `/projects/${project.id}/start-check`,
        )
      ).json.blocked,
    ).toMatchObject({ kept: true });
    // One wait per project: a second Start keeps nothing new and says when.
    const again = await w1.post("/sessions", {
      agentId: w1.rt.agent.id,
      projectId: project.id,
      trigger: "manual",
    });
    expect(again.status).toBe(409);
    expect(JSON.stringify(again.json)).toContain("A session of Limits starts at 15:00.");
    // Quiet hours over the reset hold a start nobody pressed; this one the person pressed.
    const set = await w1.post<{ status: string }>("/commands/execute", {
      commands: [
        {
          name: "settings.set",
          params: { key: "quiet_hours", value: { start: "14:30", end: "17:00" } },
        },
      ],
      source: "ui",
      confirm: "tap",
    });
    expect(set.json.status, JSON.stringify(set.json)).toBe("done");
    await w1.close();

    const w2 = await compose({ home: w1.home, clock, calls, limited: 0 });
    expect(await w2.rt.continuations.waiting(project.id)).toBe(
      "A session of Limits starts at 15:00.",
    );
    await atTheReset(w2);
    await until(
      "the task to be done",
      async () => (await w2.rt.store.task.mustGet(task.id)).status === "done",
    );
    await nothingMore(w2.rt);
    const all = await sessionsOf(w2.rt, project.id);
    expect(all).toHaveLength(1);
    expect(all[0]?.trigger).toBe("budget_reset");
    expect((all[0]?.plan as { startedBy?: unknown } | null)?.startedBy).toEqual({ by: "person" });
    expect(all[0]?.budget_cap_usd_micro).toBe(BUDGET);
    // The note the person gave reached the brief, as their own words.
    expect(calls.some((c) => c.includes("Keep it to one paragraph."))).toBe(true);
    await atTheReset(w2, "2026-10-31T14:30:00Z");
    await nothingMore(w2.rt);
    expect(await sessionsOf(w2.rt, project.id)).toHaveLength(1);
    await w2.close();

    const w3 = await compose({ home: w1.home, clock, calls, limited: 0 });
    expect(await w3.rt.continuations.waiting(project.id)).toBeNull();
    await atTheReset(w3, "2026-10-31T16:30:00Z");
    await nothingMore(w3.rt);
    expect(await sessionsOf(w3.rt, project.id)).toHaveLength(1);
  }, 90_000);

  it("Cancel drops it: nothing starts at the reset and its task waits for the next Start", async () => {
    const w = await compose();
    const { project, task } = await changelog(w.rt);
    await personStartsAndWaits(w, project.id);
    const cancelled = await w.post<ContinuationCancelView>(
      `/projects/${project.id}/continuation/cancel`,
    );
    expect(cancelled.json).toEqual({
      cancelled: true,
      sentence: "Cancelled: nothing goes on by itself; its tasks run at your next Start.",
    });
    expect(
      (await w.post<ContinuationCancelView>(`/projects/${project.id}/continuation/cancel`)).json,
    ).toEqual({ cancelled: false, sentence: "Nothing waits to go on for this project." });
    expect(await w.rt.continuations.waiting(project.id)).toBeNull();
    await atTheReset(w);
    await atTheReset(w, "2026-10-31T15:00:00Z");
    await nothingMore(w.rt);
    expect(await sessionsOf(w.rt, project.id)).toHaveLength(1);
    expect((await w.rt.store.task.mustGet(task.id)).status).toBe("ready");
  }, 60_000);

  it("Stop all drops it: nothing starts at the reset, even after Resume", async () => {
    const w = await compose();
    const { project } = await changelog(w.rt);
    await personStartsAndWaits(w, project.id);
    expect((await w.post("/kill", { scope: "all" })).status).toBe(200);
    expect(await w.rt.continuations.waiting(project.id)).toBeNull();
    expect((await w.post("/kill/resume", {})).status).toBe(200);
    await atTheReset(w);
    await atTheReset(w, "2026-10-31T15:00:00Z");
    await nothingMore(w.rt);
    expect(await sessionsOf(w.rt, project.id)).toHaveLength(1);
  }, 60_000);

  it("none for a session the person stopped (Stop after this task): its task waits for the next Start", async () => {
    let stopped = false;
    const w = await compose({
      onCall: async (world) => {
        if (stopped) return;
        stopped = true;
        const running = (await world.rt.store.session.list({} as never, { limit: 10 })).find(
          (s) => s.status === "running",
        );
        if (!running) throw new Error("no running session to stop");
        expect((await world.post(`/sessions/${running.id}/pause`, {})).status).toBe(200);
      },
    });
    const { project, task } = await changelog(w.rt);
    await personStartsAndWaits(w, project.id);
    expect(stopped).toBe(true);
    expect(await w.rt.continuations.waiting(project.id)).toBeNull();
    await atTheReset(w);
    await atTheReset(w, "2026-10-31T15:00:00Z");
    await nothingMore(w.rt);
    expect(await sessionsOf(w.rt, project.id)).toHaveLength(1);
    expect((await w.rt.store.task.mustGet(task.id)).status).toBe("ready");
  }, 60_000);

  it("none for work outside a session the person started: a system schedule's session waits, and at the reset nothing starts", async () => {
    const w = await compose();
    const { project, task } = await changelog(w.rt);
    await w.rt.runner.start({
      agentId: w.rt.agent.id,
      projectId: project.id,
      trigger: "schedule",
      by: "schedule",
      budgetCapUsdMicro: BUDGET,
      grant: {
        allowedTools: [...w.rt.toolsForRun().names(), ...claudeCodeToolNames()],
        allowedPaths: [],
        allowedDomains: [],
        grantedSecrets: [],
      },
    });
    const [only] = await sessionsOf(w.rt, project.id);
    expect(only?.summary?.split("\n")[0]).toBe(
      "Waits until 15:00 (your subscription's limit); then it runs at your next Start.",
    );
    expect(await w.rt.continuations.waiting(project.id)).toBeNull();
    await atTheReset(w);
    await atTheReset(w, "2026-10-31T15:00:00Z");
    await nothingMore(w.rt);
    expect(await sessionsOf(w.rt, project.id)).toHaveLength(1);
    expect((await w.rt.store.task.mustGet(task.id)).status).toBe("ready");
  }, 60_000);

  it("survives a restart: the restarted daemon says it waits, goes on once at the reset, and a second restart starts nothing more", async () => {
    const clock = new SimulatedClock(START);
    const calls: string[] = [];
    const w1 = await compose({ clock, calls });
    const { project, task } = await changelog(w1.rt);
    const first = await personStartsAndWaits(w1, project.id);
    await w1.close();

    const w2 = await compose({ home: w1.home, clock, calls });
    expect(await w2.rt.continuations.waiting(project.id)).toBe(
      "Your session of 10:00 goes on by itself at 15:00.",
    );
    await atTheReset(w2);
    await until(
      "the task to be done",
      async () => (await w2.rt.store.task.mustGet(task.id)).status === "done",
    );
    await nothingMore(w2.rt);
    const all = await sessionsOf(w2.rt, project.id);
    expect(all).toHaveLength(2);
    expect((all[1]?.plan as { startedBy?: unknown } | null)?.startedBy).toMatchObject({
      by: "continuation",
      continues: first.id,
    });
    await w2.close();

    const w3 = await compose({ home: w1.home, clock, calls });
    expect(await w3.rt.continuations.waiting(project.id)).toBeNull();
    await atTheReset(w3, "2026-10-31T15:00:00Z");
    await nothingMore(w3.rt);
    expect(await sessionsOf(w3.rt, project.id)).toHaveLength(2);
  }, 90_000);
});

/**
 * w8g-start-money, wave 8 (W8f-left-32; W8e-left-16, W8b-left-29, L4i-left-24): a running
 * continuation's Sessions row while it plans. Its first write carries `plan.startedBy`
 * ('continuation', the session it goes on with and that session's time), so its row says "goes on
 * with your session of 10:00" from its first moment, while it plans and after a restart. Read
 * through GET /projects/:id/sessions at the continuation's first log line (before the plan).
 */
describe("w8g-start-money, wave 8: a running continuation's Sessions row while it plans (W8f-left-32)", () => {
  type Row = { id: string; working: boolean; gist: string; startedBy: string | null };
  type Rows = { working: Row[]; rows: Row[] };

  it("its row at its first log line: startedBy 'continuation' on the row and 'goes on with your session of 10:00' on the Sessions row; after a restart the ended row says the same", async () => {
    const clock = new SimulatedClock(START);
    const calls: string[] = [];
    const w1 = await compose({ clock, calls });
    const { project, task } = await changelog(w1.rt);
    const first = await personStartsAndWaits(w1, project.id);
    // At the continuation's first log line (it plans now), read its row as the Sessions tab does.
    const seen: { startedBy: unknown; row: Row | undefined }[] = [];
    const append = w1.rt.store.event.append.bind(w1.rt.store.event);
    w1.rt.store.event.append = (async (sessionId: string, type: string, ...rest: unknown[]) => {
      const out = await (append as (...a: unknown[]) => Promise<unknown>)(sessionId, type, ...rest);
      if (type === CONTINUES_EVENT) {
        const row = await w1.rt.store.session.mustGet(sessionId);
        const listed = await w1.get<Rows>(`/projects/${project.id}/sessions`);
        seen.push({
          startedBy: (row.plan as { startedBy?: unknown } | null)?.startedBy,
          row: [...listed.json.working, ...listed.json.rows].find((r) => r.id === sessionId),
        });
      }
      return out;
    }) as typeof w1.rt.store.event.append;
    await atTheReset(w1);
    await until(
      "the task to be done",
      async () => (await w1.rt.store.task.mustGet(task.id)).status === "done",
    );
    await nothingMore(w1.rt);
    expect(seen).toHaveLength(1);
    expect(seen[0]?.startedBy).toMatchObject({
      by: "continuation",
      continues: first.id,
      continuesAt: "10:00",
    });
    expect({
      working: seen[0]?.row?.working,
      gist: seen[0]?.row?.gist,
      startedBy: seen[0]?.row?.startedBy,
    }).toEqual({
      working: true,
      // It plans now (true); the row's line says whose session it goes on with, once.
      gist: "Limits · plans the session",
      startedBy: "goes on with your session of 10:00",
    });
    const second = (await sessionsOf(w1.rt, project.id))[1];
    await w1.close();
    // The daemon starts again on the same home: the ended row still says whose session it is.
    const w2 = await compose({ home: w1.home, clock, calls });
    const listed = await w2.get<Rows>(`/projects/${project.id}/sessions`);
    expect(listed.json.rows.find((r) => r.id === second?.id)?.startedBy).toBe(
      "goes on with your session of 10:00",
    );
  }, 90_000);
});

/**
 * A01 (SK-hv-2, rule continue-budget-chf-roundtrip, never cut: money; ADR 0008's amendment of
 * 2026-12-09). The continuation a credential wait keeps goes on with the figure its session's
 * page names: the CHF set less the CHF its ledger booked, cut to whole centimes, whatever the rate
 * at the reset. A first task done and reviewed (the critic reads at length), the second meeting
 * the subscription's limit; the session booked at one rate and goes on after a restart at
 * another. Before, the runner kept the CHF set less the session row's live USD counter at the
 * rate of the moment, a counter that misses the critic's review.
 */
describe("A01: the continuation a credential wait keeps has the CHF its page names (SK-hv-2)", () => {
  const CHF_8 = 8_000_000;
  it.each([
    [0.7, 1.25],
    [1.25, 0.7],
  ])(
    "booked at %s, gone on after a restart at %s: kept, shown and started with CHF 8.00 less the CHF booked, never more",
    async (rate, laterRate) => {
      const clock = new SimulatedClock(START);
      const calls: string[] = [];
      const w1 = await compose({
        clock,
        calls,
        limitedAt: [2],
        chfPerUsd: rate,
        reviewTokensIn: 60_000,
      });
      const { project, task } = await changelog(w1.rt);
      const second = await w1.rt.store.task.insert({
        project_id: project.id,
        title: "Write the release note",
        outcome: "the release note is written",
        acceptance_criteria: ["it is written"],
        risk_tier: 0,
        status: "ready",
        priority: 4,
        est_cost_usd_micro: 100_000,
        reason: "seed",
      });
      const started = await w1.post<{ result: string; session: { id: string } | null }>(
        "/sessions",
        { agentId: w1.rt.agent.id, projectId: project.id, budgetChfMicro: CHF_8 },
      );
      expect(started.json.result).toBe("started");
      const id = started.json.session?.id ?? "";
      await until("the session to end", async () => {
        const row = await w1.rt.store.session.mustGet(id);
        return !["running", "planned", "paused"].includes(row.status);
      });
      await settleSessions(w1.rt);
      expect((await w1.rt.store.task.mustGet(task.id)).status).toBe("done");
      expect((await w1.rt.store.task.mustGet(second.id)).status).toBe("ready");
      const booked = await w1.rt.store.costLedger.sum({ sessionId: id });
      // More than a centime booked (the work and its review), so CHF 7.99 is not what is left.
      expect(booked.chf_micro).toBeGreaterThan(10_000);
      const left = Math.floor((CHF_8 - booked.chf_micro) / 10_000) * 10_000;
      const kept = await keptContinuationOf(w1.rt.store, project.id);
      expect(kept?.kept.continues).toBe(id);
      expect(kept?.kept.budgetChfMicro).toBe(left);
      expect((kept?.kept.budgetChfMicro ?? 0) + booked.chf_micro).toBeLessThanOrEqual(CHF_8);
      const page = await w1.get<{ waitBlock: { budgetLeft: { chfMicro: number } } | null }>(
        `/sessions/${id}`,
      );
      expect(page.json.waitBlock?.budgetLeft.chfMicro).toBe(left);
      await w1.close();

      const w2 = await compose({ home: w1.home, clock, calls, chfPerUsd: laterRate });
      await atTheReset(w2);
      await until("the continuation to end", async () =>
        (await sessionsOf(w2.rt, project.id)).some((s) => s.id !== id && s.ended_at !== null),
      );
      await nothingMore(w2.rt);
      const goesOn = (await sessionsOf(w2.rt, project.id)).find((s) => s.id !== id);
      expect((goesOn?.plan as { startedBy?: unknown } | null)?.startedBy).toMatchObject({
        by: "continuation",
        continues: id,
      });
      expect(goesOn?.budget_cap_chf_micro).toBe(left);
      expect(goesOn?.budget_cap_usd_micro).toBe(Math.round(left / laterRate));
      await w2.close();
    },
    90_000,
  );
});

/**
 * w8h-start-tests, wave 8 (W8f-left-44: W8e-left-39's tests bundle, C3-left-5's "Stop now during a
 * continuation"; restart first, validation rule 4). The person's session that goes on by itself at
 * the reset is theirs to stop: Stop now (POST /sessions/:id/stop, the live view's and the Sessions
 * tab's) ends it as stopped by them, its task is ready for the next Start, nothing waits to go on
 * any more, and nothing starts again at a later reset, after a restart either. ("Stop after this
 * task" before the wait, and Cancel and Stop all while it waits, are the S-10 cases above.)
 */
describe("w8h-start-tests, wave 8: Stop now during a continuation (W8f-left-44)", () => {
  it("Stop now while the continuation runs: it ends stopped by you, its task is ready, nothing waits to go on, and no later reset starts it again, after a restart too", async () => {
    const clock = new SimulatedClock(START);
    const calls: string[] = [];
    let stoppedId: string | null = null;
    // The continuation's call (the second Claude Code call) presses Stop now while it runs.
    const w1 = await compose({
      clock,
      calls,
      onCall: async (w) => {
        if (calls.length !== 2 || stoppedId) return;
        const running = (await w.rt.store.session.list({} as never, { limit: 10 })).find(
          (s) => s.status === "running",
        );
        if (!running) throw new Error("no running continuation to stop");
        stoppedId = running.id;
        expect((await w.post(`/sessions/${running.id}/stop`, {})).status).toBe(200);
      },
    });
    const { project, task } = await changelog(w1.rt);
    const first = await personStartsAndWaits(w1, project.id);
    expect(await w1.rt.continuations.waiting(project.id)).toBe(
      "Your session of 10:00 goes on by itself at 15:00.",
    );
    await atTheReset(w1);
    await until("the continuation to be stopped", async () => {
      const all = await sessionsOf(w1.rt, project.id);
      return all.length === 2 && !["running", "planned", "paused"].includes(String(all[1]?.status));
    });
    await nothingMore(w1.rt);
    const [, second] = await sessionsOf(w1.rt, project.id);
    expect(second?.id).toBe(stoppedId);
    expect((second?.plan as { startedBy?: unknown } | null)?.startedBy).toMatchObject({
      by: "continuation",
      continues: first.id,
    });
    // As the live view and the Sessions tab read it: the person's Stop now.
    const view = await w1.get<{ status: string; stopReason: string | null; statusText: string }>(
      `/sessions/${second?.id}`,
    );
    expect(view.json).toMatchObject({ stopReason: "you", statusText: "Stopped by you" });
    expect((await w1.rt.store.task.mustGet(task.id)).status).toBe("ready");
    expect(await w1.rt.continuations.waiting(project.id)).toBeNull();
    await atTheReset(w1, "2026-10-31T15:00:00Z");
    await nothingMore(w1.rt);
    expect(await sessionsOf(w1.rt, project.id)).toHaveLength(2);
    await w1.close();

    // After a restart: nothing waits to go on, and the next reset starts nothing.
    const w2 = await compose({ home: w1.home, clock, calls });
    expect(await w2.rt.continuations.waiting(project.id)).toBeNull();
    await atTheReset(w2, "2026-10-31T19:00:00Z");
    await nothingMore(w2.rt);
    expect(await sessionsOf(w2.rt, project.id)).toHaveLength(2);
    expect((await w2.rt.store.task.mustGet(task.id)).status).toBe("ready");
    expect(calls).toHaveLength(2);
  }, 90_000);
});

/**
 * w8h-start-tests, wave 8 (W8f-left-44: W8e-left-39's tests bundle, C3-left-5's "the handover
 * test's continuation"; restart first). The monthly handover test runs a session of its own (a
 * fresh agent, the seeded change) and ends the test when that session returns: the seed is
 * cancelled, the fresh agent retired, the report filed. A credential wait in that session keeps no
 * continuation (ADR 0118, amended 2026-12-02, confirmed by the session lead). Before, it kept one
 * ("a schedule the person set goes on"), so at the reset the retired handover agent went on with
 * the project's other ready tasks: the person's own "Write the changelog" and the docs task the
 * test filed, paid, with nobody's Start (only the person's own session goes on by itself, the
 * owner's rule for money and control).
 *
 * Fix-up of the review: every place that session is read says what the app does (design §5 rule
 * 9): the test stopped, nothing waits, it runs again next month; never "then it runs at your next
 * Start" (the job cancels its seed) and never the person's ready task it did not take. Driven where
 * the person drives it: Settings turns the test on (settings.set "handover"), its schedule fires at
 * the scheduler's tick, and `fr jobs handover --force` runs it by hand; read through the routes the
 * screens read, before and after a restart.
 */
const HANDOVER_STOPPED =
  "The handover test stopped at your subscription's limit. Nothing waits; the test runs again next month.";
const HANDOVER_SEED_STOPPED =
  "Your Claude subscription reached its usage limit. Nothing waits; the handover test runs again next month.";
const HANDOVER_ENDED = "Stopped when Claude was not available";

/** Settings > the project's monthly handover test, as the Settings page sends it (a yes if asked). */
async function turnOnHandover(w: World, projectId: string) {
  const asked = await w.post<{ status: string; pendingId?: string }>("/commands/execute", {
    commands: [
      {
        name: "settings.set",
        params: {
          key: "handover",
          value: { enabled: true, day: 31, time: "10:00", budget_usd: 5 },
          project: projectId,
        },
      },
    ],
    source: "ui",
  });
  if (asked.json.status === "pending") {
    const yes = await w.post<{ status: string }>(`/commands/${asked.json.pendingId}/confirm`, {
      answer: "yes",
    });
    expect(yes.json.status, JSON.stringify(yes.json)).toBe("done");
  } else expect(asked.json.status, JSON.stringify(asked.json)).toBe("done");
}

/** The handover test is over: its job returned (its agent retired) and no start of it runs. */
async function handoverOver(w: World, projectId: string) {
  await until("the handover test to end (its agent retired, its start over)", async () => {
    if (w.rt.scheduler.isActive(handoverAgentId(projectId))) return false;
    const [s] = await sessionsOf(w.rt, projectId);
    if (!s || s.agent_id === w.rt.agent.id) return false;
    return (await w.rt.store.agent.get(s.agent_id))?.status === "retired";
  });
}

type SessionRead = {
  id: string;
  summary: string | null;
  handoff?: { outcome?: { credentialWait?: string } } | null;
  waitBlock?: unknown;
  statusText?: string;
};

/** Every place the person reads the handover session's end, through the routes the screens read. */
async function handoverWords(w: World, projectId: string) {
  const [s] = await sessionsOf(w.rt, projectId);
  if (!s) throw new Error("no handover session");
  const overview = await w.get<{
    lastSession: { id: string; summary: string } | null;
    nextSteps: string[];
    spoken: string;
  }>(`/projects/${projectId}/summary`);
  const listed = await w.get<SessionRead[]>(`/sessions?projectId=${projectId}`);
  const tab = await w.get<{ rows: { id: string; gist: string; endedWords: string | null }[] }>(
    `/projects/${projectId}/sessions`,
  );
  const page = await w.get<SessionRead>(`/sessions/${s.id}`);
  const log = await w.get<{ type: string; text: string }[]>(`/sessions/${s.id}/events`);
  const inbox = await w.get<{ messages: { projectId?: string | null; body: string }[] }>("/inbox");
  const r = {
    id: s.id,
    overview: overview.json,
    listed: (Array.isArray(listed.json) ? listed.json : []).find((r) => r.id === s.id),
    row: tab.json.rows.find((r) => r.id === s.id),
    page: page.json,
    log: log.json.map((l) => l.text).filter(Boolean),
    updates: inbox.json.messages.filter((m) => m.projectId === projectId).map((m) => m.body),
  };
  // What the session itself says (the project's own Next, computed when read, is the project's).
  const own = JSON.stringify([r.overview.lastSession, r.listed, r.row, r.page, r.log, r.updates]);
  return { ...r, own };
}

describe("w8h-start-tests, wave 8: the handover test's session keeps no continuation (W8f-left-44)", () => {
  it("the test turned on in Settings meets the limit at its scheduled run: every screen says it stopped and runs again next month, nothing waits, the reset starts nothing (the person's task stays ready), and a restart neither", async () => {
    // The day before its day the person turns the test on; the scheduler first sees it then.
    const clock = new SimulatedClock("2026-10-30T09:00:00Z");
    const calls: string[] = [];
    const w1 = await compose({ clock, calls });
    const { project, task } = await changelog(w1.rt);
    await turnOnHandover(w1, project.id);
    await w1.rt.scheduler.tick();
    expect(await sessionsOf(w1.rt, project.id)).toHaveLength(0);
    // 31 October, 10:00 in Zurich: its schedule fires at the tick; its session meets the limit.
    clock.set(Date.parse(START));
    await w1.rt.scheduler.tick();
    await handoverOver(w1, project.id);
    const [only] = await sessionsOf(w1.rt, project.id);
    expect(only?.agent_id).not.toBe(w1.rt.agent.id);
    expect(calls).toHaveLength(1);
    // The job ended the test: the seed is cancelled; the person's own task was never taken.
    const tasks = await w1.rt.store.task.forProject(project.id, {}, { limit: 50 });
    const seed = tasks.find((t) => t.title.startsWith("Handover check"));
    expect(seed?.status).toBe("cancelled");
    expect((await w1.rt.store.task.mustGet(task.id)).status).toBe("ready");
    expect(await w1.rt.continuations.waiting(project.id)).toBeNull();

    const said = async (w: World) => {
      const r = await handoverWords(w, project.id);
      // Its result: the Overview's Last session and Read aloud, the session lists and its page.
      expect(r.overview.lastSession?.id).toBe(r.id);
      expect(r.overview.lastSession?.summary.split("\n")[0]).toBe(HANDOVER_STOPPED);
      expect(r.overview.spoken).toContain(`Last session: ${HANDOVER_STOPPED}`);
      expect(r.listed?.summary?.split("\n")[0]).toBe(HANDOVER_STOPPED);
      expect(r.page.summary?.split("\n")[0]).toBe(HANDOVER_STOPPED);
      expect(r.page.handoff?.outcome?.credentialWait).toBe(HANDOVER_STOPPED);
      expect(r.row?.endedWords).toBe(HANDOVER_ENDED);
      expect(r.page.statusText).toBe(HANDOVER_ENDED);
      // Nothing of it goes on: no block offering to continue it.
      expect(r.page.waitBlock ?? null).toBeNull();
      // Its log: the seed's stop in the test's words, and its end; nothing it did not take.
      expect(r.log).toContain(HANDOVER_SEED_STOPPED);
      expect(
        r.log.some((l) => l.startsWith(`${HANDOVER_ENDED}:`)),
        r.log.join(" | "),
      ).toBe(true);
      // The Inbox's Update of the session says the same.
      expect(r.updates).toContain(`Limits: ${HANDOVER_STOPPED}`);
      // Never a promise the job does not keep, never the person's task it did not take.
      expect(r.own).not.toMatch(/next Start|goes on|Write the changelog/);
      // Read aloud's Next is the project's: never the seed its job cancelled.
      expect(r.overview.spoken).not.toMatch(/next Start|goes on/);
      expect(JSON.stringify(r.overview.nextSteps)).not.toContain("Handover check");
    };
    await said(w1);
    await atTheReset(w1);
    await atTheReset(w1, "2026-10-31T15:00:00Z");
    await nothingMore(w1.rt);
    expect(await sessionsOf(w1.rt, project.id)).toHaveLength(1);
    expect(calls).toHaveLength(1);
    expect((await w1.rt.store.task.mustGet(task.id)).status).toBe("ready");
    await w1.close();

    const w2 = await compose({ home: w1.home, clock, calls });
    expect(await w2.rt.continuations.waiting(project.id)).toBeNull();
    await said(w2);
    await atTheReset(w2, "2026-10-31T16:00:00Z");
    await nothingMore(w2.rt);
    expect(await sessionsOf(w2.rt, project.id)).toHaveLength(1);
    expect(calls).toHaveLength(1);
    expect((await w2.rt.store.task.mustGet(task.id)).status).toBe("ready");
  }, 90_000);

  it("`fr jobs handover --force` on a working subscription: its log and its result name only the seed it did, never the person's ready task (review NB2)", async () => {
    const calls: string[] = [];
    const w = await compose({ calls, limited: 0 });
    const { project, task } = await changelog(w.rt);
    await turnOnHandover(w, project.id);
    const lines: string[] = [];
    const program = new Command();
    program.exitOverride();
    registerJobsCli(program, { open: async () => w.rt, out: (l) => lines.push(l) });
    await program.parseAsync(["node", "fr", "jobs", "handover", "Limits", "--force"]);
    // w8h-words-redo (W8h-st5-handoverreport): the report in the person's words.
    expect(lines.join("\n")).toMatch(
      /^Handover test on Limits: a fresh agent with no memory tried "Handover check 2026-10-31: note the run in the runbook" in the session of 10:00\.\nIt made the change/,
    );
    await handoverOver(w, project.id);
    expect(calls).toHaveLength(1);
    const r = await handoverWords(w, project.id);
    const seed = (await w.rt.store.task.forProject(project.id, {}, { limit: 50 })).find((t) =>
      t.title.startsWith("Handover check"),
    );
    expect(["done", "in_review"]).toContain(seed?.status);
    // Its log and its result name the seed; the person's task, ready all along, is not its own.
    expect(r.log.join(" | ")).toContain(`"${seed?.title}"`);
    expect(r.own).not.toContain("Write the changelog");
    expect(r.overview.lastSession?.summary).toBe(
      `Did 1 task: "${seed?.title}".\nLess than CHF 0.01.`,
    );
    expect((await w.rt.store.task.mustGet(task.id)).status).toBe("ready");
  }, 90_000);
});

/**
 * w8h-start-tests, wave 8 (fix-up of the review): the handover test's stop for each way a Claude
 * credential stops it, as its result and its seed's log line say it (the siblings of the limit
 * case above): nothing waits and the test runs again next month, never "then it runs at your next
 * Start" or "save one in Settings; then ...".
 */
describe("w8h-start-tests, wave 8: the handover test's stop in words, for every credential stop", () => {
  const at = { nowMs: Date.parse(START), timezone: "Europe/Zurich", handover: true };
  const limit: CredentialWait = {
    reason: "limit",
    sourceId: "s",
    kind: "subscription",
    until: RESET,
  };
  it("its result: at a limit, at the share, at the key's monthly cap, refused, and left out by the policy", () => {
    expect(waitSentence(limit, at)).toBe(HANDOVER_STOPPED);
    expect(waitSentence({ ...limit, ask: true, stopKey: "k" }, at)).toBe(HANDOVER_STOPPED);
    expect(waitSentence({ ...limit, reason: "share" }, at)).toBe(
      "The handover test stopped at your subscription's share. Nothing waits; the test runs again next month.",
    );
    expect(waitSentence({ ...limit, reason: "key_month", kind: "api_key" }, at)).toBe(
      "The handover test stopped at your API key's monthly cap. Nothing waits; the test runs again next month.",
    );
    expect(waitSentence({ ...limit, reason: "refused", kind: "api_key", until: null }, at)).toBe(
      "The handover test stopped: Anthropic refused your API key. Nothing waits; the test runs again next month.",
    );
    expect(waitSentence({ ...limit, reason: "refused", until: null }, at)).toBe(
      "The handover test stopped: Anthropic refused your Claude sign-in. Nothing waits; the test runs again next month.",
    );
    expect(waitSentence({ ...limit, reason: "needs", stop: "limit" }, at)).toBe(HANDOVER_STOPPED);
    expect(waitSentence({ ...limit, reason: "needs", until: null }, at)).toBe(
      "The handover test stopped: only your Claude subscription can do it here. Nothing waits; the test runs again next month.",
    );
    expect(handoverStopSentence(limit)).toBe(HANDOVER_STOPPED);
  });
  it("its seed's log line and its end", () => {
    expect(
      stoppedRunSentence(
        { reason: "limit", kind: "subscription" },
        "Handover check",
        { wait: limit },
        at,
      ),
    ).toBe(HANDOVER_SEED_STOPPED);
    expect(
      stoppedRunSentence(
        { reason: "refused", kind: "api_key" },
        "Handover check",
        { wait: { ...limit, reason: "refused", kind: "api_key", until: null } },
        at,
      ),
    ).toBe(
      "Anthropic refused your API key. Nothing waits; the handover test runs again next month.",
    );
    // Another credential that takes over now is no stop of the test: the switch's words stay.
    expect(
      stoppedRunSentence(
        { reason: "limit", kind: "subscription" },
        "Handover check",
        { continuesOn: "api_key" },
        at,
      ),
    ).toBe(
      'Your Claude subscription reached its usage limit; "Handover check" continues on your API key now.',
    );
    expect(sessionStatusText("completed", HANDOVER_CLAUDE_STOP)).toBe(HANDOVER_ENDED);
  });
});

/**
 * w8h-words-redo, wave 8 (W8h-st5-handoverdocs, never cut; the session lead's decision of
 * 2026-12-02 16:45 UTC): a stop for a Claude credential is no stuck place. Before, when the
 * handover test's session stopped at the subscription's limit (or a refused key), its job still
 * recorded "the seeded task ended ready, not done: the change was not made" and filed a ready docs
 * task "Docs: where the handover agent got stuck (<date>)", which the person's next Start then ran
 * and paid for although the agent was not stuck: Claude was not available. Now the job files no
 * docs task for the stop and records the test as stopped at the limit (it runs again next month).
 * Driven where the person drives it (Settings turns the test on, the scheduler fires it, Start is
 * POST /sessions), read through the routes before and after a restart. The case with a real stuck
 * place, whose docs task is still filed, is in handover-job.test.ts ("w8h-words-redo, wave 8").
 */
describe("w8h-words-redo, wave 8: a Claude stop in the handover test is no stuck place (W8h-st5-handoverdocs)", () => {
  const isDocsTask = (title: string) =>
    title.startsWith("Docs: where the handover agent got stuck");

  it("the test meets the limit at its scheduled run: no docs task is filed, its report says it stopped at the limit and runs again next month, and the person's next Start pays for nothing it left, also after a restart", async () => {
    const clock = new SimulatedClock("2026-10-30T09:00:00Z");
    const calls: string[] = [];
    const w1 = await compose({ clock, calls });
    // A project with no other work: whatever the next Start runs, the test left it.
    const project = await w1.rt.store.project.insert({
      name: "Limits",
      goal: "Keep working",
      autonomy_level: 2,
    });
    await turnOnHandover(w1, project.id);
    await w1.rt.scheduler.tick();
    clock.set(Date.parse(START));
    await w1.rt.scheduler.tick();
    await handoverOver(w1, project.id);
    expect(calls).toHaveLength(1);

    const said = async (w: World) => {
      // The Tasks tab: the seed, cancelled; no docs task.
      const rows = await w.get<{ title: string; status: string }[]>(
        `/projects/${project.id}/tasks`,
      );
      expect(rows.json.filter((t) => isDocsTask(t.title))).toEqual([]);
      expect(rows.json.map((t) => t.status)).toEqual(["cancelled"]);
      // The report in the Inbox says it stopped at the limit and filed no docs task.
      const r = await handoverWords(w, project.id);
      const report = r.updates.find((b) => b.startsWith("Handover test "));
      expect(report, r.updates.join(" | ")).toBeDefined();
      // Exact text (W8h-st5-handoverreport): the session's time in the person's zone, the stop,
      // no stuck place; no id, path or raw state.
      expect(report?.split("\n")).toEqual([
        'Handover test on Limits: a fresh agent with no memory tried "Handover check 2026-10-31: note the run in the runbook" in the session of 10:00.',
        HANDOVER_STOPPED,
        "No stuck place before it stopped, so no docs task.",
      ]);
      // The report kept on disk records the stop, not a stuck place.
      const [kept] = w.rt.jobs.handover.reports(project.id);
      expect(kept).toMatchObject({ stuck: 0, docsTaskId: null });
    };
    await said(w1);

    // At the reset the person presses Start: nothing the test left is there to run or pay.
    const startAfterReset = async (w: World) => {
      const started = await w.post<{ result?: string }>("/sessions", {
        agentId: w.rt.agent.id,
        projectId: project.id,
        trigger: "manual",
        budgetUsdMicro: BUDGET,
      });
      await nothingMore(w.rt);
      const all = await sessionsOf(w.rt, project.id);
      const paid = all.filter((s) => s.agent_id === w.rt.agent.id && s.spent_usd_micro > 0);
      expect(paid, JSON.stringify(started.json)).toEqual([]);
      expect(calls).toHaveLength(1);
    };
    await atTheReset(w1);
    await startAfterReset(w1);
    await w1.close();

    const w2 = await compose({ home: w1.home, clock, calls });
    await said(w2);
    await atTheReset(w2, "2026-10-31T15:00:00Z");
    await startAfterReset(w2);
  }, 90_000);
});
