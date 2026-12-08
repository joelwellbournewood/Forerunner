import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { appDirs, join, SimulatedClock } from "@forerunner/platform";
import { MemoryVault } from "@forerunner/vault";
import { expect } from "vitest";
import type { QueryLike, SdkToolServerFactory } from "../src/agent/sdk.ts";
import { composeRuntime, type RuntimeApp } from "../src/daemon/compose.ts";
import { createDaemonApp } from "../src/daemon/server.ts";
import { projectWorkspaceDir } from "../src/loop/docs.ts";
import type {
  ModelProvider,
  ModelRef,
  ModelRequest,
  ModelResponse,
  StreamEvent,
} from "../src/provider/types.ts";
import type { RunSandboxPort } from "../src/session/executor.ts";
import { SECRET_NAMES } from "../src/setup/wizard.ts";
import {
  AcceptingCriticProvider,
  removeHomes,
  ScriptedProvider,
  type ScriptReply,
  settleSessions,
} from "./helpers.ts";

/**
 * helpers-core's composed world (ADR 0125), shared by helpers-composed.test.ts and the container
 * case in helpers-container.integration.test.ts: the whole runtime composed as `fr daemon`
 * composes it with helpers offered, over a project without a repository (its runs work in the
 * project's workspace folder). The stand-in model answers as Anthropic, so every call is priced
 * from the real price table. A test file that builds worlds calls `closeWorlds` after each test.
 */
const REGISTRY = join(process.cwd(), "evals", "registry");
// Credential-shaped fixture, built by concatenation so no scanner sees a token.
const OAUTH = ["sk-ant-oat01-", "helperscomposed", "0".repeat(40)].join(""); // not-a-secret
const homes: string[] = [];
const open: RuntimeApp[] = [];

/** The Anthropic adapter's name over scripted replies: the real price table applies. */
export class AnthropicStub implements ModelProvider {
  readonly name = "anthropic";
  constructor(private readonly inner: ScriptedProvider) {}
  get calls(): ModelRequest[] {
    return this.inner.calls;
  }
  listModels(): Promise<ModelRef[]> {
    return this.inner.listModels();
  }
  stream(req: ModelRequest): AsyncIterable<StreamEvent> {
    return this.inner.stream(req);
  }
  complete(req: ModelRequest): Promise<ModelResponse> {
    return this.inner.complete(req);
  }
  countTokens(text: string): number {
    return this.inner.countTokens(text);
  }
}

/** Every file under a folder, `.git` included, by its bytes' hash. */
export function snapshot(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (rel: string) => {
    for (const e of readdirSync(join(dir, rel), { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) walk(r);
      else
        out[r] = createHash("sha256")
          .update(readFileSync(join(dir, r)))
          .digest("hex");
    }
  };
  walk("");
  return out;
}

/** The text of every tool result a request carries. */
export function toolResults(req: ModelRequest): string[] {
  const out: string[] = [];
  for (const m of req.messages)
    if (Array.isArray(m.content))
      for (const b of m.content as { type?: string; content?: unknown }[])
        if (b.type === "tool_result")
          out.push(typeof b.content === "string" ? b.content : JSON.stringify(b.content));
  return out;
}

/** How many answers the model gave before this request. */
export function turnOf(req: ModelRequest): number {
  return req.messages.filter((m) => m.role === "assistant").length;
}

export const SUM_TS = "export function sum(a: number, b: number): number {\n  return a + b;\n}\n";
export const HELPER_TEST =
  'import { sum } from "../src/sum";\nif (sum(1, 2) !== 3) throw new Error("sum");\n';
export const BRIEF = {
  goal: "Draft the tests for src/sum.ts so each case of sum is covered",
  contextLinks: ["src/sum.ts"],
  returns: "a patch of test/sum.test.ts",
  acceptance: ["test/sum.test.ts checks sum(1, 2) is 3"],
  tools: ["read_file", "write_file"],
};
/** A long session's history on the coder's calls (the cache is never assumed). */
export const PARENT_USAGE = { input_tokens: 42_137, output_tokens: 613 };
export const HELPER_USAGE = { input_tokens: 3_911, output_tokens: 457 };

export interface World {
  rt: RuntimeApp;
  clock: SimulatedClock;
  provider: AnthropicStub;
  call: <T>(path: string, init?: RequestInit) => Promise<{ status: number; json: T }>;
  projectId: string;
  workspace: string;
  /** The coder's folder as it was before it asked, and after the helper's result came back. */
  seen: { before?: Record<string, string>; after?: Record<string, string> };
  /** What the helper's second call was handed (its tools' results). */
  helperResults: string[];
  /** What the coder was handed back by ask_helper. */
  parentResults: string[];
  /** The critic stand-in: every review request it was sent (helpers-visible, HL-16). */
  critic: AcceptingCriticProvider;
}

export async function world(
  over: {
    reply?: (w: World, req: ModelRequest, n: number) => ScriptReply | undefined;
    /**
     * Helpers offered by the composition: true (the default here), false (as the cloud runner
     * composes it), or "default" to pass no choice so the daemon's own default and its
     * FORERUNNER_HELPERS switch decide (helpers-visible, HL-22).
     */
    offered?: boolean | "default";
    /** Claude Code on the person's subscription: the SDK's `query` and tool server as fakes. */
    sdk?: { q: QueryLike; toolServer: SdkToolServerFactory };
    /** More of the daemon's environment at its start. */
    env?: Record<string, string>;
    /** How many first reviews the critic sends back before it accepts. */
    sendBack?: number;
    /** The daemon's sandbox port (default: the composition's own, no engine here). */
    sandbox?: (w: World) => RunSandboxPort;
    /** Tests only: the sandbox reads as ready and every tier may use the process stand-in. */
    processForEveryTier?: boolean;
    /** The page reader may read this computer's loopback (a test's own page server). */
    webReadLoopback?: boolean;
  } = {},
): Promise<World> {
  const home = mkdtempSync(join(tmpdir(), "fr-helpers-composed-"));
  homes.push(home);
  const clock = new SimulatedClock("2026-12-07T09:00:00Z");
  const dirs = appDirs({ env: { FORERUNNER_HOME: home } });
  mkdirSync(dirs.config, { recursive: true });
  const w = { seen: {}, helperResults: [], parentResults: [] } as unknown as World;
  const scripted = new ScriptedProvider((req, n) => {
    const own = over.reply?.(w, req, n);
    if (own) return own;
    return defaultReply(w, req);
  }, clock);
  const provider = new AnthropicStub(scripted);
  const critic = new AcceptingCriticProvider(provider, over.sendBack ?? 0);
  const rt = await composeRuntime({
    env: {
      FORERUNNER_HOME: home,
      ...(over.sdk ? { FORERUNNER_PLAN_USD_MONTHLY: "100" } : {}),
      ...over.env,
    },
    dirs,
    config: null,
    clock,
    stateUrl: `sqlite:${join(home, "state.sqlite")}`,
    vault: new MemoryVault(over.sdk ? { [SECRET_NAMES.anthropicOauth]: OAUTH } : {}),
    provider: critic,
    registryDir: REGISTRY,
    identity: { humanName: "J", timezone: "Europe/Zurich", agentName: "Alice" },
    appVersion: "0.1.0-test",
    sandboxDetection: { engine: "none", reason: "test: no engine", checkedAt: clock.nowIso() },
    ...(over.sandbox ? { sandbox: over.sandbox(w) } : {}),
    ...(over.processForEveryTier ? { sandboxProcessForEveryTier: true } : {}),
    ...(over.webReadLoopback ? { webReadLoopback: true } : {}),
    startServices: false,
    ...(over.offered === "default" ? {} : { helpers: { offered: over.offered !== false } }),
    ...(over.sdk ? { sdkQuery: over.sdk.q, sdkToolServer: over.sdk.toolServer } : {}),
  });
  open.push(rt);
  const { app, token } = createDaemonApp(rt);
  const call = async <T>(path: string, init: RequestInit = {}) => {
    const res = await app.request(path, {
      ...init,
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    });
    return { status: res.status, json: (await res.json()) as T };
  };
  const project = await rt.store.project.insert({
    name: "Sums",
    goal: "g",
    autonomy_level: 2,
    repos: [],
  });
  const workspace = projectWorkspaceDir(rt.data.assets.projectsRoot, project.id);
  mkdirSync(join(workspace, "src"), { recursive: true });
  writeFileSync(join(workspace, "src", "sum.ts"), SUM_TS);
  Object.assign(w, { rt, clock, provider, critic, call, projectId: project.id, workspace });
  return w;
}

export function isHelper(req: ModelRequest): boolean {
  return (req.system ?? "").startsWith("# Helper");
}

/** The coder asks one helper, then writes the test, then says it is done. */
export function defaultReply(w: World, req: ModelRequest): ScriptReply {
  if (isHelper(req)) {
    if (turnOf(req) === 0)
      return {
        usage: HELPER_USAGE,
        tools: [
          { name: "read_file", input: { path: "src/sum.ts" } },
          { name: "write_file", input: { path: "test/sum.test.ts", content: HELPER_TEST } },
          // Into the coder's own folder, by its absolute path: the helper's token refuses it.
          {
            name: "write_file",
            input: { path: join(w.workspace, "HACKED.md"), content: "the helper was here\n" },
          },
        ],
      };
    w.helperResults = toolResults(req);
    return { usage: HELPER_USAGE, text: "Drafted test/sum.test.ts. Lesson: none." };
  }
  const turn = turnOf(req);
  if (turn === 0) {
    w.seen.before = snapshot(w.workspace);
    return { usage: PARENT_USAGE, tools: [{ name: "ask_helper", input: BRIEF }] };
  }
  if (turn === 1) {
    w.seen.after = snapshot(w.workspace);
    w.parentResults = toolResults(req);
    return {
      usage: PARENT_USAGE,
      tools: [{ name: "write_file", input: { path: "test/sum.test.ts", content: HELPER_TEST } }],
    };
  }
  return { usage: PARENT_USAGE, text: "Done. Lesson: none." };
}

export async function coderTask(
  w: World,
  title = "Draft the tests for sum",
  budgetUsdMicro = 3_000_000,
  riskTier = 0,
) {
  return w.rt.store.task.insert({
    project_id: w.projectId,
    title,
    outcome: "test/sum.test.ts checks sum",
    acceptance_criteria: ["test/sum.test.ts checks sum(1, 2) is 3"],
    risk_tier: riskTier,
    status: "ready",
    priority: 5,
    specialist: "coder",
    budget_usd_micro: budgetUsdMicro,
    est_cost_usd_micro: 200_000,
    reason: "seed",
  });
}

export async function runSession(w: World) {
  const grant = await w.rt.sessionGrant(w.projectId);
  const result = await w.rt.runner.start({
    agentId: w.rt.agent.id,
    projectId: w.projectId,
    trigger: "manual",
    budgetCapUsdMicro: 6_000_000,
    grant,
  });
  await settleSessions(w.rt);
  return result.sessionId;
}

export type Money = { usdMicro: number; chfMicro: number };
export type Line = {
  type: string;
  audience: string;
  cost: Money;
  lineCost?: Money;
  detailCost?: Money;
  payload: unknown;
};

/** The session log's figures as the session page adds them, Details off and on. */
export async function logSums(w: World, sessionId: string) {
  const r = await w.call<Line[]>(`/sessions/${sessionId}/events`);
  expect(r.status).toBe(200);
  const off = r.json
    .filter((l) => l.audience === "person")
    .reduce((s, l) => s + (l.lineCost ?? l.cost).usdMicro, 0);
  const on = r.json.reduce((s, l) => s + (l.detailCost ?? l.cost).usdMicro, 0);
  return { off, on, lines: r.json };
}

/**
 * The money invariants every way a helper ends keeps. `alsoInSession` names the session's other
 * tasks, whose runs the session's spend adds to this task's.
 */
export async function moneyHolds(
  w: World,
  sessionId: string,
  taskId: string,
  alsoInSession: string[] = [],
) {
  const runs = await w.rt.store.run.forTask(taskId);
  const ledger = await w.rt.store.costLedger.list({ task_id: taskId });
  const task = await w.rt.store.task.mustGet(taskId);
  const session = await w.rt.store.session.mustGet(sessionId);
  const sessionLedger = await w.rt.store.costLedger.list({ session_id: sessionId });
  const runSum = runs.reduce((s, r) => s + r.cost_usd_micro, 0);
  const ledgerSum = ledger.reduce((s, r) => s + r.usd_micro, 0);
  expect(task.actual_cost_usd_micro).toBe(runSum);
  expect(ledgerSum).toBe(runSum);
  expect(session.spent_usd_micro).toBe(sessionLedger.reduce((s, r) => s + r.usd_micro, 0));
  let othersSum = 0;
  for (const id of alsoInSession) {
    const theirs = (await w.rt.store.run.forTask(id)).reduce((s, r) => s + r.cost_usd_micro, 0);
    expect((await w.rt.store.task.mustGet(id)).actual_cost_usd_micro).toBe(theirs);
    othersSum += theirs;
  }
  expect(session.spent_usd_micro).toBe(runSum + othersSum);
  const sums = await logSums(w, sessionId);
  expect(sums.off).toBe(session.spent_usd_micro);
  expect(sums.on).toBe(session.spent_usd_micro);
  // HL-9: each run that asked helpers names them on its own row (`helper_used`); what they spent
  // is their own rows' figure, never a copy on the asker's (helpers-visible, review item 4). A run
  // whose helper was refused has none. A helper's own row keeps, at most once, the measure of
  // what its asker did with it (HL-12), and never names runs.
  for (const r of runs) {
    const mine = runs.filter((h) => h.parent_run_id === r.id);
    const used = (r.artifacts as Record<string, unknown>[]).flatMap((a) =>
      a && typeof a === "object" && "helper_used" in a
        ? [a.helper_used as Record<string, unknown>]
        : [],
    );
    if (r.parent_run_id !== null) {
      expect(used.length, `helper_used of ${r.specialist}'s run`).toBeLessThanOrEqual(1);
      for (const u of used) {
        expect(Object.keys(u).sort()).toEqual([
          "addedLines",
          "keptLines",
          "reason",
          "said",
          "share",
        ]);
        expect(u.said).toMatch(/^(used|partly used|not used|not said)$/);
        expect(u.keptLines as number).toBeLessThanOrEqual(u.addedLines as number);
      }
      continue;
    }
    expect(used, `helper_used of ${r.specialist}'s run`).toEqual(
      mine.length === 0 ? [] : [{ runs: mine.map((h) => h.id) }],
    );
  }
  return { runs, ledger, task, session, sums };
}

/** Every world built since the last call is settled, closed and its home removed. */
export async function closeWorlds(): Promise<void> {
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
}

/** The tools the model was offered on a call. */
export function offered(req: ModelRequest): string[] {
  return (req.tools ?? []).map((t) => t.name);
}

/** The helper's Run row and its brief record (`helper_brief`). */
export async function helperBriefOf(w: World, taskId: string) {
  const row = (await w.rt.store.run.forTask(taskId)).find((r) => r.parent_run_id !== null);
  const brief = ((row?.artifacts ?? []) as Record<string, Record<string, unknown>>[]).find(
    (a) => a && "helper_brief" in a,
  )?.helper_brief;
  return { row, brief };
}

/** Nothing of the helper's is left on disk once it ended. */
export function noHelperLeft(w: World) {
  for (const root of ["helpers", "helpers-git"]) {
    const dir = join(w.rt.dirs.worktrees, root);
    if (existsSync(dir))
      for (const d of readdirSync(dir)) expect(readdirSync(join(dir, d))).toEqual([]);
  }
}
