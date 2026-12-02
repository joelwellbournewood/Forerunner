import { describe, expect, it } from "vitest";
import { type RecallRecord, rankRecords, snippetOf } from "../src/conversation/recall.ts";
import { withoutToolNames } from "../src/conversation/transcript.ts";
import {
  type AnnouncedWork,
  briefGitHubSections,
  type MergedWork,
  planOnlyGitHubLines,
} from "../src/loop/status-read.ts";

/**
 * w8f-chat-tail, wave 8: chat's and the briefs' model-facing lines and chat's carried work. Each
 * later area appends its own describe block, '<key>, wave 8'.
 */

describe("w8f-chat-tail, wave 8: the planner and a brief name your other computer, not your login (W8g-feed2-recall-login)", () => {
  const NOW = Date.parse("2026-12-02T21:00:00.000Z");
  const line = (over: Partial<AnnouncedWork> = {}): AnnouncedWork => ({
    login: "ada",
    kind: "working",
    title: "Write the about page in about.md",
    files: ["about.md"],
    seenAt: "2026-12-02T20:55:00.000Z",
    until: "2026-12-02T21:30:00.000Z",
    flagged: false,
    ...over,
  });
  const merged = (over: Partial<MergedWork> = {}): MergedWork => ({
    number: 3,
    title: "Add a footer in footer.html",
    files: ["footer.html"],
    mergedAt: "2026-12-02T20:00:00.000Z",
    login: "ada",
    flagged: false,
    ...over,
  });

  it("the plan-only block says 'your other computer' for a line of this install's own login and keeps the login for another person's (exact text)", () => {
    expect(
      planOnlyGitHubLines(
        [
          line({ yours: true }),
          line({ login: "bob", title: "Write the news page in news.md", files: ["news.md"] }),
        ],
        [merged({ yours: true })],
        NOW,
      ),
    ).toEqual([
      '- Announced on GitHub by your other computer: "Write the about page in about.md" (files about.md)',
      '- Announced on GitHub by bob\'s Forerunner: "Write the news page in news.md" (files news.md)',
      '- Merged on GitHub: "Add a footer in footer.html" (files footer.html)',
    ]);
  });

  it("a brief's announced line says 'Your other computer' for this install's own login and keeps the login for another person's (exact text)", () => {
    const sections = briefGitHubSections(
      [],
      [
        line({ yours: true }),
        line({
          login: "bob",
          title: "Write the news page in news.md",
          files: ["news.md"],
          seenAt: "2026-12-02T20:50:00.000Z",
        }),
      ],
      NOW,
    );
    expect(sections[0]).toBe("## Announced on GitHub by another Forerunner");
    const lines = (sections[2] ?? "").split("\n").filter((l) => l.startsWith("- "));
    expect(lines).toEqual([
      '- Your other computer: "Write the about page in about.md" (files about.md)',
      '- bob\'s Forerunner: "Write the news page in news.md" (files news.md)',
    ]);
  });
});

/**
 * w8f-chat-tail, wave 8 (W8e-left-54, L4-chat-109; run C's CL-11): recall's ranking and its hit
 * line. The person's own question line ("what happened to the FAQ?") outranked the record it asks
 * about; a hit's snippet was cut around the earliest word of the search, not the one that tells
 * the records apart.
 */
describe("w8f-chat-tail, wave 8: recall ranks the record above the person's own question, and its snippet shows the word that matters (L4-chat-109)", () => {
  const record = (
    kind: "tasks" | "conversation",
    title: string,
    body: string,
    at: string,
    who: string | null = null,
  ): RecallRecord => ({
    kind,
    key: `${kind}:${title}`,
    at,
    projectId: "p",
    projectName: "Quote Page",
    title,
    earlier: [],
    body,
    who,
    open: async () => "",
    link: null,
  });

  it("'the FAQ' ranks the FAQ task above the person's own newer question about it; the question still comes, after", () => {
    const ranked = rankRecords(
      [
        record(
          "tasks",
          "Write the FAQ",
          'Task "Write the FAQ" of Quote Page: Done. What done looks like: faq.md answers the five questions customers ask most. Run (work, coder, Wed 4 Nov 10:00): accepted.',
          "2026-11-04T10:00:00.000Z",
        ),
        record(
          "conversation",
          "what happened to the FAQ?",
          "what happened to the FAQ?",
          "2026-11-15T15:42:00.000Z",
          "you",
        ),
      ],
      "the FAQ",
      [],
      { projectId: "p" },
    );
    expect(ranked.map((h) => h.record.title)).toEqual([
      "Write the FAQ",
      "what happened to the FAQ?",
    ]);
  });

  it("a hit's snippet is centred on the word of the search the fewest records hold, not the first one found (exact text)", () => {
    const long = `${"The page lists what the bakery sells and the page shows a photo of the shop. ".repeat(3)}The croissant costs CHF 2.20 and is baked each morning before seven.`;
    const records = [
      record("tasks", "Write the price page", long, "2026-11-04T10:00:00.000Z"),
      record("tasks", "Write the page header", "The page header.", "2026-11-04T09:00:00.000Z"),
      record("tasks", "Write the page footer", "The page footer.", "2026-11-04T08:00:00.000Z"),
    ];
    const line = snippetOf(long, "page croissant", 160, records);
    expect(line).toContain("The croissant costs CHF 2.20 and is baked each morning before seven.");
    expect(line.length).toBeLessThanOrEqual(160);
    expect(line.startsWith("…")).toBe(true);
    // Without the other records, the first word found still decides, as before.
    expect(snippetOf(long, "page croissant")).toMatch(/^The page lists/);
  });
});

/**
 * w8f-chat-tail, wave 8 (W8e-left-54, L4-chat-113; live check 4: "The session_last lookup also
 * reported no session"): a tool's name a reply lets slip reads in the person's words.
 */
describe("w8f-chat-tail, wave 8: a reply names no tool (L4-chat-113)", () => {
  const NAMES = ["session_last", "tasks_list", "recall", "recall_open", "task_create"];
  it("a tool's name becomes what it read, in the person's words (exact text)", () => {
    expect(withoutToolNames("The session_last lookup also reported no session.", NAMES)).toBe(
      "The last session also reported no session.",
    );
    expect(withoutToolNames("I checked `tasks_list` and recall_open.", NAMES)).toBe(
      "I checked the task list and the record.",
    );
    expect(withoutToolNames("session_last says the run ended at 10:40.", NAMES)).toBe(
      "The last session says the run ended at 10:40.",
    );
    expect(withoutToolNames("I made it with the task_create tool.", NAMES)).toBe(
      "I made it with the change.",
    );
  });
  it("a plain word is a word: 'recall' in a sentence stays, a name the turn had not is left", () => {
    expect(withoutToolNames("I recall that you chose MIT.", NAMES)).toBe(
      "I recall that you chose MIT.",
    );
    expect(withoutToolNames("The file my_notes.md lists it.", NAMES)).toBe(
      "The file my_notes.md lists it.",
    );
  });
});
