import { signoffCard } from "@forerunner/critic";
import { SimulatedClock } from "@forerunner/platform";
import { openStore, type StateStore } from "@forerunner/state";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { requestWords } from "../src/daemon/request-words.ts";
import { requestContexts } from "../src/daemon/views.ts";
import { preparedExplain } from "../src/session/prepared-work.ts";
import { type SeededWorld, seedWorld } from "./context-helpers.ts";

/**
 * w8i-words-nc, wave 8 (W8h-ct8-explainwaits, never cut): an Inbox option's explain read only
 * facts about the project. A failed task whose dependency was reopened after it ran said, with
 * "Start a session by itself" on, "Tries again with your note, if any; a session starts for it by
 * itself.", and the Try again started none: the task waits for its dependency. The card's context
 * now carries its task's own waits (`requestContexts`), and `preparedExplain` says them first. The
 * Tasks row's twin (GET /projects/:id/tasks readyClause and Redo) is real-daemon-tasks.test.ts
 * 'w8i-words-nc, wave 8: an action's explain reads the task's own waits'.
 */
describe("w8i-words-nc, wave 8: an Inbox option's explain reads its task's own waits (W8h-ct8-explainwaits)", () => {
  let store: StateStore;
  let w: SeededWorld;
  beforeEach(async () => {
    store = await openStore({
      url: "sqlite::memory:",
      clock: new SimulatedClock("2026-12-03T07:00:00Z"),
    });
    w = await seedWorld(store, {}, { session: false });
  });
  afterEach(async () => {
    await store.close();
  });

  it("preparedExplain: the task's waits first, one, two or more, exact; none, the project's words", () => {
    const hands = { startsByItself: true };
    expect(preparedExplain({ ...hands, waitsOn: ["Write the outline"] })).toBe(
      'it runs once "Write the outline" is done',
    );
    expect(preparedExplain({ ...hands, waitsOn: ["Write the outline", "Pick the colours"] })).toBe(
      'it runs once "Write the outline" and "Pick the colours" are done',
    );
    expect(preparedExplain({ ...hands, waitsOn: ["A", "B", "C"] })).toBe(
      "it runs once the tasks it waits for are done",
    );
    expect(preparedExplain({ ...hands, waitsOn: [] })).toBe("a session starts for it by itself");
    expect(preparedExplain({ running: "this_project", waitsOn: ["Write the outline"] })).toBe(
      'it runs once "Write the outline" is done',
    );
  });

  it("a failed task's card, its dependency reopened, 'Start a session by itself' on: Try again says it runs once that is done; with the dependency done, a session starts for it", async () => {
    const insert = (title: string, status: string, dependsOn: string[] = []) =>
      store.task.insert({
        project_id: w.project,
        title,
        outcome: `${title} is done`,
        acceptance_criteria: ["it is done"],
        status,
        priority: 5,
        risk_tier: 1,
        depends_on: dependsOn,
        reason: "planned",
      } as never);
    const outline = await insert("Write the outline", "ready");
    const page = await insert("Write the page", "failed", [outline.id]);
    const card = {
      id: "card-1",
      project_id: w.project,
      task_id: page.id,
      why: '"Write the page" failed. The run changed no file.',
      steps: [],
      options: ["Try again", "Mark done anyway", "Cancel task"],
      change_card: signoffCard({
        taskId: page.id,
        reviewId: null,
        runId: "r",
        findingIds: [],
        reason: "failed",
        title: '"Write the page" failed',
        said: "The run changed no file.",
        saidBy: null,
      }),
      status: "open",
      answer: null,
    } as never;
    const tryAgain = async () => {
      const ctx = (
        await requestContexts(store, [card], async () => ({ startsByItself: true }))
      ).get("card-1");
      return requestWords(card, ctx ?? {}).choices.find((c) => c.label === "Try again")?.explain;
    };
    // Before: "Tries again with your note, if any; a session starts for it by itself."
    expect(await tryAgain()).toBe(
      'Tries again with your note, if any; it runs once "Write the outline" is done.',
    );
    await store.task.patch(outline.id, { status: "done" });
    expect(await tryAgain()).toBe(
      "Tries again with your note, if any; a session starts for it by itself.",
    );
  });
});
