import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { SUBMIT_REVIEW_TOOL, type VerificationRecord } from "@forerunner/critic";
import { join, run } from "@forerunner/platform";
import { afterAll, describe, expect, it } from "vitest";
import { runMarkerCheck } from "../src/loop/critic.ts";
import type { MarkerCheck } from "../src/loop/project-checks.ts";
import type { ModelRequest } from "../src/provider/types.ts";
import { ProcessSandbox } from "../src/sandbox/process.ts";
import { closingReply, doneExecutor, loopWorld, submitReply } from "./loop-helpers.ts";

/**
 * U-104 part A (F24, the owner's real project of 10 Dec 2026): the reviewer accepted a kite
 * club's tests whose generator test rewrote kite/events.js and the nine .ics files while other
 * tests read them. About 1 run in 30 failed, and a wrong time planted in a committed file was
 * overwritten by the test run and never caught. The runtime noticed ("the test run changed ...
 * in the task's folder", five names and no count, events.js always the cut tenth), the critic
 * filed it as a note, and the review left the regenerated files in the folder, where the critic
 * then read the generator's output instead of the committed work.
 *
 * Here the checks run for real: the review's own path (`CriticLoop.reviewTask`), the real
 * process sandbox, the real `node --test` and `npm run`, on a folder that is a git repository
 * as a task's folder is.
 */
const folders: string[] = [];
afterAll(() => {
  for (const f of folders) rmSync(f, { recursive: true, force: true });
});

/** A task's folder with these files (a path with a space, as on Windows). */
function taskFolder(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), "fr check writes "));
  folders.push(root);
  for (const [path, content] of Object.entries(files)) {
    const abs = join(root, ...path.split("/"));
    mkdirSync(join(abs, ".."), { recursive: true });
    writeFileSync(abs, content);
  }
  return root;
}

/** Commits everything in the folder, as a task's folder holds the work (the identity named). */
async function commitAll(root: string): Promise<void> {
  const git = (...args: string[]) =>
    run(["git", "-c", "user.name=t", "-c", "user.email=t@example.test", ...args], { cwd: root });
  await git("init", "-q");
  await git("add", "-A");
  await git("commit", "-q", "-m", "the work");
}

/** The real process sandbox on the task's folder, one per review. */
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

const reviewCalls = (w: { provider: { calls: { request: ModelRequest }[] } }) =>
  w.provider.calls.filter((c) => c.request.tools?.some((t) => t.name === SUBMIT_REVIEW_TOOL));

/** The verification record the review row keeps for the person (the task drawer reads it). */
async function verificationOfTask(
  w: Awaited<ReturnType<typeof loopWorld>>,
  taskId: string,
): Promise<VerificationRecord | undefined> {
  const review = (await w.store.review.forTask(taskId))[0];
  const entry = (review?.evidence ?? []).find(
    (e) => typeof e === "object" && e !== null && !Array.isArray(e) && "verification" in e,
  ) as unknown as { verification: VerificationRecord } | undefined;
  return entry?.verification;
}

// --- The kite club's folder, as the real project had it -------------------------------------

const SEASON = [
  "2027-03-07 09:00 Lake day",
  "2027-04-04 10:00 Hill day",
  "2027-05-02 10:00 Beach day",
  "2027-06-06 21:00 Night flying",
  "2027-07-04 09:00 Lake day",
  "2027-08-01 10:00 Hill day",
  "2027-09-05 10:00 Beach day",
  "2027-10-03 19:00 Night flying",
  "2027-11-07 10:00 Lake day",
  "",
].join("\n");

/** The generator: events.js and one .ics file per club day, from season.txt. */
const BUILD_EVENTS = [
  'import { mkdirSync, readFileSync, writeFileSync } from "node:fs";',
  "const at = (p) => new URL(p, import.meta.url);",
  'const days = readFileSync(at("./season.txt"), "utf8").trim().split("\\n").map((line) => {',
  '  const [date, start, ...title] = line.split(" ");',
  '  return { date, start, title: title.join(" ") };',
  "});",
  // biome-ignore lint/suspicious/noTemplateCurlyInString: a program's source, as text.
  'writeFileSync(at("./events.js"), `export const events = ${JSON.stringify(days, null, 2)};\\n`);',
  'mkdirSync(at("./calendar/"), { recursive: true });',
  "for (const d of days) {",
  '  const slug = d.title.toLowerCase().replace(/[^a-z0-9]+/g, "-");',
  // biome-ignore lint/suspicious/noTemplateCurlyInString: a program's source, as text.
  '  const when = `${d.date.replaceAll("-", "")}T${d.start.replace(":", "")}00Z`;',
  // biome-ignore lint/suspicious/noTemplateCurlyInString: a program's source, as text.
  '  const ics = ["BEGIN:VCALENDAR", "BEGIN:VEVENT", `DTSTART:${when}`, `SUMMARY:${d.title}`, "END:VEVENT", "END:VCALENDAR", ""].join("\\r\\n");',
  // biome-ignore lint/suspicious/noTemplateCurlyInString: a program's source, as text.
  "  writeFileSync(at(`./calendar/${d.date}-${slug}.ics`), ics);",
  "}",
  "",
].join("\n");

/** The test that wrote into the project: it runs the generator in place, twice. */
const EVENTS_TEST = [
  'import test from "node:test";',
  'import assert from "node:assert/strict";',
  'import { execFileSync } from "node:child_process";',
  'import { readFileSync } from "node:fs";',
  'import { fileURLToPath } from "node:url";',
  "const at = (p) => new URL(p, import.meta.url);",
  'test("running the generator twice gives identical files", () => {',
  '  execFileSync(process.execPath, [fileURLToPath(at("./build-events.mjs"))]);',
  '  const first = readFileSync(at("./events.js"), "utf8");',
  '  execFileSync(process.execPath, [fileURLToPath(at("./build-events.mjs"))]);',
  '  assert.equal(readFileSync(at("./events.js"), "utf8"), first);',
  "});",
  "",
].join("\n");

/** A test that reads what the generator writes (waiting for a whole file, as the tester did). */
const SEASON_TEST = [
  'import test from "node:test";',
  'import assert from "node:assert/strict";',
  'import { readFileSync } from "node:fs";',
  'test("the season has nine club days", async () => {',
  '  let text = "";',
  '  for (let i = 0; i < 200 && !text.includes("];"); i++) {',
  '    text = readFileSync(new URL("./events.js", import.meta.url), "utf8");',
  '    if (!text.includes("];")) await new Promise((r) => setTimeout(r, 5));',
  "  }",
  '  assert.equal((text.match(/"date"/g) ?? []).length, 9);',
  "});",
  "",
].join("\n");

/** The planted wrong time: 10:00 for the first lake day, where season.txt says 09:00. */
const PLANTED = '"start": "10:00",\n    "title": "Lake day"';

/**
 * The kite folder as committed: the generator's own output, with a wrong time planted in
 * kite/events.js (the judges planted one in an .ics file; the test run overwrote it each time).
 */
async function kiteFolder(): Promise<string> {
  const root = taskFolder({
    "kite/season.txt": SEASON,
    "kite/build-events.mjs": BUILD_EVENTS,
    "kite/events-js.test.mjs": EVENTS_TEST,
    "kite/season.test.mjs": SEASON_TEST,
    "kite/index.html": "<title>Kite club</title><h1>Kite club 2027</h1>",
  });
  await run([process.execPath, join(root, "kite", "build-events.mjs")], { cwd: root });
  const eventsFile = join(root, "kite", "events.js");
  const generated = readFileSync(eventsFile, "utf8");
  const planted = generated.replace('"start": "09:00",\n    "title": "Lake day"', PLANTED);
  expect(planted).not.toBe(generated);
  writeFileSync(eventsFile, planted);
  await commitAll(root);
  return root;
}

const ICS_FILES = [
  "kite/calendar/2027-03-07-lake-day.ics",
  "kite/calendar/2027-04-04-hill-day.ics",
  "kite/calendar/2027-05-02-beach-day.ics",
  "kite/calendar/2027-06-06-night-flying.ics",
  "kite/calendar/2027-07-04-lake-day.ics",
  "kite/calendar/2027-08-01-hill-day.ics",
  "kite/calendar/2027-09-05-beach-day.ics",
  "kite/calendar/2027-10-03-night-flying.ics",
  "kite/calendar/2027-11-07-lake-day.ics",
];

const WROTE = 'The check "node --test" writes into the project\'s files';

describe("U-104 part A: a test run that writes into the project is a finding the code makes, and never changes the work", () => {
  it("the kite folder, reviewed for the task that added the generator test: not accepted, a medium finding that says to write to a temporary folder, every rewritten file named, and the planted wrong time still in the folder after the review", async () => {
    const root = await kiteFolder();
    const w = await loopWorld({
      diff: null,
      // The critic model would accept, as it did four times out of four on the real project.
      replies: [submitReply({ grade: 90 }, { times: Number.POSITIVE_INFINITY }), closingReply()],
      critic: { sandbox: processSandbox, hasCommand: async () => true },
    });
    const task = await w.addTask("Add tests for the events generator", {
      outcome: "kite/events-js.test.mjs tests kite/build-events.mjs with node:test",
      acceptance_criteria: ["`node --test` passes", "The tests change no source file"],
      specialist: "tester",
    });
    const r = await w.start(
      w.runner(doneExecutor(w, { worktree: root, changedFiles: ["kite/events-js.test.mjs"] })),
      { budgetCapUsdMicro: 1_000_000 },
    );
    // The check passed, and still the review does not accept.
    expect(r.reviews[0]).toMatchObject({ taskId: task.id, verdict: "revise" });
    expect((await w.store.task.mustGet(task.id)).status).not.toBe("done");
    const findings = await w.store.finding.list({ task_id: task.id } as never);
    const wrote = findings.find((f) => f.description === WROTE);
    expect(wrote, JSON.stringify(findings.map((f) => [f.severity, f.description]))).toBeDefined();
    expect(wrote?.severity).toBe("medium");
    expect(wrote?.required_action).toMatch(/temporary folder/);
    expect(wrote?.required_action).toMatch(/compare/);
    expect(wrote?.required_action).toContain("kite/events.js");
    // The review never changed the work: the committed (wrong) file is back, so the critic read
    // the committed work, not the generator's output.
    expect(readFileSync(join(root, "kite", "events.js"), "utf8")).toContain(PLANTED);
    const status = await run(["git", "status", "--porcelain"], { cwd: root });
    expect(status.stdout.trim()).toBe("");
    // The check's record keeps what the run wrote as a field of its own, every file in it.
    const v = await verificationOfTask(w, task.id);
    const check = v?.checks.find((c) => c.name === "node --test");
    expect(check?.passed).toBe(true);
    expect(check?.wrote).toEqual({
      changed: ["kite/events.js"],
      sameContent: ICS_FILES,
      created: [],
    });
    // The note in the check's output names events.js and counts the rest; it says whether the
    // content changed.
    expect(check?.output).toContain(
      "the test run changed the content of kite/events.js; put back as it was",
    );
    expect(check?.output).toContain("the test run rewrote 9 project files with the same content:");
    expect(check?.output).toMatch(/and 3 more$/m);
    // The critic was told in a section of its own, every file named, outside the trust line.
    const sent = JSON.stringify(reviewCalls(w)[0]?.request.messages);
    expect(sent).toContain("Files the checks wrote in the project");
    for (const f of ["kite/events.js", ...ICS_FILES]) expect(sent).toContain(f);
    await w.close();
  }, 120_000);

  it("the same folder, reviewed for a task that changed no test and none of those files: a low finding that says it is not this task's, the task is accepted, and the folder is as the work left it", async () => {
    const root = await kiteFolder();
    const w = await loopWorld({
      diff: null,
      replies: [submitReply({ grade: 90 }), closingReply()],
      critic: { sandbox: processSandbox, hasCommand: async () => true },
    });
    const task = await w.addTask("Link the season page from the home page", {
      outcome: "kite/index.html links to the season page",
      acceptance_criteria: ["The home page links to the season page"],
      specialist: "coder",
    });
    const r = await w.start(
      w.runner(doneExecutor(w, { worktree: root, changedFiles: ["kite/index.html"] })),
    );
    expect(r.reviews[0]).toMatchObject({ taskId: task.id, verdict: "accept" });
    expect((await w.store.task.mustGet(task.id)).status).toBe("done");
    const findings = await w.store.finding.list({ task_id: task.id } as never);
    const wrote = findings.find((f) => f.description.startsWith(WROTE));
    expect(wrote, JSON.stringify(findings.map((f) => [f.severity, f.description]))).toBeDefined();
    expect(wrote?.severity).toBe("low");
    expect(wrote?.description).toBe(`${WROTE} (not caused by this task)`);
    expect(readFileSync(join(root, "kite", "events.js"), "utf8")).toContain(PLANTED);
    expect((await run(["git", "status", "--porcelain"], { cwd: root })).stdout.trim()).toBe("");
    await w.close();
  }, 120_000);

  it("a later run whose checks write nothing resolves the finding; nothing else does", async () => {
    const root = await kiteFolder();
    const w = await loopWorld({
      diff: null,
      replies: [submitReply({ grade: 90 }, { times: Number.POSITIVE_INFINITY }), closingReply()],
      critic: { sandbox: processSandbox, hasCommand: async () => true },
    });
    const task = await w.addTask("Add tests for the events generator", {
      outcome: "kite/events-js.test.mjs tests kite/build-events.mjs with node:test",
      acceptance_criteria: ["`node --test` passes"],
      specialist: "tester",
    });
    let attempt = 0;
    const base = doneExecutor(w, { worktree: root, changedFiles: ["kite/events-js.test.mjs"] });
    const executor = {
      ...base,
      async execute(input: Parameters<typeof base.execute>[0]) {
        attempt += 1;
        if (attempt === 2) {
          // The specialist's second attempt: generate into a copy in a temporary folder.
          const tmpCopy = [
            'import test from "node:test";',
            'import assert from "node:assert/strict";',
            'import { execFileSync } from "node:child_process";',
            'import { cpSync, mkdtempSync, readFileSync } from "node:fs";',
            'import { tmpdir } from "node:os";',
            'import { fileURLToPath, pathToFileURL } from "node:url";',
            'test("the generator writes what is committed", () => {',
            // biome-ignore lint/suspicious/noTemplateCurlyInString: a program's source, as text.
            "  const copy = mkdtempSync(`${tmpdir()}/kite-`);",
            '  cpSync(fileURLToPath(new URL(".", import.meta.url)), copy, { recursive: true });',
            // biome-ignore lint/suspicious/noTemplateCurlyInString: a program's source, as text.
            "  execFileSync(process.execPath, [`${copy}/build-events.mjs`]);",
            // biome-ignore lint/suspicious/noTemplateCurlyInString: a program's source, as text.
            '  assert.ok(readFileSync(pathToFileURL(`${copy}/events.js`), "utf8").includes("Lake day"));',
            "});",
            "",
          ].join("\n");
          writeFileSync(join(root, "kite", "events-js.test.mjs"), tmpCopy);
          await run(
            [
              "git",
              "-c",
              "user.name=t",
              "-c",
              "user.email=t@example.test",
              "commit",
              "-qam",
              "tmp",
            ],
            { cwd: root },
          );
        }
        return base.execute(input);
      },
    };
    await w.start(w.runner(executor), { budgetCapUsdMicro: 3_000_000 });
    const findings = await w.store.finding.list({ task_id: task.id } as never);
    const first = findings.find((f) => f.description === WROTE && f.severity === "medium");
    expect(
      first,
      JSON.stringify(findings.map((f) => [f.severity, f.status, f.description])),
    ).toBeDefined();
    // The second review's own run wrote nothing: that, and only that, resolved it.
    expect(first?.status).toBe("resolved");
    expect((await w.store.task.mustGet(task.id)).status).toBe("done");
    await w.close();
  }, 180_000);

  it("a package.json test script that writes: a medium finding for the task that edited the file it rewrote; a build that rewrites a committed file is told, never blocking; a git-ignored file is left out; the work is put back", async () => {
    const root = taskFolder({
      "package.json": JSON.stringify({
        name: "garden",
        private: true,
        scripts: { build: "node build.js", test: "node gen.js" },
      }),
      ".gitignore": "out/\n",
      "data.json": '{ "version": 1 }\n',
      "dist/app.js": "export const app = 1;\n",
      // The build writes its committed output again, with the same bytes, and a cache git ignores.
      "build.js": [
        'const fs = require("fs");',
        'fs.writeFileSync("dist/app.js", "export const app = 1;\\n");',
        'fs.mkdirSync("out", { recursive: true });',
        'fs.writeFileSync("out/cache.txt", "cache");',
        "",
      ].join("\n"),
      // The test script regenerates data.json in place and leaves a report next to it.
      "gen.js": [
        'const fs = require("fs");',
        'fs.writeFileSync("data.json", \'{ "version": 2 }\\n\');',
        'fs.writeFileSync("report.txt", "1 passed\\n");',
        'console.log("ok 1 - data regenerated");',
        "",
      ].join("\n"),
    });
    await commitAll(root);
    const w = await loopWorld({
      diff: null,
      replies: [submitReply({ grade: 90 }, { times: Number.POSITIVE_INFINITY }), closingReply()],
      critic: { sandbox: processSandbox, hasCommand: async () => true },
    });
    const task = await w.addTask("Bump the data version", {
      outcome: "data.json says version 1 and gen.js regenerates it",
      acceptance_criteria: ["npm test passes"],
      specialist: "coder",
    });
    const r = await w.start(
      w.runner(doneExecutor(w, { worktree: root, changedFiles: ["data.json", "gen.js"] })),
      { budgetCapUsdMicro: 1_000_000 },
    );
    expect(r.reviews[0]).toMatchObject({ taskId: task.id, verdict: "revise" });
    const findings = (await w.store.finding.list({ task_id: task.id } as never)).map((f) => [
      f.severity,
      f.description,
    ]);
    expect(findings).toContainEqual([
      "medium",
      'The check "test" writes into the project\'s files',
    ]);
    expect(findings).toContainEqual([
      "low",
      'The check "build" writes into the project\'s files (not caused by this task)',
    ]);
    // The work is as committed: data.json put back, the new report removed, the ignored cache
    // left alone and never named.
    expect(readFileSync(join(root, "data.json"), "utf8")).toBe('{ "version": 1 }\n');
    expect(existsSync(join(root, "report.txt"))).toBe(false);
    expect(existsSync(join(root, "out", "cache.txt"))).toBe(true);
    const v = await verificationOfTask(w, task.id);
    expect(v?.checks.find((c) => c.name === "test")?.wrote).toEqual({
      changed: ["data.json"],
      sameContent: [],
      created: ["report.txt"],
    });
    expect(v?.checks.find((c) => c.name === "build")?.wrote).toEqual({
      changed: [],
      sameContent: ["dist/app.js"],
      created: [],
    });
    expect(JSON.stringify(v)).not.toContain("out/cache.txt");
    await w.close();
  }, 120_000);
});

describe("U-104 part A: the checks never delete a file the review did not see before", () => {
  /** A marker check whose run does what `act` does in the folder, then passes. */
  const marker: MarkerCheck = {
    name: "node --test",
    language: "JavaScript",
    candidates: [
      {
        name: "node --test",
        argv: ["node", "--test"],
        probe: ["node", "--version"],
        tool: "Node.js 18 or later",
      },
    ],
    missing: "Node.js 18 or later is not installed where the checks run",
  };
  const passing = (act: () => void) => async (argv: readonly string[]) => {
    if (argv[1] === "--test") act();
    return {
      code: 0,
      signal: null,
      stdout: "# pass 1",
      stderr: "",
      truncated: false,
      timedOut: false,
      durationMs: 5,
    };
  };

  it("a folder of 5001 files whose test deletes the first one: the file the review's look at the folder stopped before is still there afterwards", async () => {
    // The checks skeptic's case: the look at the folder stops at 5000 files; a check that
    // deletes an early file pulled the 5001st into the look after the run, which took it for a
    // file the run wrote and deleted it ("pre-existing z/f04999.txt still there: false").
    const files: Record<string, string> = {};
    for (let i = 0; i <= 5000; i++) files[`f${String(i).padStart(5, "0")}.txt`] = `file ${i}\n`;
    const root = taskFolder(files);
    const order = readdirSync(root).sort();
    expect(order).toHaveLength(5001);
    const before = new Set(order);
    const deleted = order[0] as string;
    const ran = await runMarkerCheck(
      marker,
      passing(() => unlinkSync(join(root, deleted))),
      root,
    );
    expect(ran).toMatchObject({ result: { passed: true } });
    const lost = [...before].filter((f) => f !== deleted && !existsSync(join(root, f)));
    expect(lost).toEqual([]);
    // The one the first look never reached, by name.
    expect(existsSync(join(root, order[5000] as string))).toBe(true);
    // The deleted one the look did see is put back; the note says the look stopped.
    expect(existsSync(join(root, deleted))).toBe(true);
    const output = "result" in ran ? ran.result.output : "";
    expect(output).toContain(`the test run deleted ${deleted}; put back as it was`);
    expect(output).toContain(
      "the review looked at the first 5000 files of the project only: new files the run wrote were not removed",
    );
  }, 60_000);

  it("a link of the work that pointed nowhere before the run and points at the run's output after it: the run's file is removed, the person's link never", async () => {
    // The first look met latest.txt but could not take it in (its target did not exist); the run
    // wrote the target, so the look after it found latest.txt as a file it had never seen.
    const root = taskFolder({ "plan.txt": "the plan\n" });
    symlinkSync(join("out", "latest.txt"), join(root, "latest.txt"));
    const ran = await runMarkerCheck(
      marker,
      passing(() => {
        mkdirSync(join(root, "out"), { recursive: true });
        writeFileSync(join(root, "out", "latest.txt"), "run output\n");
      }),
      root,
    );
    expect(readdirSync(root).sort()).toEqual(["latest.txt", "out", "plan.txt"]);
    expect(existsSync(join(root, "out", "latest.txt"))).toBe(false);
    const output = "result" in ran ? ran.result.output : "";
    expect(output).toContain("the test run wrote out/latest.txt; removed again");
    expect("result" in ran ? ran.result.wrote?.created : undefined).toEqual(["out/latest.txt"]);
  });

  it("a test that deletes a file of the work: the file is put back, and the note says so", async () => {
    const root = taskFolder({ "data/members.csv": "name\nAda\n", "a.test.js": "" });
    const ran = await runMarkerCheck(
      marker,
      passing(() => unlinkSync(join(root, "data", "members.csv"))),
      root,
    );
    expect(readFileSync(join(root, "data", "members.csv"), "utf8")).toBe("name\nAda\n");
    const output = "result" in ran ? ran.result.output : "";
    expect(output).toContain("the test run deleted data/members.csv; put back as it was");
    expect("result" in ran ? ran.result.wrote?.changed : undefined).toEqual(["data/members.csv"]);
  });
});
