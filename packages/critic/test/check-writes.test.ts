import { describe, expect, it } from "vitest";
import {
  checkWritesFindings,
  folderWritesFiles,
  folderWritesLines,
  folderWritesSummary,
  isTestFile,
  namedFiles,
} from "../src/check-writes.ts";
import { verificationOf } from "../src/critic.ts";
import {
  CHECKS_TRUST_LINE,
  EVIDENCE_SECTIONS,
  renderEvidence,
  WRITES_LINE,
} from "../src/evidence.ts";
import { measuredFindingOf, NOT_CAUSED_BY_TASK, resolvedByRerun } from "../src/measured.ts";
import type { FolderWrites, VerificationRecord } from "../src/types.ts";
import { baseEvidence, CRITIC_PROMPT } from "./helpers.ts";

/**
 * U-104 part A (F24): the code's own finding for a check whose run wrote into the project's
 * files, the words it is told in, and how a later run resolves it. The kite club's real run:
 * the generator's test rewrote kite/events.js (content changed) and nine calendar files (the
 * same bytes); the old note named five and events.js was always the cut tenth.
 */
const ICS = [
  "2027-03-07-lake-day",
  "2027-04-04-hill-day",
  "2027-05-02-beach-day",
  "2027-06-06-night-flying",
  "2027-07-04-lake-day",
  "2027-08-01-hill-day",
  "2027-09-05-beach-day",
  "2027-10-03-night-flying",
  "2027-11-07-lake-day",
].map((d) => `kite/calendar/${d}.ics`);
const KITE: FolderWrites = { changed: ["kite/events.js"], sameContent: ICS, created: [] };
const WROTE = 'The check "node --test" writes into the project\'s files';

describe("U-104: the files a check wrote, named or counted, never silently cut", () => {
  it("ten files: one per folder first, so events.js beside the nine calendar files is named; the rest counted", () => {
    const all = [...ICS, "kite/events.js"];
    const words = namedFiles(all);
    expect(words).toContain("kite/events.js");
    expect(words).toMatch(/ and 4 more$/);
    expect(namedFiles(["b.txt", "a.txt"])).toBe("a.txt, b.txt");
  });

  it("the note says whether the content changed, what became of each file, and counts them", () => {
    expect(folderWritesLines(KITE)).toEqual([
      "the test run changed the content of kite/events.js; put back as it was",
      `the test run rewrote 9 project files with the same content: ${namedFiles(ICS)}`,
    ]);
    expect(
      folderWritesLines(
        {
          changed: ["a.json", "data/members.csv", "big.bin"],
          sameContent: [],
          created: ["out.txt", "dist/app.js"],
          deleted: ["data/members.csv"],
          notPutBack: ["big.bin"],
          leftInPlace: ["dist/app.js"],
        },
        'running "build"',
      ),
    ).toEqual([
      'running "build" changed the content of a.json; put back as it was',
      'running "build" changed the content of big.bin; it could not be put back',
      'running "build" deleted data/members.csv; put back as it was',
      'running "build" wrote out.txt; removed again',
      'running "build" wrote dist/app.js; left in place',
    ]);
  });

  it("the drawer's sentence and list: every file with what became of it, the changed ones first", () => {
    expect(folderWritesSummary(KITE)).toBe(
      "This check wrote 10 files in the project while it ran: 1 changed and put back as it was; 9 rewritten with the same content.",
    );
    const files = folderWritesFiles(KITE);
    expect(files).toHaveLength(10);
    expect(files[0]).toEqual({
      path: "kite/events.js",
      what: "content changed, put back as it was",
    });
    expect(files[1]).toEqual({ path: ICS[0], what: "rewritten with the same content" });
  });

  it("a test file by its path", () => {
    for (const f of [
      "kite/events-js.test.mjs",
      "src/clamp.test.ts",
      "tests/test_wc.py",
      "pkg/wc_test.go",
      "test/a.js",
      "__tests__/b.tsx",
    ])
      expect(isTestFile(f), f).toBe(true);
    for (const f of ["kite/events.js", "src/testing.ts", "gen.js", "data.json"])
      expect(isTestFile(f), f).toBe(false);
  });
});

describe("U-104: the finding is the code's, by what the task's change touched", () => {
  const check = (name: string, wrote: FolderWrites) => ({
    name,
    passed: true,
    output: "ok",
    wrote,
  });

  it("tests that write, and the task added or edited a test: medium, the action says to write to a temporary folder and compare, every file counted", () => {
    const [f] = checkWritesFindings({
      checkResults: [check("node --test", KITE)],
      changedFiles: ["kite/events-js.test.mjs"],
    });
    expect(f).toMatchObject({ severity: "medium", description: WROTE });
    expect(f?.requiredAction).toContain("temporary folder");
    expect(f?.requiredAction).toContain("compare it with the committed file");
    expect(f?.requiredAction).toContain("This run wrote 10 project files:");
    expect(f?.requiredAction).toContain("kite/events.js");
    expect(measuredFindingOf(f?.description ?? "")).toEqual({ kind: "wrote", name: "node --test" });
  });

  it("the task edited one of the files the run wrote (no test): medium too", () => {
    const [f] = checkWritesFindings({
      checkResults: [check("test", { changed: ["data.json"], sameContent: [], created: [] })],
      changedFiles: ["data.json", "gen.js"],
    });
    expect(f?.severity).toBe("medium");
  });

  it("the task changed no test and none of the files: low, worded as not caused by this task, a note the verdict decides", () => {
    const [f] = checkWritesFindings({
      checkResults: [check("node --test", KITE)],
      changedFiles: ["kite/index.html"],
    });
    expect(f).toMatchObject({ severity: "low", description: `${WROTE}${NOT_CAUSED_BY_TASK}` });
    expect(f?.requiredAction).toMatch(/^Not this task's to fix: it changed no test/);
    expect(measuredFindingOf(f?.description ?? "")).toBeNull();
  });

  it("a build, lint or typecheck script: told, never blocking, even when the task touched what it wrote", () => {
    const wrote = { changed: [], sameContent: ["dist/app.js"], created: [] };
    const [touched] = checkWritesFindings({
      checkResults: [check("build", wrote)],
      changedFiles: ["dist/app.js", "src/app.test.js"],
    });
    expect(touched).toMatchObject({
      severity: "low",
      description: 'The check "build" writes into the project\'s files (a build or lint step)',
    });
    expect(measuredFindingOf(touched?.description ?? "")).toBeNull();
    const [other] = checkWritesFindings({
      checkResults: [check("lint", wrote)],
      changedFiles: ["src/app.test.js"],
    });
    expect(other).toMatchObject({
      severity: "low",
      description: `The check "lint" writes into the project's files${NOT_CAUSED_BY_TASK}`,
    });
  });

  it("a check that wrote nothing has no finding", () => {
    expect(
      checkWritesFindings({
        checkResults: [
          check("test", { changed: [], sameContent: [], created: [] }),
          { name: "x", passed: true, output: "" },
        ],
        changedFiles: ["a.test.js"],
      }),
    ).toEqual([]);
  });
});

describe("U-104: only a run that writes nothing resolves the finding", () => {
  const record = (checks: VerificationRecord["checks"]): VerificationRecord => ({
    checks,
    tried: [],
    notChecked: [],
  });
  const run = (wrote?: FolderWrites) => ({
    name: "node --test",
    passed: true,
    required: true,
    output: "ok",
    ...(wrote ? { wrote } : {}),
  });

  it("resolved by a run of the check that wrote nothing; not by one that wrote again, nor by a review that did not run it", () => {
    expect(resolvedByRerun(WROTE, record([run()]))).toBe(true);
    expect(resolvedByRerun(WROTE, record([run(KITE)]))).toBe(false);
    expect(resolvedByRerun(WROTE, record([]))).toBe(false);
    expect(resolvedByRerun(WROTE, undefined)).toBe(false);
    // The low forms are notes: the verdict decides them as before.
    expect(resolvedByRerun(`${WROTE}${NOT_CAUSED_BY_TASK}`, record([run(KITE)]))).toBeNull();
  });

  it("the record keeps the files whole, apart from the output it cuts at 2000 characters", () => {
    const many: FolderWrites = {
      changed: Array.from({ length: 300 }, (_, i) => `gen/file-${String(i).padStart(3, "0")}.json`),
      sameContent: [],
      created: [],
    };
    const v = verificationOf(
      baseEvidence({
        checkResults: [
          { name: "node --test", passed: true, output: "x".repeat(5000), wrote: many },
          { name: "lint", passed: true, output: "clean" },
        ],
      }),
    );
    expect(v.checks[0]?.output.length).toBeLessThanOrEqual(2000);
    expect(v.checks[0]?.wrote?.changed).toHaveLength(300);
    expect(v.checks[1]).not.toHaveProperty("wrote");
  });

  it("a long output is cut in its middle: which check it was, the runner's count and what Forerunner adds at the end stay (Windows CI, 2026-12-23)", () => {
    const at =
      "location: 'C:\\\\Users\\\\ada\\\\Documents\\\\Bookshop\\\\swap\\\\list.test.mjs:4:1'\n";
    const said = `new since before this task: a book is added\nother runs of the same files failed on: the calendar`;
    const long = `node --test -> exit 1 in 306 ms\n${at.repeat(60)}# fail 2\n${said}`;
    const cut = (output: string) =>
      verificationOf(
        baseEvidence({ checkResults: [{ name: "node --test", passed: false, output }] }),
      ).checks[0]?.output ?? "";
    expect(cut(long).length).toBeLessThanOrEqual(2000);
    expect(cut(long).startsWith("node --test -> exit 1 in 306 ms\nlocation:")).toBe(true);
    expect(cut(long).endsWith(`# fail 2\n${said}`)).toBe(true);
    expect(cut(long)).toContain("\n[... cut ...]\n");
    expect(cut(said)).toBe(said);
  });
});

describe("U-104: what the critic is told", () => {
  it("a section of its own lists every file of each check that wrote, and the trust line no longer covers such a pass", () => {
    const r = renderEvidence({
      subject: { kind: "task", taskId: "t-1" },
      tier: 1,
      evidence: baseEvidence({
        checkResults: [
          { name: "node --test", passed: true, output: "# pass 2", wrote: KITE },
          { name: "lint", passed: true, output: "clean" },
        ],
      }),
    });
    expect(r.sections).toContain(EVIDENCE_SECTIONS.wrote);
    expect(r.sections.indexOf(EVIDENCE_SECTIONS.wrote)).toBe(
      r.sections.indexOf(EVIDENCE_SECTIONS.checks) + 1,
    );
    expect(r.text).toContain(WRITES_LINE);
    expect(r.text).toContain("- node --test: 10 files");
    expect(r.text).toContain("content changed, put back as it was: kite/events.js");
    for (const f of ICS) expect(r.text).toContain(`rewritten with the same content: ${f}`);
    expect(CHECKS_TRUST_LINE).toContain("or its run wrote the project's files");
    expect(WRITES_LINE).toContain(
      'Judge a criterion like "the tests change no source file" from this list',
    );
  });

  it("the registry prompt names the section and no longer trusts such a pass (critic 1.6.0, joined with part B's lines in 1.7.0, kept word for word in U-117's 1.8.0)", () => {
    expect(CRITIC_PROMPT.prompt).toContain("Files the checks wrote in the project");
    expect(CRITIC_PROMPT.prompt).toContain("or its run wrote the project's files");
    expect(CRITIC_PROMPT.promptVersion).toMatch(/^critic@1\.8\.0\+/);
  });

  it("no check wrote: no section", () => {
    const r = renderEvidence({
      subject: { kind: "task", taskId: "t-1" },
      tier: 1,
      evidence: baseEvidence(),
    });
    expect(r.sections).not.toContain(EVIDENCE_SECTIONS.wrote);
  });
});
