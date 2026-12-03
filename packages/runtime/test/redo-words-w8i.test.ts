import { describe, expect, it } from "vitest";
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
 * words through its routes are in apps/ui/test/real-daemon.test.ts ('w8i-redo-words, wave 8: ...').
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
