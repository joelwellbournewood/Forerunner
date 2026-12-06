import { readFileSync } from "node:fs";
import { join } from "@forerunner/platform";
import { describe, expect, it } from "vitest";
import { keptGoneBlockedSentence, monthKeptAtSentence } from "../src/daemon/start-words.ts";
import { shortTitle } from "../src/daemon/task-words.ts";
import { cutAtSentence } from "../src/session/cut-words.ts";
import {
  lastResultBesideNext,
  prWaitsNext,
  prWaitsResultLine,
  prWaitsThereNext,
} from "../src/session/github-wait.ts";
import { type ResultFacts, sessionResultLines } from "../src/session/result.ts";

/**
 * w8i-redo-minor-b (wave 8, sub-run W8i): the unit cases of the area's word fixes. Each describe
 * names the item it closes; the person's boundary cases are in apps/ui/test/real-daemon-*.test.ts.
 */

/** A session's facts with nothing done, nothing spent and nothing else said. */
function facts(
  over: Partial<ResultFacts["outcome"]>,
  rest: Partial<ResultFacts> = {},
): ResultFacts {
  return {
    outcome: {
      done: [],
      failed: [],
      needsYou: [],
      leftOver: [],
      waiting: [],
      waitingForDocker: [],
      stopReason: "completed",
      spentChfMicro: 0,
      ...over,
    },
    inReview: [],
    leftOutForBudget: [],
    sessionCapChfMicro: 5_000_000,
    openTasks: 1,
    ...rest,
  } as ResultFacts;
}

describe("w8i-redo-minor-b, wave 8: a session that ended on an error says so (W8i-tc-failedresult)", () => {
  // Before: a session that failed before its first task read only '"Write quiet.txt with one
  // line" is ready to continue.', as if it had simply not got to it; the error said nothing.
  it("before its first task: the error sentence and the ready line", () => {
    expect(
      sessionResultLines(
        facts({
          stopReason: "unavailable",
          endedOnError: true,
          leftOver: [{ id: "t1", title: "Write quiet.txt with one line" }],
        }),
      ).join(" "),
    ).toBe(
      'The session stopped on an error before its first task: press Start to try again. "Write quiet.txt with one line" is ready to continue.',
    );
  });

  it("after a task was done: the error sentence without 'before its first task', and the money", () => {
    const lines = sessionResultLines(
      facts({
        stopReason: "internal",
        endedOnError: true,
        done: [{ id: "t1", title: "Write the menu" }],
        leftOver: [{ id: "t2", title: "Write the about page" }],
        spentChfMicro: 120_000,
      }),
    ).join(" ");
    expect(lines).toContain("The session stopped on an error: press Start to try again.");
    expect(lines).not.toContain("before its first task");
    expect(lines).toContain('"Write the about page" is ready to continue.');
    expect(lines).toContain("CHF 0.12");
  });

  it("an outcome kept before the field (no endedOnError) reads as before", () => {
    expect(
      sessionResultLines(
        facts({
          stopReason: "unavailable",
          leftOver: [{ id: "t1", title: "Write quiet.txt with one line" }],
        }),
      ),
    ).toEqual(['"Write quiet.txt with one line" is ready to continue.']);
  });
});

/**
 * W8i-tc-cutword (area 2 review NB4): `cutAtSentence` took the end of its slice for a sentence
 * end, so a cut just after the dot of a file name ended inside the word with no mark ('... names
 * notes/readme.' from 'notes/readme.txt'); a cut at a whole sentence gave no sign that it went on.
 */
describe("w8i-redo-minor-b, wave 8: a cut never ends inside a word and is always marked (W8i-tc-cutword)", () => {
  it("a slice that ends just after the dot of a file name is no sentence end: the last whole sentence, marked", () => {
    const text = "The guide is written. Its index names notes/readme.txt and the other notes too.";
    expect(text.slice(0, 51).endsWith("notes/readme.")).toBe(true);
    // Before: 'The guide is written. Its index names notes/readme.'
    expect(cutAtSentence(text, 51)).toBe("The guide is written. …");
  });

  it("with no sentence end in reach, at the last whole word, marked", () => {
    const text = "Its index file names notes/readme.txt and all the other notes in the folder.";
    expect(text.slice(0, 34).endsWith("notes/readme.")).toBe(true);
    // Before: 'Its index file names notes/readme.'
    expect(cutAtSentence(text, 34)).toBe("Its index file names…");
    const code = "Use e.g.the helper in lib/util.ts for each page and then the rest of the work.";
    expect(code.slice(0, 31).endsWith("lib/util.")).toBe(true);
    // Before: 'Use e.g.the helper in lib/util.'
    expect(cutAtSentence(code, 31)).toBe("Use e.g.the helper in…");
  });

  it("a cut at a whole sentence says it went on (' …'), within the length; a text that fits is whole", () => {
    const text =
      "Step one is done. Step two adds the links to the guide. Step three checks them all.";
    const cut = cutAtSentence(text, 60);
    // Before: 'Step one is done. Step two adds the links to the guide.'
    expect(cut).toBe("Step one is done. Step two adds the links to the guide. …");
    expect(cut.length).toBeLessThanOrEqual(60);
    expect(cutAtSentence(text, 200)).toBe(text);
  });
});

/**
 * W8i-rw-groupedrepeat (the review of w8i-redo-words; design section 5: one place per fact): the
 * Overview's Last result beside Next (`lastResultBesideNext`, W8h-wr7-oneplace) rewrote only a
 * sentence equal to a Next line word for word. Two waiting pull requests are one grouped sentence
 * in the result ('"A" and "B": their pull requests open ...') and one line each in Next, so the
 * Overview said them twice; and a title over 60 characters whose cut ends on a dot is shortened
 * one way in the result (`shortLine`, which drops the dot) and another in Next (`shortTitle` first,
 * which keeps it), so the one-task sentence was said twice too. Now the two are compared by
 * meaning: the same tasks and the same wait.
 */
describe("w8i-redo-minor-b, wave 8: the Last result beside Next compares by meaning (W8i-rw-groupedrepeat)", () => {
  const A = "Write the offline note in offline.md";
  const B = "Write the help page in help.md";
  const C = "Write the about page in about.md";
  // 58 characters ending on a dot, a space, then more: over 60 in all.
  const LONG = "Check every link on the site and fix the broken one first. Then write the report.";

  it("two waiting pull requests: the grouped sentence after the Did line naming them reads 'Their pull requests wait for GitHub.'", () => {
    const stored = `Did 2 tasks: "${A}" and "${B}". ${prWaitsResultLine([A, B])}`;
    const next = [prWaitsNext(A), prWaitsNext(B)];
    // Before: the stored text as it was, the grouped sentence beside Next's two lines.
    expect(lastResultBesideNext(stored, next)).toBe(
      `Did 2 tasks: "${A}" and "${B}". Their pull requests wait for GitHub.`,
    );
    // Listed the other way round in Next and in the Did line: the same tasks.
    expect(
      lastResultBesideNext(`Did 2 tasks: "${B}" and "${A}". ${prWaitsResultLine([A, B])}`, [
        prWaitsNext(B),
        prWaitsNext(A),
      ]),
    ).toBe(`Did 2 tasks: "${B}" and "${A}". Their pull requests wait for GitHub.`);
  });

  it('a Did line that lists another task too keeps the names: \'"A" and "B": their pull requests wait for GitHub.\'', () => {
    const stored = `Did 3 tasks: "${A}", "${B}" and "${C}". ${prWaitsResultLine([A, B])}`;
    expect(lastResultBesideNext(stored, [prWaitsNext(A), prWaitsNext(B), `"${C}": Done`])).toBe(
      `Did 3 tasks: "${A}", "${B}" and "${C}". "${A}" and "${B}": their pull requests wait for GitHub.`,
    );
  });

  it("the other computer's grouped wait beside Next's lines for it reads the same", () => {
    const stored = `Did 2 tasks: "${A}" and "${B}". "${A}" and "${B}": their pull requests open at a Start on your other computer once GitHub answers.`;
    expect(lastResultBesideNext(stored, [prWaitsThereNext(A), prWaitsThereNext(B)])).toBe(
      `Did 2 tasks: "${A}" and "${B}". Their pull requests wait for GitHub.`,
    );
  });

  it("Next does not say one of them, or says another wait: the grouped sentence stays whole", () => {
    const stored = `Did 2 tasks: "${A}" and "${B}". ${prWaitsResultLine([A, B])}`;
    expect(lastResultBesideNext(stored, [prWaitsNext(A)])).toBe(stored);
    expect(lastResultBesideNext(stored, [prWaitsNext(A), prWaitsThereNext(B)])).toBe(stored);
    expect(lastResultBesideNext(stored, [])).toBe(stored);
    // A text that starts with a name or a Did line Next does not name reads as it was.
    const own = prWaitsResultLine([A, B]);
    expect(lastResultBesideNext(own, [prWaitsNext(C)])).toBe(own);
    const did = `Did 2 tasks: "${C}" and "${B}". ${prWaitsNext(A)}`;
    expect(lastResultBesideNext(did, [prWaitsNext(A)])).toBe(
      `Did 2 tasks: "${C}" and "${B}". "${A}": its pull request waits for GitHub.`,
    );
  });

  it("a title over 60 characters whose cut ends on a dot: said once, as for a short title", () => {
    // Next names it as overviewNext does; the result as the session wrote it.
    const nextLine = prWaitsNext(shortTitle(LONG, 60));
    const resultLine = prWaitsNext(LONG);
    // The two spellings differ (the cause): the result's drops the dot before the "…".
    expect(nextLine).not.toBe(resultLine);
    expect(resultLine).toBe(
      '"Check every link on the site and fix the broken one first…": its pull request opens at your next Start once GitHub answers.',
    );
    expect(nextLine).toBe(
      '"Check every link on the site and fix the broken one first.…": its pull request opens at your next Start once GitHub answers.',
    );
    // Before: the stored text as it was.
    expect(lastResultBesideNext(`Did 1 task: "${LONG}". ${resultLine}`, [nextLine])).toBe(
      `Did 1 task: "${LONG}". Its pull request waits for GitHub.`,
    );
    expect(
      lastResultBesideNext(`Did 2 tasks: "${LONG}" and "${C}". ${resultLine}`, [nextLine]),
    ).toBe(
      `Did 2 tasks: "${LONG}" and "${C}". "Check every link on the site and fix the broken one first…": its pull request waits for GitHub.`,
    );
    // Grouped with another: both said once.
    expect(
      lastResultBesideNext(`Did 2 tasks: "${LONG}" and "${A}". ${prWaitsResultLine([LONG, A])}`, [
        nextLine,
        prWaitsNext(A),
      ]),
    ).toBe(`Did 2 tasks: "${LONG}" and "${A}". Their pull requests wait for GitHub.`);
  });

  it("a title with double quotes in it and the one-task sentence equal to Next keep their words (W8i-wnc-quoteregex, W8h-wr7-oneplace)", () => {
    const Q = 'Fix the "Save" button';
    expect(lastResultBesideNext(`Did 1 task: "${Q}". ${prWaitsNext(Q)}`, [prWaitsNext(Q)])).toBe(
      `Did 1 task: "${Q}". Its pull request waits for GitHub.`,
    );
    expect(
      lastResultBesideNext(`Did 2 tasks: "${Q}" and "${A}". ${prWaitsResultLine([Q, A])}`, [
        prWaitsNext(Q),
        prWaitsNext(A),
      ]),
    ).toBe(`Did 2 tasks: "${Q}" and "${A}". Their pull requests wait for GitHub.`);
    expect(lastResultBesideNext(`Done. ${prWaitsNext(A)}`, [prWaitsNext(A)])).toBe(
      `Done. "${A}": its pull request waits for GitHub.`,
    );
  });
});

/**
 * W8i-rw-blockerlength (the area 5 review): the Start dialog's kept-gone blocker named three
 * titles of up to 60 characters each (about 230 characters), and the stopped bar's kept Continue
 * kept twelve characters of the name even when that passed 100. Both are consequence lines of at
 * most 100 characters (design section 5 rule 1). The dialog's Make ready hint beside the
 * kept-gone blocker is asserted in apps/ui (redo-minor-b-w8i.test.tsx,
 * real-daemon-github-waits.test.ts).
 */
describe("w8i-redo-minor-b, wave 8: the start blockers stay within 100 characters (W8i-rw-blockerlength)", () => {
  const ABOUT = "Write the about page in about.md";
  const LONG = [
    "Check every link on the family recipe site and fix the broken ones",
    "Rewrite the whole help page so that every step has its own picture",
    "Move the photos of every recipe into one folder and rename them all",
    "Add a print button to each recipe page that prints only the recipe",
  ];

  it("the kept-gone blocker names one task and a count, as the held-by-others blocker does", () => {
    expect(keptGoneBlockedSentence([ABOUT])).toBe(
      `Nothing can run: the kept work of "${ABOUT}" is gone; Redo it in Tasks.`,
    );
    // Before: '"A" and "B"', and three names then "and N more".
    expect(keptGoneBlockedSentence(["Fix the footer", ABOUT])).toBe(
      'Nothing can run: the kept work of "Fix the footer" and 1 more is gone; Redo them in Tasks.',
    );
    expect(keptGoneBlockedSentence([ABOUT, "Fix the footer"])).toBe(
      'Nothing can run: the kept work of "Write the about page…" and 1 more is gone; Redo them in Tasks.',
    );
    // Before: three names of 60 characters each, 236 characters.
    const four = keptGoneBlockedSentence(LONG);
    expect(four).toBe(
      'Nothing can run: the kept work of "Check every link on…" and 3 more is gone; Redo them in Tasks.',
    );
    expect(four.length).toBeLessThanOrEqual(100);
    // One long title alone is cut at a word too.
    expect(keptGoneBlockedSentence([LONG[0] ?? ""])).toBe(
      'Nothing can run: the kept work of "Check every link on the family…" is gone; Redo it in Tasks.',
    );
    for (const n of [1, 2, 3, 9, 10, 99, 1000])
      for (const title of [ABOUT, LONG[1] ?? "", "x".repeat(200), 'Fix the "Save" button'])
        expect(
          keptGoneBlockedSentence(Array.from({ length: n }, () => title)).length,
        ).toBeLessThanOrEqual(100);
  });

  it("the stopped bar's kept Continue stays within 100 characters with a long budget: its figure goes before the name is cut below twelve characters", () => {
    const name = "The family recipe collection website";
    // Before: twelve characters of the name kept the line at 112 characters.
    const huge = monthKeptAtSentence(
      name,
      "at Wed 30 Dec, 23:59",
      "CHF 1000000000000000.00",
      "CHF 999999999999999.00",
    );
    expect(huge).toBe(
      "Continue starts The family recipe… at Wed 30 Dec, 23:59 if this month's cap has its budget left.",
    );
    for (const project of ["A", "Quote page", name, "x".repeat(80)])
      for (const when of ["at 09:30", "at Wed 30 Dec, 23:59", "on 1 Dec"])
        for (const budget of [
          "CHF 5.00",
          "CHF 150.00",
          "CHF 99999999.00",
          "CHF 1000000000000.00",
          "CHF 1000000000000000000000.00",
        ]) {
          const line = monthKeptAtSentence(project, when, budget, "CHF 0.40");
          expect(line.length).toBeLessThanOrEqual(100);
          // The project is always named (W8h-st2-polish).
          expect(line.startsWith(`Continue starts ${project.slice(0, 1)}`)).toBe(true);
        }
  });
});

describe("w8i-redo-minor-b, wave 8: a result whose only news is holds said before says they still wait (W8i-ma-holdthin)", () => {
  const merged = (title: string, number = 3) => ({
    id: title,
    title,
    by: "bob",
    why: "same_work_merged" as const,
    number,
    saidBefore: true as const,
  });
  // Before: "Nothing ran." (or "Nothing could run: no task is ready.") while Next said the line.
  it("the same work merged: the task still waits for you to mark it done", () => {
    expect(sessionResultLines(facts({ leftToOthers: [merged("Write the about page")] }))).toEqual([
      '"Write the about page" still waits for you to mark it done in Tasks.',
    ]);
    expect(
      sessionResultLines(
        facts({ stopReason: "nothing_runnable", leftToOthers: [merged("Write the about page")] }),
      ),
    ).toEqual(['"Write the about page" still waits for you to mark it done in Tasks.']);
  });

  it("a pull request, your other computer's, several, and another Forerunner's work", () => {
    const one = (why: "same_work" | "needs_files", over: object = {}) => ({
      id: "a",
      title: "Write the about page",
      by: "bob",
      why,
      number: 7,
      saidBefore: true as const,
      ...over,
    });
    expect(sessionResultLines(facts({ leftToOthers: [one("same_work")] }))).toEqual([
      '"Write the about page" still waits for bob\'s pull request #7.',
    ]);
    expect(
      sessionResultLines(facts({ leftToOthers: [one("needs_files", { yours: true })] })),
    ).toEqual(['"Write the about page" still waits for your other computer\'s pull request #7.']);
    expect(
      sessionResultLines(
        facts({
          leftToOthers: [
            one("same_work"),
            one("same_work", { id: "b", title: "Write the team list", number: 8 }),
          ],
        }),
      ),
    ).toEqual([
      '"Write the about page" and "Write the team list" still wait for bob\'s pull requests.',
    ]);
    expect(
      sessionResultLines(
        facts({
          leftToOthers: [{ id: "c", title: "Write the contact page", by: "ada", saidBefore: true }],
        }),
      ),
    ).toEqual(['"Write the contact page" still waits while ada\'s Forerunner works on it.']);
  });

  it("a hold said now keeps its whole line; an Update says nothing of a hold said before", () => {
    const fresh = { ...merged("Write the about page"), saidBefore: undefined };
    expect(sessionResultLines(facts({ leftToOthers: [fresh] }))).toEqual([
      '"Write the about page" is done in bob\'s merged pull request #3: mark it done in Tasks.',
    ]);
    expect(
      sessionResultLines(facts({ leftToOthers: [merged("Write the about page")] }), {}),
    ).toEqual([]);
  });
});

/**
 * w8i-redo-minor-b (W8i-ma-reasonids): the card modules stored the request's id in the reasons
 * they write ('you cancelled it in the Inbox when it could not run (request 01a1...)'), stripped
 * only where a screen showed them, so any later reader (chat recall, a brief, the session log)
 * could say it. The card row holds the id (and a start request its own field,
 * `approvalRequestId`, `planApproved`); the reason is words only. One case per module: no
 * reason, transition or start they write puts a request id in its text.
 */
describe("w8i-redo-minor-b, wave 8: card modules store reasons without request ids (W8i-ma-reasonids)", () => {
  const SRC = join(process.cwd(), "packages", "runtime", "src", "session");
  for (const mod of [
    "budget-card.ts",
    "cannot-run-card.ts",
    "person-questions.ts",
    "pr-answers.ts",
    "findings.ts",
    "late-approval.ts",
    "plan-approval.ts",
  ])
    it(`${mod}: no "(request <id>)" in a reason it stores`, () => {
      const lines = readFileSync(join(SRC, mod), "utf8").split("\n");
      // A reason, a transition's or a start's words: every template with the id in parentheses
      // is one. w8j-plain-words (W8i-mb-commitid, W8i-mb-modelid): the questions' tool result to
      // the model, the answers' commit message and the sign-off note to the owner agent were
      // let through here; none of them carries the id now, so no line is.
      const stored = lines.filter((l) => /\(request \$\{/.test(l));
      expect(stored, mod).toEqual([]);
    });
});
