import { BUILTIN_PRICING } from "@forerunner/billing";
import { loadRegistry, MODE_DEFAULTS, modelIdFor } from "@forerunner/runtime";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { budgetLine } from "../src/budget.ts";
import {
  CODER_BAR,
  CODER_EVAL_TASKS,
  type CoderEvalResult,
  type CoderEvalSession,
  coderEvalCeilingUsd,
  coderEvalLine,
  coderEvalPlan,
  coderEvalReport,
  coderEvalTasks,
  openCoderEvals,
  runCoderEvals,
} from "../src/coder-evals.ts";
import { estimateSpend, preflight } from "../src/estimate.ts";
import { type LiveProvider, liveProvider, repositoryRegistryDir } from "../src/harness.ts";
import { liveEnabled, reportDir, SKIP_REASON, writeReport } from "../src/report.ts";

/**
 * Step 4's coder eval check on the live model (R3a-06): the daemon's eval runner on the first
 * ten coder eval tasks that are not 'helper' cases (`src/coder-evals.ts`), on the coder's
 * registry default (its default tier at medium effort, as a tier 1 task runs), with the sandbox
 * port the daemon composes: a container when the sandbox is ready, and the run refused before
 * any call when it is not. Every task is graded by the eval set's own checks in its container.
 *
 * The bar: a pass rate of at least 0.9 over at least 10 decided tasks; every request carries the
 * registry's coder prompt (the report names its version, `coder@<version>+<hash>`); every
 * chosen task made at least one call. The report has the totals, the per-task cost read from
 * the metered calls, the estimate, the ledger and every call.
 *
 * The offline dry run is `test/coder-evals.test.ts` (scripted provider, process stand-in).
 */
const LIVE = liveEnabled();
const live = it.skipIf(!LIVE);

describe(`live-9 coder evals on the first ${CODER_EVAL_TASKS} coder tasks, container sandbox, live${LIVE ? "" : ` (${SKIP_REASON})`}`, () => {
  let lp: LiveProvider | undefined;
  let s: CoderEvalSession | undefined;
  let dir = "";
  let result: CoderEvalResult | undefined;
  const evidence: Record<string, unknown> = {};

  beforeAll(async () => {
    if (!LIVE) return;
    dir = reportDir();
    lp = liveProvider();
    const p = lp;
    const registry = loadRegistry(repositoryRegistryDir());
    const tasks = coderEvalTasks(registry, CODER_EVAL_TASKS);
    const model = modelIdFor(MODE_DEFAULTS.coder.tier, "anthropic");
    const estimate = estimateSpend(
      "live-9-coder-evals",
      coderEvalPlan(tasks, {
        model,
        countTokens: (t) => p.provider.countTokens(t),
        coderPrompt: registry.specialists.get("coder")?.prompt ?? "",
      }),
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
    console.log(
      `reports in ${dir}; ${s.tasks.length} tasks (${s.tasks[0]?.id} to ${s.tasks.at(-1)?.id}); coder prompt ${s.expected.promptVersion}`,
    );
  });
  afterAll(async () => {
    if (s) await s.close();
    if (!LIVE || !lp) return;
    const file = writeReport(dir, "coder-evals-live", {
      run: lp.run,
      ...evidence,
      ...(s && result ? { result: coderEvalReport(s, result) } : {}),
      budget: lp.budget.snapshot(),
      totals: lp.provider.totals(),
      calls: lp.provider.calls,
    });
    console.log(`${budgetLine(lp.budget)}; report ${file}`);
  });

  live(
    `pass rate at least ${CODER_BAR.passRate} over at least ${CODER_BAR.minDecided} decided tasks, on the registry's coder prompt`,
    async () => {
      if (!s || !lp) throw new Error("the coder evals did not open");
      result = await runCoderEvals(s);
      const file = writeReport(dir, "coder-evals-run1", coderEvalReport(s, result));
      console.log(`${coderEvalLine(s, result)}; report ${file}`);
      expect(result.check.reasons).toEqual([]);
      expect(lp.budget.refusals).toEqual([]);
    },
  );
});
