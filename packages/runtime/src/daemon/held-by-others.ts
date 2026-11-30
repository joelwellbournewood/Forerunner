/**
 * fixup-w8-feed-tail (W8d-left-9): the ready tasks another Forerunner's fresh line holds, read
 * from the status board's last good read (no GitHub call), by the runner's own rule: every file
 * the task names is in one fresh Working on now or Paused line (`matchAnnounced`'s `all`; a
 * Waiting for Merge line holds nothing). A Start skips such a task while the line is fresh
 * (`leftToOthers`, session/runner.ts), so the Overview's Next says it waits, and the header does
 * not count it among the tasks that wait for the person's Start.
 */
import type { TaskRow } from "@forerunner/state";
import { type AnnouncedWork, matchAnnounced } from "../loop/status-read.ts";
import { extractPathHints } from "../session/peers.ts";

/** Task id to the login of the Forerunner whose fresh line holds it (ready tasks only). */
export function heldByOthers(
  tasks: readonly Pick<
    TaskRow,
    "id" | "title" | "outcome" | "acceptance_criteria" | "status" | "claimed_by"
  >[],
  announced: readonly AnnouncedWork[],
  nowMs: number,
): Map<string, string> {
  const held = new Map<string, string>();
  if (!announced.length) return held;
  for (const t of tasks) {
    if (t.status !== "ready" || t.claimed_by) continue;
    // The runner's files of a task (session/runner.ts, before the claim): its words' paths.
    const files = extractPathHints(
      `${t.title}\n${t.outcome}\n${(t.acceptance_criteria ?? []).join("\n")}`,
      5,
    );
    const match = matchAnnounced(files, announced, nowMs, t.title);
    if (match?.kind === "all") held.set(t.id, match.line.login);
  }
  return held;
}
