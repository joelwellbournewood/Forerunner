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
 */
import type { TaskRow } from "@forerunner/state";
import {
  type AnnouncedWork,
  matchAnnounced,
  needsFilesOf,
  needsOthersFiles,
  sameWorkWaiting,
} from "../loop/status-read.ts";
import { extractPathHints } from "../session/peers.ts";

/** Why another Forerunner's work holds a ready task here. */
export interface HeldByOther {
  login: string;
  /** "working": its fresh Working on now or Paused line; the others wait for pull request `number`. */
  why: "working" | "same_work" | "needs_files";
  number?: number;
}

type HeldTask = Pick<
  TaskRow,
  "id" | "title" | "outcome" | "acceptance_criteria" | "status" | "claimed_by"
> &
  Partial<Pick<TaskRow, "reason">>;

/** Task id to why another Forerunner's work holds it (ready tasks only), the runner's rules. */
export function heldByOthersWhy(
  tasks: readonly HeldTask[],
  announced: readonly AnnouncedWork[],
  nowMs: number,
): Map<string, HeldByOther> {
  const held = new Map<string, HeldByOther>();
  if (!announced.length) return held;
  for (const t of tasks) {
    if (t.status !== "ready" || t.claimed_by) continue;
    // The runner's files of a task (session/runner.ts, before the claim): its words' paths.
    const files = extractPathHints(
      `${t.title}\n${t.outcome}\n${(t.acceptance_criteria ?? []).join("\n")}`,
      5,
    );
    const match = matchAnnounced(files, announced, nowMs, t.title);
    if (match?.kind === "all") {
      held.set(t.id, { login: match.line.login, why: "working" });
      continue;
    }
    const same = sameWorkWaiting(files, announced, nowMs, t.title);
    if (same) {
      held.set(t.id, { login: same.login, why: "same_work", number: same.number });
      continue;
    }
    const needs = needsOthersFiles(needsFilesOf(t.reason), announced, nowMs);
    if (needs)
      held.set(t.id, { login: needs.line.login, why: "needs_files", number: needs.line.number });
  }
  return held;
}

/** Task id to the login of the Forerunner whose work holds it (ready tasks only). */
export function heldByOthers(
  tasks: readonly HeldTask[],
  announced: readonly AnnouncedWork[],
  nowMs: number,
): Map<string, string> {
  return new Map([...heldByOthersWhy(tasks, announced, nowMs)].map(([id, h]) => [id, h.login]));
}
