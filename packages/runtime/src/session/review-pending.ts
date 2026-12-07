import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { isInside, join, normalize } from "@forerunner/platform";
import type { JsonObject, JsonValue, RunRow, StateStore, TaskRow } from "@forerunner/state";
import { keptForPullRequest, PR_KEPT_GONE_REASON } from "./github-wait.ts";
import type { SearchSeen, TaskExecutionResult } from "./runner.ts";
import { keptSourcesOf } from "./web-sources.ts";

/**
 * The review-only pass (W15-27, TR-15 of ADR 0112): when a limit refused a task's review after
 * its specialist finished, the run's result is kept on that run's Run row (`artifacts`, a
 * `reviewPending` entry; no migration) with what its work looked like (`workHash`, the files it
 * changed as they were). Once the task goes on, the next session reviews that result without
 * running the specialist again, as long as the attempt is the same and the work is unchanged;
 * anything else falls back to today's rerun. The entry is cleared when the pass takes it, whatever
 * the verdict (a review refused again keeps a new one).
 *
 * The pages the run read are already kept on the row (`reviewSources`, W15-26); the entry keeps
 * the rest of what the review reads. Its report is the specialist's own words (data for the
 * critic), capped.
 */
export const REVIEW_PENDING_KEY = "reviewPending";
/** Characters of the run's final report kept for the review (the critic caps it at 24 000). */
export const MAX_KEPT_REPORT_CHARS = 24_000;

export interface ReviewPending {
  attempt: number;
  specialist: string;
  summary: string;
  finalReport: string;
  changedFiles: string[];
  workHash: string;
  prUrl?: string;
  branch?: string;
  /**
   * w8g-github-work (W8f-left-1; review B5): the run's work is kept on this computer because
   * GitHub did not answer; the pass's accept opens its pull request or keeps the wait.
   */
  prWaitsForGitHub?: boolean;
  webRule?: string;
  searchSeen?: SearchSeen[];
}

/**
 * What the work looks like now: a hash over each changed file's path and bytes (a file that is
 * gone counts as gone). Any change to them (the person's edit, a rebuild, another task) is a
 * different work, and the specialist runs again.
 */
export function workHash(root: string | undefined, files: readonly string[]): string {
  const h = createHash("sha256");
  for (const f of [...new Set(files)].sort()) {
    h.update(`${f}\0`);
    const abs = root ? normalize(join(root, ...f.split("/"))) : null;
    try {
      if (!abs || !root || !isInside(root, abs)) throw new Error("outside");
      h.update(readFileSync(abs));
    } catch {
      h.update("\0gone\0");
    }
    h.update("\0");
  }
  return h.digest("hex");
}

/** The entry for a run whose review a limit refused (`result` is what the runner reviewed). */
export function reviewPendingOf(
  result: TaskExecutionResult,
  attempt: number,
  specialist: string,
): ReviewPending {
  const changedFiles = result.changedFiles ?? [];
  return {
    attempt,
    specialist,
    summary: result.summary.slice(0, 2_000),
    finalReport: (result.finalReport ?? result.summary).slice(0, MAX_KEPT_REPORT_CHARS),
    changedFiles,
    workHash: workHash(result.worktree, changedFiles),
    ...(result.prUrl ? { prUrl: result.prUrl } : {}),
    ...(result.branch ? { branch: result.branch } : {}),
    ...(result.prWaitsForGitHub ? { prWaitsForGitHub: true } : {}),
    ...(result.webRule ? { webRule: result.webRule } : {}),
    ...(result.searchSeen?.length ? { searchSeen: result.searchSeen } : {}),
  };
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);

/** The entry a Run row keeps, or null (none, or not readable as one). */
export function pendingOfRun(run: Pick<RunRow, "artifacts">): ReviewPending | null {
  for (const a of run.artifacts ?? []) {
    if (!isObject(a)) continue;
    const p = a[REVIEW_PENDING_KEY];
    if (!isObject(p)) continue;
    if (typeof p.attempt !== "number" || typeof p.workHash !== "string") return null;
    const strings = (v: unknown) =>
      Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
    return {
      attempt: p.attempt,
      specialist: typeof p.specialist === "string" ? p.specialist : "",
      summary: typeof p.summary === "string" ? p.summary : "",
      finalReport: typeof p.finalReport === "string" ? p.finalReport : "",
      changedFiles: strings(p.changedFiles),
      workHash: p.workHash,
      ...(typeof p.prUrl === "string" ? { prUrl: p.prUrl } : {}),
      ...(typeof p.branch === "string" ? { branch: p.branch } : {}),
      ...(p.prWaitsForGitHub === true ? { prWaitsForGitHub: true } : {}),
      ...(typeof p.webRule === "string" ? { webRule: p.webRule } : {}),
      ...(Array.isArray(p.searchSeen)
        ? {
            searchSeen: (p.searchSeen as unknown[])
              .filter(isObject)
              .filter((s) => typeof s.url === "string")
              .map((s) => ({
                url: String(s.url),
                title: typeof s.title === "string" ? s.title : "",
                ...(Array.isArray(s.flagged) ? { flagged: strings(s.flagged) } : {}),
              })),
          }
        : {}),
    };
  }
  return null;
}

/** The task's latest work run (not a review, not a subagent's), from any session. */
export async function latestWorkRun(store: StateStore, taskId: string): Promise<RunRow | null> {
  const runs = (await store.run.forTask(taskId)).filter(
    (r) => r.specialist !== "critic" && !r.parent_run_id,
  );
  runs.sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id));
  return runs.at(-1) ?? null;
}

/**
 * w8g-start-tail (W8g-sm2-holdgone's two-computer edge): whether the task's latest work run ran
 * on this computer (`device`, this install's device id), so what it kept is in this computer's
 * folders. Work the person's other computer kept is not gone because it is not here. With no
 * run, nothing is kept, and it counts as here.
 *
 * w8h-start-tests (W8h-st2-nodevice, never cut): a run is here only when its session names this
 * install's device. A missing device on either side says nothing about where the work is, so it
 * is not here, and nothing here ever calls it gone. Before, with no device known here (a process
 * composed without its device row, a one-shot) a run in a session that named no device counted
 * as here, and so did such a run for the person's desk: on a shared store either could mark work
 * another computer kept as gone. Every desktop daemon and the cloud runner register a device and
 * name it on their sessions, so their own kept work still reads as here.
 */
export async function lastRunHere(
  store: StateStore,
  taskId: string,
  device: string | null,
): Promise<boolean> {
  const run = await latestWorkRun(store, taskId).catch(() => null);
  if (!run) return true;
  if (!device) return false;
  const session = await store.session.get(run.session_id).catch(() => undefined);
  return !!session?.device_id && session.device_id === device;
}

/**
 * w8g-start-tail (W8g-sm2-holdgone), the sweep behind `RuntimeApp.forgetGoneKeptWork`: the
 * project's accepted tasks whose work this computer kept for GitHub (`PR_WAITS_REASON`) but whose
 * task folder keeps it no more (`here.keepsWorkFor`) get `PR_KEPT_GONE_REASON`, so nothing
 * promises their pull request again. Skipped while a session of the project runs (it opens kept
 * work itself, and says it when its hold is gone); work the person's other computer kept is
 * there, not gone (`lastRunHere`). Returns the tasks it marked. live-early fixup 3: a task whose
 * pull request waits for GitHub's limit to lift (`keptForPullRequest`) is kept work too.
 */
export async function forgetGoneKeptWork(
  store: StateStore,
  projectId: string,
  here: { keepsWorkFor(taskId: string): boolean; deviceId: string | null },
): Promise<string[]> {
  const waiting = (
    await store.task.forProject(projectId, { status: "done" }, { limit: 10_000 })
  ).filter((t) => keptForPullRequest(t.reason) !== null);
  if (!waiting.length) return [];
  // A session of the project may be opening one now (its hold goes before its reason).
  const running = await store.session.list(
    { project_id: projectId, status: ["planned", "running"] } as never,
    { limit: 1 },
  );
  if (running.length) return [];
  const marked: string[] = [];
  for (const t of waiting) {
    if (here.keepsWorkFor(t.id)) continue;
    if (!(await lastRunHere(store, t.id, here.deviceId))) continue;
    // w8i-redo-minor-b (W8h-st2-race): one conditional write, so a session that opened its pull
    // request since any read here (it writes `pr_url` and its reason together, after its hold
    // went) is never marked gone. Before, a read and then a write: the session's write could
    // land between them, and the task read "its work is gone" beside an open pull request.
    const [row] = await store.task.updateWhere(
      { reason: PR_KEPT_GONE_REASON },
      `"id" = ? AND "status" = ? AND "reason" = ? AND "pr_url" IS NULL`,
      [t.id, "done", t.reason],
    );
    if (row) marked.push(t.id);
  }
  return marked;
}

/**
 * fixup-w8g-start-tail (review blocking 1): the accepted tasks among `tasks` whose work was kept
 * for GitHub (`PR_WAITS_REASON`) by the person's other computer (`lastRunHere` is false): only a
 * Start there opens their pull requests, so this computer's row, Next and Last result say so and
 * its start check promises none of them. Read only.
 */
export async function keptThereOf(
  store: StateStore,
  tasks: readonly Pick<TaskRow, "id" | "status" | "reason">[],
  device: string | null,
): Promise<Set<string>> {
  const there = new Set<string>();
  for (const t of tasks)
    if (
      t.status === "done" &&
      keptForPullRequest(t.reason) !== null &&
      !(await lastRunHere(store, t.id, device))
    )
      there.add(t.id);
  return there;
}

/**
 * w8-start-money (W8b-left-2, L4-money-105): whether the task's kept result waits for its review
 * (its latest work run keeps a review-pending entry of the task's current attempt), so its next
 * pass runs the critic only. The runner's plan, its `priceNow` and the Start dialog's check then
 * price that pass at the task's review part (`reviewOnlyPriceUsdMicro`), not its whole estimate.
 * Read only: the pass itself still checks that the work is unchanged (`reviewOnlyResult`).
 *
 * w8g-start-tail (W8h-od3-estimate): with `here` (the executor's `reviewWorktreeHere`), also only
 * where the kept work is on this computer and unchanged (`workHash`), as the pass checks it: on
 * the person's other computer, or with the folder gone, the pass cannot be prepared and the
 * specialist runs again, so the task is priced whole. Before, the Start dialog there priced only
 * the review. `here` answering undefined (an executor that does not say) checks nothing more.
 */
export async function reviewWaitsFor<T extends Pick<TaskRow, "id" | "attempt">>(
  store: StateStore,
  task: T,
  here?: (task: T) => Promise<string | null | undefined>,
): Promise<boolean> {
  const run = await latestWorkRun(store, task.id).catch(() => null);
  const pending = run ? pendingOfRun(run) : null;
  if (!pending || pending.attempt !== task.attempt) return false;
  if (!here) return true;
  const worktree = await here(task).catch(() => null);
  if (worktree === undefined) return true;
  return worktree !== null && workHash(worktree, pending.changedFiles) === pending.workHash;
}

/** Keeps `pending` on the run's row (replacing an earlier one). */
export async function keepPending(
  store: StateStore,
  runId: string,
  pending: ReviewPending,
): Promise<void> {
  const run = await store.run.get(runId);
  if (!run) return;
  await store.run.patch(runId, {
    artifacts: [
      ...withoutPending(run.artifacts),
      { [REVIEW_PENDING_KEY]: pending as unknown as JsonObject },
    ],
  });
}

/** Clears the run's entry (the pass took it, or it no longer applies). */
export async function clearPending(store: Pick<StateStore, "run">, run: RunRow): Promise<void> {
  if (!pendingOfRun(run)) return;
  await store.run.patch(run.id, { artifacts: withoutPending(run.artifacts) });
}

/**
 * w8i-redo-minor-a (W8h-od3-redowindow): the person's Redo of a done task (the Tasks row's Redo,
 * a rebuild card's Redo) asks for the work again, so no result kept for a review-only pass
 * applies any more. One can be left on a done task's run: the runner keeps it while the critic
 * reviews (W8h-ghwd-recovery) and drops it once the review returns, and a process that ends
 * between the verdict and the drop leaves it behind. A Redo keeps the attempt, and the work is
 * unchanged, so before the next session reviewed the old work again with no specialist call
 * ('its work was done in an earlier session') instead of doing the task again. Every run of the
 * task, in the Redo's own transaction.
 */
export async function dropKeptForRedo(
  store: Pick<StateStore, "run">,
  taskId: string,
): Promise<void> {
  for (const run of await store.run.forTask(taskId)) await clearPending(store, run);
}

function withoutPending(artifacts: readonly JsonValue[] | null | undefined): JsonValue[] {
  return (artifacts ?? []).filter((a) => !(isObject(a) && REVIEW_PENDING_KEY in a));
}

/** The result the review-only pass reviews: the kept one, with the pages the run read. */
export function keptResult(
  run: RunRow,
  pending: ReviewPending,
  worktree: string | undefined,
): TaskExecutionResult {
  const webSources = keptSourcesOf(run.artifacts);
  return {
    outcome: "done",
    specialist: pending.specialist || run.specialist,
    summary: pending.summary,
    costUsdMicro: 0,
    runId: run.id,
    ...(worktree ? { worktree } : {}),
    finalReport: pending.finalReport,
    ...(pending.changedFiles.length ? { changedFiles: pending.changedFiles } : {}),
    ...(pending.prUrl ? { prUrl: pending.prUrl } : {}),
    ...(pending.branch ? { branch: pending.branch } : {}),
    ...(pending.prWaitsForGitHub ? { prWaitsForGitHub: true } : {}),
    ...(pending.webRule ? { webRule: pending.webRule } : {}),
    ...(pending.searchSeen?.length ? { searchSeen: pending.searchSeen } : {}),
    ...(webSources.length ? { webSources } : {}),
    reviewOnly: true,
  };
}
