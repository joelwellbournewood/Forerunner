import { describe, expect, it } from "vitest";
import { oneLine, waitsForMergeLine } from "../src/loop/status-board-words.ts";
import { sameWorkWaitsLine } from "../src/loop/status-read.ts";
import {
  GITHUB_WAIT_DETAIL,
  GITHUB_WAIT_LABEL,
  githubWaitLine,
  githubWaitNext,
  opensWaitingSentence,
  PR_WAITS_DETAIL,
  PR_WAITS_LABEL,
  prNumberOfUrl,
  prOpenedLine,
  prStillWaitsLine,
  prWaitsLine,
  prWaitsNext,
} from "../src/session/github-wait.ts";
import { leftToOthersLines, sessionResultLines } from "../src/session/result.ts";
import { keptResult, pendingOfRun, reviewPendingOf } from "../src/session/review-pending.ts";

/**
 * w8g-github-work, wave 8 (W8f-left-1, W8f-left-3): the words of a task that waits for GitHub,
 * exact text (design section 5: one sentence, no address, no error code), the result's line for
 * one that could not begin (never "ready to continue", review B4 of the first build), and the
 * review-only pass keeping the pull request's wait (review B5).
 */
describe("w8g-github-work, wave 8: the words of a task that waits for GitHub (W8f-left-1)", () => {
  it("rows, log, Next and the opened line, exact text, each one sentence with no address or code", () => {
    const t = "Write the offline note in offline.md";
    const said = [
      GITHUB_WAIT_LABEL,
      GITHUB_WAIT_DETAIL,
      PR_WAITS_LABEL,
      PR_WAITS_DETAIL,
      githubWaitLine(t),
      prWaitsLine(t),
      githubWaitNext(t),
      prWaitsNext(t),
      prOpenedLine(t, 4),
    ];
    expect(said).toEqual([
      "Waiting for GitHub",
      "It runs at your next Start once GitHub answers.",
      "Accepted · pull request opens once GitHub answers",
      "Its work is kept on this computer, and your next Start once GitHub answers opens its pull request.",
      `"${t}" could not begin because GitHub did not answer; it runs at your next Start once GitHub answers.`,
      `"${t}" is kept on this computer because GitHub did not answer; its pull request opens at your next Start once GitHub answers.`,
      `"${t}" runs at your next Start once GitHub answers.`,
      `"${t}": its pull request opens at your next Start once GitHub answers.`,
      `GitHub answered: "${t}" has its pull request #4 now.`,
    ]);
    for (const s of said) {
      expect(s).not.toMatch(/https?:|unreachable|ECONNREFUSED|Failed|\*\*|`/);
      // One sentence: no full stop inside it (a title's dot is inside its quotes).
      expect(s.replace(/"[^"]*"/g, '""').replace(/\.$/, "")).not.toMatch(/\.\s/);
    }
    expect(prNumberOfUrl("https://github.com/o/r/pull/12")).toBe(12);
    expect(prNumberOfUrl("memory://o/r/pull/3")).toBe(3);
    expect(prNumberOfUrl(null)).toBeNull();
  });

  it("the result says a task that could not begin in the log's words, never 'ready to continue' (review B4)", () => {
    const title = "Write the notes page in notes.md";
    const text = sessionResultLines({
      outcome: {
        done: [],
        failed: [],
        needsYou: [],
        leftOver: [],
        waitsForGitHub: [{ id: "t1", title }],
        waiting: [],
        waitingForDocker: [],
        stopReason: "completed",
        spentChfMicro: 0,
      },
      inReview: [],
      leftOutForBudget: [],
      sessionCapChfMicro: 5_000_000,
      openTasks: 1,
    }).join("\n");
    expect(text).toContain(githubWaitLine(title));
    expect(text).not.toContain("ready to continue");
  });

  it("the review-only pass keeps the pull request's wait: the entry a run keeps, read back, gives prWaitsForGitHub (review B5)", () => {
    const pending = reviewPendingOf(
      {
        outcome: "in_review",
        summary: "Wrote offline.md.",
        costUsdMicro: 1000,
        branch: "fr/abc-offline",
        changedFiles: ["offline.md"],
        prWaitsForGitHub: true,
      },
      1,
      "coder",
    );
    expect(pending.prWaitsForGitHub).toBe(true);
    const run = {
      id: "run_1",
      specialist: "coder",
      artifacts: [{ reviewPending: JSON.parse(JSON.stringify(pending)) }],
    };
    const read = pendingOfRun(run as never);
    expect(read?.prWaitsForGitHub).toBe(true);
    const kept = keptResult(run as never, read as never, "/tmp/wt");
    expect(kept).toMatchObject({ prWaitsForGitHub: true, reviewOnly: true });
    expect(kept.prUrl).toBeUndefined();
    // An entry kept before the field (or for work GitHub took) has none.
    const plain = reviewPendingOf(
      { outcome: "in_review", summary: "x", costUsdMicro: 0, prUrl: "https://g/o/r/pull/1" },
      1,
      "coder",
    );
    expect("prWaitsForGitHub" in plain).toBe(false);
  });
});

describe("w8g-github-work, wave 8: a kept wait said without the login and the number (W8f-left-3)", () => {
  it("the same-work and the needs-files waits, with and without the pull request named", () => {
    const t = "Write the about page in about.md";
    expect(sameWorkWaitsLine(t, { login: "bob", number: 7 })).toBe(
      `"${t}" waits for bob's pull request #7, which does the same work.`,
    );
    expect(sameWorkWaitsLine(t, {})).toBe(
      `"${t}" waits for another Forerunner's pull request, which does the same work.`,
    );
    expect(waitsForMergeLine(t, { login: "ada", number: 5 })).toBe(
      `"${t}" waits for ada's pull request #5 to be merged.`,
    );
    expect(waitsForMergeLine(t, { login: "", number: undefined })).toBe(
      `"${t}" waits for another Forerunner's pull request to be merged.`,
    );
    // The result says each held wait with its own line, never "works on it".
    expect(
      leftToOthersLines([
        { id: "a", title: t, by: "", why: "needs_files" },
        { id: "b", title: "Add the team list", by: "", why: "same_work" },
      ]),
    ).toEqual([
      `"${t}" waits for another Forerunner's pull request to be merged.`,
      `"Add the team list" waits for another Forerunner's pull request, which does the same work.`,
    ]);
  });
});

/**
 * w8h-github-work-rest, wave 8 (W8g-ghw2-title): the waits' lines quote a long title shortened as
 * the other log lines do (`oneLine(title, 60)`), so a very long title never makes the log line or
 * the result long.
 */
describe("w8h-github-work-rest, wave 8: a long title is shortened in the waits' lines (W8g-ghw2-title)", () => {
  it("every line that quotes the title quotes oneLine(title, 60)", () => {
    const long =
      "Write the long offline note in offline.md that explains every step of the team's day in full";
    const short = oneLine(long, 60);
    expect(short.length).toBeLessThanOrEqual(60);
    for (const line of [
      githubWaitLine(long),
      prWaitsLine(long),
      prOpenedLine(long, 4),
      prStillWaitsLine(long),
      githubWaitNext(long),
      prWaitsNext(long),
      opensWaitingSentence([long]),
    ]) {
      expect(line).toContain(`"${short}"`);
      expect(line).not.toContain(long);
    }
  });
});
