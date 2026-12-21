import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import type { PricingTable } from "@forerunner/billing";
import { type GateWorld, gateWorld } from "@forerunner/e2e";
import { join } from "@forerunner/platform";
import {
  type EffortLevel,
  type EvalRunOutcome,
  type EvalTaskLite,
  HELPER_TAG,
  LoopEvalRunner,
  loadEvalTasksLite,
  loadRegistry,
  type ModelProvider,
  type ModelRef,
  type ModelRequest,
  type ModelResponse,
  type Registry,
  type StreamEvent,
} from "@forerunner/runtime";
import { composeSandbox } from "@forerunner/runtime/daemon/sandbox-wiring";
import { fileTools } from "@forerunner/runtime/daemon/tools";
import { withHelpersSection } from "@forerunner/runtime/helpers/prompt";
import type { EngineDetection } from "@forerunner/runtime/sandbox/detect";
import { shortSha } from "./critic-skills.ts";
import type { PlannedCalls } from "./estimate.ts";
import { type LiveProvider, removeTreeOrWarn, repositoryRegistryDir } from "./harness.ts";
import type { LiveCall } from "./metered.ts";

/**
 * Step 4's coder eval check on the live model (R3a-06): the daemon's eval runner
 * (`LoopEvalRunner`, the one the model watch and the specialist approval use) on the first
 * {@link CODER_EVAL_TASKS} coder eval tasks that are not 'helper' cases, on the metered
 * provider, with the sandbox port the daemon composes (`composeSandbox`, as `composeRuntime`
 * wires it) and the process stand-in refused, as the daemon's default setting refuses it. The
 * runner reports only totals, so the per-task cost is read from the metered calls, whose label
 * the runner sets to `eval <task> on <model> at <effort>`. The runner writes no Run row: the
 * prompt version is the registry's, and every request must carry that prompt (its hash is
 * checked against each request's system prompt).
 *
 * Used by `test/live-9-coder-evals.live.test.ts` (live) and `test/coder-evals.test.ts` (the
 * offline dry run: a scripted provider on two tasks, the process stand-in allowed).
 */

export const CODER = "coder";
/** The tasks a live run takes: the first ten non-helper coder tasks (every one has mechanical checks). */
export const CODER_EVAL_TASKS = 10;
/** The bar: at least this pass rate over at least this many decided tasks (passed + failed). */
export const CODER_BAR = Object.freeze({ passRate: 0.9, minDecided: 10 });
/** Billing source the eval runs name in the world's ledger (the gate world's own). */
const BILLING_SOURCE = "bs-gate";

export type CoderSandbox = "container" | "process-stand-in";

/** The tasks the runner takes for `maxTasks`: the eval set in file order, 'helper' cases left out. */
export function coderEvalTasks(registry: Registry, maxTasks: number): EvalTaskLite[] {
  const spec = registry.specialists.get(CODER);
  if (!spec) throw new Error(`the registry has no ${CODER} specialist`);
  return loadEvalTasksLite(spec.evalSetDir)
    .filter((t) => !t.tags.includes(HELPER_TAG))
    .slice(0, maxTasks);
}

export interface CoderExpected {
  registryDir: string;
  /** The coder's prompt version in the registry (`coder@<version>+<hash>`). */
  promptVersion: string;
  /** shortSha of the system prompt an eval run sends (the registry prompt, helpers off). */
  systemSha: string;
}

/** What the coder's registry entry says every eval request must carry; read, never written in a test. */
export function coderExpected(registryDir: string = repositoryRegistryDir()): CoderExpected {
  const spec = loadRegistry(registryDir).specialists.get(CODER);
  if (!spec) throw new Error(`the registry at ${registryDir} has no ${CODER} specialist`);
  return {
    registryDir,
    promptVersion: spec.promptVersion,
    systemSha: shortSha(withHelpersSection(spec.prompt, false)),
  };
}

/** The task id an eval call's label names (`eval <task> on <model> at <effort>`), else null. */
export function taskOfLabel(label: string | null): string | null {
  const m = /^eval (\S+) on /.exec(label ?? "");
  return m?.[1] ?? null;
}

export interface CoderRequest {
  label: string | null;
  model: string;
  effort: string | null;
  systemSha: string;
  tools: string[];
}

/** Passes every call through and records the label, model, effort, tools and system prompt hash. */
export class CoderRequestLog implements ModelProvider {
  readonly name: string;
  readonly requests: CoderRequest[] = [];
  constructor(private readonly inner: ModelProvider) {
    this.name = inner.name;
  }
  listModels(): Promise<ModelRef[]> {
    return this.inner.listModels();
  }
  countTokens(text: string): number {
    return this.inner.countTokens(text);
  }
  private note(req: ModelRequest): void {
    this.requests.push({
      label: req.origin?.label ?? null,
      model: req.model,
      effort: req.effort ?? null,
      systemSha: shortSha(req.system ?? ""),
      tools: (req.tools ?? []).map((t) => t.name),
    });
  }
  stream(req: ModelRequest): AsyncIterable<StreamEvent> {
    this.note(req);
    return this.inner.stream(req);
  }
  complete(req: ModelRequest): Promise<ModelResponse> {
    this.note(req);
    return this.inner.complete(req);
  }
}

export interface CoderEvalSession {
  world: GateWorld;
  runner: LoopEvalRunner;
  log: CoderRequestLog;
  lp: LiveProvider;
  model: string;
  effort: EffortLevel;
  pricing: PricingTable;
  maxTasks: number;
  sandbox: CoderSandbox;
  tasks: EvalTaskLite[];
  expected: CoderExpected;
  workRoot: string;
  close(): Promise<void>;
}

/**
 * The eval runner as the daemon composes it, on the gate world's hooks, tokens and ledger:
 * `sandbox: "container"` is the daemon's port and setting (a container when the sandbox is
 * ready; the process stand-in, when that is all there is, refused before any model call), and
 * the sandbox must be ready before the set starts, so a run without one spends nothing.
 * `"process-stand-in"` is the dry run's: the composition's test-only pin and the stand-in
 * allowed, so the grader's commands run on this machine.
 */
export async function openCoderEvals(opts: {
  lp: LiveProvider;
  model: string;
  effort: EffortLevel;
  pricing: PricingTable;
  maxTasks: number;
  sandbox: CoderSandbox;
  /** Default: the repository's registry (FORERUNNER_REGISTRY_DIR is not read here). */
  registryDir?: string;
  env?: NodeJS.ProcessEnv;
  /** Tests only: a fixed engine detection instead of asking Docker or Podman (`composeSandbox`'s seam). */
  detection?: EngineDetection;
}): Promise<CoderEvalSession> {
  const registryDir = opts.registryDir ?? repositoryRegistryDir();
  const registry = loadRegistry(registryDir);
  const world = await gateWorld({ memory: false });
  const log = new CoderRequestLog(opts.lp.provider);
  world.providers.register(log);
  const pinned = opts.sandbox === "process-stand-in";
  const composed = await composeSandbox({
    env: opts.env ?? process.env,
    clock: world.clock,
    store: world.store,
    humanId: world.human,
    ...(pinned ? { pinProcessForEveryTier: true } : {}),
    ...(opts.detection ? { detection: opts.detection } : {}),
  });
  if (!pinned) {
    const r = await composed.readiness.check({ force: true });
    if (r.state !== "ready") {
      await composed.close();
      throw new Error(
        `the container sandbox is not ready (${r.state}: ${r.reason}); the coder evals run their commands in it, so nothing was spent`,
      );
    }
  }
  const workRoot = mkdtempSync(join(tmpdir(), "fr-live-coder-evals-"));
  const runner = new LoopEvalRunner({
    registry,
    driver: world.driver,
    providers: world.providers,
    tokens: world.tokens,
    clock: world.clock,
    humanId: world.human,
    agentId: world.alice,
    billingSourceId: BILLING_SOURCE,
    workRoot,
    tools: () => fileTools(),
    sandbox: composed.port,
    allowProcessSandbox: () => pinned,
    maxTasks: opts.maxTasks,
  });
  return {
    world,
    runner,
    log,
    lp: opts.lp,
    model: opts.model,
    effort: opts.effort,
    pricing: opts.pricing,
    maxTasks: opts.maxTasks,
    sandbox: opts.sandbox,
    tasks: coderEvalTasks(registry, opts.maxTasks),
    expected: coderExpected(registryDir),
    workRoot,
    close: async () => {
      await composed.close();
      removeTreeOrWarn(workRoot);
    },
  };
}

export interface TaskCost {
  task: string;
  calls: number;
  usd: number;
  tokensIn: number;
  tokensOut: number;
  stopReasons: string[];
  callStatus: string[];
}

/** Each chosen task's calls, cost and tokens, read from the metered calls' labels. */
export function perTaskCosts(
  calls: readonly LiveCall[],
  tasks: readonly EvalTaskLite[],
): TaskCost[] {
  return tasks.map((t) => {
    const mine = calls.filter((c) => taskOfLabel(c.label) === t.id);
    return {
      task: t.id,
      calls: mine.length,
      usd: mine.reduce((s, c) => s + c.usd, 0),
      tokensIn: mine.reduce((s, c) => s + c.tokensIn, 0),
      tokensOut: mine.reduce((s, c) => s + c.tokensOut, 0),
      stopReasons: mine.map((c) => c.stopReason ?? "none"),
      callStatus: mine.map((c) => c.status),
    };
  });
}

export interface CoderCheck {
  pass: boolean;
  /** Each unmet condition in plain words; empty when the bar is met. */
  reasons: string[];
}

/**
 * The bar and the harness conditions: the runner ran the chosen tasks (no more, no other);
 * every request came from one of them and carried the registry's coder prompt; every task made
 * at least one call; at least `bar.minDecided` decided tasks at a pass rate of `bar.passRate`.
 */
export function checkCoderEvals(
  out: EvalRunOutcome,
  ctx: {
    tasks: readonly EvalTaskLite[];
    requests: readonly CoderRequest[];
    calls: readonly LiveCall[];
    expected: CoderExpected;
  },
  bar: { passRate: number; minDecided: number } = CODER_BAR,
): CoderCheck {
  const reasons: string[] = [];
  const ids = new Set(ctx.tasks.map((t) => t.id));
  if (out.total !== ctx.tasks.length) {
    reasons.push(`the runner ran ${out.total} task(s), the harness chose ${ctx.tasks.length}`);
  }
  ctx.requests.forEach((r, i) => {
    const task = taskOfLabel(r.label);
    if (!task || !ids.has(task)) {
      reasons.push(`request ${i + 1} (${r.label ?? "no label"}) is not from a chosen task`);
    }
    if (r.systemSha !== ctx.expected.systemSha) {
      reasons.push(
        `request ${i + 1} carries system prompt ${r.systemSha}, not the registry's ${ctx.expected.promptVersion} prompt (${ctx.expected.systemSha})`,
      );
    }
  });
  for (const t of perTaskCosts(ctx.calls, ctx.tasks)) {
    if (t.calls === 0) reasons.push(`task ${t.task} made no model call`);
  }
  const decided = out.passed + out.failed;
  if (decided < bar.minDecided) {
    reasons.push(`${decided} decided task(s); the bar needs at least ${bar.minDecided}`);
  }
  if (decided > 0 && out.passRate < bar.passRate) {
    reasons.push(
      `pass rate ${out.passRate.toFixed(2)} (${out.passed} of ${decided}); the bar needs ${bar.passRate}`,
    );
  }
  return { pass: reasons.length === 0, reasons };
}

export interface CoderEvalResult {
  outcome: EvalRunOutcome;
  check: CoderCheck;
  perTask: TaskCost[];
  wallMs: number;
}

/** Runs the chosen tasks once through the runner and checks them against `bar`. */
export async function runCoderEvals(
  s: CoderEvalSession,
  bar: { passRate: number; minDecided: number } = CODER_BAR,
): Promise<CoderEvalResult> {
  const from = s.lp.provider.calls.length;
  const fromReq = s.log.requests.length;
  const started = Date.now();
  const outcome = await s.runner.run({
    specialist: CODER,
    provider: s.log.name,
    model: s.model,
    effort: s.effort,
    pricing: s.pricing,
  });
  const wallMs = Date.now() - started;
  const calls = s.lp.provider.calls.slice(from);
  const check = checkCoderEvals(
    outcome,
    { tasks: s.tasks, requests: s.log.requests.slice(fromReq), calls, expected: s.expected },
    bar,
  );
  return { outcome, check, perTask: perTaskCosts(calls, s.tasks), wallMs };
}

/** The JSON report of one run of the set. */
export function coderEvalReport(s: CoderEvalSession, r: CoderEvalResult): Record<string, unknown> {
  const decided = r.outcome.passed + r.outcome.failed;
  return {
    specialist: CODER,
    promptVersion: s.expected.promptVersion,
    systemSha: s.expected.systemSha,
    registryDir: s.expected.registryDir,
    model: s.model,
    effort: s.effort,
    sandbox: s.sandbox,
    maxTasks: s.maxTasks,
    tasks: s.tasks.map((t) => t.id),
    total: r.outcome.total,
    passed: r.outcome.passed,
    failed: r.outcome.failed,
    needsModel: r.outcome.needsModel,
    decided,
    passRate: r.outcome.passRate,
    costUsd: r.outcome.costUsdMicro / 1e6,
    durationMs: r.outcome.durationMs,
    wallMs: r.wallMs,
    perTask: r.perTask,
    bar: CODER_BAR,
    pass: r.check.pass,
    reasons: r.check.reasons,
  };
}

/** One line for the test output. */
export function coderEvalLine(s: CoderEvalSession, r: CoderEvalResult): string {
  const usdTotal = r.perTask.reduce((n, t) => n + t.usd, 0);
  return (
    `coder evals on ${s.model} at ${s.effort} (${s.expected.promptVersion}, ${s.sandbox}): ` +
    `${r.outcome.passed} passed, ${r.outcome.failed} failed, ${r.outcome.needsModel} left to the critic, ` +
    `pass rate ${r.outcome.passRate.toFixed(2)}, USD ${usdTotal.toFixed(4)}; ` +
    (r.check.pass ? "meets the bar" : r.check.reasons.join("; "))
  );
}

/**
 * The pre-run estimate: per task, a dozen calls that each send the coder prompt, the brief and
 * a growing conversation (about 8,000 tokens in on average) and write about 700 tokens.
 */
export function coderEvalPlan(
  tasks: readonly EvalTaskLite[],
  opts: { model: string; countTokens: (text: string) => number; coderPrompt: string },
): PlannedCalls[] {
  const prompt = opts.countTokens(opts.coderPrompt);
  return tasks.map((t) => ({
    label: `eval ${t.id}`,
    model: opts.model,
    calls: 12,
    inputTokens: prompt + opts.countTokens(JSON.stringify(t.brief)) + 6000,
    outputTokens: 700,
  }));
}

/** The ceiling: every chosen task's own budget (each task's session stops at it). */
export function coderEvalCeilingUsd(tasks: readonly EvalTaskLite[]): number {
  return tasks.reduce((s, t) => s + t.brief.budgetUsdMicro, 0) / 1e6;
}
