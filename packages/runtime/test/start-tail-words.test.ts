import { describe, expect, it } from "vitest";
import { monthKeptAtSentence } from "../src/daemon/start-words.ts";

/**
 * w8g-start-tail, wave 8 (W8g-sm2-monthkept, never cut): the stopped bar's sentence before
 * Continue where it stopped says what Continue does (Allow sessions again starts nothing), as one
 * consequence line of at most 100 characters (design section 5 rule 1), whatever the project's
 * name or the day in the time. Before: "A session of Atlas starts at 09:30 only if this month's cap
 * has its CHF 5.00 budget left (CHF 2.40 now)." (104), a start stated as a fact before the press,
 * and over 120 with a long name or a day. The composed twin is real-daemon-start-check.test.ts's
 * GET /kill case (W8f-left-25).
 */
describe("w8g-start-tail, wave 8: the stopped bar's kept Continue sentence (W8g-sm2-monthkept)", () => {
  it("exact text: what Continue does, the time, the budget and what is left", () => {
    expect(monthKeptAtSentence("Atlas", "at 09:30", "CHF 5.00", "CHF 2.40")).toBe(
      "Continue starts Atlas at 09:30 if this month's cap has CHF 5.00 left (CHF 2.40 now).",
    );
    expect(monthKeptAtSentence("Atlas", "at Tue 1 Dec, 09:30", "CHF 5.00", "CHF 2.40")).toBe(
      "Continue starts Atlas at Tue 1 Dec, 09:30 if this month's cap has CHF 5.00 left (CHF 2.40 now).",
    );
  });

  // w8i-redo-words (W8h-st2-polish): with no room for twelve characters of the name, the line
  // leaves out what is left now and keeps the name (before, it named no project).
  it("a long name is cut at a word to keep the line within 100 characters; with no room for twelve characters of it the line leaves out what is left now", () => {
    const long = "The family recipe collection website";
    const at = monthKeptAtSentence(long, "at 09:30", "CHF 5.00", "CHF 2.40");
    expect(at).toBe(
      "Continue starts The family recipe… at 09:30 if this month's cap has CHF 5.00 left (CHF 2.40 now).",
    );
    const day = monthKeptAtSentence(long, "at Tue 1 Dec, 09:30", "CHF 25.00", "CHF 12.40");
    expect(day).toBe(
      "Continue starts The family recipe… at Tue 1 Dec, 09:30 if this month's cap has CHF 25.00 left.",
    );
    for (const name of ["A", "Quote page", long, "x".repeat(80)])
      for (const when of ["at 09:30", "at Wed 30 Dec, 23:59", "on 1 Dec"])
        for (const [budget, left] of [
          ["CHF 5.00", "CHF 2.40"],
          ["CHF 99.99", "CHF 99.98"],
          ["CHF 150.00", "CHF 120.00"],
        ] as const)
          expect(monthKeptAtSentence(name, when, budget, left).length).toBeLessThanOrEqual(100);
  });
});
