import {
  type FolderWorkMoved,
  type GitHost,
  type PullRequestInfo,
  type TakeOutGitResult,
  taskBranchName,
} from "@forerunner/capabilities";
import { errorMessage, log, redact } from "@forerunner/platform";
import {
  buildsOn,
  type MergeMethod,
  type MergeRecordRow,
  type StateStore,
  type TaskRow,
} from "@forerunner/state";
import type { TaskTakeOutAnswer } from "../daemon/api-types.ts";
import {
  andList,
  type FolderMove,
  folderBusySentence,
  folderNothingSentence,
  folderPutBackSentence,
  folderStuckSentence,
  folderTakenOutSentence,
  noMergeCommitSentence,
  quoted,
  type TakeOutTask,
  takeOutConflictSentence,
  takeOutOpenedSentence,
  takeOutTask,
  takeOutTitle,
  unknownShapeSentence,
} from "../daemon/take-out-words.ts";
import { githubLimitSentence, githubLimitWords } from "../github-limit-words.ts";
import { parsePullUrl } from "./merge.ts";
import { MERGED_THROUGH, throughNumberOf } from "./merge-mode.ts";

/**
 * "Take this work out" on a merged task (merged-actions, the owner's decision of 2026-11-02 on
 * merging: "'Take this work out' (revert PR naming later tasks that built on it)"). Before,
 * Done was final, Undo could not reach a merge and nothing reverted a merged pull request; a
 * pull request the person merged on GitHub by squash or rebase has a merge commit with one
 * parent or several copied commits, so `git revert -m 1` on the recorded commit would fail or
 * undo only part of it.
 *
 * `TaskTakeOut.takeOut(taskId)` reads the task's merged pull request (its merge record's merge
 * commit, else the host's), names the done tasks that built on it (`builtOn`), and asks the PR
 * executor (`PrTaskExecutor.takeOut`) for a branch from the default branch that reverts it by
 * the way it was merged (a merge commit, a squash, a rebase; anything else is refused with
 * `unknownShapeSentence`). The branch is pushed (never the default branch) and a pull request
 * "Take out: <title>" is opened whose body names those tasks; the task's merge record keeps it
 * (`take_out_pr_number`, `take_out_pr_url`, `take_out_state: "open"`), so its row reads "Taken
 * out in #9 (waiting for you to merge)" and the Overview lists it under Waiting for you to merge
 * with Merge (it has no record of its own, so it merges as it is, on the click). A revert that
 * conflicts with later work pushes nothing and asks in the Inbox for a task that does it by hand.
 */

/** The notice of a take-out that conflicted: one per task while it is open. */

/** What `PrTaskExecutor` does in git for it. */
export interface TakeOutGitPort {
  takeOut(req: {
    task: TaskRow;
    number: number;
    /** Null only with `through`: the merge commit is read from main's history (L4e-left-3). */
    mergeSha: string | null;
    headSha: string | null;
    branch: string;
    /** L4-github-112: only the task's own commits that `mergeSha` brought in (its PR was closed). */
    through?: boolean;
  }): Promise<TakeOutGitResult>;
}

/** The same in the project's folder on this computer (W1, ADR 0127): no pull request, at once. */
export interface FolderWorkPort {
  takeOutOfFolder(task: TaskRow, busy: () => Promise<boolean>): Promise<FolderWorkMoved>;
  putBackInFolder(task: TaskRow, busy: () => Promise<boolean>): Promise<FolderWorkMoved>;
}

export interface TaskTakeOutDeps {
  store: StateStore;
  host: GitHost;
  /** The PR executor (null: no repository work in this install). */
  git: (TakeOutGitPort & Partial<FolderWorkPort>) | null;
  /** W1: why the project's folder cannot be worked in now, in one sentence, or null. */
  folderHold?: (task: TaskRow) => Promise<string | null>;
  /** W1: whether the task's project is worked on in a folder on this computer. */
  inFolder?: (task: TaskRow) => Promise<boolean>;
  humanId: string;
  agentId: string;
  /** A take-out opened, merged or closed: the project's screens read again. */
  changed?: (projectId: string) => void;
  /**
   * live-early fixup 2 (W8j-stf-sourcewords): the person's time zone now, for the time GitHub's
   * rate limit lifts in a refusal.
   */
  timeZone?: () => Promise<string | undefined>;
  /**
   * ADR 0130 item 6 (F111): asks the person, in the Inbox, for the task that takes a work out by
   * hand; "there" when that task or that question is there already, null when it cannot be asked.
   */
  askForTask?: (task: TaskRow, work: TakeOutTask) => Promise<"asked" | "there" | null>;
}

/**
 * "merged" / "squash-merged" / "rebase-merged" for the pull request's words; "merged" when git
 * cannot tell a squash from a rebase (a pull request of one commit, `sure` false).
 */
function mergedHow(how: MergeMethod, sure: boolean): string {
  if (!sure) return "merged";
  return how === "squash" ? "squash-merged" : how === "rebase" ? "rebase-merged" : "merged";
}

/** The take-out pull request's body. */
function takeOutBody(
  task: TaskRow,
  number: number,
  how: { how: MergeMethod; sure: boolean },
  builtOn: readonly string[],
  /** L4-github-112: the pull request its change reached main through (its own was closed). */
  through?: number | null,
): string {
  const merged =
    through === undefined
      ? mergedHow(how.how, how.sure)
      : through
        ? `closed, its change merged through #${through}`
        : "closed, its change merged through another";
  const lines = [
    `Takes out the work of ${quoted(task.title)} (#${number}, ${merged}): it reverts that change on a branch of its own. Nothing reaches the default branch until you merge this.`,
    "",
    builtOn.length
      ? `Later tasks built on it: ${andList(builtOn.map(quoted))}. Their work may need it: check them before you merge this.`
      : "No later task built on it.",
    "",
    'Opened by Forerunner when you pressed "Take this work out".',
  ];
  return lines.join("\n");
}

/** The statuses in which no run or review of a task goes on or waits. */
const ENDED: readonly TaskRow["status"][] = ["done", "failed", "cancelled"];

const answer = (state: TaskTakeOutAnswer["state"], sentence: string): TaskTakeOutAnswer => ({
  state,
  sentence,
  number: null,
  url: null,
  builtOn: [],
});

export class TaskTakeOut {
  private readonly logger = log("take-out");

  constructor(private readonly deps: TaskTakeOutDeps) {}

  /** The done tasks that built on `task`, directly or through another, oldest first. */
  async builtOn(task: TaskRow): Promise<TaskRow[]> {
    const all = await this.deps.store.task.list({ project_id: task.project_id } as never, {
      limit: 2000,
    });
    const out: TaskRow[] = [];
    const seen = new Set([task.id]);
    let frontier = [task.id];
    while (frontier.length) {
      const next: string[] = [];
      for (const t of all)
        if (!seen.has(t.id) && buildsOn(t).some((d) => frontier.includes(d))) {
          seen.add(t.id);
          next.push(t.id);
          if (t.status === "done") out.push(t);
        }
      frontier = next;
    }
    return out;
  }

  /** The titles of the project's done tasks whose merges are among `commits`, oldest first. */
  private async tasksOf(task: TaskRow, commits: readonly string[]): Promise<string[]> {
    const records = await this.deps.store.mergeRecord.list(
      { project_id: task.project_id } as never,
      { limit: 2000 },
    );
    const out: string[] = [];
    for (const sha of commits) {
      const by = records.find((r) => r.merge_sha === sha && r.task_id !== task.id);
      const t = by ? await this.deps.store.task.get(by.task_id) : undefined;
      if (t?.status === "done") out.push(t.title);
    }
    return out;
  }

  /** The person's time zone now, for when GitHub's rate limit lifts (live-early fixup 2). */
  private async zone(): Promise<{ timeZone?: string }> {
    const zone = await this.deps.timeZone?.().catch(() => undefined);
    return zone ? { timeZone: zone } : {};
  }

  /**
   * "Take this work out" on task `taskId` (see the module comment). One at a time per task: a
   * second press while the first runs is refused, so two clicks never open two pull requests.
   */
  async takeOut(taskId: string): Promise<TaskTakeOutAnswer> {
    return this.once(taskId, "taken out", () => this.takeOutNow(taskId));
  }

  /** W1 (ADR 0127): "Put it back" on a task whose work is out of the project's folder. */
  async putBack(taskId: string): Promise<TaskTakeOutAnswer> {
    return this.once(taskId, "put back", async () => {
      const task = await this.deps.store.task.get(taskId);
      if (!task) return answer("refused", "That task no longer exists.");
      if (task.folder_work !== "out")
        return answer(
          "refused",
          `The work of ${quoted(task.title)} was not taken out of the folder.`,
        );
      return this.moveInFolder(task, true);
    });
  }

  private async once(
    taskId: string,
    how: string,
    act: () => Promise<TaskTakeOutAnswer>,
  ): Promise<TaskTakeOutAnswer> {
    if (this.running.has(taskId))
      return answer("refused", `Its work is being ${how} now: the answer comes in a moment.`);
    this.running.add(taskId);
    try {
      return await act();
    } finally {
      this.running.delete(taskId);
    }
  }

  /** The task's work out of the project's folder, or back into it (W1, ADR 0127). */
  private async moveInFolder(task: TaskRow, back: boolean): Promise<TaskTakeOutAnswer> {
    const { store, git } = this.deps;
    const hold = (await this.deps.folderHold?.(task)) ?? null;
    if (hold) return answer("refused", hold);
    let other: TaskRow | undefined;
    // Asked with the folder held: a task that is claimed after this waits for the move to end.
    const busy = async (): Promise<boolean> => {
      other = (
        await store.task.list(
          { project_id: task.project_id, status: ["claimed", "in_progress", "in_review"] } as never,
          { limit: 1 },
        )
      )[0];
      return !!other;
    };
    const moved = await (back
      ? git?.putBackInFolder?.(task, busy)
      : git?.takeOutOfFolder?.(task, busy));
    if (moved?.result === "busy" && other)
      return answer("refused", folderBusySentence(task.title, other, back));
    if (moved?.result === "stuck")
      return answer("refused", folderStuckSentence(task.title, back, moved.file));
    if (moved?.result !== "moved")
      return answer(
        "refused",
        back
          ? `Nothing of ${quoted(task.title)} is kept to put back.`
          : folderNothingSentence(task.title),
      );
    const all = await store.task.list({ project_id: task.project_id } as never, { limit: 10_000 });
    const names = new Set((back ? [] : await this.builtOn(task)).map((t) => t.id));
    for (const id of moved.later) names.add(id);
    const later = all.filter((t) => names.has(t.id) && t.status === "done").map((t) => t.title);
    const title = new Map(all.map((t) => [t.id, t.title]));
    const move: FolderMove = {
      files: moved.files,
      kept: moved.kept.map((k) => ({ ...k, by: k.by.flatMap((id) => title.get(id) ?? []) })),
      later,
      left: moved.left,
    };
    this.logger.info(back ? "work put back in the folder" : "work taken out of the folder", {
      taskId: task.id,
      files: moved.files.length,
      kept: moved.kept.length,
    });
    this.deps.changed?.(task.project_id);
    return {
      ...answer(
        !moved.files.length && moved.kept.length ? "conflict" : back ? "put_back" : "taken_out",
        back ? folderPutBackSentence(task.title, move) : folderTakenOutSentence(task.title, move),
      ),
      builtOn: later,
    };
  }

  /** The tasks whose take-out runs now in this process. */
  private readonly running = new Set<string>();

  private async takeOutNow(taskId: string): Promise<TaskTakeOutAnswer> {
    const { store, host } = this.deps;
    const refused = (sentence: string, builtOn: string[] = []): TaskTakeOutAnswer => ({
      state: "refused",
      sentence,
      number: null,
      url: null,
      builtOn,
    });
    const task = await store.task.get(taskId);
    if (!task) return refused("That task no longer exists.");
    if (!task.pr_url && task.folder_work === "out")
      return refused(`The work of ${quoted(task.title)} is out of the folder already.`);
    if (!task.pr_url && task.folder_work === "in" && ENDED.includes(task.status))
      return this.moveInFolder(task, false);
    if (!task.pr_url && (await this.deps.inFolder?.(task)))
      return refused(folderNothingSentence(task.title));
    if (task.status !== "done")
      return refused(`${quoted(task.title)} is not done, so it has no merged work to take out.`);
    const ref = task.pr_url ? parsePullUrl(task.pr_url) : null;
    if (!ref)
      return refused(
        `${quoted(task.title)} has no pull request, so there is nothing to take out of main.`,
      );
    const record = await store.mergeRecord.forTask(task.id);
    if (record?.take_out_pr_number && record.take_out_state === "open")
      return refused(
        `${quoted(task.title)} is being taken out in #${record.take_out_pr_number}: merge #${record.take_out_pr_number} to finish it.`,
      );
    if (record?.take_out_pr_number && record.take_out_state === "merged")
      return refused(`${quoted(task.title)} was taken out in #${record.take_out_pr_number}.`);
    if (!this.deps.git) return refused("Taking work out is not available here: undo it on GitHub.");
    let pr: PullRequestInfo;
    try {
      pr = await host.getPullRequest(ref.repo, ref.number);
    } catch (e) {
      this.logger.warn("pull request not read for a take-out", {
        taskId,
        error: redact(errorMessage(e)).slice(0, 300),
      });
      // live-early fixup 2 (W8j-stf-sourcewords): GitHub's rate limit is said as its limit and
      // when it lifts, never as GitHub not answering.
      const limited = githubLimitSentence(e, "nothing was taken out", {
        ...(await this.zone()),
        use: "reads",
      });
      return refused(
        limited ?? "GitHub did not answer, so nothing was taken out. Try again later.",
      );
    }
    // L4-github-112: its pull request was closed, but its reviewed change reached main through a
    // pull request that built on it (the watcher's merged-through record): only its own commits
    // that merge brought in are taken out, from that merge commit up to its reviewed head.
    const through =
      !pr.merged && record?.state === "merged" && record.last_outcome === MERGED_THROUGH
        ? { number: throughNumberOf(record), head: record.reviewed_head_sha || pr.head.sha }
        : null;
    // L4e-left-3: a merged-through record whose merge commit is not known yet (no pull request
    // could be named, or that merge was not read yet) is not refused with "Try again in a
    // minute" for good: the PR executor reads the merge commit from main's history at the press,
    // and the record keeps it once the take-out opens.
    if (through) pr = { ...pr, merged: true, mergeCommitSha: record?.merge_sha ?? null };
    if (!pr.merged)
      return refused(
        `#${ref.number} is not merged, so the work of ${quoted(task.title)} is not in main: close #${ref.number} on GitHub if you do not want it.`,
      );
    const mergeSha =
      (record?.state === "merged" && record.merge_sha) ||
      pr.mergeCommitSha ||
      record?.merge_sha ||
      null;
    if (!mergeSha && !through) return refused(unknownShapeSentence(ref.number));
    const builtOnIt = (await this.builtOn(task)).map((t) => t.title);
    let later = builtOnIt;
    // Never the id's time part alone (R-branch): two tasks of one minute shared it.
    const branch = `${task.branch?.trim() || taskBranchName(task)}-take-out`;
    let done: TakeOutGitResult;
    try {
      done = await this.deps.git.takeOut({
        task,
        number: ref.number,
        mergeSha,
        headSha: (through ? through.head : pr.head.sha) || null,
        branch,
        ...(through ? { through: true } : {}),
      });
    } catch (e) {
      this.logger.warn("take-out failed", { taskId, error: redact(errorMessage(e)).slice(0, 500) });
      const limited = githubLimitSentence(e, `${quoted(task.title)} was not taken out`, {
        ...(await this.zone()),
        use: "changes",
      });
      return refused(
        limited ??
          `${quoted(task.title)} was not taken out: GitHub or git refused it. Try again, or undo it on GitHub.`,
        later,
      );
    }
    // What changed the same files after it built on it too, whether or not it waited for it.
    const after = "later" in done && done.later ? await this.tasksOf(task, done.later) : [];
    later = [...new Set([...builtOnIt, ...after])];
    switch (done.kind) {
      case "no_repository":
        return refused(`The project of ${quoted(task.title)} has no repository.`);
      case "not_in_main":
        return refused(
          `#${ref.number}'s merge is not in main any more, so there is nothing to take out.`,
        );
      case "unknown_shape":
        return refused(unknownShapeSentence(ref.number), later);
      case "no_merge_commit":
        return refused(noMergeCommitSentence(ref.number), later);
      case "conflict": {
        const next =
          (await this.deps
            .askForTask?.(task, takeOutTask(task.title, ref.number, done.files, after))
            .catch((e: unknown) => {
              this.logger.warn("the task that takes a work out was not asked for", {
                taskId,
                error: errorMessage(e),
              });
              return null;
            })) ?? null;
        const sentence = takeOutConflictSentence(task.title, done.files, after, next);
        return { state: "conflict", sentence, number: null, url: null, builtOn: later };
      }
      case "pushed":
        break;
    }
    let opened: PullRequestInfo;
    // w8i-words-nc (W8e-left-65): a take-out whose pull request opened before a crash cut it
    // (before its record was kept) has that pull request open on its own branch, which this
    // push just updated: it is taken as this take-out's, never opened twice. The branch is this
    // install's task branch with "-take-out" (unique per task), so it is never another
    // Forerunner's pull request. A list that fails reads as none: the open below says so.
    let already: PullRequestInfo | undefined;
    try {
      already = (await host.listPullRequests(done.repo, { state: "open", head: done.branch })).find(
        (p) => p.head.ref === done.branch && p.state === "open" && !p.merged,
      );
    } catch {
      already = undefined;
    }
    if (already) opened = already;
    else
      try {
        // An earlier take-out of the same task that was closed left its pull request closed: a
        // new one is opened for the new branch.
        opened = await host.createPullRequest(done.repo, {
          title: takeOutTitle(task.title),
          body: takeOutBody(
            task,
            ref.number,
            { how: done.how, sure: done.sure !== false },
            later,
            ...(through ? [through.number] : []),
          ),
          head: done.branch,
          base: done.base,
        });
      } catch (e) {
        this.logger.warn("take-out pull request not opened", {
          taskId,
          error: redact(errorMessage(e)).slice(0, 500),
        });
        // live-early fixup 2 (W8j-stf-sourcewords): GitHub's rate limit says so and when.
        const limit = githubLimitWords(e, (await this.zone()).timeZone, "changes");
        return refused(
          limit
            ? `${limit}, so the pull request that takes ${quoted(task.title)} out did not open: open ${done.branch} on GitHub.`
            : `The branch that takes ${quoted(task.title)} out is on GitHub, but its pull request did not open: open ${done.branch} on GitHub.`,
          later,
        );
      }
    await this.keep(task, record, {
      prNumber: ref.number,
      prUrl: task.pr_url ?? opened.htmlUrl,
      // L4e-left-3: the merge commit read from main's history settles a merged-through record.
      mergeSha: done.mergeSha ?? mergeSha ?? "",
      how: done.how,
      takeOut: opened,
      // W8j-lce-factdates (N3): when GitHub merged it (none for a merge through another).
      mergedAt: through ? null : (pr.mergedAt ?? null),
    });
    this.logger.info("take-out opened", { taskId, pr: opened.number, how: done.how });
    this.deps.changed?.(task.project_id);
    return {
      state: "opened",
      sentence: takeOutOpenedSentence(task.title, opened.number, later),
      number: opened.number,
      url: opened.htmlUrl,
      builtOn: later,
    };
  }

  /**
   * The project's open take-outs, against the pull requests open on the host now: one no longer
   * open is read from the host and marked merged or closed (a closed one offers Take this work
   * out again). `open` null: read each from the host.
   */
  async settle(projectId: string, open: readonly PullRequestInfo[] | null): Promise<void> {
    const records = (
      await this.deps.store.mergeRecord.list({ project_id: projectId } as never, { limit: 2000 })
    ).filter((r) => r.take_out_state === "open" && r.take_out_pr_url);
    let moved = false;
    for (const r of records) {
      if (open?.some((p) => p.number === r.take_out_pr_number)) continue;
      const ref = parsePullUrl(r.take_out_pr_url ?? "");
      if (!ref) continue;
      try {
        const pr = await this.deps.host.getPullRequest(ref.repo, ref.number);
        if (pr.state === "open" && !pr.merged) continue;
        await this.deps.store.mergeRecord.patch(r.id, {
          take_out_state: pr.merged ? "merged" : "closed",
        });
        moved = true;
      } catch (e) {
        this.logger.warn("take-out not read", { recordId: r.id, error: errorMessage(e) });
      }
    }
    if (moved) this.deps.changed?.(projectId);
  }

  /** A take-out pull request merged on the person's click (the Overview's Merge). */
  async merged(projectId: string, number: number): Promise<void> {
    const records = await this.deps.store.mergeRecord.list({ project_id: projectId } as never, {
      limit: 2000,
    });
    for (const r of records)
      if (r.take_out_pr_number === number && r.take_out_state === "open")
        await this.deps.store.mergeRecord.patch(r.id, { take_out_state: "merged" });
  }

  /** The open take-out records of a project, by their pull request's number. */
  async openOf(projectId: string): Promise<Map<number, MergeRecordRow>> {
    const out = new Map<number, MergeRecordRow>();
    for (const r of await this.deps.store.mergeRecord.list({ project_id: projectId } as never, {
      limit: 2000,
    }))
      if (r.take_out_state === "open" && r.take_out_pr_number) out.set(r.take_out_pr_number, r);
    return out;
  }

  /** The task's merge record with its take-out (a record is made for a merge without one). */
  private async keep(
    task: TaskRow,
    record: MergeRecordRow | undefined,
    m: {
      prNumber: number;
      prUrl: string;
      mergeSha: string;
      how: MergeMethod;
      takeOut: PullRequestInfo;
      /** When GitHub merged the pull request it takes out; null when not read. */
      mergedAt: string | null;
    },
  ): Promise<void> {
    const takeOut = {
      take_out_pr_number: m.takeOut.number,
      take_out_pr_url: m.takeOut.htmlUrl,
      take_out_state: "open",
    };
    if (record) {
      // A record the watcher has not marked merged yet (the merge was on GitHub a moment ago)
      // says merged now: the host says so.
      // A merged-through record keeps no method of its own (its change came in another's merge).
      const merged =
        record.merge_sha || !m.mergeSha
          ? {}
          : record.last_outcome === MERGED_THROUGH
            ? { merge_sha: m.mergeSha }
            : { merge_sha: m.mergeSha, method: m.how };
      // W8j-lce-factdates (N3): a merged record that does not say when (merged before migration
      // 15) learns it from GitHub's read; one that says keeps its own.
      if (record.state === "merged")
        await this.deps.store.mergeRecord.patch(record.id, {
          ...takeOut,
          ...merged,
          ...(record.merged_at || !m.mergedAt ? {} : { merged_at: m.mergedAt }),
        });
      else
        await this.deps.store.mergeRecord
          .move(record.id, "merged", { ...takeOut, ...merged, merged_at: m.mergedAt })
          .catch(() => this.deps.store.mergeRecord.patch(record.id, { ...takeOut, ...merged }));
      return;
    }
    await this.deps.store.mergeRecord.insert({
      task_id: task.id,
      project_id: task.project_id,
      agent_id: this.deps.agentId,
      pr_number: m.prNumber,
      pr_url: m.prUrl,
      reviewed_head_sha: "",
      state: "merged",
      merge_sha: m.mergeSha,
      method: m.how,
      // W8j-lce-factdates (N3): GitHub's merged_at; null (no day) when it was not read, never
      // the day of this take-out.
      merged_at: m.mergedAt,
      sentence: "",
      ...takeOut,
      author_agent: this.deps.agentId,
      author_human: this.deps.humanId,
    });
  }
}
