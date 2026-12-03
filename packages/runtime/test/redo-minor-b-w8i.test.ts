import { describe, expect, it } from "vitest";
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
 * names the item it closes; the person's boundary cases are in apps/ui/test/real-daemon.test.ts.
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
