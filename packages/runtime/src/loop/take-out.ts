import {
  type FolderWorkMoved,
  type GitHost,
  type OwnMerge,
  type PullRequestInfo,
  type TakeOutGitResult,
  taskBranchName,
} from "@forerunner/capabilities";
import { errorMessage, log, redact } from "@forerunner/platform";
import {
  buildsOn,
  folderWorkNow,
  type MergeMethod,
  type MergeRecordRow,
  type StateStore,
  type TaskRow,
} from "@forerunner/state";
import type { TaskTakeOutAnswer, TaskTakeOutLook } from "../daemon/api-types.ts";
import {
  andList,
  byHandOffer,
  type FolderMove,
  folderBusySentence,
  folderNothingSentence,
  folderPutBackSentence,
  folderStuckSentence,
  folderTakenOutSentence,
  lookByHandSentence,
  lookPartlySentence,
  lookWholeSentence,
  noMergeCommitSentence,
  putBackConflictSentence,
  putBackOpenedSentence,
  putBackTitle,
  quoted,
  type TakeOutTask,
  takeOutConflictSentence,
  takeOutMergedSentence,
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
 *
 * The walk of 2026-12-23: `look` does the same without changing anything, so the question before it
 * says what will really happen and offers the agent's task at once (`byHand`) where it does not come
 * out by itself; a redone task goes with its earlier merges; `putBack` opens the pull request that
 * reverts the take-out; and work an agent took out by hand (`task.taken_out_by`) reads as out.
 */

/** What `PrTaskExecutor` does in git for it. */
export interface TakeOutGitPort {
  /** `mergeSha` null only with `through`: read from main's history then (L4e-left-3). */
  takeOut(
    req: OwnMerge & {
      task: TaskRow;
      branch: string;
      /** A redone task's merges before this one, newest first: their work goes too. */
      earlier?: readonly OwnMerge[];
      /** Only look: nothing is pushed (`fits`). */
      dry?: boolean;
    },
  ): Promise<TakeOutGitResult>;
}

/** The same in the project's folder on this computer (W1, ADR 0127): no pull request, at once. */
export interface FolderWorkPort {
  takeOutOfFolder(
    task: TaskRow,
    busy: () => Promise<boolean>,
    o?: { dry?: boolean },
  ): Promise<FolderWorkMoved>;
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
  /** The same task made at once, on the person's own click, with the sentence that says so. */
  addTask?: (task: TaskRow, work: TakeOutTask) => Promise<{ sentence: string }>;
  /** About what an agent's task for it costs ("about $0.40"); null when not known. */
  about?: (task: TaskRow, work: TakeOutTask) => string | null;
}

/** A merged task's pull request and merge, read before its work is taken out. */
interface OwnWork {
  number: number;
  url: string;
  record: MergeRecordRow | undefined;
  through: { number: number | null } | null;
  /** What git takes back. */
  merge: OwnMerge;
  earlier: OwnMerge[];
  mergedAt: string | null;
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
  /** The pull requests of the task before it was redone, oldest first. */
  earlier: readonly number[],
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
  const with_ = earlier.length
    ? `, with its first ${earlier.length === 1 ? "version" : "versions"} (${andList(earlier.map((n) => `#${n}`))})`
    : "";
  const lines = [
    `Takes out the work of ${quoted(task.title)} (#${number}, ${merged})${with_}: it reverts that change on a branch of its own. Nothing reaches the default branch until you merge this.`,
    "",
    builtOn.length
      ? `Later tasks built on it: ${andList(builtOn.map(quoted))}. Their work may need it: check them before you merge this.`
      : "No later task built on it.",
    "",
    'Opened by Forerunner when you pressed "Take this work out".',
  ];
  return lines.join("\n");
}

/** The names a take-out and a put-back have in the change log (no command of the registry). */
const TAKE_OUT_CHANGE = "task.take_out";
const PUT_BACK_CHANGE = "task.put_back";

/** The statuses in which no run or review of a task goes on or waits. */
const ENDED: readonly TaskRow["status"][] = ["done", "failed", "cancelled"];

/** Git or GitHub failed at it. */
interface Failed {
  kind: "failed";
  sentence: string;
}

/** A redone task's merges before its newest, newest first. */
const earlierOf = (record: MergeRecordRow | undefined): OwnMerge[] =>
  [...(record?.earlier_merges ?? [])].reverse().map(({ number, mergeSha, headSha, through }) => ({
    number,
    mergeSha,
    headSha,
    ...(through ? { through: true } : {}),
  }));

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
  async takeOut(
    taskId: string,
    { byHand = false }: { byHand?: boolean } = {},
  ): Promise<TaskTakeOutAnswer> {
    return this.once(taskId, "taken out", async () => {
      const task = await this.deps.store.task.get(taskId);
      if (!task) return answer("refused", "That task no longer exists.");
      return byHand
        ? this.byHandNow(task)
        : this.logged(task, TAKE_OUT_CHANGE, await this.takeOutNow(task));
    });
  }

  /**
   * What the press did, on the Changes page (the walk of 2026-12-23, point 19: it promised every
   * change and left these out). No Undo there: "Put it back" and "Take this work out" on the task
   * are each other's. A task added to take it out by hand is logged as Chat's tasks are.
   */
  private async logged(
    task: TaskRow,
    name: string,
    did: TaskTakeOutAnswer,
  ): Promise<TaskTakeOutAnswer> {
    if (["opened", "taken_out", "put_back"].includes(did.state))
      await this.log(task, name, did.sentence, true);
    return did;
  }

  /** One row of the change log; `yours`: the person pressed it, not somebody on GitHub. */
  private async log(
    task: Pick<TaskRow, "id" | "project_id">,
    name: string,
    sentence: string,
    yours: boolean,
  ): Promise<void> {
    const { store, humanId, agentId } = this.deps;
    try {
      await store.changeLog.record({
        human_id: yours ? humanId : null,
        agent_id: agentId,
        commands: [{ name, params: { task: task.id } }],
        scope: "project",
        project_id: task.project_id,
        undo_state: "irreversible",
        source: "ui",
        sentence,
        author_human: yours ? humanId : null,
      });
    } catch (e) {
      this.logger.warn("take-out not on the Changes page", { error: errorMessage(e) });
    }
  }

  /** "Put it back" on a task whose work is out: of the folder at once, on GitHub by a pull request. */
  async putBack(taskId: string): Promise<TaskTakeOutAnswer> {
    return this.once(taskId, "put back", async () => {
      const { store } = this.deps;
      const task = await store.task.get(taskId);
      if (!task) return answer("refused", "That task no longer exists.");
      if (task.pr_url) return this.logged(task, PUT_BACK_CHANGE, await this.putBackOnGitHub(task));
      const byHand = await this.byHandOf(task);
      if (folderWorkNow(task, byHand) !== "out")
        return answer(
          "refused",
          `The work of ${quoted(task.title)} was not taken out of the folder.`,
        );
      // What an agent took out by hand comes back by taking that task's work out.
      if (byHand && task.folder_work !== folderWorkNow(task, byHand)) {
        return this.logged(
          task,
          PUT_BACK_CHANGE,
          await this.moveInFolder(byHand, false, { as: task }),
        );
      }
      return this.logged(task, PUT_BACK_CHANGE, await this.moveInFolder(task, true));
    });
  }

  /** The task that takes `task`'s work out by hand, unless it was dropped. */
  private async byHandOf(task: TaskRow): Promise<TaskRow | undefined> {
    const by = task.taken_out_by ? await this.deps.store.task.get(task.taken_out_by) : undefined;
    return by?.status === "cancelled" ? undefined : by;
  }

  /**
   * What `takeOut` would do, with nothing changed: the question's own words. A failure to look says
   * so (`refused`), as the press would.
   */
  async look(taskId: string): Promise<TaskTakeOutLook> {
    const no = (a: TaskTakeOutAnswer): TaskTakeOutLook => ({
      result: "refused",
      sentence: a.sentence,
      builtOn: a.builtOn,
      byHand: null,
    });
    const task = await this.deps.store.task.get(taskId);
    if (!task) return no(answer("refused", "That task no longer exists."));
    const found = await this.lookAt(task);
    if ("state" in found) return no(found);
    const { work, ...look } = found;
    const about = work ? (this.deps.about?.(task, work) ?? null) : null;
    return {
      ...look,
      byHand:
        work && this.deps.addTask ? { title: work.title, sentence: byHandOffer(about) } : null,
    };
  }

  private async lookAt(
    task: TaskRow,
  ): Promise<TaskTakeOutAnswer | (Omit<TaskTakeOutLook, "byHand"> & { work: TakeOutTask | null })> {
    const refusal = await this.refusalOf(task);
    if (refusal) return refusal;
    if (!task.pr_url) {
      const moved = await this.movedInFolder(task, "out", true);
      if ("state" in moved) return moved;
      const { files, kept, later } = moved.move;
      const stays = kept.filter((k) => k.why === "lines" || k.why === "made");
      const by = [...new Set(stays.flatMap((k) => k.by))];
      const work = stays.length
        ? takeOutTask(
            task.title,
            null,
            stays.map((k) => k.file),
            by,
            task.outcome,
          )
        : null;
      return {
        result: files.length ? (kept.length ? "partly" : "whole") : "by_hand",
        sentence: files.length
          ? kept.length
            ? lookPartlySentence(files.length, kept)
            : lookWholeSentence(files.length, true)
          : folderTakenOutSentence(task.title, moved.move),
        builtOn: [...later],
        work,
      };
    }
    const own = await this.ownWork(task);
    if ("state" in own) return own;
    const { done, builtOn, after } = await this.revert(task, own, true);
    if (done.kind === "fits")
      return {
        result: "whole",
        sentence: lookWholeSentence(done.files.length, false),
        builtOn,
        work: null,
      };
    if (done.kind === "conflict")
      return {
        result: "by_hand",
        sentence: lookByHandSentence(done.files, after),
        builtOn,
        work: takeOutTask(task.title, own.number, done.files, after, task.outcome),
      };
    return this.refusedOf(task, own, done, builtOn);
  }

  /** The agent's task that takes the work out by hand, made on the person's click. */
  private async byHandNow(task: TaskRow): Promise<TaskTakeOutAnswer> {
    const found = await this.lookAt(task);
    if ("state" in found) return found;
    if (!found.work || !this.deps.addTask)
      return answer("refused", `${quoted(task.title)} comes out by itself: press Take it out.`);
    const added = await this.deps.addTask(task, found.work);
    this.deps.changed?.(task.project_id);
    return { ...answer("task_added", added.sentence), builtOn: found.builtOn };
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

  /**
   * The task's work out of the project's folder, or back into it (W1, ADR 0127). `as`: the work
   * that comes back when `task`, which took it out by hand, is taken out.
   */
  private async moveInFolder(
    task: TaskRow,
    back: boolean,
    { as }: { as?: TaskRow } = {},
  ): Promise<TaskTakeOutAnswer> {
    const moved = await this.movedInFolder(task, back ? "back" : "out", false);
    if ("state" in moved) return moved;
    const { move } = moved;
    this.logger.info(back ? "work put back in the folder" : "work taken out of the folder", {
      taskId: task.id,
      files: move.files.length,
      kept: move.kept.length,
    });
    // Its own take-out went before the one by hand: both come back.
    if (as && move.files.length && as.folder_work === "out") await this.moveInFolder(as, true);
    this.deps.changed?.(task.project_id);
    const returns = back || !!as;
    return {
      ...answer(
        !move.files.length && move.kept.length ? "conflict" : returns ? "put_back" : "taken_out",
        returns
          ? folderPutBackSentence((as ?? task).title, move)
          : folderTakenOutSentence(task.title, move),
      ),
      builtOn: [...move.later],
    };
  }

  private async movedInFolder(
    task: TaskRow,
    way: "out" | "back",
    dry: boolean,
  ): Promise<TaskTakeOutAnswer | { move: FolderMove }> {
    const { store, git } = this.deps;
    const back = way === "back";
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
      : git?.takeOutOfFolder?.(task, busy, ...(dry ? [{ dry }] : [])));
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
    const title = new Map(all.map((t) => [t.id, t.title]));
    return {
      move: {
        files: moved.files,
        kept: moved.kept.map((k) => ({ ...k, by: k.by.flatMap((id) => title.get(id) ?? []) })),
        later: all.filter((t) => names.has(t.id) && t.status === "done").map((t) => t.title),
        left: moved.left,
      },
    };
  }

  /** The tasks whose take-out runs now in this process. */
  private readonly running = new Set<string>();

  /** Why there is nothing to take out of `task`, or null. */
  private async refusalOf(task: TaskRow): Promise<TaskTakeOutAnswer | null> {
    const { store } = this.deps;
    const refused = (sentence: string) => answer("refused", sentence);
    const name = quoted(task.title);
    const byHand = await this.byHandOf(task);
    if (byHand && byHand.status !== "done")
      return refused(`The task ${quoted(byHand.title)} takes the work of ${name} out by hand.`);
    if (!task.pr_url) {
      const work = folderWorkNow(task, byHand);
      if (work === "out" && (work !== task.folder_work || !task.folder_left?.length))
        return refused(`The work of ${name} is out of the folder already.`);
      if (work && ENDED.includes(task.status)) return null;
      if (await this.deps.inFolder?.(task)) return refused(folderNothingSentence(task.title));
    }
    if (task.status !== "done")
      return refused(`${name} is not done, so it has no merged work to take out.`);
    if (!task.pr_url || !parsePullUrl(task.pr_url))
      return refused(`${name} has no pull request, so there is nothing to take out of main.`);
    const record = await store.mergeRecord.forTask(task.id);
    if (record?.put_back_pr_number)
      return refused(
        `${name} is being put back in #${record.put_back_pr_number}: merge or close #${record.put_back_pr_number} first.`,
      );
    if (record?.take_out_pr_number && record.take_out_state === "open")
      return refused(
        `${name} is being taken out in #${record.take_out_pr_number}: merge #${record.take_out_pr_number} to finish it.`,
      );
    if (record?.take_out_pr_number && record.take_out_state === "merged")
      return refused(`${name} was taken out in #${record.take_out_pr_number}.`);
    if (!this.deps.git) return refused("Taking work out is not available here: undo it on GitHub.");
    return null;
  }

  /** A pull request read from GitHub, or the words when it cannot be. */
  private async read(
    ref: NonNullable<ReturnType<typeof parsePullUrl>>,
    nothing: string,
  ): Promise<PullRequestInfo | TaskTakeOutAnswer> {
    try {
      return await this.deps.host.getPullRequest(ref.repo, ref.number);
    } catch (e) {
      this.logger.warn("pull request not read for a take-out", {
        number: ref.number,
        error: redact(errorMessage(e)).slice(0, 300),
      });
      // live-early fixup 2 (W8j-stf-sourcewords): GitHub's rate limit is said as its limit and
      // when it lifts, never as GitHub not answering.
      const limited = githubLimitSentence(e, nothing, { ...(await this.zone()), use: "reads" });
      return answer("refused", limited ?? `GitHub did not answer, so ${nothing}. Try again later.`);
    }
  }

  /** The task's merge as GitHub and its record have it, or why there is none to take back. */
  private async ownWork(task: TaskRow): Promise<OwnWork | TaskTakeOutAnswer> {
    const refused = (sentence: string) => answer("refused", sentence);
    const ref = parsePullUrl(task.pr_url as string) as NonNullable<ReturnType<typeof parsePullUrl>>;
    const record = await this.deps.store.mergeRecord.forTask(task.id);
    let pr = await this.read(ref, "nothing was taken out");
    if ("sentence" in pr) return pr;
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
    return {
      number: ref.number,
      url: task.pr_url as string,
      record,
      through,
      merge: {
        number: ref.number,
        mergeSha,
        headSha: (through ? through.head : pr.head.sha) || null,
        ...(through ? { through: true } : {}),
      },
      earlier: earlierOf(record),
      // W8j-lce-factdates (N3): when GitHub merged it (none for a merge through another).
      mergedAt: through ? null : (pr.mergedAt ?? null),
    };
  }

  /** The revert in git, or a look at it; what built on the work is named with it. */
  private async revert(
    task: TaskRow,
    own: OwnWork,
    dry: boolean,
  ): Promise<{ done: TakeOutGitResult | Failed; builtOn: string[]; after: string[] }> {
    const builtOnIt = (await this.builtOn(task)).map((t) => t.title);
    const done = await this.inGit(task, own, "take-out", dry);
    // What changed the same files after it built on it too, whether or not it waited for it.
    const after = "later" in done && done.later ? await this.tasksOf(task, done.later) : [];
    return { done, builtOn: [...new Set([...builtOnIt, ...after])], after };
  }

  private async inGit(
    task: TaskRow,
    own: Pick<OwnWork, "merge" | "earlier">,
    what: "take-out" | "put-back",
    dry = false,
  ): Promise<TakeOutGitResult | Failed> {
    try {
      return await (this.deps.git as TakeOutGitPort).takeOut({
        task,
        ...own.merge,
        // Never the id's time part alone (R-branch): two tasks of one minute shared it.
        branch: `${task.branch?.trim() || taskBranchName(task)}-${what}`,
        ...(own.earlier.length ? { earlier: own.earlier } : {}),
        ...(dry ? { dry } : {}),
      });
    } catch (e) {
      this.logger.warn(`${what} failed`, {
        taskId: task.id,
        error: redact(errorMessage(e)).slice(0, 500),
      });
      const not = `${quoted(task.title)} was not ${what === "take-out" ? "taken out" : "put back"}`;
      const limited = githubLimitSentence(e, not, { ...(await this.zone()), use: "changes" });
      return {
        kind: "failed",
        sentence: limited ?? `${not}: GitHub or git refused it. Try again, or undo it on GitHub.`,
      };
    }
  }

  /** The words of what git could not take back. */
  private refusedOf(
    task: TaskRow,
    own: { number: number },
    done: TakeOutGitResult | Failed,
    builtOn: string[],
  ): TaskTakeOutAnswer {
    const refused = (sentence: string): TaskTakeOutAnswer => ({
      ...answer("refused", sentence),
      builtOn,
    });
    switch (done.kind) {
      case "failed":
        return refused(done.sentence);
      case "no_repository":
        return refused(`The project of ${quoted(task.title)} has no repository.`);
      case "not_in_main":
        return refused(
          `#${own.number}'s merge is not in main any more, so there is nothing to take out.`,
        );
      case "no_merge_commit":
        return refused(noMergeCommitSentence(own.number));
      default:
        return refused(
          unknownShapeSentence(
            done.kind === "unknown_shape" ? (done.number ?? own.number) : own.number,
          ),
        );
    }
  }

  private async takeOutNow(task: TaskRow): Promise<TaskTakeOutAnswer> {
    const refusal = await this.refusalOf(task);
    if (refusal) return refusal;
    if (!task.pr_url) return this.moveInFolder(task, false);
    const own = await this.ownWork(task);
    if ("state" in own) return own;
    const { done, builtOn, after } = await this.revert(task, own, false);
    if (done.kind === "conflict") {
      const work = takeOutTask(task.title, own.number, done.files, after, task.outcome);
      const next =
        (await this.deps.askForTask?.(task, work).catch((e: unknown) => {
          this.logger.warn("the task that takes a work out was not asked for", {
            taskId: task.id,
            error: errorMessage(e),
          });
          return null;
        })) ?? null;
      const sentence = takeOutConflictSentence(task.title, done.files, after, next);
      return { state: "conflict", sentence, number: null, url: null, builtOn };
    }
    if (done.kind !== "pushed") return this.refusedOf(task, own, done, builtOn);
    const { through } = own;
    const opened = await this.open(done, `takes ${quoted(task.title)} out`, {
      title: takeOutTitle(task.title),
      body: takeOutBody(
        task,
        [...own.earlier].reverse().map((m) => m.number),
        own.number,
        { how: done.how, sure: done.sure !== false },
        builtOn,
        ...(through ? [through.number] : []),
      ),
    });
    if ("sentence" in opened) return { ...opened, builtOn };
    await this.keep(task, own.record, {
      prNumber: own.number,
      prUrl: own.url,
      // L4e-left-3: the merge commit read from main's history settles a merged-through record.
      mergeSha: done.mergeSha ?? own.merge.mergeSha ?? "",
      how: done.how,
      takeOut: opened,
      mergedAt: own.mergedAt,
    });
    this.logger.info("take-out opened", { taskId: task.id, pr: opened.number, how: done.how });
    this.deps.changed?.(task.project_id);
    return {
      state: "opened",
      sentence: takeOutOpenedSentence(task.title, opened.number, builtOn),
      number: opened.number,
      url: opened.htmlUrl,
      builtOn,
    };
  }

  /** The pull request of a pushed branch, or why it did not open. */
  private async open(
    done: Extract<TakeOutGitResult, { kind: "pushed" }>,
    does: string,
    words: { title: string; body: string },
  ): Promise<PullRequestInfo | TaskTakeOutAnswer> {
    const { host } = this.deps;
    // w8i-words-nc (W8e-left-65): a take-out whose pull request opened before a crash cut it
    // (before its record was kept) has that pull request open on its own branch, which this
    // push just updated: it is taken as this take-out's, never opened twice. The branch is this
    // install's task branch with "-take-out" (unique per task), so it is never another
    // Forerunner's pull request. A list that fails reads as none: the open below says so.
    const already = await host
      .listPullRequests(done.repo, { state: "open", head: done.branch })
      .then((prs) => prs.find((p) => p.head.ref === done.branch && p.state === "open" && !p.merged))
      .catch(() => undefined);
    if (already) return already;
    try {
      // An earlier one of the same task that was closed left its pull request closed: a new one is
      // opened for the new branch.
      return await host.createPullRequest(done.repo, {
        ...words,
        head: done.branch,
        base: done.base,
      });
    } catch (e) {
      this.logger.warn("take-out pull request not opened", {
        branch: done.branch,
        error: redact(errorMessage(e)).slice(0, 500),
      });
      // live-early fixup 2 (W8j-stf-sourcewords): GitHub's rate limit says so and when.
      const limit = githubLimitWords(e, (await this.zone()).timeZone, "changes");
      return answer(
        "refused",
        limit
          ? `${limit}, so the pull request that ${does} did not open: open ${done.branch} on GitHub.`
          : `The branch that ${does} is on GitHub, but its pull request did not open: open ${done.branch} on GitHub.`,
      );
    }
  }

  /** "Put it back" on GitHub: a pull request that reverts the merged one that took it out. */
  private async putBackOnGitHub(task: TaskRow): Promise<TaskTakeOutAnswer> {
    const refused = (sentence: string) => answer("refused", sentence);
    const { store } = this.deps;
    const record = await store.mergeRecord.forTask(task.id);
    const name = quoted(task.title);
    const back = record?.put_back_pr_number;
    if (back) return refused(`${name} is being put back in #${back}: merge #${back} to finish it.`);
    const out = record?.take_out_pr_number;
    if (!record || !out || record.take_out_state !== "merged")
      return refused(`The work of ${name} was not taken out.`);
    if (!this.deps.git) return refused("Putting work back is not available here: do it on GitHub.");
    const ref = parsePullUrl(record.take_out_pr_url ?? "");
    if (!ref) return refused(unknownShapeSentence(out));
    const pr = await this.read(ref, "nothing was put back");
    if ("sentence" in pr) return pr;
    if (!pr.merged || !pr.mergeCommitSha) return refused(unknownShapeSentence(out));
    // Taken out by hand: that task may have been redone too.
    const byHand = (await this.recordsOf(task.project_id)).find(
      (r) => r.pr_number === out && r.task_id !== task.id,
    );
    const merge = { number: out, mergeSha: pr.mergeCommitSha, headSha: pr.head.sha || null };
    const done = await this.inGit(task, { merge, earlier: earlierOf(byHand) }, "put-back");
    if (done.kind === "conflict")
      return {
        ...answer(
          "conflict",
          putBackConflictSentence(
            task.title,
            done.files,
            await this.tasksOf(task, done.later ?? []),
          ),
        ),
      };
    if (done.kind !== "pushed") return this.refusedOf(task, { number: out }, done, []);
    const opened = await this.open(done, `puts ${name} back`, {
      title: putBackTitle(task.title),
      body: [
        `Puts the work of ${name} (#${record.pr_number}) back: it reverts #${out}, which took it out. Nothing reaches the default branch until you merge this.`,
        "",
        'Opened by Forerunner when you pressed "Put it back".',
      ].join("\n"),
    });
    if ("sentence" in opened) return opened;
    await store.mergeRecord.patch(record.id, {
      put_back_pr_number: opened.number,
      put_back_pr_url: opened.htmlUrl,
    });
    this.logger.info("put-back opened", { taskId: task.id, pr: opened.number });
    this.deps.changed?.(task.project_id);
    return {
      state: "opened",
      sentence: putBackOpenedSentence(task.title, opened.number),
      number: opened.number,
      url: opened.htmlUrl,
      builtOn: [],
    };
  }

  private recordsOf(projectId: string): Promise<MergeRecordRow[]> {
    return this.deps.store.mergeRecord.list({ project_id: projectId } as never, { limit: 2000 });
  }

  /**
   * A task's pull request merged: when that task took another's work out by hand, that work reads
   * as taken out in it, with Put it back. `merged` is the pull request whose merge did it, when
   * that is another one than the task's own.
   */
  async doneByHand(
    task: TaskRow,
    pr: { number: number; url: string },
    merged: number = pr.number,
  ): Promise<void> {
    const { store } = this.deps;
    const others = await store.task.list({ project_id: task.project_id } as never, {
      limit: 10_000,
    });
    for (const t of others.filter((o) => o.taken_out_by === task.id)) {
      const record = await store.mergeRecord.forTask(t.id);
      if (record?.state !== "merged") continue;
      await store.mergeRecord.patch(record.id, {
        take_out_pr_number: pr.number,
        take_out_pr_url: pr.url,
        take_out_state: "merged",
      });
      if (record.take_out_state !== "merged" || record.take_out_pr_number !== pr.number)
        await this.moved(t, merged, false, false);
      this.deps.changed?.(task.project_id);
    }
  }

  /**
   * The project's open take-outs, against the pull requests open on the host now: one no longer
   * open is read from the host and marked merged or closed (a closed one offers Take this work
   * out again). `open` null: read each from the host.
   */
  async settle(projectId: string, open: readonly PullRequestInfo[] | null): Promise<void> {
    let moved = false;
    for (const [number, { url }] of await this.openOf(projectId)) {
      if (open?.some((p) => p.number === number)) continue;
      const ref = parsePullUrl(url);
      if (!ref) continue;
      try {
        const pr = await this.deps.host.getPullRequest(ref.repo, ref.number);
        if (pr.state === "open" && !pr.merged) continue;
        await this.ended(projectId, number, !!pr.merged, false);
        moved = true;
      } catch (e) {
        this.logger.warn("take-out not read", { number, error: errorMessage(e) });
      }
    }
    if (moved) this.deps.changed?.(projectId);
  }

  /** A take-out or put-back pull request merged on the person's click (the Overview's Merge). */
  async merged(projectId: string, number: number): Promise<void> {
    await this.ended(projectId, number, true, true);
  }

  /** A task's story ends with where its work is now, not with the press that asked for it. */
  private moved(
    task: Pick<TaskRow, "id" | "project_id" | "title">,
    number: number,
    back: boolean,
    yours: boolean,
  ): Promise<void> {
    return this.log(
      task,
      back ? PUT_BACK_CHANGE : TAKE_OUT_CHANGE,
      takeOutMergedSentence(task.title, number, back),
      yours,
    );
  }

  private async ended(
    projectId: string,
    number: number,
    merged: boolean,
    yours: boolean,
  ): Promise<void> {
    const said = async (taskId: string, back: boolean) => {
      const task = merged ? await this.deps.store.task.get(taskId) : undefined;
      if (task) await this.moved(task, number, back, yours);
    };
    const { mergeRecord } = this.deps.store;
    const NOT_OUT = { take_out_pr_number: null, take_out_pr_url: null, take_out_state: null };
    const NOT_BACK = { put_back_pr_number: null, put_back_pr_url: null };
    const records = await this.recordsOf(projectId);
    for (const r of records) {
      if (r.put_back_pr_number === number) {
        // Back: its work is in main as before it was taken out, and can be taken out again.
        await mergeRecord.patch(r.id, { ...NOT_BACK, ...(merged ? NOT_OUT : {}) });
        await said(r.task_id, true);
        if (!merged) continue;
        // It was taken out by hand: the work of the task that did that is out with it.
        for (const o of records)
          if (o.id !== r.id && o.pr_number === r.take_out_pr_number) {
            await mergeRecord.patch(o.id, {
              take_out_pr_number: number,
              take_out_pr_url: r.put_back_pr_url,
              take_out_state: "merged",
            });
            await said(o.task_id, false);
          }
        // The other way round: the task that did it is back, so the work it took out is out again.
        const task = await this.deps.store.task.get(r.task_id);
        if (task) await this.doneByHand(task, { number: r.pr_number, url: r.pr_url }, number);
      } else if (r.take_out_pr_number === number && r.take_out_state === "open") {
        await mergeRecord.patch(r.id, { take_out_state: merged ? "merged" : "closed" });
        await said(r.task_id, false);
        // The work of a task that took another's out by hand: that other work is back.
        for (const o of merged ? records : [])
          if (o.id !== r.id && o.take_out_pr_number === r.pr_number) {
            await mergeRecord.patch(o.id, NOT_OUT);
            await said(o.task_id, true);
          }
      }
    }
  }

  /** The open take-out and put-back pull requests of a project, by their number. */
  async openOf(
    projectId: string,
  ): Promise<Map<number, { task_id: string; url: string; back: boolean }>> {
    const out = new Map<number, { task_id: string; url: string; back: boolean }>();
    for (const r of await this.recordsOf(projectId)) {
      const { task_id } = r;
      if (r.take_out_state === "open" && r.take_out_pr_number)
        out.set(r.take_out_pr_number, { task_id, url: r.take_out_pr_url ?? "", back: false });
      if (r.put_back_pr_number)
        out.set(r.put_back_pr_number, { task_id, url: r.put_back_pr_url ?? "", back: true });
    }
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
