import type { CheckResultEvidence, FailureFacts } from "./types.ts";

/**
 * ADR 0130 item 7 (F74, F87): whose failure is it. A check that failed, or a test run that wrote
 * into the project, was always this task's to fix, also when the project's own old tests did the
 * same before the task began. On the owner's repository a task that met every criterion went back
 * three times for tests of another project in the same repository, and in the end its coder
 * rewrote those tests to get past the review. The runtime now runs such a check once more on the
 * files as they were before the task (`runtime/src/loop/before-task.ts`), and the two runs are
 * compared here, in code: only what fails now and did not fail then is this task's.
 *
 * Any doubt counts against the task, as every failure did before (the code review of 2026-12-23:
 * a test the task broke was let through because one of the same name, or the same test for
 * another reason, had failed before).
 */

/** Duration or count a test runner writes after a test's name: "(12.3ms)", " 45 ms", "[2 s]". */
const TIMING = /\s*[([]?\d+(?:\.\d+)?\s*m?s[)\]]?\s*$/i;

const PATTERNS: readonly RegExp[] = [
  // node --test, TAP: "not ok 3 - adds a book # duration"; a todo or a skip is no failure.
  /^\s*not ok \d+(?: - |\s+)(.+)$/,
  // node --test (spec), mocha, vitest, jest: "✖ adds a book (1.2ms)", "× a > b 3ms", "✕ a (2 ms)".
  /^\s*[✖✕×✗]\s+(.+)$/,
  // jest: "  ● shop › the price is right".
  /^\s*●\s+(.+)$/,
  // jest, vitest, go: "FAIL src/a.test.ts", "FAIL  a.test.ts > adds", "FAIL example.com/x [build failed]".
  /^\s*FAIL\s+(.+)$/,
  // go: "--- FAIL: TestAdd (0.00s)".
  /^\s*--- FAIL: (.+)$/,
  // pytest: "FAILED tests/test_a.py::test_add - assert 1 == 2".
  /^(?:FAILED|ERROR)\s+(\S+::\S+|\S+\.py)\b.*$/,
  // unittest: "FAIL: test_add (tests.test_a.TestAdd)", "ERROR: test_add (…)".
  /^(?:FAIL|ERROR): (.+)$/,
  // cargo test: "test tests::adds ... FAILED".
  /^test (.+) \.\.\. FAILED$/,
];

/** tsc: "src/a.ts(3,5): error TS2322: …" and "src/a.ts:3:5 - error TS2322: …", without the line. */
const TYPE_ERROR = /^(.+?)[(:]\d+[,:]\d+\)?(?::| -) (error TS\d+: .+)$/;
/** eslint: a file on a line of its own, then "  3:5  error  'x' is not defined  no-undef". */
const LINTED_FILE = /^(\S.*\.\w{1,6})$/;
const LINT_ERROR = /^\s+\d+:\d+\s+(error\s+.+)$/;
/** biome: "src/a.ts:3:5 lint/style/useConst ━━━━". */
const BIOME_ERROR = /^(\S.*?):\d+:\d+ ((?:lint|assist|parse|suppressions)\S*)/;
/** Where node --test says a failure is: before its name (spec), or in the lines after it (TAP). */
const TEST_AT = /^\s*test at (.+?):\d+:\d+\s*$/;
const TAP_AT = /^\s*location: ['"](.+?):\d+:\d+['"]\s*$/;

/** What a runner prints around its failures that names none of them. */
const HEADINGS = /^(?:failing tests:?|\d+ (?:tests?|problems?)\b.*)$/i;
/** A test that passed: its name may well say "error". */
const PASSED = /^\s*(?:ok \d|[✔✓√]|PASS\b|--- PASS|test .+ \.\.\. ok$|# Subtest\b|▶)/;
/** A line that says what went wrong: the words of an error, a comparison, a line of a diff. */
const SAYS_WHY =
  /(?:\b(?:\w*error|\w*exception|expected|received|actual|assert\w*|cannot|can't|could not|unable|undefined|null|nil|not (?:found|defined|a function|equal)|no such|missing|invalid|unexpected|panic(?:ked)?|fatal|denied|refused|broken|fail(?:ed|ure)?)\b)|[!=]==?|^\s*[+-]\s|^E\s/i;
/** The words a check counts its failures by, before or after the number. */
const COUNTED =
  "(failed|failing|failures?|fail|errors?|broken|problems?|issues?|violations?|vulnerabilit(?:y|ies)|unresolved|mismatch(?:es)?|missing|invalid)";
const COUNT_BEFORE = new RegExp(`(?<![\\w.])(\\d+)\\s+(?:[a-z-]+\\s+){0,2}?${COUNTED}\\b`, "gi");
const COUNT_AFTER = new RegExp(`\\b${COUNTED}\\s*[:=]?\\s*(\\d+)(?![\\w.])`, "gi");

const forward = (s: string) => s.replace(/\\/g, "/");

/** A line without what differs between two runs of the same thing: times, counts, addresses. */
const plain = (line: string) =>
  forward(line)
    .replace(/\b0x[0-9a-f]+\b/gi, "#")
    .replace(/\d+(?:\.\d+)?/g, "#")
    .replace(/\s+/g, " ")
    .trim();

/**
 * What a failed check's output says of its failures: each failing test (or a type check's or a
 * linter's error) as often as it is named, with its file where the runner tells it; the lines
 * that say why; and how many failures it counts.
 */
export function readFailure(output: string): FailureFacts {
  const tests: string[] = [];
  const errors = new Set<string>();
  const counts: Record<string, number> = {};
  const count = (word: string, n: string) => {
    const key = word.toLowerCase().replace(/^fail.*/, "fail");
    counts[key] = (counts[key] ?? 0) + Number(n);
  };
  let at: string | null = null;
  let linted: string | null = null;
  let tap = -1;
  for (const raw of output.split(/\r?\n/)) {
    const line = raw.trimEnd();
    if (!line || PASSED.test(line)) {
      if (line) tap = -1;
      continue;
    }
    for (const m of line.matchAll(COUNT_BEFORE)) count(m[2] as string, m[1] as string);
    for (const m of line.matchAll(COUNT_AFTER)) count(m[1] as string, m[2] as string);
    const here = TEST_AT.exec(line);
    if (here) {
      at = forward(here[1] as string);
      continue;
    }
    const place = TAP_AT.exec(line);
    if (place) {
      // Escaped as TAP writes a Windows path: "C:\\work\\a.test.mjs".
      const file = forward((place[1] as string).replace(/\\\\/g, "\\"));
      if (tap >= 0) tests[tap] = `${tests[tap]} (${file})`;
      tap = -1;
      continue;
    }
    const file = LINTED_FILE.exec(line);
    if (file) linted = forward(file[1] as string);
    const known = TYPE_ERROR.exec(line) ?? BIOME_ERROR.exec(line);
    const linter = linted ? LINT_ERROR.exec(line) : null;
    if (known || linter) {
      const [where, what] = known ? [known[1], known[2]] : [linted, linter?.[1]];
      tests.push(`${forward(where as string)}: ${(what as string).replace(/\s+/g, " ")}`);
      continue;
    }
    const name = failedTest(line);
    if (name === null) {
      if (SAYS_WHY.test(line)) errors.add(plain(line));
      continue;
    }
    if (name) {
      tests.push(at ? `${name} (${at})` : name);
      tap = /^\s*not ok/.test(line) ? tests.length - 1 : -1;
    }
    at = null;
  }
  return { tests: tests.sort(), errors: [...errors].sort(), counts };
}

/** The failing test a line names; "" for a heading or a todo; null when it names none. */
function failedTest(line: string): string | null {
  for (const p of PATTERNS) {
    const m = p.exec(line);
    if (!m?.[1]) continue;
    if (/# (?:todo|skip)\b/i.test(m[1])) return "";
    const name = forward(m[1].replace(TIMING, "")).trim();
    return HEADINGS.test(name) ? "" : name;
  }
  return null;
}

/** A run of a check, and the folder it ran in (its paths are left out of the comparison). */
type Ran = Pick<CheckResultEvidence, "passed" | "output" | "failed"> & {
  roots?: readonly string[];
};

export interface RunsCompared {
  sameFailure: boolean;
  newFailures?: string[];
  otherWay?: true;
}

/**
 * What of a failed check is new since before the task: `sameFailure` when nothing is,
 * `newFailures` the tests that fail now and did not then, `otherWay` when it failed then too but
 * the same tests now say something else, or more fails than did. Two runs that ended
 * differently, that did not end by themselves, or whose tests never started are never the same.
 */
export function compareWithBefore(now: Ran, before: Ran): RunsCompared {
  if (now.passed || before.passed) return { sameFailure: false };
  const other = { sameFailure: false, otherWay: true } as const;
  const code = exitCode(now.output);
  if (code === null || code !== exitCode(before.output) || code === 126 || code === 127)
    return other;
  const [a, b] = [factsOf(now), factsOf(before)];
  if (!a || !b) return other;
  const fresh = more(a.tests, b.tests);
  if (fresh.length) {
    // Named twice, with its file and without: once is enough, the one that says where.
    const placed = fresh.filter((t) => !fresh.some((o) => o !== t && o.startsWith(`${t} (`)));
    return { sameFailure: false, newFailures: [...new Set(placed)] };
  }
  const said = new Set(b.errors);
  if (a.errors.some((e) => !said.has(e))) return other;
  if (Object.entries(a.counts).some(([word, n]) => n > (b.counts[word] ?? 0))) return other;
  // It named the tests that failed then, and names none now.
  if (!a.tests.length && b.tests.length) return other;
  // Neither names a test or says why: the outputs themselves are what there is to compare.
  if (!a.tests.length && !a.errors.length && a.whole !== b.whole) return other;
  return { sameFailure: true };
}

/**
 * One run that failed, against several runs of the same check on the project as it was before
 * the task (ADR 0132): `sameFailure` when every test that failed now failed in one of them, for a
 * reason one of them gave, and no more failed than did in one of them. A run that names no test
 * proves nothing.
 */
export function compareWithRuns(now: Ran, before: readonly Ran[]): RunsCompared {
  const failed = before.filter((r) => !r.passed);
  const alike = failed.filter((r) => exitCode(r.output) === exitCode(now.output));
  const facts = alike.flatMap((r) => factsOf(r) ?? []);
  const last = alike.at(-1);
  if (!last || !facts.length || !factsOf(now)?.tests.length)
    return failed.length ? { sameFailure: false, otherWay: true } : { sameFailure: false };
  const tests: string[] = [];
  for (const f of facts) tests.push(...more(f.tests, tests));
  const counts = countsLike(now, alike);
  const errors = [...new Set(facts.flatMap((f) => f.errors))];
  return compareWithBefore(now, { ...last, roots: [], failed: { tests, errors, counts } });
}

/**
 * How many failures the runs before the task allow a run that names these tests: as many as the
 * run most like it counted, with the tests named now in place of the ones it named. Never the
 * runs added up: then a failure no name stands for would pass as one of another run.
 */
function countsLike(now: Ran, before: readonly Ran[]): Record<string, number> {
  const here = failedTests(now);
  const runs = before.map((r) => {
    const there = failedTests(r);
    const [fresh, gone] = [more(here, there).length, more(there, here).length];
    const counts = Object.entries(factsOf(r)?.counts ?? {}).map(
      // One test may count twice (vitest counts its file too).
      ([word, n]) => [word, n - gone + fresh * Math.ceil(n / Math.max(1, there.length))] as const,
    );
    return { fresh, counts };
  });
  const least = Math.min(...runs.map((r) => r.fresh));
  const allowed: Record<string, number> = {};
  for (const r of runs)
    if (r.fresh === least)
      for (const [word, n] of r.counts) allowed[word] = Math.max(allowed[word] ?? 0, n);
  return allowed;
}

/**
 * What a failed run says went wrong, as one text: its tests, its reasons and how many failures it
 * counts, or all it printed.
 */
export function failureSays(r: Ran): string {
  const f = factsOf(r);
  if (!f) return "";
  return f.tests.length || f.errors.length
    ? [...f.tests, "", ...f.errors, JSON.stringify(f.counts)].join("\n")
    : f.whole;
}

/** The tests a failed run names, each once, without its folder's paths. */
export function failedTests(r: Ran): string[] {
  const tests = factsOf(r)?.tests ?? [];
  // Named twice, with its file and without: once is enough, the one that says where.
  return [
    ...new Set(
      tests.filter(
        (t) => !tests.some((o) => o !== t && (o.startsWith(`${t} (`) || o.endsWith(` > ${t}`))),
      ),
    ),
  ];
}

/** What `list` holds more often than `known` does, each as often as it is new. */
function more(list: readonly string[], known: readonly string[]): string[] {
  const left = new Map<string, number>();
  for (const t of known) left.set(t, (left.get(t) ?? 0) + 1);
  return list.filter((t) => {
    const n = left.get(t) ?? 0;
    left.set(t, n - 1);
    return n <= 0;
  });
}

/** A run's facts without its folder's paths; null when only the end of its output is left. */
function factsOf(r: Ran): (FailureFacts & { whole: string }) | null {
  const body = r.output.split("\n").slice(1).join("\n");
  const facts = r.failed ?? (body.startsWith("...") ? null : readFailure(body));
  if (!facts) return null;
  const without = withoutRoots(r.roots ?? []);
  return {
    tests: facts.tests.map(without),
    errors: facts.errors.map(without),
    counts: facts.counts,
    whole: without(plain(body)),
  };
}

function withoutRoots(roots: readonly string[]): (s: string) => string {
  const forms = roots
    .flatMap((root) => {
      const path = forward(root).replace(/\/+$/, "");
      const url = encodeURI(path);
      return [path, url, plain(path), plain(url)];
    })
    .filter((p) => p.length > 1)
    .sort((x, y) => y.length - x.length);
  return (s) => forms.reduce((t, p) => t.replaceAll(`${p}/`, "").replaceAll(p, "."), s);
}

/** The code a check's run ended with, from its evidence line; null when it did not end itself. */
function exitCode(output: string): number | null {
  const m = /-> exit (-?\d+)/.exec(output.split("\n", 1)[0] ?? "");
  return m ? Number(m[1]) : null;
}

/** A check that failed the same way before this task began: told, never held against it. */
export function failedBeforeToo(r: CheckResultEvidence): boolean {
  return !r.passed && r.before?.sameFailure === true;
}
