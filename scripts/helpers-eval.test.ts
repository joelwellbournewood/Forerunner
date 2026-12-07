import { describe, expect, it } from "vitest";
import {
  HELPERS_EVAL_PASS_LINES,
  helpersEvalReport,
} from "../packages/runtime/src/helpers/eval-driver.ts";
// @ts-expect-error plain JS module, run under tsx
import { parseArgs, reportText } from "./helpers-eval.mjs";

/**
 * helpers-visible (HL-21): scripts/helpers-eval.mjs, the command step F runs. The measurement
 * itself is the eval driver's (packages/runtime/test/helpers-eval-driver.test.ts); here, what
 * the command accepts and the report it writes.
 */
describe("scripts/helpers-eval.mjs (HL-21)", () => {
  it("measures the coder and the researcher by default, on the stand-in and the loop driver", () => {
    expect(parseArgs([])).toEqual({
      specialists: ["coder", "researcher"],
      driver: "loop",
      provider: "bench",
      out: undefined,
      planUsd: undefined,
      benchHelper: undefined,
    });
    expect(parseArgs(["--specialist", "researcher", "--provider", "anthropic"])).toMatchObject({
      specialists: ["researcher"],
      provider: "anthropic",
    });
  });

  it("refuses a specialist with no helper cases, Claude Code on the stand-in, and a flag with no value", () => {
    expect(() => parseArgs(["--specialist", "writer-marketing"])).toThrow(
      "only coder and researcher have helper cases",
    );
    expect(() => parseArgs(["--driver", "sdk"])).toThrow("--driver sdk needs --provider anthropic");
    expect(() => parseArgs(["--out"])).toThrow("--out needs a value");
  });

  it("the report states every pass line verbatim with what was measured, and says a stand-in run is not a model's judgement", () => {
    const lines = helpersEvalReport([]);
    const bench = reportText({ provider: "bench", driver: "loop" }, [
      { specialist: "coder", cases: [], lines },
    ]);
    for (const l of HELPERS_EVAL_PASS_LINES) expect(bench).toContain(`not measured  ${l}: `);
    expect(bench.split("\n")[0]).toBe(
      "Helpers eval: the bench's stand-in model (the wiring, not a model's judgement)",
    );
    expect(bench).toContain("Rule: a measured specialist below a line ships off.");
    const live = reportText({ provider: "anthropic", driver: "sdk" }, [
      {
        specialist: "researcher",
        cases: [{ taskId: "researcher-021", error: { code: "x", message: "y" } }],
        lines: lines.map((l, i) => ({ ...l, pass: i === 0 ? false : l.pass })),
      },
    ]);
    expect(live.split("\n")[0]).toBe("Helpers eval: the real model on the subscription");
    expect(live).toContain(`  FAIL  ${HELPERS_EVAL_PASS_LINES[0]}: `);
    expect(live).toContain("1 case(s) could not run: researcher-021");
  });
});
