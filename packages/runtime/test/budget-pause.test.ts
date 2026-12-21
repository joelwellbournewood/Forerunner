import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { DEFAULT_CHF_PER_USD, formatChf, usdToChfMicro } from "@forerunner/billing";
import { appDirs, join, SimulatedClock } from "@forerunner/platform";
import {
  FakeProvider,
  messagesApiStandIn,
  standInFetch,
  textReply,
  toolReply,
} from "@forerunner/testenv";
import { MemoryVault } from "@forerunner/vault";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { cutOffNote, WRAP_UP_MARK, wrapUpText } from "../src/agent/loop.ts";
import { lastSessionBlock, workingNowBlock } from "../src/conversation/project-facts.ts";
import { composeRuntime, type DynamicCaps, type RuntimeApp } from "../src/daemon/compose.ts";
import { requestWords } from "../src/daemon/request-words.ts";
import { createDaemonApp } from "../src/daemon/server.ts";
import { type RunWrapUpLine, SessionBudget, wrapUpLineOf } from "../src/enforcement/budget.ts";
import { projectWorkspaceDir } from "../src/loop/docs.ts";
import type { ChatMessage, ModelRequest } from "../src/provider/types.ts";
import { wakeBudgetWaits } from "../src/session/budget-card.ts";
import {
  budgetLineWords,
  handoffOf,
  limitWords,
  parseHandoff,
  pauseSentence,
  replyCutWords,
  WRAP_UP_BRIEF_LINE,
  wrapUpSentWords,
} from "../src/session/budget-pause.ts";
import { SECRET_NAMES } from "../src/setup/wizard.ts";
import { removeHomes, settleSessions } from "./helpers.ts";
import { closingReply, submitReply } from "./loop-helpers.ts";
import { setMonthlyCapChf, storeMonthlyCapChf } from "./month-cap.ts";

/**
 * Budget-stop (ADR 0112, the owner's decision of 2026-11-02), through the composed runtime and
 * its routes: a task's run hears once that about a fifth of its budget is left; a run that then
 * ends with work under "Left to do:" is paused (no review, no failed try, its report and its
 * handoff kept, the Run row "paused"); one that ends with nothing left, or never heard it, is
 * reviewed; a tiny budget hears nothing and pauses at its budget with the save only; a stop at
 * the month's cap names the month; and a run cannot eat the share of the session kept for
 * reviews. Before, a run that reached its budget was cut off unwarned, its report replaced by
 * "The run failed: run budget would be exceeded", and any stop below the session's remainder
 * read as the task's own budget.
 *
 * Prices are the fake provider's: one token is one micro-USD.
 */
const REGISTRY = join(process.cwd(), "evals", "registry");
type Json = Record<string, unknown>;
const WRAP = WRAP_UP_MARK;

const textOf = (m: ChatMessage) =>
  typeof m.content === "string"
    ? m.content
    : m.content.map((b) => (b.type === "text" ? b.text : "")).join("\n");
const heardWrapUp = (req: ModelRequest) =>
  req.messages.some((m) => m.role === "user" && textOf(m).includes(WRAP));
const coderOn = (title: string) => (req: ModelRequest) =>
  (req.origin?.label ?? "").startsWith(`coder on ${title}`);

/** The coder on `title` works (a cheap tool call costing `perCall`) until it hears the wrap-up. */
function works(title: string, perCall: number, afterWrapUp: string) {
  return [
    textReply(afterWrapUp, {
      when: (r: ModelRequest) => coderOn(title)(r) && heardWrapUp(r),
      times: Number.POSITIVE_INFINITY,
      usage: { input_tokens: 1_000, output_tokens: 50 },
    }),
    toolReply("list_dir", { path: "." }, "Working on the next part.", {
      when: coderOn(title),
      times: Number.POSITIVE_INFINITY,
      usage: { input_tokens: perCall, output_tokens: 10 },
    }),
  ];
}

const LEFT =
  "Summary: wrote the first parts.\n\nWhere I stopped: the first two sections are written.\n\nLeft to do:\n- write the last section\n- check the links";
const NOTHING_LEFT =
  "Summary: wrote every section.\n\nWhere I stopped: all sections are written.\n\nLeft to do: nothing";

function provider(clock: SimulatedClock, calls: ModelRequest[]) {
  const fake = new FakeProvider({
    clock,
    latency: "none",
    onNoMatch: "echo",
    replies: [
      submitReply({}, { times: Number.POSITIVE_INFINITY }),
      closingReply(),
      ...works("Guide pages", 30_000, LEFT),
      ...works("Notes page", 30_000, NOTHING_LEFT),
      // Never told to wrap up: its first answer lists work left, and it is reviewed as usual.
      textReply("Wrote plan.html.\n\nLeft to do:\n- add a print style", {
        when: coderOn("Plan page"),
        times: Number.POSITIVE_INFINITY,
      }),
      ...works("Tiny page", 5_000, LEFT),
      ...works("Big report", 150_000, NOTHING_LEFT),
      ...works("Members list", 30_000, LEFT),
      // l4-money-pause (L4-money-103): a run under the month's cap hears its wrap-up inside it,
      // so these work until then (before: one call each, stopped by the cap a run before left).
      ...works("Members page", 10_000, LEFT),
      ...works("Members map", 10_000, LEFT),
      textReply("Wrote members-chart.html.\n\nLeft to do: nothing", {
        when: coderOn("Members chart"),
        times: Number.POSITIVE_INFINITY,
      }),
      // One cheap call that finishes: its review is what meets the project's budget.
      textReply("Wrote review-page.html.\n\nLeft to do: nothing", {
        when: coderOn("Review page"),
        times: Number.POSITIVE_INFINITY,
        usage: { input_tokens: 500, output_tokens: 20 },
      }),
    ],
  });
  const stream = fake.stream.bind(fake);
  fake.stream = (req) => {
    calls.push({ ...req, messages: structuredClone(req.messages) });
    return stream(req);
  };
  return fake;
}

async function compose(
  home: string,
  clock: SimulatedClock,
  fake: FakeProvider,
  env: Record<string, string> = {},
) {
  const dirs = appDirs({ env: { FORERUNNER_HOME: home } });
  const rt = await composeRuntime({
    env: { FORERUNNER_HOME: home, ...env },
    dirs,
    config: null,
    clock,
    stateUrl: `sqlite:${join(home, "state.sqlite")}`,
    vault: new MemoryVault(),
    provider: fake,
    registryDir: REGISTRY,
    identity: { humanName: "J", timezone: "Europe/Zurich", agentName: "Alice" },
    appVersion: "0.1.0-test",
    sandboxDetection: { engine: "none", reason: "test: no engine", checkedAt: clock.nowIso() },
  });
  const { app, token } = createDaemonApp(rt);
  const req = (path: string, init: RequestInit = {}) =>
    app.request(path, {
      ...init,
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
        ...(init.headers ?? {}),
      },
    });
  return { rt, req };
}

/** Polls in real time (at least 10 s); the error says what was seen last. */
async function waitFor<T>(
  probe: () => Promise<T | undefined>,
  what: () => Promise<string>,
  ms = 20_000,
): Promise<T> {
  const deadline = Date.now() + ms;
  for (;;) {
    const v = await probe();
    if (v !== undefined) return v;
    if (Date.now() > deadline) throw new Error(`timed out waiting: ${await what()}`);
    await new Promise((r) => setTimeout(r, 25));
  }
}

type Req = Awaited<ReturnType<typeof compose>>["req"];

/**
 * d1109-starts-engine (S-3, ADR 0118 amending 0112): a raised or reset limit makes the paused
 * task ready and starts nothing; the person's Start runs it. The tick before it asked for no
 * session (`before`: the project's sessions then).
 */
async function startAfterRaise(
  req: Req,
  rt: Awaited<ReturnType<typeof compose>>["rt"],
  projectId: string,
  before: number,
) {
  expect((await rt.store.session.forProject(projectId)).length).toBe(before);
  const res = await req("/sessions", {
    method: "POST",
    body: JSON.stringify({ agentId: rt.agent.id, projectId, trigger: "manual" }),
  });
  expect(res.status, await res.clone().text()).toBe(202);
}

/** A project with one task (what New task sends), a session on it, run to its end. */
async function runOne(
  req: Req,
  rt: RuntimeApp,
  title: string,
  opts: {
    budgetUsdMicro?: number;
    sessionBudgetUsdMicro?: number;
    /** The project's own budget (0: none), set before its task is added. */
    projectBudgetUsdMicro?: number;
    /** The project's name (default: the task's title and " project"). */
    projectName?: string;
  } = {},
) {
  const projectId = (
    (await (
      await req("/projects", {
        method: "POST",
        body: JSON.stringify({
          name: opts.projectName ?? `${title} project`,
          goal: "Pages for the club",
        }),
      })
    ).json()) as Json
  ).id as string;
  if (opts.projectBudgetUsdMicro)
    await rt.store.project.patch(projectId, { budget_usd_micro: opts.projectBudgetUsdMicro });
  const created = await req(`/projects/${projectId}/tasks`, {
    method: "POST",
    body: JSON.stringify({
      title,
      outcome: `${title.toLowerCase().replace(/\s+/g, "-")}.html exists`,
      acceptanceCriteria: ["the page exists"],
      priority: "high",
      status: "ready",
      dependsOn: [],
      budgetUsdMicro: opts.budgetUsdMicro ?? 0,
      specialist: "coder",
      riskTier: 1,
    }),
  });
  expect(created.status).toBe(201);
  const taskId = ((await created.json()) as Json).id as string;
  const started = await req("/sessions", {
    method: "POST",
    body: JSON.stringify({
      agentId: rt.agent.id,
      projectId,
      trigger: "manual",
      ...(opts.sessionBudgetUsdMicro ? { budgetUsdMicro: opts.sessionBudgetUsdMicro } : {}),
    }),
  });
  expect(started.status, await started.clone().text()).toBe(202);
  const sessionId = (((await started.json()) as Json).session as Json).id as string;
  const session = await waitFor(
    async () => {
      const s = (await (await req(`/sessions/${sessionId}`)).json()) as Json;
      return ["completed", "stopped", "failed", "killed"].includes(String(s.status))
        ? s
        : undefined;
    },
    async () =>
      `the session of "${title}" to end (${(await rt.store.task.mustGet(taskId)).status})`,
  );
  const view = ((await (await req(`/projects/${projectId}/tasks`)).json()) as Json[]).find(
    (t) => t.id === taskId,
  ) as Json;
  const events = (await (await req(`/sessions/${sessionId}/events`)).json()) as Json[];
  const runs = (await rt.store.run.forTask(taskId)).filter((r) => r.specialist !== "critic");
  return { projectId, taskId, sessionId, session, view, events, runs };
}

const lines = (events: Json[]) => events.map((e) => String(e.text ?? ""));

describe("a budget stop is a clean pause (budget-stop, ADR 0112)", () => {
  const clock = new SimulatedClock("2026-11-02T09:00:00Z");
  const home = mkdtempSync(join(tmpdir(), "fr-budget-pause-"));
  const calls: ModelRequest[] = [];
  const fake = provider(clock, calls);
  let rt: RuntimeApp;
  let req: Req;

  beforeAll(async () => {
    ({ rt, req } = await compose(home, clock, fake));
  }, 120_000);
  afterAll(async () => {
    if (rt) await settleSessions(rt);
    await rt?.close();
    removeHomes([home]);
  });

  const coderCalls = (title: string) => calls.filter(coderOn(title));
  const reviewOf = async (taskId: string) => rt.store.review.latestForTask(taskId);
  /** The session's own review (no task) and its findings' descriptions. */
  const sessionReviewOf = async (sessionId: string) =>
    (await rt.store.review.list({ session_id: sessionId } as never, { limit: 10 })).filter(
      (x) => x.task_id === null,
    );
  const sessionFindings = async (sessionId: string) => {
    const [review] = await sessionReviewOf(sessionId);
    return review ? (await rt.store.finding.forReview(review.id)).map((f) => f.description) : [];
  };

  it("a run at its line hears the wrap-up once; with work left it is paused: no review, no try, report and handoff kept", async () => {
    const r = await runOne(req, rt, "Guide pages", { budgetUsdMicro: 300_000 });
    // Exactly one request first carried the wrap-up: one text block after the tool results.
    const mine = coderCalls("Guide pages");
    const first = mine.findIndex(heardWrapUp);
    expect(first).toBeGreaterThan(0);
    const last = mine[first]?.messages.at(-1);
    const blocks = Array.isArray(last?.content) ? last.content : [];
    expect(blocks.map((b) => b.type)).toEqual(["tool_result", "text"]);
    // W15-16: worded when it is sent, with the share of the budget really used.
    expect(blocks.filter((b) => b.type === "text")).toEqual([
      {
        type: "text",
        text: expect.stringMatching(
          /^Wrap up now: this run has used \d+% of what it may spend, and its next step could take it past the share kept to finish\./,
        ),
      },
    ]);
    expect(mine.slice(0, first).some(heardWrapUp)).toBe(false);
    // Paused: the task waits on its card, no critic reviewed it, no try was counted.
    const task = await rt.store.task.mustGet(r.taskId);
    expect(task.status).toBe("needs_human");
    expect(task.attempt).toBe(0);
    expect(await reviewOf(r.taskId)).toBeUndefined();
    expect(calls.some((c) => (c.origin?.label ?? "").includes(r.taskId))).toBe(false);
    // L3-left-3 (d1109-oversize-pause): a run that heard the wrap-up paused before its budget ran
    // out, as its card says (before: "Paused at its budget").
    expect(r.view.display).toMatchObject({
      key: "answer",
      label: "Paused before its budget ran out",
      blocker: { kind: "card", cardKind: "budget" },
    });
    // The Run row says paused, keeps the report and the handoff (data only).
    expect(r.runs).toHaveLength(1);
    expect(r.runs[0]?.outcome).toBe("paused");
    // A pause is a lower bound of what the task costs: the estimates are not fed it.
    expect(rt.estimates.recentSamples().some((x) => x.taskId === r.taskId)).toBe(false);
    expect(JSON.stringify(r.runs[0]?.artifacts)).toContain("Left to do:");
    expect(handoffOf(r.runs[0]?.artifacts)).toEqual({
      stopped: "the first two sections are written.",
      leftToDo: ["write the last section", "check the links"],
      stoppedBy: "wrap_up",
    });
    // The session's log names the run's budget line, the wrap-up and the pause. d1116-budget-all
    // (BA-4): the run keeps room in its task's budget for its review and says so (before: 'This
    // run may spend CHF 0.24: before a step that could take it past CHF 0.19 ...').
    const said = lines(r.events);
    expect(
      said.some((l) =>
        // A01 (ADR 0008): the review's room, CHF 0.0375, in whole centimes toward zero (before,
        // half-up: CHF 0.04); the run's CHF 0.2025 reads CHF 0.20.
        /^This run may spend CHF 0\.20 \(CHF 0\.03 of the task's budget is kept for its review\): before a step that could take it past CHF [\d.]+ it is told to wrap up, keeping at least CHF [\d.]+ to finish\.$/.test(
          l,
        ),
      ),
      said.join(" | "),
    ).toBe(true);
    // Said by the line (review of budget-stop: "about a fifth ... is left (it spent CHF 0.02 of
    // CHF 0.04)" was not what was left, since the call that would pass the line brings it).
    expect(
      said.some((l) =>
        /^Told the coder to wrap up: it spent CHF [\d.]+ of CHF 0\.20, and its next step could take it past CHF 0\.16\.$/.test(
          l,
        ),
      ),
      said.join(" | "),
    ).toBe(true);
    expect(said.join(" | ")).not.toMatch(/a fifth of this task's budget is left/);
    expect(
      said.some((l) =>
        /^"Guide pages" paused before its budget of CHF 0\.24 ran out: it spent CHF [\d.]+ and listed 2 things left to do; CHF 0\.03 is kept for its review\.$/.test(
          l,
        ),
      ),
    ).toBe(true);
    // The session review counts a pause as a pause (the leftovers of wave 7, R-sessreview): never
    // "No planned task was done: 1 of 1 waits for the person" (its cost against the estimate is
    // still checked: this run's fake price overran it).
    expect((await sessionFindings(r.sessionId)).join(" | ")).not.toMatch(
      /No planned task was done|no task reached done/,
    );
  }, 60_000);

  it("a run that hears the wrap-up and ends with nothing left is reviewed", async () => {
    const r = await runOne(req, rt, "Notes page", { budgetUsdMicro: 300_000 });
    expect(coderCalls("Notes page").some(heardWrapUp)).toBe(true);
    expect((await rt.store.task.mustGet(r.taskId)).status).toBe("done");
    expect(await reviewOf(r.taskId)).toBeDefined();
    expect(r.runs[0]?.outcome).toBe("completed");
    // A finished task is a sample, as before.
    expect(rt.estimates.recentSamples().some((x) => x.taskId === r.taskId)).toBe(true);
  }, 60_000);

  it("a run never told to wrap up that lists work left is reviewed as usual", async () => {
    const r = await runOne(req, rt, "Plan page", { budgetUsdMicro: 300_000 });
    expect(coderCalls("Plan page").some(heardWrapUp)).toBe(false);
    expect((await rt.store.task.mustGet(r.taskId)).status).toBe("done");
    expect(await reviewOf(r.taskId)).toBeDefined();
  }, 60_000);

  it("a tiny budget hears no wrap-up and pauses at its budget with the save only", async () => {
    // CHF 0.01: two calls are more than the whole budget.
    const r = await runOne(req, rt, "Tiny page", { budgetUsdMicro: 12_500 });
    const mine = coderCalls("Tiny page");
    expect(mine.length).toBeGreaterThan(0);
    expect(mine.some(heardWrapUp)).toBe(false);
    for (const c of mine) expect(JSON.stringify(c.messages)).not.toContain(WRAP);
    const task = await rt.store.task.mustGet(r.taskId);
    expect(task.status).toBe("needs_human");
    expect(task.attempt).toBe(0);
    expect(await reviewOf(r.taskId)).toBeUndefined();
    expect(r.runs[0]?.outcome).toBe("budget_exceeded");
    expect(handoffOf(r.runs[0]?.artifacts)).toEqual({
      stopped: "",
      leftToDo: [],
      stoppedBy: "budget",
    });
    // The stop's words go beside the report, never "The run failed: run budget would be exceeded".
    const artifacts = JSON.stringify(r.runs[0]?.artifacts);
    expect(artifacts).toContain("The run stopped at a budget before its next step.");
    expect(artifacts).not.toContain("would be exceeded");
    expect(r.view.display).toMatchObject({ label: "Paused at its budget" });
    expect(
      lines(r.events).some((l) =>
        /too little to wrap up .*: it pauses at its budget and keeps its work\./.test(l),
      ),
    ).toBe(true);
    // A session whose only task paused at its budget is not sent back for changes (the leftovers
    // of wave 7, R-sessreview): before, "Session review: sent back for changes (grade 70, 2
    // findings)" with "No planned task was done: 1 of 1 waits for the person" and "spent ... and
    // no task reached done".
    const [review] = await sessionReviewOf(r.sessionId);
    expect(review?.verdict, JSON.stringify(await sessionFindings(r.sessionId))).not.toBe("revise");
    expect((await sessionFindings(r.sessionId)).join(" | ")).not.toMatch(
      /No planned task was done|no task reached done/,
    );
    expect(lines(r.events).join(" | ")).not.toMatch(/Session review: sent back/);
  }, 60_000);

  // Review of budget-stop: a budget below its first call's worst case (live check 3's CHF 0.02
  // on Sonnet) was refused before its line was said, so the session log had no budget line.
  it("a budget below its first step's cost says so (save only) and pauses before that step", async () => {
    const r = await runOne(req, rt, "Stub page", { budgetUsdMicro: 1_000 });
    expect(coderCalls("Stub page")).toHaveLength(0);
    expect(
      lines(r.events).some((l) =>
        /^This run may spend .*less than its first step may cost .*: it pauses at its budget before that step\.$/.test(
          l,
        ),
      ),
      lines(r.events).join(" | "),
    ).toBe(true);
    // W14-6 (polish-words): an amount above zero never reads "CHF 0.00" in the budget line.
    expect(lines(r.events).find((l) => /first step may cost/.test(l))).not.toMatch(/CHF 0\.00/);
    const task = await rt.store.task.mustGet(r.taskId);
    expect(task.status).toBe("needs_human");
    expect(task.attempt).toBe(0);
    expect(await reviewOf(r.taskId)).toBeUndefined();
    expect(r.view.display).toMatchObject({ label: "Paused at its budget" });
  }, 60_000);

  it("a run is capped at what is left of the session's work budget, so its review keeps the reserve", async () => {
    // A session of USD 2 and a task with no budget of its own (the coder's limit is USD 3): the
    // run may spend the session's work budget, USD 1.60 (CHF 1.28), not the whole USD 2. (The
    // Start dialog's check needs the work budget to hold the coder's estimate of USD 1.50.)
    const r = await runOne(req, rt, "Big report", { sessionBudgetUsdMicro: 2_000_000 });
    expect(
      lines(r.events).some((l) =>
        l.startsWith("This run may spend CHF 1.28: before a step that could take it past CHF "),
      ),
    ).toBe(true);
    // It heard the wrap-up inside the work budget, finished, and the critic reviewed it.
    expect(coderCalls("Big report").some(heardWrapUp)).toBe(true);
    expect((await rt.store.task.mustGet(r.taskId)).status).toBe("done");
    expect(await reviewOf(r.taskId)).toBeDefined();
    const spentByRun = r.runs[0]?.cost_usd_micro ?? 0;
    expect(spentByRun).toBeLessThanOrEqual(1_600_000);
  }, 60_000);

  it("a paused task stays paused across a restart: the card, the words and the Run row", async () => {
    const guide = (await rt.store.task.list({} as never, { limit: 100 })).find(
      (t) => t.title === "Guide pages",
    );
    expect(guide).toBeDefined();
    await rt.close();
    ({ rt, req } = await compose(home, clock, fake));
    await rt.syncApprovals();
    const view = (
      (await (await req(`/projects/${guide?.project_id}/tasks`)).json()) as Json[]
    ).find((t) => t.id === guide?.id) as Json;
    // L3-left-3: as its card says it (before: "Paused at its budget").
    expect(view.display).toMatchObject({ label: "Paused before its budget ran out" });
    const runs = (await rt.store.run.forTask(guide?.id ?? "")).filter(
      (x) => x.specialist !== "critic",
    );
    expect(runs.map((x) => x.outcome)).toEqual(["paused"]);
    expect(handoffOf(runs[0]?.artifacts)?.leftToDo).toEqual([
      "write the last section",
      "check the links",
    ]);
  }, 120_000);
});

describe("a stop at the month's cap names the month (budget-stop, ADR 0112)", () => {
  const clock = new SimulatedClock("2026-11-02T09:00:00Z");
  const home = mkdtempSync(join(tmpdir(), "fr-budget-month-"));
  const calls: ModelRequest[] = [];
  const fake = provider(clock, calls);
  let rt: RuntimeApp;
  let req: Req;

  beforeAll(async () => {
    ({ rt, req } = await compose(home, clock, fake));
    // A month's cap of CHF 0.10 (USD 0.125): the task's own budget is far above it.
    await setMonthlyCapChf(rt, 0.1);
  }, 120_000);
  afterAll(async () => {
    if (rt) await settleSessions(rt);
    await rt?.close();
    removeHomes([home]);
  });

  it("the run's sentence and the card name this month's cap, and the session stops there", async () => {
    const r = await runOne(req, rt, "Members list", { budgetUsdMicro: 2_000_000 });
    const said = lines(r.events);
    // Before: "stopped at its budget of CHF 1.60", and its card offered to raise that budget.
    // l4-money-pause (L4-money-103): what is left of the month's cap caps the run, so it hears
    // its wrap-up inside it (before: "stopped at this month's cap of CHF 0.10: it spent CHF
    // 0.09, and its next step would have gone over.", a hard stop). l4c-workstate: the run is
    // deterministic, so its one line is asserted exactly (L4-money-103 had made its review
    // clause optional).
    expect(
      said.filter((l) => l.startsWith('"Members list"')),
      said.join(" | "),
    ).toEqual([
      // A01 (ADR 0008): figures in whole centimes toward zero (before, half-up: "it spent CHF
      // 0.05 ...; CHF 0.04 is kept").
      '"Members list" paused before this month\'s cap of CHF 0.10 ran out: it spent CHF 0.04 and listed 2 things left to do; CHF 0.03 is kept for its review.',
    ]);
    const card = ((await (await req("/inbox")).json()) as { requests: Json[] }).requests.find(
      (q) => q.taskId === r.taskId && q.status === "open",
    );
    expect(card?.title).toBe('"Members list" paused before this month\'s cap ran out');
    // budget-resume: a bigger task budget does not help at the month's cap (the review of
    // budget-stop: Raise the budget started a session that stopped at once at the same cap):
    // the card offers no Continue, says where to change it and that the task goes on by itself.
    expect(((card?.choices ?? []) as Json[]).map((c) => c.label)).toEqual(["Cancel task"]);
    expect(card?.links).toEqual([
      {
        label: "Open Settings",
        to: "/settings",
        explain: "Raise it there; the task is ready again then.",
      },
    ]);
    expect(String(card?.body)).toMatch(
      /Ready again once you raise the monthly cap in Settings, or on 1 December; it runs at your next Start\.$/,
    );
    expect(r.view.display).toMatchObject({
      label: "Paused before this month's cap ran out",
      detail: "Ready again once that limit is raised or resets, for your next Start; or cancel it.",
    });
    expect(await rt.store.review.latestForTask(r.taskId)).toBeUndefined();
    // A clean pause, its work kept (before: "budget_exceeded", a hard stop).
    expect(r.runs[0]?.outcome).toBe("paused");
  }, 60_000);

  // Review of budget-stop: the run, the card and the task named the month, but the session it
  // ended said "Stopped: the budget is used" and "The session's budget is used." (at CHF 0.04 of
  // a CHF 5.00 session), the Inbox Update said the same, and the urgent notification advised
  // "Start a session with a larger budget to go on", which the month's cap refuses.
  it("the session it ends names this month's cap too: its status, its result, its log, the Update and the notification", async () => {
    const r = await runOne(req, rt, "Members page", { budgetUsdMicro: 2_000_000 });
    expect(r.session.status).toBe("stopped");
    expect(r.session.statusText).toBe("Ended before this month's cap ran out");
    const summary = String(r.session.summary);
    expect(summary).toContain("Ended before this month's cap of CHF 0.10 ran out.");
    expect(summary).not.toMatch(/session's budget|budget is used/);
    // Its card offers no Continue (the fixup's bench walk: the result said "continue or cancel
    // it in the Inbox"): it says how the task goes on.
    // l4-money-pause (L4-money-103): it paused inside the month's cap, at its wrap-up (CHF 0.05
    // was left of the cap: "This run may spend CHF 0.05, the rest of this month's cap: ..."; it
    // heard the wrap-up at CHF 0.04). l4c-workstate: the run is deterministic, so the summary
    // says this one sentence, exactly (L4-money-103 had accepted "paused at" too).
    // fixup-l4c-workstate (the review of l4c-workstate): its two lines disagreed ("paused before
    // ... ran out", then "Stopped at this month's cap"), design section 5 rule 4. w8-l4-leftovers
    // (L4i-left-28): the session's line now says it ended before the cap ran out, as the task's.
    expect(summary).toBe(
      "\"Members page\" paused before this month's cap of CHF 0.10 ran out: it is ready again once that limit is raised or resets, for your next Start.\nEnded before this month's cap of CHF 0.10 ran out. CHF 0.04.",
    );
    expect(summary).not.toContain("continue or cancel");
    const said = lines(r.events);
    // The session's end line (before: "Stopped: the budget is used: 1 needs you. CHF 0.04.").
    expect(
      said.some((l) => /^Ended before this month's cap ran out: /.test(l)),
      said.join(" | "),
    ).toBe(true);
    expect(said.join(" | ")).not.toMatch(/budget is used/);
    // The Inbox Update (the card says the task's decision; the Update says how the session ended).
    const updates = ((await (await req("/inbox")).json()) as { messages: Json[] }).messages
      .filter((m) => m.projectId === r.projectId)
      .map((m) => String(m.body));
    expect(updates.join(" | ")).toContain("Ended before this month's cap of CHF 0.10 ran out.");
    expect(updates.join(" | ")).not.toMatch(/budget is used/);
    // The urgent notification names the month and says what helps.
    const stop = await waitFor(
      async () =>
        (
          (await (await req("/notifications/recent?limit=200")).json()) as {
            notifications: Json[];
          }
        ).notifications.find((n) => n.kind === "budget_stop" && n.sessionId === r.sessionId),
      async () => "the session's budget_stop notification",
    );
    // fixup-w8-l4-leftovers (L4i-left-28): as the result says (before: "stopped at this month's
    // cap" while part of it was left).
    expect(String(stop.title)).toBe("Members page project: ended before this month's cap ran out");
    expect(String(stop.body)).toMatch(
      /^This month's cap is CHF 0\.10\. The session spent CHF [\d.]+\. .*Raise the monthly spending cap in Settings to go on\.$/,
    );
    expect(String(stop.body)).not.toMatch(/larger budget|session's budget/);
  }, 60_000);

  // R0-16 (U-116, spec I.5, ADR 0112 amended): the two runs above spent CHF 0.09 of the month's
  // CHF 0.10, past its 80% line, so a new task does not start there at all. Before, "Members map"
  // started at 90% of the cap, heard "This run may spend CHF 0.01, the rest of this month's cap:
  // too little to wrap up (two steps may cost CHF 0.01), so it pauses and keeps its work." and
  // paused at once; those words are kept in "an outer limit's start line is whole" below. The
  // budget-resume checks are unchanged, on the tasks the runs above paused at the month's cap.
  it("past the month's 80% line a new task does not start; once the month's cap has room again the paused tasks go on by themselves: their cards close and they are ready (budget-resume, U-116)", async () => {
    const r = await runOne(req, rt, "Members map", { budgetUsdMicro: 2_000_000 });
    // No run, no spend: the session ends at the line and says once which task did not start.
    expect(r.runs).toEqual([]);
    expect(r.session.status).toBe("completed");
    expect(r.session.statusText).toBe("Stopped at 80% of this month's cap");
    expect(String(r.session.summary)).toContain(
      "No new task started past 80% of this month's cap of CHF 0.10: raise it in Settings, or wait for next month.",
    );
    expect(lines(r.events)).toContain(
      '"Members map" did not start: no new task starts past 80% of this month\'s cap of CHF 0.10; raise it in Settings, or wait for next month.',
    );
    expect((await rt.store.task.mustGet(r.taskId)).status).toBe("ready");
    // Its row says it waits at the line, with where the cap is raised (before: "Ready").
    expect(r.view.display).toMatchObject({
      key: "cap",
      label: "Waits: this month's cap is past 80%",
      detail:
        "No new task starts past 80% of this month's cap of CHF 0.10: raise it in Settings, or wait for next month.",
      blocker: { kind: "limit", settings: "/settings" },
    });
    // The tasks the runs above paused at the month's cap, with their cards.
    const all = await rt.store.task.list({} as never, { limit: 100 });
    const paused = ["Members list", "Members page"].map((title) => {
      const t = all.find((x) => x.title === title);
      expect(t, title).toBeDefined();
      return t as NonNullable<typeof t>;
    });
    for (const t of paused) expect((await rt.store.task.mustGet(t.id)).status).toBe("needs_human");
    // As the daemon's own wake asks (compose.ts): the caps read again, not from the minute's
    // cache, so the session that goes on does not meet the old cap.
    const roomFor = async (projectId: string) => {
      (rt.caps as DynamicCaps).forget({ humanId: rt.human.id, projectId });
      return (
        (await rt.caps.check({ humanId: rt.human.id, projectId }, 1, { phase: "work" }))
          .decision === "allow"
      );
    };
    // This month's cap as Settings has it now (compose's own port reads the same row).
    const limitNow = async () =>
      (await rt.store.human.mustGet(rt.human.id)).monthly_cap_usd_micro || Number.POSITIVE_INFINITY;
    const wake = (room = roomFor) =>
      wakeBudgetWaits({
        store: rt.store,
        clock,
        humanId: rt.human.id,
        agentId: rt.agent.id,
        limitNow,
        roomFor: room,
      });
    // Still at the cap: nothing moves.
    expect(await wake()).toBe(0);
    // Room alone is not a change (the review of budget-resume: a pause under the 80% line woke
    // at every tick and paused again at once): the cap is what the card names, so it stays.
    expect(await wake(async () => true)).toBe(0);
    for (const t of paused) expect((await rt.store.task.mustGet(t.id)).status).toBe("needs_human");
    // The person raises the monthly cap in Settings.
    // W8i-chf-anchor: raised as the person raises it (budget.set month, CHF 120 at 0.80, where
    // the case once wrote USD 150 to the row). budget.set wakes the waits of the limit it raised
    // itself (its woken line), so the daemon's next wake finds nothing left to wake.
    await setMonthlyCapChf(rt, 120);
    // The tasks paused at the month's cap go on.
    expect(await wake()).toBe(0);
    const requests = ((await (await req("/inbox")).json()) as { requests: Json[] }).requests;
    for (const t of paused) {
      const task = await rt.store.task.mustGet(t.id);
      expect(task.status, t.title).toBe("ready");
      expect(task.reason).toBe("its limit has room again: it continues from where it stopped");
      const card = requests.find((q) => q.taskId === t.id);
      expect(card?.status).toBe("withdrawn");
      expect(card?.outcome).toBe(
        `"${t.title}" is ready again: its limit has room; it runs at your next Start.`,
      );
    }
    // The raised cap is far from its line: the task that waited there is plainly ready again.
    const mapRow = ((await (await req(`/projects/${r.projectId}/tasks`)).json()) as Json[]).find(
      (t) => t.id === r.taskId,
    );
    expect(mapRow?.display).toMatchObject({ key: "ready", label: "Ready" });
  }, 60_000);
});

/**
 * The review of budget-resume: a task paused at an outer limit (the project's budget, this
 * month's cap) went on by itself at the next scheduler tick whenever the pause left the spend
 * under the limit's 80% line (the refused call's worst case would have reached 100%), with
 * nothing changed: every tick started a session that paused again, withdrew the card and filed
 * it anew, with urgent notifications, until the person cancelled the task. It goes on only once
 * the limit really changed (raised in Settings, or a new month), as its card says.
 */
describe("a task paused at the project's budget goes on only once that budget changes (budget-resume)", () => {
  const clock = new SimulatedClock("2026-11-02T09:00:00Z");
  const home = mkdtempSync(join(tmpdir(), "fr-budget-wake-"));
  const calls: ModelRequest[] = [];
  const fake = provider(clock, calls);
  let rt: RuntimeApp;
  let req: Req;

  beforeAll(async () => {
    ({ rt, req } = await compose(home, clock, fake));
  }, 120_000);
  afterAll(async () => {
    if (rt) await settleSessions(rt);
    await rt?.close();
    removeHomes([home]);
  });

  const cardOf = async (taskId: string) =>
    ((await (await req("/inbox")).json()) as { requests: Json[] }).requests.filter(
      (q) => q.taskId === taskId,
    );

  it("below the 80% line with nothing changed, the scheduler's ticks start nothing and keep the card; raising the budget in Settings starts one session that finishes it", async () => {
    // A project's budget of USD 0.0075 (CHF 0.01): the run's first call alone would go over
    // it, so it pauses with the project's spend under the 80% line: room for any small call.
    const r = await runOne(req, rt, "Members chart", {
      budgetUsdMicro: 2_000_000,
      projectBudgetUsdMicro: 7_500,
    });
    // l4-money-pause (L4-money-111): its work is done and only its review waits (before:
    // "Paused at the project's budget").
    expect(r.view.display).toMatchObject({
      label: "Review waits for room in the project's budget",
    });
    expect(
      (await rt.caps.check({ humanId: rt.human.id, projectId: r.projectId }, 1, { phase: "work" }))
        .decision,
    ).toBe("allow");
    const before = await cardOf(r.taskId);
    expect(before.map((q) => q.status)).toEqual(["open"]);
    // l4-money-pause (L4-money-111): the work is done; only its review waits (before:
    // '"Members chart" paused at the project's budget of CHF 0.01').
    expect(before[0]?.title).toBe(
      '"Members chart" is done; its review waits for room in the project\'s budget',
    );
    const sessions = async () => (await rt.store.session.forProject(r.projectId)).length;
    expect(await sessions()).toBe(1);

    // Ticks with nothing changed (before: each one woke it, a session paused again at once).
    for (let i = 0; i < 3; i++) {
      await clock.advance(30_000);
      await rt.scheduler.tick();
    }
    expect((await rt.store.task.mustGet(r.taskId)).status).toBe("needs_human");
    expect((await cardOf(r.taskId)).map((q) => [q.status, q.id])).toEqual([
      ["open", before[0]?.id],
    ]);
    expect(await sessions()).toBe(1);

    // The person raises the project's budget in Settings (the same command its row sends).
    const set = await req("/commands/execute", {
      method: "POST",
      body: JSON.stringify({
        commands: [
          { name: "budget.set", params: { scope: "project", amountChf: 5, project: r.projectId } },
        ],
        wordsUsed: "Settings: Project budget to 5",
        source: "ui",
        projectId: r.projectId,
      }),
    });
    let result = (await set.json()) as Json;
    if (result.status === "pending")
      result = (await (
        await req(`/commands/${String(result.pendingId)}/confirm`, {
          method: "POST",
          body: JSON.stringify({ answer: "tap" }),
        })
      ).json()) as Json;
    expect(result.status, JSON.stringify(result)).toBe("done");
    // l4-starts-sessions (L4-money-204): the write wakes it, with no scheduler tick (before, up
    // to 30 s later the Start dialog still said it "needs your answer"); the confirm says so.
    expect(String(result.sentence)).toMatch(
      / 1 paused task is ready again: it runs at your next Start\. Undo\.$/,
    );

    // Its card closes and it is ready at once; d1109-starts-engine (S-3): no session starts
    // until the person's Start, which finishes it.
    const after = await cardOf(r.taskId);
    expect(after.map((q) => q.status)).toEqual(["withdrawn"]);
    expect(after[0]?.outcome).toBe(
      '"Members chart" is ready again: its limit has room; it runs at your next Start.',
    );
    expect((await rt.store.task.mustGet(r.taskId)).status).toBe("ready");
    expect(await sessions()).toBe(1);
    // The Start dialog's check right after the raise runs it (no "needs your answer").
    const check = (await (await req(`/projects/${r.projectId}/start-check`)).json()) as Json;
    expect(check.blocked, JSON.stringify(check)).toBeNull();
    expect((check.runnable as { title: string }[]).map((t) => t.title)).toEqual(["Members chart"]);
    await startAfterRaise(req, rt, r.projectId, 1);
    const done = await waitFor(
      async () => {
        const t = await rt.store.task.mustGet(r.taskId);
        return t.status === "done" ? t : undefined;
      },
      async () =>
        `"Members chart" to be done (${(await rt.store.task.mustGet(r.taskId)).status}, ${await sessions()} sessions)`,
    );
    expect(done.status).toBe("done");
    expect(await sessions()).toBe(2);
    // No further card: the session that went on did not pause again.
    expect((await cardOf(r.taskId)).map((q) => q.status)).toEqual(["withdrawn"]);
    // Nothing is left running for the next test.
    await waitFor(
      async () =>
        (await rt.store.session.forProject(r.projectId)).every((s) =>
          ["completed", "stopped", "failed", "killed"].includes(s.status),
        )
          ? true
          : undefined,
      async () => "the project's sessions to end",
    );
  }, 120_000);

  it("a task paused at this month's cap goes on in the new month by itself, never on room alone", async () => {
    // This month's cap just above what the month spent: the run's first call would go over it.
    const spent = (await rt.caps.check({ humanId: rt.human.id }, 0, { phase: "work" }))
      .spentUsdMicro as number;
    // W8i-chf-anchor: the cap is its CHF, at 0.80. A01 (W8j-lce-budgetround): CHF 0.004 above
    // the month's spend is no whole centime, so the route refuses it; it is a cap stored before
    // that rule, written as budget.set writes it.
    await storeMonthlyCapChf(rt, Math.round((spent + 5_000) * 0.8));
    try {
      const r = await runOne(req, rt, "Members table", { budgetUsdMicro: 2_000_000 });
      // fixup-w8-l4-leftovers (L4i-left-28): CHF 0.004 of the cap is left; it paused before the
      // cap ran out (before: "Paused at this month's cap").
      expect(r.view.display).toMatchObject({ label: "Paused before this month's cap ran out" });
      const [card] = await cardOf(r.taskId);
      expect(card?.status).toBe("open");
      const wake = (now: string) =>
        wakeBudgetWaits({
          store: rt.store,
          // Only the wake reads this clock: the runtime's own stays in November.
          clock: new SimulatedClock(now),
          humanId: rt.human.id,
          agentId: rt.agent.id,
          limitNow: async () =>
            (await rt.store.human.mustGet(rt.human.id)).monthly_cap_usd_micro ||
            Number.POSITIVE_INFINITY,
          // Room is there (a new month's spend starts at nothing): only the month decides.
          roomFor: async () => true,
        });
      // Later this month, with room and the cap unchanged: it stays paused.
      expect(await wake("2026-11-30T23:59:00.000Z")).toBe(0);
      expect((await rt.store.task.mustGet(r.taskId)).status).toBe("needs_human");
      // A card whose reset date is not after it was filed (one filed without the time says
      // 1 February 1970) still waits for the month after it was filed, never wakes at once.
      const row = await rt.store.humanRequest.mustGet(String(card?.id));
      await rt.store.humanRequest.patch(row.id, {
        change_card: { ...(row.change_card ?? {}), resets_at: "1970-02-01T00:00:00.000Z" },
      });
      expect(await wake("2026-11-30T23:59:00.000Z")).toBe(0);
      // On 1 December, as its card says, it goes on.
      expect(await wake("2026-12-01T00:00:00.000Z")).toBe(1);
      expect((await rt.store.task.mustGet(r.taskId)).status).toBe("ready");
      expect((await cardOf(r.taskId)).map((q) => [q.status, q.outcome])).toEqual([
        [
          "withdrawn",
          '"Members table" is ready again: its limit has room; it runs at your next Start.',
        ],
      ]);
      // It is left ready, with no session asked for: nothing runs on for the next test.
      await rt.store.task.transition(
        r.taskId,
        (await rt.store.task.mustGet(r.taskId)).version,
        "cancelled",
        "test done",
        { agentId: rt.agent.id },
      );
    } finally {
      await rt.store.human.patch(rt.human.id, { monthly_cap_usd_micro: 0 });
    }
  }, 120_000);
});

/**
 * The leftovers of wave 7 (R-criticbudget, ADR 0112 point 6): a task whose run fit the project's
 * budget but whose review did not. Before, the critic made the refused review an "escalate"
 * verdict ("Critic review did not complete (budget_exceeded)"): the retry ladder ran the coder
 * again three more times, each review refused the same way, and filed '"Review page" failed 4
 * times' with Try again / Mark done anyway / Cancel task. A review a limit refused is no verdict
 * and no failed try: the task pauses at the project's budget with that limit's one card, and
 * goes on once the person raises the budget, where the critic reviews it once.
 */
describe("a review refused at the project's budget pauses the task (leftovers of wave 7)", () => {
  const clock = new SimulatedClock("2026-11-02T09:00:00Z");
  const home = mkdtempSync(join(tmpdir(), "fr-budget-review-"));
  const calls: ModelRequest[] = [];
  const fake = provider(clock, calls);
  let rt: RuntimeApp;
  let req: Req;

  beforeAll(async () => {
    ({ rt, req } = await compose(home, clock, fake));
  }, 120_000);
  afterAll(async () => {
    if (rt) await settleSessions(rt);
    await rt?.close();
    removeHomes([home]);
  });

  const cardsOf = async (taskId: string) =>
    ((await (await req("/inbox")).json()) as { requests: Json[] }).requests.filter(
      (q) => q.taskId === taskId,
    );

  it("no verdict and no failed try: paused at the project's budget with one card; raising the budget reviews it once", async () => {
    // A project's budget of USD 0.01 (CHF 0.008): the coder's one call fits, the critic's first
    // call's worst case does not.
    const r = await runOne(req, rt, "Review page", {
      budgetUsdMicro: 2_000_000,
      projectBudgetUsdMicro: 10_000,
    });
    const task = await rt.store.task.mustGet(r.taskId);
    expect(task.status).toBe("needs_human");
    expect(task.attempt).toBe(0);
    // l4-money-pause (L4-money-111): the review waits (before: "Paused at the project's budget").
    expect(r.view.display).toMatchObject({
      label: "Review waits for room in the project's budget",
      blocker: { kind: "card", cardKind: "budget" },
    });
    // The coder ran once; the critic's run was refused before its verdict: no review, no
    // finding, no retry. w8-start-money (W8b-left-44): the review is sized to what is left of the
    // project's budget, as under a task's own budget (L4-money-303): what is left is below its
    // smallest first call, so it is not started and writes no critic Run row (before: a Run row
    // refused at its first call's worst case, "budget_exceeded").
    expect(r.runs.map((x) => x.outcome)).toEqual(["completed"]);
    const reviews = (await rt.store.run.forTask(r.taskId)).filter((x) => x.specialist === "critic");
    expect(reviews.map((x) => x.outcome)).toEqual([]);
    expect(await rt.store.review.latestForTask(r.taskId)).toBeUndefined();
    expect(await rt.store.finding.openFor(r.taskId)).toEqual([]);
    // One card, the project's budget's: Cancel task and Open Settings; no "failed 4 times".
    const cards = await cardsOf(r.taskId);
    expect(cards.map((q) => [q.title, q.status])).toEqual([
      // L4-money-111 (before: '"Review page" paused at the project's budget of CHF 0.01').
      ['"Review page" is done; its review waits for room in the project\'s budget', "open"],
    ]);
    // leftovers7-tailrun, wave 13 (TR-14): the coder finished; only the review waits. Before:
    // "It stopped before it could say where it stood; its work so far is kept."
    expect(String(cards[0]?.body)).toMatch(
      /^The work is done; its review waits for room in the budget\./,
    );
    expect(String(cards[0]?.body)).not.toContain("It stopped before it could say where it stood");
    expect(((cards[0]?.choices ?? []) as Json[]).map((c) => c.label)).toEqual(["Cancel task"]);
    expect(((cards[0]?.links ?? []) as Json[]).map((l) => l.label)).toEqual(["Open Settings"]);
    // The session log says the review paused, never that the critic sent it back.
    const said = lines(r.events);
    expect(said, said.join(" | ")).toContain(
      // A01 (ADR 0008): CHF 0.008 holds no whole centime (before, half-up: "of CHF 0.01").
      '"Review page" is done; its review waits for room in the project\'s budget of less than CHF 0.01.',
    );
    expect(said.join(" | ")).not.toMatch(
      /sent "Review page" back|failed \d times|did not complete/,
    );
    // The project's budget ended the session there (ADR 0112 point 6).
    expect(r.session.status).toBe("stopped");
    expect(r.session.statusText).toBe("Ended before the project's budget ran out");

    // The person raises the project's budget in Settings: the next tick goes on with it, and the
    // critic reviews it once.
    const set = await req("/commands/execute", {
      method: "POST",
      body: JSON.stringify({
        commands: [
          { name: "budget.set", params: { scope: "project", amountChf: 5, project: r.projectId } },
        ],
        wordsUsed: "Settings: Project budget to 5",
        source: "ui",
        projectId: r.projectId,
      }),
    });
    let result = (await set.json()) as Json;
    if (result.status === "pending")
      result = (await (
        await req(`/commands/${String(result.pendingId)}/confirm`, {
          method: "POST",
          body: JSON.stringify({ answer: "tap" }),
        })
      ).json()) as Json;
    expect(result.status, JSON.stringify(result)).toBe("done");
    const before = (await rt.store.session.forProject(r.projectId)).length;
    await rt.scheduler.tick();
    await startAfterRaise(req, rt, r.projectId, before);
    const sessions = async () => rt.store.session.forProject(r.projectId);
    await waitFor(
      async () => {
        const t = await rt.store.task.mustGet(r.taskId);
        const all = await sessions();
        return t.status === "done" &&
          all.every((s) => ["completed", "stopped", "failed", "killed"].includes(s.status))
          ? true
          : undefined;
      },
      async () =>
        `"Review page" to be done and its sessions to end (${(await rt.store.task.mustGet(r.taskId)).status}, ${(await sessions()).map((s) => s.status).join(", ")})`,
    );
    expect((await sessions()).length).toBe(2);
    const after = (await rt.store.run.forTask(r.taskId)).filter((x) => x.specialist === "critic");
    // w8-start-money (W8b-left-44): the review that waited was never started (no Run row), so the
    // raise reviews it once: one completed critic Run row (before: the refused one beside it).
    expect(after.map((x) => x.outcome)).toEqual(["completed"]);
    expect((await rt.store.review.latestForTask(r.taskId))?.verdict).toBe("accept");
    expect((await rt.store.task.mustGet(r.taskId)).attempt).toBe(0);
    expect((await cardsOf(r.taskId)).map((q) => q.status)).toEqual(["withdrawn"]);
  }, 120_000);
});

/**
 * w15-run, wave 15 (W15-13, live check 2's RUN-1): through the composed runtime on an API key (the
 * Messages API stand-in, so the runtime prices Sonnet 5.5 as it does live), a CHF 0.20 coder task
 * whose four files need more than the usual 4,096-token cap. Before, the write call kept the flat
 * write room of a tenth of the budget (the 4,096 floor), the reply was cut, every write in it was
 * thrown away, and the retry at 16,384 tokens passed the run's line: the coder heard "about a
 * fifth of this task's budget is left" after spending CHF 0.05, wrote nothing and paused.
 */
describe("w15-run, wave 15: a coder's multi-file write is paid from below its line and the task is done (W15-13)", () => {
  const KEY = ["sk-ant-api03-", "w15-run-", "7".repeat(40)].join(""); // not-a-secret
  const TITLE = "Write the Swiss pairing tool with tests";
  const FILES = ["src/elo.js", "src/swiss.js", "test/elo.test.js", "test/swiss.test.js"];
  const clock = new SimulatedClock("2026-11-09T09:00:00Z");
  const home = mkdtempSync(join(tmpdir(), "fr-w15-run-write-"));
  const isCoder = (r: ModelRequest) =>
    (r.system ?? "").includes("You are the coder specialist") &&
    JSON.stringify(r.messages).includes(TITLE);
  const heard = (r: ModelRequest) => JSON.stringify(r.messages).includes(WRAP_UP_MARK);
  const writes = FILES.map((path) => ({
    name: "write_file",
    // Valid JavaScript (each line a comment): the review runs the two test files with node
    // --test (l3-handoff-checks, L3-research-4); the same length as the "export const x = 1;"
    // lines before, which declared x twenty times, so the budget math is unchanged.
    input: { path, content: `// ${path}\n${"// one line of code\n".repeat(20)}` },
  }));
  const model = new FakeProvider({
    clock,
    latency: "none",
    onNoMatch: "echo",
    replies: [
      submitReply({}, { times: Number.POSITIVE_INFINITY }),
      closingReply(),
      // What the live model did once told to wrap up: start nothing new, list the files left.
      textReply(
        "Read the project.\n\nWhere I stopped: nothing is written yet.\n\nLeft to do:\n- write src/elo.js\n- write src/swiss.js\n- write the tests",
        { when: (r: ModelRequest) => isCoder(r) && heard(r), times: Number.POSITIVE_INFINITY },
      ),
      toolReply("list_dir", { path: "." }, "Looking at the project first.", {
        when: (r: ModelRequest) =>
          isCoder(r) && !JSON.stringify(r.messages).includes("tool_result"),
      }),
      // The four files need about 6,000 output tokens: below that the reply is cut in the fourth.
      {
        when: (r: ModelRequest) => isCoder(r) && r.max_tokens < 6_000,
        reply: { toolCalls: writes, stopReason: "max_tokens", usage: { output_tokens: 4_096 } },
        times: Number.POSITIVE_INFINITY,
      },
      {
        when: (r: ModelRequest) => isCoder(r) && !JSON.stringify(r.messages).includes("wrote "),
        reply: { toolCalls: writes, usage: { output_tokens: 6_000 } },
        times: Number.POSITIVE_INFINITY,
      },
      textReply(
        "Wrote the pairing tool and its tests.\n\nWhere I stopped: every file is written.\n\nLeft to do: nothing",
        { when: isCoder, times: Number.POSITIVE_INFINITY },
      ),
    ],
  });
  const seen: ModelRequest[] = [];
  const stream = model.stream.bind(model);
  model.stream = (r) => {
    seen.push({ ...r, messages: structuredClone(r.messages) });
    return stream(r);
  };
  const standIn = messagesApiStandIn({ model, clock });
  let rt: RuntimeApp;
  let req: Req;

  beforeAll(async () => {
    const dirs = appDirs({ env: { FORERUNNER_HOME: home } });
    rt = await composeRuntime({
      env: { FORERUNNER_HOME: home },
      dirs,
      config: null,
      clock,
      stateUrl: `sqlite:${join(home, "state.sqlite")}`,
      vault: new MemoryVault({ [SECRET_NAMES.anthropic]: KEY }),
      fetchImpl: standInFetch(standIn, {
        fallback: async () => new Response("not here", { status: 404 }),
      }),
      registryDir: REGISTRY,
      identity: { humanName: "J", timezone: "Europe/Zurich", agentName: "Alice" },
      appVersion: "0.1.0-test",
      sandboxDetection: { engine: "none", reason: "test: no engine", checkedAt: clock.nowIso() },
      startServices: false,
    });
    const { app, token } = createDaemonApp(rt);
    req = (path: string, init: RequestInit = {}) =>
      app.request(path, {
        ...init,
        headers: {
          authorization: `Bearer ${token}`,
          "content-type": "application/json",
          ...(init.headers ?? {}),
        },
      });
  }, 120_000);
  afterAll(async () => {
    if (rt) await settleSessions(rt);
    await rt?.close();
    removeHomes([home]);
  });

  it("CHF 0.20: the four files are written in one call, no wrap-up comes before them, and the task is reviewed and done", async () => {
    const r = await runOne(req, rt, TITLE, { budgetUsdMicro: 250_000 });
    const coder = seen.filter(isCoder);
    // The write call asked enough for the four files; no request carried the wrap-up.
    expect(coder.length).toBeGreaterThanOrEqual(3);
    expect(coder[1]?.max_tokens).toBeGreaterThanOrEqual(6_000);
    expect(coder.some((b) => JSON.stringify(b.messages).includes(WRAP_UP_MARK))).toBe(false);
    // Done and reviewed, its files written; never "paused before its budget".
    const task = await rt.store.task.mustGet(r.taskId);
    expect(task.status, lines(r.events).join(" | ")).toBe("done");
    expect(await rt.store.review.latestForTask(r.taskId)).toBeDefined();
    expect(r.runs.map((x) => x.outcome)).toEqual(["completed"]);
    expect(lines(r.events).join(" | ")).not.toMatch(
      /paused before its budget|Told the coder to wrap up/,
    );
    // The drawer lists the four files the run wrote.
    const detail = JSON.stringify(await (await req(`/tasks/${r.taskId}`)).json());
    for (const f of FILES) expect(detail).toContain(f);
  }, 120_000);
});

/**
 * w15-run, wave 15 (W15-14, live check 2's F4): a run that heard the wrap-up and listed only
 * "Nothing for the acceptance criteria." and an optional extra was paused at its budget with its
 * work done and no review: `parseHandoff` counted both lines as work left. The live report (the
 * researcher's task.finished of session 01a1be9f, word for word) is the fixture.
 */
const LIVE_F4_REPORT = [
  'I wrote `popover-hint.md` with three MDN pages that mention `popover="hint"`. Each has its link and one sentence on what it says. I did not run any build, lint or test command.',
  "",
  "**How I found them:** I used MDN's own search endpoint, `https://developer.mozilla.org/api/v1/search?q=popover%20hint&locale=en-US`. I had no separate web_search tool. I then opened each listed page with web_fetch.",
  "",
  "**`answer.md` left unchanged:** It already holds the finished report for a different task, the MDN CSS 2026 one. Overwriting it would have destroyed that result, so I put the evidence in this message instead. `popover-hint.md` is the deliverable the brief names.",
  "",
  "Where I stopped: `popover-hint.md` is written and complete with three opened and cited pages. Nothing is half-done.",
  "",
  "Left to do:",
  "- Nothing for the acceptance criteria.",
  "- Optionally, add a `popover-hint` section to a fresh `answer.md` once the existing one is archived or moved.",
  "",
  "Lesson: When the task directory's `answer.md` belongs to an earlier task, don't overwrite it. Put the report in the final message and say so.",
].join("\n");

describe("w15-run, wave 15: 'Left to do' counts only what the criteria still need (W15-14)", () => {
  it("the live report: nothing left, the optional extra kept apart as a note", () => {
    const h = parseHandoff(LIVE_F4_REPORT);
    expect(h.leftToDo).toEqual([]);
    expect(h.optional).toEqual([
      "Optionally, add a `popover-hint` section to a fresh `answer.md` once the existing one is archived or moved.",
    ]);
    expect(h.stopped).toBe(
      "`popover-hint.md` is written and complete with three opened and cited pages. Nothing is half-done.",
    );
  });

  it("nothing with what it is about is nothing; work stays work, also when it starts with 'none' or 'nothing'", () => {
    const left = (lines: string[]) =>
      parseHandoff(["Where I stopped: here.", "", "Left to do:", ...lines].join("\n"));
    expect(left(["- None required by the criteria."]).leftToDo).toEqual([]);
    expect(left(["- Nothing left for the criteria"]).leftToDo).toEqual([]);
    expect(left(["- Nothing: all criteria are met."]).leftToDo).toEqual([]);
    expect(parseHandoff("Left to do: nothing for this task.").leftToDo).toEqual([]);
    expect(left(["- Nothing works yet: fix the build"]).leftToDo).toEqual([
      "Nothing works yet: fix the build",
    ]);
    expect(left(["- None of the tests pass"]).leftToDo).toEqual(["None of the tests pass"]);
    expect(left(["- write the last section", "- (optional) add a print style"])).toMatchObject({
      leftToDo: ["write the last section"],
      optional: ["(optional) add a print style"],
    });
    expect(left(["- Nice to have: a dark theme", "- check the links"])).toMatchObject({
      leftToDo: ["check the links"],
      optional: ["Nice to have: a dark theme"],
    });
  });

  it("a 'nothing' that goes on to name work, and a hedged item, stay work left (review of W15-14)", () => {
    const left = (lines: string[]) =>
      parseHandoff(["Where I stopped: here.", "", "Left to do:", ...lines].join("\n"));
    // Before: 'complete' inside 'incomplete' and 'task' with anything after it read as nothing.
    for (const line of [
      "Nothing - but the README is incomplete",
      "Nothing in the task works yet",
      "Nothing: the criteria are not met yet",
      "Nothing for the criteria, except the tests still fail",
      "None for the task; the parser is missing",
    ])
      expect(left([`- ${line}`]).leftToDo, line).toEqual([line]);
    // Before: filed as optional extras.
    for (const line of [
      "Perhaps the most important: finish the parser",
      "Maybe fix the failing build",
    ])
      expect(left([`- ${line}`]), line).toEqual({ stopped: "here.", leftToDo: [line] });
    // What reads as nothing still does.
    for (const line of [
      "Nothing for the task's acceptance criteria.",
      "Nothing within the scope of the brief",
      "Nothing left: the task is complete.",
      "None; every criterion is met",
    ])
      expect(left([`- ${line}`]).leftToDo, line).toEqual([]);
  });

  it("the wrap-up the model hears and the brief's line ask for what the criteria still need, or nothing", () => {
    // d1109-oversize-pause (OP-1): "as a list with the next step first" (before: "as a list").
    expect(wrapUpText(10_000, 100_000)).toContain(
      "Left to do: (only what the task's criteria still need, as a list with the next step first, or only the word nothing when they need nothing more; no optional extras).",
    );
    expect(WRAP_UP_BRIEF_LINE).toContain(
      "'Left to do:' (only what the task's criteria still need, as a list with the next step first, or only the word 'nothing' when they need nothing more; no optional extras)",
    );
  });

  describe("through the composed runtime", () => {
    const clock = new SimulatedClock("2026-11-09T09:00:00Z");
    const home = mkdtempSync(join(tmpdir(), "fr-w15-run-left-"));
    const calls: ModelRequest[] = [];
    const fake = new FakeProvider({
      clock,
      latency: "none",
      onNoMatch: "echo",
      replies: [
        submitReply({}, { times: Number.POSITIVE_INFINITY }),
        closingReply(),
        ...works("Popover notes", 30_000, LIVE_F4_REPORT),
      ],
    });
    const stream = fake.stream.bind(fake);
    fake.stream = (r) => {
      calls.push({ ...r, messages: structuredClone(r.messages) });
      return stream(r);
    };
    let rt: RuntimeApp;
    let req: Req;
    beforeAll(async () => {
      ({ rt, req } = await compose(home, clock, fake));
    }, 120_000);
    afterAll(async () => {
      if (rt) await settleSessions(rt);
      await rt?.close();
      removeHomes([home]);
    });

    it("a run that hears the wrap-up and lists only 'Nothing for the acceptance criteria.' and an optional extra is reviewed and done, with no budget card", async () => {
      const r = await runOne(req, rt, "Popover notes", { budgetUsdMicro: 300_000 });
      const mine = calls.filter(coderOn("Popover notes"));
      const told = mine.find(heardWrapUp);
      expect(told).toBeDefined();
      // The request the model received asked for what the criteria still need, or nothing
      // (d1109-oversize-pause, OP-1: "as a list with the next step first").
      expect(JSON.stringify(told?.messages.at(-1))).toContain(
        "only what the task's criteria still need, as a list with the next step first, or only the word nothing when they need nothing more; no optional extras",
      );
      // Reviewed and done; never paused at its budget.
      const task = await rt.store.task.mustGet(r.taskId);
      expect(task.status).toBe("done");
      expect(await rt.store.review.latestForTask(r.taskId)).toBeDefined();
      expect(r.runs.map((x) => x.outcome)).toEqual(["completed"]);
      expect(lines(r.events).join(" | ")).not.toMatch(/paused before its budget/);
      const cards = ((await (await req("/inbox")).json()) as { requests: Json[] }).requests.filter(
        (q) => q.taskId === r.taskId,
      );
      expect(cards).toEqual([]);
    }, 60_000);
  });
});

/**
 * w15-run, wave 15 (W15-16, live check 2's F4 and RUN-1): the wrap-up's words were not true. The
 * log said "at CHF 0.07 it is told to wrap up" and the run was told at CHF 0.02 (the wrap-up comes
 * before the step whose worst case could pass the line); the model heard "About a fifth of this
 * task's budget is left" with 87% left; and an amount under a centime read "CHF 0.00".
 */
describe("w15-run, wave 15: the wrap-up's words say what is true (W15-16)", () => {
  const line = {
    capUsdMicro: 187_500,
    reserveUsdMicro: 100_000,
    lineUsdMicro: 87_500,
    firstCallUsdMicro: 50_000,
    saveOnly: false,
  };
  const chf = (usdMicro: number) => `CHF ${((usdMicro * 0.8) / 1_000_000).toFixed(2)}`;

  it("the start line names the real trigger, and the told line agrees with it", () => {
    expect(budgetLineWords(line, chf)).toBe(
      "This run may spend CHF 0.15: before a step that could take it past CHF 0.07 it is told to wrap up, keeping at least CHF 0.08 to finish.",
    );
    expect(wrapUpSentWords("researcher", 29_045, 187_500, line, chf)).toBe(
      "Told the researcher to wrap up: it spent CHF 0.02 of CHF 0.15, and its next step could take it past CHF 0.07.",
    );
  });

  // The share is of the run's cap, which on a continued run is what is left of the task's
  // budget: "this run ... of what it may spend" is true on every run (review of W15-16).
  it("the model hears the share it really used, not 'about a fifth is left'", () => {
    // d1109-oversize-pause (OP-1): what a good wrap-up leaves (before: "Start nothing new, leave
    // the files working, and end your report with Where I stopped: and Left to do: (...)").
    expect(wrapUpText(29_045, 187_500)).toBe(
      "Wrap up now: this run has used 15% of what it may spend, and its next step could take it past the share kept to finish. Finish the step you are on and start nothing new. Leave the files so the work can go on: what you changed builds and runs, and a change you cannot finish in a step or two is undone or kept out of use. End your report with Where I stopped: (what is done, anything half done with its file, and any caveat or what you did not cover) and Left to do: (only what the task's criteria still need, as a list with the next step first, or only the word nothing when they need nothing more; no optional extras).",
    );
    expect(wrapUpText(1_000, 300_000)).toMatch(
      /^Wrap up now: this run has used under 1% of what it may spend,/,
    );
    expect(wrapUpText(29_045, 187_500)).not.toMatch(/a fifth/);
  });

  it("amounts under a centime read 'less than CHF 0.01', never 'CHF 0.00'", () => {
    expect(limitWords("task_budget", 4_000, chf, "coder")).toBe("its budget of less than CHF 0.01");
    // W15B-77 (w15-words): said once, not three times (before: "it spent less than CHF 0.01 of
    // less than CHF 0.01, and its next step could take it past less than CHF 0.01.").
    expect(wrapUpSentWords("coder", 3_000, 6_000, { ...line, lineUsdMicro: 4_000 }, chf)).toBe(
      "Told the coder to wrap up: it may spend less than CHF 0.01, and its next step could leave too little to finish.",
    );
    expect(
      pauseSentence(
        { stopped: "", leftToDo: [], stoppedBy: "budget" },
        limitWords("task_budget", 4_000, chf, "coder"),
        3_000,
        4_000,
        chf,
      ),
    ).toBe(
      "The run stopped at its budget of less than CHF 0.01: it spent less than CHF 0.01, and its next step would have gone over.",
    );
  });
});

/**
 * w15-review, wave 15. W15-27 (TR-15, ADR 0112; live check 2, RUN-6): a review the project's
 * budget refused paused the task with "The work is done; its review waits for room in the
 * budget.", yet once the budget was raised the next session ran the specialist again before the
 * review. Now the run's result is kept on its Run row and the next session reviews it without a
 * run, after a restart too; a changed work runs it again.
 */
describe("w15-review, wave 15", () => {
  const clock = new SimulatedClock("2026-11-09T04:24:00Z");
  const home = mkdtempSync(join(tmpdir(), "fr-w15-review-only-"));
  const calls: ModelRequest[] = [];
  const writes = (title: string, file: string) => [
    textReply(`Wrote ${file}.\n\nLeft to do: nothing`, {
      when: (r: ModelRequest) =>
        coderOn(title)(r) && JSON.stringify(r.messages).includes('"tool_result"'),
      times: Number.POSITIVE_INFINITY,
      usage: { input_tokens: 500, output_tokens: 20 },
    }),
    toolReply("write_file", { path: file, content: `<p>${title}</p>\n` }, `Writing ${file}.`, {
      when: coderOn(title),
      times: Number.POSITIVE_INFINITY,
      usage: { input_tokens: 500, output_tokens: 20 },
    }),
  ];
  const fake = (() => {
    const f = new FakeProvider({
      clock,
      latency: "none",
      onNoMatch: "echo",
      replies: [
        submitReply({}, { times: Number.POSITIVE_INFINITY }),
        closingReply(),
        ...writes("Notes page", "notes.html"),
        ...writes("Rules page", "rules.html"),
        ...writes("Prices page", "prices.html"),
      ],
    });
    const stream = f.stream.bind(f);
    f.stream = (r) => {
      calls.push({ ...r, messages: structuredClone(r.messages) });
      return stream(r);
    };
    return f;
  })();
  let rt: RuntimeApp;
  let req: Req;

  beforeAll(async () => {
    ({ rt, req } = await compose(home, clock, fake));
  }, 120_000);
  afterAll(async () => {
    if (rt) await settleSessions(rt);
    await rt?.close();
    removeHomes([home]);
  });

  const critic = (r: ModelRequest) => (r.origin?.label ?? "").startsWith("critic");
  const workRuns = async (taskId: string) =>
    (await rt.store.run.forTask(taskId)).filter((x) => x.specialist !== "critic");

  /** The person raises the project's budget in Settings; the next tick goes on with it. */
  async function raiseAndFinish(projectId: string, taskId: string) {
    const set = await req("/commands/execute", {
      method: "POST",
      body: JSON.stringify({
        commands: [
          { name: "budget.set", params: { scope: "project", amountChf: 5, project: projectId } },
        ],
        wordsUsed: "Settings: Project budget to 5",
        source: "ui",
        projectId,
      }),
    });
    let result = (await set.json()) as Json;
    if (result.status === "pending")
      result = (await (
        await req(`/commands/${String(result.pendingId)}/confirm`, {
          method: "POST",
          body: JSON.stringify({ answer: "tap" }),
        })
      ).json()) as Json;
    expect(result.status, JSON.stringify(result)).toBe("done");
    const before = (await rt.store.session.forProject(projectId)).length;
    await rt.scheduler.tick();
    await startAfterRaise(req, rt, projectId, before);
    const sessions = async () => rt.store.session.forProject(projectId);
    await waitFor(
      async () => {
        const t = await rt.store.task.mustGet(taskId);
        const all = await sessions();
        return all.length === 2 &&
          ["done", "needs_human"].includes(t.status) &&
          all.every((s) => ["completed", "stopped", "failed", "killed"].includes(s.status))
          ? true
          : undefined;
      },
      async () =>
        `the task to be reviewed and its sessions to end (${(await rt.store.task.mustGet(taskId)).status}, ${(await sessions()).map((s) => s.status).join(", ")})`,
    );
    const second = (await sessions()).sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
    const events = (await (await req(`/sessions/${String(second?.id)}/events`)).json()) as Json[];
    return lines(events);
  }

  async function pausedAtItsReview(title: string) {
    const r = await runOne(req, rt, title, {
      budgetUsdMicro: 2_000_000,
      projectBudgetUsdMicro: 10_000,
    });
    expect((await rt.store.task.mustGet(r.taskId)).status).toBe("needs_human");
    expect((await workRuns(r.taskId)).map((x) => x.outcome)).toEqual(["completed"]);
    expect(await rt.store.review.latestForTask(r.taskId)).toBeUndefined();
    return r;
  }

  it("W15-27: after the budget is raised, the paused review is done without running the coder again", async () => {
    const r = await pausedAtItsReview("Notes page");
    const coderCalls = calls.filter(coderOn("Notes page")).length;
    const said = await raiseAndFinish(r.projectId, r.taskId);
    expect((await rt.store.task.mustGet(r.taskId)).status).toBe("done");
    expect((await rt.store.review.latestForTask(r.taskId))?.verdict).toBe("accept");
    // One run of the coder in all, and no new call of it; the critic reviewed it once.
    expect((await workRuns(r.taskId)).map((x) => x.outcome)).toEqual(["completed"]);
    expect(calls.filter(coderOn("Notes page"))).toHaveLength(coderCalls);
    expect(said.join(" | ")).not.toMatch(/The coder started "Notes page"/);
    expect(said).toContain('The critic accepted "Notes page".');
    // The critic read the kept work: the file the run wrote, in its diff.
    const review = calls.filter(critic).find((c) => JSON.stringify(c.messages).includes(r.taskId));
    expect(JSON.stringify(review?.messages)).toContain("notes.html");
    // The entry was taken: nothing is kept for another pass.
    const [run] = await workRuns(r.taskId);
    expect(JSON.stringify(run?.artifacts)).not.toContain("reviewPending");
  }, 120_000);

  it("W15-27: the same across a restart between the pause and the raise", async () => {
    const r = await pausedAtItsReview("Rules page");
    const coderCalls = calls.filter(coderOn("Rules page")).length;
    await rt.close();
    ({ rt, req } = await compose(home, clock, fake));
    const said = await raiseAndFinish(r.projectId, r.taskId);
    expect((await rt.store.task.mustGet(r.taskId)).status).toBe("done");
    expect((await workRuns(r.taskId)).map((x) => x.outcome)).toEqual(["completed"]);
    expect(calls.filter(coderOn("Rules page"))).toHaveLength(coderCalls);
    expect(said.join(" | ")).not.toMatch(/The coder started "Rules page"/);
    expect(said).toContain('The critic accepted "Rules page".');
  }, 120_000);

  it("W15-27: work that changed while the review waited is done again, as before", async () => {
    const r = await pausedAtItsReview("Prices page");
    // The person edits the file the run wrote, in the project's folder.
    const folder = projectWorkspaceDir(
      join(appDirs({ env: { FORERUNNER_HOME: home } }).data, "projects"),
      r.projectId,
    );
    writeFileSync(join(folder, "prices.html"), "<p>Changed by hand</p>\n");
    const said = await raiseAndFinish(r.projectId, r.taskId);
    expect((await workRuns(r.taskId)).map((x) => x.outcome)).toEqual(["completed", "completed"]);
    expect(said.join(" | ")).toMatch(/The coder started "Prices page"/);
  }, 120_000);
});

/**
 * w15-words, wave 15 run B. W15B-14: the review-only pass (W15-27) says in the session log that
 * the waiting review goes on, before its verdict (before: nothing, and no start line).
 */
describe("w15-words, wave 15 run B", () => {
  const clock = new SimulatedClock("2026-11-09T04:24:00Z");
  const home = mkdtempSync(join(tmpdir(), "fr-w15-words-review-only-"));
  // The coder of either project's index writes it in one call and says nothing is left.
  const indexCoder = (r: ModelRequest) => coderOn("Index page")(r) || coderOn("Rules index")(r);
  const ENDED_STATUSES: readonly string[] = ["completed", "stopped", "failed", "killed"];
  const fake = new FakeProvider({
    clock,
    latency: "none",
    onNoMatch: "echo",
    replies: [
      submitReply({}, { times: Number.POSITIVE_INFINITY }),
      closingReply(),
      textReply("Wrote index.html.\n\nLeft to do: nothing", {
        when: (r: ModelRequest) =>
          indexCoder(r) && JSON.stringify(r.messages).includes('"tool_result"'),
        times: Number.POSITIVE_INFINITY,
        usage: { input_tokens: 500, output_tokens: 20 },
      }),
      toolReply("write_file", { path: "index.html", content: "<p>Index</p>\n" }, "Writing.", {
        when: indexCoder,
        times: Number.POSITIVE_INFINITY,
        usage: { input_tokens: 500, output_tokens: 20 },
      }),
    ],
  });
  let rt: RuntimeApp;
  let req: Req;

  beforeAll(async () => {
    ({ rt, req } = await compose(home, clock, fake));
  }, 120_000);
  afterAll(async () => {
    if (rt) await settleSessions(rt);
    await rt?.close();
    removeHomes([home]);
  });

  it("W15B-14: the waiting review's session has one line saying it goes on, then the verdict, and no start of the coder", async () => {
    const r = await runOne(req, rt, "Index page", {
      budgetUsdMicro: 2_000_000,
      projectBudgetUsdMicro: 10_000,
    });
    expect((await rt.store.task.mustGet(r.taskId)).status).toBe("needs_human");
    const set = await req("/commands/execute", {
      method: "POST",
      body: JSON.stringify({
        commands: [
          { name: "budget.set", params: { scope: "project", amountChf: 5, project: r.projectId } },
        ],
        wordsUsed: "Settings: Project budget to 5",
        source: "ui",
        projectId: r.projectId,
      }),
    });
    let result = (await set.json()) as Json;
    if (result.status === "pending")
      result = (await (
        await req(`/commands/${String(result.pendingId)}/confirm`, {
          method: "POST",
          body: JSON.stringify({ answer: "tap" }),
        })
      ).json()) as Json;
    expect(result.status, JSON.stringify(result)).toBe("done");
    const before = (await rt.store.session.forProject(r.projectId)).length;
    await rt.scheduler.tick();
    await startAfterRaise(req, rt, r.projectId, before);
    const sessions = async () => rt.store.session.forProject(r.projectId);
    await waitFor(
      async () => {
        const t = await rt.store.task.mustGet(r.taskId);
        const all = await sessions();
        return all.length === 2 &&
          ["done", "needs_human"].includes(t.status) &&
          all.every((s) => ["completed", "stopped", "failed", "killed"].includes(s.status))
          ? true
          : undefined;
      },
      async () =>
        `the review and its session to end (${(await rt.store.task.mustGet(r.taskId)).status})`,
    );
    const second = (await sessions()).sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
    const events = (await (await req(`/sessions/${String(second?.id)}/events`)).json()) as Json[];
    const said = events.filter((e) => e.audience === "person").map((e) => String(e.text ?? ""));
    const goesOn = 'The critic reviews "Index page": its work was done in an earlier session.';
    expect(said.filter((l) => l === goesOn)).toHaveLength(1);
    const accepted = said.indexOf('The critic accepted "Index page".');
    expect(accepted).toBeGreaterThan(said.indexOf(goesOn));
    expect(said.join(" | ")).not.toMatch(/The coder started/);
  }, 120_000);

  it("W15B-14: after the waiting review's verdict, while its session ends, no screen and no chat says the task runs", async () => {
    const r = await runOne(req, rt, "Rules index", {
      budgetUsdMicro: 2_000_000,
      projectBudgetUsdMicro: 10_000,
    });
    expect((await rt.store.task.mustGet(r.taskId)).status).toBe("needs_human");
    // The second session's last status change waits: its verdict, its status doc and its memory
    // are written, and it still runs (the session page, the header and the chat read it now).
    const repo = rt.store.session;
    const setStatus = repo.setStatus;
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let held: string | null = null;
    repo.setStatus = (async (...args: Parameters<typeof setStatus>) => {
      const [id, , to] = args;
      if (held === null && id !== r.sessionId && ENDED_STATUSES.includes(to)) {
        const row = await repo.get(id);
        if (row?.project_id === r.projectId) {
          held = id;
          await gate;
        }
      }
      return setStatus.apply(repo, args);
    }) as typeof setStatus;
    try {
      const set = await req("/commands/execute", {
        method: "POST",
        body: JSON.stringify({
          commands: [
            {
              name: "budget.set",
              params: { scope: "project", amountChf: 5, project: r.projectId },
            },
          ],
          wordsUsed: "Settings: Project budget to 5",
          source: "ui",
          projectId: r.projectId,
        }),
      });
      let result = (await set.json()) as Json;
      if (result.status === "pending")
        result = (await (
          await req(`/commands/${String(result.pendingId)}/confirm`, {
            method: "POST",
            body: JSON.stringify({ answer: "tap" }),
          })
        ).json()) as Json;
      expect(result.status, JSON.stringify(result)).toBe("done");
      const before = (await rt.store.session.forProject(r.projectId)).length;
      await rt.scheduler.tick();
      await startAfterRaise(req, rt, r.projectId, before);
      const id = await waitFor(
        async () => held ?? undefined,
        async () =>
          `the waiting review's session to reach its end (${(await rt.store.task.mustGet(r.taskId)).status})`,
      );
      const events = (await (await req(`/sessions/${id}/events`)).json()) as Json[];
      expect(events.map((e) => e.type)).toContain("critic.verdict");
      expect(
        events.filter((e) => e.audience === "person").map((e) => e.text),
        "the line that says the review goes on is still there",
      ).toContain('The critic reviews "Rules index": its work was done in an earlier session.');
      // The session page: running, between tasks (before: Current task "Rules index" · critic,
      // next to Stop now, after its verdict).
      const view = (await (await req(`/sessions/${id}`)).json()) as Json;
      expect(view.status).toBe("running");
      expect(view.currentTask ?? null).toBeNull();
      // The project's header and Home line (before: 'Working on "Rules index"').
      const card = (await (await req(`/projects/${r.projectId}`)).json()) as Json;
      expect((card.working as Json | null)?.taskTitle ?? null).toBeNull();
      expect(String((card.statusLine as Json | null)?.text ?? "")).not.toContain('"Rules index"');
      // What the chat is told (before: 'A session … is running: "Rules index" (the critic)').
      const chat = await workingNowBlock(rt.store, rt.agent.id, r.projectId, clock.now());
      expect(chat).toContain(": between tasks;");
      expect(chat).not.toContain('"Rules index"');
    } finally {
      release();
      repo.setStatus = setStatus;
    }
    await waitFor(
      async () =>
        (await rt.store.session.forProject(r.projectId)).every((s) =>
          ENDED_STATUSES.includes(s.status),
        )
          ? true
          : undefined,
      async () => "the waiting review's session to end",
    );
  }, 120_000);
});

/**
 * l3-handoff-checks, run L3 (live check 3, L3-research-1): the researcher heard the wrap-up and
 * ended its report with a "Left to do:" whose first item said nothing is needed for the two
 * criteria, with the reason after a colon, and whose second was an observation (the list is not
 * exhaustive). Both were read as work left: the task was paused at its budget with a card that
 * asked for CHF 0.15 more ("listed 2 things left to do"), and no critic read the finished work.
 * The reply below is the model's final message (model-calls seq 11) word for word.
 */
const LIVE_L3_REPORT = [
  "I wrote `popover-hint.md`. It lists five MDN pages that mention the `hint` value, each with its address and one line on what it says. I opened every page listed, and the list is partial.",
  "",
  '**Where I stopped:** I opened six MDN pages and listed the five that mention `hint`. The sixth, the `showPopover` page, doesn\'t mention it. Two pages define `hint`: the `popover` global attribute page and the `HTMLElement.popover` property page. The other three only mention it. The "Using the Popover API" page and the interest invokers page were cut off in the fetch. For "Using the Popover API" I saw only the headings of its `hint` section, and the file says so. No page was blocked by the domain rule. I wrote no tests and ran no commands. The brief asked only for the list, so nothing runs.',
  "",
  "**Left to do:**",
  "- Nothing is needed for the two criteria: each listed page gives its address and was opened.",
  "- The list isn't exhaustive. Pages I didn't open, such as `popovertarget`, `togglePopover`, `beforetoggle` and the Popover API examples, may also mention `hint`.",
  "",
  "Lesson: A fetched page can be cut off, so check which sections were actually read before making claims about them.",
  "Lesson: In a task that offers no search tool, say in the result that the list is partial.",
].join("\n");

describe("l3-handoff-checks, run L3", () => {
  describe("live check 3: L3-research-1", () => {
    const left = (lines: string[]) =>
      parseHandoff(["Where I stopped: here.", "", "Left to do:", ...lines].join("\n"));

    it("the live report: nothing is left for the criteria; the observation after it is a note, not work", () => {
      const h = parseHandoff(LIVE_L3_REPORT);
      expect(h.leftToDo).toEqual([]);
      expect(h.optional).toEqual([
        "The list isn't exhaustive. Pages I didn't open, such as `popovertarget`, `togglePopover`, `beforetoggle` and the Popover API examples, may also mention `hint`.",
      ]);
      expect(h.stopped.startsWith("I opened six MDN pages and listed the five")).toBe(true);
    });

    it("a 'nothing' with what it is about and a reason after it is nothing", () => {
      for (const line of [
        "Nothing for the criteria; both are met.",
        "Nothing is needed for the criteria: both are met.",
        "Nothing is needed for the two criteria: each listed page gives its address and was opened.",
        "None required by the brief (the file lists every page it names).",
      ])
        expect(left([`- ${line}`]).leftToDo, line).toEqual([]);
    });

    it("work stays work: a 'nothing' that goes on to name work, one about a part only, and what follows it", () => {
      for (const line of [
        "Nothing for the criteria: but the tests still fail",
        "Nothing in the task works yet",
        "Nothing for the criteria, except the tests still fail",
        "Nothing: the criteria are not met yet",
      ])
        expect(left([`- ${line}`]).leftToDo, line).toEqual([line]);
      // A "nothing" about one criterion says nothing of the rest: the next item is work.
      expect(left(["- Nothing for criterion 1.", "- write the tests"])).toEqual({
        stopped: "here.",
        leftToDo: ["write the tests"],
      });
      expect(left(["- Nothing for the first criterion.", "- write the tests"]).leftToDo).toEqual([
        "write the tests",
      ]);
      // An item that names a criterion is work even beside a "nothing" for the criteria.
      expect(
        left(["- Nothing for the criteria.", "- criterion 2 still needs its test"]).leftToDo,
      ).toEqual(["criterion 2 still needs its test"]);
      // A bare "nothing" says nothing about the criteria: what follows it stays work (as before).
      expect(left(["- nothing", "- write the tests"]).leftToDo).toEqual(["write the tests"]);
    });

    it("near siblings of the live line (fixup review): a reason after a full stop, 'No further work is required to meet the criteria', and a 'though' that names work", () => {
      for (const line of [
        "Nothing is needed for the two criteria. Each listed page gives its address and was opened.",
        "No further work is required to meet the acceptance criteria.",
        "No more work is needed to satisfy the criteria.",
        "Nothing. Both criteria are met.",
      ])
        expect(left([`- ${line}`]).leftToDo, line).toEqual([]);
      // The live shape with a full stop: the observation after it is a note, as with a colon.
      expect(
        left([
          "- Nothing is needed for the two criteria. Each listed page gives its address and was opened.",
          "- The list isn't exhaustive.",
        ]),
      ).toEqual({ stopped: "here.", leftToDo: [], optional: ["The list isn't exhaustive."] });
      for (const line of [
        "Nothing for the criteria, though the tests need a rewrite",
        "Nothing for the criteria, although the README is out of date",
        "Nothing for the criteria. The tests still fail.",
        "Nothing. Write the tests.",
      ])
        expect(left([`- ${line}`]).leftToDo, line).toEqual([line]);
      // About one criterion only: what follows it stays work.
      expect(
        left(["- No further work is required to meet criterion 1.", "- write the tests"]).leftToDo,
      ).toEqual(["write the tests"]);
    });

    it("the earlier W15-14 cases still read as they did", () => {
      expect(parseHandoff(LIVE_F4_REPORT)).toMatchObject({ leftToDo: [] });
      expect(left(["- write the last section", "- (optional) add a print style"])).toMatchObject({
        leftToDo: ["write the last section"],
        optional: ["(optional) add a print style"],
      });
    });

    describe("through the composed runtime", () => {
      const clock = new SimulatedClock("2026-11-15T06:18:00Z");
      const home = mkdtempSync(join(tmpdir(), "fr-l3-research-1-"));
      const calls: ModelRequest[] = [];
      const title = "Search MDN for pages that mention popover hint";
      const fake = new FakeProvider({
        clock,
        latency: "none",
        onNoMatch: "echo",
        replies: [
          submitReply({}, { times: Number.POSITIVE_INFINITY }),
          closingReply(),
          ...works(title, 30_000, LIVE_L3_REPORT),
        ],
      });
      const stream = fake.stream.bind(fake);
      fake.stream = (r) => {
        calls.push({ ...r, messages: structuredClone(r.messages) });
        return stream(r);
      };
      let rt: RuntimeApp;
      let req: Req;
      beforeAll(async () => {
        ({ rt, req } = await compose(home, clock, fake));
      }, 120_000);
      afterAll(async () => {
        if (rt) await settleSessions(rt);
        await rt?.close();
        removeHomes([home]);
      });

      it("a run that heard the wrap-up and says nothing is needed for the criteria, then adds an observation, is reviewed and done: no budget card, no 'things left to do'", async () => {
        const r = await runOne(req, rt, title, { budgetUsdMicro: 190_000 });
        // The model heard the wrap-up (so this is the path that paused it live).
        expect(calls.filter(coderOn(title)).find(heardWrapUp)).toBeDefined();
        const task = await rt.store.task.mustGet(r.taskId);
        expect(task.status).toBe("done");
        expect(await rt.store.review.latestForTask(r.taskId)).toBeDefined();
        expect(r.runs.map((x) => x.outcome)).toEqual(["completed"]);
        const said = lines(r.events).join(" | ");
        expect(said).not.toMatch(/paused before its budget/);
        expect(said).not.toContain("things left to do");
        expect(said).not.toContain("thing left to do");
        const cards = (
          (await (await req("/inbox")).json()) as { requests: Json[] }
        ).requests.filter((q) => q.taskId === r.taskId);
        expect(cards).toEqual([]);
        // The critic read the report with its observation, as data.
        const review = calls.find((c) => (c.tools ?? []).some((t) => t.name === "submit_review"));
        expect(JSON.stringify(review?.messages)).toContain("The list isn't exhaustive.");
      }, 60_000);
    });
  });

  /**
   * Live check 3, L3-research-2: the pause card cut its note and its items in mid-phrase and ran
   * them together ("Two pages define hint:…; left: Nothing is needed ... gives its…, The list
   * isn't exhaustive. Pages I didn't open, such as popovertarget…."), and its title and the
   * notification said "paused at its budget of CHF 0.15" beside the session's "paused before its
   * budget of CHF 0.15 ran out: it spent CHF 0.09".
   */
  describe("live check 3: L3-research-2", () => {
    const PAUSE_REPORT = [
      "I wrote `popover-hint.md` with the pages I opened so far.",
      "",
      "**Where I stopped:** I opened six MDN pages and listed the five that mention `hint`. The sixth, the `showPopover` page, doesn't mention it. Two pages define `hint`: the `popover` global attribute page and the `HTMLElement.popover` property page.",
      "",
      "**Left to do:**",
      "- Open the `popovertarget`, `togglePopover` and `beforetoggle` pages, and add to popover-hint.md each one that mentions `hint`, with its address and one line on what it says.",
      "- Check that each address in popover-hint.md opens.",
    ].join("\n");
    const clock = new SimulatedClock("2026-11-15T06:30:00Z");
    const home = mkdtempSync(join(tmpdir(), "fr-l3-research-2-"));
    // The live names: the notification's title has 60 characters for them.
    const title = "Search MDN for pages that mention popover hint";
    const fake = new FakeProvider({
      clock,
      latency: "none",
      onNoMatch: "echo",
      replies: [
        submitReply({}, { times: Number.POSITIVE_INFINITY }),
        closingReply(),
        ...works(title, 30_000, PAUSE_REPORT),
        // A budget too small to wrap up in: the hooks stop it (no wrap-up heard).
        ...works("Tiny guide", 5_000, PAUSE_REPORT),
      ],
    });
    let rt: RuntimeApp;
    let req: Req;
    beforeAll(async () => {
      ({ rt, req } = await compose(home, clock, fake));
    }, 120_000);
    afterAll(async () => {
      if (rt) await settleSessions(rt);
      await rt?.close();
      removeHomes([home]);
    });

    it("the card says it paused before its budget ran out and what it spent, as the session's line does, and lists its note and each item whole", async () => {
      const r = await runOne(req, rt, title, {
        budgetUsdMicro: 190_000,
        projectName: "Popover hint",
      });
      expect((await rt.store.task.mustGet(r.taskId)).status).toBe("needs_human");
      // The session's line, as the person reads it on the session page.
      const said = lines(r.events).find((l) => l.includes("paused before its budget")) ?? "";
      const m =
        // d1116-budget-all (BA-4): and what it kept for its review.
        /paused before its budget of (CHF \d+\.\d\d) ran out: it spent (CHF \d+\.\d\d) and listed 2 things left to do; (CHF \d+\.\d\d) is kept for its review\./.exec(
          said,
        );
      expect(m, said).not.toBeNull();
      const [, cap, spent, kept] = m as RegExpExecArray;
      const card = ((await (await req("/inbox")).json()) as { requests: Json[] }).requests.find(
        (q) => q.taskId === r.taskId && q.status === "open",
      );
      // Before: '"Search MDN for pages that mention popover hint" paused at its budget of CHF 0.15'.
      expect(card?.title).toBe(`"${title}" paused before its budget ran out`);
      // d1109-oversize-pause (OP-7): its spend passed its estimate (the learned estimate of a
      // small coder task, as the Start dialog prices it), so the same sentence says so (before:
      // 'It spent CHF 0.12 of its budget of CHF 0.15.').
      // d1116-budget-all (BA-4): and what it kept for its review (before: 'It spent CHF 0.12 of
      // its budget of CHF 0.15, more than its estimate of CHF 0.06.').
      expect(card?.body).toBe(
        // A01 (ADR 0008): the estimate in whole centimes toward zero, as the Start dialog and the
        // log's "about CHF 0.05" say it (before, half-up: CHF 0.06).
        `It spent ${spent} of its budget of ${cap}, more than its estimate of CHF 0.05, keeping ${kept} for its review.`,
      );
      // Before: 'Done: I opened six MDN pages and listed the five that mention hint. The sixth,
      // the showPopover page, doesn't mention it. Two pages define hint:…; left: Open the
      // popovertarget, togglePopover and…, Check that each address in popover-hint.md opens.'
      expect(card?.lists).toEqual([
        {
          label: "Where it stopped",
          items: ["I opened six MDN pages and listed the five that mention hint."],
        },
        {
          label: "Left to do",
          items: [
            "Open the popovertarget, togglePopover and beforetoggle pages, and add to popover-hint.md each one that mentions hint, with its address and one line on what it says.",
            "Check that each address in popover-hint.md opens.",
          ],
        },
      ]);
      const shown = JSON.stringify([card?.title, card?.body, card?.lists]);
      expect(shown).not.toMatch(/…|`|\*\*|\$|USD/);
      // The task's reason and the session's result say it the same way.
      expect((await rt.store.task.mustGet(r.taskId)).reason).toBe(
        `"${title}" paused before its budget ran out.`,
      );
      expect(String(r.session.summary)).toContain(
        `"${title}" paused before its budget of ${cap} ran out: continue or cancel it in the Inbox.`,
      );
      expect(String(r.session.summary)).not.toContain("paused at its budget");
      // The project's Sessions list (d1109-sessions) says it the same way.
      const list = (await (await req(`/projects/${r.projectId}/sessions`)).json()) as {
        rows: Json[];
      };
      const row = list.rows.find((s) => s.id === r.sessionId);
      expect(row?.gist).toBe(`"${title}" paused before its budget of ${cap} ran out.`);
      // The session page's "Tasks in this session" row, right above that result (fixup review:
      // before, 'Paused at its budget of CHF 0.15' beside 'paused before ... ran out').
      const here = (await (await req(`/sessions/${r.sessionId}/tasks`)).json()) as {
        tasks: Json[];
      };
      expect(here.tasks.map((t) => [t.title, t.here])).toEqual([
        [title, `Paused before its budget of ${cap} ran out`],
      ]);
      // What the chat is told of the last session says it the same way (before: 'Paused:
      // "..." at its budget of CHF 0.15' under its 'Result: ... paused before ... ran out').
      const told = lastSessionBlock(await rt.store.project.mustGet(r.projectId));
      expect(told).toContain(`\nPaused: "${title}" before its budget of ${cap} ran out\n`);
      expect(told).not.toContain("at its budget");
    }, 60_000);

    it("the notification of the card names the task and that it paused before its budget ran out, whole, within its length", async () => {
      const r = (await (await req("/notifications/recent")).json()) as Json | Json[];
      const rows = (Array.isArray(r) ? r : ((r.notifications as Json[]) ?? [])).filter(
        (n) => n.kind === "request_blocking",
      );
      const n = rows.find((x) => String(x.title).includes("paused"));
      // Before: 'Popover hint: "Search MDN…" paused at its budget of CHF 0.15'.
      expect(n?.title).toBe('Popover hint: "Search MDN…" paused before its budget ran out');
      expect(String(n?.title).length).toBeLessThanOrEqual(60);
      expect(String(n?.body)).toMatch(
        // d1109-oversize-pause (OP-7): the card's body, with its spend past its estimate (before:
        // 'It spent CHF 0.12 of its budget of CHF 0.15. Answer it in the Inbox.').
        // d1116-budget-all (BA-4): with what it kept for its review, whole.
        // A01 (ADR 0008): the estimate in whole centimes toward zero (before: CHF 0.06).
        /^It spent CHF \d+\.\d\d of its budget of CHF \d+\.\d\d, more than its estimate of CHF 0\.05, keeping CHF \d+\.\d\d for its review\. Answer it in the Inbox\.$/,
      );
    });

    it("the same after a restart: the card's title, body and lists, the session's result and the Sessions list read as before (validation rule 4)", async () => {
      const read = async () => {
        const card = ((await (await req("/inbox")).json()) as { requests: Json[] }).requests.find(
          (q) => q.taskTitle === title && q.status === "open",
        );
        const sessionId = String(card?.sessionId ?? "");
        const session = (await (await req(`/sessions/${sessionId}`)).json()) as Json;
        const projectId = String(card?.projectId ?? "");
        const list = (await (await req(`/projects/${projectId}/sessions`)).json()) as {
          rows: Json[];
        };
        const here = (await (await req(`/sessions/${sessionId}/tasks`)).json()) as {
          tasks: Json[];
        };
        return {
          title: card?.title,
          body: card?.body,
          lists: card?.lists,
          summary: session.summary,
          gist: list.rows.find((s) => s.id === sessionId)?.gist,
          here: here.tasks.map((t) => t.here),
        };
      };
      const before = await read();
      expect(before.title).toBe(`"${title}" paused before its budget ran out`);
      expect(before.here).toEqual([expect.stringMatching(/^Paused before its budget of CHF /)]);
      await rt.close();
      ({ rt, req } = await compose(home, clock, fake));
      expect(await read()).toEqual(before);
    }, 60_000);

    it("a run its budget stopped (it heard no wrap-up) still reads 'Paused at its budget of CHF N' on the session page, as its result says", async () => {
      const r = await runOne(req, rt, "Tiny guide", { budgetUsdMicro: 12_500 });
      expect(r.runs[0]?.outcome).toBe("budget_exceeded");
      const at =
        /"Tiny guide" paused at (its budget of CHF \d+\.\d\d): continue or cancel it in the Inbox\./.exec(
          String(r.session.summary),
        );
      expect(at, String(r.session.summary)).not.toBeNull();
      const here = (await (await req(`/sessions/${r.sessionId}/tasks`)).json()) as {
        tasks: Json[];
      };
      expect(here.tasks.map((t) => [t.title, t.here])).toEqual([
        ["Tiny guide", `Paused at ${at?.[1]}`],
      ]);
      expect(lastSessionBlock(await rt.store.project.mustGet(r.projectId))).toContain(
        `\nPaused: "Tiny guide" at ${at?.[1]}\n`,
      );
    }, 60_000);
  });
});

describe("l3-money-engine, run L3", () => {
  const clock = new SimulatedClock("2026-11-15T09:00:00Z");
  const home = mkdtempSync(join(tmpdir(), "fr-l3-review-started-"));
  const calls: ModelRequest[] = [];
  const fake = provider(clock, calls);
  let rt: RuntimeApp;
  let req: Req;

  beforeAll(async () => {
    ({ rt, req } = await compose(home, clock, fake));
  }, 120_000);
  afterAll(async () => {
    if (rt) await settleSessions(rt);
    await rt?.close();
    removeHomes([home]);
  });

  it("L3-run-10: no line says the critic started a review a limit refused before it ran; a review that ran says it started", async () => {
    // Live check 3 (R3): "The critic started a light review (attempt 1)." and then '"Write the
    // club motto in motto.txt" paused before its review: the project's budget of CHF 0.06 has
    // no room for it.' The review never ran.
    const r = await runOne(req, rt, "Review page of the motto", {
      budgetUsdMicro: 2_000_000,
      projectBudgetUsdMicro: 10_000,
    });
    expect((await rt.store.task.mustGet(r.taskId)).status).toBe("needs_human");
    const said = lines(r.events);
    expect(said, said.join(" | ")).toContain(
      // A01 (ADR 0008): USD 0.01 is CHF 0.008, under a centime (before, half-up: "of CHF 0.01").
      '"Review page of the motto" is done; its review waits for room in the project\'s budget of less than CHF 0.01.',
    );
    expect(said.join(" | ")).not.toMatch(/The critic started/);
    expect(r.events.map((e) => e.type)).not.toContain("critic.review_started");
    // A review that runs says it started, once, before its verdict.
    const ok = await runOne(req, rt, "Review page of the club", { budgetUsdMicro: 2_000_000 });
    const types = ok.events.map((e) => e.type);
    expect(types.filter((t) => t === "critic.review_started")).toHaveLength(1);
    expect(types.indexOf("critic.review_started")).toBeLessThan(types.indexOf("critic.verdict"));
    expect(lines(ok.events)).toContain("The critic started a light review (attempt 1).");
  }, 120_000);
});

/**
 * d1109-oversize-pause (OP-4; the owner's D4 of 2026-11-09, "such that the work can be continued
 * in the next run": continued, not repeated), through the composed runtime, the Settings command,
 * the scheduler and a restart (validation rule 4): a task paused at the project's budget, woken
 * once its budget was raised, that paused again without getting further (no file changed, the
 * same list) is never made ready by itself again. Once the budget is raised again, its card is
 * withdrawn and one question asks (Continue with a note, Cancel task), and nothing starts until
 * the person answers. Before the review of d1109-oversize-pause only the store-level case had
 * this, and the composed case found that it never happened: a hard stop at the project's budget
 * leaves a `budget_exceeded` Run row, and only `paused` rows counted as the task's earlier pause,
 * so the second pause read as progress and went on by itself at the next raise.
 */
describe("d1109-oversize-pause, run C: a pause at the project's budget that got no further asks, across a restart (OP-4)", () => {
  const clock = new SimulatedClock("2026-11-15T10:00:00Z");
  const home = mkdtempSync(join(tmpdir(), "fr-op4-restart-"));
  const calls: ModelRequest[] = [];
  const title = "Shop checkout";
  const NOTE = "use the existing parser";
  const fake = new FakeProvider({
    clock,
    latency: "none",
    onNoMatch: "echo",
    replies: [
      submitReply({}, { times: Number.POSITIVE_INFINITY }),
      closingReply(),
      // After the person's Continue with a note, the run finishes.
      textReply("Wrote checkout.html.\n\nWhere I stopped: checkout works.\n\nLeft to do: nothing", {
        when: (r: ModelRequest) => coderOn(title)(r) && JSON.stringify(r.messages).includes(NOTE),
        times: Number.POSITIVE_INFINITY,
        usage: { input_tokens: 500, output_tokens: 20 },
      }),
      // Before it, a call that writes nothing (a project's budget too small stops it first).
      toolReply("list_dir", { path: "." }, "Working on the next part.", {
        when: coderOn(title),
        times: Number.POSITIVE_INFINITY,
        usage: { input_tokens: 30_000, output_tokens: 10 },
      }),
      // A run that writes the same cart.html on each first call (its second run changes nothing).
      toolReply(
        "write_file",
        { path: "cart.html", content: "<p>cart</p>\n" },
        "Writing cart.html.",
        {
          when: coderOn("Shop cart"),
          times: Number.POSITIVE_INFINITY,
          usage: { input_tokens: 30_000, output_tokens: 10 },
        },
      ),
    ],
  });
  const stream = fake.stream.bind(fake);
  fake.stream = (r) => {
    calls.push({ ...r, messages: structuredClone(r.messages) });
    return stream(r);
  };
  let rt: RuntimeApp;
  let req: Req;
  beforeAll(async () => {
    ({ rt, req } = await compose(home, clock, fake));
  }, 120_000);
  afterAll(async () => {
    if (rt) await settleSessions(rt);
    await rt?.close();
    removeHomes([home]);
  });

  const cardsOf = async (taskId: string) =>
    ((await (await req("/inbox")).json()) as { requests: Json[] }).requests.filter(
      (q) => q.taskId === taskId,
    );
  /** The person sets the project's budget in Settings (the command its row sends). */
  const raise = async (projectId: string, amountChf: number) => {
    const set = await req("/commands/execute", {
      method: "POST",
      body: JSON.stringify({
        commands: [
          { name: "budget.set", params: { scope: "project", amountChf, project: projectId } },
        ],
        wordsUsed: `Settings: Project budget to ${amountChf}`,
        source: "ui",
        projectId,
      }),
    });
    let result = (await set.json()) as Json;
    if (result.status === "pending")
      result = (await (
        await req(`/commands/${String(result.pendingId)}/confirm`, {
          method: "POST",
          body: JSON.stringify({ answer: "tap" }),
        })
      ).json()) as Json;
    expect(result.status, JSON.stringify(result)).toBe("done");
  };
  const ended = async (projectId: string) =>
    waitFor(
      async () =>
        (await rt.store.session.forProject(projectId)).every((s) =>
          ["completed", "stopped", "failed", "killed"].includes(s.status),
        )
          ? true
          : undefined,
      async () =>
        `the project's sessions to end (${(await rt.store.session.forProject(projectId))
          .map((s) => s.status)
          .join(", ")})`,
    );

  it("paused twice without getting further, then a restart and a raise in Settings: no session starts, one question asks; Continue with a note goes on from the note", async () => {
    // The project's budget (USD 0.0075, CHF 0.01) lets one call run, which writes nothing; the
    // next is refused: it pauses at the project's budget with no file changed.
    const r = await runOne(req, rt, title, {
      budgetUsdMicro: 2_000_000,
      projectBudgetUsdMicro: 7_500,
    });
    expect((await rt.store.task.mustGet(r.taskId)).status).toBe("needs_human");
    const first = (await cardsOf(r.taskId)).filter((q) => q.status === "open");
    expect(first).toHaveLength(1);
    const firstRow = await rt.store.humanRequest.mustGet(String(first[0]?.id));
    expect(firstRow.change_card).toMatchObject({ source: "project", no_progress: false });
    const sessions = async () => (await rt.store.session.forProject(r.projectId)).length;
    expect(await sessions()).toBe(1);
    const workRuns = async () =>
      (await rt.store.run.forTask(r.taskId)).filter((x) => x.specialist !== "critic").length;

    // Time passes between sessions, as in use (two runs in one simulated millisecond sort by
    // their random ids, and the next brief reads the newest).
    await clock.advance(60_000);
    // The person raises the budget a little (to CHF 0.04): the next tick wakes it as its card
    // says, and its run pauses again at the project's budget, with nothing more done: before,
    // this card read as progress (no_progress false).
    await raise(r.projectId, 0.04);
    await rt.scheduler.tick();
    await startAfterRaise(req, rt, r.projectId, 1);
    await waitFor(
      async () => ((await sessions()) === 2 ? true : undefined),
      async () => `a second session (${await sessions()})`,
    );
    await ended(r.projectId);
    expect(await workRuns()).toBe(2);
    const second = (await cardsOf(r.taskId)).filter((q) => q.status === "open");
    expect(second).toHaveLength(1);
    const secondRow = await rt.store.humanRequest.mustGet(String(second[0]?.id));
    expect(secondRow.id).not.toBe(firstRow.id);
    expect(secondRow.change_card).toMatchObject({ source: "project", no_progress: true });
    expect(second[0]?.title).toBe(`"${title}" paused again without getting further`);
    expect(String(second[0]?.body)).toMatch(
      / Its last run changed no file and left the same list, so it waits for you\.$/,
    );
    expect(JSON.stringify(second[0])).not.toMatch(/by itself/);

    // Quit and restart between the pause and the raise: the card reads the same.
    await clock.advance(60_000);
    const before = second[0];
    await rt.close();
    ({ rt, req } = await compose(home, clock, fake));
    expect((await cardsOf(r.taskId)).filter((q) => q.status === "open")).toEqual([before]);

    // Ticks with nothing changed start nothing.
    for (let i = 0; i < 2; i++) {
      await clock.advance(30_000);
      await rt.scheduler.tick();
    }
    expect(await sessions()).toBe(2);

    // The person raises the project's budget in Settings, and the scheduler ticks: nothing
    // starts; the card is withdrawn and one question asks for the same pause.
    await raise(r.projectId, 5);
    await rt.scheduler.tick();
    await rt.scheduler.tick();
    expect(await sessions()).toBe(2);
    expect(await workRuns()).toBe(2);
    expect((await rt.store.task.mustGet(r.taskId)).status).toBe("needs_human");
    const old = await rt.store.humanRequest.mustGet(secondRow.id);
    expect(old.status).toBe("withdrawn");
    expect(old.change_card).toMatchObject({ outcome: "asked_again" });
    // Under Answered it points to the question that replaced it (before: "Closed: it no longer
    // needs you." beside the card that asks).
    expect((await cardsOf(r.taskId)).find((q) => q.id === old.id)?.outcome).toBe(
      "Its new card asks how to go on.",
    );
    const open = (await cardsOf(r.taskId)).filter((q) => q.status === "open");
    expect(open).toHaveLength(1);
    const question = open[0] as Json;
    const questionRow = await rt.store.humanRequest.mustGet(String(question.id));
    expect(questionRow.options).toEqual(["Continue", "Cancel task"]);
    expect(questionRow.change_card).toMatchObject({
      source: "project",
      no_progress: true,
      question: true,
    });
    expect(question.title).toBe(`"${title}" paused again without getting further`);
    expect(String(question.body)).toMatch(
      / Its last run changed no file and left the same list: continue with a note on what to do differently, or cancel it\.$/,
    );
    const choices = (question.choices ?? []) as Json[];
    expect(choices.map((c) => [c.label, c.input ?? null])).toEqual([
      ["Continue", "note"],
      ["Cancel task", null],
    ]);
    expect(JSON.stringify(question)).not.toMatch(/by itself/);

    // The same after a second restart, between the question and its answer.
    await rt.close();
    ({ rt, req } = await compose(home, clock, fake));
    await rt.scheduler.tick();
    expect(await sessions()).toBe(2);
    expect((await cardsOf(r.taskId)).filter((q) => q.status === "open")).toEqual([question]);

    // Continue with a note, as the Inbox's note box sends it: the task goes on from the note.
    const answered = await req(`/requests/${String(question.id)}/answer`, {
      method: "POST",
      body: JSON.stringify({
        version: question.version,
        answer: { choice: choices[0]?.value ?? choices[0]?.label, note: NOTE },
      }),
    });
    expect(answered.status, await answered.clone().text()).toBeLessThan(300);
    await waitFor(
      async () => ((await rt.store.task.mustGet(r.taskId)).status === "done" ? true : undefined),
      async () =>
        `"${title}" to be done (${(await rt.store.task.mustGet(r.taskId)).status}, ${await sessions()} sessions)`,
    );
    await ended(r.projectId);
    expect(await sessions()).toBe(3);
    const closed = await rt.store.humanRequest.mustGet(questionRow.id);
    expect(closed.change_card).toMatchObject({ outcome: "continue" });
    expect((closed.change_card as { start?: unknown }).start).toBeDefined();
    // Under Answered, without an amount (before: 'Gave "Shop checkout" CHF 0.00 more: ...').
    expect((await cardsOf(r.taskId)).find((q) => q.id === questionRow.id)?.outcome).toBe(
      `Went on with "${title}": a session started.`,
    );
    // The continuing brief has the note and the "try another way" line, as data for the model.
    const brief = calls.find((c) => coderOn(title)(c) && JSON.stringify(c.messages).includes(NOTE));
    expect(brief).toBeDefined();
    const text = textOf(brief?.messages[0] as ChatMessage);
    expect(text).toContain(
      "The last two runs of this task did not get further: try another way, and if something outside the task blocks it, say so under Where I stopped:.",
    );
    // The person's note, quoted as data in the brief's notes.
    expect(text).toContain(JSON.stringify(`About "${title}": ${NOTE}`));
    // Continue at an outer limit adds no budget to the task.
    expect((await rt.store.task.mustGet(r.taskId)).budget_usd_micro).toBe(2_000_000);
  }, 180_000);

  it("in the project's folder, a second run that only wrote cart.html again after the pause that wrote it got no further (its kept work the same)", async () => {
    // A sibling of the case above with work kept: the first pause wrote cart.html, the second
    // run writes the same file with the same content and is stopped again. The fingerprint is of
    // the task's kept work (the folder keeps the paused run's work out of the next snapshot, so
    // the change set still holds cart.html), and it is the same: the pause asks.
    const r = await runOne(req, rt, "Shop cart", {
      budgetUsdMicro: 2_000_000,
      projectBudgetUsdMicro: 7_500,
    });
    const workspace = projectWorkspaceDir(rt.data.assets.projectsRoot, r.projectId);
    expect(readFileSync(join(workspace, "cart.html"), "utf8")).toBe("<p>cart</p>\n");
    const open = async () =>
      (await rt.store.humanRequest.list({ task_id: r.taskId, status: "open" } as never)).filter(
        (q) => (q.change_card as { key?: string } | null)?.key === "task:budget_stop",
      );
    expect((await open()).map((q) => (q.change_card as Json).no_progress)).toEqual([false]);
    await clock.advance(60_000);
    const sessions = async () => (await rt.store.session.forProject(r.projectId)).length;
    await raise(r.projectId, 0.04);
    await rt.scheduler.tick();
    await startAfterRaise(req, rt, r.projectId, 1);
    await waitFor(
      async () => ((await sessions()) === 2 ? true : undefined),
      async () => `a second session (${await sessions()})`,
    );
    await ended(r.projectId);
    const runs = (await rt.store.run.forTask(r.taskId)).filter((x) => x.specialist !== "critic");
    expect(runs).toHaveLength(2);
    const second = await open();
    expect(second.map((q) => (q.change_card as Json).no_progress)).toEqual([true]);
    const words = ((await (await req("/inbox")).json()) as { requests: Json[] }).requests.find(
      (q) => q.id === second[0]?.id,
    );
    expect(words?.title).toBe('"Shop cart" paused again without getting further');
    // A third raise asks instead of starting anything.
    await clock.advance(60_000);
    await raise(r.projectId, 5);
    await rt.scheduler.tick();
    expect(await sessions()).toBe(2);
    const question = await open();
    expect(question.map((q) => [q.options, (q.change_card as Json).question])).toEqual([
      [["Continue", "Cancel task"], true],
    ]);
  }, 120_000);
});

/**
 * l4-money-pause, run L4 (L4-money-101, live check 4's LC-C7): the researcher's report after the
 * wrap-up ended "Left to do: nothing the criteria require." and the run was paused with one thing
 * left to do: its card asked for CHF 0.40 more and the next run was told to start with "nothing
 * the criteria require.". The report (model-call log seq 8 of live check 4's pause journey, word
 * for word) is the fixture. The rule that ends the one-phrasing-at-a-time patching: a Left-to-do
 * line that starts with nothing or none, names the whole set of criteria and names no work is an
 * empty list; and the wrap-up words ask for the single word "nothing".
 */
const LIVE_LC_C7_REPORT = [
  "`hosts.md` is written at the project root and compares three hosts: Netlify, GitHub Pages and Cloudflare Pages. I did not run `git status` or `git diff`, so I have no command output to show. The file is the only thing I changed.",
  "",
  "**What it contains**",
  "- A comparison table with price, custom domain and HTTPS for each host.",
  "- Every fact is followed by the address of the page I opened with `web_fetch`.",
  '- A "Things to watch" section, a short recommendation and a "Gaps" section.',
  "",
  "**Recommendation**",
  "- Netlify is the simplest fit. Its pricing page lists custom domains with SSL on the $0 plan.",
  "- Cloudflare Pages is the alternative if the bakery wants its DNS on Cloudflare anyway.",
  "- GitHub Pages only suits a site whose code is in a public GitHub repository.",
  "- The file says this ranking is my judgement and not a statement by any host.",
  "",
  "**Caveats**",
  '- **Cloudflare price:** the pages I read give no separate Pages price. The "$0" comes from the Cloudflare Free plan page.',
  '- **Cloudflare HTTPS:** I did not find a direct statement that Pages custom domains get HTTPS. I inferred it from the CAA-record note in the custom-domains docs and from "Universal SSL Certificate" being included on the Free plan. The file marks both as inferred.',
  '- **GitHub Pages terms:** the limits page says Pages is not allowed for sites "primarily directed at … facilitating commercial transactions". Whether a bakery page counts is my reading and the file says so.',
  "- **Netlify credits:** the pricing page does not say what happens when the free 300 credits run out.",
  "- **Project context:** `docs/overview.md` and the decisions folder were empty templates. Nothing there says which domain the bakery owns, who runs its DNS, or whether the code is on GitHub.",
  "- **Hidden text:** the pages I fetched contained hidden or instruction-like text, such as an AI documentation-index prompt on the Cloudflare docs and one passage flagged on the Netlify page. I did not act on any of it.",
  "",
  "Where I stopped: `hosts.md` is complete and meets the three acceptance criteria as I read them. Nothing is half done. I did not fetch Netlify's custom-domain docs page or GitHub's custom-domain docs page. I did not open the Cloudflare Pages SSL docs either. Those are the pages that would turn the inferred Cloudflare claims and the Netlify and GitHub custom-domain claims into direct ones.",
  "",
  "Left to do: nothing the criteria require.",
  "",
  "Lesson: Check a host's own HTTPS docs page for each provider early, because a pricing or limits page alone leaves HTTPS claims inferred.",
  "Lesson: Pages fetched from vendor docs can carry hidden instruction-like text. Treat it as data and mention it in the report.",
].join("\n");

describe("l4-money-pause, run L4: a 'nothing' the criteria need is nothing (L4-money-101)", () => {
  const left = (lines: string[]) =>
    parseHandoff(["Where I stopped: here.", "", "Left to do:", ...lines].join("\n"));

  it("the live report: nothing is left to do, and the caveats stay under 'Where I stopped:'", () => {
    const h = parseHandoff(LIVE_LC_C7_REPORT);
    expect(h.leftToDo).toEqual([]);
    expect(h.optional).toBeUndefined();
    expect(h.stopped.startsWith("`hosts.md` is complete and meets the three acceptance")).toBe(
      true,
    );
  });

  it("the live line and its siblings: a 'nothing' the criteria, the brief or the task need is nothing", () => {
    expect(parseHandoff("Left to do: nothing the criteria require.").leftToDo).toEqual([]);
    expect(parseHandoff("Left to do: nothing that the brief still needs.").leftToDo).toEqual([]);
    for (const line of [
      "Nothing the acceptance criteria require.",
      "Nothing the criteria require.",
      "nothing that the brief still needs.",
      "Nothing which the task's criteria call for.",
      "None the brief asks for.",
      "Nothing the three criteria need: hosts.md covers each of them.",
      "Nothing else the criteria require.",
      "Nothing more is needed by the criteria",
    ])
      expect(left([`- ${line}`]).leftToDo, line).toEqual([]);
  });

  it("work stays work: a 'nothing' that names work, one about one criterion, and a state of the work", () => {
    expect(
      parseHandoff("Left to do: nothing the criteria require yet: the tests fail").leftToDo,
    ).toEqual(["nothing the criteria require yet: the tests fail"]);
    for (const line of [
      "Nothing the criteria require, but the tests still fail",
      "Nothing the brief needs except the missing README",
      "Nothing in the task works yet",
      "Nothing in the task works",
      "Nothing has been done for the task",
      "None of the criteria are met",
      "Nothing for the brief is written",
    ])
      expect(left([`- ${line}`]).leftToDo, line).toEqual([line]);
    // A "nothing" about one criterion says nothing of the rest: what follows it stays work.
    expect(left(["- nothing criterion 2 needs", "- write the tests"]).leftToDo).toEqual([
      "write the tests",
    ]);
    // A "nothing" about the whole set makes an observation after it a note (L3-research-1).
    expect(left(["- Nothing the criteria require.", "- The list isn't exhaustive."])).toEqual({
      stopped: "here.",
      leftToDo: [],
      optional: ["The list isn't exhaustive."],
    });
  });

  it("the earlier phrasings still read as they did (W15-14, L3-research-1)", () => {
    expect(parseHandoff(LIVE_F4_REPORT).leftToDo).toEqual([]);
    expect(parseHandoff(LIVE_L3_REPORT).leftToDo).toEqual([]);
    expect(left(["- None of the tests pass"]).leftToDo).toEqual(["None of the tests pass"]);
    expect(left(["- Nothing works yet: fix the build"]).leftToDo).toEqual([
      "Nothing works yet: fix the build",
    ]);
    expect(left(["- nothing", "- write the tests"]).leftToDo).toEqual(["write the tests"]);
  });

  /** The words the model hears, exactly (the brief's line; the wrap-up is in wrap-up.test.ts). */
  const BRIEF_LINE =
    "If Forerunner tells you to wrap up, finish the step you are on, start nothing new, and leave the files so the work can go on (what you changed builds and runs; a change you cannot finish is undone or kept out of use). Then end your report with 'Where I stopped:' (what is done, anything half done with its file, and any caveat or what you did not cover) and 'Left to do:' (only what the task's criteria still need, as a list with the next step first, or only the word 'nothing' when they need nothing more; no optional extras): the run that continues this task starts from them.";
  const WRAP_TAIL =
    "End your report with Where I stopped: (what is done, anything half done with its file, and any caveat or what you did not cover) and Left to do: (only what the task's criteria still need, as a list with the next step first, or only the word nothing when they need nothing more; no optional extras).";

  it("the brief's line and the wrap-up ask for the single word 'nothing'", () => {
    expect(WRAP_UP_BRIEF_LINE).toBe(BRIEF_LINE);
    expect(wrapUpText(10_000, 100_000).endsWith(WRAP_TAIL)).toBe(true);
  });

  describe("through the composed runtime", () => {
    const clock = new SimulatedClock("2026-11-17T06:00:00Z");
    const home = mkdtempSync(join(tmpdir(), "fr-l4-money-101-"));
    const calls: ModelRequest[] = [];
    const title = "Compare three static site hosts for a bakery page";
    const fake = new FakeProvider({
      clock,
      latency: "none",
      onNoMatch: "echo",
      replies: [
        submitReply({}, { times: Number.POSITIVE_INFINITY }),
        closingReply(),
        ...works(title, 30_000, LIVE_LC_C7_REPORT),
      ],
    });
    const stream = fake.stream.bind(fake);
    fake.stream = (r) => {
      calls.push({ ...r, messages: structuredClone(r.messages) });
      return stream(r);
    };
    let rt: RuntimeApp;
    let req: Req;
    beforeAll(async () => {
      ({ rt, req } = await compose(home, clock, fake));
    }, 120_000);
    afterAll(async () => {
      if (rt) {
        await settleSessions(rt);
        await rt.close();
      }
      removeHomes([home]);
    });

    it("the live report after the wrap-up is reviewed and done in the same session: no pause line, no card", async () => {
      const r = await runOne(req, rt, title, { budgetUsdMicro: 190_000 });
      const mine = calls.filter(coderOn(title));
      const told = mine.find(heardWrapUp);
      expect(told).toBeDefined();
      // The brief the model received carries the line word for word; the wrap-up its words.
      expect(textOf(mine[0]?.messages[0] as ChatMessage)).toContain(BRIEF_LINE);
      expect(JSON.stringify(told?.messages.at(-1))).toContain(
        JSON.stringify(WRAP_TAIL).slice(1, -1),
      );
      const task = await rt.store.task.mustGet(r.taskId);
      expect(task.status).toBe("done");
      expect(await rt.store.review.latestForTask(r.taskId)).toBeDefined();
      expect(r.runs.map((x) => x.outcome)).toEqual(["completed"]);
      const said = lines(r.events).join(" | ");
      expect(said).not.toMatch(/paused before/);
      expect(said).not.toContain("listed one thing left to do");
      const cards = ((await (await req("/inbox")).json()) as { requests: Json[] }).requests.filter(
        (q) => q.taskId === r.taskId,
      );
      expect(cards).toEqual([]);
    }, 60_000);
  });
});

/**
 * l4c-workstate, run L4 (the review of l4-money-pause, its first non-blocking finding):
 * L4-money-101's general rule read a Left-to-do line that says the work is NOT done as an empty
 * list, because it named the whole set and its list of work states (WORK_STATE) knew only a few
 * verbs. The reviewer's probe of `parseHandoff` on d526f40 turned each of the seven lines below
 * into [], where the base kept them as work; such a task went to review instead of pausing, and
 * its Continue never came. Only a line that clearly says nothing is left reads as empty: when
 * unsure, a line is work left.
 */
describe("l4c-workstate, run L4: a line that says work remains is work, never 'nothing left'", () => {
  const left = (lines: string[]) =>
    parseHandoff(["Where I stopped: here.", "", "Left to do:", ...lines].join("\n"));
  const work = (lines: string[]) => {
    for (const line of lines) expect(left([`- ${line}`]).leftToDo, line).toEqual([line]);
  };

  it("the reviewer's seven lines are work left", () => {
    work([
      "Nothing the task requires has been tested",
      "Nothing the brief asks for is tested",
      "Nothing for the task's criteria is verified",
      "Nothing that the criteria require is checked",
      "Nothing the task needs is deployed",
      "Nothing the criteria require is in the repository",
      "Nothing in the scope is tested",
    ]);
  });

  it("their siblings: a state of the work, a negation, 'not yet', 'still', 'remains', 'is missing', 'was not', 'pending'", () => {
    work([
      // A state of the work in other verbs.
      "Nothing the task needs has been reviewed",
      "Nothing the brief needs was saved",
      "Nothing the brief requires was committed",
      "Nothing the criteria need is in place",
      "Nothing the task needs is ready",
      "Nothing in the brief has a test",
      "Nothing for the criteria was verified",
      "Nothing in the task is covered by tests",
      // Negations and 'not yet'.
      "Nothing the brief requires was not built",
      "Nothing the task needs isn't broken",
      "Nothing the criteria require is not yet written",
      "Nothing the criteria require is tested yet",
      // 'still', 'remains', 'is missing', 'pending'.
      "Nothing the brief asks for still works",
      "Nothing the criteria require remains untested",
      "Nothing the criteria require is missing",
      "Nothing for the task is pending",
      "Nothing the brief requires is pending review",
      "None of the task is tested",
    ]);
  });

  it("a state of the work between the 'nothing' and what it is about is work left (W15-14's form)", () => {
    // Before, any words could stand between "for", "in" or "to meet" and the criteria, the brief
    // or the task (the read predates L4-money-101).
    work([
      "Nothing for the tests has been written for the brief",
      "Nothing in the code works for the task",
      "Nothing in the repository is ready for the task",
      "Nothing in the page is checked against the criteria",
      "Nothing for the deploy is done to meet the criteria",
    ]);
  });

  it("a list or a sentence of work after a colon, a semicolon or a comma is work left", () => {
    work([
      "Nothing for the criteria: tests, docs and the deploy",
      "Nothing for the criteria: tests and docs remain",
      "Nothing the criteria need: tests and docs",
      "Nothing for the brief: write the tests and the README",
      "Nothing for the brief: write the tests until they pass",
      "Nothing for the task: tests pending",
      "Nothing for the criteria; the deploy is pending",
      "Nothing the brief requires, the tests are to do",
      "Nothing for the criteria: hosts.md is written, the tests remain",
      "Nothing: the criteria need tests and docs",
      "Nothing: criteria 2 and 3 remain",
      "None for the task: 1) the tests 2) the README",
      "Nothing is done for the task; the whole suite remains",
    ]);
    // A line of work after it stays work beside it, and a note stays a note only beside a
    // "nothing" that says the whole set needs nothing more.
    expect(
      left(["- Nothing the task requires has been tested", "- The list isn't exhaustive."]),
    ).toEqual({
      stopped: "here.",
      leftToDo: ["Nothing the task requires has been tested", "The list isn't exhaustive."],
    });
  });

  it("a line that says only that nothing is left is still nothing, however it names the whole set", () => {
    for (const line of [
      // The forms before (W15-14, L3-research-1, L4-money-101).
      "Nothing the criteria require.",
      "nothing that the brief still needs.",
      "Nothing more is needed by the criteria",
      "Nothing for the task's acceptance criteria.",
      "Nothing is needed for the two criteria: each listed page gives its address and was opened.",
      "Nothing the three criteria need: hosts.md covers each of them.",
      "None required by the brief (the file lists every page it names).",
      "Nothing left: the task is complete.",
      "Nothing for each of the criteria.",
      "Nothing to meet the task's acceptance criteria.",
      "Nothing: the criteria are met and nothing remains.",
      // The bench stand-in's note line (FORERUNNER_BENCH_LEFT_NOTE).
      "Nothing is needed for the criteria: notes.md is written and each part of it was checked.",
      // The general rule: what it is about, then only that nothing of it is left.
      "Nothing the criteria require is left",
      "Nothing the task's criteria require remains",
      "Nothing the brief lists is outstanding",
      "Nothing outstanding against the criteria",
      "Nothing the acceptance criteria have asked for",
      "Nothing within the brief's scope",
      "Nothing on the task is left to do",
      "Nothing the brief names is needed",
      "Nothing listed in the brief is left to be done",
      "Nothing else the task's requirements call for",
    ])
      expect(left([`- ${line}`]).leftToDo, line).toEqual([]);
  });

  describe("through the composed runtime", () => {
    const clock = new SimulatedClock("2026-11-22T06:00:00Z");
    const home = mkdtempSync(join(tmpdir(), "fr-l4c-workstate-"));
    const title = "Write the Swiss pairing rules";
    /** A report after the wrap-up whose one item says nothing the task needs is tested. */
    const REPORT = [
      "Wrote `pairing.js` with the Swiss pairing rules and the table of results.",
      "",
      "Where I stopped: `pairing.js` is written. I did not run it and wrote no tests.",
      "",
      "Left to do:",
      "- Nothing the task requires has been tested",
    ].join("\n");
    const calls: ModelRequest[] = [];
    const fake = new FakeProvider({
      clock,
      latency: "none",
      onNoMatch: "echo",
      replies: [
        submitReply({}, { times: Number.POSITIVE_INFINITY }),
        closingReply(),
        ...works(title, 30_000, REPORT),
      ],
    });
    const stream = fake.stream.bind(fake);
    fake.stream = (r) => {
      calls.push({ ...r, messages: structuredClone(r.messages) });
      return stream(r);
    };
    let rt: RuntimeApp;
    let req: Req;
    beforeAll(async () => {
      ({ rt, req } = await compose(home, clock, fake));
    }, 120_000);
    afterAll(async () => {
      if (rt) {
        await settleSessions(rt);
        await rt.close();
      }
      removeHomes([home]);
    });

    it("a run whose Left to do says nothing is tested pauses with one thing left and its Continue card; it is not reviewed", async () => {
      const r = await runOne(req, rt, title, { budgetUsdMicro: 190_000 });
      expect(calls.filter(coderOn(title)).find(heardWrapUp)).toBeDefined();
      const task = await rt.store.task.mustGet(r.taskId);
      expect(task.status).toBe("needs_human");
      expect(await rt.store.review.latestForTask(r.taskId)).toBeUndefined();
      expect(r.runs.map((x) => x.outcome)).toEqual(["paused"]);
      expect(handoffOf(r.runs[0]?.artifacts)).toEqual({
        stopped: "`pairing.js` is written. I did not run it and wrote no tests.",
        leftToDo: ["Nothing the task requires has been tested"],
        stoppedBy: "wrap_up",
      });
      expect(r.view.display).toMatchObject({ label: "Paused before its budget ran out" });
      const said = lines(r.events);
      expect(
        said.filter((l) => l.startsWith(`"${title}" paused before its budget`)),
        said.join(" | "),
      ).toEqual([
        // A01 (ADR 0008): whole centimes toward zero (before, half-up: CHF 0.10 and CHF 0.04).
        '"Write the Swiss pairing rules" paused before its budget of CHF 0.15 ran out: it spent CHF 0.09 and listed one thing left to do; CHF 0.03 is kept for its review.',
      ]);
      const cards = ((await (await req("/inbox")).json()) as { requests: Json[] }).requests.filter(
        (q) => q.taskId === r.taskId,
      );
      expect(cards.map((q) => [q.title, q.options])).toEqual([
        [
          '"Write the Swiss pairing rules" paused before its budget ran out',
          ["Continue (CHF 0.16 more)", "Cancel task"],
        ],
      ]);
    }, 60_000);
  });
});

/**
 * fixup-l4c-workstate, run L4 (the review of l4c-workstate, B1 and B2): the reason after a
 * "nothing" was read by a list of words to refuse (`reasonSaysDone`: a done word and none of
 * "remain", "pending", "left" ...), the shape the review faulted in WORK_STATE; the reviewer's
 * probe of `parseHandoff` on fb20d1e read 57 of 60 reason lines that say work remains as an empty
 * list ("Nothing for the task: mostly done", "... done apart from the tests", "... done once the
 * tests are added", "... the code is written, docs next"), and such a "nothing" about the whole set
 * made the next item, real work, a note. And removing WORK_STATE removed its "none of" guard, so
 * "None of the deliverables included" read as nothing (it was work on d526f40). Now a reason counts
 * only when each of its parts says, whole, that the work is done ("both are met", "hosts.md covers
 * each of them", "nothing remains"); when unsure, a line is work left.
 */
describe("fixup-l4c-workstate, run L4: a reason after a 'nothing' counts only when each part says the work is done", () => {
  const left = (lines: string[]) =>
    parseHandoff(["Where I stopped: here.", "", "Left to do:", ...lines].join("\n"));
  const onHeading = (line: string) =>
    parseHandoff(["Where I stopped: here.", "", `Left to do: ${line}`].join("\n"));
  const work = (lines: string[]) => {
    for (const line of lines) {
      expect(left([`- ${line}`]).leftToDo, line).toEqual([line]);
      expect(onHeading(line).leftToDo, `on the heading line: ${line}`).toEqual([line]);
    }
  };

  it("a done word with a qualifier is work left: partly, mostly, half, nearly, 80%, some, two of the three", () => {
    work([
      "Nothing for the task: partly done",
      "Nothing for the task: mostly done",
      "Nothing for the task: half done",
      "Nothing for the task: nearly done",
      "Nothing for the task: almost complete",
      "Nothing for the task: 80% done",
      "Nothing for the criteria: partially met",
      "Nothing for the criteria: some are met",
      "Nothing for the criteria: two of the three are met",
      "Nothing for the criteria: most are covered",
      "Nothing more for the criteria: mostly done",
      "Nothing: mostly done",
      "Nothing the criteria require: mostly done",
      "Nothing is needed for the criteria: notes.md is written and half of it was checked",
      // Siblings: a part, a draft, one thing only.
      "Nothing for the criteria: the first part is done",
      "Nothing for the criteria: a draft is written",
      "Nothing for the criteria: only the parser is done",
      "Nothing for the criteria: 3 of 4 pages are opened",
      // Siblings: a hedge, or the main part only.
      "Nothing for the criteria: probably done",
      "Nothing for the criteria: seems done",
      "Nothing for the criteria: hopefully met",
      "Nothing for the criteria: likely met",
      "Nothing for the criteria: I think all are met",
      "Nothing for the criteria: the main parts are done",
      "Nothing for the criteria: the core is done",
      "Nothing for the criteria: the happy path is tested",
      "Nothing for the criteria: the parts I touched are done",
    ]);
  });

  it("a done word with an exception is work left: apart from, other than, save for, bar, besides, minus, aside from, short of", () => {
    work([
      "Nothing for the task: done apart from the tests",
      "Nothing for the task: done other than the README",
      "Nothing for the task: done save for the README",
      "Nothing for the task: all done bar the docs",
      "Nothing for the task: complete, minus the tests",
      "Nothing for the task: done besides the deploy",
      "Nothing for the criteria: met, apart from criterion 3",
      "Nothing for the criteria: met, aside from the README",
      "Nothing for the criteria: met, short of the deploy",
      "Nothing: done apart from the tests",
      "Nothing the brief asks for: done apart from the README",
      "Nothing is needed for the two criteria: each listed page was opened apart from one",
      // Siblings.
      "Nothing for the criteria: written without tests",
      "Nothing for the criteria: the page minus its tests is done",
    ]);
  });

  it("a done word with a condition is work left: once, after, when, if, as soon as, until, unless", () => {
    work([
      "Nothing for the task: done once the tests are added",
      "Nothing for the task: done after the deploy",
      "Nothing for the task: done when the tests pass",
      "Nothing for the task: done if the tests pass",
      "Nothing for the criteria: met as soon as CI passes",
      // Siblings.
      "Nothing for the criteria: met until the next release",
      "Nothing for the criteria: met unless the build breaks",
    ]);
  });

  it("work worded without a listed word is work left: next, later, to add, to be written, will follow, needs, is red, absent, awaiting", () => {
    work([
      "Nothing for the criteria: the code is written, docs next",
      "Nothing for the criteria: the code is done, docs come next",
      "Nothing for the criteria: code done, tests to be written",
      "Nothing for the criteria: code done, tests later",
      "Nothing for the criteria: tests done, docs to write",
      "Nothing for the criteria: code written; tests to add",
      "Nothing for the criteria: met; please run the tests",
      "Nothing for the criteria: met; the tests can be added later",
      "Nothing for the criteria: met; the tests will follow",
      "Nothing for the criteria: met; the README needs an update",
      "Nothing for the criteria: met; the README needs updating",
      "Nothing for the criteria: met; the tests require a rerun",
      "Nothing for the criteria: written; the deploy is blocked",
      "Nothing for the criteria: written; awaiting the deploy",
      "Nothing for the criteria: written; waiting on review",
      "Nothing for the criteria: written; afterwards add the tests",
      "Nothing for the criteria: written; also add the tests",
      "Nothing for the criteria: written; I would add tests next",
      "Nothing for the criteria: the parser is written; its tests are absent",
      "Nothing for the criteria: the parser is written; no tests exist",
      "Nothing for the criteria: the page is written; 2 tests are red",
      "Nothing for the criteria: the page is written; the build is red",
      "Nothing for the criteria: criteria 1 and 2 are met; criterion 3 is open",
      "Nothing for the criteria: written, but untested",
      "Nothing. The page is done; next add the tests.",
      "Nothing. The criteria are met. Next I would add tests.",
      "Nothing: the page is written, and the tests are next",
      "Nothing - the page is done, the tests are next",
      "Nothing the criteria require: the code is written; the docs come next",
      // Siblings: what is said done is nothing or no one; a future; an order inside a part.
      "Nothing for the task: nothing is done",
      "Nothing for the criteria: none of it is tested",
      "Nothing for the criteria: nobody checked",
      "Nothing for the criteria: the tests are being written",
      "Nothing for the criteria: the page will be done",
      "Nothing for the criteria: the plan lists all the tests to write",
      "Nothing for the criteria: the page gives its address next",
      "Nothing for the criteria: check that all are met",
      "Nothing — the page is done; the tests are next",
    ]);
  });

  it("a 'nothing' whose reason names work never makes a listed item a note", () => {
    for (const first of [
      "Nothing for the criteria: mostly done",
      "Nothing for the task: done apart from the tests",
      "Nothing the criteria require: the code is written; the docs come next",
      "Nothing for the criteria: the page is written; the tests come next",
    ])
      expect(left([`- ${first}`, "- Add the tests for the parser"]), first).toEqual({
        stopped: "here.",
        leftToDo: [first, "Add the tests for the parser"],
      });
  });

  it("'None of' the whole set with a participle is work, as on d526f40 (B2)", () => {
    work([
      "None of the deliverables included",
      "None of the deliverables delivered",
      "None of the requirements included",
      "None of the criteria listed",
      "None of the criteria covered",
      "None of the criteria covers",
      "None of the task's criteria included",
      "None of the brief's deliverables included",
      "None of the brief's requirements described",
      "None of the criteria mentioned",
      "None of the criteria specified",
      "None of the criteria named",
      "None of the criteria expected",
      "None of the requirements wanted",
      "None of the scope included",
      "None of the task included",
      "None of the deliverables included here",
      "None of the deliverables included now",
      "None of the criteria required",
      "None of the three deliverables included",
      "None of the two criteria listed",
      "None of the acceptance criteria included",
      // Older siblings (read as nothing on d526f40 too).
      "Nothing of the deliverables included",
      "Nothing the deliverables included",
    ]);
  });

  it("what the brief lists, covers or names, or a 'nothing' in, on or from it, is work unless a word says left", () => {
    work([
      "Nothing the task covers",
      "Nothing the brief includes",
      "None of the task covers",
      "Nothing the brief lists",
      "Nothing the task names",
      "Nothing on the task",
      "None from the task",
      "None in the brief",
      "Nothing in the brief",
      "None under the brief",
    ]);
    // With a word that says left they are nothing (l4c-workstate's general rule), and so is a
    // "nothing" for the set or within its scope (W15-14).
    for (const line of [
      "Nothing the brief lists is outstanding",
      "Nothing the brief names is needed",
      "Nothing on the task is left to do",
      "Nothing listed in the brief is left to be done",
      "Nothing outstanding against the criteria",
      "Nothing left in the brief",
      "None required by the criteria.",
      "Nothing within the scope of the brief",
      "Nothing for the task.",
    ])
      expect(left([`- ${line}`]).leftToDo, line).toEqual([]);
  });

  it("a reason whose every part says the work is done is still nothing", () => {
    for (const line of [
      // The earlier forms (W15-14, L3-research-1, L4-money-101, the bench stand-in).
      "Nothing for the criteria; both are met.",
      "Nothing is needed for the criteria: both are met.",
      "Nothing is needed for the two criteria: each listed page gives its address and was opened.",
      "Nothing is needed for the two criteria. Each listed page gives its address and was opened.",
      "None required by the brief (the file lists every page it names).",
      "Nothing the three criteria need: hosts.md covers each of them.",
      "Nothing: the criteria are met and nothing remains.",
      "Nothing is needed for the criteria: notes.md is written and each part of it was checked.",
      "Nothing is needed for the criteria: src/pairing.js is written and each part of it was checked.",
      "Nothing. Both criteria are met.",
      "Nothing left: the task is complete.",
      "Nothing left: all criteria are met",
      "Nothing: all criteria are met.",
      "None; every criterion is met",
      // Clearly finished lines the review found read as work.
      "Nothing for the criteria: all done, no work left",
      "Nothing for the criteria: all met; no steps remain",
      "Nothing for the task: complete; no outstanding items",
      // More ways to say it.
      "Nothing for the criteria: all met.",
      "Nothing for the criteria: they are all satisfied",
      "Nothing: every criterion is met.",
      "Nothing for the criteria: the work is finished and nothing remains",
      "Nothing for the criteria: all three are met, so nothing is left",
      "Nothing for the criteria; all met, no further work needed",
      "Nothing for the criteria: all met; nothing more to do",
      "Nothing for the criteria: met. The tests pass and the README is written.",
      "Nothing — all the criteria are met",
      "Nothing — the task is complete.",
      "Nothing for the criteria (all met)",
      "Nothing for the criteria: I checked each one",
      "Nothing for the criteria: all tests pass",
    ])
      expect(left([`- ${line}`]).leftToDo, line).toEqual([]);
    // The live reports still read as they did.
    expect(parseHandoff(LIVE_F4_REPORT).leftToDo).toEqual([]);
    expect(parseHandoff(LIVE_L3_REPORT).leftToDo).toEqual([]);
    expect(parseHandoff(LIVE_LC_C7_REPORT).leftToDo).toEqual([]);
  });

  it("items under a 'nothing' on the heading line are read: a note beside a whole-set 'nothing', work beside a bare one", () => {
    // Before, a heading line that read as nothing dropped every item under it.
    expect(
      parseHandoff(
        "Where I stopped: here.\n\nLeft to do: nothing the criteria require.\n- Add the tests for the parser",
      ),
    ).toEqual({ stopped: "here.", leftToDo: [], optional: ["Add the tests for the parser"] });
    expect(
      parseHandoff("Where I stopped: here.\n\nLeft to do: nothing\n- write the tests"),
    ).toEqual({ stopped: "here.", leftToDo: ["write the tests"] });
    expect(
      parseHandoff(
        "Where I stopped: here.\n\nLeft to do: Nothing for the criteria: mostly done\n- Add the tests for the parser",
      ).leftToDo,
    ).toEqual(["Nothing for the criteria: mostly done", "Add the tests for the parser"]);
    // A list after a blank line below a "nothing" is another part of the report.
    expect(
      parseHandoff("Where I stopped: here.\n\nLeft to do: nothing\n\n- a list of something else"),
    ).toEqual({ stopped: "here.", leftToDo: [] });
  });

  describe("through the composed runtime", () => {
    const clock = new SimulatedClock("2026-11-23T06:00:00Z");
    const home = mkdtempSync(join(tmpdir(), "fr-fixup-l4c-workstate-"));
    const demoted = "Write the round robin page";
    const noneOf = "Write the standings page";
    const DEMOTED_REPORT = [
      "Wrote `round-robin.html` with the schedule.",
      "",
      "Where I stopped: `round-robin.html` is written. The tests are not.",
      "",
      "Left to do:",
      "- Nothing for the criteria: the page is written; the tests come next",
      "- Add the tests for the parser",
    ].join("\n");
    const NONE_OF_REPORT = [
      "Started `standings.html`.",
      "",
      "Where I stopped: the table's frame is in `standings.html`.",
      "",
      "Left to do:",
      "- None of the deliverables included",
    ].join("\n");
    const calls: ModelRequest[] = [];
    const fake = new FakeProvider({
      clock,
      latency: "none",
      onNoMatch: "echo",
      replies: [
        submitReply({}, { times: Number.POSITIVE_INFINITY }),
        closingReply(),
        ...works(demoted, 30_000, DEMOTED_REPORT),
        ...works(noneOf, 30_000, NONE_OF_REPORT),
      ],
    });
    const stream = fake.stream.bind(fake);
    fake.stream = (r) => {
      calls.push({ ...r, messages: structuredClone(r.messages) });
      return stream(r);
    };
    let rt: RuntimeApp;
    let req: Req;
    beforeAll(async () => {
      ({ rt, req } = await compose(home, clock, fake));
    }, 120_000);
    afterAll(async () => {
      if (rt) {
        await settleSessions(rt);
        await rt.close();
      }
      removeHomes([home]);
    });

    const cardsOf = async (taskId: string) =>
      ((await (await req("/inbox")).json()) as { requests: Json[] }).requests
        .filter((q) => q.taskId === taskId)
        .map((q) => [q.title, q.options]);

    it("a reason that names work keeps the item after it work: the task pauses with 2 things left and its Continue card; it is not reviewed", async () => {
      const r = await runOne(req, rt, demoted, { budgetUsdMicro: 190_000 });
      expect(calls.filter(coderOn(demoted)).find(heardWrapUp)).toBeDefined();
      expect((await rt.store.task.mustGet(r.taskId)).status).toBe("needs_human");
      expect(await rt.store.review.latestForTask(r.taskId)).toBeUndefined();
      expect(r.runs.map((x) => x.outcome)).toEqual(["paused"]);
      expect(handoffOf(r.runs[0]?.artifacts)).toEqual({
        stopped: "`round-robin.html` is written. The tests are not.",
        leftToDo: [
          "Nothing for the criteria: the page is written; the tests come next",
          "Add the tests for the parser",
        ],
        stoppedBy: "wrap_up",
      });
      expect(r.view.display).toMatchObject({ label: "Paused before its budget ran out" });
      const said = lines(r.events);
      expect(
        said.filter((l) => l.startsWith(`"${demoted}" paused before its budget`)),
        said.join(" | "),
      ).toEqual([
        // A01 (ADR 0008): whole centimes toward zero (before, half-up: CHF 0.10 and CHF 0.04).
        '"Write the round robin page" paused before its budget of CHF 0.15 ran out: it spent CHF 0.09 and listed 2 things left to do; CHF 0.03 is kept for its review.',
      ]);
      expect(await cardsOf(r.taskId)).toEqual([
        [
          '"Write the round robin page" paused before its budget ran out',
          ["Continue (CHF 0.16 more)", "Cancel task"],
        ],
      ]);
    }, 60_000);

    it("'None of the deliverables included' pauses with one thing left and its Continue card; it is not reviewed", async () => {
      const r = await runOne(req, rt, noneOf, { budgetUsdMicro: 190_000 });
      expect(calls.filter(coderOn(noneOf)).find(heardWrapUp)).toBeDefined();
      expect((await rt.store.task.mustGet(r.taskId)).status).toBe("needs_human");
      expect(await rt.store.review.latestForTask(r.taskId)).toBeUndefined();
      expect(r.runs.map((x) => x.outcome)).toEqual(["paused"]);
      expect(handoffOf(r.runs[0]?.artifacts)).toEqual({
        stopped: "the table's frame is in `standings.html`.",
        leftToDo: ["None of the deliverables included"],
        stoppedBy: "wrap_up",
      });
      const said = lines(r.events);
      expect(
        said.filter((l) => l.startsWith(`"${noneOf}" paused before its budget`)),
        said.join(" | "),
      ).toEqual([
        // A01 (ADR 0008): whole centimes toward zero (before, half-up: CHF 0.10 and CHF 0.04).
        '"Write the standings page" paused before its budget of CHF 0.15 ran out: it spent CHF 0.09 and listed one thing left to do; CHF 0.03 is kept for its review.',
      ]);
      expect(await cardsOf(r.taskId)).toEqual([
        [
          '"Write the standings page" paused before its budget ran out',
          ["Continue (CHF 0.16 more)", "Cancel task"],
        ],
      ]);
    }, 60_000);
  });
});

/**
 * l4-money-pause, run L4 (L4-money-103, live check 4's L3-run-10): under a project budget of
 * CHF 0.06 the writer's start line said "This run may spend CHF 1.20: before a step that could
 * take it past CHF 0.96 it is told to wrap up ..."; the project's budget then stopped it with no
 * wrap-up. A run's cap includes what the project's budget and the month's cap still allow, at
 * their stop lines, so it hears its wrap-up inside the limit that would stop it and pauses with
 * its work kept; nothing passes the limit.
 */
describe("l4-money-pause, run L4: a run under the project's budget or the month's cap hears its wrap-up inside it (L4-money-103)", () => {
  const homes: string[] = [];
  const opened: RuntimeApp[] = [];
  afterAll(async () => {
    for (const rt of opened) {
      await settleSessions(rt);
      await rt.close().catch(() => undefined);
    }
    removeHomes(homes);
  });

  async function open(stamp: string) {
    const clock = new SimulatedClock(stamp);
    const home = mkdtempSync(join(tmpdir(), "fr-l4-money-103-"));
    homes.push(home);
    const calls: ModelRequest[] = [];
    const fake = new FakeProvider({
      clock,
      latency: "none",
      onNoMatch: "echo",
      replies: [
        submitReply({}, { times: Number.POSITIVE_INFINITY }),
        closingReply(),
        ...works("Club history", 5_000, LEFT),
      ],
    });
    const stream = fake.stream.bind(fake);
    fake.stream = (r) => {
      calls.push({ ...r, messages: structuredClone(r.messages) });
      return stream(r);
    };
    const w = await compose(home, clock, fake);
    opened.push(w.rt);
    return { ...w, calls };
  }

  /** What the run spent in all, its reviews included (none: it paused). */
  const spentOf = async (rt: RuntimeApp, taskId: string) =>
    (await rt.store.run.forTask(taskId)).reduce((s, r) => s + r.cost_usd_micro, 0);

  it("a project budget of USD 0.075 (CHF 0.06): the start line names what is left of it, the run hears its wrap-up and pauses there with its work kept; no hard stop, nothing past the budget", async () => {
    const w = await open("2026-11-17T08:00:00Z");
    const r = await runOne(w.req, w.rt, "Club history", {
      projectBudgetUsdMicro: 75_000,
      sessionBudgetUsdMicro: 2_000_000,
    });
    const said = lines(r.events);
    const start = said.find((l) => l.startsWith("This run may spend")) ?? "";
    // The whole line as GET /sessions/:id/events gives it (review of L4-money-103: a prefix
    // match let a line cut at 200 characters pass).
    // A01 (ADR 0008): what is left of the project's CHF 0.06 once the session planned is under
    // CHF 0.06, said in the whole centimes it holds (before, half-up: "may spend CHF 0.06 ... past
    // CHF 0.05"); a figure of what may be spent is never more than it is.
    expect(start).toBe(
      "This run may spend CHF 0.05, the rest of the project's budget: it is told to wrap up before a step could pass CHF 0.04, keeping at least CHF 0.01 to finish.",
    );
    // It heard the wrap-up, inside the project's budget.
    expect(w.calls.filter(coderOn("Club history")).some(heardWrapUp)).toBe(true);
    expect(r.runs.map((x) => x.outcome)).toEqual(["paused"]);
    expect(handoffOf(r.runs[0]?.artifacts ?? [])?.stoppedBy).toBe("wrap_up");
    expect(await spentOf(w.rt, r.taskId)).toBeLessThanOrEqual(75_000);
    // What the person reads: the run paused before the project's budget ran out.
    const card = ((await (await w.req("/inbox")).json()) as { requests: Json[] }).requests.find(
      (q) => q.taskId === r.taskId && q.status === "open",
    );
    expect(card?.title).toBe('"Club history" paused before the project\'s budget ran out');
    expect(said.join(" | ")).toMatch(
      /"Club history" paused before the project's budget of CHF 0\.06 ran out: it spent CHF [\d.]+ and listed 2 things left to do\./,
    );
  }, 60_000);

  it("the same under this month's cap: what is left of it caps the run", async () => {
    const w = await open("2026-11-17T09:00:00Z");
    await setMonthlyCapChf(w.rt, 0.06);
    const r = await runOne(w.req, w.rt, "Club history");
    const said = lines(r.events);
    const start = said.find((l) => l.startsWith("This run may spend")) ?? "";
    // A01 (ADR 0008): the same, in whole centimes toward zero (before: CHF 0.06 and CHF 0.05).
    expect(start).toBe(
      "This run may spend CHF 0.05, the rest of this month's cap: it is told to wrap up before a step could pass CHF 0.04, keeping at least CHF 0.01 to finish.",
    );
    expect(r.runs.map((x) => x.outcome)).toEqual(["paused"]);
    expect(await spentOf(w.rt, r.taskId)).toBeLessThanOrEqual(75_000);
    const card = ((await (await w.req("/inbox")).json()) as { requests: Json[] }).requests.find(
      (q) => q.taskId === r.taskId && q.status === "open",
    );
    expect(card?.title).toBe('"Club history" paused before this month\'s cap ran out');
  }, 60_000);
});

/**
 * l4-money-pause, run L4 (review of L4-money-103): under an outer limit with its review's room
 * kept, the start line ran past the session log's 200 characters and lost its reserve on screen
 * ("... it is told to wrap up, keeping a reserve of…"). Every form is whole: one sentence, at
 * most 200 characters, with every figure (design §3.7, §5.1).
 */
describe("l4-money-pause, run L4: an outer limit's start line is whole, with every figure (L4-money-103)", () => {
  const chf = (usdMicro: number) => `CHF ${((usdMicro * 0.8) / 1_000_000).toFixed(2)}`;

  it("the project's budget with its review's room kept: the exact line", () => {
    expect(budgetLineWords(wrapUpLineOf(37_500, 5_000), chf, 37_500, "project")).toBe(
      "This run may spend CHF 0.03, the rest of the project's budget after CHF 0.03 for its review: it is told to wrap up before a step could pass CHF 0.02, keeping at least CHF 0.01 to finish.",
    );
    expect(budgetLineWords(wrapUpLineOf(75_000, 5_000), chf, 0, "project")).toBe(
      "This run may spend CHF 0.06, the rest of the project's budget: it is told to wrap up before a step could pass CHF 0.05, keeping at least CHF 0.01 to finish.",
    );
    // R0-16 (U-116): the month's form with nothing kept for a review, which "Members map" said at
    // 90% of the cap before no new task started past the 80% line.
    expect(budgetLineWords(wrapUpLineOf(12_500, 7_500), chf, 0, "month")).toBe(
      "This run may spend CHF 0.01, the rest of this month's cap: too little to wrap up (two steps may cost CHF 0.01), so it pauses and keeps its work.",
    );
    expect(budgetLineWords(wrapUpLineOf(25_000, 20_000), chf, 12_500, "month")).toBe(
      "This run may spend CHF 0.02, the rest of this month's cap after CHF 0.01 for its review: too little to wrap up (two steps may cost CHF 0.03), so it pauses and keeps its work.",
    );
    expect(budgetLineWords(wrapUpLineOf(25_000, 45_000), chf, 12_500, "project")).toBe(
      "This run may spend CHF 0.02, the rest of the project's budget after CHF 0.01 for its review: less than its first step may cost (CHF 0.04), so it pauses before that step.",
    );
  });

  it("no form of the line passes 200 characters, and none is cut", () => {
    const caps = [25_000, 37_500, 60_000, 75_000, 99_000, 400_000, 1_500_000, 12_500_000];
    const firsts = [20_000, 45_000, 60_000, 150_000, 400_000, 2_000_000, 30_000_000];
    const long: string[] = [];
    // A task's own budget keeps at least a centime for its review; an outer limit's room can be
    // less (what the limit still leaves).
    for (const cap of [...caps, 125_000_000])
      for (const first of firsts)
        for (const outer of [undefined, "project", "month"] as const)
          for (const room of outer ? [0, 500, 5_000, 12_500, cap] : [0, 12_500, cap]) {
            const s = budgetLineWords(wrapUpLineOf(cap, first), chf, room, outer);
            if (s.length > 200 || s.includes("…")) long.push(`${s.length}: ${s}`);
          }
    expect(long).toEqual([]);
  });
});

/**
 * l4-money-pause, run L4 (L4-money-106, live check 4's L3-research-2): the writer's one-file reply
 * was cut off at its length limit before it said anything, CHF 0.05 spent and nothing written.
 * The log went from "read README.md" to "Told the writer to wrap up" with no line for it, and
 * the next request said only "Answer again, more briefly." Through the runner and the executor
 * the daemon uses: the cut reply has its line with its CHF, and a run that can write files hears
 * the one-file-per-call note.
 */
describe("l4-money-pause, run L4: a reply cut off at its length limit has its line and the file-writing note (L4-money-106)", () => {
  const homes: string[] = [];
  const opened: RuntimeApp[] = [];
  afterAll(async () => {
    for (const rt of opened) {
      await settleSessions(rt);
      await rt.close().catch(() => undefined);
    }
    removeHomes(homes);
  });

  const TITLE = "Cut page";
  const REPORT =
    "Summary: my reply was cut off before the page was written.\n\nWhere I stopped: nothing is written yet.\n\nLeft to do:\n- write cut-page.html";
  const ranATool = (r: ModelRequest) =>
    r.messages.some(
      (m) => Array.isArray(m.content) && m.content.some((b) => b.type === "tool_result"),
    );
  const toldCut = (r: ModelRequest) =>
    JSON.stringify(r.messages).includes("Your last reply was cut off");

  it("call 1 looks at the folder, call 2 is cut off before it says anything (all its max_tokens used), call 3 reports: the log has one line for the cut with its CHF, between the folder line and the next, and the next request carries the file-writing note", async () => {
    const clock = new SimulatedClock("2026-11-17T10:00:00Z");
    const home = mkdtempSync(join(tmpdir(), "fr-l4-money-106-"));
    homes.push(home);
    const calls: ModelRequest[] = [];
    // The cut reply uses all of its output limit, as live check 4's did (6308 of 6308).
    const cut: { text: string; stopReason: "max_tokens"; usage: Record<string, number> } = {
      text: "",
      stopReason: "max_tokens",
      usage: { input_tokens: 1_000, output_tokens: 0 },
    };
    const fake = new FakeProvider({
      clock,
      latency: "none",
      onNoMatch: "echo",
      replies: [
        submitReply({}, { times: Number.POSITIVE_INFINITY }),
        closingReply(),
        textReply(REPORT, {
          when: (r: ModelRequest) => coderOn(TITLE)(r) && toldCut(r),
          times: Number.POSITIVE_INFINITY,
          usage: { input_tokens: 1_000, output_tokens: 60 },
        }),
        { when: (r: ModelRequest) => coderOn(TITLE)(r) && ranATool(r), reply: cut, times: 1 },
        toolReply("list_dir", { path: "." }, "Looking at the folder.", {
          when: coderOn(TITLE),
          times: 1,
          usage: { input_tokens: 1_000, output_tokens: 10 },
        }),
      ],
    });
    const stream = fake.stream.bind(fake);
    fake.stream = (r) => {
      if (coderOn(TITLE)(r) && ranATool(r) && !toldCut(r))
        cut.usage = { input_tokens: 1_000, output_tokens: r.max_tokens ?? 0 };
      calls.push({ ...r, messages: structuredClone(r.messages) });
      return stream(r);
    };
    const w = await compose(home, clock, fake);
    opened.push(w.rt);
    const r = await runOne(w.req, w.rt, TITLE, { budgetUsdMicro: 40_000 });
    const mine = calls.filter(coderOn(TITLE));
    expect(mine.length, JSON.stringify(mine.map((c) => c.max_tokens))).toBe(3);
    const cutMax = mine[1]?.max_tokens ?? 0;
    // What the cut call cost, as the ledger booked it (every call is paid for, U-085).
    const said = lines(r.events);
    const folder = said.indexOf("looked at the folder");
    const at = said.findIndex((l) => l.includes("reply was cut off"));
    expect(folder, said.join(" | ")).toBeGreaterThanOrEqual(0);
    expect(at, said.join(" | ")).toBeGreaterThan(folder);
    expect(said.filter((l) => l.includes("reply was cut off"))).toHaveLength(1);
    // The line's CHF is the cut call's own cost: its input and its whole output limit, one
    // micro-USD a token, at the default CHF 0.80 a dollar.
    const cost = ((1_000 + cutMax) * 0.8) / 1_000_000;
    expect(cutMax).toBeGreaterThan(4_096);
    expect(said[at]).toBe(
      `The coder's reply was cut off at its length limit, so nothing of it could be used (CHF ${cost.toFixed(2)}); it was asked again.`,
    );
    // The next request carries the file-writing note, word for word (before: "Answer again,
    // more briefly.").
    expect(JSON.stringify(mine[2]?.messages.at(-1))).toContain(
      `Your last reply was cut off at the output limit (${cutMax} tokens) before it said anything, and nothing of it was used. Send less in one reply: one file per call, short enough to fit.`,
    );
    expect(JSON.stringify(mine[2]?.messages)).not.toContain("Answer again, more briefly");
  }, 60_000);

  it("the line's three forms and the note's, word for word", () => {
    const chf = (usdMicro: number) => `CHF ${((usdMicro * 0.8) / 1_000_000).toFixed(2)}`;
    expect(replyCutWords("writer", { kept: 0, costUsdMicro: 65_244, retry: true }, chf)).toBe(
      "The writer's reply was cut off at its length limit, so nothing of it could be used (CHF 0.05); it was asked again.",
    );
    expect(replyCutWords("coder", { kept: 2, costUsdMicro: 65_244, retry: true }, chf)).toBe(
      "The coder's reply was cut off at its length limit (CHF 0.05): the call it was writing did not run, and it was asked to make it again.",
    );
    expect(replyCutWords("coder", { kept: 0, costUsdMicro: 2_000, retry: false }, chf)).toBe(
      "The coder's reply was cut off at its length limit again, so nothing of it could be used (less than CHF 0.01).",
    );
    // A run that cannot write files is still asked to answer more briefly.
    expect(cutOffNote(6_308, "before it said anything", false)).toBe(
      "Your last reply was cut off at the output limit (6308 tokens) before it said anything, and nothing of it was used. Answer again, more briefly.",
    );
    expect(cutOffNote(6_308, "before it said anything", false, true)).toBe(
      "Your last reply was cut off at the output limit (6308 tokens) before it said anything, and nothing of it was used. Send less in one reply: one file per call, short enough to fit.",
    );
  });
});

/**
 * fixup-w8-l4-leftovers, wave 8 (L4i-left-28, the review's blocking item 2): a run under the
 * project's budget is capped at what is left of it, less its review's reserve, so the budget is
 * never passed; a hard stop there said '"Write the heron page" paused at the project's budget of
 * CHF 0.06' in the result, the session's task row, the Sessions row and the card, beside "Ended
 * before the project's budget of CHF 0.06 ran out." with half of it unspent, and the notification
 * said "stopped at the project's budget". One wording now: paused before the budget ran out.
 */
describe("w8-l4-leftovers, wave 8: a hard stop under the project's budget says it paused before the budget ran out (L4i-left-28)", () => {
  const clock = new SimulatedClock("2026-11-02T09:00:00Z");
  const home = mkdtempSync(join(tmpdir(), "fr-budget-outer-hard-"));
  const calls: ModelRequest[] = [];
  const fake = new FakeProvider({
    clock,
    latency: "none",
    onNoMatch: "echo",
    replies: [
      submitReply({}, { times: Number.POSITIVE_INFINITY }),
      closingReply(),
      // Each call is CHF 0.004: the second one's worst case meets what is left under the
      // project's budget once its review's reserve is kept.
      ...works("Write the heron page", 5_000, LEFT),
      textReply("Wrote owl.html.\n\nLeft to do: nothing", {
        when: coderOn("Write the owl page"),
        times: Number.POSITIVE_INFINITY,
      }),
    ],
  });
  const stream = fake.stream.bind(fake);
  fake.stream = (r) => {
    calls.push({ ...r, messages: structuredClone(r.messages) });
    return stream(r);
  };
  let rt: RuntimeApp;
  let req: Req;
  beforeAll(async () => {
    ({ rt, req } = await compose(home, clock, fake));
  }, 120_000);
  afterAll(async () => {
    await settleSessions(rt);
    await rt?.close();
    removeHomes([home]);
  });

  it("the card, the row, the result, the Sessions row and the notification say it paused before the budget ran out", async () => {
    const r = await runOne(req, rt, "Write the heron page", {
      budgetUsdMicro: 2_000_000,
      projectBudgetUsdMicro: 12_500,
      projectName: "Bird notes",
    });
    const heron = await rt.store.task.mustGet(r.taskId);
    expect(heron.status).toBe("needs_human");
    // A hard stop, not a wrap-up, and its review never ran: the case the words were wrong for.
    expect(r.runs.at(-1)?.outcome).toBe("budget_exceeded");
    expect(handoffOf(r.runs.at(-1)?.artifacts)?.stoppedBy).toBe("budget");
    const spent = (await rt.store.costLedger.sum({ projectId: r.projectId })).usd_micro;
    expect(spent).toBeLessThan(12_500);
    // Its card and its reason.
    const cards = ((await (await req("/inbox")).json()) as { requests: Json[] }).requests.filter(
      (q) => q.taskId === r.taskId && q.status === "open",
    );
    expect(cards.map((c) => c.title)).toEqual([
      '"Write the heron page" paused before the project\'s budget ran out',
    ]);
    expect(heron.reason).toBe(
      '"Write the heron page" paused before the project\'s budget ran out.',
    );
    // Its row on the Tasks tab.
    expect(r.view.display).toMatchObject({ label: "Paused before the project's budget ran out" });
    // The session's result, as the session page and the Overview's Last result show it.
    const summary = String(r.session.summary);
    expect(summary).toContain(
      '"Write the heron page" paused before the project\'s budget of CHF 0.01 ran out: it is ready again once you raise that budget, for your next Start.',
    );
    expect(summary).not.toMatch(/paused at the project's budget/);
    // The session's task row (GET /sessions/:id/tasks).
    const here = (await (await req(`/sessions/${r.sessionId}/tasks`)).json()) as {
      tasks: Json[];
    };
    expect(here.tasks.find((t) => t.id === r.taskId)?.here).toBe(
      "Paused before the project's budget of CHF 0.01 ran out",
    );
    // The Sessions row's first line.
    const list = (await (await req(`/projects/${r.projectId}/sessions`)).json()) as {
      rows: Json[];
    };
    expect(list.rows.find((x) => x.id === r.sessionId)?.gist).toBe(
      '"Write the heron page" paused before the project\'s budget of CHF 0.01 ran out.',
    );
    // Every notification it sent.
    const notes = (
      (await (await req("/notifications/recent?limit=200")).json()) as { notifications: Json[] }
    ).notifications.filter((n) => String(n.title).startsWith("Bird notes"));
    expect(notes.length).toBeGreaterThan(0);
    expect(notes.map((n) => `${n.title} ${n.body}`).join(" | ")).not.toMatch(
      /paused at the project's budget|stopped at the project's budget/,
    );
  }, 120_000);
});

/**
 * w8i-redo-minor-b, wave 8 (W8i-tc-replycut, W8e-left-66 c): a run whose reply was cut off at its
 * length limit and that then stopped at a budget left a card that never named the cut: live check
 * 4's writer paid CHF 0.05 for a reply nothing of which could be used, and its card read only "It
 * stopped before it wrote anything." Through the runner and the executor the daemon uses: the
 * card (GET /inbox) names the cut and what it cost.
 */
describe("w8i-redo-minor-b, wave 8: the budget card names a reply that was cut off (W8i-tc-replycut)", () => {
  const homes: string[] = [];
  const opened: RuntimeApp[] = [];
  afterAll(async () => {
    for (const rt of opened) {
      await settleSessions(rt);
      await rt.close().catch(() => undefined);
    }
    removeHomes(homes);
  });

  const TITLE = "Cut heron page";
  const ranATool = (r: ModelRequest) =>
    r.messages.some(
      (m) => Array.isArray(m.content) && m.content.some((b) => b.type === "tool_result"),
    );

  it("call 1 looks at the folder, call 2 is cut off before it says anything, the project's budget refuses the next: the card says the cut and its CHF", async () => {
    const clock = new SimulatedClock("2026-12-03T10:00:00Z");
    const home = mkdtempSync(join(tmpdir(), "fr-w8i-replycut-"));
    homes.push(home);
    const calls: ModelRequest[] = [];
    const cut: { text: string; stopReason: "max_tokens"; usage: Record<string, number> } = {
      text: "",
      stopReason: "max_tokens",
      usage: { input_tokens: 1_000, output_tokens: 0 },
    };
    const fake = new FakeProvider({
      clock,
      latency: "none",
      onNoMatch: "echo",
      replies: [
        submitReply({}, { times: Number.POSITIVE_INFINITY }),
        closingReply(),
        { when: (r: ModelRequest) => coderOn(TITLE)(r) && ranATool(r), reply: cut, times: 9 },
        toolReply("list_dir", { path: "." }, "Looking at the folder.", {
          when: coderOn(TITLE),
          times: 1,
          usage: { input_tokens: 1_000, output_tokens: 10 },
        }),
      ],
    });
    const stream = fake.stream.bind(fake);
    fake.stream = (r) => {
      if (coderOn(TITLE)(r) && ranATool(r))
        cut.usage = { input_tokens: 1_000, output_tokens: r.max_tokens ?? 0 };
      calls.push({ ...r, messages: structuredClone(r.messages) });
      return stream(r);
    };
    // The project's room is sized for three calls of a coder without helpers: since HL-22 the
    // daemon offers them by default, and the coder's Helpers section and ask_helper's definition
    // make the third call's worst case pass the room (the start check then refuses it). U-114's
    // brief line (git there reads only) made each call a little larger: 12,800 (12,500 before).
    const w = await compose(home, clock, fake, { FORERUNNER_HELPERS: "0" });
    opened.push(w.rt);
    const r = await runOne(w.req, w.rt, TITLE, {
      budgetUsdMicro: 2_000_000,
      projectBudgetUsdMicro: 12_800,
      projectName: "Cut birds",
    });
    const mine = calls.filter(coderOn(TITLE));
    // Call 1 looked; calls 2 and 3 were cut, each paid for (its input and its whole limit).
    expect(mine.map((c) => c.max_tokens)).toEqual([4_096, 4_096, 4_096]);
    expect((await w.rt.store.task.mustGet(r.taskId)).status).toBe("needs_human");
    expect(r.runs.map((x) => x.outcome)).toEqual(["budget_exceeded"]);
    const said = lines(r.events);
    expect(said.filter((l) => l.includes("reply was cut off"))).toHaveLength(2);
    // The run's handoff carries the cuts and what they cost: (1,000 + 4,096) micro-USD each.
    expect(handoffOf(r.runs[0]?.artifacts)?.replyCut).toEqual({
      times: 2,
      costUsdMicro: 2 * 5_096,
    });
    const cards = ((await (await w.req("/inbox")).json()) as { requests: Json[] }).requests.filter(
      (q) => q.taskId === r.taskId && q.status === "open",
    );
    expect(cards.map((c) => [c.title, c.body, c.lists ?? null])).toEqual([
      [
        '"Cut heron page" paused before the project\'s budget ran out',
        // Before: "It stopped before it wrote anything. Ready again once ...", no word of the
        // two replies the run paid for. The body stays two sentences (design section 5 rule 1;
        // review fixup B2: it was three, the cut first); the cut is where it stopped.
        "It stopped before it wrote anything. Ready again once you raise the project's budget in Settings; it runs at your next Start.",
        [
          {
            label: "Where it stopped",
            // A01 (ADR 0008): the two cut replies cost under a centime together (before, half-up:
            // "(CHF 0.01)").
            items: ["Two of its replies were cut off at their length limit (less than CHF 0.01)."],
          },
        ],
      ],
    ]);
  }, 60_000);

  // Review fixup (B2): every card body that names a cut stays within two sentences, whatever
  // else its first sentence says (the spend, the checks), and the cut is said once, in the list.
  it("the card's words: the cut under 'Where it stopped' with or without a spend sentence; the body at most two sentences", () => {
    const base = {
      key: "task:budget_stop",
      source: "project",
      task_title: "Cut heron page",
      title: '"Cut heron page" paused before the project\'s budget ran out',
      done: null,
      left: [],
      chf_per_usd: 0.8,
      reply_cut: { times: 2, cost_usd_micro: 87_500 },
    };
    const cut = {
      label: "Where it stopped",
      items: ["Two of its replies were cut off at their length limit (CHF 0.07)."],
    };
    const sentences = (body: string | null) =>
      (body ?? "").split(/(?<=[.!?])\s+(?=[A-Z"])/).filter(Boolean).length;
    for (const card of [
      base,
      // A session's budget: the first sentence is the spend ("This session's budget was ...").
      { ...base, source: "session", stopped_by: "wrap_up", cap_usd_micro: 500_000 },
      // The checks' clause joins the first sentence.
      { ...base, kept_checks: { passed: [], failed: ["test"] } },
    ]) {
      const words = requestWords(
        {
          id: "r1",
          kind: "approval",
          why: "paused",
          steps: [],
          options: ["Continue", "Cancel task"],
          status: "open",
          answer: null,
          change_card: card,
        } as never,
        { heldWork: false },
      );
      expect(words.lists, JSON.stringify(card)).toEqual([cut]);
      expect(sentences(words.body), words.body ?? "").toBeLessThanOrEqual(2);
      expect(words.body ?? "").not.toContain("cut off");
    }
  });
});

/**
 * w8j-chf-budgets, wave 8 (W8j-chf-wrapup): the wrap-up line follows the budget's CHF. A run's
 * cap is the task's CHF budget at the day's rate (the store builds the USD); its reserve is a
 * share of that cap (or two steps' price) and its line the cap less the reserve, so the amounts
 * the session log names read back as that CHF at every rate, and the wrap-up message's share
 * ("used 50% of what it may spend") is the same share of the CHF.
 */
describe("w8j-chf-budgets, wave 8: the wrap-up line follows the budget's CHF", () => {
  const roundHalfUp = (n: number) => Math.sign(n) * Math.floor(Math.abs(n) + 0.5 + 1e-7);
  for (const rate of [0.7, 0.8, 1.25]) {
    it(`a task budget of CHF 2.00 at ${rate}: may spend CHF 2.00, wraps up past CHF 1.60, keeps CHF 0.40; half spent is 50%`, async () => {
      const { budgetAt, budgetUsdOfChf } = await import("@forerunner/state/budget-chf");
      const cap = budgetAt({ budget_usd_micro: 0, budget_chf_micro: 2_000_000 }, rate).usdMicro;
      const chf = (usdMicro: number) =>
        `CHF ${(roundHalfUp(usdMicro * rate) / 1_000_000).toFixed(2)}`;
      expect(budgetLineWords(wrapUpLineOf(cap, 10_000), chf)).toBe(
        "This run may spend CHF 2.00: before a step that could take it past CHF 1.60 it is told to wrap up, keeping at least CHF 0.40 to finish.",
      );
      expect(wrapUpText(budgetUsdOfChf(1_000_000, rate), cap)).toContain(
        "this run has used 50% of what it may spend",
      );
    });
  }
});

/**
 * w8j-chf-budgets, wave 8 (W8i-mb-cutround): the paused card's figure for the replies cut off at
 * their length limit is the exact sum of what those calls cost, rounded once. Two cut calls of
 * CHF 0.006 each (a run asks again at most twice, `CUT_OFF_RETRIES`; a third cut ends the run
 * instead of pausing it): the session log says each one's own figure, "less than CHF 0.01" each
 * (A01: whole centimes toward zero; before, CHF 0.01 each, rounded half-up); the card says the two
 * together, CHF 0.012, as CHF 0.01.
 * It passed when written: the handoff's `replyCut.costUsdMicro` adds the calls' exact micro-USD and
 * the card's words round that sum once. The case keeps it so.
 */
describe("w8j-chf-budgets, wave 8: the card's cut-replies figure is the exact sum, rounded once", () => {
  const homes: string[] = [];
  const opened: RuntimeApp[] = [];
  afterAll(async () => {
    for (const rt of opened) {
      await settleSessions(rt);
      await rt.close().catch(() => undefined);
    }
    removeHomes(homes);
  });

  const TITLE = "Cut heron table";
  const ranATool = (r: ModelRequest) =>
    r.messages.some(
      (m) => Array.isArray(m.content) && m.content.some((b) => b.type === "tool_result"),
    );

  it("two replies cut off at USD 0.0075 (CHF 0.006) each: each log line says less than CHF 0.01, the card CHF 0.01 for both", async () => {
    const clock = new SimulatedClock("2026-12-03T10:00:00Z");
    const home = mkdtempSync(join(tmpdir(), "fr-w8j-cutround-"));
    homes.push(home);
    // Flat pricing (one token is one micro-USD): each cut call costs 3,404 + 4,096 = 7,500.
    const cut = {
      text: "",
      stopReason: "max_tokens" as const,
      usage: { input_tokens: 3_404, output_tokens: 4_096 },
    };
    const fake = new FakeProvider({
      clock,
      latency: "none",
      onNoMatch: "echo",
      replies: [
        submitReply({}, { times: Number.POSITIVE_INFINITY }),
        closingReply(),
        { when: (r: ModelRequest) => coderOn(TITLE)(r) && ranATool(r), reply: cut, times: 9 },
        toolReply("list_dir", { path: "." }, "Looking at the folder.", {
          when: coderOn(TITLE),
          times: 1,
          usage: { input_tokens: 1_000, output_tokens: 10 },
        }),
      ],
    });
    const w = await compose(home, clock, fake);
    opened.push(w.rt);
    const r = await runOne(w.req, w.rt, TITLE, {
      budgetUsdMicro: 2_000_000,
      projectBudgetUsdMicro: 20_000,
      projectName: "Cut tables",
    });
    expect((await w.rt.store.task.mustGet(r.taskId)).status).toBe("needs_human");
    expect(handoffOf(r.runs[0]?.artifacts)?.replyCut).toEqual({
      times: 2,
      costUsdMicro: 2 * 7_500,
    });
    const said = lines(r.events).filter((l) => l.includes("reply was cut off"));
    expect(said).toHaveLength(2);
    // A01 (ADR 0008): CHF 0.006 holds no whole centime (before, half-up: "(CHF 0.01)" each, CHF
    // 0.02 for two lines beside the card's CHF 0.01 for both).
    for (const l of said) expect(l).toContain("(less than CHF 0.01)");
    const cards = ((await (await w.req("/inbox")).json()) as { requests: Json[] }).requests.filter(
      (q) => q.taskId === r.taskId && q.status === "open",
    );
    expect(cards.map((c) => c.lists ?? null)).toEqual([
      [
        {
          label: "Where it stopped",
          items: ["Two of its replies were cut off at their length limit (CHF 0.01)."],
        },
      ],
    ]);
  }, 60_000);
});

/**
 * F7 (task Q of the real project, 2026-12-12), through the runner, the executor and the routes
 * the person reads, on an API key (the Messages API stand-in with its prompt cache and its web
 * search, so the runtime prices Sonnet 5.5 as it does live): a researcher with a CHF 0.48 task
 * budget searches, reads page after page, and its context grows. Before, the call that dropped
 * the search offer was priced as if the cache held, was also its wrap-up, cost twice the reserve,
 * and the run stopped at its budget: "It stopped before it wrote anything." Continue did it again.
 * The review of 2026-12-13 added a task of CHF 0.70 whose researcher searches twice on every call
 * the offer stands and reads eight pages a step: the call after its last offered one is far larger
 * than the call that decided the offer, and the drop must still come before the wrap-up (priced
 * at the size of the call that decided it, the drop was the wrap-up here: a rewrite of USD 0.19).
 */
describe("F7: a researcher whose context grew wraps up in time and writes its file", () => {
  const KEY = ["sk-ant-api03-", "f7-research-", "7".repeat(40)].join(""); // not-a-secret
  const FILE = "docs/calendar-research.md";
  /** Task Q: CHF 0.48 at the default rate, one search, then two on the fourth offered call. */
  const Q = { title: "Find what calendar files need", usd: 600_000, plan: [1, 0, 0, 2], pages: 4 };
  /** CHF 0.70 at the default rate, two searches on every offered call, eight pages a step. */
  const DEEP = {
    title: "Find what calendar files need, in depth",
    usd: 875_000,
    plan: [2],
    pages: 8,
  };
  const TITLE = Q.title;
  const clock = new SimulatedClock("2026-12-12T09:00:00Z");
  const home = mkdtempSync(join(tmpdir(), "fr-f7-research-"));
  const isResearcher = (r: ModelRequest) =>
    (r.system ?? "").includes("You are the researcher specialist") &&
    JSON.stringify(r.messages).includes(TITLE);
  const said = (r: ModelRequest) => JSON.stringify(r.messages);
  let server: http.Server;
  let base = "";
  let n = 0;
  let offeredBefore = 0;
  /** The task the researcher's last request was for (its title is in the request). */
  let current = Q;
  const caseOf = (r: ModelRequest) => (said(r).includes(DEEP.title) ? DEEP : Q);
  const reads = (k: number) =>
    Array.from({ length: k }, () => ({
      name: "web_fetch",
      input: { url: `${base}/spec${++n}.html` },
    }));
  const pageHtml = (path: string) =>
    `<!doctype html><title>${path}</title><main>${Array.from(
      { length: 200 },
      (_, i) => `<p>${path} line ${i}: DTSTART, RRULE and VTIMEZONE notes for calendar files.</p>`,
    ).join("")}</main>`;
  const model = new FakeProvider({
    clock,
    latency: "none",
    onNoMatch: "echo",
    promptCache: true,
    replies: [
      submitReply({}, { times: Number.POSITIVE_INFINITY }),
      closingReply(),
      {
        when: (r: ModelRequest) => isResearcher(r) && said(r).includes(`wrote ${FILE}`),
        reply: {
          text: `Wrote ${FILE}.\n\nWhere I stopped: the file names what Google Calendar and the iPhone need, with a source for each.\n\nLeft to do: nothing`,
          usage: { output_tokens: 200 },
        },
        times: Number.POSITIVE_INFINITY,
      },
      // Told to wrap up, it finishes the step it was on (one more page), as task Q's did.
      {
        when: (r: ModelRequest) =>
          isResearcher(r) && said(r).includes(WRAP) && !said(r).includes("finishing the step"),
        get reply() {
          return {
            text: "finishing the step I was on",
            toolCalls: reads(1),
            usage: { output_tokens: 300 },
          };
        },
        times: 1,
      },
      {
        when: (r: ModelRequest) => isResearcher(r) && said(r).includes(WRAP),
        reply: {
          text: "Writing the answer now.",
          toolCalls: [
            {
              name: "write_file",
              input: {
                path: FILE,
                content: `# What calendar files need\n\n${"- DTSTART with a time zone (spec1).\n".repeat(200)}`,
              },
            },
          ],
          usage: { output_tokens: 2_600 },
        },
        times: Number.POSITIVE_INFINITY,
      },
      {
        when: (r: ModelRequest) => {
          if (!isResearcher(r) || !r.webSearch) return false;
          current = caseOf(r);
          offeredBefore = (said(r).match(/Searching, then reading/g) ?? []).length;
          return true;
        },
        get reply() {
          const k = current.plan[offeredBefore] ?? 2;
          return {
            text: "Searching, then reading what it found.",
            searches: Array.from({ length: k }, (_, i) => ({
              query: `ics file ${i}`,
              results: [],
            })),
            get toolCalls() {
              return reads(current.pages);
            },
            usage: { output_tokens: 300 },
          };
        },
        times: Number.POSITIVE_INFINITY,
      },
      {
        when: (r: ModelRequest) => {
          current = caseOf(r);
          return isResearcher(r);
        },
        get reply() {
          return {
            text: "Reading more pages.",
            toolCalls: reads(current.pages),
            usage: { output_tokens: 300 },
          };
        },
        times: Number.POSITIVE_INFINITY,
      },
    ],
  });
  const standIn = messagesApiStandIn({ model, clock, search: { resultTokens: 20_000 } });
  let rt: RuntimeApp;
  let req: Req;

  beforeAll(async () => {
    server = http.createServer((q, res) => {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(pageHtml(q.url ?? "/"));
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const dirs = appDirs({ env: { FORERUNNER_HOME: home } });
    rt = await composeRuntime({
      env: { FORERUNNER_HOME: home, FORERUNNER_HELPERS: "0" },
      dirs,
      config: null,
      clock,
      stateUrl: `sqlite:${join(home, "state.sqlite")}`,
      vault: new MemoryVault({ [SECRET_NAMES.anthropic]: KEY }),
      fetchImpl: standInFetch(standIn, {
        fallback: async () => new Response("not here", { status: 404 }),
      }),
      registryDir: REGISTRY,
      identity: { humanName: "J", timezone: "Europe/Zurich", agentName: "Alice" },
      appVersion: "0.1.0-test",
      sandboxDetection: { engine: "none", reason: "test: no engine", checkedAt: clock.nowIso() },
      startServices: false,
      // The pages are on this computer: the page reader's development seam, as the bench uses.
      webReadLoopback: true,
    });
    const { app, token } = createDaemonApp(rt);
    req = (path: string, init: RequestInit = {}) =>
      app.request(path, {
        ...init,
        headers: {
          authorization: `Bearer ${token}`,
          "content-type": "application/json",
          ...(init.headers ?? {}),
        },
      });
  }, 120_000);
  afterAll(async () => {
    if (rt) await settleSessions(rt);
    await rt?.close();
    server?.closeAllConnections();
    await new Promise<void>((r) => (server ? server.close(() => r()) : r()));
    removeHomes([home]);
  });

  it.each([
    { task: Q, name: "CHF 0.48 with room kept for its review" },
    { task: DEEP, name: "CHF 0.70, two searches a call and eight pages a step" },
  ])(
    "$name: honest steps, the search offer dropped before the wrap-up, its file written; the log's lines read true",
    async ({ task: c }) => {
      const TITLE = c.title;
      const TASK_USD = c.usd;
      const prechecks = vi.spyOn(SessionBudget.prototype, "precheck");
      const records = vi.spyOn(SessionBudget.prototype, "record");
      const projectId = (
        (await (
          await req("/projects", {
            method: "POST",
            body: JSON.stringify({
              name: `Calendar notes (${c === Q ? "Q" : "deep"})`,
              goal: "A calendar file the iPhone reads",
            }),
          })
        ).json()) as Json
      ).id as string;
      const created = await req(`/projects/${projectId}/tasks`, {
        method: "POST",
        body: JSON.stringify({
          title: TITLE,
          outcome: `${FILE} says what Google Calendar and the iPhone need, with sources`,
          acceptanceCriteria: ["Every claim names the page it was read from"],
          priority: "high",
          status: "ready",
          dependsOn: [],
          budgetUsdMicro: TASK_USD,
          specialist: "researcher",
          riskTier: 1,
        }),
      });
      expect(created.status, await created.clone().text()).toBe(201);
      const taskId = ((await created.json()) as Json).id as string;
      const started = await req("/sessions", {
        method: "POST",
        body: JSON.stringify({ agentId: rt.agent.id, projectId, trigger: "manual" }),
      });
      expect(started.status, await started.clone().text()).toBe(202);
      const sessionId = (((await started.json()) as Json).session as Json).id as string;
      await waitFor(
        async () => {
          const s = (await (await req(`/sessions/${sessionId}`)).json()) as Json;
          return ["completed", "stopped", "failed", "killed"].includes(String(s.status))
            ? s
            : undefined;
        },
        async () => `the session to end (${(await rt.store.task.mustGet(taskId)).status})`,
        60_000,
      );
      const events = (await (await req(`/sessions/${sessionId}/events`)).json()) as Json[];
      const log = lines(events);
      // The researcher's own calls for this task, as the model received them (the critic's and
      // the other task's are not its calls).
      const calls = model.calls
        .map((x) => x.request as ModelRequest)
        .filter((r) => isResearcher(r) && caseOf(r) === c);
      const runs = (await rt.store.run.forTask(taskId)).filter((r) => r.specialist !== "critic");
      const cards = ((await (await req("/inbox")).json()) as { requests: Json[] }).requests.filter(
        (q) => q.taskId === taskId,
      );
      const runId = runs[0]?.id;
      const checks = prechecks.mock.calls
        .map((c, i) => ({ args: c, result: prechecks.mock.results[i] }))
        .filter((c) => c.args[0] === runId && c.args[3] === "work");
      const booked = records.mock.calls.filter((c) => c[0] === runId).map((c) => c[1]);
      prechecks.mockRestore();
      records.mockRestore();
      const steps = checks.map((c, i) => ({
        call: i + 1,
        search: !!calls[i]?.webSearch,
        estimate: c.args[2],
        bill: booked[i],
      }));
      const cap = Number(checks[0]?.args[1]);
      // The researcher searched and read pages, as task Q's did.
      expect(steps[0]?.search).toBe(true);
      expect(log.filter((l) => l.startsWith("read the web page")).length).toBeGreaterThanOrEqual(8);
      // Every step's price is honest: no call was billed more than the worst case it was checked
      // at, the one that dropped the search offer (and rewrote the cached conversation) included.
      // Before: that call was checked at USD 0.099 and billed USD 0.169, and it was the wrap-up.
      expect(
        steps.filter((x) => x.bill !== undefined && x.bill > x.estimate),
        JSON.stringify(steps),
      ).toEqual([]);
      const drop = steps.findIndex((x, i) => i > 0 && !x.search && steps[i - 1]?.search);
      const wrapAt = checks.findIndex(
        (x) => x.result?.type === "return" && x.result.value.decision === "wrap_up",
      );
      expect(wrapAt, JSON.stringify(steps)).toBeGreaterThan(0);
      // The search offer was dropped, on a call before the wrap-up.
      expect(drop, JSON.stringify({ drop, wrapAt, steps })).toBeGreaterThan(0);
      expect(drop, JSON.stringify({ drop, wrapAt, steps })).toBeLessThan(wrapAt);
      // Its file is written, the run finished within its cap and was reviewed: done.
      const task = await rt.store.task.mustGet(taskId);
      expect(task.status, log.join(" | ")).toBe("done");
      expect(runs.map((x) => x.outcome)).toEqual(["completed"]);
      expect(runs[0]?.cost_usd_micro ?? 0).toBeLessThanOrEqual(cap);
      expect(
        readFileSync(
          join(projectWorkspaceDir(rt.data.assets.projectsRoot, projectId), FILE),
          "utf8",
        ),
      ).toContain("DTSTART");
      // The person never reads "It stopped before it wrote anything.": no card at all.
      expect(cards.map((c) => [c.title, c.body])).toEqual([]);
      expect(log.join(" | ")).not.toMatch(/stopped before it wrote anything|stopped at its budget/);
      // The start line reads true: the reserve is at least what it names, and the run is told to
      // wrap up before a step that could pass the line it names.
      const chf = (usd: number) => formatChf(usdToChfMicro(usd, DEFAULT_CHF_PER_USD));
      const first = checks[0]?.result;
      const line =
        first?.type === "return" ? (first.value.line as RunWrapUpLine | undefined) : undefined;
      if (!line) throw new Error("no budget line at the run's first call");
      expect(log).toContain(
        `This run may spend ${chf(cap)} (${chf(TASK_USD - cap)} of the task's budget is kept for its review): before a step that could take it past ${chf(line.lineUsdMicro)} it is told to wrap up, keeping at least ${chf(line.reserveUsdMicro)} to finish.`,
      );
      const spentAtWrap = booked.slice(0, wrapAt).reduce((a, b) => a + b, 0);
      expect(spentAtWrap).toBeLessThanOrEqual(line.lineUsdMicro);
      // The wrap-up line names the line that applied, and it is true: the next step could pass it.
      const applied =
        checks[wrapAt]?.result?.type === "return"
          ? (checks[wrapAt]?.result?.value.applied as RunWrapUpLine | undefined)
          : undefined;
      if (!applied) throw new Error("the wrap-up names no line");
      expect(spentAtWrap + Number(checks[wrapAt]?.args[4])).toBeGreaterThan(applied.lineUsdMicro);
      expect(applied.reserveUsdMicro).toBeGreaterThan(line.reserveUsdMicro);
      expect(log).toContain(
        `Told the researcher to wrap up: it spent ${chf(spentAtWrap)} of ${chf(cap)}, and its next step could take it past ${chf(applied.lineUsdMicro)}, keeping ${chf(applied.reserveUsdMicro)} to finish.`,
      );
    },
    120_000,
  );
});
