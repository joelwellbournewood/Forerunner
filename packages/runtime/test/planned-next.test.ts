import { describe, expect, it } from "vitest";
import {
  parseWriterComment,
  renderWriterComment,
  sameWorkMergedLine,
} from "../src/loop/status-board-words.ts";
import {
  type AnnouncedWork,
  announcedBefore,
  holdsWork,
  linesFor,
  matchAnnounced,
  parseDoneLine,
} from "../src/loop/status-read.ts";

const NOW = Date.parse("2026-12-27T12:00:00Z");
const at = (h: number) => new Date(NOW - h * 3_600_000).toISOString();
const line = (o: Partial<AnnouncedWork>): AnnouncedWork =>
  ({
    ...{ kind: "planned", login: "ada", title: "Make about.md", files: ["about.md"] },
    ...{ writer: "w-ada", seenAt: at(1), done: null, left: [], flagged: false },
    ...o,
  }) as AnnouncedWork;

describe("what is planned next, told to the other person's Forerunner (ADR 0137)", () => {
  it("the first to announce a task has it, whoever starts first", () => {
    const theirs = line({ firstAt: at(5) });
    const mine = (h: number) => ({ login: "bob", writer: "w-bob", at: at(h) });
    expect(linesFor([theirs], mine(3))).toEqual([theirs]);
    expect(linesFor([theirs], mine(8))).toEqual([]);
    // Not announced here yet: theirs is first.
    expect(linesFor([theirs], { login: "bob", writer: "w-bob" })).toEqual([theirs]);
    // Work somebody does already holds, whenever it was announced.
    const works = line({ kind: "working", firstAt: at(1) });
    expect(linesFor([works], mine(8))).toEqual([works]);
  });

  it("exactly one of the two is first when GitHub's times are the same", () => {
    const a = { login: "ada", writer: "1", at: at(2) };
    const b = { login: "Bob", writer: "2", at: at(2) };
    expect([announcedBefore(a, b), announcedBefore(b, a)]).toEqual([true, false]);
    // One person's two computers.
    const c = { ...a, writer: "3" };
    expect([announcedBefore(a, c), announcedBefore(c, a)]).toEqual([true, false]);
  });

  it("a plan holds for two days after its Forerunner was last seen, and shared files are no news", () => {
    expect(holdsWork(line({ seenAt: at(47) }), NOW)).toBe(true);
    expect(holdsWork(line({ seenAt: at(49) }), NOW)).toBe(false);
    expect(matchAnnounced(["about.md"], [line({})], NOW, "Make about.md")?.kind).toBe("all");
    expect(matchAnnounced(["about.md", "b.md"], [line({})], NOW, "Two pages")).toBeNull();
  });

  it("both sections are read back as they were written", () => {
    const text = renderWriterComment({
      ...{
        key: "a".repeat(16),
        writer: "b".repeat(16),
        agentName: "Ada's agent",
        claudeWait: null,
      },
      ...{ login: "ada", updatedAt: at(0), working: [], waiting: [], paused: [] },
      planned: [{ title: "Make about.md", files: ["about.md"] }],
      done: [{ title: 'The "big" page', files: ["index.html"], at: at(2) }],
      lastSession: null,
    });
    const read = parseWriterComment(text);
    expect(read?.planned).toHaveLength(1);
    expect(read?.done).toHaveLength(1);
    expect(parseDoneLine(read?.done[0] as string, "ada", at(0))).toMatchObject({
      ...{ number: 0, files: ["index.html"], login: "ada", mergedAt: "2026-12-27T10:00:00.000Z" },
    });
    // A clock that runs ahead does not put work in the future.
    expect(parseDoneLine(read?.done[0] as string, "ada", at(3))?.mergedAt).toBe(at(3));
    expect(parseDoneLine('"No time" · files a.md', "ada", at(0))).toBeNull();
  });

  it("work done without a pull request is said without one", () => {
    expect(sameWorkMergedLine("Make about.md", { login: "ada", number: 0 })).toBe(
      `"Make about.md" is done by ada's Forerunner: mark it done in Tasks.`,
    );
    expect(sameWorkMergedLine("X", { login: "ada", number: 0, yours: true })).toBe(
      '"X" is done by your other computer: mark it done in Tasks.',
    );
    expect(sameWorkMergedLine("X", { login: "ada", number: 7 })).toContain("in ada's merged pull");
  });
});
