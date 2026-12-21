import { copyFileSync, existsSync, mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { BUILTIN_PRICING, type PricingTable } from "@forerunner/billing";
import { type GateWorld, gateWorld } from "@forerunner/e2e";
import { errorMessage, join } from "@forerunner/platform";
import {
  type EffortLevel,
  EVAL_TASK_FILE_RE,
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
import type { Refusal } from "./budget.ts";
import { shortSha } from "./critic-skills.ts";
import { estimateSpend, type PlannedCalls, preflight, type SpendEstimate } from "./estimate.ts";
import { type LiveProvider, removeTreeOrWarn, repositoryRegistryDir } from "./harness.ts";
import type { LiveCall } from "./metered.ts";
import { writeReport } from "./report.ts";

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
 * The live run is split in two parts of {@link CODER_PART_SIZE} tasks (coder-001 to 005, coder-006
 * to 010), each its own test under the test timeout: a part runs the runner on a copy of the eval
 * set that holds only its tasks' files (`evalSetView`), writes its report as soon as it ends
 * (`runCoderPart`, `coder-evals-part<n>.json`, with the calls the live budget refused while that
 * part ran), and is checked on the harness conditions only; the bar is judged over both parts'
 * reports (`combineCoderParts`), and a part with a refused call fails it.
 *
 * Used by `test/live-9-coder-evals.live.test.ts` (live) and `test/coder-evals.test.ts` (the
 * offline dry run: a scripted provider on two tasks, the process stand-in allowed).
 */

export const CODER = "coder";
/** The tasks a live run takes: the first ten non-helper coder tasks (every one has mechanical checks). */
export const CODER_EVAL_TASKS = 10;
/** The bar: at least this pass rate over at least this many decided tasks (passed + failed). */
export const CODER_BAR = Object.freeze({ passRate: 0.9, minDecided: 10 });
/** The tasks of one part of the live run (two parts of five, each under the test timeout). */
export const CODER_PART_SIZE = 5;

export interface CoderBar {
  passRate: number;
  minDecided: number;
}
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

export interface CoderPart {
  /** 1-based. */
  part: number;
  tasks: EvalTaskLite[];
}

/** The chosen tasks in parts of `size`, in file order (the live run: coder-001..005, coder-006..010). */
export function coderEvalParts(
  tasks: readonly EvalTaskLite[],
  size: number = CODER_PART_SIZE,
): CoderPart[] {
  const parts: CoderPart[] = [];
  for (let i = 0; i < tasks.length; i += size) {
    parts.push({ part: parts.length + 1, tasks: tasks.slice(i, i + size) });
  }
  return parts;
}

/**
 * Copies into `into` the eval set files of `sourceDir` whose task id is one of `ids`, byte for
 * byte and under their own names (so the runner keeps the file order). Returns the file names
 * copied: a task id that two files carry is copied twice, and the runner then runs it twice,
 * which the check names (`the runner ran N task(s), the harness chose M`).
 */
export function evalSetView(sourceDir: string, ids: readonly string[], into: string): string[] {
  const wanted = new Set(ids);
  const copied: string[] = [];
  for (const name of readdirSync(sourceDir).sort()) {
    if (!EVAL_TASK_FILE_RE.test(name)) continue;
    const raw = JSON.parse(readFileSync(join(sourceDir, name), "utf8")) as { id?: unknown };
    if (typeof raw.id === "string" && wanted.has(raw.id)) {
      copyFileSync(join(sourceDir, name), join(into, name));
      copied.push(name);
    }
  }
  return copied;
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
  /**
   * The eval runner as the daemon composes it. No tasks: on the registry's eval set with
   * `maxTasks` (the session's `tasks`). With tasks: on a copy of the eval set holding only those
   * tasks' files (`evalSetView`, removed when the session closes), every file it holds run.
   */
  runnerFor(tasks?: readonly EvalTaskLite[]): LoopEvalRunner;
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
  /**
   * Default: `repositoryRegistryDir()`, which goes through `resolveRegistryDir` as the daemon
   * does: `FORERUNNER_REGISTRY_DIR` first; without it, the checkout's `evals/registry`, unless the
   * checkout carries the bundled-runtime marker (`runtime.json`, the runtime a desktop installer
   * carries): then, and when no checkout is found, the app-data registry
   * (`appDirs().data/registry`).
   */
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
  const setsRoot = mkdtempSync(join(tmpdir(), "fr-live-coder-sets-"));
  const spec = registry.specialists.get(CODER);
  if (!spec) throw new Error(`the registry at ${registryDir} has no ${CODER} specialist`);
  const runnerFor = (tasks?: readonly EvalTaskLite[]): LoopEvalRunner => {
    let view = registry;
    if (tasks) {
      const dir = mkdtempSync(join(setsRoot, "set-"));
      const copied = evalSetView(
        spec.evalSetDir,
        tasks.map((t) => t.id),
        dir,
      );
      view = {
        ...registry,
        specialists: new Map(registry.specialists).set(CODER, {
          ...spec,
          evalSetDir: dir,
          evalTaskCount: copied.length,
        }),
      };
    }
    return new LoopEvalRunner({
      registry: view,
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
      ...(tasks ? {} : { maxTasks: opts.maxTasks }),
    });
  };
  return {
    world,
    runnerFor,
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
      removeTreeOrWarn(setsRoot);
    },
  };
}

export interface TaskCost {
  task: string;
  calls: number;
  usd: number;
  /** The task's own budget in the eval set (`brief.budgetUsdMicro`), USD. */
  budgetUsd: number;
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
      budgetUsd: t.brief.budgetUsdMicro / 1e6,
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

export interface CoderRunContext {
  tasks: readonly EvalTaskLite[];
  requests: readonly CoderRequest[];
  calls: readonly LiveCall[];
  expected: CoderExpected;
}

/**
 * The bar and the harness conditions: the runner ran the chosen tasks (no more, no other);
 * every request came from one of them and carried the registry's coder prompt; every task made
 * at least one call and spent no more than its own budget in the eval set (its metered calls
 * against `brief.budgetUsdMicro`); at least `bar.minDecided` decided tasks at a pass rate of
 * `bar.passRate`.
 * `bar` null: the harness conditions only (a part of the live run, whose bar is judged over
 * both parts by `combineCoderParts`).
 */
export function checkCoderEvals(
  out: EvalRunOutcome,
  ctx: CoderRunContext,
  bar: CoderBar | null = CODER_BAR,
): CoderCheck {
  const reasons = [...coderRunReasons(out, ctx), ...(bar ? coderBarReasons(out, bar) : [])];
  return { pass: reasons.length === 0, reasons };
}

/** The bar alone: at least `bar.minDecided` decided tasks (passed + failed) at `bar.passRate`. */
export function coderBarReasons(t: { passed: number; failed: number }, bar: CoderBar): string[] {
  const reasons: string[] = [];
  const decided = t.passed + t.failed;
  const passRate = decided ? t.passed / decided : 0;
  if (decided < bar.minDecided) {
    reasons.push(`${decided} decided task(s); the bar needs at least ${bar.minDecided}`);
  }
  if (decided > 0 && passRate < bar.passRate) {
    reasons.push(
      `pass rate ${passRate.toFixed(2)} (${t.passed} of ${decided}); the bar needs ${bar.passRate}`,
    );
  }
  return reasons;
}

/** The harness conditions of one run of the runner (see `checkCoderEvals`). */
export function coderRunReasons(out: EvalRunOutcome, ctx: CoderRunContext): string[] {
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
    if (Math.round(t.usd * 1e6) > Math.round(t.budgetUsd * 1e6)) {
      reasons.push(
        `task ${t.task} spent USD ${t.usd.toFixed(4)}, over its budget of USD ${t.budgetUsd.toFixed(2)}`,
      );
    }
  }
  return reasons;
}

export interface CoderEvalResult {
  /** The tasks this run chose (the session's, or the part's). */
  tasks: EvalTaskLite[];
  outcome: EvalRunOutcome;
  check: CoderCheck;
  perTask: TaskCost[];
  wallMs: number;
}

/**
 * Runs the chosen tasks once through the runner and checks them against `bar` (null: the
 * harness conditions only). `tasks`: run these instead of the session's (a part of the live
 * run, on a copy of the eval set that holds only their files). `signal`: stops the runner (the
 * test's own, aborted when the test times out, so a timed-out part spends nothing more).
 */
export async function runCoderEvals(
  s: CoderEvalSession,
  opts: { tasks?: readonly EvalTaskLite[]; bar?: CoderBar | null; signal?: AbortSignal } = {},
): Promise<CoderEvalResult> {
  const tasks = [...(opts.tasks ?? s.tasks)];
  const runner = s.runnerFor(opts.tasks);
  const from = s.lp.provider.calls.length;
  const fromReq = s.log.requests.length;
  const started = Date.now();
  const outcome = await runner.run({
    specialist: CODER,
    provider: s.log.name,
    model: s.model,
    effort: s.effort,
    pricing: s.pricing,
    ...(opts.signal ? { signal: opts.signal } : {}),
  });
  const wallMs = Date.now() - started;
  const calls = s.lp.provider.calls.slice(from);
  const check = checkCoderEvals(
    outcome,
    { tasks, requests: s.log.requests.slice(fromReq), calls, expected: s.expected },
    opts.bar === undefined ? CODER_BAR : opts.bar,
  );
  return { tasks, outcome, check, perTask: perTaskCosts(calls, tasks), wallMs };
}

/** What one part of the live run wrote as soon as it ended (`coder-evals-part<n>.json`). */
export interface CoderPartReport {
  run: string;
  part: number;
  tasks: string[];
  specialist: string;
  promptVersion: string;
  systemSha: string;
  model: string;
  effort: string;
  sandbox: CoderSandbox;
  total: number;
  passed: number;
  failed: number;
  needsModel: number;
  decided: number;
  passRate: number;
  /** What the runner reports it spent. */
  costUsd: number;
  /** What the metered calls of this part's tasks cost (the sum of `perTask`). */
  meteredUsd: number;
  perTask: TaskCost[];
  wallMs: number;
  /** The harness conditions this part did not meet (the bar is judged over both parts). */
  reasons: string[];
  /**
   * The calls the live budget refused while this part ran (`budget.refusals` from the part's
   * start), never an earlier part's.
   */
  refusals: Refusal[];
  /** The part did not finish: what stopped it (a timeout's abort, a refusal, an error). */
  error?: string;
  /** The part did not start: why (the budget guard's refusal). */
  skipped?: string;
  estimate?: SpendEstimate;
}

/** Where a part's report goes in the report directory. */
export function coderPartFile(dir: string, part: number): string {
  return join(dir, `coder-evals-part${part}.json`);
}

/** The estimate of one part: its planned calls and, as the ceiling, its tasks' own budgets. */
export function coderPartEstimate(
  part: CoderPart,
  opts: {
    model: string;
    countTokens: (text: string) => number;
    coderPrompt: string;
    pricing?: PricingTable;
  },
): SpendEstimate {
  return estimateSpend(
    `live-9-coder-evals part ${part.part}`,
    coderEvalPlan(part.tasks, opts),
    coderEvalCeilingUsd(part.tasks),
    opts.pricing ?? BUILTIN_PRICING,
  );
}

/**
 * One part of the live run: the budget guard first (with `estimate`, `preflight` against what
 * the live budget and the per-run cap still have, after what earlier parts spent: a refusal
 * starts nothing and the report says so), then the part's tasks through the runner, checked on
 * the harness conditions. The report is written as soon as the part ends, whether it finished,
 * was stopped (`signal`) or failed, with the per-task cost of whatever its tasks spent and the
 * calls the live budget refused during the part (the guard's refusal to start is not one: it
 * records none, and the report says `skipped`).
 */
export async function runCoderPart(
  s: CoderEvalSession,
  part: CoderPart,
  opts: { dir: string; run: string; estimate?: SpendEstimate; signal?: AbortSignal },
): Promise<{ report: CoderPartReport; file: string }> {
  const head = {
    run: opts.run,
    part: part.part,
    tasks: part.tasks.map((t) => t.id),
    specialist: CODER,
    promptVersion: s.expected.promptVersion,
    systemSha: s.expected.systemSha,
    model: s.model,
    effort: s.effort,
    sandbox: s.sandbox,
    ...(opts.estimate ? { estimate: opts.estimate } : {}),
  };
  const from = s.lp.provider.calls.length;
  const refusedFrom = s.lp.budget.refusals.length;
  const refusals = (): Refusal[] => s.lp.budget.refusals.slice(refusedFrom);
  const started = Date.now();
  const unfinished = (key: "error" | "skipped", why: string): CoderPartReport => {
    const perTask = perTaskCosts(s.lp.provider.calls.slice(from), part.tasks);
    return {
      ...head,
      total: 0,
      passed: 0,
      failed: 0,
      needsModel: 0,
      decided: 0,
      passRate: 0,
      costUsd: 0,
      meteredUsd: perTask.reduce((n, t) => n + t.usd, 0),
      perTask,
      wallMs: Date.now() - started,
      reasons: [],
      refusals: refusals(),
      ...(key === "error" ? { error: why } : { skipped: why }),
    };
  };
  let report: CoderPartReport;
  let guard: string | null = null;
  if (opts.estimate) {
    try {
      preflight(s.lp.budget, opts.estimate);
    } catch (e) {
      guard = errorMessage(e);
    }
  }
  if (guard !== null) {
    report = unfinished("skipped", guard);
  } else {
    try {
      const r = await runCoderEvals(s, {
        tasks: part.tasks,
        bar: null,
        ...(opts.signal ? { signal: opts.signal } : {}),
      });
      report = {
        ...head,
        total: r.outcome.total,
        passed: r.outcome.passed,
        failed: r.outcome.failed,
        needsModel: r.outcome.needsModel,
        decided: r.outcome.passed + r.outcome.failed,
        passRate: r.outcome.passRate,
        costUsd: r.outcome.costUsdMicro / 1e6,
        meteredUsd: r.perTask.reduce((n, t) => n + t.usd, 0),
        perTask: r.perTask,
        wallMs: r.wallMs,
        reasons: r.check.reasons,
        refusals: refusals(),
      };
    } catch (e) {
      report = unfinished("error", errorMessage(e));
    }
  }
  return { report, file: writeReport(opts.dir, `coder-evals-part${part.part}`, report) };
}

/** The live run's result over its parts (`coder-evals-run1.json`). */
export interface CoderCombined {
  run: string;
  parts: string[];
  tasks: string[];
  total: number;
  passed: number;
  failed: number;
  needsModel: number;
  decided: number;
  passRate: number;
  costUsd: number;
  meteredUsd: number;
  perTask: TaskCost[];
  bar: CoderBar;
  pass: boolean;
  reasons: string[];
  /** Every call the live budget refused, from the parts' reports, each with its part. */
  refusals: (Refusal & { part: number })[];
}

/**
 * Reads the parts' reports from disk and judges the bar over them: a missing report, a report
 * from another run, a part that did not run or did not finish, a part with a call the live
 * budget refused ("part <n> had <k> refused call(s)", the refusals copied into the result), and
 * each part's unmet harness conditions are reasons; with every part read, the parts must have
 * run exactly the chosen tasks in order; then the bar over the totals (fewer than
 * `bar.minDecided` decided tasks, or a pass rate under `bar.passRate`, fails).
 */
export function combineCoderParts(opts: {
  files: readonly string[];
  run: string;
  tasks: readonly EvalTaskLite[];
  bar?: CoderBar;
}): CoderCombined {
  const bar = opts.bar ?? CODER_BAR;
  const reasons: string[] = [];
  const parts: CoderPartReport[] = [];
  const refusals: CoderCombined["refusals"] = [];
  opts.files.forEach((file, i) => {
    const n = i + 1;
    if (!existsSync(file)) {
      reasons.push(`part ${n} wrote no report (${file})`);
      return;
    }
    const r = JSON.parse(readFileSync(file, "utf8")) as CoderPartReport;
    if (r.run !== opts.run) {
      reasons.push(`part ${n}'s report is from run ${r.run}, not ${opts.run}`);
      return;
    }
    parts.push(r);
    if (r.skipped) reasons.push(`part ${n} did not run: ${r.skipped}`);
    if (r.error) reasons.push(`part ${n} did not finish: ${r.error}`);
    if (r.refusals.length > 0) {
      reasons.push(`part ${n} had ${r.refusals.length} refused call(s)`);
      refusals.push(...r.refusals.map((x) => ({ part: n, ...x })));
    }
    for (const why of r.reasons) reasons.push(`part ${n}: ${why}`);
  });
  const want = opts.tasks.map((t) => t.id);
  const got = parts.flatMap((p) => p.tasks);
  if (parts.length === opts.files.length && got.join(",") !== want.join(",")) {
    reasons.push(`the parts chose ${got.join(", ")}; the harness chose ${want.join(", ")}`);
  }
  const sum = (k: "total" | "passed" | "failed" | "needsModel" | "costUsd" | "meteredUsd") =>
    parts.reduce((n, p) => n + p[k], 0);
  const passed = sum("passed");
  const failed = sum("failed");
  const decided = passed + failed;
  reasons.push(...coderBarReasons({ passed, failed }, bar));
  return {
    run: opts.run,
    parts: [...opts.files],
    tasks: want,
    total: sum("total"),
    passed,
    failed,
    needsModel: sum("needsModel"),
    decided,
    passRate: decided ? passed / decided : 0,
    costUsd: sum("costUsd"),
    meteredUsd: sum("meteredUsd"),
    perTask: parts.flatMap((p) => p.perTask),
    bar,
    pass: reasons.length === 0,
    reasons,
    refusals,
  };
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
    tasks: r.tasks.map((t) => t.id),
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
