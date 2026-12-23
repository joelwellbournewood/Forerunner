import { type CheckResultEvidence, readFailure } from "@forerunner/critic";
import { errorMessage, log } from "@forerunner/platform";
import type { TaskRow } from "@forerunner/state";
import { isRepairOf } from "./before-task.ts";

/** A check that took longer than this is not run again for the question whether it is steady. */
const MAX_FIRST_RUN_MS = 180_000;
/** Runs after the first when every failing test is an old one the task did not touch. */
const MAX_AGAIN = 2;

/** What the second run is judged by: the task, and the files its work changed. */
export interface SteadyFor {
  task: Pick<TaskRow, "id" | "title" | "outcome" | "acceptance_criteria">;
  changedFiles: readonly string[];
}

/**
 * ADR 0132: a check that fails now and then. On the installed app (2026-12-23) a small script
 * went back three times for "Check failed: node --test": two old tests of another folder disturbed
 * each other in one run of three, the critic wrote each time that the work was ready and the
 * failure was not its own, and the task cost $1.43 instead of $0.18.
 *
 * A required check that failed runs again on the very same files, which costs no model call.
 * When it passes then, and every test that failed first is in a file the task did not change, its
 * result is the run that passed, and `unsteady` names what failed first: the critic and the
 * person read it, and nothing goes back for it. Any doubt still counts against the task: a test
 * of its own, one whose file the runner does not name, or a task that is there to make the check
 * steady. That failure stands, and says that it comes and goes.
 */
export async function runAgainIfFailed(
  first: CheckResultEvidence,
  again: () => Promise<CheckResultEvidence | null>,
  { task, changedFiles }: SteadyFor,
): Promise<CheckResultEvidence> {
  if (first.passed || first.required === false) return first;
  const [head = "", ...body] = first.output.split("\n");
  const ended = /-> exit (\d+) in (\d+) ms/.exec(head);
  // One that could not start, was stopped or took long is the failure it was.
  if (!ended || ["126", "127"].includes(ended[1] ?? "") || Number(ended[2]) > MAX_FIRST_RUN_MS)
    return first;
  if (!first.failed && !body[0]?.startsWith("...")) first.failed = readFailure(body.join("\n"));
  const tests = placed(first.failed?.tests ?? []);
  const files = tests.map(fileOf);
  const old =
    tests.length > 0 &&
    files.every((f) => f !== null && !changedFiles.some((c) => sameFile(f, c))) &&
    !isRepairOf(task, first) &&
    !STEADIES.test([task.title, task.outcome ?? ""].join(" "));
  try {
    for (let i = 1; i <= (old ? MAX_AGAIN : 1); i++) {
      const next = await again();
      if (!next) return first;
      if (!next.passed) continue;
      const names = tests.slice(0, 5).join("; ") + (tests.length > 5 ? "; …" : "");
      if (!old) {
        first.output = `${first.output}\nit passed when it ran again on the same files: it fails only now and then`;
        first.comesAndGoes = true;
        return first;
      }
      const [passed = "", ...rest] = next.output.split("\n");
      next.output = [
        passed,
        `an earlier run on the same files failed: ${names}. This task changed none of those test files`,
        ...rest,
      ].join("\n");
      next.unsteady = { tests };
      if (first.wrote && !next.wrote) next.wrote = first.wrote;
      return next;
    }
  } catch (e) {
    log("loop:unsteady-check").warn("a failed check could not be run again", {
      taskId: task.id,
      check: first.name,
      error: errorMessage(e),
    });
  }
  return first;
}

const STEADIES = /\b(?:flak\w*|(?:un)?steady|unstable|intermittent\w*|now and then|race)\b/i;

/** Named twice, with its file and without: once is enough, the one that says where. */
function placed(tests: readonly string[]): string[] {
  return [...new Set(tests.filter((t) => !tests.some((o) => o !== t && o.startsWith(`${t} (`))))];
}

/** The file a failing test is in, as its runner wrote it: "adds (a/b.test.mjs)", "a/b.py::test". */
function fileOf(test: string): string | null {
  const m =
    /\(([^()]+\.\w{1,5})\)$/.exec(test) ??
    /^(\S+\.\w{1,5})::/.exec(test) ??
    /^(\S+\.\w{1,5})(?=$| > )/.exec(test);
  return m?.[1] ?? null;
}

/** One file, whichever folder either path is written from. */
function sameFile(a: string, b: string): boolean {
  const [x, y] = [a, b].map((p) => `/${p.replace(/\\/g, "/").replace(/^(?:\.?\/)+/, "")}`) as [
    string,
    string,
  ];
  return x.endsWith(y) || y.endsWith(x);
}
