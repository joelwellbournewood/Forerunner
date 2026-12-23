import { type CheckResultEvidence, failedTests, namedFiles } from "@forerunner/critic";
import { errorMessage, log } from "@forerunner/platform";
import type { BeforeTask, RunAgain } from "./before-task.ts";

/** A check that took longer than this is not run again for the question whether it is steady. */
const MAX_RUN_MS = 180_000;
/** Runs after a failed one, on the same files, to see whether it fails every time. */
const MAX_AGAIN = 2;
/** Past this in all, one further run has to do: a check that fails is rarely an unsteady one. */
const AGAIN_MS = 60_000;
/** What the critic reads of the run that failed. */
const FAILED_RUN_TAIL = 2_000;

export interface AgainOptions {
  /** The task, on the project as it was before it; absent where a review has no folder. */
  before?: Pick<BeforeTask, "failsNowAndThen">;
  inCopy: RunAgain;
  /** An earlier review sent the work back for this check because it came and went. */
  cameAndWent?: boolean;
}

/** What asks for a check that passes every time, on a finding's `required_action`. */
export const EVERY_TIME = "pass every time";

/**
 * ADR 0132: a check that fails now and then. On the installed app (2026-12-23) a small script
 * went back three times for "Check failed: node --test": two old tests of another folder disturbed
 * each other in one run of three, the critic wrote each time that the work was ready and the
 * failure was not its own, and the task cost $1.43 instead of $0.18.
 *
 * A required check that failed runs again on the very same files, which costs no model call.
 * Passes it then, the project as it was before the task decides whose failure it was: when the same
 * tests fail there now and then for the same reason, the pass is the result, and `unsteady` names
 * them for the critic and the person. In any other case the failure stands, and says that it comes
 * and goes (the review of the first version: a failure this task brought into an old test passed
 * more often than before). Such a check then has to pass three times in a row.
 */
export async function steadyResult(
  first: CheckResultEvidence,
  again: () => Promise<CheckResultEvidence | null>,
  { before, inCopy, cameAndWent }: AgainOptions,
): Promise<CheckResultEvidence> {
  if (first.required === false || !endedInTime(first) || (first.passed && !cameAndWent))
    return first;
  try {
    const runs = [first];
    const began = performance.now();
    while (runs.length <= MAX_AGAIN && runs.every((r) => r.passed === first.passed)) {
      if (runs.length > 1 && !cameAndWent && performance.now() - began > AGAIN_MS) break;
      const next = await again();
      if (!next) break;
      runs.push(next);
    }
    const passed = runs.find((r) => r.passed);
    const failed = worstOf(runs.filter((r) => !r.passed));
    if (!failed) return first;
    if (!passed) return await partlySteady(failed, runs, before, inCopy);
    const then = await before?.failsNowAndThen(failed, inCopy);
    if (then?.same) return excused(passed, failed, then.tests);
    failed.comesAndGoes = true;
    failed.output += "\nit passed on another run of the same files: it comes and goes";
    if (then?.runs)
      failed.output += `; the project as it was before this task did not fail this way in ${then.runs} runs`;
    return failed;
  } catch (e) {
    log("loop:unsteady-check").warn("a check could not be run again", {
      check: first.name,
      error: errorMessage(e),
    });
    return first;
  }
}

/** The failed run that names the most tests; the first of equals. */
function worstOf(failed: CheckResultEvidence[]): CheckResultEvidence | undefined {
  const named = (r: CheckResultEvidence) => failedTests(r).length;
  return failed.reduce<CheckResultEvidence | undefined>(
    (a, b) => (a && named(a) >= named(b) ? a : b),
    undefined,
  );
}

/**
 * A check that failed every time, but not on the same tests: old ones that always fail beside one
 * that comes and goes. One run on the project as it was may miss the latter, so it gets as many.
 */
async function partlySteady(
  failed: CheckResultEvidence,
  runs: CheckResultEvidence[],
  before: AgainOptions["before"],
  inCopy: RunAgain,
): Promise<CheckResultEvidence> {
  if (new Set(runs.map((r) => failedTests(r).join("\n"))).size < 2) return runs[0] ?? failed;
  const then = await before?.failsNowAndThen(failed, inCopy);
  if (then?.same) {
    failed.before = { sameFailure: true, ...(then.wrote ? { wrote: then.wrote } : {}) };
    failed.output += `\nit failed the same way before this task began, over ${then.runs} runs`;
  }
  return failed;
}

/** The run that passed, with what the critic needs to judge the one that failed. */
function excused(
  passed: CheckResultEvidence,
  failed: CheckResultEvidence,
  tests: string[],
): CheckResultEvidence {
  const [head = "", ...rest] = passed.output.split("\n");
  passed.output = [
    head,
    `an earlier run on the same files failed: ${namedFiles(tests)}. The same ${tests.length === 1 ? "test fails" : "tests fail"} now and then on the project as it was before this task. The end of what that run said:`,
    failed.output.slice(-FAILED_RUN_TAIL),
    "what the run that passed said:",
    ...rest,
  ].join("\n");
  passed.unsteady = { tests };
  if (failed.wrote && !passed.wrote) passed.wrote = failed.wrote;
  return passed;
}

/** Whether a run ended by itself (never one that could not start), and soon enough to repeat. */
function endedInTime(r: CheckResultEvidence): boolean {
  const ended = /-> exit (\d+) in (\d+) ms/.exec(r.output.split("\n", 1)[0] ?? "");
  return !!ended && !["126", "127"].includes(ended[1] ?? "") && Number(ended[2]) <= MAX_RUN_MS;
}
