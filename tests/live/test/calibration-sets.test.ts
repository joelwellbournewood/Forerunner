import { loadEvalSet } from "@forerunner/evals";
import { join } from "@forerunner/platform";
import { HELPER_EVAL_TAG } from "@forerunner/runtime/helpers/words";
import { describe, expect, it } from "vitest";
import {
  CALIBRATION_CODER_TASKS,
  CALIBRATION_FULL_TASKS,
  CALIBRATION_SUBSET,
  calibrationSets,
} from "../src/calibration-sets.ts";
import { repositoryRegistryDir } from "../src/harness.ts";

const ids = (name: string, from: number, n: number): string[] =>
  Array.from({ length: n }, (_, i) => `${name}-${String(from + i).padStart(3, "0")}`);

/**
 * R0-10: the counts `live-3-phase3.live.test.ts` checks before its first model call, proven on
 * the very tasks it selects (`calibrationSets()`, which the live file calls at both of its
 * loads), with no key and no model call. The 'helper' delegation cases (021 to 032 of each set,
 * ADR 0125 point 6) grade a decision to delegate, not a result the critic reviews: the monthly
 * calibration job (packages/runtime/src/jobs/calibration.ts) and the fake-provider phase 3 gate
 * (tests/e2e/scenarios/phase3-gate.integration.test.ts) leave them out, and so does the live
 * half. Before, live-3 took every task of each set (32 and 64) and failed at its own count.
 */
describe("the calibration sets the phase 3 live half reviews (offline)", () => {
  it("are the 20 golden coder tasks, the first 10 as the subset, and 40 in all with the researcher's 20: no 'helper' case", () => {
    const sets = calibrationSets();
    // Every count live-3 checks, reported together when one is off.
    expect.soft(sets.coder, "coder tasks").toHaveLength(CALIBRATION_CODER_TASKS);
    expect.soft(sets.subset, "subset").toHaveLength(CALIBRATION_SUBSET);
    expect.soft(sets.full, "full run").toHaveLength(CALIBRATION_FULL_TASKS);
    expect
      .soft(
        sets.full.filter((t) => t.tags.includes(HELPER_EVAL_TAG)).map((t) => t.id),
        "'helper' cases selected",
      )
      .toEqual([]);
    expect(sets.coder.map((t) => t.id)).toEqual(ids("coder", 1, CALIBRATION_CODER_TASKS));
    expect(sets.subset.map((t) => t.id)).toEqual(ids("coder", 1, CALIBRATION_SUBSET));
    expect(sets.full.map((t) => t.id)).toEqual([
      ...ids("coder", 1, CALIBRATION_CODER_TASKS),
      ...ids("researcher", 1, CALIBRATION_FULL_TASKS - CALIBRATION_CODER_TASKS),
    ]);
    // What calibrate() reviews: the reference files (clean) and the seeded defect's files.
    for (const t of sets.full) {
      expect(t.expected_files, t.id).toBeDefined();
      expect(t.seeded_defect?.files, t.id).toBeDefined();
    }
  });

  it("leave out exactly the sets' 'helper' cases, by their tag", () => {
    const registry = repositoryRegistryDir();
    const sets = calibrationSets(registry);
    for (const name of ["coder", "researcher"] as const) {
      const all = loadEvalSet(join(registry, "evals", name));
      const kept = new Set(sets[name].map((t) => t.id));
      const left = all.filter((t) => !kept.has(t.id));
      expect(left.length, `${name}: the cases left out`).toBeGreaterThan(0);
      expect(
        left.filter((t) => !t.tags.includes(HELPER_EVAL_TAG)).map((t) => t.id),
        `${name}: cases left out without the tag`,
      ).toEqual([]);
      expect(sets[name], name).toEqual(all.filter((t) => !t.tags.includes(HELPER_EVAL_TAG)));
    }
  });
});
