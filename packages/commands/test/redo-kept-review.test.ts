import { REVIEW_PENDING_KEY } from "@forerunner/runtime/session/review-pending";
import type { JsonObject } from "@forerunner/state";
import { describe, expect, it } from "vitest";
import type { ExecuteResult } from "../src/index.ts";
import { world } from "./helpers.ts";

/**
 * w8i-redo-minor-a, wave 8 (W8h-od3-redowindow): the Redo of a done task drops a result kept for
 * a review-only pass on its runs. The runner keeps one while the critic reviews and drops it once
 * the review returns; an app that ends between the verdict and the drop leaves it on a done task,
 * and since a Redo keeps the attempt, the next session reviewed the old work again instead of
 * doing the task again. A Reopen of a cancelled task keeps its entry (its next run goes on).
 */
function done(r: ExecuteResult): Extract<ExecuteResult, { status: "done" }> {
  if (r.status !== "done") throw new Error(`expected done, got ${r.status}: ${JSON.stringify(r)}`);
  return r;
}
const tap = (humanId: string) => ({
  kind: "tap" as const,
  by: { kind: "human" as const, id: humanId },
});
const ENTRY = {
  [REVIEW_PENDING_KEY]: {
    attempt: 0,
    specialist: "coder",
    summary: "Wrote the page.",
    finalReport: "Wrote the page.\n\nLeft to do: nothing",
    changedFiles: ["contact.md"],
    workHash: "0".repeat(64),
  },
} as JsonObject;

describe("w8i-redo-minor-a, wave 8: a Redo drops a result kept for a review-only pass (W8h-od3-redowindow)", () => {
  it("task.reopen of a done task clears the entry on its runs and keeps the run's other artifacts; its Undo puts the task back to done; a cancelled task's Reopen keeps its entry", async () => {
    const w = await world();
    try {
      const ctx = w.ctx({ source: "ui" });
      const finished = await w.store.task.insert({
        project_id: w.pharma.id,
        title: "Write the contact page in contact.md",
        status: "done",
        reason: "The critic accepted it",
      } as never);
      const dropped = await w.store.task.insert({
        project_id: w.pharma.id,
        title: "Write the news in news.md",
        status: "cancelled",
        reason: "Cancelled by you",
      } as never);
      const runOf = async (taskId: string) =>
        w.store.run.insert({
          session_id: w.conversation.id,
          task_id: taskId,
          specialist: "coder",
          model: "fake-sonnet",
          artifacts: [{ reviewSources: [] }, ENTRY],
        } as never);
      const finishedRun = await runOf(finished.id);
      const droppedRun = await runOf(dropped.id);
      const keeps = async (runId: string) =>
        JSON.stringify((await w.store.run.mustGet(runId)).artifacts).includes(REVIEW_PENDING_KEY);
      expect(await keeps(finishedRun.id)).toBe(true);
      const redo = done(
        await w.executor.execute({
          name: "task.reopen",
          params: { task: finished.id, note: "Add the office address" },
          ctx,
          confirmation: tap(w.human.id),
        }),
      );
      // Before: the entry stayed, and the next session reviewed the old work again.
      expect(await keeps(finishedRun.id)).toBe(false);
      expect((await w.store.run.mustGet(finishedRun.id)).artifacts).toEqual([
        { reviewSources: [] },
      ]);
      expect((await w.store.task.mustGet(finished.id)).status).toBe("ready");
      done(await w.executor.undo(redo.changeLogId ?? "", ctx));
      expect((await w.store.task.mustGet(finished.id)).status).toBe("done");
      done(
        await w.executor.execute({
          name: "task.reopen",
          params: { task: dropped.id },
          ctx,
          confirmation: tap(w.human.id),
        }),
      );
      expect(await keeps(droppedRun.id)).toBe(true);
    } finally {
      await w.store.close();
    }
  });
});
