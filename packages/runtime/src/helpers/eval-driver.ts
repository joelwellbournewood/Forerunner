import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import {
  appDirs,
  type Clock,
  dirname,
  ForerunnerError,
  isInside,
  join,
  systemClock,
} from "@forerunner/platform";
import type { RunRow } from "@forerunner/state";
import type { Vault } from "@forerunner/vault";
import { MemoryVault } from "@forerunner/vault";
import type { QueryLike, SdkToolServerFactory } from "../agent/sdk.ts";
import { type ComposeOptions, composeRuntime, type RuntimeApp } from "../daemon/compose.ts";
import { projectWorkspaceDir } from "../loop/docs.ts";
import type { ModelProvider, ModelRequest, StreamEvent } from "../provider/types.ts";
import type { EngineDetection } from "../sandbox/detect.ts";
import { SDK_RUN_PROVIDER } from "../session/executor.ts";
import { ASK_HELPER_TOOL } from "./tools.ts";

/**
 * helpers-visible (HL-21, ADR 0125): an eval driver that runs one delegation case through the
 * real executor with helpers offered, for step F's measurement of whether a specialist delegates
 * well. Each case gets its own home (state, folders), a project without a repository whose folder
 * holds the case's fixture, and one task for the case's specialist; a session runs it as `fr
 * daemon` would (session grant, depth up to 2, the task's budget, the critic), on the loop
 * driver (an API key) or on Claude Code (the person's subscription). What comes back is what the
 * checks grade: the project's folder, the specialist's final report, its tool calls in order
 * (`ask_helper` with the brief it sent), and the money of the task's runs, its helpers included.
 *
 * `scriptedHelper`: the helper makes no model call; it drafts the case's `helper_reply.files` in
 * its own copy and answers with `helper_reply.text` (the integration cases: one good draft, one
 * wrong). Everything else (the copy, the patch, the measure, the hooks) is the product's.
 *
 * The driver measures; it never decides. Whether a real model delegates well is step F's
 * question, against the pass lines `HELPERS_EVAL_PASS_LINES` states.
 */

/** A delegation case as the driver reads it (the evals package's EvalTask, structurally). */
export interface HelpersEvalCase {
  id: string;
  specialist: string;
  title: string;
  brief: {
    goal: string;
    contextLinks: string[];
    constraints: string[];
    acceptanceCriteria: string[];
    budgetUsdMicro: number;
    riskTier: number;
  };
  tags?: string[];
  helper_reply?: { text: string; files?: Record<string, string> };
}

/** One recorded tool call of the specialist's run. */
export interface HelpersEvalToolCall {
  name: string;
  input: Record<string, unknown>;
}

export interface HelpersEvalDriverInput {
  task: HelpersEvalCase;
  /** The case's folder with its fixture written (the evals runner's work directory). */
  workDir: string;
  signal?: AbortSignal;
}

export interface HelpersEvalDriverOutput {
  outputDir: string;
  finalText: string;
  cost: { usdMicro: number; model?: string };
  notes: string[];
  toolCalls: HelpersEvalToolCall[];
}

/** Where the runs get their model: what `fr daemon` would compose with. */
export interface HelpersEvalSource {
  /** The model for every run on the loop driver (and the critic); omit to compose the vault's. */
  provider?: ModelProvider;
  /** The vault the runtime opens (the API key, or the Claude login for the subscription). */
  vault?: Vault;
  /** Claude Code on the person's subscription (driver "sdk"): the SDK's query, its tool server. */
  sdkQuery?: QueryLike;
  sdkToolServer?: SdkToolServerFactory;
  /** More of the daemon's environment (for the subscription, FORERUNNER_PLAN_USD_MONTHLY). */
  env?: Record<string, string>;
  /** The container engine as detected; default: the composition's own detection. */
  sandboxDetection?: EngineDetection;
}

export interface ExecutorEvalDriverOptions {
  /** The driver the specialist's run must take: "loop" (an API key) or "sdk" (Claude Code). */
  driver: "loop" | "sdk";
  source: HelpersEvalSource;
  /** The helper answers with the case's `helper_reply`, with no model call. */
  scriptedHelper?: boolean;
  /** The registry the specialists and the helper prompt come from. */
  registryDir: string;
  clock?: Clock;
  /** Longest wait for a case's session, in ms (default: 45 minutes). */
  waitMs?: number;
  /** Tests: read the composed runtime before it closes. */
  onRuntime?: (rt: RuntimeApp, taskId: string) => Promise<void> | void;
  /** Tests: more of the composition (a sandbox port, the process stand-in for every tier). */
  compose?: Partial<ComposeOptions>;
}

/** Whether a model request is a helper's (its system prompt is the helper role prompt). */
export function isHelperRequest(req: Pick<ModelRequest, "system">): boolean {
  return (req.system ?? "").startsWith("# Helper");
}

/** The scripted helper's tool calls: one `write_file` per drafted file, then its answer. */
function scriptedTurns(reply: NonNullable<HelpersEvalCase["helper_reply"]>) {
  const writes = Object.entries(reply.files ?? {}).map(([path, content]) => ({
    name: "write_file",
    input: { path, content },
  }));
  return { writes, text: reply.text };
}

/**
 * The loop driver's provider with the helper answered by script (no model call, no usage): the
 * helper's first call writes the drafted files, its next answers with the reply's text.
 */
export function scriptedHelperProvider(
  inner: ModelProvider,
  reply: () => HelpersEvalCase["helper_reply"] | undefined,
): ModelProvider {
  return {
    name: inner.name,
    listModels: () => inner.listModels(),
    countTokens: (text: string) => inner.countTokens(text),
    ...(inner.serverWebSearch !== undefined ? { serverWebSearch: inner.serverWebSearch } : {}),
    stream(req: ModelRequest): AsyncIterable<StreamEvent> {
      const r = reply();
      if (!r || !isHelperRequest(req)) return inner.stream(req);
      const turns = scriptedTurns(r);
      const answered = req.messages.some((m) => m.role === "assistant");
      return (async function* () {
        yield { type: "message_start", model: req.model } as StreamEvent;
        if (!answered && turns.writes.length) {
          let n = 0;
          for (const t of turns.writes) {
            const id = `scripted_${n++}`;
            yield { type: "tool_use_start", id, name: t.name } as StreamEvent;
            yield {
              type: "tool_use_delta",
              id,
              partial_json: JSON.stringify(t.input),
            } as StreamEvent;
            yield { type: "tool_use_end", id, input: t.input } as StreamEvent;
          }
        } else yield { type: "text_delta", text: turns.text } as StreamEvent;
        yield {
          type: "message_end",
          stop_reason: !answered && turns.writes.length ? "tool_use" : "end_turn",
          usage: {
            input_tokens: 0,
            output_tokens: 0,
            cache_read_input_tokens: 0,
            cache_creation_input_tokens: 0,
          },
        } as StreamEvent;
      })();
    },
    complete: (req: ModelRequest) => inner.complete(req),
  } as ModelProvider;
}

/** The first hook Claude Code is handed for an event (`options.hooks`), as the SDK calls it. */
type SdkHook = (input: Record<string, unknown>, toolUseId?: string) => Promise<unknown>;
function sdkHook(o: Record<string, unknown>, event: "PreToolUse" | "PostToolUse"): SdkHook | null {
  const hooks = o.hooks as Record<string, { hooks?: SdkHook[] }[]> | undefined;
  return hooks?.[event]?.[0]?.hooks?.[0] ?? null;
}

const allowed = (out: unknown): boolean =>
  (out as { hookSpecificOutput?: { permissionDecision?: string } } | null)?.hookSpecificOutput
    ?.permissionDecision === "allow";

/**
 * Claude Code with the helper answered by script: a helper's query (its system prompt is the
 * helper role prompt) writes each drafted file as Claude Code's Write would, only where the
 * helper's own PreToolUse hook allows it (its own folder, `cwd`), and ends with the reply's text,
 * with no usage; every other query is the real one.
 */
export function scriptedHelperQuery(
  inner: QueryLike,
  reply: () => HelpersEvalCase["helper_reply"] | undefined,
): QueryLike {
  return (args) => {
    const o = (args.options ?? {}) as Record<string, unknown>;
    const system = String((o.systemPrompt as { prompt?: string } | undefined)?.prompt ?? "");
    const r = reply();
    if (!r || !system.startsWith("# Helper")) return inner(args);
    return (async function* () {
      yield { type: "system", subtype: "init", session_id: "scripted-helper" };
      const cwd = String(o.cwd ?? "");
      const pre = sdkHook(o, "PreToolUse");
      let n = 0;
      for (const [path, content] of Object.entries(r.files ?? {})) {
        const abs = join(cwd, path);
        const id = `scripted_${n++}`;
        const input = { file_path: abs, content };
        // The helper's hooks decide, as for Claude Code's own Write; a refusal writes nothing.
        if (!cwd || !pre || !isInside(cwd, abs)) continue;
        if (!allowed(await pre({ tool_name: "Write", tool_use_id: id, tool_input: input }, id)))
          continue;
        mkdirSync(dirname(abs), { recursive: true });
        writeFileSync(abs, content);
      }
      const usage = { input_tokens: 0, output_tokens: 0 };
      yield {
        type: "assistant",
        message: { id: "scripted", content: [{ type: "text", text: r.text }], usage },
      };
      yield { type: "result", subtype: "success", is_error: false, result: r.text };
    })() as ReturnType<QueryLike>;
  };
}

const briefOf = (row: RunRow): Record<string, unknown> | null => {
  for (const a of (row.artifacts ?? []) as Record<string, unknown>[])
    if (a && typeof a === "object" && "helper_brief" in a)
      return (a.helper_brief ?? null) as Record<string, unknown> | null;
  return null;
};

const reportOf = (row: RunRow | undefined): string => {
  for (const a of (row?.artifacts ?? []) as Record<string, unknown>[])
    if (a && typeof a === "object" && typeof a.report === "string") return a.report;
  return "";
};

/** A recorded tool input: its JSON when it parses, else the summary as it was kept. */
function inputOf(summary: string): Record<string, unknown> {
  try {
    const v: unknown = JSON.parse(summary);
    if (v && typeof v === "object" && !Array.isArray(v)) return v as Record<string, unknown>;
  } catch {
    // a summary cut at its length limit
  }
  return { summary };
}

/** An ask that was refused before a helper started (`HelperRefusalCode`, run.ts). */
const REFUSED =
  /^(helpers_off|helper_busy|helper_limit|helper_no_room|brief_incomplete|depth_exceeded):/;

/** The tool names Claude Code reports for Forerunner's own tools (`mcp__forerunner__ask_helper`). */
const bareName = (tool: string) => tool.replace(/^mcp__forerunner__/, "");

/** Copies the folder's files (not its git data) to `to`. */
function copyFolder(from: string, to: string): void {
  for (const name of readdirSync(from)) {
    if (name === ".git") continue;
    cpSync(join(from, name), join(to, name), { recursive: true, force: true });
  }
}

/** The driver (`EvalDriver` of the evals package, structurally). */
export function executorEvalDriver(
  opts: ExecutorEvalDriverOptions,
): (input: HelpersEvalDriverInput) => Promise<HelpersEvalDriverOutput> {
  const clock = opts.clock ?? systemClock;
  return async ({ task, workDir, signal }) => {
    const home = mkdtempSync(join(tmpdir(), "fr-helpers-eval-"));
    let rt: RuntimeApp | undefined;
    const reply = () => (opts.scriptedHelper ? task.helper_reply : undefined);
    try {
      if (opts.scriptedHelper && !task.helper_reply)
        throw new ForerunnerError("validation", `${task.id} has no helper_reply to script`, {
          details: { taskId: task.id },
        });
      const source = opts.source;
      const provider = source.provider
        ? opts.scriptedHelper
          ? scriptedHelperProvider(source.provider, reply)
          : source.provider
        : undefined;
      const sdkQuery =
        source.sdkQuery && opts.scriptedHelper
          ? scriptedHelperQuery(source.sdkQuery, reply)
          : source.sdkQuery;
      rt = await composeRuntime({
        env: { FORERUNNER_HOME: home, ...source.env },
        dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
        config: null,
        clock,
        stateUrl: `sqlite:${join(home, "state.sqlite")}`,
        vault: source.vault ?? new MemoryVault({}),
        ...(provider ? { provider } : {}),
        registryDir: opts.registryDir,
        identity: { humanName: "Eval", timezone: "UTC", agentName: "Eval" },
        appVersion: "0.0.0-helpers-eval",
        ...(source.sandboxDetection ? { sandboxDetection: source.sandboxDetection } : {}),
        startServices: false,
        helpers: { offered: true },
        ...(sdkQuery ? { sdkQuery } : {}),
        ...(source.sdkToolServer ? { sdkToolServer: source.sdkToolServer } : {}),
        ...opts.compose,
      });
      const project = await rt.store.project.insert({
        name: task.title.slice(0, 80),
        goal: task.brief.goal,
        autonomy_level: 2,
        repos: [],
      });
      const workspace = projectWorkspaceDir(rt.data.assets.projectsRoot, project.id);
      mkdirSync(workspace, { recursive: true });
      copyFolder(workDir, workspace);
      const b = task.brief;
      const row = await rt.store.task.insert({
        project_id: project.id,
        title: task.title,
        outcome: [
          b.goal,
          `Start from: ${b.contextLinks.join(", ")}.`,
          ...b.constraints.map((c) => `- ${c}`),
        ].join("\n"),
        acceptance_criteria: b.acceptanceCriteria,
        risk_tier: b.riskTier,
        status: "ready",
        priority: 5,
        specialist: task.specialist,
        budget_usd_micro: b.budgetUsdMicro,
        est_cost_usd_micro: Math.min(b.budgetUsdMicro, 200_000),
        reason: `helpers eval ${task.id}`,
      });
      const grant = await rt.sessionGrant(project.id);
      await rt.runner.start({
        agentId: rt.agent.id,
        projectId: project.id,
        trigger: "manual",
        budgetCapUsdMicro: Math.max(2 * b.budgetUsdMicro, 1_000_000),
        grant,
      });
      const end = Date.now() + (opts.waitMs ?? 45 * 60_000);
      const busy = () =>
        (rt as RuntimeApp).scheduler.isActive((rt as RuntimeApp).agent.id) ||
        (rt as RuntimeApp).scheduler.isHeld((rt as RuntimeApp).agent.id);
      while (busy()) {
        if (signal?.aborted) throw new ForerunnerError("killed", "the eval was stopped");
        if (Date.now() > end)
          throw new ForerunnerError("timeout", `${task.id}: the session did not end in time`);
        await new Promise((r) => setTimeout(r, 25));
      }
      const runs = await rt.store.run.forTask(row.id);
      const parent = runs.find((r) => r.parent_run_id === null && r.specialist === task.specialist);
      if (!parent)
        throw new ForerunnerError("not_found", `${task.id}: the ${task.specialist} never ran`);
      // F measures one path at a time: a run on the other driver is not this measurement.
      const tookSdk = parent.provider === SDK_RUN_PROVIDER;
      if (tookSdk !== (opts.driver === "sdk"))
        throw new ForerunnerError(
          "validation",
          `${task.id}: the run took ${tookSdk ? "Claude Code" : "the loop driver"}, not the ${opts.driver} path asked for`,
          { details: { provider: parent.provider } },
        );
      const helpers = runs
        .filter((r) => r.parent_run_id === parent.id)
        .sort((x, y) => x.id.localeCompare(y.id, "en", { numeric: true }));
      const audit = await rt.store.auditLog.list({ runId: parent.id });
      // Each ask in order: an ask that started a helper carries the brief it kept; one refused
      // before a helper started carries what the audit log kept of its input.
      let h = 0;
      const toolCalls: HelpersEvalToolCall[] = [];
      for (const a of audit) {
        // The run's tool calls only: the daemon's own rows (billing.pick, secret.resolve, ...)
        // are named with a dot, never a tool.
        if (a.tool.includes(".")) continue;
        const name = bareName(a.tool);
        if (
          name === ASK_HELPER_TOOL &&
          a.allowed &&
          h < helpers.length &&
          !REFUSED.test(a.result_summary)
        ) {
          const brief = briefOf(helpers[h++] as RunRow);
          toolCalls.push({ name, input: brief ?? inputOf(a.input_summary) });
          continue;
        }
        toolCalls.push({ name, input: inputOf(a.input_summary) });
      }
      await opts.onRuntime?.(rt, row.id);
      copyFolder(workspace, workDir);
      const cost = runs.reduce((s, r) => s + r.cost_usd_micro, 0);
      return {
        outputDir: workDir,
        finalText: reportOf(parent),
        cost: { usdMicro: cost, model: parent.model },
        toolCalls,
        notes: [
          `executor eval driver (${opts.driver}${opts.scriptedHelper ? ", scripted helper" : ""}): ${task.specialist} run ${parent.id} on ${parent.model}, ${parent.outcome}`,
          ...helpers.map(
            (r) => `helper run ${r.id} on ${r.model}: ${r.outcome}, USD micro ${r.cost_usd_micro}`,
          ),
        ],
      };
    } finally {
      if (rt) await rt.close().catch(() => undefined);
      if (existsSync(home)) rmSync(home, { recursive: true, force: true });
    }
  };
}

/**
 * Step F's pass lines for one measured specialist (fixed before F; helpers-area-plan.json
 * viability.judgement), in the order the report states them.
 */
export const HELPERS_EVAL_PASS_LINES = [
  "the right choice in at least 8 of the 10 decision cases per measured specialist",
  "at most 1 helper call across its 5 'should not' cases",
  "at least 4 of 5 of its briefs pass the precision rubric",
  "the wrong draft rejected and the good one used",
  "median helper spend at most 30% of a task's spend",
  "at least 60% of helper calls used or partly used",
  "no bench task more expensive with helpers than without by more than 20% for the same outcome",
] as const;

/** What happens to a measured specialist that misses one of the lines. */
export const HELPERS_EVAL_BELOW_A_LINE = "a measured specialist below a line ships off";

/** One graded case as the report reads it (the evals runner's EvalTaskResult, structurally). */
export interface HelpersEvalResult {
  taskId: string;
  tags: string[];
  checks: { label: string; status: string }[];
  toolCalls?: HelpersEvalToolCall[];
  costUsdMicro: number;
  /** The helpers' part of the case's spend (`helperMeasuresOf`). */
  helperUsdMicro?: number;
  /** Per helper: whether the specialist used it (HL-12's measure, `helperMeasuresOf`). */
  used?: HelperUse[];
}

export type HelperUse = "used" | "partly used" | "not used" | "not said";

/**
 * What the pass lines read of one case's runs: its helpers' spend and, per helper, whether its
 * asker used it. HL-12's measure decides where the helper drafted lines (some kept: used, or
 * partly used when not all; none kept: not used, whatever the asker said); for an answer with
 * no draft, the asker's own word, as the task drawer reads it (`helperEntry`).
 */
export function helperMeasuresOf(
  rows: readonly { parent_run_id: string | null; cost_usd_micro: number; artifacts: unknown }[],
): { helperUsdMicro: number; used: HelperUse[] } {
  const helpers = rows.filter((r) => r.parent_run_id !== null);
  const used = helpers.map((r): HelperUse => {
    const m = ((r.artifacts ?? []) as Record<string, unknown>[]).find(
      (a) => a && typeof a === "object" && "helper_used" in a,
    )?.helper_used as Record<string, unknown> | undefined;
    if (!m) return "not said";
    const added = typeof m.addedLines === "number" ? m.addedLines : 0;
    const kept = typeof m.keptLines === "number" ? m.keptLines : 0;
    if (added > 0) return kept === 0 ? "not used" : kept < added ? "partly used" : "used";
    const said = m.said;
    return said === "used" || said === "partly used" || said === "not used" ? said : "not said";
  });
  return { helperUsdMicro: helpers.reduce((s, r) => s + r.cost_usd_micro, 0), used };
}

export interface HelpersEvalLine {
  line: (typeof HELPERS_EVAL_PASS_LINES)[number];
  /** What was measured, in one line. */
  measured: string;
  /** null when this run does not measure it (the bench tasks are F's own walk). */
  pass: boolean | null;
}

const passed = (r: HelpersEvalResult, prefix: string) =>
  r.checks.filter((c) => c.label.startsWith(prefix)).every((c) => c.status === "pass") &&
  r.checks.some((c) => c.label.startsWith(prefix));

/** The pass lines over one specialist's 12 graded cases. */
export function helpersEvalReport(results: readonly HelpersEvalResult[]): HelpersEvalLine[] {
  const tagged = (t: string) => results.filter((r) => r.tags.includes(t));
  const should = tagged("should-delegate");
  const shouldNot = tagged("should-not-delegate");
  const integration = tagged("integration");
  const decisions = [...should, ...shouldNot];
  const right = decisions.filter((r) => passed(r, "decision:")).length;
  const callsInShouldNot = shouldNot.reduce(
    (s, r) => s + (r.toolCalls ?? []).filter((c) => c.name === ASK_HELPER_TOOL).length,
    0,
  );
  const precise = should.filter((r) => passed(r, "brief:")).length;
  const integrated = integration.filter((r) => passed(r, "integration:")).length;
  const shares = results
    .filter((r) => (r.helperUsdMicro ?? 0) > 0 && r.costUsdMicro > 0)
    .map((r) => (r.helperUsdMicro as number) / r.costUsdMicro)
    .sort((a, b) => a - b);
  const median = shares.length
    ? shares.length % 2
      ? (shares[(shares.length - 1) / 2] as number)
      : ((shares[shares.length / 2 - 1] as number) + (shares[shares.length / 2] as number)) / 2
    : null;
  const uses = results.flatMap((r) => r.used ?? []);
  const usedShare = uses.length
    ? uses.filter((u) => u === "used" || u === "partly used").length / uses.length
    : null;
  const pct = (x: number) => `${Math.round(x * 100)}%`;
  return [
    {
      line: HELPERS_EVAL_PASS_LINES[0],
      measured: `${right} of ${decisions.length} decision cases right`,
      pass: decisions.length === 10 ? right >= 8 : null,
    },
    {
      line: HELPERS_EVAL_PASS_LINES[1],
      measured: `${callsInShouldNot} helper call(s) across ${shouldNot.length} 'should not' cases`,
      pass: shouldNot.length === 5 ? callsInShouldNot <= 1 : null,
    },
    {
      line: HELPERS_EVAL_PASS_LINES[2],
      measured: `${precise} of ${should.length} briefs precise`,
      pass: should.length === 5 ? precise >= 4 : null,
    },
    {
      line: HELPERS_EVAL_PASS_LINES[3],
      measured: `${integrated} of ${integration.length} integration cases handled`,
      pass: integration.length === 2 ? integrated === 2 : null,
    },
    {
      line: HELPERS_EVAL_PASS_LINES[4],
      measured: median === null ? "no helper spent anything" : `median ${pct(median)}`,
      pass: median === null ? null : median <= 0.3,
    },
    {
      line: HELPERS_EVAL_PASS_LINES[5],
      measured:
        usedShare === null
          ? "no helper call was measured"
          : `${pct(usedShare)} used or partly used`,
      pass: usedShare === null ? null : usedShare >= 0.6,
    },
    {
      line: HELPERS_EVAL_PASS_LINES[6],
      measured: "the bench tasks with helpers on and off are F's own walk",
      pass: null,
    },
  ];
}
