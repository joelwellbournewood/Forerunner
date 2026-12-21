import { BUILTIN_PRICING } from "@forerunner/billing";
import { loadRegistry, MODE_DEFAULTS, modelIdFor } from "@forerunner/runtime";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { budgetLine } from "../src/budget.ts";
import {
  CODER_BAR,
  CODER_EVAL_TASKS,
  CODER_PART_SIZE,
  type CoderCombined,
  type CoderEvalSession,
  type CoderPart,
  type CoderPartReport,
  coderEvalCeilingUsd,
  coderEvalParts,
  coderEvalPlan,
  coderEvalTasks,
  coderPartEstimate,
  coderPartFile,
  combineCoderParts,
  openCoderEvals,
  runCoderPart,
} from "../src/coder-evals.ts";
import { estimateSpend, preflight } from "../src/estimate.ts";
import { type LiveProvider, liveProvider, repositoryRegistryDir } from "../src/harness.ts";
import { liveEnabled, reportDir, SKIP_REASON, writeReport } from "../src/report.ts";

/**
 * Step 4's coder eval check on the live model (R3a-06): the daemon's eval runner on the first
 * ten coder eval tasks that are not 'helper' cases (`src/coder-evals.ts`), on the model and
 * effort of `MODE_DEFAULTS.coder` (its tier's model at its effort), with the sandbox port the
 * daemon composes: a container when the sandbox is ready, and the run refused before any call
 * when it is not. Every task is graded by the eval set's own checks in its container.
 *
 * The run is split in two parts of five tasks (coder-001 to 005, coder-006 to 010), each its
 * own test under the test timeout. Each part writes `coder-evals-part<n>.json` (totals and the
 * per-task cost) as soon as it ends and is checked on the harness conditions: the runner ran its
 * tasks, every request carries the registry's coder prompt (the report names its version,
 * `coder@<version>+<hash>`), every task made at least one call, and no task's metered cost is
 * over its own budget in the eval set (USD 0.50 each; the reason names the task and both
 * figures); and no call of the part was refused by the live budget (the report lists the
 * refusals made while that part ran, never an earlier part's). The third test reads both
 * part reports and judges the bar over the ten (`coder-evals-run1.json`): a pass rate of at
 * least 0.9 over at least 10 decided tasks, and no part with a refused call ("part <n> had <k>
 * refused call(s)", the refusals written into the combined report).
 *
 * The budget guard: before any call, the ten tasks' budgets together (USD 5, the ceiling) must
 * fit in what the live budget and the per-run cap have left; before each part, that part's
 * budgets (USD 2.50) must fit in what is left after the parts before it. A part that fails or
 * times out (its test's signal stops the runner) still writes its report, and part 2 then runs
 * only if the run cap still covers its ceiling.
 *
 * The offline dry run is `test/coder-evals.test.ts` (scripted provider, process stand-in).
 */
const LIVE = liveEnabled();
const live = it.skipIf(!LIVE);
const PARTS = Math.ceil(CODER_EVAL_TASKS / CODER_PART_SIZE);

describe(`live-9 coder evals on the first ${CODER_EVAL_TASKS} coder tasks in ${PARTS} parts, container sandbox, live${LIVE ? "" : ` (${SKIP_REASON})`}`, () => {
  let lp: LiveProvider | undefined;
  let s: CoderEvalSession | undefined;
  let dir = "";
  let parts: CoderPart[] = [];
  let coderPrompt = "";
  let model = "";
  // The part that ran last: the next part waits until its runner has stopped (a timed-out part's
  // test is over, but its runner stops only at the abort), so no two parts share the provider.
  let lastPart: Promise<unknown> = Promise.resolve();
  const reports: CoderPartReport[] = [];
  let combined: CoderCombined | undefined;
  const evidence: Record<string, unknown> = {};

  beforeAll(async () => {
    if (!LIVE) return;
    dir = reportDir();
    lp = liveProvider();
    const p = lp;
    const registry = loadRegistry(repositoryRegistryDir());
    const tasks = coderEvalTasks(registry, CODER_EVAL_TASKS);
    model = modelIdFor(MODE_DEFAULTS.coder.tier, "anthropic");
    coderPrompt = registry.specialists.get("coder")?.prompt ?? "";
    const estimate = estimateSpend(
      "live-9-coder-evals",
      coderEvalPlan(tasks, { model, countTokens: (t) => p.provider.countTokens(t), coderPrompt }),
      coderEvalCeilingUsd(tasks),
    );
    evidence.estimate = estimate;
    try {
      console.log(`live run ${p.run}; ${preflight(p.budget, estimate).line}`);
    } catch (e) {
      console.log(`live run ${p.run}: ${(e as Error).message}`);
      throw e;
    }
    s = await openCoderEvals({
      lp: p,
      model,
      effort: MODE_DEFAULTS.coder.effort,
      pricing: BUILTIN_PRICING,
      maxTasks: CODER_EVAL_TASKS,
      sandbox: "container",
    });
    parts = coderEvalParts(s.tasks);
    console.log(
      `reports in ${dir}; ${s.tasks.length} tasks in ${parts.length} parts (${parts
        .map((x) => `${x.tasks[0]?.id} to ${x.tasks.at(-1)?.id}`)
        .join(", ")}); coder prompt ${s.expected.promptVersion}`,
    );
  });
  afterAll(async () => {
    await lastPart.catch(() => undefined);
    if (s) await s.close();
    if (!LIVE || !lp) return;
    const file = writeReport(dir, "coder-evals-live", {
      run: lp.run,
      ...evidence,
      parts: reports,
      ...(combined ? { result: combined } : {}),
      budget: lp.budget.snapshot(),
      totals: lp.provider.totals(),
      calls: lp.provider.calls,
    });
    console.log(`${budgetLine(lp.budget)}; report ${file}`);
  });

  for (let n = 1; n <= PARTS; n++) {
    const first = (n - 1) * CODER_PART_SIZE + 1;
    const last = Math.min(n * CODER_PART_SIZE, CODER_EVAL_TASKS);
    live(
      `part ${n} of ${PARTS}: tasks ${first} to ${last}, on the registry's coder prompt, report written as it ends`,
      async ({ signal }) => {
        if (!s || !lp) throw new Error("the coder evals did not open");
        const part = parts[n - 1];
        if (!part) throw new Error(`there is no part ${n}`);
        await lastPart.catch(() => undefined);
        const p = lp;
        const run = runCoderPart(s, part, {
          dir,
          run: p.run,
          estimate: coderPartEstimate(part, {
            model,
            countTokens: (t) => p.provider.countTokens(t),
            coderPrompt,
          }),
          signal,
        });
        lastPart = run;
        const { report, file } = await run;
        reports.push(report);
        console.log(
          `part ${n}: ${report.skipped ? `did not run: ${report.skipped}` : report.error ? `did not finish: ${report.error}` : `${report.passed} passed, ${report.failed} failed, ${report.needsModel} left to the critic, USD ${report.meteredUsd.toFixed(4)}`}; ` +
            `${report.reasons.length ? report.reasons.join("; ") : "harness conditions met"}; ` +
            `${report.refusals.length} refused call(s); report ${file}`,
        );
        expect(report.skipped).toBeUndefined();
        expect(report.error).toBeUndefined();
        expect(report.reasons).toEqual([]);
        // This part's own refusals: one in an earlier part fails that part, not this one.
        expect(report.refusals).toEqual([]);
      },
    );
  }

  live(
    `the bar over both parts: pass rate at least ${CODER_BAR.passRate} over at least ${CODER_BAR.minDecided} decided tasks`,
    async () => {
      if (!s || !lp) throw new Error("the coder evals did not open");
      await lastPart.catch(() => undefined);
      combined = combineCoderParts({
        files: parts.map((x) => coderPartFile(dir, x.part)),
        run: lp.run,
        tasks: s.tasks,
      });
      const file = writeReport(dir, "coder-evals-run1", combined);
      console.log(
        `coder evals over ${combined.parts.length} parts: ${combined.passed} passed, ${combined.failed} failed, ` +
          `${combined.needsModel} left to the critic, pass rate ${combined.passRate.toFixed(2)}, ` +
          `USD ${combined.meteredUsd.toFixed(4)}; ${combined.pass ? "meets the bar" : combined.reasons.join("; ")}; report ${file}`,
      );
      expect(combined.reasons).toEqual([]);
    },
  );
});
