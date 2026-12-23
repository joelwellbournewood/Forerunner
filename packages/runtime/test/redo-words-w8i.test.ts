import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve, toPosix } from "@forerunner/platform/paths";
import { describe, expect, it } from "vitest";
import { heldLabel } from "../src/daemon/held-display.ts";
import { monthKeptAtSentence } from "../src/daemon/start-words.ts";
import {
  oneLine,
  sameWorkMergedLine,
  sameWorkWaitsLine,
  waitsForMergeLine,
} from "../src/loop/status-board-words.ts";
import { type LeftToOther, leftToOthersLines } from "../src/session/result.ts";

/**
 * w8i-redo-words, wave 8: the words the W8h areas left, at the runtime's own boundary (the lines a
 * session's result keeps for the Overview's Last result, Chat and the Sessions page). The daemon's
 * words through its routes are in apps/ui/test/real-daemon-budgets.test.ts ('w8i-redo-words, wave
 * 8: ...').
 */

/**
 * W8h-ghwd-lefttoothers (design section 5 rule 5: name up to three, then "and N more"): the result
 * said each task held by another Forerunner's pull request in a sentence of its own, so five held
 * tasks made five sentences of 364 characters. Each kind of wait is now one sentence naming up to
 * three tasks; one task keeps the line Next and the session log say.
 */
describe("w8i-redo-words, wave 8: the result names at most three tasks held by others' pull requests (W8h-ghwd-lefttoothers)", () => {
  const titles = [
    "Write the offline note in offline.md",
    "Add the team list to team.md",
    "Write the welcome page",
    "Add the contact form",
    "Translate the help page",
  ];
  const held = (why: LeftToOther["why"], over: Partial<LeftToOther> = {}): LeftToOther[] =>
    titles.map((title, i) => ({ id: `t${i}`, title, by: "bob", why, number: 7 + i, ...over }));

  it("five tasks waiting for bob's pull requests to be merged: one sentence, three names, then and 2 more", () => {
    const lines = leftToOthersLines(held("needs_files"));
    expect(lines).toEqual([
      `"Write the offline note in offline.md", "Add the team list to team.md", "Write the welcome page" and 2 more wait for bob's pull requests to be merged.`,
    ]);
    // Before: five sentences, 364 characters.
    expect(lines.join(" ").length).toBeLessThan(200);
  });

  it("five tasks whose same work bob's pull requests do, and five done in bob's merged pull requests", () => {
    expect(leftToOthersLines(held("same_work"))).toEqual([
      `"Write the offline note in offline.md", "Add the team list to team.md", "Write the welcome page" and 2 more wait for bob's pull requests, which do the same work.`,
    ]);
    expect(leftToOthersLines(held("same_work_merged"))).toEqual([
      `"Write the offline note in offline.md", "Add the team list to team.md", "Write the welcome page" and 2 more are done in bob's merged pull requests: mark them done in Tasks.`,
    ]);
  });

  it("two tasks waiting for the one pull request name it; others' and your other computer's say whose", () => {
    const two = held("needs_files", { number: 7 }).slice(0, 2);
    expect(leftToOthersLines(two)).toEqual([
      `"Write the offline note in offline.md" and "Add the team list to team.md" wait for bob's pull request #7 to be merged.`,
    ]);
    const mixed: LeftToOther[] = [
      ...held("same_work").slice(0, 2),
      { id: "x", title: "Add the contact form", by: "ada", why: "same_work", number: 3 },
    ];
    expect(leftToOthersLines(mixed)).toEqual([
      `"Write the offline note in offline.md", "Add the team list to team.md" and "Add the contact form" wait for other Forerunners' pull requests, which do the same work.`,
    ]);
    const mine = held("needs_files", { yours: true }).slice(0, 4);
    expect(leftToOthersLines(mine)).toEqual([
      `"Write the offline note in offline.md", "Add the team list to team.md", "Write the welcome page" and 1 more wait for your other computer's pull requests to be merged.`,
    ]);
  });

  it("one task of each kind keeps its own line, as Next and the session log say it", () => {
    const [a, b, c] = titles;
    if (!a || !b || !c) throw new Error("titles");
    const one: LeftToOther[] = [
      { id: "a", title: a, by: "bob", why: "needs_files", number: 7 },
      { id: "b", title: b, by: "bob", why: "same_work", number: 8 },
      { id: "c", title: c, by: "bob", why: "same_work_merged", number: 9 },
    ];
    expect(leftToOthersLines(one)).toEqual([
      waitsForMergeLine(a, { login: "bob", number: 7 }),
      sameWorkWaitsLine(b, { login: "bob", number: 8 }),
      sameWorkMergedLine(c, { login: "bob", number: 9 }),
    ]);
  });

  it("a long title is shortened as in the one-task lines", () => {
    const long =
      "Write the long offline note in offline.md that explains every step of the team's day in full";
    const lines = leftToOthersLines([
      { id: "a", title: long, by: "bob", why: "needs_files", number: 7 },
      { id: "b", title: long, by: "bob", why: "needs_files", number: 8 },
    ]);
    expect(lines).toEqual([
      `"${oneLine(long, 60)}" and "${oneLine(long, 60)}" wait for bob's pull requests to be merged.`,
    ]);
  });
});

/**
 * w8i-redo-minor-a, wave 8 (W8i-rw-heldbyempty; area 5 fix's new problem): a held task whose
 * holder has no login kept (`by` empty: GitHub named no author, or a line kept from before) read
 * "another Forerunner's pull request" even when its pull request number was known and the holder
 * was the person's other computer (`yours`), or when another task of the same sentence named the
 * login of that very pull request. Now the words say whose it is as far as anything knows it, and
 * one pull request is named with its number, as each task's own line names it.
 */
describe("w8i-redo-minor-a, wave 8: a held task with no login kept says whose pull request as far as it is known (W8i-rw-heldbyempty)", () => {
  it("your other computer's pull request with no login kept: named so, with its number, in the result and on the row", () => {
    expect(
      leftToOthersLines([
        {
          id: "a",
          title: "Write the offline note",
          by: "",
          why: "same_work",
          number: 3,
          yours: true,
        },
      ]),
    ).toEqual([
      `"Write the offline note" waits for your other computer's pull request #3, which does the same work.`,
    ]);
    expect(
      leftToOthersLines([
        {
          id: "a",
          title: "Write the offline note",
          by: "",
          why: "needs_files",
          number: 3,
          yours: true,
        },
        {
          id: "b",
          title: "Write the help page",
          by: "",
          why: "needs_files",
          number: 3,
          yours: true,
        },
      ]),
    ).toEqual([
      `"Write the offline note" and "Write the help page" wait for your other computer's pull request #3 to be merged.`,
    ]);
    expect(heldLabel({ login: "", why: "same_work", number: 3, yours: true })).toBe(
      "Waits for your other computer's pull request #3",
    );
    expect(heldLabel({ login: "", why: "needs_files", number: 3, yours: true })).toBe(
      "Waits for your other computer's pull request #3",
    );
  });

  it("two tasks of one pull request, one with its login and one without: the login and the number, once", () => {
    expect(
      leftToOthersLines([
        { id: "a", title: "Write the offline note", by: "bob", why: "needs_files", number: 7 },
        { id: "b", title: "Write the help page", by: "", why: "needs_files", number: 7 },
      ]),
    ).toEqual([
      `"Write the offline note" and "Write the help page" wait for bob's pull request #7 to be merged.`,
    ]);
    expect(
      leftToOthersLines([
        { id: "a", title: "Write the offline note", by: "", why: "same_work_merged", number: 7 },
        { id: "b", title: "Write the help page", by: "bob", why: "same_work_merged", number: 7 },
      ]),
    ).toEqual([
      `"Write the offline note" and "Write the help page" are done in bob's merged pull request #7: mark them done in Tasks.`,
    ]);
  });

  it("one merged pull request GitHub named no author for: one pull request with its number, as each task's line says it", () => {
    const one = sameWorkMergedLine("Write the offline note", { login: "", number: 7 });
    expect(one).toBe(
      `"Write the offline note" is done in another Forerunner's merged pull request #7: mark it done in Tasks.`,
    );
    expect(
      leftToOthersLines([
        { id: "a", title: "Write the offline note", by: "", why: "same_work_merged", number: 7 },
        { id: "b", title: "Write the help page", by: "", why: "same_work_merged", number: 7 },
      ]),
    ).toEqual([
      `"Write the offline note" and "Write the help page" are done in another Forerunner's merged pull request #7: mark them done in Tasks.`,
    ]);
    // Different pull requests whose holders are not all known: still "other Forerunners'".
    expect(
      leftToOthersLines([
        { id: "a", title: "Write the offline note", by: "", why: "same_work_merged", number: 7 },
        { id: "b", title: "Write the help page", by: "bob", why: "same_work_merged", number: 8 },
      ]),
    ).toEqual([
      `"Write the offline note" and "Write the help page" are done in other Forerunners' merged pull requests: mark them done in Tasks.`,
    ]);
  });
});

/**
 * W8h-st2-polish (review non-blocking 7): the stopped bar's kept Continue sentence dropped the
 * project's name when fewer than 12 characters were left for it (a reset on another day), so with
 * several stopped projects the bar did not say which one. The name stays; what is left of the cap
 * now ("($12.40 now)") goes first, and the line stays within 100 characters.
 */
describe("w8i-redo-words, wave 8: the stopped bar's kept Continue sentence always names the project (W8h-st2-polish)", () => {
  it("a reset on another day keeps the name and leaves out what is left now", () => {
    const long = "The family recipe collection website";
    expect(monthKeptAtSentence(long, "at Tue 1 Dec, 09:30", "$1250.00", "$1240.00")).toBe(
      "Continue starts The family recipe… at Tue 1 Dec, 09:30 if this month's cap has $1250.00 left.",
    );
    // With twelve characters or more left for the name, it is cut and what is left now stays.
    expect(monthKeptAtSentence(long, "at Tue 1 Dec, 09:30", "$25.00", "$12.40")).toBe(
      "Continue starts The family… at Tue 1 Dec, 09:30 if this month's cap has $25.00 left ($12.40 now).",
    );
    expect(monthKeptAtSentence("Atlas", "at Tue 1 Dec, 09:30", "$5.00", "$2.40")).toBe(
      "Continue starts Atlas at Tue 1 Dec, 09:30 if this month's cap has $5.00 left ($2.40 now).",
    );
    for (const name of ["A", "Quote page", long, "x".repeat(80)])
      for (const when of ["at 09:30", "at Wed 30 Dec, 23:59", "on 1 Dec"])
        for (const [budget, left] of [
          ["$5.00", "$2.40"],
          ["$99.99", "$99.98"],
          ["$150.00", "$120.00"],
        ] as const) {
          const line = monthKeptAtSentence(name, when, budget, left);
          expect(line.length, line).toBeLessThanOrEqual(100);
          expect(line.startsWith(`Continue starts ${name.slice(0, 1)}`), line).toBe(true);
        }
  });
});

/**
 * W8h-st2-doccomments (review non-blocking 2): a doc comment sits on its own member. A block
 * followed at once by another block documents nothing (the editor shows the second one only), as
 * keepsWorkFor's and forgetGoneKeptWork's did when they were put between another member's doc and
 * that member. Before: compose.ts kept four such orphans (composeRuntime's, refuseRemovedProject's,
 * credentialWaits' and continuations') and runner.ts one (claimLostLine's).
 *
 * w8i-redo-minor-b (W8i-rw-jsdoc): the guard read three files, and 32 more such pairs stood in
 * the rest of the sources (task-words.ts's budgetPauseLabelOf doc above REVIEW_WAITS_LABEL_START,
 * api-types.ts's waitBlock doc above switchLine, server.ts's startsWaitOf and liveSessionView
 * docs, request-words.ts's credentialRefused doc above credentialAsk, SummaryTab.tsx's Overview
 * and On GitHub docs, ...). It now reads every .ts and .tsx file under packages/<name>/src and
 * apps/ui/src. A file's or a section's overview is kept apart from the first member's doc by a
 * blank line.
 */
describe("w8i-redo-words, wave 8: every doc comment sits on its member (W8h-st2-doccomments, W8i-rw-jsdoc)", () => {
  const repo = resolve(import.meta.dirname, "../../..");
  const orphans = (file: string) => {
    const lines = readFileSync(file, "utf8").split("\n");
    const found: string[] = [];
    for (let i = 0; i < lines.length - 1; i++) {
      const at = (lines[i] ?? "").trim();
      const ends = at === "*/" || (at.startsWith("/**") && at.endsWith("*/"));
      if (ends && (lines[i + 1] ?? "").trim().startsWith("/**"))
        found.push(
          `${toPosix(relative(repo, file))}:${i + 1}: ${(lines[i + 2] ?? "").trim().slice(0, 70)}`,
        );
    }
    return found;
  };
  const sources = (): string[] => {
    const roots = readdirSync(join(repo, "packages"))
      .map((name) => join(repo, "packages", name, "src"))
      .filter((dir) => existsSync(dir));
    roots.push(join(repo, "apps", "ui", "src"));
    return roots.flatMap((root) =>
      readdirSync(root, { recursive: true, encoding: "utf8" })
        .filter((f) => /\.tsx?$/.test(f) && !f.split(/[\\/]/).includes("node_modules"))
        .map((f) => join(root, f)),
    );
  };
  it("no .ts or .tsx source file has a doc comment followed at once by another", () => {
    const files = sources();
    // The scan reads the whole tree: the files the first guard named are among them.
    expect(files.length).toBeGreaterThan(500);
    for (const named of [
      "packages/runtime/src/daemon/compose.ts",
      "packages/runtime/src/session/runner.ts",
      "packages/capabilities/src/githost/pr-executor.ts",
      "apps/ui/src/pages/project/SummaryTab.tsx",
    ])
      expect(files.map((f) => toPosix(relative(repo, f)))).toContain(named);
    expect(files.flatMap(orphans)).toEqual([]);
  });
});
