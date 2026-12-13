import { docFile, isGuideDoc, STANDARD_DOCS } from "@forerunner/memory";
import type { StateStore, TaskRow } from "@forerunner/state";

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
