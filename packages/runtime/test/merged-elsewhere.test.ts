import { describe, expect, it } from "vitest";
import type { TaskDisplay } from "../src/daemon/api-types.ts";
import { heldByOthersWhy } from "../src/daemon/held-by-others.ts";
import { heldDisplay } from "../src/daemon/held-display.ts";
import { overviewNext, projectStatusLine } from "../src/daemon/project-status.ts";
import { heldByOthersSentence } from "../src/daemon/start-words.ts";
import { taskDisplay } from "../src/daemon/task-words.ts";
import {
  doneElsewhereLabel,
  doneElsewhereReason,
  markedDoneLine,
  markedDoneUndoLine,
  mergedPrWords,
  sameWorkMergedLabel,
  sameWorkMergedLine,
} from "../src/loop/status-board-words.ts";
import {
  type AnnouncedWork,
  askedToRedo,
  type MergedWork,
  sameWorkMerged,
} from "../src/loop/status-read.ts";
import { leftToOthersLines } from "../src/session/result.ts";

/**
 * w8h-github-work-rest, wave 8 (W8f-left-2, never cut: money): the same work (every file under
 * the same title) in another Forerunner's merged pull request is never run again here. The words
 * are exact text; the matcher is the runner's and the screens' one rule.
 */
describe("w8h-github-work-rest, wave 8: the same work merged elsewhere (W8f-left-2)", () => {
  const TITLE = "Write the about page in about.md";
  const NOW = Date.parse("2026-12-01T12:00:00Z");
  const merged = (over: Partial<MergedWork> = {}): MergedWork => ({
    number: 7,
    title: TITLE,
    files: ["about.md"],
    mergedAt: "2026-12-01T11:00:00Z",
    login: "bob",
    flagged: false,
    ...over,
  });
  const task = (id: string, extra: Record<string, unknown> = {}) => ({
    id,
    title: TITLE,
    outcome: `${TITLE} is done`,
    acceptance_criteria: [],
    status: "ready" as const,
    claimed_by: null,
    reason: "",
    ...extra,
  });

  it("matches the same title and every file, the newest merge first; never another title, a file it lacks, no file, or a task you asked to redo", () => {
    expect(sameWorkMerged(["about.md"], [merged()], TITLE)?.number).toBe(7);
    expect(sameWorkMerged(["about.md"], [merged()], ` ${TITLE.toUpperCase()} `)?.number).toBe(7);
    expect(
      sameWorkMerged(
        ["about.md"],
        [merged(), merged({ number: 9, mergedAt: "2026-12-01T11:30:00Z" })],
        TITLE,
      )?.number,
    ).toBe(9);
    expect(sameWorkMerged(["about.md"], [merged({ title: "Add the team list" })], TITLE)).toBe(
      null,
    );
    expect(sameWorkMerged(["about.md", "team.md"], [merged()], TITLE)).toBe(null);
    expect(sameWorkMerged([], [merged({ files: [] })], TITLE)).toBe(null);
    expect(sameWorkMerged(["about.md"], [merged()], TITLE, "Redo asked by you: fix it")).toBe(null);
    expect(askedToRedo("Redo asked by you")).toBe(true);
    expect(askedToRedo("Reopened by you")).toBe(false);
  });

  it("says it in exact words: the label, Next's sentence, your other computer's, and no author", () => {
    expect(sameWorkMergedLabel({ login: "bob", number: 7 })).toBe(
      "Done in bob's merged pull request #7",
    );
    expect(sameWorkMergedLine(TITLE, { login: "bob", number: 7 })).toBe(
      `"${TITLE}" is done in bob's merged pull request #7: mark it done in Tasks.`,
    );
    expect(sameWorkMergedLine(TITLE, { login: "ada", number: 7, yours: true })).toBe(
      `"${TITLE}" is done in your other computer's merged pull request #7: mark it done in Tasks.`,
    );
    expect(sameWorkMergedLabel({ login: null, number: 7 })).toBe(
      "Done in another Forerunner's merged pull request #7",
    );
    const reason = doneElsewhereReason({ login: "bob", number: 7 });
    expect(reason).toBe("Done in bob's merged pull request #7; you marked it done.");
    expect(doneElsewhereLabel(reason)).toBe("Done in bob's merged pull request #7");
    expect(doneElsewhereLabel("Done in a way; you marked it done.")).toBe(null);
  });

  it("holds the ready task on every screen's read, wins over a waiting line, and leaves claimed, done and redone tasks alone", () => {
    const waiting: AnnouncedWork = {
      login: "bob",
      kind: "waiting",
      title: TITLE,
      files: ["about.md"],
      seenAt: "2026-12-01T11:50:00Z",
      until: null,
      number: 5,
      flagged: false,
    };
    const tasks = [
      task("a"),
      task("b", { claimed_by: "agent_1" }),
      task("c", { status: "done" }),
      task("d", { reason: "Redo asked by you" }),
    ];
    const held = heldByOthersWhy(tasks as never, [waiting], NOW, { merged: [merged()] });
    expect(held.get("a")).toEqual({ login: "bob", why: "same_work_merged", number: 7 });
    expect(held.has("b") || held.has("c")).toBe(false);
    // The redone task is not held by the merge; the open pull request's wait still applies.
    expect(held.get("d")?.why).toBe("same_work");
    expect(
      heldByOthersWhy([task("a")] as never, [], NOW, {
        merged: [merged({ login: "ada", yours: true })],
      }).get("a"),
    ).toEqual({ login: "ada", why: "same_work_merged", number: 7, yours: true });
  });

  it("the row, Next, the header, the start check and the result say the same sentence; Mark done's reason reads as done", () => {
    const why = { login: "bob", why: "same_work_merged" as const, number: 7 };
    const said = `"${TITLE}" is done in bob's merged pull request #7: mark it done in Tasks.`;
    const base: TaskDisplay = {
      key: "ready",
      label: "Ready",
      tone: "neutral",
      detail: null,
      agentName: null,
      since: null,
      blocker: null,
    };
    expect(heldDisplay(TITLE, why, base)).toMatchObject({
      key: "held",
      label: "Done in bob's merged pull request #7",
      detail: said,
      mergedPr: 7,
    });
    const display = heldDisplay(TITLE, why, base);
    expect(
      overviewNext([
        { task: { title: TITLE, status: "ready" }, display, heldBy: "bob", heldWhy: why },
      ]),
    ).toEqual([said]);
    const t = task("a");
    const ready = { ...base };
    const line = (n: number, yours = false) =>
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
        heldByOthers: new Map(Array.from({ length: n }, (_, i) => [`t${i}`, "bob"] as const)),
        heldWhy: new Map(
          Array.from(
            { length: n },
            (_, i) => [`t${i}`, { ...why, number: 7 + i, ...(yours ? { yours } : {}) }] as const,
          ),
        ),
      }).text;
    expect(line(1)).toBe("1 task is done in bob's merged pull request #7: mark it done");
    expect(line(1, true)).toBe(
      "1 task is done in your other computer's merged pull request #7: mark it done",
    );
    expect(line(2)).toBe("2 tasks are done in merged pull requests: mark them done");
    expect(heldByOthersSentence([{ title: TITLE, ...why }])).toBe(said);
    expect(
      leftToOthersLines([{ id: "a", title: TITLE, by: "bob", why: "same_work_merged", number: 7 }]),
    ).toEqual([said]);
    const done = taskDisplay(
      {
        ...t,
        status: "done",
        reason: doneElsewhereReason({ login: "bob", number: 7 }),
      } as never,
      { tasks: new Map(), cards: new Map(), sandboxReady: true } as never,
    );
    expect({ key: done.key, label: done.label }).toEqual({
      key: "done",
      label: "Done in bob's merged pull request #7",
    });
  });
});

/**
 * fixup-w8h-github-work-rest, wave 8 (W8f-left-2, review blocking 1 and 2): a task the person
 * redid is never held by a merged pull request, whatever reason follows the Redo (the board's
 * record, `redone`); Mark done's line and its Undo's are exact text.
 */
describe("w8h-github-work-rest, wave 8 (fixup): a task you redo stays yours; Mark done's words (W8f-left-2)", () => {
  const TITLE = "Write the about page in about.md";
  const NOW = Date.parse("2026-12-02T12:00:00Z");
  const merged: MergedWork = {
    number: 7,
    title: TITLE,
    files: ["about.md"],
    mergedAt: "2026-12-02T11:00:00Z",
    login: "bob",
    flagged: false,
  };
  const task = (reason: string) => ({
    id: "t1",
    title: TITLE,
    outcome: `${TITLE} is done`,
    acceptance_criteria: [],
    status: "ready" as const,
    claimed_by: null,
    reason,
  });

  it("a redone task is not matched after the critic's send-back, Stop now or Try again replaced its reason; any other task still is", () => {
    for (const reason of [
      "retry after critic revise: 2 finding(s)",
      "Stopped by you",
      "Try again: asked by you",
    ]) {
      expect(sameWorkMerged(["about.md"], [merged], TITLE, reason)?.number).toBe(7);
      expect(sameWorkMerged(["about.md"], [merged], TITLE, reason, true)).toBe(null);
      expect(
        heldByOthersWhy([task(reason)] as never, [], NOW, {
          merged: [merged],
          redone: new Set(["t1"]),
        }).has("t1"),
      ).toBe(false);
      expect(
        heldByOthersWhy([task(reason)] as never, [], NOW, {
          merged: [merged],
          redone: new Set(["other"]),
        }).get("t1")?.why,
      ).toBe("same_work_merged");
    }
  });

  it("Mark done's line and its Undo's name the merged pull request (bob's, your other computer's, another Forerunner's)", () => {
    expect(mergedPrWords({ login: "bob", number: 7 })).toBe("bob's merged pull request #7");
    expect(markedDoneLine(TITLE, { login: "bob", number: 7 })).toBe(
      `Marked "${TITLE}" done: bob's merged pull request #7 did its work.`,
    );
    expect(markedDoneUndoLine(TITLE, { login: "ada", number: 7, yours: true })).toBe(
      `Undone: "${TITLE}" is open again; your other computer's merged pull request #7 did its work, so no Start runs it.`,
    );
    expect(markedDoneLine(TITLE, { login: null, number: 7 })).toBe(
      `Marked "${TITLE}" done: another Forerunner's merged pull request #7 did its work.`,
    );
  });
});

/**
 * w8h-words-redo, wave 8 (W8h-ghw3-label; the review of w8h-github-work-rest, non-blocking 3): the
 * held merged label cuts a long login as every other held label does (40 characters, at a word,
 * "…"). Checked, not changed: `sameWorkMergedLabel` reaches the login through `prOwnerWords`, which
 * cuts it with `oneLine(login, 40)` since W8e-left-60's sibling (f16272f), the same cut as the other
 * labels' `shortTitle(login, 40)`; the review read an older path. A GitHub login holds at most 39
 * characters, so the cut only guards a stand-in's or a damaged read.
 */
describe("w8h-words-redo, wave 8: the held merged label cuts the login as the other held labels do (W8h-ghw3-label)", () => {
  it("one 60-character login, each held label", () => {
    const login = "a-very-long-name for-a-github-login that-no-person-would-pick";
    const base: TaskDisplay = {
      key: "ready",
      label: "Ready",
      tone: "neutral",
      detail: null,
      agentName: null,
      since: null,
      blocker: null,
    };
    const label = (why: Record<string, unknown>) =>
      heldDisplay("Write the menu", { login, ...why } as never, base).label;
    const cut = "a-very-long-name for-a-github-login…";
    expect(label({ why: "same_work_merged", number: 7 })).toBe(
      `Done in ${cut}'s merged pull request #7`,
    );
    expect(label({ why: "same_work", number: 7 })).toBe(`Waits for ${cut}'s pull request #7`);
    expect(label({ why: "working" })).toBe(`Waits while ${cut}'s Forerunner works on it`);
  });
});
