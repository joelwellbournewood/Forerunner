import type { GitHost, RepoRef } from "@forerunner/capabilities";
import { docFile, isGuideDoc, STANDARD_DOCS } from "@forerunner/memory";
import type { JsonObject, ProjectRow, StateStore, TaskRow } from "@forerunner/state";

/**
 * F18 (U-107, ADR 0058 amended 2026-12-13): which standard docs the project's tasks write on
 * their own branches. A task branch starts from the default branch (`PrTaskExecutor`), so a
 * Forerunner docs pull request that adds or rewrites one of these docs while such a task is
 * open makes the two change the same file: whichever merges second conflicts. Both of
 * Forerunner's docs pull requests leave these out: the plan's (`writeDocsAsPullRequest`) and
 * the scaffold's (`ProjectDocs.scaffoldOnBranch`, which the guide refresh at each session's end
 * also uses).
 */

/**
 * The standard docs a specialist's own instructions tell it to write (its `specialist.md` in
 * the registry; `intake-docs-no-conflict.test.ts` pins this against those files): the tester
 * writes the test command in docs/testing.md (rule 8).
 */
export const SPECIALIST_DOCS: Readonly<Record<string, readonly string[]>> = {
  tester: ["docs/testing.md"],
};

/**
 * The standard docs (the guide aside) that the given tasks, cancelled ones aside, write on their
 * own branches: those their specialist's instructions name (`SPECIALIST_DOCS`) and those a
 * task's title, outcome or acceptance criteria name by path ("Add a short note to README.md").
 */
export function docsTasksWrite(
  tasks: readonly Pick<
    TaskRow,
    "title" | "outcome" | "acceptance_criteria" | "specialist" | "status"
  >[],
): string[] {
  const files = STANDARD_DOCS.filter((d) => !isGuideDoc(d)).map((d) => docFile(d));
  const out = new Set<string>();
  for (const task of tasks) {
    if (task.status === "cancelled") continue;
    for (const rel of SPECIALIST_DOCS[task.specialist ?? ""] ?? []) out.add(rel);
    const text = [task.title, task.outcome, ...(task.acceptance_criteria ?? [])].join("\n");
    for (const rel of files) {
      // The path itself, not a longer one ("kite/README.md" does not name README.md).
      const path = rel.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      if (new RegExp(`(^|[^\\w./-])${path}($|[^\\w/-])`).test(text)) out.add(rel);
    }
  }
  return [...out].sort();
}

/**
 * `docsTasksWrite` of the project's tasks whose work has not reached the default branch yet: a
 * task whose pull request is merged (its merge record merged, for that pull request) is left
 * out, and so is a task done with no pull request. What a merged task wrote is on the default
 * branch, where a scaffold never writes over a file; one that did not write its doc leaves it to
 * the next scaffold.
 */
export async function docsOpenTasksWrite(
  store: Pick<StateStore, "task" | "mergeRecord">,
  projectId: string,
): Promise<string[]> {
  const tasks = await store.task.forProject(projectId, {}, { limit: 2000 });
  const open: TaskRow[] = [];
  for (const task of tasks) {
    if (task.status === "done") {
      if (!task.pr_url) continue;
      const record = await store.mergeRecord.forTask(task.id);
      if (record?.state === "merged" && record.pr_url === task.pr_url) continue;
    }
    open.push(task);
  }
  return docsTasksWrite(open);
}

/**
 * F18 (U-107, round 3): the commit Forerunner last pushed to each of the project's docs branches
 * (`summary_cache.docs_heads`, branch to commit), kept apart from `summary_cache.docs`, which the
 * scaffold's record replaces whole. A docs pull request is Forerunner's to rebuild or close only
 * while its head is still that push (`ownDocsHead`): a commit anyone else added, or a pull request
 * an earlier version opened (no record), is left as it is.
 */
export const DOCS_HEADS_KEY = "docs_heads";

/** The commit Forerunner last pushed to `branch` for the project, or null. */
export function docsHeadOf(
  project: Pick<ProjectRow, "summary_cache">,
  branch: string,
): string | null {
  const heads = (project.summary_cache as JsonObject | null | undefined)?.[DOCS_HEADS_KEY];
  if (!heads || typeof heads !== "object" || Array.isArray(heads)) return null;
  const sha = (heads as JsonObject)[branch];
  return typeof sha === "string" ? sha : null;
}

/** Whether the pull request's head is the commit Forerunner last pushed to its branch. */
export function ownDocsHead(
  project: Pick<ProjectRow, "summary_cache">,
  pr: { head: { ref: string; sha: string } },
): boolean {
  const sha = docsHeadOf(project, pr.head.ref);
  return !!sha && sha === pr.head.sha;
}

/** Records `sha` as the commit Forerunner pushed to `branch` (read fresh, other keys kept). */
export async function recordDocsHead(
  store: Pick<StateStore, "project">,
  projectId: string,
  branch: string,
  sha: string,
): Promise<void> {
  const current = await store.project.get(projectId);
  if (!current) return;
  const cache = (current.summary_cache ?? {}) as JsonObject;
  const was = cache[DOCS_HEADS_KEY];
  const heads = was && typeof was === "object" && !Array.isArray(was) ? (was as JsonObject) : {};
  await store.project.patch(projectId, {
    summary_cache: { ...cache, [DOCS_HEADS_KEY]: { ...heads, [branch]: sha } } as never,
  });
}

/**
 * What a rebuild of one of Forerunner's own docs pull requests came to (F18, U-107 round 3):
 * `rebuilt` (its branch replaced, one comment), `closed` (nothing was left to add: closed with
 * one comment, `closeEmptyDocsPr`), `stopped` (left as it was: not Forerunner's to rebuild, or no
 * repository or card to build it from).
 */
export type DocsRebuild = "rebuilt" | "closed" | "stopped";

/** The comment a docs pull request closed with nothing left to add carries. */
export const EMPTY_DOCS_PR_COMMENT =
  "Closed by Forerunner: main already has everything this pull request added.";

/** Closes a docs pull request that has nothing left to add, with one comment saying so. */
export async function closeEmptyDocsPr(host: GitHost, repo: RepoRef, number: number) {
  await host.commentOnPullRequest(repo, number, EMPTY_DOCS_PR_COMMENT);
  await host.updatePullRequest(repo, number, { state: "closed" });
}
