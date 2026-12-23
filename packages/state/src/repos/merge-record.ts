import { type Clock, ForerunnerError } from "@forerunner/platform";
import type { Database } from "../db/types.ts";
import { ENTITIES, type EntityDef } from "../schema.ts";
import type { MergeRecordRow, MergeRecordState, NewMergeRecord } from "../types.ts";
import { assertTransition, MERGE_RECORD_TRANSITIONS } from "../workflow.ts";
import { Repository } from "./base.ts";

/**
 * The merge of a task's reviewed pull request (ADR 0111). One row per task, written when the
 * critic accepts the task (`pin`), before anything else happens to the branch: from then on
 * every merge of that pull request is pinned to `reviewed_head_sha`, never to whatever the
 * worktree or the host holds later. The row says where the merge is (`state`, its graph in
 * `MERGE_RECORD_TRANSITIONS`) and, whenever it waits for the person, why (`sentence`).
 * `agent_id` is the install's agent that owns it: on a shared store only that agent's daemon
 * retries it.
 */
export class MergeRecordRepo extends Repository<MergeRecordRow> {
  constructor(db: Database, clock: Clock) {
    super(db, ENTITIES.merge_record as EntityDef, clock);
  }

  /**
   * live-early fixup 2 (W8j-lce-factdates, N3): a record written merged says when
   * (`merged_at`): the caller's (GitHub's `merged_at` where it read one; an explicit null when it
   * is not known), else now.
   */
  override async insert(input: Record<string, unknown>): Promise<MergeRecordRow> {
    const mergedAt =
      input.merged_at !== undefined
        ? input.merged_at
        : input.state === "merged"
          ? this.clock.nowIso()
          : null;
    return super.insert({ ...input, merged_at: mergedAt });
  }

  async forTask(taskId: string): Promise<MergeRecordRow | undefined> {
    const [row] = await this.list({ task_id: taskId }, { limit: 1 });
    return row;
  }

  /**
   * Pin the reviewed commit at an accept. A task accepted again (after a rework) moves its
   * record to the new reviewed commit and queues it; a merged one stays as it is.
   */
  async pin(
    input: NewMergeRecord & Pick<Partial<MergeRecordRow>, "reviewed_base_sha" | "own_change_id">,
  ): Promise<MergeRecordRow> {
    const current = await this.forTask(input.task_id);
    if (!current) return this.insert({ ...input, state: "queued" });
    // A merged pull request stays merged; a redo's new pull request (a fresh branch after the
    // old one was merged, dependent-branches) is a new merge, so the record starts again: the
    // graph's merged -> queued (R-pin).
    if (current.state === "merged" && current.pr_url === input.pr_url) return current;
    if (current.state !== "queued")
      assertTransition(MERGE_RECORD_TRANSITIONS, "merge_record", current.state, "queued");
    // A take-out of the old work still open on GitHub stays on the record, so it is still
    // listed and settled (Redo is refused while it is open; a record redone before that rule
    // keeps it). One merged or closed belonged to the old work and goes.
    const takeOutOpen = current.take_out_state === "open";
    return this.patch(current.id, {
      agent_id: input.agent_id,
      project_id: input.project_id ?? current.project_id,
      pr_number: input.pr_number,
      pr_url: input.pr_url,
      reviewed_head_sha: input.reviewed_head_sha,
      reviewed_base_sha: input.reviewed_base_sha ?? null,
      own_change_id: input.own_change_id ?? null,
      state: "queued",
      approval: "none",
      approved_by: null,
      sentence: "",
      last_outcome: null,
      // An accept reads the branch as it is now: a rebuild owed before it is not owed by it.
      rebuild_owed_for: null,
      ...(current.state === "merged"
        ? {
            merge_sha: null,
            method: null,
            merged_at: null,
            attempts: 0,
            // The redo's pull request holds only what the redo changed: the work merged before it
            // is this task's too, and goes with it (the walk of 2026-12-23), unless it is out.
            earlier_merges:
              current.take_out_state === "merged"
                ? null
                : [
                    ...(current.earlier_merges ?? []),
                    {
                      number: current.pr_number,
                      url: current.pr_url,
                      mergeSha: current.merge_sha,
                      headSha: current.reviewed_head_sha || null,
                      through: current.last_outcome === "merged_through",
                    },
                  ],
            put_back_pr_number: null,
            put_back_pr_url: null,
            ...(takeOutOpen
              ? {}
              : { take_out_pr_number: null, take_out_pr_url: null, take_out_state: null }),
          }
        : {}),
      author_agent: input.author_agent ?? input.agent_id,
    });
  }

  /**
   * Move the record (the graph decides which moves are legal) and write what goes with it. A
   * move to merged says when (`merged_at`, live-early fixup 2, W8j-lce-factdates N3): the
   * caller's (GitHub's `merged_at` where it read the pull request), else now; a record already
   * merged keeps its own; a move out of merged clears it.
   */
  async move(
    id: string,
    to: MergeRecordState,
    patch: Partial<Omit<MergeRecordRow, "state">> = {},
  ): Promise<MergeRecordRow> {
    const current = await this.mustGet(id);
    if (current.state !== to)
      assertTransition(MERGE_RECORD_TRANSITIONS, "merge_record", current.state, to);
    const when =
      to === "merged"
        ? current.state === "merged"
          ? // A record merged before migration 15 (no day) takes the caller's when given.
            { merged_at: current.merged_at ?? patch.merged_at ?? null }
          : { merged_at: patch.merged_at ?? this.clock.nowIso() }
        : current.state === "merged"
          ? { merged_at: null }
          : {};
    return this.patch(id, { ...patch, ...when, state: to });
  }

  /**
   * Take the record for one attempt: `merging`, one more attempt, only if nobody moved it
   * since it was read (`expectedVersion`). Null when another process took it first, so two
   * daemons on one shared store never merge the same pull request twice.
   */
  async claim(row: MergeRecordRow): Promise<MergeRecordRow | null> {
    if (row.state !== "merging")
      assertTransition(MERGE_RECORD_TRANSITIONS, "merge_record", row.state, "merging");
    try {
      return await this.update(row.id, row.version, {
        state: "merging",
        attempts: row.attempts + 1,
      });
    } catch (e) {
      if (e instanceof ForerunnerError && e.code === "version_conflict") return null;
      throw e;
    }
  }

  /**
   * R-owed (leftovers7-merge2, ADR 0111): a rebuild of the task's branch that could not run
   * (its folder was busy, held changes nobody committed, or a step failed) is kept on its record,
   * so the watcher's sweep tries it again after a restart too, and nothing merges the pull
   * request meanwhile. `dependencyId` is the task whose change the branch has not followed;
   * null says nothing is owed. A record that already owes one keeps it: the rebuild of any
   * dependency reads every one the branch holds. False when the task has no record (one accepted
   * before ADR 0111): the caller keeps that one in memory.
   */
  async oweRebuild(taskId: string, dependencyId: string | null): Promise<boolean> {
    const current = await this.forTask(taskId);
    if (!current) return false;
    if (dependencyId === null) {
      if (current.rebuild_owed_for !== null)
        await this.patch(current.id, { rebuild_owed_for: null });
      return true;
    }
    if (current.rebuild_owed_for === null)
      await this.patch(current.id, { rebuild_owed_for: dependencyId });
    return true;
  }

  /** The records of a project whose branch still owes a rebuild (R-owed), oldest first. */
  async owedRebuilds(projectId: string): Promise<MergeRecordRow[]> {
    const rows = await this.list(
      { project_id: projectId },
      { orderBy: "created_at asc", limit: 2000 },
    );
    return rows.filter((r) => r.rebuild_owed_for !== null);
  }

  /** The records of `agentId` in these states, oldest first. */
  forAgent(agentId: string, states: readonly MergeRecordState[]): Promise<MergeRecordRow[]> {
    return this.list(
      { agent_id: agentId, state: [...states] },
      { orderBy: "created_at asc", limit: 500 },
    );
  }
}
