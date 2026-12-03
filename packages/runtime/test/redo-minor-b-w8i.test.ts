import { describe, expect, it } from "vitest";
import { cutAtSentence } from "../src/session/cut-words.ts";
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
