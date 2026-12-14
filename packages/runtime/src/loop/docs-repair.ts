import type { GitHost, PullRequestInfo, RepoRef } from "@forerunner/capabilities";
import { errorMessage, log } from "@forerunner/platform";
import type { ProjectRow, StateStore, TaskRow } from "@forerunner/state";
import { isDocsBranch, isProjectDocsPr, isScaffoldBranch } from "./docs.ts";
import { type DocsRebuild, docsTasksWrite, ownDocsHead } from "./task-docs.ts";

/**
 * F18 (U-107, ADR 0058 amended 2026-12-14): Forerunner's own docs pull requests rebuilt so they
 * never conflict with what it does next. Two moments, both only for a docs pull request of this
 * project whose head is still Forerunner's own last push (`ownDocsHead`):
 *
 * - a task's start (`beforeTaskBranch`, the PR executor's `beforeBranch`): a docs pull request
 *   that adds or changes a standard doc the task writes is rebuilt without it, so the two never
 *   change the same file (a tests task added after the plan's docs pull request opened, or after
 *   a rejected plan's);
 * - the person's Merge on a docs pull request GitHub reports as conflicting (`rebuild`, from
 *   `ProjectPullRequests.merge`): it is rebuilt on the default branch as it is now, then merged.
 *
 * The rebuild is the one each pull request was made with: the plan's from its approved card
 * (`IntakeService.rebuildDocsPullRequest`), the scaffold's from the templates
 * (`ProjectDocs.rebuildScaffoldPr`); neither adds a file the default branch has, nor a standard
 * doc an open task writes, nor removes or overwrites one.
 */
export interface DocsRepairDeps {
  store: Pick<StateStore, "project">;
  host: Pick<GitHost, "listPullRequests" | "getFile" | "getPullRequest" | "getBranchHead">;
  repoFor: (project: ProjectRow) => Promise<{ repo: RepoRef; base: string } | null>;
  docs: { rebuildScaffoldPr(project: ProjectRow, pr: PullRequestInfo): Promise<DocsRebuild> };
  intake: {
    rebuildDocsPullRequest(
      projectId: string,
      pr: { number: number; htmlUrl: string },
    ): Promise<DocsRebuild>;
  };
  /**
   * After a rebuild, how long to wait for GitHub to show the new head and work out whether it
   * merges (F19's waits, `HOST_SETTLE_MS`); `[]` waits not at all.
   */
  settleMs?: readonly number[];
  sleep?: (ms: number) => Promise<void>;
}

const SETTLE_MS: readonly number[] = [1000, 2000, 4000, 8000];

export class DocsRepair {
  private readonly logger = log("docs-repair");

  constructor(private readonly deps: DocsRepairDeps) {}

  /** Whether `pr` is one of this project's docs pull requests, its head Forerunner's last push. */
  own(project: ProjectRow, pr: PullRequestInfo): boolean {
    return isDocsBranch(pr.head.ref) && isProjectDocsPr(project, pr) && ownDocsHead(project, pr);
  }

  /**
   * The docs pull request rebuilt on the default branch as it is now (see the class). After a
   * rebuild, GitHub is given a few seconds to show the pushed head and to work out whether it
   * merges, as F19 waits, so the merge that follows names the new head.
   */
  async rebuild(project: ProjectRow, pr: PullRequestInfo): Promise<DocsRebuild> {
    if (!this.own(project, pr)) return "stopped";
    const done = isScaffoldBranch(pr.head.ref)
      ? await this.deps.docs.rebuildScaffoldPr(project, pr)
      : await this.deps.intake.rebuildDocsPullRequest(project.id, pr);
    this.logger.info("docs pull request rebuilt on the default branch", {
      projectId: project.id,
      number: pr.number,
      outcome: done,
    });
    if (done === "rebuilt") await this.settled(project, pr);
    return done;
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
      let touches: string | null = null;
      for (const rel of writes) {
        const [mine, base] = await Promise.all([
          this.deps.host.getFile(target.repo, rel, pr.head.ref),
          this.deps.host.getFile(target.repo, rel, target.base),
        ]);
        if ((mine?.content ?? null) !== (base?.content ?? null)) {
          touches = rel;
          break;
        }
      }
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
