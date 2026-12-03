import { describe, expect, it } from "vitest";
import { emptyChangeSummary } from "../src/githost/pr-executor.ts";
import { WebReadPolicy } from "../src/web/policy.ts";

/**
 * w15-words (wave 15 run B): the capability sentences a person (and the model) reads, at the
 * function that writes them (design §5).
 */
describe("w15-words, wave 15 run B", () => {
  it("W15-78: the reader's refusal on an empty 'only these websites' list says it plainly", () => {
    const none = new WebReadPolicy({ mode: "only", only: [], never: [] });
    expect(none.checkUrl("https://example.org/x")).toEqual({
      ok: false,
      reason: "not_only",
      host: "example.org",
      // Before: '... is not on this project's "only these websites" list, which names no website'.
      message: 'example.org was not read: this project\'s "only these websites" list is empty',
    });
    // A list that names sites keeps its words.
    const some = new WebReadPolicy({ mode: "only", only: ["example.com"], never: [] });
    expect(some.checkUrl("https://example.org/x")).toMatchObject({
      message: 'example.org is not on this project\'s "only these websites" list (example.com)',
    });
  });
  it("W15-52: an empty change says what went wrong and the report's first sentence, two sentences at most", () => {
    const report =
      "**Result: the check fails.** The page links `styles.css`, which `README.md` names, but this branch does not have it. So the check cannot pass until a later task adds it. I left the page as it was.";
    const said = emptyChangeSummary(report);
    expect(said).toBe("The run changed no file. It reported: Result: the check fails.");
    expect(said.split(/(?<=[.!?])\s+/)).toHaveLength(2);
    // A first sentence longer than a line is cut at a word, never mid-word, and says so once.
    const long = emptyChangeSummary(
      `I looked at ${"every file in the repository and ".repeat(8)}found nothing to change. Done.`,
    );
    expect(long.length).toBeLessThanOrEqual(200);
    expect(long).toMatch(/ \w+…$/);
    expect(long).not.toMatch(/…\./);
    expect(emptyChangeSummary("")).toBe("The run changed no file.");
  });
});

/**
 * w8i-tests-carried, wave 8 (W8e-left-66 b; L4-money-113, live check 4): the failed card of a run
 * that changed no file read 'It reported: ... (the git status check below shows…': the first
 * sentence ended in a full stop before a closing quote, which the split missed, so it ran on into
 * the parenthesis and was cut inside it.
 */
describe("w8i-tests-carried, wave 8: an empty change's first sentence (W8e-left-66)", () => {
  it("a full stop before a closing quote ends the sentence: no ellipsis, no open parenthesis", () => {
    const report =
      'Summary: kite/club.txt already existed with one line, "The kite club meets on Sundays." (the git status check below shows the file unchanged, so there was nothing to commit and nothing to push to the branch.) Nothing else was needed.';
    expect(emptyChangeSummary(report)).toBe(
      'The run changed no file. It reported: Summary: kite/club.txt already existed with one line, "The kite club meets on Sundays."',
    );
  });

  it("a first sentence too long for the card is cut at a word outside any parenthesis", () => {
    const said = emptyChangeSummary(
      `I checked every page of the club site (${"the index, the about page, the contact page and the members list, ".repeat(4)}) and found nothing to change.`,
    );
    expect(said).toBe(
      "The run changed no file. It reported: I checked every page of the club site…",
    );
    const opened = (said.match(/\(/g) ?? []).length;
    expect(opened).toBe((said.match(/\)/g) ?? []).length);
  });
});
