import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  symlinkSync,
  utimesSync,
  watch,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { DEPS_BASE_REF, firstSnapshotRef } from "@forerunner/capabilities";
import { type CheckResultEvidence, SUBMIT_REVIEW_TOOL } from "@forerunner/critic";
import { join, run } from "@forerunner/platform";
import { describe, expect, it, vi } from "vitest";
import { verificationIn } from "../src/daemon/task-display.ts";
import { steadies } from "../src/loop/before-task.ts";
import { commitBeforeTask } from "../src/loop/project-checks.ts";
import { steadyResult } from "../src/loop/unsteady-check.ts";
import type { ModelRequest } from "../src/provider/types.ts";
import { ProcessSandbox } from "../src/sandbox/process.ts";
import { closingReply, doneExecutor, loopWorld, submitReply } from "./loop-helpers.ts";

/**
 * F74 and F87 (ADR 0130 item 7), the owner's repository: "Book swap shelf" was started in a
 * repository that still held the kite club's tests, which failed. The review sent the first task
 * back three times for them ("Check failed: node --test"), though its critic wrote that the work
 * met every criterion; in the end the coder rewrote the kite club's tests to get past it.
 *
 * Here the review runs for real (its own path, the real process sandbox, the real
 * `node --test`), on a git repository with the project before the task and the task's work on top.
 */

type Files = Record<string, string>;

const gitIn =
  (root: string) =>
  async (...args: string[]) =>
    (
      await run(["git", "-c", "user.name=t", "-c", "user.email=t@example.test", ...args], {
        cwd: root,
      })
    ).stdout.trim();

function write(root: string, files: Files): void {
  for (const [path, content] of Object.entries(files)) {
    const abs = join(root, ...path.split("/"));
    mkdirSync(join(abs, ".."), { recursive: true });
    writeFileSync(abs, content);
  }
}

/** The repository as it was on main, then each step of work as a commit on the task's branch. */
async function repository(main: Files, ...work: Files[]): Promise<string> {
  const root = mkdtempSync(join(tmpdir(), "fr failed before "));
  const git = gitIn(root);
  await git("init", "-q", "-b", "main");
  write(root, main);
  await git("add", "-A");
  await git("commit", "-q", "-m", "the project");
  await git("update-ref", "refs/remotes/origin/main", "HEAD");
  await git("symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/main");
  await git("checkout", "-q", "-b", "fr/work");
  for (const [i, files] of work.entries()) {
    write(root, files);
    await git("add", "-A");
    await git("commit", "-q", "-m", `work ${i + 1}`);
  }
  return root;
}

const processSandbox = {
  open: async (req: { worktree: string }) => ({
    sandbox: await ProcessSandbox.create({
      worktree: req.worktree,
      limits: { timeoutMs: 120_000 },
      network: { mode: "none" },
    }),
    engine: "process",
    warnings: [],
  }),
};

/** One review of the task "Add the swap list", whose work is in the folder. */
async function review(root: string, changedFiles: string[], asks: Record<string, unknown> = {}) {
  const w = await loopWorld({
    diff: null,
    replies: [submitReply({ grade: 90 }, { times: Number.POSITIVE_INFINITY }), closingReply()],
    critic: { sandbox: processSandbox, hasCommand: async () => true },
  });
  const task = await w.addTask("Add the swap list", {
    outcome: "swap/list.mjs adds a book to the list",
    acceptance_criteria: ["A book can be added to the list"],
    specialist: "coder",
    ...asks,
  } as never);
  const r = await w.start(w.runner(doneExecutor(w, { worktree: root, changedFiles })), {
    budgetCapUsdMicro: 1_000_000,
  });
  const findings = await w.store.finding.list({ task_id: task.id } as never);
  const rows = await w.store.review.forTask(task.id);
  const asked = w.provider.calls.filter((c: { request: ModelRequest }) =>
    c.request.tools?.some((t) => t.name === SUBMIT_REVIEW_TOOL),
  );
  const out = {
    verdict: r.reviews[0]?.verdict,
    status: (await w.store.task.mustGet(task.id)).status,
    findings: findings.map((f) => ({
      severity: f.severity,
      description: f.description,
      action: f.required_action,
    })),
    // What the drawer's "See what was checked" reads.
    checks: verificationIn(rows[0]?.evidence)?.checks ?? [],
    /** Of the first review, when it sent the work back. */
    checksAtFirst: verificationIn(rows.at(-1)?.evidence)?.checks ?? [],
    shown: JSON.stringify(asked[0]?.request.messages),
  };
  await w.close();
  return out;
}

const test = (name: string, body: string) =>
  `import test from "node:test";\nimport assert from "node:assert/strict";\n${body.includes("add(") ? 'import { add } from "./list.mjs";\n' : ""}test(${JSON.stringify(name)}, () => {\n  ${body}\n});\n`;

/** The kite club's folder, with a test that has failed since the season changed. */
const KITE: Files = {
  "kite/season.txt": "2027\n",
  "kite/season.test.mjs": test("the season is this year's", 'assert.equal("2027", "2026");'),
};
const SWAP: Files = {
  "swap/list.mjs": "export const add = (list, book) => [...list, book];\n",
  "swap/list.test.mjs": test("a book is added", 'assert.deepEqual(add([], "a"), ["a"]);'),
};
const SWAP_FILES = Object.keys(SWAP);
const NOT_OURS = " (not caused by this task)";

describe("a check that failed before the task began (F74, F87, ADR 0130)", {
  timeout: 180_000,
}, () => {
  it("the kite club's old failing test does not send the swap list back: the task is done, and the failure is told as one from before", async () => {
    const root = await repository(KITE, SWAP);
    // A temp folder of its own: another file's review may hold its copy in the shared one.
    const own = mkdtempSync(join(tmpdir(), "fr-before-own-"));
    for (const name of ["TMPDIR", "TMP", "TEMP"]) vi.stubEnv(name, own);
    const made = watch(own);
    const names = new Set<string | null>();
    made.on("change", (_, name) => names.add(String(name)));
    const r = await review(root, SWAP_FILES).finally(() => vi.unstubAllEnvs());
    made.close();
    expect(r.verdict, JSON.stringify(r.findings)).toBe("accept");
    expect(r.status).toBe("done");
    expect(r.findings).toEqual([
      {
        severity: "low",
        description: `Check failed: node --test${NOT_OURS}`,
        action:
          "Not this task's to fix: it failed the same way before this task began. Leave those tests as they are; a task of its own can repair them",
      },
    ]);
    // What the person reads of it, and the critic.
    const check = r.checks.find((c) => c.name === "node --test");
    expect(check).toMatchObject({ passed: false, failedBefore: true });
    expect(check?.output).toContain("it failed the same way before this task began");
    expect(r.shown).toContain("(failed the same way before this task)");
    // The folder holds the work alone, and the copy the check ran in is gone.
    expect(existsSync(join(root, ".forerunner-try"))).toBe(false);
    const copy = (f: string | null) => !!f?.startsWith("forerunner-before-");
    expect([...names].some(copy), "a copy was made in this folder").toBe(true);
    expect(readdirSync(own).filter(copy)).toEqual([]);
    expect(await gitIn(root)("status", "--porcelain")).toBe("");
  });

  it("a test the task itself breaks still sends it back, and only that one is asked for", async () => {
    const works: Files = {
      ...KITE,
      "kite/days.mjs": "export const days = 9;\n",
      "kite/days.test.mjs":
        'import test from "node:test";\nimport assert from "node:assert/strict";\nimport { days } from "./days.mjs";\ntest("nine days", () => {\n  assert.equal(days, 9);\n});\n',
    };
    const root = await repository(works, { ...SWAP, "kite/days.mjs": "export const days = 8;\n" });
    const r = await review(root, [...SWAP_FILES, "kite/days.mjs"]);
    expect(r.verdict).toBe("revise");
    expect(r.status).not.toBe("done");
    const failed = r.findings.find((f) => f.description === "Check failed: node --test");
    expect(failed?.severity).toBe("high");
    expect(failed?.action).toContain("nine days");
    expect(failed?.action).not.toContain("the season is this year's");
    expect(failed?.action).toContain("failed before this task: leave it as it is");
  });

  it("a test of the task's own that fails is the task's, whatever failed before", async () => {
    const root = await repository(KITE, {
      ...SWAP,
      "swap/list.mjs": "export const add = (list) => list;\n",
    });
    const r = await review(root, SWAP_FILES);
    expect(r.verdict).toBe("revise");
    expect(r.findings.find((f) => f.severity === "high")?.action).toContain("a book is added");
  });

  it("old tests that write into the project do not send back a task that adds a test of its own", async () => {
    const root = await repository(
      {
        "kite/events.js": "export const events = [];\n",
        "kite/events.test.mjs":
          'import test from "node:test";\nimport { writeFileSync } from "node:fs";\ntest("writes the events", () => {\n  writeFileSync(new URL("./events.js", import.meta.url), "export const events = [1];\\n");\n});\n',
      },
      SWAP,
    );
    const r = await review(root, SWAP_FILES);
    expect(r.verdict, JSON.stringify(r.findings)).toBe("accept");
    expect(r.status).toBe("done");
    expect(r.findings).toMatchObject([
      {
        severity: "low",
        description: `The check "node --test" writes into the project's files${NOT_OURS}`,
      },
    ]);
    expect(r.findings[0]?.action).toContain("wrote the same files before this task");
    expect(await gitIn(root)("status", "--porcelain")).toBe("");
  });

  it("a package.json test script is judged the same way", async () => {
    const root = await repository(
      { ...KITE, "package.json": '{ "name": "clubs", "scripts": { "test": "node --test" } }\n' },
      SWAP,
    );
    const r = await review(root, SWAP_FILES);
    expect(r.verdict, JSON.stringify(r.findings)).toBe("accept");
    expect(r.findings).toMatchObject([
      { severity: "low", description: `Check failed: test${NOT_OURS}` },
    ]);
  });

  it("what an earlier accepted task left failing is not the next task's: its work starts from both", async () => {
    const root = await repository({ "README.md": "# Clubs\n" }, KITE, SWAP);
    const git = gitIn(root);
    // Without the marker of what the branch builds on, the failure would be new since main.
    await git("update-ref", DEPS_BASE_REF, "HEAD~1");
    const r = await review(root, SWAP_FILES);
    expect(r.verdict, JSON.stringify(r.findings)).toBe("accept");
  });

  it("the project before the task: the first snapshot in a project's own folder, what the branch builds on, else where it left main", async () => {
    const root = await repository({ "a.txt": "1\n" }, { "a.txt": "2\n" }, { "a.txt": "3\n" });
    const git = gitIn(root);
    const at = (rev: string) => git("rev-parse", rev);
    const before = () => commitBeforeTask(root, "task-1", run);
    expect(await before()).toBe(await at("HEAD~2"));
    await git("update-ref", DEPS_BASE_REF, "HEAD~1");
    expect(await before()).toBe(await at("HEAD~1"));
    await git("update-ref", firstSnapshotRef("task-1"), "HEAD");
    expect(await before()).toBe(await at("HEAD"));
    // A folder that is no repository: nobody can tell, and the check counts as it always did.
    expect(await commitBeforeTask(mkdtempSync(join(tmpdir(), "fr plain ")), "task-1", run)).toBe(
      null,
    );
  });
});

/** A test file that reads what the project's own code gives. */
const testOf = (name: string, body: string, from: string) =>
  `import test from "node:test";\nimport assert from "node:assert/strict";\n${from}\ntest(${JSON.stringify(name)}, () => {\n  ${body}\n});\n`;

/**
 * The code review of 2026-12-23: each of these is a test that passed before the task and that the
 * task broke, and each was let through as one that "failed the same way before this task began".
 */
/**
 * ADR 0132, the installed app of 2026-12-23: two of the kite club's old tests disturb each other
 * now and then, so `node --test` failed in one run of three. A script that met its brief went
 * back three times for it and cost $1.43 instead of $0.18.
 */
describe("a check that fails only now and then", { timeout: 180_000 }, () => {
  /** A test that fails on these of its runs, counted from the first, as a race may. */
  const failsOn = (name: string, when: string) => {
    const runs = join(mkdtempSync(join(tmpdir(), "fr now and then ")), "runs");
    return `import test from "node:test";\nimport assert from "node:assert/strict";\nimport { appendFileSync, existsSync, readFileSync } from "node:fs";\ntest(${JSON.stringify(name)}, () => {\n  const run = existsSync(${JSON.stringify(runs)}) ? readFileSync(${JSON.stringify(runs)}, "utf8").length + 1 : 1;\n  appendFileSync(${JSON.stringify(runs)}, "x");\n  assert.ok(!(${when}), "the calendar was being written");\n});\n`;
  };
  const CALENDAR = "the calendar has every club day";
  const everySecond = () => failsOn(CALENDAR, "run % 2 === 1");
  const failed = (r: Awaited<ReturnType<typeof review>>) =>
    r.findings.find((f) => f.description === "Check failed: node --test");

  it("the same way on the project as it was before the task: the work is accepted, and the critic and the person read which test it was", async () => {
    const root = await repository({ "kite/calendar.test.mjs": everySecond() }, SWAP);
    const r = await review(root, SWAP_FILES);
    expect(r, JSON.stringify(r.findings)).toMatchObject({ verdict: "accept", status: "done" });
    expect(r.findings).toEqual([
      {
        severity: "low",
        description: `Check failed: node --test${NOT_OURS}`,
        action: `Not this task's to fix: ${CALENDAR} (kite/calendar.test.mjs) fails now and then, before this task too. Leave it as it is; a task of its own can make it steady`,
      },
    ]);
    const check = r.checks.find((c) => c.name === "node --test");
    expect(check).toMatchObject({ passed: true, unsteady: true });
    // What the failed run said is there to judge.
    expect(check?.output).toContain("the calendar was being written");
    expect(r.shown).toContain("the same tests fail now and then without this task's work too");
  });

  it("on an old test, but only since the task: it goes back (the review of the first version of this)", async () => {
    const root = await repository(
      {
        "kite/calendar.mjs": "export const days = () => 9;\n",
        "kite/calendar.test.mjs": testOf(
          CALENDAR,
          "assert.equal(days(), 9);",
          'import { days } from "./calendar.mjs";',
        ),
      },
      {
        ...SWAP,
        "kite/calendar.mjs": failsOn("", "").replace(
          /test\([\s\S]*$/,
          (body) =>
            `export const days = () => {\n${body.split("\n").slice(1, 3).join("\n")}\n  return run % 2 === 1 ? 8 : 9;\n};\n`,
        ),
      },
    );
    const r = await review(root, [...SWAP_FILES, "kite/calendar.mjs"]);
    expect(r.verdict, JSON.stringify(r.findings)).toBe("revise");
    expect(failed(r)?.severity).toBe("high");
    expect(failed(r)?.action).toContain("pass every time");
    expect(r.checks[0]?.output).toContain("before this task did not fail this way");
  });

  it("beside an old test that always fails: the work is accepted, whichever of the two a run shows", async () => {
    const root = await repository(
      { ...KITE, "kite/calendar.test.mjs": failsOn(CALENDAR, "run % 3 === 2") },
      SWAP,
    );
    const r = await review(root, SWAP_FILES);
    expect(r.verdict, JSON.stringify(r.findings)).toBe("accept");
    expect(r.checks[0]).toMatchObject({ passed: false, failedBefore: true });
  });

  it.each([
    ["then passes", "run === 1 || run >= 4", {}],
    ["beside one that always fails", "run !== 2", KITE],
  ])(
    "on old tests in one run and on the task's own in another, and %s: the own one is not lost",
    async (_how, when, old) => {
      const root = await repository(
        { ...old, "kite/calendar.test.mjs": failsOn(CALENDAR, when) },
        { ...SWAP, "swap/list.test.mjs": failsOn("a book is added", "run === 2") },
      );
      const r = await review(root, SWAP_FILES);
      expect(r.verdict, JSON.stringify(r.findings)).toBe("revise");
      expect(failed(r)?.severity).toBe("high");
      expect(failed(r)?.action).toContain("a book is added (swap/list.test.mjs)");
      expect(failed(r)?.action).not.toContain(CALENDAR);
      // Both failures are there for the critic to read.
      const said = r.checksAtFirst[0]?.output;
      expect(said).toContain("other runs of the same files failed on:");
      expect(said).toContain("new since before this task: a book is added");
    },
  );

  it("on a test of the task's own: it goes back, asked to make it pass every time", async () => {
    const root = await repository(
      { "kite/season.txt": "2027\n" },
      { ...SWAP, "swap/list.test.mjs": failsOn("a book is added", "run % 2 === 1") },
    );
    const r = await review(root, SWAP_FILES);
    expect(r.verdict).toBe("revise");
    expect(failed(r)?.severity).toBe("high");
    expect(failed(r)?.action).toContain("pass every time");
  });

  it.each([
    ["Make the flaky calendar test steady", "the calendar is in order"],
    ["The calendar test", "The calendar test is reliable"],
    ["Kalendertest", "Der Kalendertest läuft zuverlässig"],
    ["Repair the suite", "node --test sometimes fails; it should not"],
  ])(
    "on the very test the task is there to make steady: it goes back (%s)",
    async (title, outcome) => {
      const root = await repository({ "kite/calendar.test.mjs": everySecond() }, SWAP);
      const r = await review(root, SWAP_FILES, { title, outcome });
      expect(r.verdict, JSON.stringify(r.findings)).toBe("revise");
    },
  );
});

/** The rule itself, where a run is only its answer. */
describe("which run of an unsteady check counts (ADR 0132)", () => {
  const runs = (...passes: boolean[]) => {
    const list = passes.map(
      (passed, i): CheckResultEvidence => ({
        name: "node --test",
        passed,
        required: true,
        output: `node --test -> exit ${passed ? 0 : 1} in 100 ms\nrun ${i + 1}`,
      }),
    );
    const first = list.shift() as CheckResultEvidence;
    return { first, again: async () => list.shift() ?? null, left: () => list.length };
  };
  const inCopy = async () => null;
  const sameBefore = {
    failsNowAndThen: async () => ({
      same: true,
      tests: ["the calendar"],
      runs: 1,
      before: { sameFailure: true },
    }),
  };

  it("one that passes runs once, and one that failed is settled by the first pass after it", async () => {
    const steady = runs(true, false);
    expect((await steadyResult(steady.first, steady.again, { inCopy })).passed).toBe(true);
    expect(steady.left()).toBe(1);
    const once = runs(false, true, false);
    const r = await steadyResult(once.first, once.again, { before: sameBefore, inCopy });
    expect(r).toMatchObject({ passed: true, unsteady: { tests: ["the calendar"] } });
    expect(once.left()).toBe(1);
    const always = runs(false, false, false);
    const f = await steadyResult(always.first, always.again, { before: sameBefore, inCopy });
    expect(f.passed).toBe(false);
    expect(f.comesAndGoes).toBeUndefined();
  });

  it("one that came and went in an earlier review has to pass three times in a row", async () => {
    const lucky = runs(true, true, false);
    const r = await steadyResult(lucky.first, lucky.again, { inCopy, cameAndWent: true });
    expect(r).toMatchObject({ passed: false, comesAndGoes: true });
    const steady = runs(true, true, true);
    const s = await steadyResult(steady.first, steady.again, { inCopy, cameAndWent: true });
    expect(s.passed).toBe(true);
    expect(s.output).not.toContain("came and went");
    expect(steady.left()).toBe(0);
    // Not to be had here: the critic reads that nobody saw it pass three times.
    const once = runs(true);
    const o = await steadyResult(once.first, once.again, { inCopy, cameAndWent: true });
    expect(o.passed).toBe(true);
    expect(o.output).toContain("could not be run three times here");
  });

  it("without the project as it was, the failure stands", async () => {
    const one = runs(false, true);
    expect(await steadyResult(one.first, one.again, { inCopy })).toMatchObject({
      passed: false,
      comesAndGoes: true,
    });
  });

  it("reads what the task is there for by the clause, not by a word anywhere", () => {
    const task = (title: string, outcome = "", ...criteria: string[]) => ({
      title,
      outcome,
      acceptance_criteria: criteria,
    });
    expect(steadies(task("The kite club", "", "The calendar test passes each time"))).toBe(true);
    expect(steadies(task("Add the swap list", "The header is always visible. Tests pass"))).toBe(
      false,
    );
    expect(steadies(task("Show the latest books in a stable order"))).toBe(false);
  });

  it.each([
    "The calendar test fails from time to time",
    "The calendar tests stop failing now and again",
    "The calendar test fails one time in three",
    "The calendar test passes ten times in a row",
    "Kalendertest schlägt gelegentlich fehl",
    "Kalendertest stabilisieren",
    "Remove the race condition in the calendar test",
    "The build always succeeds",
  ])("is there to steady a check: %s", (title) => {
    expect(steadies({ title, outcome: "", acceptance_criteria: [] })).toBe(true);
  });

  it.each([
    "Add a random book picker with tests",
    "The search always returns a list, with a test",
    "npm test passes and the hours are always shown",
    "The race results page has a test",
    "The site always builds",
    "All checks pass and the order is stable",
  ])("is there for something else: %s", (title) => {
    expect(steadies({ title, outcome: "", acceptance_criteria: [] })).toBe(false);
    expect(steadies({ title: "A page", outcome: "", acceptance_criteria: [title] })).toBe(false);
  });
});

describe("a test the task broke is never one that failed before", { timeout: 180_000 }, () => {
  /** The work's one file, committed on top of what `repository` made. */
  const work = async (root: string, files: Files) => {
    write(root, files);
    await gitIn(root)("add", "-A");
    await gitIn(root)("commit", "-q", "-m", "the work");
  };
  const passes = async (root: string) =>
    (await run([process.execPath, "--test"], { cwd: root, allowFailure: true })).code === 0;
  const held = (r: Awaited<ReturnType<typeof review>>) => {
    expect(r.verdict, JSON.stringify(r.findings)).toBe("revise");
    expect(r.findings.map((f) => f.severity)).toContain("high");
  };

  it("in a workspace, whose packages are linked from node_modules", async () => {
    const root = await repository({
      ".gitignore": "node_modules/\n",
      "package.json":
        '{ "name": "shop", "private": true, "type": "module", "workspaces": ["packages/*"] }\n',
      "packages/core/package.json":
        '{ "name": "@shop/core", "type": "module", "main": "index.mjs" }\n',
      "packages/core/index.mjs": "export const price = (n) => n * 2;\n",
      "packages/app/price.test.mjs": testOf(
        "the price is doubled",
        "assert.equal(price(2), 4);",
        'import { price } from "@shop/core";',
      ),
    });
    mkdirSync(join(root, "node_modules", "@shop"), { recursive: true });
    symlinkSync(
      join(root, "packages", "core"),
      join(root, "node_modules", "@shop", "core"),
      "junction",
    );
    expect(await passes(root)).toBe(true);
    await work(root, { "packages/core/index.mjs": "export const price = (n) => n * 3;\n" });
    const r = await review(root, ["packages/core/index.mjs"]);
    held(r);
    // The copy had the package as it was: the check passed there.
    expect(r.checks[0]?.output).not.toContain("failed before this task");
  });

  it("and reads a file git ignores", async () => {
    const shop = (by: string) =>
      `import { readFileSync } from "node:fs";\nexport const price = (n) => n * ${by}JSON.parse(readFileSync(new URL("./settings.local.json", import.meta.url), "utf8")).rate;\n`;
    const root = await repository({
      ".gitignore": "settings.local.json\n",
      "shop.mjs": shop(""),
      "shop.test.mjs": testOf(
        "the price follows the rate",
        "assert.equal(price(2), 4);",
        'import { price } from "./shop.mjs";',
      ),
    });
    write(root, { "settings.local.json": '{"rate":2}' });
    expect(await passes(root)).toBe(true);
    await work(root, { "shop.mjs": shop("3 * ") });
    // Made since the project's commit: the copy leaves it out, so the test says something else.
    held(await review(root, ["shop.mjs"]));
    // Older than it: the copy has it, and the test passed there.
    utimesSync(join(root, "settings.local.json"), new Date(1e12), new Date(1e12));
    const r = await review(root, ["shop.mjs"]);
    held(r);
    expect(r.checks[0]?.output).not.toContain("failed before this task");
  });

  it("and asks git where the project is", async () => {
    const root = await repository(
      {
        "package.json": '{ "name": "clubs", "scripts": { "test": "node check.mjs" } }\n',
        // In node, not in the shell: npm's shell on Windows knows no "$(git ...)".
        "check.mjs":
          'import { execFileSync, spawnSync } from "node:child_process";\nconst cwd = execFileSync("git", ["rev-parse", "--show-toplevel"]).toString().trim();\nprocess.exit(spawnSync(process.execPath, ["--test"], { cwd, stdio: "inherit" }).status ?? 1);\n',
        "a.mjs": "export const a = 1;\n",
        "a.test.mjs": testOf("a is one", "assert.equal(a, 1);", 'import { a } from "./a.mjs";'),
      },
      { "a.mjs": "export const a = 2;\n" },
    );
    held(await review(root, ["a.mjs"]));
  });

  it("and has the name of an old failing one in another file", async () => {
    const root = await repository(
      {
        "old.test.mjs": test("renders", "assert.equal(1, 2);"),
        "a.mjs": "export const a = 1;\n",
        "a.test.mjs": testOf("renders", "assert.equal(a, 1);", 'import { a } from "./a.mjs";'),
      },
      { "a.mjs": "export const a = 2;\n" },
    );
    const r = await review(root, ["a.mjs"]);
    held(r);
    const action = r.findings.find((f) => f.severity === "high")?.action;
    expect(action).toContain("renders (a.test.mjs)");
    expect(action).not.toContain("old.test.mjs");
  });

  it("and stands before a long middle of the output", async () => {
    const root = await repository(
      {
        "a.mjs": "export const a = 1;\n",
        "a.test.mjs": testOf("a is one", "assert.equal(a, 1);", 'import { a } from "./a.mjs";'),
        "m.test.mjs":
          'import test from "node:test";\nfor (let i = 0; i < 1500; i++) test("number " + i + " of the long middle file of this project, which passes as it always did", () => {});\n',
        "z.test.mjs": test("the old season", "assert.equal(1, 2);"),
      },
      { "a.mjs": "export const a = 2;\n" },
    );
    held(await review(root, ["a.mjs"]));
  });

  it("and it was failing before, but for another reason", async () => {
    const root = await repository(
      {
        "a.mjs": "export const a = 1;\n",
        "a.test.mjs": testOf(
          "a is a word",
          'assert.equal(typeof a, "string");',
          'import { a } from "./a.mjs";',
        ),
      },
      { "a.mjs": "export const a = undefined;\n" },
    );
    const r = await review(root, ["a.mjs"]);
    held(r);
    expect(r.checks[0]?.output).toContain("it failed before this task too, but in another way");
  });

  it("and a dependency it rests on was changed by the task", async () => {
    const pkg = (v: string) =>
      `{ "name": "shop", "type": "module", "scripts": { "test": "node --test" }, "dependencies": { "rates": "${v}" } }\n`;
    const root = await repository(
      {
        ".gitignore": "node_modules/\n",
        "package.json": pkg("1.0.0"),
        "a.test.mjs": testOf(
          "the rate is one",
          "assert.equal(rate, 1);",
          'import { rate } from "rates";',
        ),
      },
      { "package.json": pkg("2.0.0") },
    );
    // Installed as the task left it: the copy cannot have the version of before.
    write(root, {
      "node_modules/rates/package.json":
        '{ "name": "rates", "version": "2.0.0", "type": "module", "main": "i.mjs" }',
      "node_modules/rates/i.mjs": "export const rate = 2;\n",
    });
    held(await review(root, ["package.json"]));
  });
});

describe("what the run before the task leaves alone", { timeout: 180_000 }, () => {
  it("a check that finds the folder through git writes into the copy, not into the work", async () => {
    const root = await repository(
      {
        "package.json":
          '{ "name": "clubs", "scripts": { "test": "cd \\"$(git rev-parse --show-toplevel)\\" && node gen.mjs && node --test" } }\n',
        "gen.mjs":
          'import { writeFileSync } from "node:fs";\nwriteFileSync("report.txt", String(Date.now()));\n',
        "report.txt": "none\n",
        "old.test.mjs": test("old", "assert.equal(1, 2);"),
      },
      SWAP,
    );
    await review(root, SWAP_FILES);
    expect(await gitIn(root)("status", "--porcelain")).toBe("");
    expect(readFileSync(join(root, "report.txt"), "utf8")).toBe("none\n");
  });

  it("installed packages and the project's own links are there for the old test: it is told as one from before", async () => {
    const root = await repository(
      {
        ".gitignore": "node_modules/\n",
        "package.json":
          '{ "name": "clubs", "type": "module", "scripts": { "test": "node --test" }, "dependencies": { "wind": "1.0.0" } }\n',
        "kite/season.test.mjs": testOf(
          "the season is this year's",
          "assert.equal(season, 1);",
          'import { season } from "wind";',
        ),
      },
      {
        ...SWAP,
        "package.json":
          '{ "name": "clubs", "type": "module", "scripts": { "test": "node --test" }, "dependencies": { "wind": "1.0.0", "swaps": "1.0.0" } }\n',
      },
    );
    write(root, {
      "node_modules/wind/package.json":
        '{ "name": "wind", "version": "1.0.0", "type": "module", "main": "i.mjs" }',
      "node_modules/wind/i.mjs": "export const season = 2;\n",
    });
    const r = await review(root, SWAP_FILES);
    expect(r.verdict, JSON.stringify(r.findings)).toBe("accept");
    expect(r.checks[0]).toMatchObject({ passed: false, failedBefore: true });
  });
});

describe("a task that is there to repair the check", { timeout: 180_000 }, () => {
  it.each([
    [
      "by its title",
      { title: "Repair the kite club's tests", outcome: "The kite club is in order" },
    ],
    ["by its outcome", { title: "The kite club", outcome: "Fixes the failing season test" }],
    [
      "by the test's file in what must hold",
      { title: "The kite club", acceptance_criteria: ["kite/season.test.mjs passes"] },
    ],
    ["in German", { title: "Kite-Tests reparieren", outcome: "Die Saison stimmt" }],
    ["by asking that it passes", { title: "Make the season test pass", outcome: "All in order" }],
  ])("is not excused by the check having failed before: %s", async (_how, asks) => {
    const root = await repository(KITE, { "kite/days.mjs": "export const days = 9;\n" });
    const r = await review(root, ["kite/days.mjs"], asks);
    expect(r.verdict, JSON.stringify(r.findings)).toBe("revise");
    expect(r.findings.find((f) => f.severity === "high")?.description).toBe(
      "Check failed: node --test",
    );
  });

  it("a repair of something else that adds a test is excused", async () => {
    const root = await repository(KITE, SWAP);
    const r = await review(root, SWAP_FILES, {
      title: "Fix the swap list and add a test for it",
      outcome: "Fixed: a book lands on the list",
    });
    expect(r.verdict, JSON.stringify(r.findings)).toBe("accept");
  });
});
