import { describe, expect, it } from "vitest";
import { reviewStopWords } from "../src/daemon/task-display.ts";
import { budgetPauseLabelOf } from "../src/daemon/task-words.ts";
import { sessionView } from "../src/daemon/views.ts";
import { budgetStopTitle } from "../src/session/budget-card.ts";
import { isNewsLine, sessionResultLines, stopWords } from "../src/session/result.ts";
import {
  blockedOfHandoff,
  budgetStopReasonOf,
  endedStatusText,
  endWordsReason,
  endWordsReasonOfHandoff,
  isBudgetStopReason,
  lineLevelOf,
  lineSentence,
  lineSettingsLink,
  lineStopReasonOf,
  outerLineLogText,
  sessionStatusText,
} from "../src/session/stop-words.ts";

/**
 * A session that finished with tasks waiting for the person is not "Done" (wave 1 handoff):
 * the session page's badge read "Done" for a session whose task failed or needs an answer.
 */
describe("session status words", () => {
  it("'Ended: 1 task needs you' when it completed with a task waiting for the person", () => {
    expect(endedStatusText("completed", "completed", 1)).toBe("Ended: 1 task needs you");
    expect(endedStatusText("completed", "completed", 2)).toBe("Ended: 2 tasks need you");
    expect(endedStatusText("completed", "completed", 0)).toBe("Done");
    // A stop says whose it was, whatever is left.
    expect(endedStatusText("killed", "you", 1)).toBe("Stopped by you");
    expect(endedStatusText("running", null, 3)).toBe("Working");
    // W15B-10 (w15-words): the paused ones are counted apart.
    expect(blockedOfHandoff({ blocked: ["t1", "t2"] })).toEqual({ needYou: 2, paused: 0 });
    expect(blockedOfHandoff(null)).toEqual({ needYou: 0, paused: 0 });
  });

  it("the session view carries it", () => {
    const view = sessionView(
      {
        id: "s1",
        agent_id: "a1",
        project_id: "p1",
        trigger: "manual",
        status: "completed",
        started_at: "2026-11-01T10:00:00Z",
        ended_at: "2026-11-01T10:05:00Z",
        budget_cap_usd_micro: 5_000_000,
        spent_usd_micro: 100_000,
        step_cap: 200,
        steps: 12,
        summary: '"Style the page" needs your decision (Inbox).',
        handoff: { stop_reason: "completed", blocked: ["t1"] },
        runner: "pc",
      } as never,
      "Alice",
    );
    expect(view.statusText).toBe("Ended: 1 task needs you");
  });
});

/**
 * Review of budget-stop (ADR 0112): a task paused at the month's cap, the project's budget or the
 * subscription's share ends its session, and the session said "Stopped: the budget is used" and
 * "The session's budget is used." though its own budget was 1% spent. It names the limit.
 */
describe("a session stopped at an outer limit names it (budget-stop)", () => {
  it("each limit has its stop reason; the session's own budget keeps budget_exceeded", () => {
    expect(budgetStopReasonOf("month")).toBe("budget_month");
    expect(budgetStopReasonOf("project")).toBe("budget_project");
    expect(budgetStopReasonOf("plan")).toBe("budget_plan");
    expect(budgetStopReasonOf("session")).toBe("budget_exceeded");
    for (const r of ["budget_exceeded", "budget_month", "budget_project", "budget_plan"])
      expect(isBudgetStopReason(r), r).toBe(true);
    expect(isBudgetStopReason("budget_finish_current")).toBe(false);
    expect(isBudgetStopReason("you")).toBe(false);
  });

  it("the status, the result's line and a stopped review say the limit", () => {
    expect(endedStatusText("stopped", "budget_month", 1)).toBe(
      "Ended before this month's cap ran out",
    );
    expect(endedStatusText("stopped", "budget_project", 0)).toBe(
      "Ended before the project's budget ran out",
    );
    expect(endedStatusText("stopped", "budget_plan", 0)).toBe(
      "Ended before your Claude subscription's share ran out",
    );
    expect(endedStatusText("stopped", "budget_exceeded", 0)).toBe("Stopped: the budget is used");
    expect(stopWords("budget_month", { stopCapUsdMicro: 230_000 })).toBe(
      "Ended before this month's cap of $0.23 ran out.",
    );
    expect(stopWords("budget_month")).toBe("Ended before this month's cap ran out.");
    expect(stopWords("budget_project", { stopCapUsdMicro: 400_000 })).toBe(
      "Ended before the project's budget of $0.40 ran out.",
    );
    expect(stopWords("budget_plan")).toBe(
      "Ended before the share of your Claude subscription that Forerunner may use ran out.",
    );
    expect(stopWords("budget_exceeded")).toBe("The session's budget is used.");
    expect(reviewStopWords({ status: "in_review" }, "budget_month")).toBe(
      "the session ended before this month's cap ran out",
    );
    const lines = sessionResultLines({
      outcome: {
        done: [],
        failed: [],
        needsYou: [{ id: "t1", title: "Write the manual" }],
        leftOver: [],
        waiting: [],
        waitingForDocker: [],
        stopReason: "budget_month",
        stopCapUsdMicro: 230_000,
        spentUsdMicro: 40_000,
      },
      inReview: [],
      leftOutForBudget: [],
      sessionCapUsdMicro: 5_000_000,
      openTasks: 1,
    });
    expect(lines).toEqual([
      '"Write the manual" needs your decision (Inbox).',
      "Ended before this month's cap of $0.23 ran out. $0.04.",
    ]);
    // News: the Update says it (it is not only money and a stop the person made).
    expect(isNewsLine(lines[1] ?? "")).toBe(true);
  });
});

describe("w8-l4-leftovers, wave 8: no 'budget used' sentence while room is left (L4i-left-30)", () => {
  const facts = (stopReason: string, workLeftUsdMicro: number) => ({
    outcome: {
      done: [],
      failed: [],
      needsYou: [],
      leftOver: [],
      waiting: [],
      waitingForDocker: [],
      stopReason,
      spentUsdMicro: 300_000,
    },
    inReview: [],
    leftOutForBudget: [
      { id: "t4", title: "About page", estimateUsdMicro: 430_000, reason: "after_others" as const },
    ],
    sessionCapUsdMicro: 5_000_000,
    workBudgetUsdMicro: 4_000_000,
    workLeftUsdMicro,
    openTasks: 2,
  });

  it("a larger task's pause that ended the session with room left never says the budget was used", () => {
    const text = sessionResultLines(facts("budget_project", 3_700_000)).join("\n");
    expect(text).toContain(
      'Left for next time: "About page" (about $0.43); it did not fit this session\'s work budget after the tasks before it.',
    );
    expect(text).not.toMatch(/was used/);
  });

  it("a session its own budget ended still says so", () => {
    expect(sessionResultLines(facts("budget_exceeded", 3_700_000)).join("\n")).toContain(
      'Left for next time: "About page" (about $0.43); this session\'s $5.00 was used.',
    );
  });

  // w8-l4-leftovers-chat (W8b-left-9 (c)): a session that completed with room left goes through
  // the same condition: no 'was used' while room is left, and 'was used' once less than a
  // cent of its work budget is left.
  it("a session that completed with room left never says the budget was used; one with less than a cent left does", () => {
    const roomy = sessionResultLines(facts("completed", 3_700_000)).join("\n");
    expect(roomy).toContain(
      'Left for next time: "About page" (about $0.43); it did not fit this session\'s work budget after the tasks before it.',
    );
    expect(roomy).not.toMatch(/was used/);
    expect(sessionResultLines(facts("completed", 4_000)).join("\n")).toContain(
      'Left for next time: "About page" (about $0.43); this session\'s $5.00 was used.',
    );
  });
});

describe("w8-l4-leftovers, wave 8: one wording for a task whose review waits (L4i-left-31)", () => {
  it("a session that ended with a done task whose review waits says so, never 'paused'", () => {
    const handoff = { blocked: ["t1", "t2"], paused: ["t1", "t2"], review_waits: ["t2"] };
    expect(blockedOfHandoff(handoff)).toEqual({ needYou: 0, paused: 1, reviewWaits: 1 });
    expect(endedStatusText("completed", "completed", blockedOfHandoff(handoff))).toBe(
      "Ended: 1 paused, 1 review waits for room",
    );
    expect(
      endedStatusText("completed", "completed", { needYou: 0, paused: 0, reviewWaits: 2 }),
    ).toBe("Ended: 2 reviews wait for room");
    // A handoff of before (no review_waits) reads as it did.
    expect(blockedOfHandoff({ blocked: ["t1"], paused: ["t1"] })).toEqual({
      needYou: 0,
      paused: 1,
    });
    // fixup-w8-l4-leftovers: a row written before review_waits keeps the fact in its outcome
    // (L4-money-111's `reviewWaits` on the paused task): its badge says it the same way.
    const older = {
      blocked: ["t1"],
      paused: ["t1"],
      outcome: {
        done: [],
        failed: [],
        needsYou: [],
        paused: [{ id: "t1", title: "Write the footer", limit: "its budget", reviewWaits: true }],
      },
    };
    expect(endedStatusText("completed", "completed", blockedOfHandoff(older))).toBe(
      "Ended: 1 review waits for room",
    );
  });
});

/**
 * fixup-w8-l4-leftovers, wave 8 (L4i-left-28, the review's blocking item 2): a pause under an
 * outer limit says "paused before it ran out" while some of it is left (what the task spent is
 * below it), wrap-up or hard stop alike, and "paused at it" only once the spend reached it; the
 * session's badge, end line and result follow the session's own spend the same way. Before, a
 * hard stop read '"X" paused at the project's budget of $0.06' with half of it unspent, beside
 * "Ended before the project's budget of $0.06 ran out.".
 */
describe("w8-l4-leftovers, wave 8: one wording for a pause under an outer limit (L4i-left-28)", () => {
  const task = { title: "Write the heron page" };
  const stop = (spentUsdMicro: number) => ({
    capUsdMicro: 60_000,
    spentUsdMicro,
    source: "project" as const,
    specialist: "coder",
    stoppedBy: "budget" as const,
  });
  it("the card's title and the task's row: before it ran out while some is left, at it once spent", () => {
    expect(budgetStopTitle(task, stop(30_000))).toBe(
      '"Write the heron page" paused before the project\'s budget ran out',
    );
    expect(budgetStopTitle(task, stop(67_000))).toBe(
      '"Write the heron page" paused at the project\'s budget of $0.06',
    );
    expect(budgetStopTitle(task, { ...stop(1_000), source: "month", capUsdMicro: 100_000 })).toBe(
      '"Write the heron page" paused before this month\'s cap ran out',
    );
    expect(budgetStopTitle(task, { ...stop(1_000), source: "plan" })).toBe(
      '"Write the heron page" paused before your Claude subscription\'s share ran out',
    );
    // A limit Continue lifts keeps its own words (its budget, the session's budget).
    expect(budgetStopTitle(task, { ...stop(1_000), source: "task_budget" })).toBe(
      '"Write the heron page" paused at its budget of $0.06',
    );
    const card = (spent: number) => ({
      key: "task:budget_stop",
      source: "project",
      stopped_by: "budget",
      cap_usd_micro: 60_000,
      spent_usd_micro: spent,
    });
    expect(budgetPauseLabelOf(card(30_000))).toBe("Paused before the project's budget ran out");
    expect(budgetPauseLabelOf(card(67_000))).toBe("Paused at the project's budget");
  });
  it("the session's badge and result line: ended before it ran out, stopped at it once spent", () => {
    expect(sessionStatusText("stopped", "budget_project")).toBe(
      "Ended before the project's budget ran out",
    );
    expect(sessionStatusText("stopped", "budget_project", true)).toBe(
      "Stopped at the project's budget",
    );
    expect(stopWords("budget_project", { stopCapUsdMicro: 60_000, spentUsdMicro: 30_000 })).toBe(
      "Ended before the project's budget of $0.06 ran out.",
    );
    expect(stopWords("budget_project", { stopCapUsdMicro: 60_000, spentUsdMicro: 67_000 })).toBe(
      "Stopped at the project's budget of $0.06.",
    );
  });
  it("a limit that was passed: the step that ran past it, else what is spent already (the review of 2026-12-23)", () => {
    const at = { stopCapUsdMicro: 650_000 };
    expect(
      stopWords("budget_month", { ...at, spentUsdMicro: 300_000, stopUsedUsdMicro: 690_000 }),
    ).toBe(
      "Stopped at this month's cap of $0.65, $0.04 over it: a step already running was still paid.",
    );
    // Lowered below what earlier sessions had spent: this one spent nothing, no step of it ran.
    expect(
      stopWords("budget_project", { ...at, spentUsdMicro: 0, stopUsedUsdMicro: 5_000_000 }),
    ).toBe("Stopped at the project's budget of $0.65: $5.00 is spent already.");
    // Lowered while it worked, below what it had spent itself.
    expect(
      stopWords("budget_project", {
        ...at,
        spentUsdMicro: 2_000_000,
        stopUsedUsdMicro: 2_000_000,
        stopLimitLowered: true,
      }),
    ).toBe("Stopped at the project's budget of $0.65: $2.00 is spent already.");
    // Reached to the cent: nothing to explain.
    expect(stopWords("budget_month", { ...at, spentUsdMicro: 0, stopUsedUsdMicro: 650_900 })).toBe(
      "Stopped at this month's cap of $0.65.",
    );
  });
});

// w8h-words-redo, wave 8 (W8g-sm2-badge): a Start whose only work was opening kept work's pull
// requests while GitHub still did not answer reads "Ended": its result line ("GitHub still did not
// answer: ...") says why once. Any other session that ran nothing keeps "Ended: nothing could
// run". The route case is real-daemon-github-waits.test.ts "w8g-start-money, wave 8: the start
// check offers the Start that opens a waiting pull request" (the badge, the Sessions row and the
// end line).
describe("w8h-words-redo, wave 8: the badge of a Start that only waited for GitHub (W8g-sm2-badge)", () => {
  it("'Ended' for that end only", () => {
    const kept = {
      stop_reason: "nothing_runnable",
      outcome: { pullRequestsWaiting: [{ id: "t1", title: "Write the hours" }] },
    };
    expect(endedStatusText("completed", endWordsReasonOfHandoff(kept), 0)).toBe("Ended");
    expect(
      endedStatusText("completed", endWordsReasonOfHandoff({ stop_reason: "nothing_runnable" }), 0),
    ).toBe("Ended: nothing could run");
    expect(sessionStatusText("completed", endWordsReason("nothing_runnable", 0))).toBe(
      "Ended: nothing could run",
    );
    expect(endWordsReason("completed", 2)).toBe("completed");
  });
});

/**
 * R0-16 (U-116, spec I.5): past 80% of this month's cap, the project's budget or the
 * subscription's share the session finishes its task and starts no new one. Each place says the
 * limit and the way out; none of these is a budget stop (no task paused).
 */
describe("R0-16 (U-116): the 80% line of an outer limit, in words", () => {
  it("each limit has its own stop reason, read back to the limit; none is a budget stop", () => {
    expect(lineStopReasonOf("month")).toBe("budget_month_line");
    expect(lineStopReasonOf("project")).toBe("budget_project_line");
    expect(lineStopReasonOf("plan")).toBe("budget_plan_line");
    for (const level of ["month", "project", "plan"] as const) {
      expect(lineLevelOf(lineStopReasonOf(level))).toBe(level);
      expect(isBudgetStopReason(lineStopReasonOf(level))).toBe(false);
    }
    expect(lineLevelOf("budget_finish_current")).toBeNull();
    expect(lineLevelOf("budget_month")).toBeNull();
  });

  it("the badge, the sentence and the log line name the limit, its amount and the way out", () => {
    expect(sessionStatusText("completed", "budget_month_line")).toBe(
      "Stopped at 80% of this month's cap",
    );
    expect(sessionStatusText("completed", "budget_project_line")).toBe(
      "Stopped at 80% of the project's budget",
    );
    expect(sessionStatusText("completed", "budget_plan_line")).toBe(
      "Stopped at 80% of your Claude subscription's share",
    );
    expect(lineSentence("month", 1_000_000)).toBe(
      "No new task starts past 80% of this month's cap of $1.00: raise it in Settings, or wait for next month.",
    );
    expect(lineSentence("project", 2_500_000, true)).toBe(
      "No new task started past 80% of the project's budget of $2.50: raise it in Settings.",
    );
    // Past the subscription's line nothing goes on by itself (no card, no wake: the tasks are
    // plain ready rows), so the words say what the person does; "it goes on once ..." is the
    // 100% stop's, whose paused card does wait for the reset. The share is the month's (its
    // allowance is per month, Settings -> Claude subscription allowance), so its way out is that
    // allowance or next month, never a reset of Claude's own usage limit.
    expect(lineSentence("plan", undefined, true)).toBe(
      "No new task started past 80% of your Claude subscription's share: press Start next month, or raise its allowance first.",
    );
    expect(lineSentence("plan", undefined, true)).not.toMatch(/goes on/);
    // It fits whole in the Inbox's Update, which keeps at most 120 characters of what it adds
    // after the gist (result.ts sessionUpdateLine).
    for (const level of ["month", "project", "plan"] as const)
      expect(lineSentence(level, 40_000_000, true).length, level).toBeLessThanOrEqual(120);
    // The log names the tasks that did not start, at most three, then how many more.
    expect(outerLineLogText({ level: "month", capUsdMicro: 1_000_000 }, ["A"])).toBe(
      '"A" did not start: no new task starts past 80% of this month\'s cap of $1.00; raise it in Settings, or wait for next month.',
    );
    expect(
      outerLineLogText({ level: "project", capUsdMicro: 1_000_000 }, ["A", "B", "C", "D", "E"]),
    ).toBe(
      '"A", "B", "C" and 2 more did not start: no new task starts past 80% of the project\'s budget of $1.00; raise it in Settings.',
    );
    expect(outerLineLogText({ level: "plan", capUsdMicro: 1 }, ["A", "B"])).toBe(
      '"A" and "B" did not start: no new task starts past 80% of your Claude subscription\'s share; press Start next month, or raise its allowance first.',
    );
  });

  it("Open Settings goes where the limit is raised", () => {
    expect(lineSettingsLink("month")).toBe("/settings");
    expect(lineSettingsLink("project")).toBe("/settings#other-settings");
  });
});
