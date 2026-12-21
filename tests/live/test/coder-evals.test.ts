import { copyFileSync, cpSync, existsSync, mkdtempSync, readFileSync } from "node:fs";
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
import type { Refusal } from "../src/budget.ts";
import {
  CODER_BAR,
  CODER_EVAL_TASKS,
  type CoderEvalSession,
  type CoderPart,
  type CoderPartReport,
  checkCoderEvals,
  coderEvalCeilingUsd,
  coderEvalParts,
  coderEvalPlan,
  coderEvalReport,
  coderEvalTasks,
  coderExpected,
  coderPartEstimate,
  coderPartFile,
  combineCoderParts,
  openCoderEvals,
  runCoderEvals,
  runCoderPart,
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
 * and the system prompt's hash read from the registry and each request; the live run's split
 * in two parts (each part's report written as it ends with the calls the live budget refused
 * during it, the budget guard before each part) and the combine that judges the bar over both.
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

function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  temps.push(dir);
  return dir;
}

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

/** A right answer whose last call reports `outputTokens` written (what it then costs, metered). */
function costlyRightReplies(t: EvalTaskLite, outputTokens: number): ScriptedReply[] {
  const [write, done] = rightReplies([t]);
  if (!write || !done) throw new Error("rightReplies gave fewer than two replies");
  return [
    write,
    {
      ...done,
      reply: { ...done.reply, usage: { output_tokens: outputTokens } },
    },
  ];
}

/** Wrong answers: claim it is done without writing anything. */
function wrongReplies(tasks: readonly EvalTaskLite[]): ScriptedReply[] {
  return tasks.map((t) => textReply(`Done: ${t.id}.`, { when: fromTask(t.id), times: 1 }));
}

function meteredDryRun(
  replies: ScriptedReply[],
  opts: { runCapUsd?: number } = {},
): { lp: LiveProvider; inner: FakeProvider } {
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
    config: { capUsd: 100, runCapUsd: opts.runCapUsd ?? 15, warnShare: 0.8 },
    pricing: DRY_RUN_PRICING,
    onWarn: () => undefined,
  });
  return { lp, inner };
}

async function standIn(
  lp: LiveProvider,
  maxTasks: number,
  registryDir?: string,
): Promise<CoderEvalSession> {
  const s = await openCoderEvals({
    lp,
    model: MODEL,
    effort: EFFORT,
    pricing: DRY_RUN_PRICING,
    maxTasks,
    sandbox: "process-stand-in",
    ...(registryDir ? { registryDir } : {}),
  });
  sessions.push(s);
  return s;
}

/** A part's estimate as the live file makes it, at the dry run's prices. */
function partEstimate(lp: LiveProvider, part: CoderPart) {
  return coderPartEstimate(part, {
    model: MODEL,
    countTokens: (t) => lp.provider.countTokens(t),
    coderPrompt: registry.specialists.get("coder")?.prompt ?? "",
    pricing: DRY_RUN_PRICING,
  });
}

const usdOf = (lp: LiveProvider): number => lp.provider.calls.reduce((n, c) => n + c.usd, 0);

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
    // Per-task cost from the metered calls' labels, each within its own budget.
    expect(r.perTask.map((t) => t.task)).toEqual(ids);
    for (const t of r.perTask) {
      expect(t.budgetUsd).toBe(0.5);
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
    const r = await runCoderEvals(s, { bar: { passRate: CODER_BAR.passRate, minDecided: 2 } });
    console.log(`dry run wrong answers: ${r.check.reasons.join("; ")}`);
    expect(r.outcome).toMatchObject({ total: 2, passed: 0, failed: 2, passRate: 0 });
    expect(r.check.reasons).toEqual(["pass rate 0.00 (0 of 2); the bar needs 0.9"]);
  });

  it("a request without the registry's coder prompt is named", async () => {
    const { lp } = meteredDryRun(rightReplies(coderEvalTasks(registry, 1)));
    const s = await standIn(lp, 1);
    const r = await runCoderEvals(s, { bar: { passRate: CODER_BAR.passRate, minDecided: 1 } });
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

  it("a task id that two eval files carry: the runner runs it twice, and only the task count names it", async () => {
    // A registry copy whose coder eval set has a second file with coder-001's id (after the
    // first ten, so the harness's choice is unchanged). The part's copy of the eval set takes
    // every file with a chosen id, so the runner runs two tasks where the harness chose one;
    // every request is from coder-001 with the registry's prompt, coder-001 made calls, and
    // both runs pass, so no other condition notices.
    const copy = join(tempDir("fr-live-dry-coder-registry-"), "registry");
    cpSync(repositoryRegistryDir(), copy, { recursive: true });
    const set = loadRegistry(copy).specialists.get("coder")?.evalSetDir ?? "";
    copyFileSync(
      join(set, "001-add-clamp-function.json"),
      join(set, "033-duplicate-of-clamp.json"),
    );
    const copied = loadRegistry(copy);
    const [first] = coderEvalTasks(copied, CODER_EVAL_TASKS);
    if (!first) throw new Error("no coder task");
    expect(coderEvalTasks(copied, CODER_EVAL_TASKS).map((t) => t.id)).toEqual(
      coderEvalTasks(registry, CODER_EVAL_TASKS).map((t) => t.id),
    );
    const { lp } = meteredDryRun([...rightReplies([first]), ...rightReplies([first])]);
    const s = await standIn(lp, CODER_EVAL_TASKS, copy);
    const [part] = coderEvalParts([first], 1);
    if (!part) throw new Error("no part");
    const r = await runCoderEvals(s, { tasks: part.tasks, bar: null });
    console.log(
      `dry run duplicate id: ${JSON.stringify(r.outcome)}; ${r.check.reasons.join("; ")}`,
    );
    expect(r.outcome).toMatchObject({ total: 2, passed: 2, failed: 0 });
    expect(new Set(s.log.requests.map((q) => taskOfLabel(q.label)))).toEqual(new Set([first.id]));
    expect(r.perTask).toMatchObject([{ task: first.id, calls: 4 }]);
    expect(r.check.reasons).toEqual(["the runner ran 2 task(s), the harness chose 1"]);
  });

  it("a task over its own eval budget fails with its id and figures; within it, nothing is named", async () => {
    const [t1, t2] = coderEvalTasks(registry, 2);
    if (!t1 || !t2) throw new Error("two tasks expected");
    // coder-001's last call reports 75,000 tokens written: USD 0.75 at the dry run's prices,
    // over the USD 0.50 its eval file gives it; coder-002 answers at its normal size. The task
    // passes its checks, so only the budget condition notices.
    const { lp } = meteredDryRun([...costlyRightReplies(t1, 75_000), ...rightReplies([t2])]);
    const s = await standIn(lp, 2);
    const r = await runCoderEvals(s, { bar: null });
    const [over, within] = r.perTask;
    if (!over || !within) throw new Error("two task costs expected");
    console.log(`dry run over budget: ${r.check.reasons.join("; ")}`);
    expect(r.check.reasons).toEqual([
      `task ${t1.id} spent USD ${over.usd.toFixed(4)}, over its budget of USD 0.50`,
    ]);
    expect(r.outcome).toMatchObject({ total: 2, passed: 2, failed: 0 });
    // The budgets are the eval set's, read per task.
    expect(r.perTask.map((t) => t.budgetUsd)).toEqual([
      t1.brief.budgetUsdMicro / 1e6,
      t2.brief.budgetUsdMicro / 1e6,
    ]);
    expect(over.budgetUsd).toBe(0.5);
    expect(over.usd).toBeGreaterThan(0.5);
    expect(within.usd).toBeLessThan(0.5);
  });

  it("the live run's two parts: coder-001 to coder-005, then coder-006 to coder-010", () => {
    const ten = coderEvalTasks(registry, CODER_EVAL_TASKS);
    const parts = coderEvalParts(ten);
    const ids = (from: number) =>
      Array.from({ length: 5 }, (_, i) => `coder-${String(from + i).padStart(3, "0")}`);
    expect(parts.map((p) => [p.part, p.tasks.map((t) => t.id)])).toEqual([
      [1, ids(1)],
      [2, ids(6)],
    ]);
    // Each part's ceiling is its own tasks' budgets; the two together are the ten's.
    expect(parts.map((p) => coderEvalCeilingUsd(p.tasks))).toEqual([2.5, 2.5]);
    expect(coderEvalCeilingUsd(ten)).toBe(5);
  });

  it("two parts, then the combine: each part's report is written as it ends; the combine refuses fewer than 10 decided tasks", async () => {
    const { lp } = meteredDryRun(rightReplies(coderEvalTasks(registry, 2)));
    const s = await standIn(lp, 2);
    const [p1, p2] = coderEvalParts(s.tasks, 1);
    if (!p1 || !p2) throw new Error("two parts expected");
    const dir = tempDir("fr-live-dry-coder-parts-");
    const files = [coderPartFile(dir, 1), coderPartFile(dir, 2)];

    const one = await runCoderPart(s, p1, { dir, run: lp.run, estimate: partEstimate(lp, p1) });
    // Part 1's report is on disk as soon as part 1 ends: before part 2 and before the combine.
    expect(one.file).toBe(files[0]);
    expect(JSON.parse(readFileSync(one.file, "utf8"))).toEqual(one.report);
    expect(existsSync(files[1] ?? "")).toBe(false);
    expect(one.report).toMatchObject({
      run: lp.run,
      part: 1,
      tasks: ["coder-001"],
      total: 1,
      passed: 1,
      failed: 0,
      decided: 1,
      passRate: 1,
      reasons: [],
    });
    expect(one.report.error).toBeUndefined();
    expect(one.report.skipped).toBeUndefined();
    expect(one.report.perTask.map((t) => [t.task, t.calls])).toEqual([["coder-001", 2]]);
    expect(one.report.meteredUsd).toBeGreaterThan(0);
    expect(one.report.meteredUsd).toBeCloseTo(usdOf(lp), 10);
    // A combine before part 2 has written its report names the missing report.
    expect(combineCoderParts({ files, run: lp.run, tasks: s.tasks }).reasons).toEqual([
      `part 2 wrote no report (${files[1]})`,
      "1 decided task(s); the bar needs at least 10",
    ]);

    const two = await runCoderPart(s, p2, { dir, run: lp.run, estimate: partEstimate(lp, p2) });
    expect(two.report).toMatchObject({ part: 2, tasks: ["coder-002"], passed: 1, reasons: [] });
    const all = combineCoderParts({ files, run: lp.run, tasks: s.tasks });
    expect(all).toMatchObject({
      tasks: ["coder-001", "coder-002"],
      total: 2,
      passed: 2,
      failed: 0,
      decided: 2,
      passRate: 1,
      bar: CODER_BAR,
      pass: false,
    });
    expect(all.reasons).toEqual(["2 decided task(s); the bar needs at least 10"]);
    expect(all.perTask.map((t) => t.task)).toEqual(["coder-001", "coder-002"]);
    expect(all.meteredUsd).toBeCloseTo(usdOf(lp), 10);
    const file = writeReport(dir, "coder-evals-run1", all);
    console.log(
      `dry run parts: ${one.file}, ${two.file}; combined ${file}: ${all.reasons.join("; ")}`,
    );
  });

  it("the combine judges the bar over both parts' reports: ten decided at 0.9 pass; fewer decided, a lower rate, or a part from another run fail", () => {
    const ten = coderEvalTasks(registry, CODER_EVAL_TASKS);
    const parts = coderEvalParts(ten);
    const dir = tempDir("fr-live-dry-coder-combine-");
    const files = parts.map((p) => coderPartFile(dir, p.part));
    const run = "dry-run-coder-combine";
    const write = (
      p: CoderPart | undefined,
      o: {
        passed: number;
        failed: number;
        needsModel?: number;
        run?: string;
        tasks?: string[];
        reasons?: string[];
        refusals?: Refusal[];
      },
    ) => {
      if (!p) throw new Error("no part");
      const decided = o.passed + o.failed;
      const report: CoderPartReport = {
        run: o.run ?? run,
        part: p.part,
        tasks: o.tasks ?? p.tasks.map((t) => t.id),
        specialist: "coder",
        promptVersion: coderExpected().promptVersion,
        systemSha: coderExpected().systemSha,
        model: MODEL,
        effort: EFFORT,
        sandbox: "container",
        total: p.tasks.length,
        passed: o.passed,
        failed: o.failed,
        needsModel: o.needsModel ?? 0,
        decided,
        passRate: decided ? o.passed / decided : 0,
        costUsd: 0.5,
        meteredUsd: 0.5,
        perTask: p.tasks.map((t) => ({
          task: t.id,
          calls: 3,
          usd: 0.1,
          budgetUsd: 0.5,
          tokensIn: 9000,
          tokensOut: 700,
          stopReasons: ["tool_use", "tool_use", "end_turn"],
          callStatus: ["ok", "ok", "ok"],
        })),
        wallMs: 1,
        reasons: o.reasons ?? [],
        refusals: o.refusals ?? [],
      };
      writeReport(dir, `coder-evals-part${p.part}`, report);
    };
    const judge = () => combineCoderParts({ files, run, tasks: ten });
    write(parts[0], { passed: 5, failed: 0 });
    write(parts[1], { passed: 5, failed: 0 });
    expect(judge()).toMatchObject({
      decided: 10,
      passRate: 1,
      pass: true,
      reasons: [],
      refusals: [],
    });
    expect(judge().perTask.map((t) => t.task)).toEqual(ten.map((t) => t.id));
    write(parts[1], { passed: 4, failed: 1 });
    expect(judge()).toMatchObject({ decided: 10, passRate: 0.9, pass: true, reasons: [] });
    write(parts[1], { passed: 3, failed: 2 });
    expect(judge().reasons).toEqual(["pass rate 0.80 (8 of 10); the bar needs 0.9"]);
    write(parts[1], { passed: 4, failed: 0, needsModel: 1 });
    expect(judge().reasons).toEqual(["9 decided task(s); the bar needs at least 10"]);
    write(parts[1], { passed: 5, failed: 0, run: "an-earlier-run" });
    expect(judge().reasons).toEqual([
      `part 2's report is from run an-earlier-run, not ${run}`,
      "5 decided task(s); the bar needs at least 10",
    ]);
    // A harness condition part 2 did not meet fails the whole run, whatever the pass rate.
    write(parts[1], { passed: 5, failed: 0, reasons: ["task coder-007 made no model call"] });
    expect(judge().reasons).toEqual(["part 2: task coder-007 made no model call"]);
    // Both parts read, but part 2 ran part 1's tasks again: ten decided, not the ten chosen.
    const firstFive = parts[0]?.tasks.map((t) => t.id) ?? [];
    write(parts[1], { passed: 5, failed: 0, tasks: firstFive });
    expect(judge().reasons).toEqual([
      `the parts chose ${[...firstFive, ...firstFive].join(", ")}; the harness chose ${ten.map((t) => t.id).join(", ")}`,
    ]);
    // A call the live budget refused in part 1 fails the run, named, whatever the pass rate,
    // and the refusal is in the combined report.
    const refused: Refusal = {
      at: "2026-12-21T06:30:00.000Z",
      model: MODEL,
      estimateUsd: 0.168,
      reason:
        "a call on fake-sonnet estimated at USD 0.1680 would take this run to USD 5.0500, over the per-run cap of USD 5.0000 (this run USD 4.8820, in flight USD 0.0000, ledger total USD 4.8820)",
      snapshot: {
        capUsd: 100,
        runCapUsd: 5,
        ledgerUsd: 4.882,
        runUsd: 4.882,
        inFlightUsd: 0,
        remainingUsd: 95.118,
        remainingRunUsd: 0.118,
        warnedCap: false,
        warnedRun: true,
      },
    };
    write(parts[0], { passed: 5, failed: 0, refusals: [refused] });
    write(parts[1], { passed: 5, failed: 0 });
    const withRefusal = judge();
    expect(withRefusal).toMatchObject({ decided: 10, passRate: 1, pass: false });
    expect(withRefusal.reasons).toEqual(["part 1 had 1 refused call(s)"]);
    expect(withRefusal.refusals).toEqual([{ part: 1, ...refused }]);
    const file = writeReport(dir, "coder-evals-run1", withRefusal);
    expect(JSON.parse(readFileSync(file, "utf8")).refusals).toEqual([{ part: 1, ...refused }]);
  });

  it("the budget guard before each part: part 2 does not start when what part 1 spent leaves less of the run cap than part 2's ceiling", async () => {
    const [t1, t2] = coderEvalTasks(registry, 2);
    if (!t1 || !t2) throw new Error("two tasks expected");
    // Part 1's last call reports 75,000 tokens written (USD 0.75 at the dry run's prices) under
    // a per-run cap of USD 1: part 2's ceiling (its task's USD 0.50 budget) no longer fits.
    const { lp } = meteredDryRun([...costlyRightReplies(t1, 75_000), ...rightReplies([t2])], {
      runCapUsd: 1,
    });
    const s = await standIn(lp, 2);
    const [p1, p2] = coderEvalParts(s.tasks, 1);
    if (!p1 || !p2) throw new Error("two parts expected");
    const dir = tempDir("fr-live-dry-coder-guard-");
    const one = await runCoderPart(s, p1, { dir, run: lp.run, estimate: partEstimate(lp, p1) });
    expect(one.report.skipped).toBeUndefined();
    expect(one.report.error).toBeUndefined();
    const [spent] = one.report.perTask;
    expect(one.report.reasons).toEqual([
      `task coder-001 spent USD ${spent?.usd.toFixed(4)}, over its budget of USD 0.50`,
    ]);
    const left = 1 - lp.budget.snapshot().runUsd;
    expect(left).toBeLessThan(coderEvalCeilingUsd(p2.tasks));
    const callsBefore = lp.provider.calls.length;
    const two = await runCoderPart(s, p2, { dir, run: lp.run, estimate: partEstimate(lp, p2) });
    console.log(`dry run guard: part 2 ${two.report.skipped}`);
    expect(two.report.skipped).toMatch(
      /^live-9-coder-evals part 2 refused to start: its ceiling of USD 0\.5000 exceeds what is left /,
    );
    expect(lp.provider.calls).toHaveLength(callsBefore);
    expect(two.report).toMatchObject({ part: 2, total: 0, decided: 0, meteredUsd: 0, reasons: [] });
    expect(JSON.parse(readFileSync(two.file, "utf8"))).toEqual(two.report);
    const all = combineCoderParts({
      files: [one.file, two.file],
      run: lp.run,
      tasks: s.tasks,
    });
    expect(all.reasons).toContain(`part 2 did not run: ${two.report.skipped}`);
    expect(all.pass).toBe(false);
  });

  it("a call the live budget refuses in part 1: part 1's report lists it, part 2's own list stays empty, and the combine fails naming part 1", async () => {
    const [t1, t2, t3] = coderEvalTasks(registry, 3);
    if (!t1 || !t2 || !t3) throw new Error("three tasks expected");
    // Parts of two tasks, then one, under a per-run cap of USD 1 (part 1's ceiling): coder-001's
    // last call reports 95,000 tokens written (USD 0.95 at the dry run's prices, over its own
    // USD 0.50), so coder-002's first call no longer fits what is left of the run and the live
    // budget refuses it. Part 2 then does not start (its guard); its report lists no refusal.
    const { lp } = meteredDryRun([...costlyRightReplies(t1, 95_000), ...rightReplies([t2, t3])], {
      runCapUsd: 1,
    });
    const s = await standIn(lp, 3);
    const [p1, p2] = coderEvalParts(s.tasks, 2);
    if (!p1 || !p2) throw new Error("two parts expected");
    expect([p1.tasks.map((t) => t.id), p2.tasks.map((t) => t.id)]).toEqual([
      [t1.id, t2.id],
      [t3.id],
    ]);
    const dir = tempDir("fr-live-dry-coder-refused-");
    const one = await runCoderPart(s, p1, { dir, run: lp.run, estimate: partEstimate(lp, p1) });
    console.log(
      `dry run refusal in part 1: ${one.report.refusals.map((x) => x.reason).join("; ")}; ${one.report.error ?? one.report.reasons.join("; ")}`,
    );
    expect(one.report.skipped).toBeUndefined();
    expect(
      lp.provider.calls.filter((c) => c.status === "refused").map((c) => taskOfLabel(c.label)),
    ).toEqual([t2.id]);
    expect(lp.budget.refusals).toHaveLength(1);
    expect(one.report.refusals).toEqual(lp.budget.refusals);
    expect(one.report.refusals[0]?.model).toBe(MODEL);
    expect(one.report.refusals[0]?.reason).toMatch(/over the per-run cap of USD 1\.0000/);
    expect(JSON.parse(readFileSync(one.file, "utf8")).refusals).toEqual(one.report.refusals);

    const two = await runCoderPart(s, p2, { dir, run: lp.run, estimate: partEstimate(lp, p2) });
    expect(two.report.skipped).toMatch(/^live-9-coder-evals part 2 refused to start: /);
    // The run's refusal list still holds part 1's call; part 2's own list does not.
    expect(lp.budget.refusals).toHaveLength(1);
    expect(two.report.refusals).toEqual([]);
    expect(JSON.parse(readFileSync(two.file, "utf8")).refusals).toEqual([]);

    const all = combineCoderParts({ files: [one.file, two.file], run: lp.run, tasks: s.tasks });
    console.log(`dry run refusal, combined: ${all.reasons.join("; ")}`);
    expect(all.pass).toBe(false);
    expect(all.reasons.filter((r) => r.includes("refused call"))).toEqual([
      "part 1 had 1 refused call(s)",
    ]);
    expect(all.reasons).toContain(`part 2 did not run: ${two.report.skipped}`);
    expect(all.refusals).toEqual(lp.budget.refusals.map((x) => ({ part: 1, ...x })));
    const file = writeReport(dir, "coder-evals-run1", all);
    expect(JSON.parse(readFileSync(file, "utf8")).refusals).toEqual(all.refusals);
  });

  it("a part stopped by its signal (the test's timeout) writes its report; the next part still runs when the run cap allows it", async () => {
    const { lp } = meteredDryRun(rightReplies(coderEvalTasks(registry, 2)));
    const s = await standIn(lp, 2);
    const [p1, p2] = coderEvalParts(s.tasks, 1);
    if (!p1 || !p2) throw new Error("two parts expected");
    const dir = tempDir("fr-live-dry-coder-stopped-");
    const timedOut = new AbortController();
    timedOut.abort(new Error("the test timed out"));
    const one = await runCoderPart(s, p1, {
      dir,
      run: lp.run,
      estimate: partEstimate(lp, p1),
      signal: timedOut.signal,
    });
    expect(one.report.error).toEqual(expect.any(String));
    expect(one.report).toMatchObject({ part: 1, total: 0, decided: 0, reasons: [] });
    expect(JSON.parse(readFileSync(one.file, "utf8"))).toEqual(one.report);
    const two = await runCoderPart(s, p2, { dir, run: lp.run, estimate: partEstimate(lp, p2) });
    expect(two.report).toMatchObject({ part: 2, total: 1, passed: 1, reasons: [] });
    const all = combineCoderParts({ files: [one.file, two.file], run: lp.run, tasks: s.tasks });
    expect(all.reasons).toEqual([
      `part 1 did not finish: ${one.report.error}`,
      "1 decided task(s); the bar needs at least 10",
    ]);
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
