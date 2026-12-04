import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "@forerunner/platform";
import { afterEach, describe, expect, it } from "vitest";
import { latestWorkRun, pendingOfRun } from "../src/session/review-pending.ts";
import type { TaskExecutor } from "../src/session/runner.ts";
import { QUIT_REASON } from "../src/session/stop-words.ts";
import { doneExecutor, type LoopWorld, loopWorld } from "./loop-helpers.ts";

/**
 * w8j-carried-rest, wave 8 (W8j-rvquit-nocritic, never cut: money). The PR executor keeps a paid
 * run's result ahead of its push (`keepResult`, W8i-ma-quitpush), so a push Quit cuts short is
 * finished at the next Start with no second specialist run. The runner's `keepResult` kept it
 * only with a critic (`if (!this.deps.critic) return;`), and the review-only pass ran only with
 * one: in a runner composed without a critic, a task Quit cut short in its push was run again at
 * the next Start, its specialist paid twice. Now the result is kept whether or not a critic is
 * set, and the next Start pushes it and opens its pull request with no specialist call.
 *
 * The executor here stands in for the PR executor's contract: it keeps the result ahead of the
 * push (`keepResult` with `prWaitsForGitHub`), Quit stops the session while it pushes, and the
 * push ends cut (`killed`). Its `prepareReview` finds the work where the run left it and
 * `openWaitingPullRequest` pushes the kept work and opens its pull request.
 */
describe("w8j-carried-rest, wave 8: a push Quit cut short is finished at the next Start with no second specialist run, with no critic set (W8j-rvquit-nocritic)", () => {
  const dirs: string[] = [];
  const worlds: LoopWorld[] = [];
  afterEach(async () => {
    for (const w of worlds.splice(0)) await w.close();
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });

  function pushingExecutor(w: LoopWorld, worktree: string) {
    const inner = doneExecutor(w, { worktree, changedFiles: ["notes.md"] });
    const calls = { execute: 0, opened: 0 };
    const executor: TaskExecutor = {
      async execute(ctx) {
        calls.execute += 1;
        const done = await inner.execute(ctx);
        writeFileSync(join(worktree, "notes.md"), "The notes.\n");
        const branch = `fr/${ctx.task.id}-write-the-notes`;
        // Ahead of the push, as the PR executor's `keepAhead` does.
        await ctx.keepResult?.({
          ...done,
          outcome: "in_review",
          branch,
          changedFiles: ["notes.md"],
          prWaitsForGitHub: true,
          worktree,
        });
        // Quit while it pushes: the push ends cut short.
        await w.kill.stop("all", QUIT_REASON, { by: "quit" });
        return { ...done, outcome: "killed", summary: "The push was cut short." };
      },
      prepareReview: async () => ({ worktree }),
      reviewWorktreeHere: async () => worktree,
      openWaitingPullRequest: async ({ task }) => {
        calls.opened += 1;
        return {
          status: "opened",
          prUrl: "https://github.test/o/site/pull/7",
          branch: `fr/${task.id}-write-the-notes`,
          cutShort: true,
        };
      },
    };
    return { executor, calls };
  }

  it("no critic: the next Start pushes the kept work and opens its pull request without running the specialist again", async () => {
    const w = await loopWorld();
    worlds.push(w);
    const worktree = mkdtempSync(join(tmpdir(), "fr-quit-nocritic-"));
    dirs.push(worktree);
    const task = await w.addTask("Write the notes page", { risk_tier: 1 });
    const first = pushingExecutor(w, worktree);
    await w
      .start(w.runner(first.executor, { critic: undefined }))
      .catch((e: unknown) => e as Error);
    expect(first.calls.execute).toBe(1);
    // Kept on the run's row for the next Start, though no critic is set.
    const kept = await latestWorkRun(w.store, task.id);
    expect(kept && pendingOfRun(kept)).toMatchObject({ prWaitsForGitHub: true });
    // Quit gave the task back.
    w.kill.resume();
    const back = await w.store.task.mustGet(task.id);
    if (back.status !== "ready")
      await w.store.task.releaseClaim(task.id, w.alice, "Forerunner was closed", null);

    // The next Start: no specialist run; the kept work's pull request opens.
    const second = pushingExecutor(w, worktree);
    w.events.splice(0);
    const result = await w.start(w.runner(second.executor, { critic: undefined }));
    expect(second.calls.execute).toBe(0);
    expect(second.calls.opened).toBe(1);
    const now = await w.store.task.mustGet(task.id);
    expect(now.pr_url).toBe("https://github.test/o/site/pull/7");
    // With no critic, a finished task waits in review (as after any run with no critic).
    expect(now.status).toBe("in_review");
    expect(result.inReview).toEqual([task.id]);
    const lines = w.events.map((e) => (e.payload as { line?: string }).line).filter(Boolean);
    expect(lines).toContain('"Write the notes page" has its pull request #7 now.');
    // Nothing kept is left behind for a later pass.
    const after = await latestWorkRun(w.store, task.id);
    expect(after && pendingOfRun(after)).toBeNull();
    // The specialist was paid once.
    expect((await w.store.costLedger.sum({ taskId: task.id })).entries).toBe(1);
  });
});
