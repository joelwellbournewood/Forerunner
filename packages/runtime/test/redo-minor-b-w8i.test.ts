import { describe, expect, it } from "vitest";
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
