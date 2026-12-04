import { isClosedRecord, MERGED_THROUGH, throughNumberOf } from "../loop/merge-mode.ts";

/**
 * The Overview's Last result "Since then" line for the pull requests a session left (views.ts
 * `projectSummary`). Its own module with no store import, so the UI's fake daemon says the same
 * line from its own records (w8j-carried-rest, W8i-rv8-lastresultmerged).
 */

/** What `mergedSinceWords` reads of a task's merge record (the store's row, or the fake's). */
export interface SinceMergeRecord {
  state: string;
  last_outcome?: string | null;
  pr_number?: number | null;
  sentence: string;
}

/**
 * "Since then: merged #2, #3 and #4." (merge-in-app, design §5 rule 4): the pull requests a
 * session left open (its handoff's merges) whose merge record says merged now, so the Overview
 * does not keep "Left 3 reviewed pull requests for you to merge" as if nothing happened since.
 * w8j-carried-rest (W8i-rv8-lastresultmerged): pure over the records, so the fake daemon says
 * the same line from its own records (it said none: the UI read no "Since then" for a pull
 * request merged or closed since).
 */
export function mergedSinceWords(
  handoff: unknown,
  recordOf: (taskId: string) => SinceMergeRecord | null | undefined,
): string[] {
  const merges = (handoff as { merges?: unknown } | null)?.merges;
  if (!Array.isArray(merges)) return [];
  const numbers: number[] = [];
  // L4e-left-6 (l4-github-carried): a pull request closed on GitHub whose change reached main
  // through another's merge is not "merged"; it is said as what happened to it.
  const through: string[] = [];
  // L4i-left-9: a pull request the session left that was closed without merging since (Close
  // on the Overview, a Cancel, a close on GitHub) is said as what happened to it; before,
  // "Left 2 reviewed pull requests for you to merge." stood with no word of the closed one.
  const closed: number[] = [];
  for (const m of merges as { task_id?: unknown; status?: unknown }[]) {
    if (typeof m?.task_id !== "string" || m.status === "merged") continue;
    const record = recordOf(m.task_id);
    const pr = record?.pr_number;
    if (!record || !pr) continue;
    const outcome = record.last_outcome ?? null;
    if (
      record.state !== "merged" &&
      isClosedRecord({ state: record.state, last_outcome: outcome })
    ) {
      closed.push(pr);
      continue;
    }
    if (record.state !== "merged") continue;
    if (outcome === MERGED_THROUGH) {
      const via = throughNumberOf({ last_outcome: outcome, sentence: record.sentence });
      through.push(
        via ? `#${pr}'s change reached main through #${via}.` : `#${pr}'s change reached main.`,
      );
    } else numbers.push(pr);
  }
  if (!numbers.length && !through.length && !closed.length) return [];
  const listOf = (ns: number[]) => {
    const names = [...new Set(ns)].sort((a, b) => a - b).map((n) => `#${n}`);
    return names.length <= 1
      ? (names[0] ?? "")
      : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
  };
  const closedWords = closed.length
    ? `${listOf(closed)} ${new Set(closed).size === 1 ? "was" : "were"} closed without merging.`
    : "";
  const said = [
    ...(numbers.length ? [`merged ${listOf(numbers)}.`] : []),
    ...through,
    ...(closedWords ? [closedWords] : []),
  ].join(" ");
  return [`Since then: ${said}`];
}
