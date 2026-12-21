import { type EvalTask, loadEvalSet } from "@forerunner/evals";
import { join } from "@forerunner/platform";
import { HELPER_EVAL_TAG } from "@forerunner/runtime/helpers/words";
import { repositoryRegistryDir } from "./harness.ts";

/** The phase 3 live half's subset: the first ten coder tasks (ten clean + ten seeded reviews). */
export const CALIBRATION_SUBSET = 10;
/** The golden coder tasks the phase 3 gate was fixed on (coder-001 to coder-020). */
export const CALIBRATION_CODER_TASKS = 20;
/** The full run: the golden coder and researcher tasks together, two reviews each. */
export const CALIBRATION_FULL_TASKS = 40;

export interface CalibrationSets {
  coder: EvalTask[];
  researcher: EvalTask[];
  /** `coder`'s first `CALIBRATION_SUBSET` tasks. */
  subset: EvalTask[];
  /** `coder` then `researcher`. */
  full: EvalTask[];
}

/** helpers-visible (HL-15, ADR 0125 point 6): a delegation case, graded by its tool calls. */
const reviewable = (t: EvalTask): boolean => !t.tags.includes(HELPER_EVAL_TAG);

/**
 * The tasks `live-3-phase3.live.test.ts` hands to `calibrate()`, read here once so the live file
 * and its offline test (`test/calibration-sets.test.ts`) select the same list. Each set's
 * 'helper' cases (021 to 032) are left out: they grade a decision to delegate (their reference
 * is tool calls, not files), not a result the critic could review, so the critic's calibration
 * skips them (ADR 0125 point 6) as the monthly job does (packages/runtime/src/jobs/calibration.ts)
 * and the fake-provider gate (tests/e2e/scenarios/phase3-gate.integration.test.ts). What is left
 * is the golden set the 0.8 / 0.9 gate was fixed on: 20 coder and 20 researcher tasks.
 * Must keep the same helper filter as calibrationSets() in
 * tests/e2e/scenarios/phase3-gate.integration.test.ts: tests/live depends on tests/e2e, so they
 * share no function.
 */
export function calibrationSets(registryDir: string = repositoryRegistryDir()): CalibrationSets {
  const coder = loadEvalSet(join(registryDir, "evals", "coder")).filter(reviewable);
  const researcher = loadEvalSet(join(registryDir, "evals", "researcher")).filter(reviewable);
  return {
    coder,
    researcher,
    subset: coder.slice(0, CALIBRATION_SUBSET),
    full: [...coder, ...researcher],
  };
}
