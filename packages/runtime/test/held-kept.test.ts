import { describe, expect, it } from "vitest";
import type { TaskDisplay } from "../src/daemon/api-types.ts";
import { heldByOthersWhy } from "../src/daemon/held-by-others.ts";
import { keptWaitOf } from "../src/daemon/held-display.ts";
import { projectStatusLine } from "../src/daemon/project-status.ts";
import { heldByOthersSentence } from "../src/daemon/start-words.ts";
import { needsFilesReason, SAME_WORK_REASON } from "../src/loop/status-read.ts";

/**
 * w8f-feed-tail, wave 8 (W8g-ghw2-lapsed): while the status board's last read could not reach
 * GitHub, a ready task whose same-work or needs-files wait is kept on it (its reason) is held,
 * as the runner holds it (W8f-left-3), with no login and no number; a fresh line still names
 * its pull request; a read that works (no `readFailed`) holds nothing for the kept reason alone.
 */
describe("w8f-feed-tail, wave 8: the kept waits while GitHub cannot be read (W8g-ghw2-lapsed)", () => {
  const task = (id: string, reason: string, extra: Record<string, unknown> = {}) => ({
    id,
    title: `Task ${id}`,
    outcome: "",
    acceptance_criteria: [],
    status: "ready" as const,
    claimed_by: null,
    reason,
    ...extra,
  });
  const NOW = Date.parse("2026-12-01T12:00:00Z");

  it("holds the kept same-work and needs-files waits only while the read failed, never a claimed or other task", () => {
    const tasks = [
      task("a", SAME_WORK_REASON),
      task("b", needsFilesReason(["index.html"])),
      task("c", ""),
      task("d", SAME_WORK_REASON, { claimed_by: "agent_1" }),
      task("e", SAME_WORK_REASON, { status: "done" }),
    ];
    expect(heldByOthersWhy(tasks as never, [], NOW).size).toBe(0);
    expect([...heldByOthersWhy(tasks as never, [], NOW, { readFailed: true })]).toEqual([
      ["a", { login: "", why: "same_work" }],
      ["b", { login: "", why: "needs_files" }],
    ]);
    expect(keptWaitOf({ status: "ready", reason: "Waits for GitHub" })).toBeNull();
  });

  it("a fresh line still names the other's pull request while the read failed", () => {
    const fresh = {
      kind: "waiting" as const,
      login: "bob",
      title: "Task a",
      files: [],
      number: 7,
      seenAt: new Date(NOW - 60_000).toISOString(),
      flagged: false,
    };
    const held = heldByOthersWhy(
      [task("a", needsFilesReason(["index.html"]))] as never,
      [{ ...fresh, files: ["index.html"] }] as never,
      NOW,
      { readFailed: true },
    );
    expect(held.get("a")).toEqual({ login: "bob", why: "needs_files", number: 7 });
  });

  it("the header and the Start check say 'another Forerunner's pull request' (one task) or 'other Forerunners' (several), never an empty name", () => {
    const ready: TaskDisplay = {
      key: "ready",
      label: "Ready",
      tone: "neutral",
      detail: null,
      blocker: null,
    } as TaskDisplay;
    const line = (n: number) =>
      projectStatusLine({
        projectId: "p",
        tasks: Array.from({ length: n }, (_, i) => ({
          id: `t${i}`,
          title: `T${i}`,
          status: "ready" as const,
          depends_on: [],
        })),
        displays: new Map(Array.from({ length: n }, (_, i) => [`t${i}`, ready] as const)),
        cards: [],
        plan: null as never,
        working: null,
        folder: null,
        heldByOthers: new Map(Array.from({ length: n }, (_, i) => [`t${i}`, ""] as const)),
        heldWhy: new Map(
          Array.from({ length: n }, (_, i) => [`t${i}`, { login: "", why: "same_work" }] as const),
        ),
      }).text;
    expect(line(1)).toBe("Ready: 1 task waits for another Forerunner's pull request");
    expect(line(2)).toBe("Ready: 2 tasks wait for other Forerunners' pull requests");
    expect(
      heldByOthersSentence([
        { title: "A", login: "", why: "same_work" },
        { title: "B", login: "", why: "needs_files" },
      ]),
    ).toBe('"A" and 1 more wait for other Forerunners.');
    expect(heldByOthersSentence([{ title: "A", login: "", why: "needs_files" }])).toBe(
      "\"A\" waits for another Forerunner's pull request to be merged.",
    );
  });
});
