#!/usr/bin/env node
// helpers-visible (HL-21, ADR 0125): step F's measurement of whether a specialist delegates well.
// Each 'helper' case of the coder's and the researcher's eval sets (evals/registry/evals/<name>/,
// ids 021 to 032: 5 'should delegate', 5 'should not', 2 integration cases with a scripted draft,
// one good and one wrong) runs through the real executor with helpers offered
// (packages/runtime/src/helpers/eval-driver.ts), and is graded by the evals runner's own checks
// (the tool_call check reads the specialist's ask_helper and its brief). The report states the
// pass lines fixed before F, what was measured against each, and whether it passed.
//
// The decision cases run with the helper on the model; the integration cases with the helper's
// answer scripted (the case's helper_reply), so the good and the wrong draft are the same for
// every model and only the specialist's handling is measured.
//
// Usage (from a repository checkout, after `pnpm install`):
//   pnpm exec tsx scripts/helpers-eval.mjs [--specialist coder|researcher] [--driver loop|sdk]
//     [--provider bench|anthropic] [--out <dir>] [--plan-usd <n>] [--bench-helper <title,...>]
//
// --provider bench (the default): the bench's stand-in model (testenv/), no money. It proves the
//   wiring and the report; its choices are scripted, so its lines say nothing of a model's
//   judgement. --bench-helper names task-title substrings the stand-in hands to a helper.
// --provider anthropic: the real model, as `fr daemon` composes it. --driver loop reads the API
//   key from ANTHROPIC_API_KEY; --driver sdk runs Claude Code on the subscription and reads the
//   login token from CLAUDE_CODE_OAUTH_TOKEN with the plan's monthly price from --plan-usd.
//   Both spend real money (on the API key, about USD 0.15 a case at Sonnet 5.5 and Haiku 5.5
//   prices: about USD 1.80 a specialist, USD 3.60 for both; each case's budget, USD 2.00, is its
//   cap); the keys are put in an in-memory vault for this process only and never written.
//
// Writes <out>/helpers-eval.json (every case: checks, tool calls, money, helpers) and
// <out>/helpers-eval.txt (the pass lines per specialist); exit code 1 when a measured line fails.
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadEvalSet, runEvalSet } from "../evals/src/index.ts";
import { daemonProvider } from "../packages/runtime/src/cli/main.ts";
import {
  executorEvalDriver,
  HELPERS_EVAL_BELOW_A_LINE,
  helperMeasuresOf,
  helpersEvalReport,
} from "../packages/runtime/src/helpers/eval-driver.ts";
import { HELPER_EVAL_TAG, HELPERS_MEASURED } from "../packages/runtime/src/helpers/words.ts";
import { SECRET_NAMES } from "../packages/runtime/src/setup/wizard.ts";
import { MemoryVault } from "../packages/vault/src/index.ts";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const REGISTRY = path.join(REPO, "evals", "registry");

/** `--name value` pairs; a flag given twice keeps its last value. */
export function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) throw new Error(`unexpected argument: ${a}`);
    const v = argv[i + 1];
    if (v === undefined || v.startsWith("--")) throw new Error(`${a} needs a value`);
    out[a.slice(2)] = v;
    i++;
  }
  const specialists = out.specialist ? [out.specialist] : [...HELPERS_MEASURED];
  for (const s of specialists)
    if (!HELPERS_MEASURED.includes(s))
      throw new Error(
        `--specialist ${s}: only ${HELPERS_MEASURED.join(" and ")} have helper cases`,
      );
  const driver = out.driver ?? "loop";
  if (driver !== "loop" && driver !== "sdk") throw new Error("--driver is loop or sdk");
  const provider = out.provider ?? "bench";
  if (provider !== "bench" && provider !== "anthropic")
    throw new Error("--provider is bench or anthropic");
  if (provider === "bench" && driver === "sdk")
    throw new Error("--driver sdk needs --provider anthropic (Claude Code on the subscription)");
  return {
    specialists,
    driver,
    provider,
    out: out.out,
    planUsd: out["plan-usd"],
    benchHelper: out["bench-helper"],
  };
}

/** Where the runs get their model, as `fr daemon` composes it for the provider asked for. */
async function sourceFor(args, env, outDir) {
  if (args.provider === "bench") {
    const benchEnv = {
      ...env,
      // The stand-in's call log goes with the report, never into the checkout.
      FORERUNNER_BENCH_LOG: path.join(outDir, "bench-model-calls.jsonl"),
      ...(args.benchHelper ? { FORERUNNER_BENCH_HELPER: args.benchHelper } : {}),
    };
    return { provider: await daemonProvider("bench", benchEnv), env: {} };
  }
  if (args.driver === "loop") {
    const key = env.ANTHROPIC_API_KEY?.trim();
    if (!key) throw new Error("--provider anthropic --driver loop needs ANTHROPIC_API_KEY");
    return { vault: new MemoryVault({ [SECRET_NAMES.anthropic]: key }), env: {} };
  }
  const login = env.CLAUDE_CODE_OAUTH_TOKEN?.trim();
  if (!login)
    throw new Error("--driver sdk needs CLAUDE_CODE_OAUTH_TOKEN (the owner's Claude login)");
  if (!args.planUsd || !(Number(args.planUsd) > 0))
    throw new Error("--driver sdk needs --plan-usd <the plan's monthly price in USD>");
  return {
    vault: new MemoryVault({ [SECRET_NAMES.anthropicOauth]: login }),
    env: { FORERUNNER_PLAN_USD_MONTHLY: String(args.planUsd) },
  };
}

/** One specialist's 12 cases, graded, with what each helper spent and whether it was used. */
async function measure(specialist, args, source) {
  const cases = loadEvalSet(path.join(REGISTRY, "evals", specialist)).filter((t) =>
    t.tags.includes(HELPER_EVAL_TAG),
  );
  const measures = new Map();
  let last = null;
  const onRuntime = async (rt, taskId) => {
    last = helperMeasuresOf(await rt.store.run.forTask(taskId));
  };
  const driverFor = (scriptedHelper) =>
    executorEvalDriver({
      driver: args.driver,
      source,
      scriptedHelper,
      registryDir: REGISTRY,
      onRuntime,
    });
  const onTask = (r) => {
    measures.set(r.taskId, last ?? { helperUsdMicro: 0, used: [] });
    last = null;
    process.stdout.write(`${r.taskId}: ${r.status}\n`);
  };
  const integration = cases.filter((t) => t.tags.includes("integration"));
  const decisions = cases.filter((t) => !t.tags.includes("integration"));
  const results = [];
  for (const [tasks, scripted] of [
    [decisions, false],
    [integration, true],
  ]) {
    const set = await runEvalSet({ specialist, tasks, driver: driverFor(scripted), onTask });
    results.push(...set.results);
  }
  const graded = results.map((r) => ({
    taskId: r.taskId,
    tags: cases.find((t) => t.id === r.taskId)?.tags ?? [],
    status: r.status,
    checks: r.checks.map((c) => ({ label: c.label, status: c.status, evidence: c.evidence })),
    toolCalls: r.toolCalls ?? [],
    costUsdMicro: r.costUsdMicro,
    ...measures.get(r.taskId),
    ...(r.error ? { error: r.error } : {}),
  }));
  return { specialist, cases: graded, lines: helpersEvalReport(graded) };
}

/** The text report: per specialist, each pass line, what was measured and its verdict. */
export function reportText(args, measured) {
  const out = [
    `Helpers eval: ${args.provider === "bench" ? "the bench's stand-in model (the wiring, not a model's judgement)" : `the real model on the ${args.driver === "loop" ? "API key" : "subscription"}`}`,
    "",
  ];
  for (const m of measured) {
    out.push(`${m.specialist}:`);
    for (const l of m.lines)
      out.push(
        `  ${l.pass === null ? "not measured" : l.pass ? "pass" : "FAIL"}  ${l.line}: ${l.measured}`,
      );
    const errors = m.cases.filter((c) => c.error);
    if (errors.length)
      out.push(
        `  ${errors.length} case(s) could not run: ${errors.map((c) => c.taskId).join(", ")}`,
      );
    out.push("");
  }
  out.push(`Rule: ${HELPERS_EVAL_BELOW_A_LINE}.`);
  return `${out.join("\n")}\n`;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const outDir = args.out ?? mkdtempSync(path.join(tmpdir(), "fr-helpers-eval-"));
  mkdirSync(outDir, { recursive: true });
  const source = await sourceFor(args, process.env, outDir);
  const measured = [];
  for (const s of args.specialists) measured.push(await measure(s, args, source));
  const text = reportText(args, measured);
  writeFileSync(
    path.join(outDir, "helpers-eval.json"),
    `${JSON.stringify({ provider: args.provider, driver: args.driver, measured }, null, 2)}\n`,
  );
  writeFileSync(path.join(outDir, "helpers-eval.txt"), text);
  process.stdout.write(`${text}Written to ${outDir}\n`);
  if (measured.some((m) => m.lines.some((l) => l.pass === false))) process.exitCode = 1;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain)
  main().catch((e) => {
    process.stderr.write(`${e instanceof Error ? e.message : String(e)}\n`);
    process.exitCode = 2;
  });
