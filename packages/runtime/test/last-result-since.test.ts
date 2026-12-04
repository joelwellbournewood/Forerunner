import { describe, expect, it } from "vitest";
import { mergedSinceWords, type SinceMergeRecord } from "../src/daemon/since-words.ts";
import { mergedThroughSentence } from "../src/loop/merge-mode.ts";

/**
 * w8j-carried-rest, wave 8 (W8i-rv8-lastresultmerged, never cut: a sentence the person reads).
 * A session left two reviewed pull requests for the person; since then one was closed and the
 * other merged (the first one's change reached main through it), or both were closed. The
 * Overview's Last result keeps the session's own words ("Left 2 reviewed pull requests for you
 * to merge.") and says under it what is true now, so it never reads as two still waiting.
 * `mergedSinceWords` is the line the daemon's `projectSummary` and the fake daemon both give.
 */
describe("w8j-carried-rest, wave 8: the Last result's 'Since then' line for the pull requests a session left (W8i-rv8-lastresultmerged)", () => {
  const handoff = {
    merges: [
      { task_id: "t_a", status: "left_to_you" },
      { task_id: "t_b", status: "left_to_you" },
    ],
  };
  const of =
    (records: Record<string, SinceMergeRecord>) =>
    (taskId: string): SinceMergeRecord | undefined =>
      records[taskId];
  const closed = (pr: number): SinceMergeRecord => ({
    state: "left_to_you",
    last_outcome: "closed",
    pr_number: pr,
    sentence: `#${pr} was closed without merging.`,
  });
  const merged = (pr: number): SinceMergeRecord => ({
    state: "merged",
    last_outcome: null,
    pr_number: pr,
    sentence: `#${pr} was merged.`,
  });

  it("A closed, B merged: says both", () => {
    expect(mergedSinceWords(handoff, of({ t_a: closed(12), t_b: merged(13) }))).toEqual([
      "Since then: merged #13. #12 was closed without merging.",
    ]);
  });

  it("A closed and its change reached main through B's merge: says it reached main through B, never 'merged #12 and #13'", () => {
    const through: SinceMergeRecord = {
      state: "merged",
      last_outcome: "merged_through",
      pr_number: 12,
      sentence: mergedThroughSentence(12, 13),
    };
    expect(mergedSinceWords(handoff, of({ t_a: through, t_b: merged(13) }))).toEqual([
      "Since then: merged #13. #12's change reached main through #13.",
    ]);
    // Without the number it reached main through (an older record's sentence).
    expect(
      mergedSinceWords(
        handoff,
        of({ t_a: { ...through, sentence: mergedThroughSentence(12, null) }, t_b: closed(13) }),
      ),
    ).toEqual(["Since then: #12's change reached main. #13 was closed without merging."]);
  });

  it("both closed: says both were closed without merging", () => {
    expect(mergedSinceWords(handoff, of({ t_a: closed(12), t_b: closed(13) }))).toEqual([
      "Since then: #12 and #13 were closed without merging.",
    ]);
  });

  it("both merged; nothing happened yet; no record; a merge the session did itself", () => {
    expect(mergedSinceWords(handoff, of({ t_a: merged(12), t_b: merged(13) }))).toEqual([
      "Since then: merged #12 and #13.",
    ]);
    const waiting = (pr: number): SinceMergeRecord => ({
      state: "left_to_you",
      last_outcome: "not_allowed",
      pr_number: pr,
      sentence: `#${pr} waits for you to merge it: press Merge on the Overview.`,
    });
    expect(mergedSinceWords(handoff, of({ t_a: waiting(12), t_b: waiting(13) }))).toEqual([]);
    expect(mergedSinceWords(handoff, of({}))).toEqual([]);
    expect(
      mergedSinceWords({ merges: [{ task_id: "t_a", status: "merged" }] }, of({ t_a: merged(12) })),
    ).toEqual([]);
    expect(mergedSinceWords(null, of({ t_a: merged(12) }))).toEqual([]);
  });
});
