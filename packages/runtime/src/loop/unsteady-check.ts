import { type CheckResultEvidence, failedTests, failureSays, namedFiles } from "@forerunner/critic";
import { errorMessage, log } from "@forerunner/platform";
import { type BeforeTask, beforeWords, type RunAgain } from "./before-task.ts";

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
 * Passes it then, the project as it was before the task decides whose failure it was: when every
 * failed run is one that happens there now and then too (the same tests, for the same reason), the
 * pass is the result, and `unsteady` names them for the critic and the person. In any other case
 * the failure stands, the run that is not of before is the one shown, and it says that it comes
 * and goes (the first version held one failed run only against the project before, so the task's
 * own failure in another run was lost). Such a check then has to pass three times in a row.
 */
export async function steadyResult(
  first: CheckResultEvidence,
  again: () => Promise<CheckResultEvidence | null>,
  { before, inCopy, cameAndWent }: AgainOptions,
): Promise<CheckResultEvidence> {
  if (first.required === false || (first.passed && !cameAndWent)) return first;
  const runs = [first];
  try {
    if (!endedInTime(first)) return first;
    const began = performance.now();
    while (runs.length <= MAX_AGAIN && runs.every((r) => r.passed === first.passed)) {
      if (runs.length > 1 && !cameAndWent && performance.now() - began > AGAIN_MS) break;
      const next = await again();
      if (!next) break;
      runs.push(next);
    }
    const passed = runs.find((r) => r.passed);
    const failed = runs.filter((r) => !r.passed);
    if (!failed.length) return first;
    if (!passed && new Set(failed.map(failureSays)).size < 2) return first;
    return await judged(passed, failed, before, inCopy);
  } catch (e) {
    log("loop:unsteady-check").warn("a check could not be run again", {
      check: first.name,
      error: errorMessage(e),
    });
    return first;
  } finally {
    if (cameAndWent && runs.length <= MAX_AGAIN && runs.every((r) => r.passed))
      first.output +=
        "\nit came and went in an earlier review, and could not be run three times here to see whether it passes every time";
  }
}

/** Runs of one check on the same files that did not all say the same, some of them failed. */
async function judged(
  passed: CheckResultEvidence | undefined,
  failed: readonly CheckResultEvidence[],
  before: AgainOptions["before"],
  inCopy: RunAgain,
): Promise<CheckResultEvidence> {
  const then = await before?.failsNowAndThen(failed, inCopy);
  if (then?.same && passed) return excused(passed, failed, then.tests);
  const shown = then?.unlike ?? mostNamed(failed);
  const lines: string[] = [];
  // Settled over several runs, which one more could only blur (`BeforeTask.compare`). Said first:
  // the person's view of a check's output is cut at its end.
  if (then?.before) {
    shown.before = then.before;
    const said = then.same
      ? `it failed the same way before this task began, over ${then.runs} runs`
      : beforeWords(shown);
    if (said) lines.push(said);
  }
  if (passed) {
    shown.comesAndGoes = true;
    lines.push(
      `it passed on another run of the same files: it comes and goes${then?.runs ? `; the project as it was before this task did not fail this way in ${then.runs} runs` : ""}`,
    );
  }
  const others = failed.filter((r) => r !== shown && failureSays(r) !== failureSays(shown));
  if (others.length)
    lines.push(`other runs of the same files failed on: ${namedFiles(namesOf(others))}`);
  shown.output = [shown.output, ...lines].join("\n");
  return shown;
}

/** The tests by name, without the file each is in. */
const namesOf = (failed: readonly CheckResultEvidence[]) => [
  ...new Set(failed.flatMap((r) => failedTests(r)).map((t) => t.replace(/ \([^()]*\)$/, ""))),
];

/** The failed run that names the most tests; the first of equals. */
function mostNamed(failed: readonly CheckResultEvidence[]): CheckResultEvidence {
  const named = (r: CheckResultEvidence) => failedTests(r).length;
  return failed.reduce((a, b) => (named(a) >= named(b) ? a : b));
}

/** The run that passed, with what the critic needs to judge the ones that failed. */
function excused(
  passed: CheckResultEvidence,
  failed: readonly CheckResultEvidence[],
  tests: string[],
): CheckResultEvidence {
  const [head = "", ...rest] = passed.output.split("\n");
  const one = failed.length === 1;
  passed.output = [
    head,
    `${one ? "an earlier run" : `${failed.length} earlier runs`} on the same files failed: ${namedFiles(tests)}. The same ${tests.length === 1 ? "test fails" : "tests fail"} now and then on the project as it was before this task. The end of what ${one ? "that run" : "each of them"} said:`,
    ...failed.map((r) => r.output.slice(-FAILED_RUN_TAIL)),
    "what the run that passed said:",
    ...rest,
  ].join("\n");
  passed.unsteady = { tests };
  const wrote = failed.find((r) => r.wrote)?.wrote;
  if (wrote && !passed.wrote) passed.wrote = wrote;
  return passed;
}

/** Whether a run ended by itself (never one that could not start), and soon enough to repeat. */
function endedInTime(r: CheckResultEvidence): boolean {
  const ended = /-> exit (\d+) in (\d+) ms/.exec(r.output.split("\n", 1)[0] ?? "");
  return !!ended && !["126", "127"].includes(ended[1] ?? "") && Number(ended[2]) <= MAX_RUN_MS;
}
