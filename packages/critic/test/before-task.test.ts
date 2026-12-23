import { describe, expect, it } from "vitest";
import {
  compareWithBefore,
  compareWithRuns,
  failureSays,
  readFailure,
} from "../src/before-task.ts";

/**
 * ADR 0130 item 7: two runs of the same failed check, now and on the project as it was before the
 * task. Anything new is this task's; so is anything that cannot be told apart.
 */
const ran = (body: string, code = 1) => ({
  passed: false,
  output: `npm test -> exit ${code} in 900 ms\n${body}`,
});
const same = { sameFailure: true };
const otherWay = { sameFailure: false, otherWay: true };
const fresh = (...newFailures: string[]) => ({ sameFailure: false, newFailures });

describe("the same check, before the task and now", () => {
  const jest = (tests: string[], failed: number, passed: number, received = 2026) =>
    ran(
      [
        "> shop@1.0.0 test\n> jest\n\n[stderr]\nPASS test/b.test.js\nFAIL test/shop.test.js",
        ...tests.map(
          (t) =>
            `  ● ${t}\n\n    expect(received).toBe(expected)\n\n    Expected: 2027\n    Received: ${received}`,
        ),
        `Tests:       ${failed} failed, ${passed} passed, ${failed + passed} total\nTime:        0.${failed} s`,
      ].join("\n\n"),
    );

  it("jest: a second failing test of the same file is new; the old one alone is not, whatever else passes now", () => {
    const before = jest(["shop › old season"], 1, 3);
    expect(compareWithBefore(jest(["shop › old season"], 1, 9), before)).toEqual(same);
    expect(
      compareWithBefore(jest(["shop › old season", "shop › the price is right"], 2, 2), before),
    ).toEqual(fresh("shop › the price is right"));
  });

  it("more failures than before are the task's, also when none of them is named", () => {
    const links = (n: number) => ran(`Checked 40 pages: ${n} broken links`);
    expect(compareWithBefore(links(14), links(3))).toEqual(otherWay);
    expect(compareWithBefore(links(3), links(3))).toEqual(same);
    expect(compareWithBefore(links(1), links(3))).toEqual(same);
  });

  it("a type check, eslint and biome: each error of a file counts, its line does not", () => {
    const tsc = (...lines: number[]) =>
      ran(lines.map((n) => `src/a.ts(${n},5): error TS2304: Cannot find name 'x'.`).join("\n"), 2);
    expect(compareWithBefore(tsc(31), tsc(3))).toEqual(same);
    expect(compareWithBefore(tsc(3, 7, 11), tsc(3))).toEqual(
      fresh("src/a.ts: error TS2304: Cannot find name 'x'."),
    );
    const eslint = (file: string) =>
      ran(`/work/src/${file}\n  3:5  error  'x' is not defined  no-undef\n\n✖ 1 problem (1 error)`);
    const roots = ["/work"];
    expect(compareWithBefore({ ...eslint("b.js"), roots }, { ...eslint("a.js"), roots })).toEqual(
      fresh("src/b.js: error 'x' is not defined no-undef"),
    );
    const biome = (file: string) =>
      ran(`${file}:3:5 lint/style/useConst  FIXABLE  ━━━━\n\n  × Use const.`);
    expect(compareWithBefore(biome("b.ts"), biome("a.ts"))).toEqual(
      fresh("b.ts: lint/style/useConst"),
    );
  });

  it("node --test in both of its forms: the file a test stands in is part of its name", () => {
    const spec = (file: string) =>
      ran(
        `✖ renders (1.2ms)\nℹ fail 1\n\n✖ failing tests:\n\ntest at ${file}:5:1\n✖ renders (1.2ms)\n  AssertionError [ERR_ASSERTION]: 1 !== 2`,
      );
    expect(compareWithBefore(spec("a.test.mjs"), spec("a.test.mjs"))).toEqual(same);
    expect(compareWithBefore(spec("a.test.mjs"), spec("old.test.mjs"))).toEqual(
      fresh("renders (a.test.mjs)"),
    );
    const tap = (file: string, root: string) =>
      ran(
        `TAP version 13\n# Subtest: renders\nnot ok 1 - renders\n  ---\n  duration_ms: 1.2\n  location: '${root}/${file}:5:1'\n  error: 'one is not two'\n  ...\n# fail 1`,
      );
    const at = (file: string, root: string) => ({ ...tap(file, root), roots: [root] });
    expect(
      compareWithBefore(at("a.test.mjs", "/w 1/shop"), at("a.test.mjs", "/tmp/b2/shop")),
    ).toEqual(same);
    expect(
      compareWithBefore(at("a.test.mjs", "/w 1/shop"), at("old.test.mjs", "/tmp/b2/shop")),
    ).toEqual(fresh("renders (a.test.mjs)"));
  });

  it("the same test for another reason is not the same failure", () => {
    const it = (why: string) => ran(`✖ the price is right (1ms)\n  ${why}`);
    expect(
      compareWithBefore(it("TypeError: price is not a function"), it("Error: 6 !== 4")),
    ).toEqual(otherWay);
  });

  it("against several runs from before: each test and reason from any of them, never their failures added up (ADR 0132)", () => {
    // vitest counts the failing test and its file.
    const vitest = (names: string[], tests = names.length, files = names.length) =>
      ran(
        [
          ...names.map((n) => ` FAIL  ${n}.test.ts > ${n}\nAssertionError: the table is locked`),
          ` Test Files  ${files} failed | 3 passed (9)`,
          `      Tests  ${tests} failed | 20 passed (29)`,
        ].join("\n"),
      );
    const [a, b] = [vitest(["a"]), vitest(["b"])];
    expect(compareWithRuns(a, [a])).toEqual(same);
    expect(compareWithRuns(vitest(["a", "b"]), [a])).toEqual(fresh("b.test.ts > b"));
    expect(compareWithRuns(vitest(["a", "b"]), [a, b])).toEqual(same);
    expect(compareWithRuns(a, [vitest(["a", "b"])])).toEqual(same);
    // A second failure that no line names.
    expect(compareWithRuns(vitest(["a"], 2, 1), [a, b])).toEqual(otherWay);
    expect(compareWithRuns(vitest(["a"], 2, 2), [b, a, b])).toEqual(otherWay);
    expect(compareWithRuns(a, [])).toEqual({ sameFailure: false });
    // As many as before, and it named them then.
    expect(compareWithBefore(ran("ℹ fail 1"), ran("✖ kites\nℹ fail 1"))).toEqual(otherWay);
    // Two runs that name the same tests, one of them with a failure more.
    expect(failureSays(vitest(["a"], 2, 1))).not.toBe(failureSays(a));
    expect(failureSays(vitest(["a"]))).toBe(failureSays(a));
  });

  it("a run that did not end by itself, never started, ended another way or was cut is never the same", () => {
    const timeout = { passed: false, output: "npm test -> timeout in 900 ms\n✖ a" };
    expect(compareWithBefore(timeout, timeout)).toEqual(otherWay);
    const missing = ran("sh: 1: vitest: not found", 127);
    expect(compareWithBefore(missing, missing)).toEqual(otherWay);
    expect(compareWithBefore(ran("✖ a", 2), ran("✖ a", 1))).toEqual(otherWay);
    expect(compareWithBefore(ran("...✖ a"), ran("...✖ a"))).toEqual(otherWay);
  });

  it("what a passing test is called says nothing of a failure", () => {
    expect(readFailure("✔ shows an error (1ms)\nok 3 - 2 failed logins\n✖ kites (3ms)")).toEqual({
      tests: ["kites"],
      errors: [],
      counts: {},
    });
  });
});
