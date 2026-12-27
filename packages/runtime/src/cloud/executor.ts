import { randomUUID } from "node:crypto";
import { errorMessage, log } from "@forerunner/platform";
import type { StateStore } from "@forerunner/state";
import type { TaskExecutionResult, TaskExecutor } from "../session/runner.ts";
import type { CloudWork } from "./work.ts";

type Ctx = Parameters<TaskExecutor["execute"]>[0];

/** The `provider` of a run row whose work was done in the cloud. */
export const CLOUD_RUN_PROVIDER = "anthropic-cloud";

/**
 * The step where an agent works on a task, in the folder `dir`: when the cloud finished this task,
 * its change is put there in place of an agent's run (ADR 0138). What follows is as always: the
 * review, the clash check, the pull request, the joining. Where it does not go together with
 * newer work, the task is done here.
 */
export function withCloudWork<E extends TaskExecutor>(
  inner: E,
  dir: string,
  deps: { cloud: CloudWork; store: StateStore; billingSourceId: () => Promise<string | null> },
): E {
  const logger = log("cloud");
  const take = async (ctx: Ctx): Promise<TaskExecutionResult | null> => {
    const found = deps.cloud.finishedFor(ctx.task);
    if (!found) return null;
    const { work, task } = found;
    const specialist = ctx.item.specialist;
    let files: string[];
    try {
      const changes = await deps.cloud.changesOf(work, task);
      const put = await deps.cloud.putInto(dir, work, changes);
      if (!put.ok) {
        deps.cloud.noteUsed(
          work,
          task.id,
          -1,
          `${named(put.clash)} changed here since, on the same lines, so it is done again here.`,
        );
        ctx.onStep?.({
          kind: "note",
          text: `The cloud finished this task, but ${named(put.clash)} changed here since, on the same lines: it is done here again.`,
        });
        return null;
      }
      files = changes.map((c) => c.path);
    } catch (e) {
      logger.warn("the cloud's work could not be put in", {
        task: task.id,
        error: errorMessage(e),
      });
      deps.cloud.noteUsed(work, task.id, -1, "It could not be put in, so it is done again here.");
      ctx.onStep?.({
        kind: "note",
        text: "The cloud finished this task, but its work could not be put in: it is done here again.",
      });
      return null;
    }
    ctx.onStarted?.({ specialist });
    const report = task.saved?.report || "The cloud left no report.";
    const run = await deps.store.run.insert({
      id: randomUUID(),
      task_id: ctx.task.id,
      session_id: ctx.session.id,
      specialist,
      model: work.model,
      provider: CLOUD_RUN_PROVIDER,
      effort: "medium",
      prompt_version: "cloud",
      billing_source_id: await deps.billingSourceId(),
      tokens_in: 0,
      tokens_out: 0,
      cache_read_tokens: 0,
      cache_write_tokens: 0,
      cost_usd_micro: 0,
      ttft_ms: null,
      duration_ms: 0,
      outcome: "completed",
      artifacts: [{ report: report.slice(0, 1_500) }],
      depth: 1,
      parent_run_id: null,
      timed_out: false,
      tokens_before_compression: 0,
      tokens_after_compression: 0,
      context_transforms: [],
      headroom_used: false,
      author_agent: ctx.session.agent_id,
    });
    deps.cloud.noteUsed(work, task.id, ctx.task.attempt);
    ctx.onStep?.({
      kind: "note",
      text: `Done in the cloud; its change is put in here, at no cost: ${files.length ? named(files) : "no file changed"}.`,
    });
    return {
      outcome: "done",
      summary: report.slice(0, 2_000),
      costUsdMicro: 0,
      checksPassed: true,
      changedFiles: files,
      worktree: dir,
      runId: run.id,
      finalReport: `Done in the cloud, on a copy of the project.\n\n${report}`,
    };
  };
  return new Proxy(inner, {
    get(target, name) {
      if (name === "execute")
        return async (ctx: Ctx) => (await take(ctx)) ?? (await target.execute(ctx));
      const value = Reflect.get(target, name, target) as unknown;
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}

function named(files: readonly string[]): string {
  const more = files.length - 3;
  return `${files.slice(0, 3).join(", ")}${more > 0 ? ` and ${more} more` : ""}`;
}
