import type { GitHost, PullRequestInfo, RepoRef } from "@forerunner/capabilities";
import { errorMessage, log } from "@forerunner/platform";
import type { ProjectRow, StateStore, TaskRow } from "@forerunner/state";
import { isDocsBranch, isProjectDocsPr, isScaffoldBranch } from "./docs.ts";
import {
  type DocsRebuild,
  type DocsRebuildDone,
  docsOpenTasksWrite,
  docsStartedTasksWrite,
  docsTasksWrite,
  ownDocsHead,
} from "./task-docs.ts";

/**
 * F18 (U-107, ADR 0058 amended 2026-12-14): Forerunner's own docs pull requests rebuilt so they
 * never conflict with what it does next. Two moments, both only for a docs pull request of this
 * project whose head is still Forerunner's own last push (`ownDocsHead`):
 *
 * - a task's start (`beforeTaskBranch`, the PR executor's `beforeBranch`): a docs pull request
 *   that adds or changes a standard doc the task writes is rebuilt without it, so the two never
 *   change the same file (a tests task added after the plan's docs pull request opened, or after
 *   a rejected plan's);
 * - the person's Merge on a docs pull request GitHub reports as conflicting (`beforeMerge`, from
 *   `ProjectPullRequests.merge`): it is rebuilt on the default branch as it is now, then merged.
 *   Round 4: while GitHub's answer is still "unknown" it is read again with the settle waits
 *   first; one that adds a doc a started task writes is rebuilt without it even when GitHub sees
 *   no clash yet (the task's pull request would conflict once this one merged); and a merge that
 *   GitHub refuses as conflicting after all is rebuilt once and tried again (`rebuild`).
 *
 * The rebuild is the one each pull request was made with: the plan's from its approved card
 * (`IntakeService.rebuildDocsPullRequest`), the scaffold's from the templates
 * (`ProjectDocs.rebuildScaffoldPr`); neither adds a file the default branch has, nor a standard
 * doc an open task writes, nor removes or overwrites one.
 */
export interface DocsRepairDeps {
  store: Pick<StateStore, "project" | "task" | "mergeRecord">;
  host: Pick<GitHost, "listPullRequests" | "getFile" | "getPullRequest" | "getBranchHead">;
  repoFor: (project: ProjectRow) => Promise<{ repo: RepoRef; base: string } | null>;
  docs: {
    rebuildScaffoldPr(
      project: ProjectRow,
      pr: PullRequestInfo,
      words: { left?: readonly string[] },
    ): Promise<DocsRebuild>;
  };
  intake: {
    rebuildDocsPullRequest(
      projectId: string,
      pr: PullRequestInfo,
      words: { left?: readonly string[] },
    ): Promise<DocsRebuild>;
  };
  /**
   * How long to wait for GitHub to work out whether a docs pull request merges: after a rebuild
   * (to show the new head too), and before the person's Merge decides while it answers "unknown"
   * (F19's waits, `HOST_SETTLE_MS`; compose passes its `mergeSettleMs`); `[]` waits not at all.
   */
  settleMs?: readonly number[];
  sleep?: (ms: number) => Promise<void>;
  /**
   * U-105 with U-107: a docs pull request a rebuild closed with nothing left to add, by address
   * (a task's start, a Merge); the header and the chat stop counting it as waiting at once
   * (`ProjectPullRequests.docsClosedHere`).
   */
  closed?: (projectId: string, url: string) => void;
}

const SETTLE_MS: readonly number[] = [1000, 2000, 4000, 8000];

export class DocsRepair {
  private readonly logger = log("docs-repair");
  /** F18 round 5: the rebuild under way, by project (one at a time: `rebuild`). */
  private readonly rebuilding = new Map<string, Promise<unknown>>();

  constructor(private readonly deps: DocsRepairDeps) {}

  /** Whether `pr` is one of this project's docs pull requests, its head Forerunner's last push. */
  own(project: ProjectRow, pr: PullRequestInfo): boolean {
    return isDocsBranch(pr.head.ref) && isProjectDocsPr(project, pr) && ownDocsHead(project, pr);
  }

  /**
   * The docs pull request rebuilt on the default branch as it is now (see the class). After a
   * rebuild, GitHub is given a few seconds to show the pushed head and to work out whether it
   * merges, as F19 waits, so the merge that follows names the new head. Round 5: one at a time
   * per project (a task's start and the person's Merge can ask together), each deciding on the
   * project as it is once the one before has finished: a pull request that rebuild pushed to is
   * no longer at the head this caller read, so it is left as it is (`stopped`).
   */
  async rebuild(project: ProjectRow, pr: PullRequestInfo): Promise<DocsRebuildDone> {
    return this.oneAtATime(project.id, async () => {
      const now = (await this.deps.store.project.get(project.id)) ?? project;
      return this.rebuildNow(now, pr);
    });
  }

  private async oneAtATime<T>(projectId: string, fn: () => Promise<T>): Promise<T> {
    const before = this.rebuilding.get(projectId) ?? Promise.resolve();
    const run = before.then(fn);
    const tail = run.catch(() => undefined);
    this.rebuilding.set(projectId, tail);
    try {
      return await run;
    } finally {
      if (this.rebuilding.get(projectId) === tail) this.rebuilding.delete(projectId);
    }
  }

  private async rebuildNow(project: ProjectRow, pr: PullRequestInfo): Promise<DocsRebuildDone> {
    if (!this.own(project, pr)) return { outcome: "stopped", left: [] };
    // F18 round 4: the docs it adds that the default branch lacks and an open task writes: the
    // rebuild leaves them to those tasks, and a pull request closed for having nothing else says so.
    const left = await this.leftToTasks(project, pr);
    const done = isScaffoldBranch(pr.head.ref)
      ? await this.deps.docs.rebuildScaffoldPr(project, pr, { left })
      : await this.deps.intake.rebuildDocsPullRequest(project.id, pr, { left });
    this.logger.info("docs pull request rebuilt on the default branch", {
      projectId: project.id,
      number: pr.number,
      outcome: done,
    });
    if (done === "rebuilt") await this.settled(project, pr);
    if (done === "closed") this.deps.closed?.(project.id, pr.htmlUrl);
    return { outcome: done, left: done === "closed" ? left : [] };
  }

  /**
   * F18 (U-107, round 4): the person pressed Merge on `pr`, one of this project's docs pull
   * requests (`own` decides). It is rebuilt on the default branch as it is now when it adds or
   * changes a doc that a task whose branch exists already writes (that task's pull request would
   * conflict once this one merged), or when GitHub says it conflicts; while GitHub's answer is
   * "unknown" (it works that out after the branch or main moved), it is read again with the
   * settle waits first. `stopped` when nothing needed doing.
   */
  async beforeMerge(project: ProjectRow, pr: PullRequestInfo): Promise<DocsRebuildDone> {
    const stopped: DocsRebuildDone = { outcome: "stopped", left: [] };
    if (!this.own(project, pr)) return stopped;
    const target = await this.deps.repoFor(project);
    if (!target) return stopped;
    const started = await docsStartedTasksWrite(this.deps.store, project.id);
    if (await this.touches(target, pr, started)) return this.rebuild(project, pr);
    const now = await this.answered(target.repo, pr.number);
    if (now?.mergeable !== false || !this.own(project, now)) return stopped;
    return this.rebuild(project, now);
  }

  /**
   * F18 (U-107, round 3): before a task's branch is made. A task that writes a standard doc
   * (`docsTasksWrite`: the tester's docs/testing.md, a doc its words name) finds every docs pull
   * request of Forerunner's that adds or changes that doc rebuilt without it. A task that writes
   * none asks GitHub nothing.
   */
  async beforeTaskBranch(task: TaskRow): Promise<void> {
    const writes = docsTasksWrite([task]);
    if (!writes.length || !task.project_id) return;
    const project = await this.deps.store.project.get(task.project_id);
    if (!project) return;
    const target = await this.deps.repoFor(project);
    if (!target) return;
    const open = await this.deps.host.listPullRequests(target.repo, { state: "open" });
    for (const pr of open) {
      if (!this.own(project, pr)) continue;
      const touches = await this.touches(target, pr, writes);
      if (!touches) continue;
      this.logger.info("a task writes a doc a docs pull request changes: rebuilt without it", {
        projectId: project.id,
        taskId: task.id,
        number: pr.number,
        doc: touches,
      });
      await this.rebuild(project, pr);
    }
  }

  /** The first of `docs` that the pull request's branch has otherwise than the default branch. */
  private async touches(
    target: { repo: RepoRef; base: string },
    pr: PullRequestInfo,
    docs: readonly string[],
  ): Promise<string | null> {
    for (const rel of docs) {
      const [mine, base] = await Promise.all([
        this.deps.host.getFile(target.repo, rel, pr.head.ref),
        this.deps.host.getFile(target.repo, rel, target.base),
      ]);
      if ((mine?.content ?? null) !== (base?.content ?? null)) return rel;
    }
    return null;
  }

  /** The docs the pull request adds that the default branch lacks and an open task writes. */
  private async leftToTasks(project: ProjectRow, pr: PullRequestInfo): Promise<string[]> {
    const target = await this.deps.repoFor(project);
    if (!target) return [];
    const left: string[] = [];
    for (const rel of await docsOpenTasksWrite(this.deps.store, project.id)) {
      const [mine, base] = await Promise.all([
        this.deps.host.getFile(target.repo, rel, pr.head.ref),
        this.deps.host.getFile(target.repo, rel, target.base),
      ]);
      if (mine && !base) left.push(rel);
    }
    return left;
  }

  /**
   * The pull request as GitHub has it once it has worked out whether it merges: read again with
   * the settle waits while it answers "unknown" (null when it could not be read).
   */
  private async answered(repo: RepoRef, number: number): Promise<PullRequestInfo | null> {
    const waits = this.deps.settleMs ?? SETTLE_MS;
    const sleep = this.deps.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
    for (let tried = 0; ; tried++) {
      const now = await this.deps.host.getPullRequest(repo, number).catch((e: unknown) => {
        this.logger.warn("GitHub was not read before the merge", { error: errorMessage(e) });
        return null;
      });
      if (!now || now.mergeable !== null) return now;
      const wait = waits[tried];
      if (wait === undefined) return now;
      await sleep(wait);
    }
  }

  /** Waits (a few seconds at most) for GitHub to show the branch's head and its merge state. */
  private async settled(project: ProjectRow, pr: PullRequestInfo): Promise<void> {
    const target = await this.deps.repoFor(project);
    if (!target) return;
    const waits = this.deps.settleMs ?? SETTLE_MS;
    const sleep = this.deps.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
    for (let tried = 0; ; tried++) {
      try {
        const [now, head] = await Promise.all([
          this.deps.host.getPullRequest(target.repo, pr.number),
          this.deps.host.getBranchHead(target.repo, pr.head.ref),
        ]);
        if ((head === null || now.head.sha === head) && now.mergeable !== null) return;
      } catch (e) {
        this.logger.warn("GitHub was not read after the rebuild", { error: errorMessage(e) });
        return;
      }
      const wait = waits[tried];
      if (wait === undefined) return;
      await sleep(wait);
    }
  }
}
