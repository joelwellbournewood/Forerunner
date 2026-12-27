/**
 * fixup-w8-feed-tail (W8d-left-9): the ready tasks another Forerunner's fresh line holds, read
 * from the status board's last good read (no GitHub call), by the runner's own rule: every file
 * the task names is in one fresh Working on now or Paused line (`matchAnnounced`'s `all`; a
 * Waiting for Merge line holds nothing). A Start skips such a task while the line is fresh
 * (`leftToOthers`, session/runner.ts), so the Overview's Next says it waits, and the header does
 * not count it among the tasks that wait for the person's Start.
 *
 * w8f-feed-nc (W8e-left-6, -43): two more holds of the runner's before-claim rules, each on a
 * fresh Waiting for Merge line: the same work (every file under the same title) waits for that
 * pull request (`sameWorkWaiting`), and a task whose failed try needs files only that pull
 * request has waits for its Merge (`needsFilesOf` its reason, `needsOthersFiles`). Both end when
 * the reader no longer sees the line (the pull request merged or closed).
 *
 * w8h-github-work-rest (W8f-left-2, never cut: money): the runner's fourth hold, over what the
 * reader saw merged: the same work (every file under the same title) in another Forerunner's
 * pull request that is merged (`sameWorkMerged`) is left to the person, who marks it done (or
 * edits it into other work); no Start runs it again. It wins over the others: the work is in the
 * default branch.
 */
import type { TaskRow } from "@forerunner/state";
import {
  type AnnouncedWork,
  type Announcer,
  linesFor,
  type MergedWork,
  matchAnnounced,
  needsFilesOf,
  needsOthersFiles,
  sameWorkMerged,
  sameWorkWaiting,
} from "../loop/status-read.ts";
import { extractPathHints } from "../session/peers.ts";
import { keptWaitOf } from "./held-display.ts";

/** Why another Forerunner's work holds a ready task here. */
export interface HeldByOther {
  login: string;
  /**
   * "working": its fresh Working on now or Paused line; the others wait for pull request
   * `number`, except "same_work_merged" (W8f-left-2): pull request `number` did the same work and
   * is merged, so the task waits for the person's Mark done.
   */
  why: "working" | "same_work" | "needs_files" | "same_work_merged";
  number?: number;
  /**
   * fixup-w8f-feed-tail (W8e-left-60's sibling): the holding line is the person's other
   * computer's (`AnnouncedWork.yours`, this install's own login): the words say "your other
   * computer", never "ada's" on Ada's own screen. Absent: another person's Forerunner.
   */
  yours?: boolean;
  /** ADR 0137: "working", but only planned there, before it was here. */
  planned?: boolean;
}

type HeldTask = Pick<
  TaskRow,
  "id" | "title" | "outcome" | "acceptance_criteria" | "status" | "claimed_by"
> &
  Partial<Pick<TaskRow, "reason">>;

/** What the status board's last read and record give the holds (`heldByOthersWhy`). */
export interface HeldOpts {
  readFailed?: boolean;
  merged?: readonly MergedWork[];
  /** fixup-w8h-github-work-rest: the tasks the person redid here (`StatusBoard.redoneTasks`). */
  redone?: ReadonlySet<string>;
  /** ADR 0137: since when this install announces a task (`StatusBoard.announcerOf`). */
  mine?: (taskId: string) => Announcer;
}

/**
 * Task id to why another Forerunner's work holds it (ready tasks only), the runner's rules.
 *
 * w8f-feed-tail (W8g-ghw2-lapsed): `readFailed` (the status board's last read could not reach
 * GitHub, `StatusBoard.lastReadFailed`): a task whose same-work or needs-files wait is kept on
 * it (its reason) and that no fresh line holds is held too, as the runner holds it while GitHub
 * cannot be read (W8f-left-3), with no login and no number (the words say "another Forerunner's
 * pull request"). Before, the screens said "Ready" for it.
 *
 * fixup-w8h-github-work-rest (W8f-left-2): `redone` (the status board's record of the tasks the
 * person redid here, `StatusBoard.redoneTasks`): never held by a merged pull request, as the
 * runner does not hold them.
 */
export function heldByOthersWhy(
  tasks: readonly HeldTask[],
  announced: readonly AnnouncedWork[],
  nowMs: number,
  opts: HeldOpts = {},
): Map<string, HeldByOther> {
  const held = new Map<string, HeldByOther>();
  if (opts.readFailed) keptWhileUnread(tasks, held);
  const merged = opts.merged ?? [];
  if (!announced.length && !merged.length) return held;
  for (const t of tasks) {
    if (t.status !== "ready" || t.claimed_by) continue;
    // The runner's files of a task (session/runner.ts, before the claim): its words' paths.
    const files = extractPathHints(
      `${t.title}\n${t.outcome}\n${(t.acceptance_criteria ?? []).join("\n")}`,
      5,
    );
    // W8f-left-2: the same work already merged on GitHub, by the runner's rule (first: it wins).
    const done = sameWorkMerged(files, merged, t.title, t.reason, opts.redone?.has(t.id));
    if (done) {
      held.set(t.id, {
        login: done.login ?? "",
        why: "same_work_merged",
        number: done.number,
        ...yoursOf(done),
      });
      continue;
    }
    const lines = linesFor(announced, opts.mine?.(t.id));
    const match = matchAnnounced(files, lines, nowMs, t.title);
    if (match?.kind === "all") {
      held.set(t.id, {
        ...{ login: match.line.login, why: "working", ...yoursOf(match.line) },
        ...(match.line.kind === "planned" ? { planned: true } : {}),
      });
      continue;
    }
    const same = sameWorkWaiting(files, announced, nowMs, t.title);
    if (same) {
      held.set(t.id, {
        login: same.login,
        why: "same_work",
        number: same.number,
        ...yoursOf(same),
      });
      continue;
    }
    const needs = needsOthersFiles(needsFilesOf(t.reason), announced, nowMs);
    if (needs)
      held.set(t.id, {
        login: needs.line.login,
        why: "needs_files",
        number: needs.line.number,
        ...yoursOf(needs.line),
      });
  }
  return held;
}

/** fixup-w8f-feed-tail: `yours: true` for a line of the person's other computer, else nothing. */
function yoursOf(line: { yours?: boolean }): { yours?: true } {
  return line.yours ? { yours: true } : {};
}

/** W8g-ghw2-lapsed: the kept waits while GitHub cannot be read (a fresh line, set after, wins). */
function keptWhileUnread(tasks: readonly HeldTask[], held: Map<string, HeldByOther>): void {
  for (const t of tasks) {
    const kept = keptWaitOf(t);
    if (kept) held.set(t.id, kept);
  }
}

/**
 * Task id to the login of the Forerunner whose work holds it (ready tasks only); "" for a kept
 * wait while GitHub cannot be read (`readFailed`).
 */
export function heldByOthers(
  tasks: readonly HeldTask[],
  announced: readonly AnnouncedWork[],
  nowMs: number,
  opts: HeldOpts = {},
): Map<string, string> {
  return new Map(
    [...heldByOthersWhy(tasks, announced, nowMs, opts)].map(([id, h]) => [id, h.login]),
  );
}
