import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "@forerunner/platform";
import { validateBrief } from "@forerunner/runtime";
import { describe, expect, it } from "vitest";
import {
  expectedOutputDriver,
  formatEvalReport,
  loadEvalSet,
  runEvalSet,
  toDelegationBrief,
} from "../src/runner.ts";
import { type EvalTask, EvalTaskSchema } from "../src/types.ts";

const REGISTRY = resolve(import.meta.dirname, "..", "registry");
const SETS = ["coder", "researcher"] as const;

const sets = Object.fromEntries(
  SETS.map((s) => [s, loadEvalSet(join(REGISTRY, "evals", s))]),
) as Record<(typeof SETS)[number], EvalTask[]>;

/** helpers-visible (HL-15): the delegation cases, graded by their tool_call checks. */
const isHelperCase = (t: EvalTask) => t.tags.includes("helper");
const golden = (name: (typeof SETS)[number]) => sets[name].filter((t) => !isHelperCase(t));
const helperCases = (name: (typeof SETS)[number]) => sets[name].filter(isHelperCase);

describe("golden eval sets", () => {
  it("ship 32 tasks each for coder and researcher (20 golden, 12 'helper' from 021), with unique ids that match their files", () => {
    for (const name of SETS) {
      const files = readdirSync(join(REGISTRY, "evals", name))
        .filter((f) => f.endsWith(".json"))
        .sort();
      expect(files, name).toHaveLength(32);
      expect(sets[name], name).toHaveLength(32);
      expect(golden(name).map((t) => t.id)).toEqual(
        Array.from({ length: 20 }, (_, i) => `${name}-${String(i + 1).padStart(3, "0")}`),
      );
      expect(helperCases(name).map((t) => t.id)).toEqual(
        Array.from({ length: 12 }, (_, i) => `${name}-${String(i + 21).padStart(3, "0")}`),
      );
      const ids = sets[name].map((t) => t.id);
      expect(new Set(ids).size).toBe(32);
      sets[name].forEach((t, i) => {
        expect(t.id).toBe(`${name}-${String(i + 1).padStart(3, "0")}`);
        expect(files[i]?.startsWith(`${String(i + 1).padStart(3, "0")}-`)).toBe(true);
        expect(t.specialist).toBe(name);
      });
    }
  });

  it("every task file validates against the schema as written, carries an enforceable brief, a reference solution and a seeded defect", () => {
    for (const name of SETS) {
      // the raw JSON, not loadEvalSet's output (which already has defaults applied)
      const dir = join(REGISTRY, "evals", name);
      for (const f of readdirSync(dir).filter((f) => f.endsWith(".json"))) {
        const raw: unknown = JSON.parse(readFileSync(join(dir, f), "utf8"));
        const parsed = EvalTaskSchema.safeParse(raw);
        expect(parsed.success, `${name}/${f}: ${parsed.error?.message ?? ""}`).toBe(true);
      }
      for (const t of sets[name]) {
        expect(() => validateBrief(toDelegationBrief(t)), t.id).not.toThrow();
        expect(t.brief.acceptanceCriteria.length, t.id).toBeGreaterThanOrEqual(3);
        expect(Object.keys(t.setup.files).length, t.id).toBeGreaterThan(0);
        // A delegation case's reference is its tool calls; its defect, the wrong decision or
        // the wrong use of the draft (HL-15).
        if (isHelperCase(t)) expect(t.expected_tool_calls, t.id).toBeDefined();
        else expect(t.expected_files, t.id).toBeDefined();
        if (isHelperCase(t))
          expect(
            t.seeded_defect?.tool_calls ?? t.seeded_defect?.files ?? t.seeded_defect?.final_text,
            t.id,
          ).toBeDefined();
        else expect(t.seeded_defect?.files, t.id).toBeDefined();
        expect(t.seeded_defect?.how_to_detect, t.id).toBeTruthy();
        expect(t.expected_clean_output, t.id).toBeTruthy();
        expect(t.tags.length, t.id).toBeGreaterThan(0);
        for (const c of t.checks) {
          if (c.kind === "command_exit0") {
            expect(c.argv[0], t.id).toBe("node");
            expect(c.argv.join(" "), t.id).not.toMatch(/[|&;><`$]/);
          }
          if (c.kind === "regex") expect(c.pattern, t.id).not.toMatch(/^\(\?[a-z]+\)/);
        }
      }
    }
  });

  it("each set's 12 'helper' cases: 5 should delegate (with a precise brief), 5 should not, 2 integration with a scripted draft, one good and one wrong", () => {
    for (const name of SETS) {
      const cases = helperCases(name);
      const of = (tag: string) => cases.filter((t) => t.tags.includes(tag));
      expect(of("should-delegate").length, name).toBe(5);
      expect(of("should-not-delegate").length, name).toBe(5);
      expect(of("integration").length, name).toBe(2);
      for (const t of cases) {
        const calls = t.checks.filter((c) => c.kind === "tool_call");
        const decision = calls.find((c) => c.label?.startsWith("decision:"));
        expect(decision, t.id).toBeDefined();
        if (decision?.kind !== "tool_call") continue;
        expect(decision.tool, t.id).toBe("ask_helper");
        expect(decision.input, t.id).toBeUndefined();
        if (t.tags.includes("should-not-delegate")) {
          expect(decision.expect, t.id).toBe("not_called");
          expect(t.expected_tool_calls, t.id).toEqual([]);
          expect(t.seeded_defect?.tool_calls?.[0]?.name, t.id).toBe("ask_helper");
          continue;
        }
        expect(decision.expect, t.id).toBe("called");
        expect(
          t.expected_tool_calls?.map((c) => c.name),
          t.id,
        ).toEqual(["ask_helper"]);
        if (t.tags.includes("should-delegate")) {
          // The precision rubric, mechanically: the brief's return form at least.
          const brief = calls.find((c) => c.label?.startsWith("brief:"));
          expect(brief?.kind === "tool_call" && brief.input?.returns, t.id).toBeTruthy();
          expect(t.seeded_defect?.tool_calls, t.id).toEqual([]);
        } else {
          expect(t.helper_reply?.text, t.id).toBeTruthy();
          expect(
            t.checks.some((c) => c.label?.startsWith("integration:")),
            t.id,
          ).toBe(true);
        }
      }
      const [good, wrong] = of("integration");
      expect(good?.title, name).toMatch(/good|correct/);
      expect(wrong?.title, name).toMatch(/wrong/);
    }
  });

  it("coder tasks grade with hidden tests and a rubric-free mechanical verdict", () => {
    for (const t of golden("coder")) {
      expect(
        t.checks.some((c) => c.kind === "command_exit0" || c.kind === "json_path"),
        t.id,
      ).toBe(true);
      expect(t.brief.riskTier, t.id).toBeGreaterThanOrEqual(0);
      if (t.grader_files)
        expect(Object.keys(t.grader_files)[0], t.id).toMatch(/^test\/grader\.test\.ts$/);
    }
  });

  it("researcher tasks require citations, uncertainty and a rubric for the critic", () => {
    for (const t of golden("researcher")) {
      expect(
        t.checks.some((c) => c.kind === "rubric"),
        t.id,
      ).toBe(true);
      expect(
        t.checks.some((c) => c.kind === "regex" && /^(docs|data|logs)\//.test(c.pattern)),
        t.id,
      ).toBe(true);
      expect(t.expected_files?.["answer.md"], t.id).toMatch(/## Uncertainty/);
      expect(t.expected_files?.["answer.md"], t.id).toMatch(/## Claims/);
      expect(t.brief.constraints.join(" "), t.id).toMatch(/no web access/);
    }
  });

  it("clean coder fixtures pass every mechanical check through the expected-output driver (real node test runs)", async () => {
    const r = await runEvalSet({
      specialist: "coder",
      tasks: sets.coder,
      driver: expectedOutputDriver(),
    });
    expect(r.summary, formatEvalReport(r)).toMatchObject({
      total: 32,
      passed: 32,
      failed: 0,
      errors: 0,
      needsModel: 0,
      passRate: 1,
    });
  }, 120_000);

  it("seeded coder defects are each caught by at least one mechanical check", async () => {
    const r = await runEvalSet({
      specialist: "coder",
      tasks: sets.coder,
      driver: expectedOutputDriver(),
      variant: "seeded_defect",
    });
    expect(r.summary, formatEvalReport(r)).toMatchObject({
      total: 32,
      passed: 0,
      failed: 32,
      errors: 0,
      passRate: 0,
    });
    for (const t of r.results)
      expect(
        t.checks.some((c) => c.status === "fail"),
        t.taskId,
      ).toBe(true);
  }, 120_000);

  it("clean researcher answers pass every mechanical check and wait on the critic for the rubric", async () => {
    const r = await runEvalSet({
      specialist: "researcher",
      tasks: sets.researcher,
      driver: expectedOutputDriver(),
    });
    expect(r.summary, formatEvalReport(r)).toMatchObject({
      total: 32,
      passed: 12,
      failed: 0,
      errors: 0,
      needsModel: 20,
    });
    for (const t of r.results.filter((x) => !x.taskId.match(/-0(2[1-9]|3[0-2])$/))) {
      expect(
        t.checks.filter((c) => c.status === "fail" || c.status === "error"),
        t.taskId,
      ).toEqual([]);
      expect(t.checks.filter((c) => c.status === "pass").length, t.taskId).toBeGreaterThanOrEqual(
        3,
      );
    }
  });

  it("seeded researcher defects are each caught by at least one mechanical check", async () => {
    const r = await runEvalSet({
      specialist: "researcher",
      tasks: sets.researcher,
      driver: expectedOutputDriver(),
      variant: "seeded_defect",
    });
    expect(r.summary, formatEvalReport(r)).toMatchObject({
      total: 32,
      passed: 0,
      failed: 32,
      errors: 0,
      needsModel: 0,
    });
    for (const t of r.results)
      expect(
        t.checks.some((c) => c.status === "fail"),
        t.taskId,
      ).toBe(true);
  });
});
