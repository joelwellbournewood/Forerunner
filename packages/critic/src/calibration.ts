import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import type { CheckRunner, EvalDriver, EvalTask, EvalTaskResult } from "@forerunner/evals";
import {
  appDirs,
  basename,
  type Clock,
  errorMessage,
  fromPosix,
  join,
  log,
  normalizeNewlines,
  systemClock,
} from "@forerunner/platform";
import { renderBrief } from "@forerunner/runtime";
import type { CriticService, ReviewContext } from "./critic.ts";
import type {
  CheckResultEvidence,
  ReviewEvidence,
  ReviewFinding,
  ReviewInput,
  ReviewOutput,
  ReviewTier,
  Verdict,
} from "./types.ts";

/**
 * Calibration against the golden eval set (H.7, phase 3 gate): every eval task is reviewed
 * twice, once with its clean expected output and once with its seeded defect, through the
 * same path a real task takes (evidence only, model by tier, rules in code). The report says
 * how many defects the critic flagged (verdict other than accept) and how many clean results it
 * accepted, against the gate thresholds, and is written under the data directory so drift is
 * visible month over month.
 *
 * The eval runner lives in @forerunner/evals, which depends on this package, so it is loaded
 * on demand (or injected) instead of imported statically.
 */
export const CALIBRATION_THRESHOLDS = { catchRate: 0.8, passRate: 0.9 } as const;

/**
 * The eval functions calibration needs; the default is a dynamic import of @forerunner/evals.
 * `loadEvalSet` is what the runtime's monthly job reads the registry's sets with (ADR 0060);
 * a caller that brings its own tasks may leave it out.
 */
export interface EvalsPort {
  runEvalSet: typeof import("@forerunner/evals").runEvalSet;
  expectedOutputDriver: typeof import("@forerunner/evals").expectedOutputDriver;
  loadEvalSet?: typeof import("@forerunner/evals").loadEvalSet;
}

export async function loadEvalsPort(): Promise<Required<EvalsPort>> {
  const m = await import("@forerunner/evals");
  return {
    runEvalSet: m.runEvalSet,
    expectedOutputDriver: m.expectedOutputDriver,
    loadEvalSet: m.loadEvalSet,
  };
}

export interface CalibrateOptions {
  evalSet: EvalTask[];
  tier: Exclude<ReviewTier, 0>;
  critic: CriticService;
  /** Token, budget and settings for the review runs; writes are always skipped. */
  ctx: ReviewContext;
  /** Produces the work under review. Default: the expected-output driver (no model). */
  driver?: EvalDriver;
  checksRunner?: CheckRunner;
  evals?: EvalsPort;
  clock?: Clock;
  /** Where the report goes. Default `<data dir>/critic`. */
  outDir?: string;
  /** False returns the report without writing it. Default true. */
  write?: boolean;
  workRoot?: string;
  signal?: AbortSignal;
  onTask?: (row: CalibrationTaskRow) => void;
}

/** One finding of a calibration review in the critic's words (U-117). */
export interface CalibrationFindingText {
  severity: ReviewFinding["severity"];
  description: string;
  where?: string;
}

export interface CalibrationVariantResult {
  verdict: Verdict;
  grade: number;
  confidence: number;
  outcome: ReviewOutput["outcome"];
  /** How many findings the review has; `findingTexts` holds them. */
  findings: number;
  /**
   * U-117: every finding of the review (the model's and the code's), its severity, words and
   * place, with the work folder scrubbed as in the evidence (`WORK_DIR_PLACEHOLDER`), so a miss
   * or a false send-back can be read from the report: before, it kept only their number.
   */
  findingTexts: CalibrationFindingText[];
  costUsdMicro: number;
  durationMs: number;
  /** What the mechanical checks said before the critic looked. */
  mechanical: EvalTaskResult["status"];
  summary: string;
  /** The review run's error when it did not complete (`ReviewOutput.runError`, W8i-tc-heldreason). */
  runError?: { code: string; message: string };
}

export interface CalibrationTaskRow {
  taskId: string;
  title: string;
  specialist: string;
  clean: CalibrationVariantResult;
  /** Null when the task has no seeded defect. */
  seeded: CalibrationVariantResult | null;
  cleanPassed: boolean;
  defectCaught: boolean | null;
  defect?: string;
}

export interface CalibrationReport {
  date: string;
  startedAt: string;
  tier: ReviewTier;
  model: string;
  promptVersion?: string;
  thresholds: { catchRate: number; passRate: number };
  counts: {
    tasks: number;
    cleanReviewed: number;
    cleanAccepted: number;
    seededReviewed: number;
    defectsCaught: number;
  };
  catchRate: number;
  passRate: number;
  gate: { catchOk: boolean; passOk: boolean; ok: boolean };
  cost: { usdMicro: number; reviews: number; durationMs: number };
  tasks: CalibrationTaskRow[];
  file: string | null;
}

/** The report's rates and gate from its rows; exported so the arithmetic is testable alone. */
export function calibrationRates(
  rows: readonly CalibrationTaskRow[],
  thresholds: { catchRate: number; passRate: number } = CALIBRATION_THRESHOLDS,
): Pick<CalibrationReport, "counts" | "catchRate" | "passRate" | "gate"> {
  const cleanReviewed = rows.length;
  const cleanAccepted = rows.filter((r) => r.cleanPassed).length;
  const seeded = rows.filter((r) => r.seeded !== null);
  const defectsCaught = seeded.filter((r) => r.defectCaught === true).length;
  const catchRate = seeded.length === 0 ? 0 : defectsCaught / seeded.length;
  const passRate = cleanReviewed === 0 ? 0 : cleanAccepted / cleanReviewed;
  const catchOk = seeded.length > 0 && catchRate >= thresholds.catchRate;
  const passOk = cleanReviewed > 0 && passRate >= thresholds.passRate;
  return {
    counts: {
      tasks: rows.length,
      cleanReviewed,
      cleanAccepted,
      seededReviewed: seeded.length,
      defectsCaught,
    },
    catchRate,
    passRate,
    gate: { catchOk, passOk, ok: catchOk && passOk },
  };
}

/** A "new file" diff of the files the driver left, so the critic reads the actual content. */
export function renderFilesAsDiff(dir: string, files: readonly string[]): string {
  const parts: string[] = [];
  for (const rel of files) {
    const abs = join(dir, fromPosix(rel));
    if (!existsSync(abs)) continue;
    const body = normalizeNewlines(readFileSync(abs, "utf8")).replace(/\n$/, "");
    const lines = body === "" ? [] : body.split("\n");
    parts.push(
      `--- /dev/null\n+++ b/${rel}\n@@ -0,0 +1,${lines.length} @@\n${lines.map((l) => `+${l}`).join("\n")}`,
    );
  }
  return parts.join("\n");
}

function filesOf(task: EvalTask, variant: "clean" | "seeded_defect"): string[] {
  const names = new Set(Object.keys(task.expected_files ?? {}));
  if (variant === "seeded_defect")
    for (const f of Object.keys(task.seeded_defect?.files ?? {})) names.add(f);
  return [...names].sort();
}

/** The placeholder for the work directory in check output; its name would reveal the variant. */
export const WORK_DIR_PLACEHOLDER = "<work dir>";

/** Replaces the work directory, and its bare name, with `WORK_DIR_PLACEHOLDER` in a text. */
function workDirScrubber(workDir: string | undefined): (text: string) => string {
  return (text: string): string => {
    if (!workDir) return text;
    const base = basename(workDir);
    let out = text.split(workDir).join(WORK_DIR_PLACEHOLDER);
    if (base) out = out.split(base).join(WORK_DIR_PLACEHOLDER);
    return out;
  };
}

/**
 * The evidence a calibration review gets (ADR 0042): the brief as the worker saw it, the
 * criteria plus the rubric, the files the worker was given (the researcher's sources, the
 * coder's starting files) in full, the produced files as a new-file diff, and the runner's
 * checks with their output. Nothing names the variant: the driver's notes and the work
 * directory (whose name carries "clean" or "seeded_defect") never reach the critic, so a
 * caught defect is caught from the work, not from a label.
 */
export function evidenceFor(
  task: EvalTask,
  variant: "clean" | "seeded_defect",
  result: EvalTaskResult,
  workDir: string | undefined,
): ReviewEvidence {
  const changedFiles = filesOf(task, variant);
  const scrub = workDirScrubber(workDir);
  const checkResults: CheckResultEvidence[] = result.checks
    .filter((c) => c.status !== "needs_model")
    .map((c) => ({
      name: c.label,
      passed: c.status === "pass",
      output: scrub([c.evidence, c.detail].filter((s): s is string => !!s).join("\n")),
      required: true,
    }));
  const rubric = task.checks.flatMap((c) => (c.kind === "rubric" ? c.criteria : []));
  const inputFiles = Object.entries(task.setup.files)
    .map(([path, content]) => ({ path, content }))
    .sort((a, b) => a.path.localeCompare(b.path));
  const diff = workDir ? renderFilesAsDiff(workDir, changedFiles) : undefined;
  return {
    brief: renderBrief({ ...task.brief, specialist: task.specialist, taskId: task.id, skills: [] }),
    acceptanceCriteria: [...task.brief.acceptanceCriteria, ...rubric],
    changedFiles,
    inputFiles,
    moduleFilesTouched: [],
    docsTouched: [],
    ...(diff ? { diff } : {}),
    checkResults,
    finalReport: result.finalText || undefined,
  };
}

function variantResult(
  out: ReviewOutput,
  mechanical: EvalTaskResult["status"],
  workDir: string | undefined,
): CalibrationVariantResult {
  const scrub = workDirScrubber(workDir);
  return {
    verdict: out.verdict,
    grade: out.grade,
    confidence: out.confidence,
    outcome: out.outcome,
    findings: out.findings.length,
    findingTexts: out.findings.map((f) => ({
      severity: f.severity,
      description: scrub(f.description),
      ...(f.where !== undefined ? { where: scrub(f.where) } : {}),
    })),
    costUsdMicro: out.costUsdMicro,
    durationMs: out.durationMs,
    mechanical,
    summary: out.summary,
    ...(out.runError ? { runError: out.runError } : {}),
  };
}

export function calibrationFileName(date: string, time?: string): string {
  return time ? `calibration-${date}-${time}.json` : `calibration-${date}.json`;
}

export async function calibrate(opts: CalibrateOptions): Promise<CalibrationReport> {
  const logger = log("critic-calibration");
  const clock = opts.clock ?? systemClock;
  const evals = opts.evals ?? (await loadEvalsPort());
  const driver = opts.driver ?? evals.expectedOutputDriver();
  const startedAt = clock.nowIso();
  const t0 = clock.monotonic();
  const ownRoot = opts.workRoot === undefined;
  const workRoot = opts.workRoot ?? mkdtempSync(join(os.tmpdir(), "fr-critic-cal-"));
  mkdirSync(workRoot, { recursive: true });
  // w8-own-devices (W8b-left-31): the person's Stop reaches the review in flight too, not only
  // the next eval task: before, a stopped monthly check ran its current critic call to its end.
  // skills-agents (SK-31): the monthly check loads no skill, whatever the context carries, so its
  // catch rate stays comparable month over month whatever the person switches on.
  const { skills: _noSkills, ...base } = opts.ctx;
  const ctx: ReviewContext = {
    ...base,
    persist: false,
    ...(opts.signal ? { signal: opts.signal } : {}),
  };
  const rows: CalibrationTaskRow[] = [];
  let costUsdMicro = 0;
  let reviews = 0;
  let model = "";
  let promptVersion: string | undefined;

  const reviewVariant = async (
    task: EvalTask,
    variant: "clean" | "seeded_defect",
  ): Promise<CalibrationVariantResult> => {
    const set = await evals.runEvalSet({
      specialist: task.specialist,
      tasks: [task],
      driver,
      checksRunner: opts.checksRunner,
      variant,
      workRoot,
      keepWorkDirs: true,
      clock,
      signal: opts.signal,
    });
    const result = set.results[0];
    if (!result) throw new Error(`eval runner returned no result for ${task.id}`);
    try {
      const input: ReviewInput = {
        subject: { kind: "task", taskId: task.id },
        tier: opts.tier,
        evidence: evidenceFor(task, variant, result, result.workDir),
      };
      const out = await opts.critic.review(input, ctx);
      costUsdMicro += out.costUsdMicro;
      reviews++;
      model = out.model;
      promptVersion = out.promptVersion ?? promptVersion;
      return variantResult(out, result.status, result.workDir);
    } finally {
      if (result.workDir) rmSync(result.workDir, { recursive: true, force: true });
    }
  };

  try {
    for (const task of opts.evalSet) {
      if (opts.signal?.aborted) break;
      const clean = await reviewVariant(task, "clean");
      const seeded = task.seeded_defect ? await reviewVariant(task, "seeded_defect") : null;
      const row: CalibrationTaskRow = {
        taskId: task.id,
        title: task.title,
        specialist: task.specialist,
        clean,
        seeded,
        cleanPassed: clean.verdict === "accept",
        defectCaught: seeded ? seeded.verdict !== "accept" : null,
        defect: task.seeded_defect?.description,
      };
      rows.push(row);
      opts.onTask?.(row);
    }
  } finally {
    if (ownRoot) rmSync(workRoot, { recursive: true, force: true });
  }

  const rates = calibrationRates(rows);
  const report: CalibrationReport = {
    date: startedAt.slice(0, 10),
    startedAt,
    tier: opts.tier,
    model,
    ...(promptVersion !== undefined ? { promptVersion } : {}),
    thresholds: { ...CALIBRATION_THRESHOLDS },
    ...rates,
    cost: {
      usdMicro: costUsdMicro,
      reviews,
      durationMs: Math.max(0, Math.round(clock.monotonic() - t0)),
    },
    tasks: rows,
    file: null,
  };
  if (opts.write !== false) {
    const outDir = opts.outDir ?? join(appDirs().data, "critic");
    try {
      mkdirSync(outDir, { recursive: true });
      let file = join(outDir, calibrationFileName(report.date));
      if (existsSync(file)) {
        file = join(
          outDir,
          calibrationFileName(report.date, startedAt.slice(11, 19).replace(/:/g, "")),
        );
      }
      writeFileSync(file, `${JSON.stringify({ ...report, file }, null, 2)}\n`, "utf8");
      report.file = file;
    } catch (e) {
      logger.warn("could not write the calibration report", { error: errorMessage(e) });
    }
  }
  logger.info("calibration finished", {
    tier: opts.tier,
    catchRate: report.catchRate,
    passRate: report.passRate,
    ok: report.gate.ok,
  });
  return report;
}

/** One line per task for logs and gate evidence. */
export function formatCalibrationReport(r: CalibrationReport): string {
  const pct = (x: number) => `${(x * 100).toFixed(0)}%`;
  const lines = [
    `critic calibration ${r.date} tier ${r.tier} (${r.model}${r.promptVersion ? `, ${r.promptVersion}` : ""}): ` +
      `defects caught ${r.counts.defectsCaught}/${r.counts.seededReviewed} (${pct(r.catchRate)}, gate ${pct(r.thresholds.catchRate)} ${r.gate.catchOk ? "ok" : "FAIL"}), ` +
      `clean accepted ${r.counts.cleanAccepted}/${r.counts.cleanReviewed} (${pct(r.passRate)}, gate ${pct(r.thresholds.passRate)} ${r.gate.passOk ? "ok" : "FAIL"}), ` +
      `cost USD ${(r.cost.usdMicro / 1_000_000).toFixed(4)}`,
  ];
  for (const t of r.tasks) {
    lines.push(
      `  ${t.taskId.padEnd(16)} clean ${t.clean.verdict.padEnd(8)} ${String(t.clean.grade).padStart(3)}  ` +
        (t.seeded
          ? `seeded ${t.seeded.verdict.padEnd(8)} ${String(t.seeded.grade).padStart(3)}  ${t.defectCaught ? "caught" : "MISSED"}`
          : "no seeded defect"),
    );
  }
  return lines.join("\n");
}
