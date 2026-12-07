import { describe, expect, it } from "vitest";
import { oneLine, waitsForMergeLine } from "../src/loop/status-board-words.ts";
import { sameWorkWaitsLine } from "../src/loop/status-read.ts";
import {
  GITHUB_WAIT_DETAIL,
  GITHUB_WAIT_LABEL,
  githubWaitLine,
  githubWaitNext,
  keptPullRequestsWaiting,
  lastResultBesideNext,
  limitResultNow,
  opensWaitingSentence,
  PR_KEPT_GONE_REASON,
  PR_WAITS_DETAIL,
  PR_WAITS_LABEL,
  PR_WAITS_REASON,
  prKeptGoneLine,
  prLimitLine,
  prLimitNext,
  prLimitReason,
  prLimitResultLines,
  prLimitThereNext,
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

/**
 * w8h-github-words, wave 8 (fixup, review blocking 1; design section 5 rule 5 and the session
 * result's "at a glance"): the result said every task whose pull request waits for GitHub in a
 * sentence of its own, so five such tasks made a first line of about 430 characters; its siblings
 * in the same builder (the pull requests a Start opened, or found GitHub still not answering for)
 * and the tasks that could not begin did the same. Each is one sentence now that names up to
 * three tasks, then "and N more"; one task keeps its sentence as it was.
 */
describe("w8h-github-words, wave 8 (fixup): the result names up to three tasks that wait for GitHub, then 'and N more' (W8g-ghw2-lastresult)", () => {
  const titles = ["Write a.md", "Write b.md", "Write c.md", "Write d.md", "Write e.md"];
  const named = (n: number) => titles.slice(0, n).map((title, i) => ({ id: `t${i}`, title }));
  const resultOf = (outcome: Partial<Parameters<typeof sessionResultLines>[0]["outcome"]>) =>
    sessionResultLines({
      outcome: {
        done: [],
        failed: [],
        needsYou: [],
        leftOver: [],
        waiting: [],
        waitingForDocker: [],
        stopReason: "completed",
        spentChfMicro: 0,
        ...outcome,
      },
      inReview: [],
      leftOutForBudget: [],
      sessionCapChfMicro: 5_000_000,
      openTasks: 0,
    });

  it("five done tasks whose pull requests wait: one sentence, three names and '2 more'", () => {
    const lines = resultOf({ done: named(5), prWaits: named(5), spentChfMicro: 50_000 });
    expect(lines[0]).toBe(
      'Did 5 tasks: "Write a.md", "Write b.md", "Write c.md" and 2 more. "Write a.md", "Write b.md", "Write c.md" and 2 more: their pull requests open at your next Start once GitHub answers.',
    );
    expect(lines.join("\n")).not.toContain("Nothing left.");
  });

  it("two of each: one sentence that names both; one keeps its sentence as it was", () => {
    expect(resultOf({ done: named(2), prWaits: named(2) })[0]).toBe(
      'Did 2 tasks: "Write a.md" and "Write b.md". "Write a.md" and "Write b.md": their pull requests open at your next Start once GitHub answers.',
    );
    expect(resultOf({ done: named(1), prWaits: named(1) })[0]).toBe(
      `Did 1 task: "Write a.md". ${prWaitsNext("Write a.md")}`,
    );
  });

  it("the pull requests a Start opened, or found GitHub still not answering for: one sentence each, at most three names", () => {
    const opened = named(4).map((t, i) => ({ ...t, number: 10 + i }));
    expect(resultOf({ pullRequestsOpened: opened })[0]).toBe(
      'GitHub answered: "Write a.md", "Write b.md", "Write c.md" and 1 more have their pull requests now.',
    );
    expect(resultOf({ pullRequestsOpened: opened.slice(0, 1) })[0]).toBe(
      prOpenedLine("Write a.md", 10),
    );
    expect(resultOf({ pullRequestsWaiting: named(4) })[0]).toBe(
      'GitHub still did not answer: the pull requests of "Write a.md", "Write b.md", "Write c.md" and 1 more open at your next Start once it does.',
    );
    expect(resultOf({ pullRequestsWaiting: named(2) })[0]).toBe(
      'GitHub still did not answer: the pull requests of "Write a.md" and "Write b.md" open at your next Start once it does.',
    );
    expect(resultOf({ pullRequestsWaiting: named(1) })[0]).toBe(prStillWaitsLine("Write a.md"));
  });

  it("tasks that could not begin: one sentence, at most three names, never 'ready to continue'", () => {
    const four = resultOf({ waitsForGitHub: named(4) }).join("\n");
    expect(four).toBe(
      '"Write a.md", "Write b.md", "Write c.md" and 1 more could not begin because GitHub did not answer; they run at your next Start once GitHub answers.',
    );
    expect(resultOf({ waitsForGitHub: named(2) }).join("\n")).toBe(
      '"Write a.md" and "Write b.md" could not begin because GitHub did not answer; they run at your next Start once GitHub answers.',
    );
    expect(resultOf({ waitsForGitHub: named(1) }).join("\n")).toBe(githubWaitLine("Write a.md"));
  });

  it("a long title is shortened in the grouped sentences as in the one-task ones", () => {
    const long =
      "Write the long offline note in offline.md that explains every step of the team's day in full";
    const short = oneLine(long, 60);
    const two = [
      { id: "a", title: long },
      { id: "b", title: "Write b.md" },
    ];
    for (const line of [
      resultOf({ done: two, prWaits: two })[0] ?? "",
      resultOf({ pullRequestsOpened: two.map((t) => ({ ...t, number: 1 })) })[0] ?? "",
      resultOf({ pullRequestsWaiting: two })[0] ?? "",
      resultOf({ waitsForGitHub: two })[0] ?? "",
    ]) {
      expect(line.replace(/^Did 2 tasks: "[^"]*" and "[^"]*"\. /, "")).toContain(`"${short}"`);
      expect(line.replace(/^Did 2 tasks: "[^"]*" and "[^"]*"\. /, "")).not.toContain(long);
    }
  });

  // live-early fixup 4 (W8j-stf-sourcewords): a done task whose pull request GitHub's limit
  // refused at its accept is in `prWaits` (it waits to open) and in `pullRequestsWaiting` with the
  // limit: the result says the limit's line once, never also "once GitHub answers", and never
  // "Nothing left." while it waits. A task kept for GitHub to answer keeps its own line.
  it("a done task held by GitHub's limit: its limit line once, no 'once GitHub answers' line for it, no 'Nothing left.'", () => {
    const clause = "GitHub's limit on changes is reached until 7 December 11:24";
    const [a, b] = named(2);
    if (!a || !b) throw new Error("two tasks");
    const one = resultOf({
      done: [a],
      prWaits: [a],
      pullRequestsWaiting: [{ ...a, limit: clause }],
      spentChfMicro: 10_000,
    }).join("\n");
    expect(one).toBe(
      `Did 1 task: "Write a.md". ${clause}, so the pull request of "Write a.md" did not open: it opens at your next Start once the limit lifts.\nCHF 0.01.`,
    );
    const both = resultOf({
      done: [a, b],
      prWaits: [a, b],
      pullRequestsWaiting: [{ ...a, limit: clause }],
    }).join("\n");
    expect(both).toBe(
      `Did 2 tasks: "Write a.md" and "Write b.md". ${clause}, so the pull request of "Write a.md" did not open: it opens at your next Start once the limit lifts. ${prWaitsNext("Write b.md")}`,
    );
  });

  // live-early fixup 4, the sweep (W8j-stf-sourcewords): "Nothing left." counts every done task
  // whose pull request waits to open, an earlier session's too (`prsWaitingToOpen`, read by
  // `keptPullRequestsWaiting`): for GitHub to answer and for its limit to lift, never another
  // reason. Before, only this session's own (`prWaits`).
  it("'Nothing left.' is not said while an earlier session's done task waits to open its pull request, for GitHub or for its limit", () => {
    const lifts = "GitHub's limit on changes lifts at 7 December 11:24";
    const tasks = [
      { id: "a", status: "done", reason: PR_WAITS_REASON },
      { id: "b", status: "done", reason: prLimitReason(lifts) },
      { id: "c", status: "done", reason: PR_KEPT_GONE_REASON },
      { id: "d", status: "done", reason: "" },
      { id: "e", status: "ready", reason: PR_WAITS_REASON },
    ];
    expect(keptPullRequestsWaiting(tasks).map((t) => t.id)).toEqual(["a", "b"]);
    const [a] = named(1);
    if (!a) throw new Error("a task");
    const lines = (prsWaitingToOpen: number) =>
      sessionResultLines({
        outcome: {
          done: [a],
          failed: [],
          needsYou: [],
          leftOver: [],
          waiting: [],
          waitingForDocker: [],
          stopReason: "completed",
          spentChfMicro: 10_000,
        },
        inReview: [],
        leftOutForBudget: [],
        sessionCapChfMicro: 5_000_000,
        openTasks: 0,
        prsWaitingToOpen,
      }).join("\n");
    expect(lines(1)).toBe('Did 1 task: "Write a.md".\nCHF 0.01.');
    expect(lines(0)).toBe('Did 1 task: "Write a.md".\nNothing left. CHF 0.01.');
  });

  // live-early fixup 4, the sweep (W8j-stf-sourcewords): a stored limit sentence read when shown
  // (`keptWorkGoneNow`), as the "once GitHub answers" one is: gone work never promised, work kept
  // on the other computer opens at a Start there, a name it does not know left as written.
  it("a stored limit sentence read now: gone, there, here, grouped, after a Did line", () => {
    const clause = "GitHub's limit on changes is reached until 7 December 11:24";
    const at = { "Write a.md": "gone", "Write b.md": "there", "Write c.md": "here" } as const;
    const whereOf = (name: string) => {
      const title = name.replace(/^"|"$/g, "") as keyof typeof at;
      return at[title] ? { title, at: at[title] } : null;
    };
    const line = (t: string) => prLimitLine(t, clause);
    expect(limitResultNow(`Did 1 task: "Write a.md". ${line("Write a.md")}`, whereOf)).toBe(
      'Did 1 task: "Write a.md". The work kept here for GitHub is not on this computer any more, so no pull request opens. Redo does it again.',
    );
    expect(
      limitResultNow(`Did 2 tasks: "Write a.md" and "Write d.md". ${line("Write a.md")}`, whereOf),
    ).toBe(`Did 2 tasks: "Write a.md" and "Write d.md". ${prKeptGoneLine("Write a.md")}`);
    expect(limitResultNow(line("Write b.md"), whereOf)).toBe(
      `${clause}, so the pull request of "Write b.md" did not open: it opens at a Start on your other computer once the limit lifts.`,
    );
    expect(limitResultNow(line("Write c.md"), whereOf)).toBe(line("Write c.md"));
    expect(limitResultNow(line("Write d.md"), whereOf)).toBe(line("Write d.md"));
    const [grouped] = prLimitResultLines(
      ["Write a.md", "Write b.md", "Write c.md"].map((title) => ({ title, limit: clause })),
    );
    if (!grouped) throw new Error("a grouped line");
    expect(limitResultNow(grouped, whereOf)).toBe(
      `${line("Write c.md")} ${clause}, so the pull request of "Write b.md" did not open: it opens at a Start on your other computer once the limit lifts. ${prKeptGoneLine("Write a.md")}`,
    );
    // Beside Next, a sentence read there is said short too (`lastResultBesideNext`).
    expect(
      lastResultBesideNext(limitResultNow(line("Write b.md"), whereOf), [
        prLimitThereNext("Write b.md", "GitHub's limit on changes lifts at 7 December 11:24"),
      ]),
    ).toBe(`"Write b.md": its pull request waits for GitHub's limit to lift.`);
  });

  // live-early fixup 4 (W8j-stf-sourcewords, design section 5 rule 9): beside Next, which says
  // when a limit-held pull request opens, the Overview's Last result says the wait once and short,
  // as it does for a pull request that waits for GitHub to answer.
  it("the Last result beside Next: a limit line Next says is short, after a Did line and alone, one and grouped, here and there", () => {
    const clause = "GitHub's limit on changes is reached until 7 December 11:24";
    const lifts = "GitHub's limit on changes lifts at 7 December 11:24";
    const [a, b] = named(2);
    if (!a || !b) throw new Error("two tasks");
    const one = resultOf({
      done: [a],
      prWaits: [a],
      pullRequestsWaiting: [{ ...a, limit: clause }],
      spentChfMicro: 10_000,
    }).join("\n");
    expect(lastResultBesideNext(one, [prLimitNext(a.title, lifts)])).toBe(
      `Did 1 task: "Write a.md". Its pull request waits for GitHub's limit to lift.\nCHF 0.01.`,
    );
    // On the computer that did not keep the work, Next says so; the short form is true there too.
    expect(lastResultBesideNext(one, [prLimitThereNext(a.title, lifts)])).toBe(
      `Did 1 task: "Write a.md". Its pull request waits for GitHub's limit to lift.\nCHF 0.01.`,
    );
    // Next does not say this task's wait for the limit: the result keeps its whole sentence.
    expect(lastResultBesideNext(one, [prWaitsNext(a.title)])).toBe(one);
    expect(lastResultBesideNext(one, [prLimitNext("Write c.md", lifts)])).toBe(one);
    expect(lastResultBesideNext(one, [])).toBe(one);
    // One limited and one waiting for GitHub to answer: each said short, by its own Next line.
    const both = resultOf({
      done: [a, b],
      prWaits: [a, b],
      pullRequestsWaiting: [{ ...a, limit: clause }],
    }).join("\n");
    expect(lastResultBesideNext(both, [prLimitNext(a.title, lifts), prWaitsNext(b.title)])).toBe(
      `Did 2 tasks: "Write a.md" and "Write b.md". "Write a.md": its pull request waits for GitHub's limit to lift. "Write b.md": its pull request waits for GitHub.`,
    );
    // A Start's result with no Did line (the kept pull request alone), on reads, a few minutes.
    const alone = prLimitLine(a.title, "GitHub's limit on reads is reached for a few minutes");
    expect(
      lastResultBesideNext(alone, [prLimitNext(a.title, "GitHub's limit on reads lifts")]),
    ).toBe(`"Write a.md": its pull request waits for GitHub's limit to lift.`);
    // Two held by the same limit: one grouped sentence, short beside Next when Next says both.
    const [grouped] = prLimitResultLines([
      { title: a.title, limit: clause },
      { title: b.title, limit: clause },
    ]);
    if (!grouped) throw new Error("a grouped line");
    const next = [prLimitNext(a.title, lifts), prLimitNext(b.title, lifts)];
    expect(
      lastResultBesideNext(`Did 2 tasks: "Write a.md" and "Write b.md". ${grouped}`, next),
    ).toBe(
      `Did 2 tasks: "Write a.md" and "Write b.md". Their pull requests wait for GitHub's limit to lift.`,
    );
    expect(lastResultBesideNext(grouped, next)).toBe(
      `"Write a.md" and "Write b.md": their pull requests wait for GitHub's limit to lift.`,
    );
    // Next says only one of the two: the grouped sentence stays whole.
    expect(lastResultBesideNext(grouped, [prLimitNext(a.title, lifts)])).toBe(grouped);
  });

  // live-early fixup 5 (W8j-stf-sourcewords): four or more tasks held by one limit make the
  // grouped sentence that names three, then "and N more" (`prLimitResultLines`). Its readers
  // never matched it (the names had to end on a quote right before " did not open"), so beside
  // Next it was said whole a second time. Now it is said short, as the "once GitHub answers" one.
  it("the Last result beside Next: a limit sentence of three names and 'N more' is short, after a Did line that lists the same tasks and alone", () => {
    const clause = "GitHub's limit on changes is reached until 7 December 11:24";
    const lifts = "GitHub's limit on changes lifts at 7 December 11:24";
    const five = named(5);
    const [grouped] = prLimitResultLines(five.map((t) => ({ title: t.title, limit: clause })));
    expect(grouped).toBe(
      `${clause}, so the pull requests of "Write a.md", "Write b.md", "Write c.md" and 2 more did not open: they open at your next Start once the limit lifts.`,
    );
    if (!grouped) throw new Error("a grouped line");
    // Next names three, then "and 2 more" (its own cap of three).
    const next = [...five.slice(0, 3).map((t) => prLimitNext(t.title, lifts)), "and 2 more"];
    expect(lastResultBesideNext(grouped, next)).toBe(
      `"Write a.md", "Write b.md", "Write c.md" and 2 more: their pull requests wait for GitHub's limit to lift.`,
    );
    const did = 'Did 5 tasks: "Write a.md", "Write b.md", "Write c.md" and 2 more. ';
    expect(lastResultBesideNext(`${did}${grouped}\nCHF 0.05.`, next)).toBe(
      `${did}Their pull requests wait for GitHub's limit to lift.\nCHF 0.05.`,
    );
    // The result's own builder says it so: the same text as `prLimitResultLines`, read the same.
    const result = resultOf({
      done: five,
      prWaits: five,
      pullRequestsWaiting: five.map((t) => ({ ...t, limit: clause })),
      spentChfMicro: 50_000,
    }).join("\n");
    expect(result).toBe(`${did}${grouped}\nCHF 0.05.`);
    // On the computer that did not keep the work, Next says so; the short form is true there too.
    const there = [...five.slice(0, 3).map((t) => prLimitThereNext(t.title, lifts)), "and 2 more"];
    expect(lastResultBesideNext(grouped, there)).toBe(lastResultBesideNext(grouped, next));
    // Next does not say each named task's wait for the limit: the sentence stays whole.
    expect(lastResultBesideNext(grouped, next.slice(0, 2))).toBe(grouped);
    expect(
      lastResultBesideNext(
        grouped,
        five.slice(0, 3).map((t) => prWaitsNext(t.title)),
      ),
    ).toBe(grouped);
  });

  // live-early fixup 5 (W8j-stf-sourcewords): the same sentence read now (`keptWorkGoneNow`). The
  // tasks it does not name were kept by the same session, so they are on the same computer as the
  // named ones and in the same state: gone when every named one is gone, else they still wait with
  // the named ones that wait. Before, it was never read (the names did not match), and once it
  // matched, every named one gone made 'so the pull requests of  and 1 more did not open'.
  it("a stored limit sentence of three names and 'N more' read now: all gone, some gone, there, after a Did line", () => {
    const clause = "GitHub's limit on changes is reached until 7 December 11:24";
    const four = named(4);
    const [grouped] = prLimitResultLines(four.map((t) => ({ title: t.title, limit: clause })));
    if (!grouped) throw new Error("a grouped line");
    const whereOf =
      (at: Record<string, "here" | "there" | "gone">) =>
      (name: string): { title: string; at: "here" | "there" | "gone" } | null => {
        const title = name.replace(/^"|"$/g, "");
        const where = at[title];
        return where ? { title, at: where } : null;
      };
    const allGone = whereOf({ "Write a.md": "gone", "Write b.md": "gone", "Write c.md": "gone" });
    expect(limitResultNow(grouped, allGone)).toBe(
      '"Write a.md", "Write b.md", "Write c.md" and 1 more: the work kept here for GitHub is not on this computer any more, so no pull requests open; Redo does them again.',
    );
    // Right after a Did line that lists the same tasks: named once, there.
    const did = 'Did 4 tasks: "Write a.md", "Write b.md", "Write c.md" and 1 more. ';
    expect(limitResultNow(`${did}${grouped}`, allGone)).toBe(
      `${did}Their work kept here for GitHub is not on this computer any more, so no pull requests open; Redo does them again.`,
    );
    // One gone: the other two named and the one not named still wait (three in all).
    const oneGone = whereOf({ "Write a.md": "gone", "Write b.md": "here", "Write c.md": "here" });
    expect(limitResultNow(grouped, oneGone)).toBe(
      `${clause}, so the pull requests of "Write b.md", "Write c.md" and 1 more did not open: they open at your next Start once the limit lifts. ${prKeptGoneLine("Write a.md")}`,
    );
    // Two gone: one named and the one not named still wait.
    const twoGone = whereOf({ "Write a.md": "gone", "Write b.md": "gone", "Write c.md": "here" });
    expect(limitResultNow(grouped, twoGone)).toBe(
      `${clause}, so the pull requests of "Write c.md" and 1 more did not open: they open at your next Start once the limit lifts. "Write a.md" and "Write b.md": the work kept here for GitHub is not on this computer any more, so no pull requests open; Redo does them again.`,
    );
    // Kept on the other computer: all of them open at a Start there.
    const allThere = whereOf({
      "Write a.md": "there",
      "Write b.md": "there",
      "Write c.md": "there",
    });
    expect(limitResultNow(grouped, allThere)).toBe(
      `${clause}, so the pull requests of "Write a.md", "Write b.md", "Write c.md" and 1 more did not open: they open at a Start on your other computer once the limit lifts.`,
    );
    // All waiting here: left as written.
    const allHere = whereOf({ "Write a.md": "here", "Write b.md": "here", "Write c.md": "here" });
    expect(limitResultNow(grouped, allHere)).toBe(grouped);
    // A name it does not know: left as written.
    expect(limitResultNow(grouped, whereOf({ "Write a.md": "gone" }))).toBe(grouped);
    // Never an empty list of names, whatever is gone.
    for (const at of [allGone, oneGone, twoGone, allThere]) {
      expect(limitResultNow(`${did}${grouped}`, at)).not.toMatch(/of {2}and|of and|"" and/);
    }
  });
});

/**
 * w8j-start-truth, wave 8 (W8i-ma-dialogopens): the Start dialog's sentence after what the
 * session runs, for the kept pull requests its start opens too (exact text, at most three named).
 */
describe("w8j-start-truth, wave 8: the sentence for the kept pull requests a Start opens beside its work (W8i-ma-dialogopens)", () => {
  it("one, two and five kept, and a long title shortened as every waiting line shortens it", async () => {
    const { opensAlsoSentence } = await import("../src/session/github-wait.ts");
    expect(opensAlsoSentence(["Write the offline note in offline.md"])).toBe(
      'It also opens the waiting pull request of "Write the offline note in offline.md" if GitHub answers; that costs nothing.',
    );
    expect(opensAlsoSentence(["A", "B"])).toBe(
      'It also opens the waiting pull requests of "A" and "B" if GitHub answers; that costs nothing.',
    );
    expect(opensAlsoSentence(["A", "B", "C", "D", "E"])).toBe(
      'It also opens the waiting pull requests of "A", "B", "C" and 2 more if GitHub answers; that costs nothing.',
    );
    const long =
      "Write the long offline note in offline.md that explains every step of the team's day in full";
    expect(opensAlsoSentence([long])).toContain(`"${oneLine(long, 60)}"`);
    expect(opensAlsoSentence([long])).not.toContain(long);
  });
});
