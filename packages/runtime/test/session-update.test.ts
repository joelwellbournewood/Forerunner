import { describe, expect, it } from "vitest";
import {
  isNewsLine,
  leftForNextStartLine,
  leftToMergeSentence,
  sessionResultLines,
  sessionUpdateLine,
  taskCheckedLine,
  tasksChangedLine,
} from "../src/session/result.ts";
import { closingReply, doneExecutor, loopWorld, submitReply } from "./loop-helpers.ts";

/**
 * The Inbox Update of a session (design §3.8, §5.10, §5.11): one line of news. Before, it
 * repeated the card beside it ('"X" needs your decision (Inbox).', stale once answered) and,
 * after the person stopped the only task, read just "<Project>: $0.00." (waves 1 and 2).
 */
describe("a session's Update", () => {
  it("leaves what a card says to the card and says what was done", () => {
    expect(
      sessionUpdateLine(
        "Quote page",
        [
          '"Style the page" needs your decision (Inbox).',
          'Did 2 tasks: "Create index.html" and "Write script.js".',
          "1 task waits on it. $0.06.",
        ],
        ["Style the page"],
      ),
    ).toBe('Quote page: did 2 tasks: "Create index.html" and "Write script.js".');
    expect(
      sessionUpdateLine(
        "Quote page",
        ['"A" failed: Claude did not answer. "B" needs your decision (Inbox).', "$0.02."],
        ["B"],
      ),
    ).toBe('Quote page: "A" failed: Claude did not answer.');
  });

  it("a cost under a cent is money, not news: no Update says only that (the review of polish-words)", () => {
    // polish-words' moneyWordsFirst starts a line "Less than $0.01."; the bench's Update read
    // "Guides: Less than $0.01." and nothing else, where "$0.00." gave none.
    expect(isNewsLine("Less than $0.01.")).toBe(false);
    expect(isNewsLine("Stopped by you. Less than $0.01.")).toBe(false);
    expect(sessionUpdateLine("Guides", ["Less than $0.01."], [])).toBeNull();
    expect(
      sessionUpdateLine("Guides", ['Did 1 task: "Write the guide".', "Less than $0.01."], []),
    ).toBe('Guides: did 1 task: "Write the guide".');
  });

  it("removes the card's sentence by its names: a title with a dot, a quote or a second name leaves the rest whole", () => {
    // The walk's titles carry file names: the sentence used to be cut at the dot in
    // "styles.css", and the Update read 'Quote page: "Style the page in styles.' (review of
    // fix/system-text, blocking 1).
    const lines = sessionResultLines({
      outcome: {
        done: [
          { id: "a", title: "Create the page skeleton in index.html" },
          { id: "b", title: "Show a random quote on every load in script.js" },
        ],
        failed: [],
        needsYou: [{ id: "c", title: "Style the page in styles.css" }],
        leftOver: [],
        waiting: [
          { id: "d", title: "Check every file loads", waitsOn: ['"Style the page in styles.css"'] },
        ],
        waitingForDocker: [],
        stopReason: "completed",
        spentUsdMicro: 60_000,
      },
      inReview: [],
      leftOutForBudget: [],
      sessionCapUsdMicro: 5_000_000,
      openTasks: 2,
    });
    // fixup-l4-selftasks-chat (L4-selftasks-130): what waits on it is said right after it; the
    // Update drops both.
    expect(lines[0]).toBe(
      '"Style the page in styles.css" needs your decision (Inbox). "Check every file loads" waits on it.',
    );
    expect(sessionUpdateLine("Quote page", lines, ["Style the page in styles.css"])).toBe(
      'Quote page: did 2 tasks: "Create the page skeleton in index.html" and "Show a random quote on every load in script.js".',
    );
    // On one line with a failed task after it, the failed task's sentence is the news.
    expect(
      sessionUpdateLine(
        "Quote page",
        [
          '"Style the page in styles.css" needs your decision (Inbox). "Check every file loads in index.html" failed: Claude did not answer.',
          "$0.02.",
        ],
        ["Style the page in styles.css"],
      ),
    ).toBe('Quote page: "Check every file loads in index.html" failed: Claude did not answer.');
    // Two cards, dots and a quote in a title.
    expect(
      sessionUpdateLine(
        "Quote page",
        [
          '"Write notes/todo.md" and "Add a "Quote of the day" header to index.html" need your decision (Inbox).',
          'Did 1 task: "Create styles.css".',
          "$0.03.",
        ],
        ["Write notes/todo.md", 'Add a "Quote of the day" header to index.html'],
      ),
    ).toBe('Quote page: did 1 task: "Create styles.css".');
    // Only a card: no Update, never the card's sentence cut short (the card is the news).
    expect(
      sessionUpdateLine(
        "Quote page",
        ['"Style the page in styles.css" needs your decision (Inbox).', "$0.01."],
        ["Style the page in styles.css"],
      ),
    ).toBeNull();
  });

  it("a long gist is cut at a word and its quotes stay closed", () => {
    const titles = [
      "Create the page skeleton in index.html with a header and a footer",
      "Show a random quote on every load in script.js from quotes.json",
      "Style the page in styles.css with the colours of the brand guide",
    ];
    const line =
      sessionUpdateLine(
        "Quote page",
        [`Did 3 tasks: ${titles.map((t) => `"${t}"`).join(", ")}.`, "Nothing left. $0.40."],
        [],
      ) ?? "";
    expect(line.startsWith('Quote page: did 3 tasks: "Create the page skeleton')).toBe(true);
    expect((line.match(/"/g) ?? []).length % 2, line).toBe(0);
    expect(line, line).toMatch(/…"?$/);
    expect(line, line).not.toMatch(/\s…/);
  });

  it("a session whose only news is a card posts no Update: the card in Needs you says it; the person's own stop posts nothing", () => {
    // Phase E, C-32: "Quote page: the session ended without finishing a task." stood right
    // under the card it did not name (design §5.10: one place per fact).
    expect(
      sessionUpdateLine(
        "Quote page",
        ['"Style the page" needs your decision (Inbox).', "$0.01."],
        ["Style the page"],
      ),
    ).toBeNull();
    expect(sessionUpdateLine("Quote page", ["$0.00."], [])).toBeNull();
    expect(sessionUpdateLine("Quote page", ["Stopped by you. $0.00."], [])).toBeNull();
  });

  it("in the Inbox: a task that waits on the person with a file name in its title leaves the Update whole", async () => {
    const w = await loopWorld({
      replies: [submitReply({ grade: 90, verdict: "accept" }), closingReply()],
    });
    try {
      await w.addTask("Create the page skeleton in index.html");
      await w.addTask("Style the page in styles.css");
      const done = doneExecutor(w);
      await w.start(
        w.runner({
          async execute(ctx) {
            if (ctx.task.title.startsWith("Style"))
              return {
                outcome: "needs_human",
                summary: "Which colours should the page use?",
                costUsdMicro: 0,
              };
            return done.execute(ctx);
          },
        }),
      );
      const updates = (await w.store.message.inbox({ humanId: w.human }, { limit: 50 }))
        .filter((m) => m.type === "info")
        .map((m) => m.body);
      expect(updates).toEqual([
        expect.stringMatching(/: did 1 task: "Create the page skeleton in index\.html"\.$/),
      ]);
    } finally {
      await w.close();
    }
  });

  it("in the Inbox: a session that did its task says so once; one whose only task was stopped by the person says nothing", async () => {
    const w = await loopWorld({
      replies: [submitReply({ grade: 90, verdict: "accept" }), closingReply()],
    });
    try {
      await w.addTask("Write the README");
      const result = await w.start(w.runner(doneExecutor(w)));
      expect(result.completed).toHaveLength(1);
      const updates = async () =>
        (await w.store.message.inbox({ humanId: w.human }, { limit: 50 })).filter(
          (m) => m.type === "info",
        );
      expect((await updates()).map((m) => m.body)).toEqual([
        expect.stringMatching(/: did 1 task: "Write the README"\./),
      ]);
      // A second session whose only task the person stops while it runs (the Tasks tab's
      // Stop pauses it; the session goes on and finds nothing else): no "<Project>: $0.00."
      const second = await w.addTask("Write the FAQ");
      await w.start(
        w.runner({
          async execute() {
            const now = await w.store.task.mustGet(second.id);
            await w.store.task.transition(now.id, now.version, "needs_human", "Stopped by you", {
              humanId: w.human,
            });
            return { outcome: "killed", summary: "stopped", costUsdMicro: 0 };
          },
        }),
      );
      expect(await updates()).toHaveLength(1);
    } finally {
      await w.close();
    }
  });
});

/**
 * d1109-selftasks-run, run C (ST-12, ADR 0119; design §3.8 "What becomes an Update: one line per
 * session", §5's lengths). The sentences of the agent's own task changes: the result line, the
 * Update's count, the Details line of a check; dollars with two decimals, no id, no raw state, no
 * markdown.
 */
describe("d1109-selftasks-run, run C: the words of the agent's own task changes (ST-12)", () => {
  const changes = [
    { kind: "split" as const, title: "Style the page" },
    { kind: "added" as const, title: "Check the links" },
  ];

  it("the result line names three changes at most, then 'and N more'", () => {
    expect(tasksChangedLine(changes)).toBe(
      'Changed 2 tasks: split "Style the page"; added "Check the links".',
    );
    expect(
      tasksChangedLine([
        ...changes,
        { kind: "dropped", title: "Write README" },
        { kind: "reworded", title: "Publish" },
        { kind: "reordered", title: "Deploy" },
      ]),
    ).toBe(
      'Changed 5 tasks: split "Style the page"; added "Check the links"; dropped "Write README" and 2 more.',
    );
    expect(tasksChangedLine([])).toBeNull();
  });

  it("the session's one Update counts the changes", () => {
    const lines = sessionResultLines({
      outcome: {
        done: [
          { id: "1", title: "Create the page" },
          { id: "2", title: "Style the layout" },
          { id: "3", title: "Style the colours" },
        ],
        failed: [],
        needsYou: [],
        leftOver: [],
        waiting: [],
        waitingForDocker: [],
        stopReason: "completed",
        spentUsdMicro: 120_000,
      },
      inReview: [],
      leftOutForBudget: [],
      tasksChanged: changes,
      sessionCapUsdMicro: 3_000_000,
      openTasks: 0,
    });
    expect(lines.join("\n")).toContain(
      'Changed 2 tasks: split "Style the page"; added "Check the links".',
    );
    expect(sessionUpdateLine("Quote page", lines, [], changes)).toBe(
      "Quote page: did 3 tasks; changed 2 tasks.",
    );
    // Without changes the Update is as before.
    expect(sessionUpdateLine("Quote page", lines.slice(0, 1), [])).toMatch(
      /^Quote page: did 3 tasks: /,
    );
  });

  it("the Details line of a check says how it ended and what it cost, in dollars", () => {
    expect(taskCheckedLine("Create the page", { kind: "no_change" }, 30_000)).toBe(
      'Checked the task list after "Create the page": no change ($0.03).',
    );
    expect(taskCheckedLine("Create the page", { kind: "changed", count: 2 }, 40_000)).toBe(
      'Checked the task list after "Create the page": changed 2 tasks ($0.04).',
    );
    expect(taskCheckedLine("Create the page", { kind: "suggested", count: 3 }, 30_000)).toBe(
      'Checked the task list after "Create the page": suggested 3 changes in the Inbox ($0.03).',
    );
    expect(taskCheckedLine(null, { kind: "unreadable" }, 2_000)).toBe(
      "Checked the task list: its reply could not be read, so nothing changed (less than $0.01).",
    );
  });

  it("the left-for-next-Start line names a promised task after the step it waits for", () => {
    expect(
      leftForNextStartLine([
        { id: "s", title: "Check the links", estimateUsdMicro: 200_000 },
        { id: "p", title: "Publish", estimateUsdMicro: 300_000, waitsFor: "Check the links" },
      ]),
    ).toBe(
      'Left for your next Start: "Check the links" (about $0.20) and "Publish", which waits for it.',
    );
    expect(leftForNextStartLine([{ id: "d", title: "D", estimateUsdMicro: 500_000 }])).toBe(
      'Left for your next Start: "D" (about $0.50).',
    );
  });

  it("every sentence keeps design §5's lengths and words", () => {
    const all = [
      tasksChangedLine(changes) ?? "",
      sessionUpdateLine("Quote page", ['Did 3 tasks: "A", "B" and "C".'], [], changes) ?? "",
      taskCheckedLine("Create the page", { kind: "no_change" }, 30_000),
    ];
    for (const s of all) {
      expect(s.length).toBeLessThanOrEqual(160);
      expect(s).not.toMatch(/[*_`#]|\b[0-9a-f]{8}-|needs_human|in_progress|USD/);
    }
  });
});

describe("d1109-selftasks-chat, run C: an edit is named as edited, never reworded (review)", () => {
  // The task check's edit can change only the priority or what done looks like; the session's
  // result then read 'reworded "Publish"', untrue (design section 5 rules 4 and 9). The stored
  // kind stays 'reworded' (sessions already ended keep their facts); only the words change.
  it("the result line says 'edited' for an edit", () => {
    expect(tasksChangedLine([{ kind: "reworded", title: "Publish the page" }])).toBe(
      'Changed 1 task: edited "Publish the page".',
    );
  });
});

describe("fixup-l4-selftasks-chat, run L4: what waits on a decision is said beside it (L4-selftasks-130)", () => {
  // Live check 4 (L4-selftasks-8): '"Write menu.html with five teas in dollars" needs your decision
  // (Inbox). Did 3 tasks: ... Changed 2 tasks: added "Write book.html"; added "Write thanks.html".
  // 1 task waits on it. $0.17.': the "it" was three sentences from what it named.
  const MENU = { id: "menu", title: "Write menu.html with five teas in dollars" };
  const STYLES = { id: "styles", title: "Write styles.css and link it from every page" };
  const facts = (outcome: Partial<Parameters<typeof sessionResultLines>[0]["outcome"]>) => ({
    outcome: {
      done: [
        { id: "a", title: "Write index.html" },
        { id: "b", title: "Write about.html" },
        { id: "c", title: "Write contact.html" },
      ],
      failed: [],
      needsYou: [],
      leftOver: [],
      waiting: [],
      waitingForDocker: [],
      stopReason: "completed",
      spentUsdMicro: 170_000,
      ...outcome,
    },
    inReview: [],
    leftOutForBudget: [],
    tasksChanged: [
      { kind: "added" as const, title: "Write book.html" },
      { kind: "added" as const, title: "Write thanks.html" },
    ],
    sessionCapUsdMicro: 3_000_000,
    openTasks: 4,
  });

  it("the live scenario: line 1 names what waits on the decision, right after it; no count of it on line 3", () => {
    const lines = sessionResultLines(
      facts({
        needsYou: [MENU],
        waiting: [
          {
            ...STYLES,
            waitsOn: [`"${MENU.title}", needs your decision`],
            waitsOnIds: [MENU.id],
          },
        ],
      }),
    );
    expect(lines[0]).toBe(
      '"Write menu.html with five teas in dollars" needs your decision (Inbox). "Write styles.css and link it from every page" waits on it.',
    );
    expect(lines.join("\n")).not.toMatch(/\d+ tasks? waits? on it/);
    expect(lines[2]).toBe("$0.17.");
    // The Update leaves the card's sentence and its clause to the card.
    expect(sessionUpdateLine("Tea shop", lines, [MENU.title])).toBe(
      'Tea shop: did 3 tasks: "Write index.html", "Write about.html" and "Write contact.html". Changed 2 tasks: added "Write book.html"; added "Write thanks.html".',
    );
    expect(
      sessionUpdateLine(
        "Tea shop",
        lines,
        [MENU.title],
        [
          { kind: "added", title: "Write book.html" },
          { kind: "added", title: "Write thanks.html" },
        ],
      ),
    ).toBe("Tea shop: did 3 tasks; changed 2 tasks.");
  });

  it("two tasks that need the person: each waiting task names the one it waits on, never 'it'", () => {
    const NOTES = { id: "notes", title: "Write the notes" };
    const lines = sessionResultLines(
      facts({
        needsYou: [MENU],
        failed: [{ ...NOTES, reason: "Claude did not answer." }],
        waiting: [
          { ...STYLES, waitsOn: [`"${MENU.title}", needs your decision`], waitsOnIds: [MENU.id] },
          {
            id: "print",
            title: "Print the notes",
            waitsOn: [`"${NOTES.title}", failed`],
            waitsOnIds: [NOTES.id],
          },
        ],
      }),
    );
    expect(lines[0]).toBe(
      '"Write menu.html with five teas in dollars" needs your decision (Inbox). "Write the notes" failed: Claude did not answer. "Write styles.css and link it from every page" waits on "Write menu.html with five teas in dollars". "Print the notes" waits on "Write the notes".',
    );
    expect(lines.join("\n")).not.toContain("on it");
  });

  it("a task waiting only on a ready task left for next time is not counted as waiting on the decision", () => {
    const lines = sessionResultLines(
      facts({
        needsYou: [MENU],
        leftOver: [{ id: "left", title: "Write the footer" }],
        waiting: [
          {
            id: "after",
            title: "Check the footer",
            waitsOn: ['"Write the footer", ready'],
            waitsOnIds: ["left"],
          },
        ],
      }),
    );
    expect(lines[0]).toBe(
      '"Write menu.html with five teas in dollars" needs your decision (Inbox).',
    );
    expect(lines.join("\n")).toContain("1 task waits on other tasks.");
    expect(lines.join("\n")).not.toContain("on it");
  });

  it("an outcome kept before the ids names its waiting task by title", () => {
    const lines = sessionResultLines(
      facts({ needsYou: [MENU], waiting: [{ ...STYLES, waitsOn: [`"${MENU.title}"`] }] }),
    );
    expect(lines[0]).toBe(
      '"Write menu.html with five teas in dollars" needs your decision (Inbox). "Write styles.css and link it from every page" waits on it.',
    );
  });
});

/**
 * w8h-words-redo, wave 8 (W8g-feed2-inbox): a session that did a task and left another for
 * someone else's pull request (or for GitHub) has one Update that names both. Before, the Update
 * took the result's first news line only ('Team site: did 1 task: "A".'), so the left task was
 * said on the Overview and the session page but never in the Inbox. The composed cases are
 * apps/ui/test/two-installs-feed-tail.test.ts (W8e-left-60's sibling and W8f-left-2).
 */
describe("w8h-words-redo, wave 8: the Update names the task the session left (W8g-feed2-inbox)", () => {
  const LEFT = `"Write the about page in about.md" waits for ada's pull request #3, which does the same work.`;

  it("after what the session did, once, whole; the gist is cut first", () => {
    const lines = ['Did 1 task: "Write the news page in news.md".', LEFT, "$0.40."];
    expect(sessionUpdateLine("Team site", lines, [], [], [LEFT])).toBe(
      `Team site: did 1 task: "Write the news page in news.md". ${LEFT}`,
    );
    // Said once when it is the gist already (a session that did nothing else).
    expect(sessionUpdateLine("Team site", [LEFT, "Nothing ran."], [], [], [LEFT])).toBe(
      `Team site: ${LEFT}`,
    );
    // Not on a result line: nothing added (the Update never says what the result does not).
    expect(sessionUpdateLine("Team site", [lines[0] as string], [], [], [LEFT])).toBe(
      'Team site: did 1 task: "Write the news page in news.md".',
    );
    // A long gist is cut so the left task is kept whole.
    const long = `Did 3 tasks: "${"Write the very long page title number one".repeat(2)}", "B" and "C".`;
    const cut = sessionUpdateLine("Team site", [long, LEFT], [], [], [LEFT]) ?? "";
    expect(cut.endsWith(` ${LEFT}`)).toBe(true);
    expect(cut).toMatch(/^Team site: did 3 tasks: "Write the very long page title/);
    expect(cut.length).toBeLessThanOrEqual("Team site: ".length + 161);
  });
});

/**
 * w8i-words-nc, wave 8 (W8h-wr7-leftboth): a session that left one task for its budget and
 * another for someone's pull request (or for GitHub) said only the first: the "Left for next
 * time" branch returned before `leftBehindSentences`, so the Last result and the Update named
 * nothing of the second. Both are said now.
 */
describe("w8i-words-nc, wave 8: the Last result says a task left for its budget and one left for someone else (W8h-wr7-leftboth)", () => {
  const facts = (extra: Record<string, unknown>) =>
    ({
      outcome: {
        done: [{ id: "t0", title: "Write the news page in news.md" }],
        failed: [],
        needsYou: [],
        leftOver: [],
        waiting: [],
        waitingForDocker: [],
        stopReason: "budget_exceeded",
        spentUsdMicro: 3_800_000,
        ...extra,
      },
      inReview: [],
      leftOutForBudget: [{ id: "t1", title: "Write the FAQ", estimateUsdMicro: 1_200_000 }],
      sessionCapUsdMicro: 4_000_000,
      openTasks: 2,
    }) as never;
  const LEFT = 'Left for next time: "Write the FAQ" (about $1.20); this session\'s $4.00 was used.';

  it("the budget's task and another Forerunner's pull request, then GitHub: each said once, exact; the Update carries it", () => {
    const pr = `"Write the about page in about.md" waits for ada's pull request #3, which does the same work.`;
    const lines = sessionResultLines(
      facts({
        leftToOthers: [
          {
            id: "t2",
            title: "Write the about page in about.md",
            by: "ada",
            why: "same_work",
            number: 3,
          },
        ],
      }),
    );
    const text = lines.join(" ");
    expect(text).toContain(`${LEFT} ${pr}`);
    expect(text.split(pr).length).toBe(2);
    expect(sessionUpdateLine("Team site", lines, [], [], [pr])).toContain(pr);
    const github = sessionResultLines(
      facts({ waitsForGitHub: [{ id: "t3", title: "Write the offline note in offline.md" }] }),
    ).join(" ");
    expect(github).toContain(
      `${LEFT} "Write the offline note in offline.md" could not begin because GitHub did not answer; it runs at your next Start once GitHub answers.`,
    );
  });

  it("what it left for others ends in whole sentences: a second one that does not fit is not begun", () => {
    const waits =
      '"Write the about page in about.md" waits for your other computer\'s pull request #3, which does the same work.';
    const lines = ['Did 1 task: "Write the news page in news.md".', waits, leftToMergeSentence(1)];
    expect(sessionUpdateLine("Team site", lines, [], [], [waits, leftToMergeSentence(1)])).toBe(
      `Team site: did 1 task: "Write the news page in news.md". ${waits}`,
    );
    // Where both are whole, both are said.
    const short = '"B" waits for GitHub.';
    const both = ['Did 1 task: "A".', short, leftToMergeSentence(2)];
    expect(sessionUpdateLine("Team site", both, [], [], [short, leftToMergeSentence(2)])).toBe(
      `Team site: did 1 task: "A". ${short} This session left 2 reviewed pull requests for you to merge.`,
    );
  });
});
