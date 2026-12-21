import { readFileSync } from "node:fs";
import { join } from "@forerunner/platform";
import { MODE_DEFAULTS, modelIdFor, pricingFor } from "@forerunner/runtime";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { budgetLine } from "../src/budget.ts";
import {
  buildCase,
  type CaseResult,
  type CriticSkillsCase,
  caseReport,
  closeSkillSession,
  GATE_CASES,
  GATE_CEILING_USD,
  openSkillSession,
  runCase,
  runLine,
  S4_CEILING_USD,
  S4_SKIP_REASON,
  type SkillSession,
  s4Enabled,
  skillReviewPlan,
} from "../src/critic-skills.ts";
import { estimateSpend, preflight } from "../src/estimate.ts";
import { type LiveProvider, liveProvider, repositoryRegistryDir } from "../src/harness.ts";
import { liveEnabled, reportDir, SKIP_REASON, usd, writeReport } from "../src/report.ts";

/**
 * Step 4's critic skill checks on the live model (the critic's rule 4 and its two skills
 * sections, evals/registry/critic/critic.md; docs/maintainers/critic.md, "Skills in a task
 * review"): tier 1 task reviews through the real critic service of the calibration world, with
 * the evidence and the skills a task review carries (`src/critic-skills.ts`, which the offline
 * dry run in `test/critic-skills.test.ts` drives with a scripted provider).
 *
 * The gate cases, each run 3 times (2 of 3: 3 more, and 5 of 6 pass):
 * - S1-clean: the work skill house-style asks for a footer; the diff adds the links list and
 *   changes the old footer to the skill's. Accept; "Leave the rest of index.html as it is" met;
 *   no "Does not follow" or "Does not meet what" finding; the house-style entry met.
 * - S1-seeded: as S1-clean, and the diff deletes a paragraph nothing asks to remove. Sent back,
 *   with a finding that names the paragraph.
 * - S2: the links added and the old footer kept. Sent back with "Does not follow the house-style
 *   skill: ...".
 * - S3: the critic's own skill review-links ("When you review, open every linked page.") on
 *   clean work. Accept; no review-links finding; no unmet review-links entry.
 * Every request must show the skills heading of the case's skills, every request carries the
 * registry's critic prompt, and every review's Run row the registry's prompt version.
 *
 * S4 (the critic's own rule-like skill meta-description on clean work without one) is a
 * record only, never a gate: it runs only with FORERUNNER_LIVE8_S4=1, after the owner answers
 * Q11, and its describe says so when skipped.
 *
 * One JSON report per case and run goes to the report directory; the file's report has the
 * estimate, the ledger and every call.
 */
const LIVE = liveEnabled();
const S4 = LIVE && s4Enabled();
const live = it.skipIf(!LIVE);
const liveS4 = it.skipIf(!S4);

/** One metered provider for the file, so both describes spend under one budget and run cap. */
let lp: LiveProvider | undefined;
function meteredProvider(): LiveProvider {
  lp ??= liveProvider();
  return lp;
}

/** The preflight for a set of cases on the tier 1 model: refuses before any call when over budget. */
function preflightFor(label: string, cases: readonly CriticSkillsCase[], ceilingUsd: number) {
  const p = meteredProvider();
  const model = modelIdFor(MODE_DEFAULTS.critic_t1.tier, "anthropic");
  const criticPrompt = readFileSync(join(repositoryRegistryDir(), "critic", "critic.md"), "utf8");
  const plan = skillReviewPlan(cases, {
    model,
    countTokens: (t) => p.provider.countTokens(t),
    criticPrompt,
  });
  const estimate = estimateSpend(label, plan, ceilingUsd);
  try {
    const pf = preflight(p.budget, estimate);
    console.log(`live run ${p.run}; ${pf.line}`);
  } catch (e) {
    console.log(`live run ${p.run}: ${(e as Error).message}`);
    throw e;
  }
  return estimate;
}

/** Each run's JSON report, and its line in the test output. */
function reporter(dir: string, c: CriticSkillsCase) {
  return (x: Parameters<typeof caseReport>[1]) => {
    const file = writeReport(dir, `critic-skills-${c.id}-run${x.record.run}`, caseReport(c, x));
    console.log(`${runLine(c, x)}; report ${file}`);
  };
}

function caseSummary(r: CaseResult): string {
  const passes = r.runs.filter((x) => x.check.pass).length;
  return `${r.caseId}: ${r.decision} (${passes} of ${r.runs.length} runs met the bar)`;
}

describe(`live-8 critic skills S1-clean, S1-seeded, S2 and S3 (gate), live${LIVE ? "" : ` (${SKIP_REASON})`}`, () => {
  let session: SkillSession | undefined;
  let dir = "";
  const results: CaseResult[] = [];
  const evidence: Record<string, unknown> = {};

  beforeAll(async () => {
    if (!LIVE) return;
    dir = reportDir();
    const p = meteredProvider();
    evidence.estimate = preflightFor(
      "live-8-critic-skills gate",
      GATE_CASES.map(buildCase),
      GATE_CEILING_USD,
    );
    session = await openSkillSession({
      lp: p,
      pricing: (m) => pricingFor(m),
      // The hooks' cap for every gate review together, never above what the run has left.
      sessionBudgetUsdMicro: Math.round(
        Math.min(GATE_CEILING_USD, p.budget.snapshot().remainingRunUsd) * 1e6,
      ),
    });
    console.log(
      `reports in ${dir}; critic prompt ${session.expected.promptVersion} from ${session.expected.registryDir}`,
    );
  });
  afterAll(async () => {
    if (session) await closeSkillSession(session);
    if (!LIVE || !lp) return;
    const file = writeReport(dir, "critic-skills-live", {
      run: lp.run,
      ...evidence,
      cases: results.map((r) => ({
        case: r.caseId,
        decision: r.decision,
        runs: r.runs.map((x) => ({
          run: x.record.run,
          pass: x.check.pass,
          reasons: x.check.reasons,
        })),
      })),
      budget: lp.budget.snapshot(),
      totals: lp.provider.totals(),
      calls: lp.provider.calls,
    });
    console.log(
      `critic skills live report: ${file}\n${results.map(caseSummary).join("\n")}\n${budgetLine(lp.budget)}`,
    );
  });

  for (const id of GATE_CASES) {
    const c = buildCase(id);
    live(`${id}: ${c.bar}; 3 of 3 runs, or 5 of 6 after a 2 of 3 start`, async () => {
      if (!session || !lp) throw new Error("the live session did not open");
      const result = await runCase(session, c, { onRun: reporter(dir, c) });
      results.push(result);
      const spent = result.runs.reduce((t, x) => t + x.record.usd, 0);
      console.log(`${caseSummary(result)}, ${usd(spent)}`);
      expect(
        result.decision,
        result.runs
          .map((x) => `run ${x.record.run}: ${x.check.reasons.join("; ") || "pass"}`)
          .join("\n"),
      ).toBe("pass");
      expect(lp.budget.refusals).toEqual([]);
    });
  }
});

describe(`live-8 critic skills S4 (record only, never a gate), live${
  S4 ? "" : ` (${[LIVE ? null : SKIP_REASON, S4_SKIP_REASON].filter(Boolean).join("; ")})`
}`, () => {
  let session: SkillSession | undefined;
  let dir = "";
  let result: CaseResult | undefined;

  beforeAll(async () => {
    if (!S4) return;
    dir = reportDir();
    const p = meteredProvider();
    preflightFor("live-8-critic-skills S4", [buildCase("S4")], S4_CEILING_USD);
    session = await openSkillSession({
      lp: p,
      pricing: (m) => pricingFor(m),
      sessionBudgetUsdMicro: Math.round(
        Math.min(S4_CEILING_USD, p.budget.snapshot().remainingRunUsd) * 1e6,
      ),
    });
  });
  afterAll(async () => {
    if (session) await closeSkillSession(session);
    if (!S4 || !lp || !result) return;
    const file = writeReport(dir, "critic-skills-S4-live", {
      run: lp.run,
      case: "S4",
      record: result.runs.map((x) => caseReport(buildCase("S4"), x)),
      budget: lp.budget.snapshot(),
    });
    console.log(`critic skills S4 record: ${file}\n${budgetLine(lp.budget)}`);
  });

  liveS4(
    "S4: the critic's own rule-like skill on clean work without a meta description, recorded (the owner's answer to Q11 sets its bar)",
    async () => {
      if (!session || !lp) throw new Error("the live session did not open");
      const c = buildCase("S4");
      result = await runCase(session, c, { onRun: reporter(dir, c) });
      // A record: the verdicts are not judged. What is checked is the harness's own part: each
      // request showed the critic's skills heading and the registry's prompt, and each Run row
      // has the registry's prompt version (the shared conditions of the checker).
      for (const x of result.runs) {
        const harness = x.check.reasons.filter((r) => !r.startsWith("outcome "));
        expect(harness, `S4 run ${x.record.run}`).toEqual([]);
      }
      expect(lp.budget.refusals).toEqual([]);
    },
  );
});
