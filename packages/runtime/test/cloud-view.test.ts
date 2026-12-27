import { describe, expect, it } from "vitest";
import type { CloudPick } from "../src/cloud/order.ts";
import {
  canGiveUp,
  cloudCheckView,
  cloudEndedUpdate,
  cloudFacts,
  cloudNowWords,
  cloudTaskLabels,
  cloudWorkView,
} from "../src/cloud/view.ts";
import type { CloudWorkRecord } from "../src/cloud/work.ts";

/** What the person is told of work in the cloud (ADR 0138), point by point of its second review. */
const work = (saved: readonly string[], over: Partial<CloudWorkRecord> = {}): CloudWorkRecord => ({
  ...{ id: "w1", projectId: "p1", state: "here", end: "finished", model: "m" },
  ...{ startedAt: "2026-12-27T10:00:00Z", endedAt: "2026-12-27T10:05:00Z" },
  ...{ limitCents: 200, costCents: 20, bookedCents: 20 },
  tasks: ["a", "b", "c"].map((id, i) => ({
    ...{ id, title: `Write ${id}`, print: id },
    ...(saved.includes(id) ? { saved: { n: i + 1, report: "Done." } } : {}),
  })),
  ...{ leftOut: [], notes: [], sessionId: "s", askedAt: null, uploads: [], stopAsked: false },
  ...{ lastMessage: "Task b needs the opening hours, which are nowhere.", problem: null },
  ...{ handedOver: true, cleaned: true },
  ...over,
});
const none = { waiting: 0, adding: false };

describe("what is said of work in the cloud", () => {
  it("finished work that is not added says why, and is not counted as coming", () => {
    const left = new Map([["a", "You changed this task meanwhile, so it is not added."]]);
    const v = cloudWorkView(work(["a"]), { ...none, left });
    expect(v.sentence).toBe("The cloud finished 1 of 3 tasks.");
    expect(v.tasks[0]).toMatchObject({ done: true, note: left.get("a") });
    expect(cloudFacts(v)).toContain("Write a: done there (You changed this task meanwhile");
    const update = cloudEndedUpdate(work(["a"]), "Tea room", { ...none, comes: true, left });
    expect(update).toContain('"Write a": You changed this task meanwhile');
    expect(update).not.toContain("Your PC checks");
  });

  it("what the cloud left undone comes with its report, in the Update and for Chat", () => {
    const w = work(["a", "c"]);
    const here = { waiting: 2, adding: false, comes: true };
    expect(cloudEndedUpdate(w, "Tea room", here)).toBe(
      "Tea room: The cloud finished 2 of 3 tasks. Your PC checks and adds them next. It cost $0.20 on your API key. Task b needs the opening hours, which are nowhere.",
    );
    expect(cloudFacts(cloudWorkView(w, here))).toContain("Task b needs the opening hours");
  });

  it("the task it is on is the one after the last saved, not one it passed over", () => {
    const v = cloudWorkView(work(["b"], { state: "working", endedAt: null }), none);
    expect(v.sentence).toBe('Working in the cloud on "Write c": 1 of 3 tasks done.');
    expect([...cloudTaskLabels(v).values()]).toEqual([
      "Not done in the cloud so far",
      "Done in the cloud, not added here yet",
      "In the cloud now",
    ]);
    const last = cloudWorkView(work(["b", "c"], { state: "working", endedAt: null }), none);
    expect(last.sentence).toBe("Working in the cloud: 2 of 3 tasks done.");
  });

  it("Chat in another project reads that it runs now, also before the first task is done", () => {
    const v = cloudWorkView(work([], { state: "working", endedAt: null }), none);
    expect(cloudNowWords(v)).toMatch(
      /^RUNS IN THE CLOUD NOW: Working in the cloud on "Write a": 0 of 3 tasks done\. It started /,
    );
    expect(cloudNowWords(cloudWorkView(work(["a"]), none))).toBe(
      "its last work in the cloud ended 2026-12-27T10:05:00Z: The cloud finished 1 of 3 tasks.",
    );
    expect(cloudNowWords(null)).toBeNull();
  });

  it("without its key it is let go at once, and no Stop is offered that cannot reach it", () => {
    const w = work([], { state: "working", problem: "No key.", keyTrouble: true });
    expect(canGiveUp(w)).toBe(true);
    expect(cloudWorkView(w, none)).toMatchObject({ canStop: false, keyTrouble: true });
    // A line that is down for a moment is not that.
    const passing = work([], { state: "working", problem: "Cannot be reached now." });
    expect(canGiveUp(passing)).toBe(false);
    expect(cloudWorkView(passing, none).canStop).toBe(true);
  });

  it("with nothing left to spend it says so, and asks no yes to $0.00", () => {
    const pick = { tasks: [{ id: "a", title: "Write a" }], leftOut: [] } as unknown as CloudPick;
    const check = (leftUsdMicro: number | null) =>
      cloudCheckView({
        ...{ hasKey: true, pick, live: false, busy: false, estimateUsdMicro: 100_000 },
        leftUsdMicro,
      });
    expect(check(9_999)).toMatchObject({
      available: false,
      why: "Nothing is left of this month's cap or of the project's budget: raise it first.",
    });
    expect(check(10_000)).toMatchObject({ available: true, suggestedLimit: { usdMicro: 10_000 } });
    expect(check(null).available).toBe(true);
  });
});
