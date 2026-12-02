import { describe, expect, it } from "vitest";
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
