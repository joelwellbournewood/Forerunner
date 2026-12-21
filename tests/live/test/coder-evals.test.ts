import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { lastIsToolResult } from "@forerunner/e2e";
import { join, SimulatedClock } from "@forerunner/platform";
import {
  type EvalTaskLite,
  HELPER_TAG,
  loadRegistry,
  MODE_DEFAULTS,
  type ModelRequest,
} from "@forerunner/runtime";
import { FakeProvider, type ScriptedReply, textReply } from "@forerunner/testenv";
import { afterEach, describe, expect, it } from "vitest";
import {
  CODER_BAR,
  CODER_EVAL_TASKS,
  type CoderEvalSession,
  checkCoderEvals,
  coderEvalCeilingUsd,
  coderEvalPlan,
  coderEvalReport,
  coderEvalTasks,
  coderExpected,
  openCoderEvals,
  runCoderEvals,
  taskOfLabel,
} from "../src/coder-evals.ts";
import { DRY_RUN_PRICING, dryRunCredentials } from "../src/dry-run.ts";
import { estimateSpend } from "../src/estimate.ts";
import {
  type LiveProvider,
  liveProvider,
  removeTreeOrWarn,
  repositoryRegistryDir,
} from "../src/harness.ts";
import { writeReport } from "../src/report.ts";

/**
 * The offline dry run of live-9 (`test/live-9-coder-evals.live.test.ts`): the daemon's eval
 * runner on the first coder tasks through the metered provider with a scripted provider inside
 * (no network), the grader's commands in the process stand-in (the composition's test-only pin,
 * allowed here, never in the live run). Checks the task choice, `maxTasks`, the bar's reasons,
 * the per-task cost from the metered calls and the report's fields, with the prompt version
 * and the system prompt's hash read from the registry and each request.
 */

const MODEL = "fake-sonnet";
const EFFORT = MODE_DEFAULTS.coder.effort;
const registry = loadRegistry(repositoryRegistryDir());
const temps: string[] = [];
const sessions: CoderEvalSession[] = [];

afterEach(async () => {
  for (const s of sessions.splice(0)) await s.close();
  for (const d of temps.splice(0)) removeTreeOrWarn(d);
});

const fromTask = (id: string) => (r: ModelRequest) => taskOfLabel(r.origin?.label ?? null) === id;

/** The files a task's reference solution writes (`expected_files` in its JSON, kept by the loose parse). */
function expectedFiles(t: EvalTaskLite): Record<string, string> {
  const files = (t as EvalTaskLite & { expected_files?: Record<string, string> }).expected_files;
  if (!files || Object.keys(files).length === 0) throw new Error(`${t.id} has no expected_files`);
  return files;
}

/** Right answers: write the reference files in one turn, then say so. */
function rightReplies(tasks: readonly EvalTaskLite[]): ScriptedReply[] {
  return tasks.flatMap((t) => [
    {
      when: (r: ModelRequest) => fromTask(t.id)(r) && !lastIsToolResult(r),
      reply: {
        toolCalls: Object.entries(expectedFiles(t)).map(([path, content]) => ({
          name: "write_file",
          input: { path, content },
        })),
      },
      times: 1,
    },
    textReply(`Done: ${t.id}, tests pass.`, {
      when: (r) => fromTask(t.id)(r) && lastIsToolResult(r),
      times: 1,
    }),
  ]);
}

/** Wrong answers: claim it is done without writing anything. */
function wrongReplies(tasks: readonly EvalTaskLite[]): ScriptedReply[] {
  return tasks.map((t) => textReply(`Done: ${t.id}.`, { when: fromTask(t.id), times: 1 }));
}

function meteredDryRun(replies: ScriptedReply[]): { lp: LiveProvider; inner: FakeProvider } {
  const clock = new SimulatedClock("2026-12-21T06:00:00Z");
  const ledgerDir = mkdtempSync(join(tmpdir(), "fr-live-dry-coder-"));
  temps.push(ledgerDir);
  const inner = new FakeProvider({
    mode: "script",
    clock,
    latency: "none",
    onNoMatch: "throw",
    replies,
  });
  const lp = liveProvider({
    env: { FORERUNNER_LIVE_RUN: "dry-run-coder-evals" },
    clock,
    inner,
    credentials: dryRunCredentials(),
    ledgerPath: join(ledgerDir, "spend.json"),
    config: { capUsd: 100, runCapUsd: 15, warnShare: 0.8 },
    pricing: DRY_RUN_PRICING,
    onWarn: () => undefined,
  });
  return { lp, inner };
}

async function standIn(lp: LiveProvider, maxTasks: number): Promise<CoderEvalSession> {
  const s = await openCoderEvals({
    lp,
    model: MODEL,
    effort: EFFORT,
    pricing: DRY_RUN_PRICING,
    maxTasks,
    sandbox: "process-stand-in",
  });
  sessions.push(s);
  return s;
}

describe("live-9 coder evals, dry run (scripted provider, process stand-in, no network)", () => {
  it("takes the first N coder tasks that are not 'helper' cases, in file order", () => {
    const all = coderEvalTasks(registry, 1000);
    expect(all).toHaveLength(20);
    expect(all.some((t) => t.tags.includes(HELPER_TAG))).toBe(false);
    const ten = coderEvalTasks(registry, CODER_EVAL_TASKS).map((t) => t.id);
    expect(ten).toEqual(all.slice(0, 10).map((t) => t.id));
    expect(ten).toEqual(
      Array.from({ length: 10 }, (_, i) => `coder-${String(i + 1).padStart(3, "0")}`),
    );
    // Every chosen task is graded by commands, so none is left to the critic.
    for (const t of coderEvalTasks(registry, CODER_EVAL_TASKS)) {
      expect(
        t.checks.some((c) => c.kind === "command_exit0"),
        t.id,
      ).toBe(true);
    }
  });

  it("right answers on two tasks: both pass, only those two run, every request carries the registry's coder prompt", async () => {
    const tasks = coderEvalTasks(registry, 2);
    const ids = tasks.map((t) => t.id);
    const { lp, inner } = meteredDryRun(rightReplies(tasks));
    const s = await standIn(lp, 2);
    const r = await runCoderEvals(s);
    console.log(
      `dry run right answers: ${JSON.stringify(r.outcome)}; ${r.check.reasons.join("; ")}`,
    );

    expect(r.outcome).toMatchObject({ total: 2, passed: 2, failed: 0, needsModel: 0, passRate: 1 });
    expect(inner.remainingReplies()).toBe(0);
    // maxTasks: only the two chosen tasks reached the model, two calls each.
    const labelled = s.log.requests.map((q) => taskOfLabel(q.label));
    expect(new Set(labelled)).toEqual(new Set(ids));
    expect(labelled).toHaveLength(4);
    // The prompt and its version come from the registry and the requests, not from constants.
    const expected = coderExpected();
    expect(s.expected).toEqual(expected);
    expect(expected.promptVersion).toBe(registry.specialists.get("coder")?.promptVersion);
    expect(expected.promptVersion).toMatch(/^coder@1\.2\.0\+[0-9a-f]{8}$/);
    for (const q of s.log.requests) {
      expect(q.systemSha).toBe(expected.systemSha);
      expect(q.model).toBe(MODEL);
      expect(q.effort).toBe(EFFORT);
      expect(q.tools).toEqual(expect.arrayContaining(["write_file", "run_command"]));
    }
    // Per-task cost from the metered calls' labels.
    expect(r.perTask.map((t) => t.task)).toEqual(ids);
    for (const t of r.perTask) {
      expect(t.calls).toBe(2);
      expect(t.usd).toBeGreaterThan(0);
      expect(t.callStatus).toEqual(["ok", "ok"]);
    }
    expect(r.perTask.reduce((n, t) => n + t.usd, 0)).toBeCloseTo(
      lp.provider.calls.reduce((n, c) => n + c.usd, 0),
      10,
    );
    // Two decided tasks are below the live bar; scaled to two tasks, the bar is met.
    expect(r.check.reasons).toEqual(["2 decided task(s); the bar needs at least 10"]);
    const two = checkCoderEvals(
      r.outcome,
      { tasks: s.tasks, requests: s.log.requests, calls: lp.provider.calls, expected },
      { passRate: CODER_BAR.passRate, minDecided: 2 },
    );
    expect(two).toEqual({ pass: true, reasons: [] });

    const report = coderEvalReport(s, r);
    expect(report).toMatchObject({
      specialist: "coder",
      promptVersion: expected.promptVersion,
      systemSha: expected.systemSha,
      model: MODEL,
      effort: EFFORT,
      sandbox: "process-stand-in",
      maxTasks: 2,
      tasks: ids,
      total: 2,
      passed: 2,
      failed: 0,
      needsModel: 0,
      decided: 2,
      passRate: 1,
      bar: CODER_BAR,
      pass: false,
    });
    const dir = mkdtempSync(join(tmpdir(), "fr-live-dry-coder-report-"));
    temps.push(dir);
    const file = writeReport(dir, "coder-evals-dry-run", report);
    const back = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
    expect(back.promptVersion).toBe(expected.promptVersion);
    expect((back.perTask as { usd: number }[]).every((t) => t.usd > 0)).toBe(true);
    console.log(`dry run report ${file}: ${JSON.stringify(report)}`);
  });

  it("wrong answers (done claimed, nothing written): both fail with the pass rate named", async () => {
    const { lp } = meteredDryRun(wrongReplies(coderEvalTasks(registry, 2)));
    const s = await standIn(lp, 2);
    const r = await runCoderEvals(s, { passRate: CODER_BAR.passRate, minDecided: 2 });
    console.log(`dry run wrong answers: ${r.check.reasons.join("; ")}`);
    expect(r.outcome).toMatchObject({ total: 2, passed: 0, failed: 2, passRate: 0 });
    expect(r.check.reasons).toEqual(["pass rate 0.00 (0 of 2); the bar needs 0.9"]);
  });

  it("a request without the registry's coder prompt is named", async () => {
    const { lp } = meteredDryRun(rightReplies(coderEvalTasks(registry, 1)));
    const s = await standIn(lp, 1);
    const r = await runCoderEvals(s, { passRate: CODER_BAR.passRate, minDecided: 1 });
    expect(r.check.reasons).toEqual([]);
    const tampered = { ...s.expected, systemSha: "0000000000000000" };
    const c = checkCoderEvals(
      r.outcome,
      { tasks: s.tasks, requests: s.log.requests, calls: lp.provider.calls, expected: tampered },
      { passRate: CODER_BAR.passRate, minDecided: 1 },
    );
    expect(c.reasons).toEqual(
      s.log.requests.map(
        (q, i) =>
          `request ${i + 1} carries system prompt ${q.systemSha}, not the registry's ${s.expected.promptVersion} prompt (0000000000000000)`,
      ),
    );
  });

  it("the container sandbox not ready: refused before any model call", async () => {
    const { lp } = meteredDryRun([]);
    await expect(
      openCoderEvals({
        lp,
        model: MODEL,
        effort: EFFORT,
        pricing: DRY_RUN_PRICING,
        maxTasks: CODER_EVAL_TASKS,
        sandbox: "container",
        detection: {
          engine: "none",
          reason: "no engine in this dry run",
          checkedAt: "2026-12-21T06:00:00Z",
        },
      }),
    ).rejects.toThrow(
      /^the container sandbox is not ready \(.+\); the coder evals run their commands in it, so nothing was spent$/,
    );
    expect(lp.provider.calls).toHaveLength(0);
  });

  it("the pre-run estimate for ten tasks stays under the ceiling of their budgets", () => {
    const { lp } = meteredDryRun([]);
    const tasks = coderEvalTasks(registry, CODER_EVAL_TASKS);
    const spec = registry.specialists.get("coder");
    const plan = coderEvalPlan(tasks, {
      model: MODEL,
      countTokens: (t) => lp.provider.countTokens(t),
      coderPrompt: spec?.prompt ?? "",
    });
    const ceiling = coderEvalCeilingUsd(tasks);
    expect(ceiling).toBe(5);
    const e = estimateSpend("live-9-coder-evals", plan, ceiling, DRY_RUN_PRICING);
    console.log(
      `dry run estimate: expected USD ${e.expectedUsd.toFixed(4)}, ceiling USD ${e.ceilingUsd}`,
    );
    expect(e.expectedUsd).toBeGreaterThan(0);
    expect(e.expectedUsd).toBeLessThan(ceiling);
    expect(e.ceilingUsd).toBe(ceiling);
  });
});
