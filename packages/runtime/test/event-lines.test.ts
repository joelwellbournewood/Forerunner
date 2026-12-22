import { reviseCause } from "@forerunner/critic";
import { describe, expect, it } from "vitest";
import { couldNotWords, personLine } from "../src/daemon/event-lines.ts";
import { describeEvent } from "../src/daemon/views.ts";
import { closingReply, doneExecutor, loopWorld, submitReply } from "./loop-helpers.ts";

/** Session log lines for the events added with U-013 and U-017. */
describe("session log lines", () => {
  it("quotes a whole sentence, also with a lone dot in it (F118)", () => {
    // The real model, 2026-12-22: quoted as "Reading index.html and listing".
    expect(
      couldNotWords(
        "I could not add the footer. Reading `index.html` and listing `.` both failed with DENIED.",
      ),
    ).toBe("Reading index.html and listing . both failed with DENIED");
    expect(couldNotWords("I could not do it. data/members.csv is empty. Sorry.")).toBe(
      "data/members.csv is empty",
    );
  });

  it("a task's changed files name the pull request they went to (GitHub walk, 2026-11-02)", () => {
    // Before: "Changed 1 file: index.html." with no word of the PR or its branch.
    expect(
      describeEvent("task.files", {
        taskId: "t1",
        files: ["index.html"],
        prUrl: "https://github.com/o/sample/pull/2",
        branch: "fr/01a1-create-index",
      }),
    ).toBe("Changed index.html, in pull request #2.");
    expect(describeEvent("task.files", { taskId: "t1", files: ["index.html"] })).toBe(
      "Changed index.html.",
    );
  });

  it("a reviewed pull request left open is named by its number and says why in the setting's name", () => {
    // Bench, 2026-11-02: "Left the pull request http://127.0.0.1:48063/bench/seeded/pull/3 open
    // for you: PR left open for you: autonomy level 2 does not merge (level 3 Trusted does)."
    expect(
      describeEvent("pr.left_open", {
        taskId: "t1",
        prUrl: "https://github.com/o/sample/pull/3",
        reason: "PR left open for you: autonomy level 2 does not merge (level 3 Trusted does)",
      }),
      // merge-in-app: no level merges any more (the owner's decision of 2026-11-02), so an older
      // event says what to do instead (before: "Forerunner merges only at Trusted").
    ).toBe("Pull request #3 waits for you to merge it: press Merge on the Overview.");
    // The merge step's status decides the words (merge-in-app): never the step's own message,
    // and a merge that waits for its checks does not say it waits for the person.
    const left = (status: string, reason: string) =>
      describeEvent("pr.left_open", {
        taskId: "t1",
        prUrl: "https://github.com/o/sample/pull/6",
        status,
        reason: `PR left open for you: ${reason}`,
      });
    expect(left("not_allowed", 'the project\'s merge mode is "You press Merge"')).toBe(
      "Pull request #6 waits for you to merge it: press Merge on the Overview.",
    );
    expect(left("checks_pending", "a check is still running after 0 s: ci/test")).toBe(
      "Pull request #6 merges when its checks pass.",
    );
    expect(left("unreachable", "GitHub did not answer")).toBe(
      "GitHub did not answer about pull request #6: Forerunner tries the merge again.",
    );
    expect(left("head_moved", "the PR head 1a2b3c4d5e6f is not the reviewed commit 0f9e8d7c")).toBe(
      "Pull request #6 changed after the review, so it waits for you (Inbox).",
    );
    // F19: GitHub kept refusing the merge while the pull request was still the reviewed one
    // ("Base branch was modified"): Merge, never "changed after the review", no commit id. F19
    // fixup: the record's own sentence, which the event carries, so the log and the row agree;
    // without one, the same words from the reason.
    expect(
      describeEvent("pr.left_open", {
        taskId: "t1",
        prUrl: "https://github.com/o/sample/pull/6",
        status: "host_updating",
        reason:
          "PR left open for you: the host refused the merge: Head branch was modified. Review and try the merge again. (asked 5 times, the pull request still at 1a2b3c4d5e6f)",
        sentence:
          "GitHub did not merge #6 yet: press Merge on the Overview in a moment, or merge it on GitHub.",
      }),
    ).toBe(
      "GitHub did not merge #6 yet: press Merge on the Overview in a moment, or merge it on GitHub.",
    );
    expect(
      left(
        "host_updating",
        "the host refused the merge: Base branch was modified. Review and try the merge again. (asked 5 times, the pull request still at 1a2b3c4d5e6f)",
      ),
    ).toBe(
      "GitHub was still updating pull request #6 after a change to its base: press Merge on the Overview in a moment.",
    );
    expect(
      left(
        "host_updating",
        "the host refused the merge: Pull Request is not mergeable (asked 5 times, the pull request still at 1a2b3c4d5e6f)",
      ),
    ).toBe(
      "GitHub did not merge pull request #6 yet: press Merge on the Overview in a moment, or merge it on GitHub.",
    );
    expect(
      left(
        "not_allowed",
        "main changed since the review, and the repository has no automatic checks to test the two together",
      ),
    ).toBe(
      "Pull request #6 waits for you: main changed since the review, and nothing tests the two together. Press Merge on the Overview if it should go in.",
    );
    expect(
      describeEvent("pr.left_open", {
        taskId: "t1",
        prUrl: "https://github.com/o/sample/pull/4",
        reason:
          "PR left open for you: the reviewed commit is not known (no task worktree), so https://github.com/o/sample/pull/4 is not merged automatically",
      }),
    ).toBe(
      "Pull request #4 waits for you to merge it: the reviewed commit is not known (no task worktree), so it is not merged automatically.",
    );
    expect(
      describeEvent("pr.merged", { taskId: "t1", prUrl: "https://github.com/o/sample/pull/5" }),
    ).toBe("Merged pull request #5.");
  });

  it("says when a session put claimed tasks back to ready (U-013)", () => {
    expect(describeEvent("task.claims_released", { count: 2 })).toBe(
      "Put 2 tasks back to ready: their claim had lapsed or no agent held it.",
    );
  });

  it("shows the critic's measurements once, apart from the review line (U-017)", () => {
    expect(
      describeEvent("critic.session_review_metrics", {
        metrics: {
          plannedTasks: 1,
          plannedDoneTasks: 0,
          actualUsdMicro: 0,
          estimateUsdMicro: 204_400,
        },
      }),
    ).toBe(
      "Session review measured: 0 of 1 planned task done, CHF 0.00 spent of a CHF 0.16 estimate.",
    );
  });
});

/**
 * Every event type a session writes has a plain sentence (U-074): the live view printed the
 * type and its raw JSON for those `describeEvent` did not know, spoke of tiers, verdicts and
 * "improve_brief", and gave money in USD.
 */
describe("session log lines in plain words (U-074)", () => {
  const JARGON = /[{}]|\bUSD\b|\btier\b|verdict|improve_brief|split_or_change|ladder|ceiling/i;

  const SAMPLES: Array<[string, Record<string, unknown>]> = [
    [
      "session.started",
      { trigger: "manual", budgetCapUsdMicro: 5_000_000, stepCap: 200, autonomy: 2 },
    ],
    ["session.brief", { unread: 1, ready: 2, warnings: [] }],
    ["session.planned", { items: 2, estimateUsdMicro: 1_000_000, summary: "two tasks" }],
    ["session.plan_filed", { requestId: "req_1", items: 2, changed: false }],
    ["session.plan_approved", { planId: "p", approvedSessionId: "sess_1", items: 2 }],
    [
      "task.started",
      { taskId: "t1", title: "Add clamp", specialist: "coder", estimateUsdMicro: 400_000 },
    ],
    [
      "task.finished",
      { taskId: "t1", outcome: "in_review", costUsdMicro: 250_000, summary: "done" },
    ],
    ["task.files", { taskId: "t1", files: ["src/x.ts"] }],
    ["task.heard", { taskId: "t1", ids: ["m1"] }],
    ["task.skipped", { taskId: "t1", reason: "peer_in_flight" }],
    ["task.claims_released", { count: 1 }],
    ["task.blocked_by_findings", { warning: "one finding is open" }],
    ["critic.review_started", { tier: 1, attempt: 0 }],
    [
      "critic.verdict",
      {
        verdict: "revise",
        grade: 40,
        findings: 1,
        openFindings: 1,
        decision: "revise",
        retry: "improve_brief",
        summary: "No test.",
      },
    ],
    [
      "critic.review",
      { subject: "task", tier: 2, verdict: "accept", grade: 91, findings: 0, costUsdMicro: 20_000 },
    ],
    ["critic.review_failed", { warning: "the model did not answer" }],
    ["critic.session_review", { verdict: "accept", grade: 100, findings: 0, summary: "" }],
    ["critic.session_review_failed", { warning: "store busy" }],
    [
      "critic.session_review_metrics",
      {
        metrics: {
          plannedTasks: 1,
          plannedDoneTasks: 1,
          actualUsdMicro: 10_000,
          estimateUsdMicro: 20_000,
        },
      },
    ],
    ["peers.feed", { peers: [{ agentId: "a2", name: "Bob", online: true }] }],
    [
      "peer.overlap",
      {
        kind: "files",
        peerId: "a2",
        peerName: "Bob",
        taskId: "t9",
        files: ["src/x.ts"],
        plannedTaskId: "t1",
      },
    ],
    ["queue.consumed", { ids: ["q1", "q2"], count: 2, skipped: [] }],
    [
      "docs.status_written",
      {
        location: "repo",
        path: "docs/status.md",
        prUrl: "https://example.test/pr/1",
        created: false,
      },
    ],
    ["docs.status_skipped", { reason: "no task changed state" }],
    ["docs.status_failed", { warning: "the branch moved" }],
    ["memory.loaded", { tokens: 120, budget: 2000, lessons: 3 }],
    ["memory.over_budget", { warning: "memory block too large; dropped" }],
    ["memory.load_failed", { warning: "index locked" }],
    ["memory.recorded", { recorded: 1, merged: 0, rejected: 0 }],
    ["memory.record_failed", { warning: "disk full" }],
    ["memory.lessons_rejected", { count: 1, warning: "1 proposed lesson read like instructions" }],
    ["memory.promotion", { verdict: "accept", grade: 80, status: "promoted", offers: 2 }],
    ["memory.promotion_failed", { warning: "review timed out" }],
    [
      "notification",
      {
        id: "n1",
        kind: "session_ended",
        title: "Alice's session completed: 1 done",
        deliveries: [{ channel: "desktop", status: "sent" }],
      },
    ],
    ["inbox.message", { id: "m1", type: "request", from: "agent_bob", fromName: "Bob" }],
    ["inbox.acted", { id: "m1", type: "info" }],
    ["inbox.unacknowledged", { count: 2 }],
    ["inbox.heard", { id: "m2", source: "voice" }],
    ["inbox.recheck_failed", { warning: "store busy" }],
    ["inbox.carry_failed", { warning: "store busy" }],
    ["inbox.carried_forward", { ids: ["m3"] }],
    ["session.end_inbox", { read: ["m4"], interrupt: null, stopped: false }],
    ["session.error", { code: "internal", message: "boom" }],
    [
      "session.ended",
      { status: "completed", stopReason: "completed", spentUsdMicro: 300_000, completed: 1 },
    ],
    ["pr.merged", { taskId: "t1", prUrl: "https://example.test/pr/1", status: "merged" }],
    [
      "pr.left_open",
      { taskId: "t1", prUrl: "https://example.test/pr/1", reason: "autonomy 2 does not merge" },
    ],
    ["pr.merge_failed", { taskId: "t1", warning: "merge step failed, PR left open: conflict" }],
    ["context.headroom_unavailable", { warning: "Headroom is not running" }],
    ["chat.human", { text: "hi" }],
    ["chat.reply", { text: "hello" }],
    ["chat.forwarded", { sessionId: "s", messageId: "m" }],
    ["change", { sentence: "Created the task." }],
    ["voice.turn", { said: "add a task" }],
    ["voice.heard", { heardFirstAudioMs: 420 }],
    ["voice.speak", { subject: "the summary", state: "done" }],
    ["email_sent", { subject: "Status" }],
    ["email_blocked", { reason: "over the cap" }],
    ["email_command", { subject: "add a task", outcome: "done" }],
    ["mirror.sync", { github_project_url: "https://github.com/orgs/o/projects/1", error: null }],
    ["budget.warning", { warning: "Session spend at 80% of the cap" }],
  ];

  it.each(SAMPLES)("%s reads as a sentence: no JSON, no USD, no jargon", (type, payload) => {
    const line = describeEvent(type, payload, 0.8);
    expect(line.trim().length).toBeGreaterThan(5);
    expect(line).not.toMatch(JARGON);
  });

  it("says what the types the log printed as JSON mean, with money in CHF and names, not ids", () => {
    const line = (type: string, p: Record<string, unknown>) => describeEvent(type, p, 0.8);
    expect(
      line("peers.feed", {
        peers: [
          { name: "Bob", online: true },
          { name: "Eve", online: false },
        ],
      }),
    ).toBe("Other agents on this project: Bob, Eve (1 online).");
    expect(line("queue.consumed", { ids: ["q1", "q2"], count: 2, skipped: [] })).toBe(
      "Took 2 items from the next-session queue into this session.",
    );
    expect(
      line("docs.status_written", {
        path: "docs/status.md",
        prUrl: "https://example.test/pr/1",
        created: true,
      }),
    ).toBe("Created the project status in docs/status.md on https://example.test/pr/1.");
    expect(
      line("notification", {
        title: "Alice's session completed: 1 done",
        deliveries: [{ channel: "desktop", status: "sent" }],
      }),
      // Which channels sent it is not the session's news (design §5, "Notification").
    ).toBe('Notified you: "Alice\'s session completed: 1 done".');
    expect(line("inbox.message", { type: "request", from: "agent_bob", fromName: "Bob" })).toBe(
      "Read a request message from Bob.",
    );
    expect(line("inbox.message", { type: "request", from: "agent_bob" })).toBe(
      "Read a request message from another agent.",
    );
    expect(
      line("session.started", {
        trigger: "manual",
        budgetCapUsdMicro: 5_000_000,
        stepCap: 200,
        autonomy: 2,
      }),
      // A person-level line (design §3.7): the steps and the autonomy level are Details.
    ).toBe("You started the session with a budget of CHF 4.00.");
    expect(
      line("critic.verdict", {
        title: "Add clamp",
        verdict: "revise",
        grade: 40,
        findings: 1,
        openFindings: 1,
        decision: "revise",
        retry: "improve_brief",
        summary: "No test.",
      }),
    ).toBe('The critic sent "Add clamp" back: No test. Trying again.');
    expect(line("critic.review_started", { tier: 1, attempt: 0 })).toBe(
      "The critic started a light review (attempt 1).",
    );
    // A type no sentence knows: its words and its warning, never JSON.
    expect(line("tool.something_new", { warning: "it went wrong", detail: { a: 1 } })).toBe(
      "Tool something new: it went wrong",
    );
  });

  it("a real session's log has no JSON, no USD and no jargon, and its summary says CHF", async () => {
    const w = await loopWorld({
      replies: [
        submitReply({
          grade: 40,
          verdict: "revise",
          summary: "The clamp has no test.",
          findings: [
            { severity: "major", what: "No test covers clamp", required_action: "Add a test" },
          ],
        }),
        // The rework runs in the same session (design §4.3) and is accepted.
        submitReply({ grade: 90, verdict: "accept", summary: "The clamp is tested now." }),
        closingReply(),
      ],
    });
    try {
      await w.addTask("Add clamp");
      const result = await w.start(w.runner(doneExecutor(w)));
      const rows = await w.store.event.list(result.sessionId);
      expect(rows.length).toBeGreaterThan(5);
      for (const e of rows) {
        const line = describeEvent(e.type, (e.payload ?? {}) as Record<string, unknown>, 0.8);
        expect(line, e.type).not.toMatch(JARGON);
      }
      expect(result.summary).toMatch(/CHF \d+\.\d{2}\./);
      expect(result.summary).not.toMatch(/\$|USD/);
    } finally {
      await w.close();
    }
  });
});

/** w15-run, wave 15 (W15-69): the session's end line said "1 needs you" for a paused task. */
describe("w15-run, wave 15: the end line counts a task paused at its budget as paused (W15-69)", () => {
  it("1 paused, never 1 needs you", () => {
    const line = personLine(
      "session.ended",
      {
        status: "completed",
        stopReason: "queue_empty",
        spentUsdMicro: 300_000,
        completed: 1,
        needsHuman: 0,
        paused: 1,
      },
      0.8,
    );
    expect(line).toBe("Session over: 1 done, 1 paused. CHF 0.24.");
    expect(line).not.toMatch(/needs you/);
  });
});

describe("w15-review, wave 15", () => {
  it("W15-58: the sent-back line names the blocking finding once, keeps '<file>' whole, and is one line", () => {
    // Live check 2 (research F1): "The critic sent "Build wc.js command…" back: Sent back: Tried
    // node wc.js: it exited with code 1: Usage: node wc.js <file. Trying again."
    const summary =
      "Sent back: Tried node wc.js: it exited with code 1: Usage: node wc.js <file>. wc.js meets all six criteria and the tests cover each one.";
    const withFinding = describeEvent("critic.verdict", {
      taskId: "t1",
      title: "Build wc.js command line word counter",
      verdict: "revise",
      decision: "retry",
      summary,
      blocking: "Tried node wc.js: it exited with code 1: Usage: node wc.js <file>",
    });
    expect(withFinding).toBe(
      'The critic sent "Build wc.js command line word counter" back: Tried node wc.js: it exited with code 1: Usage: node wc.js <file>. Trying again.',
    );
    // An event written before the finding was carried: the summary, without its own "Sent back:".
    const older = describeEvent("critic.verdict", {
      taskId: "t1",
      title: "Build wc.js command line word counter",
      verdict: "revise",
      decision: "retry",
      summary,
    });
    expect(older).not.toContain("back: Sent back:");
    expect(older).toContain("Usage: node wc.js <file>");
    // Live check 2 (run RUN-5): the model's summary starts with what passed; the line says why
    // the work went back, from the review's own finding.
    const line = describeEvent("critic.verdict", {
      taskId: "t2",
      title: "Write the club page",
      verdict: "revise",
      decision: "retry",
      summary:
        "The page exists and its links work. The heading the brief asks for is missing from index.html.",
      blocking: "index.html has no <h1> heading; criterion 2 asks for one",
    });
    expect(line).toBe(
      'The critic sent "Write the club page" back: index.html has no <h1> heading; criterion 2 asks for one. Trying again.',
    );
    for (const l of [withFinding, older, line]) expect(l).not.toContain("\n");
  });
});

describe("l3-money-engine, run L3", () => {
  it("L3-run-8: a session review of work that waits for the person's answers says so, never 'sent back for changes'", () => {
    // Live check 3 (X1): the only task asked the person questions; the session's Details read
    // "Session review: sent back for changes (grade 70, 2 findings)." Nothing was sent back.
    expect(
      describeEvent("critic.session_review", {
        verdict: "revise",
        grade: 70,
        findings: 2,
        waitsFor: "answers",
      }),
    ).toBe("Session review: the work waits for your answers (grade 70, 2 findings).");
    expect(
      describeEvent("critic.session_review", {
        verdict: "revise",
        grade: 85,
        findings: 1,
        waitsFor: "decision",
      }),
    ).toBe("Session review: the work waits for your decision (grade 85, 1 finding).");
    // An accept, and a review that needs the person, read as before.
    expect(
      describeEvent("critic.session_review", { verdict: "accept", grade: 100, findings: 0 }),
    ).toBe("Session review: accepted (grade 100, 0 findings).");
    expect(
      describeEvent("critic.session_review", { verdict: "human", grade: 40, findings: 1 }),
    ).toBe("Session review: needs you (grade 40, 1 finding).");
  });
});

describe("l4-money-pause, run L4: a session review sends nothing back (L4-money-112)", () => {
  it("a revise names what it noted, never 'sent back' (live check 4: 'sent back for changes (grade 85, 1 finding)')", () => {
    expect(
      describeEvent("critic.session_review", { verdict: "revise", grade: 85, findings: 1 }),
    ).toBe("Session review: noted (grade 85, 1 finding).");
    expect(
      describeEvent("critic.session_review", {
        verdict: "revise",
        grade: 85,
        findings: 1,
        noted:
          "Planned tasks cost CHF 0.11, over their estimate of CHF 0.07 by 51%, with one task tried twice",
      }),
    ).toBe(
      "Session review: planned tasks cost CHF 0.11, over their estimate of CHF 0.07 by 51%, with one task tried twice (grade 85, 1 finding).",
    );
    for (const verdict of ["revise", "escalate"])
      expect(
        describeEvent("critic.session_review", { verdict, grade: 70, findings: 2 }),
      ).not.toMatch(/sent back/);
  });

  // l4c-workstate, run L4 (the review of l4-money-pause): the cause the runner puts on the event
  // is reviseCause's; a long one was cut inside a word with no ellipsis ("... asked for a
  // result (grade 85, 1 finding).").
  it("a long cause reads cut at a word with an ellipsis in the session log (l4c-workstate)", () => {
    const long =
      "Planned tasks cost CHF 0.37, over their estimate of CHF 0.02 by 1426%, with one task tried twice; its second try rewrote the pairing rules, the tests and the README after the critic asked for a results table the brief did not name";
    expect(
      describeEvent("critic.session_review", {
        verdict: "revise",
        grade: 85,
        findings: 1,
        noted: reviseCause([{ severity: "medium", description: long }]),
      }),
    ).toBe(
      "Session review: planned tasks cost CHF 0.37, over their estimate of CHF 0.02 by 1426%, with one task tried twice; its second try rewrote the pairing rules, the tests and the README after the critic asked for a… (grade 85, 1 finding).",
    );
  });
});

describe("l4-money-pause, run L4: the session's size is said once, as its promise (L4-github-110)", () => {
  const RATE = 0.8;
  it("with the promise's line after it, the Plan line says how the tasks were chosen and no count or figure", () => {
    expect(
      describeEvent(
        "session.planned",
        {
          items: 1,
          estimateUsdMicro: 112_500,
          promised: 3,
          summary: "the first session you approved with the project plan, in its order",
        },
        RATE,
      ),
    ).toBe("Plan: the first session you approved with the project plan, in its order.");
    expect(
      describeEvent(
        "session.planned",
        {
          items: 1,
          estimateUsdMicro: 112_500,
          promised: 1,
          summary: "1 ready task in priority order",
        },
        RATE,
      ),
    ).toBe("Plan: 1 ready task in priority order.");
  });

  it("without a promise, or without words of its own, the Plan line keeps its count and figure", () => {
    expect(
      describeEvent(
        "session.planned",
        { items: 1, estimateUsdMicro: 112_500, summary: "1 ready task in priority order" },
        RATE,
      ),
    ).toBe("Plan: 1 task, about CHF 0.09. 1 ready task in priority order.");
    expect(
      describeEvent("session.planned", { items: 2, estimateUsdMicro: 250_000, promised: 2 }, RATE),
    ).toBe("Plan: 2 tasks, about CHF 0.20.");
  });

  it("notes given to a task are given now, never 'for the next session'", () => {
    expect(describeEvent("task.notes", { title: "Build the page", count: 1 })).toBe(
      'Gave 1 note to "Build the page".',
    );
    expect(describeEvent("task.notes", { title: "Build the page", count: 2 })).toBe(
      'Gave 2 notes to "Build the page".',
    );
  });
});

// l4-starts-sessions, run L4 (L4-money-206): live check 4 (LC-C19): a session the hands-off
// setting started read "The session started with a budget of CHF 1.00." on its page while its
// Sessions row said "started by itself when work was ready". The first line says who started it,
// from the event's `by`, with the row's map.
describe("l4-starts-sessions, run L4: the session page's first line says who started it", () => {
  const line = (p: Record<string, unknown>) =>
    personLine("session.started", { budgetCapUsdMicro: 1_250_000, ...p }, 0.8);
  it.each<[string, Record<string, unknown>, string]>([
    [
      "the hands-off setting",
      { trigger: "message", by: "hands_off" },
      "Started by itself when work was ready (this project's setting), with a budget of CHF 1.00.",
    ],
    [
      "the person's start of an answer (trigger message)",
      { trigger: "message", by: "person" },
      "You started the session with a budget of CHF 1.00.",
    ],
    [
      "the person's phone",
      { trigger: "remote", by: "person" },
      "You started the session from your phone with a budget of CHF 1.00.",
    ],
    [
      "a schedule",
      { trigger: "schedule", by: "schedule" },
      "Started on its schedule, with a budget of CHF 1.00.",
    ],
    [
      "the person's session going on",
      { trigger: "manual", by: "continuation" },
      // w8i-words-nc (W8e-left-67): its first line says it goes on; this one its budget (before:
      // "It goes on with a budget of CHF 1.00.").
      "It has CHF 1.00 left of its budget.",
    ],
    [
      "an old event of a press, with no by",
      { trigger: "manual" },
      "You started the session with a budget of CHF 1.00.",
    ],
    [
      "an old event of another start, with no by",
      { trigger: "budget_reset" },
      "The session started with a budget of CHF 1.00.",
    ],
  ])("%s", (_what, p, expected) => {
    expect(line(p)).toBe(expected);
  });
});

/**
 * l4-chat-carried, run L4 (SC-13, review of 2026-11-23): the session page's Details line is the
 * session review the person reads. A plan task split, or dropped as the same as another, while
 * the session ran is replaced and out of the planned count; the line said nothing of it, and a
 * session whose only planned task was replaced read "0 of 0 planned tasks done".
 */
describe("l4-chat-carried, run L4: the measured line names the replaced tasks (SC-13)", () => {
  const measured = (metrics: Record<string, number>) =>
    describeEvent("critic.session_review_metrics", { metrics }, 0.8);

  it("with planned tasks left, the replaced count follows the done count", () => {
    expect(
      measured({
        plannedDoneTasks: 1,
        plannedTasks: 1,
        replacedTasks: 1,
        actualUsdMicro: 100_000,
        workUsdMicro: 100_000,
        reviewsUsdMicro: 0,
        estimateUsdMicro: 200_000,
      }),
    ).toBe(
      "Session review measured: 1 of 1 planned task done, 1 replaced; the work cost CHF 0.08 against an estimate of CHF 0.16.",
    );
  });

  it("with every planned task replaced, it says so, never '0 of 0 planned tasks done'", () => {
    expect(
      measured({
        plannedDoneTasks: 0,
        plannedTasks: 0,
        replacedTasks: 2,
        actualUsdMicro: 25_000,
        workUsdMicro: 25_000,
        reviewsUsdMicro: 0,
        estimateUsdMicro: 200_000,
      }),
    ).toBe(
      "Session review measured: 2 planned tasks replaced; the work cost CHF 0.02 against an estimate of CHF 0.16.",
    );
    // A review written before the count (no replacedTasks) reads as written.
    expect(
      measured({
        plannedDoneTasks: 0,
        plannedTasks: 1,
        actualUsdMicro: 0,
        workUsdMicro: 0,
        reviewsUsdMicro: 0,
        estimateUsdMicro: 200_000,
      }),
    ).toBe(
      "Session review measured: 0 of 1 planned task done; the work cost CHF 0.00 against an estimate of CHF 0.16.",
    );
  });
});

/**
 * sk-stopfix (W8j-sgfu-laterow): the session reads the project's skills once its row is in the
 * Sessions list. Its log says so while it reads and what the read gave; a read that failed never
 * says the project has no skills.
 */
describe("sk-stopfix: the skills read's lines in the session log", () => {
  it("says it reads, then how many skills are on, and a failed read says it could not read them", () => {
    expect(describeEvent("session.skills_reading", {})).toBe("Reading the project's skills.");
    const read = (count: number, readFailed: boolean) =>
      describeEvent("session.skills_read", { count, readFailed });
    expect(read(2, false)).toBe("Read the project's skills: 2 skills on for this session.");
    expect(read(1, false)).toBe("Read the project's skills: 1 skill on for this session.");
    expect(read(0, false)).toBe("Read the project's skills: none is on.");
    expect(read(2, true)).toBe(
      "Could not read the project's skills now; the session has the 2 skills read before.",
    );
    expect(read(0, true)).toBe(
      "Could not read the project's skills now; the session goes on without them.",
    );
  });
});

/**
 * U-112 (W8j-sg-skillreadwait): a run's own read of the project's skills (its task named) is said
 * when GitHub is slow to answer it, then how it ended. The session's own lines (no task) are as
 * above.
 */
describe("U-112: a run's slow read of the project's skills in the session log", () => {
  it("says the task waits for GitHub, then that the read ended, or that the task starts with the last list or without it", () => {
    const named = { taskId: "t1", title: "Add the page" };
    expect(describeEvent("session.skills_reading", named)).toBe(
      `Waiting for GitHub to read the project's skills before "Add the page" starts.`,
    );
    const read = (count: number, readFailed: boolean) =>
      describeEvent("session.skills_read", { ...named, count, readFailed });
    expect(read(2, false)).toBe(`Read the project's skills for "Add the page".`);
    expect(read(0, false)).toBe(`Read the project's skills for "Add the page".`);
    expect(read(2, true)).toBe(
      `Could not read the project's skills now; "Add the page" starts with the 2 skills read before.`,
    );
    expect(read(1, true)).toBe(
      `Could not read the project's skills now; "Add the page" starts with the 1 skill read before.`,
    );
    expect(read(0, true)).toBe(
      `Could not read the project's skills now; "Add the page" starts without them.`,
    );
  });
});
