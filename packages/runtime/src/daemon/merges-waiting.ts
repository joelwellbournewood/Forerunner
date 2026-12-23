import type { MergeRecordRow, StateStore } from "@forerunner/state";
import { mergeModeOf, waitsOnMode } from "../loop/merge-mode.ts";
import type { InboxView } from "./api-types.ts";
import { mergeWaitsWords } from "./project-status.ts";

/**
 * What waits for the person's Merge, one line per project, for the Inbox (the walk of
 * 2026-12-23, point 12: it said "Nothing needs you" while Home, the Overview, the Tasks and Chat
 * all said two pull requests waited). Read from the merge records and the last listing's docs
 * count, never from GitHub. A pull request with a card of its own (a failed check, a conflict)
 * is that card's to say, so it is not counted here.
 */
export async function mergesWaiting(
  store: StateStore,
  docsWaiting: (projectId: string) => number,
): Promise<NonNullable<InboxView["mergesWaiting"]>> {
  const projects = (await store.project.list({}, { limit: 10_000 })).filter(
    (p) => p.repos.length > 0 && p.status !== "archived",
  );
  const out: NonNullable<InboxView["mergesWaiting"]> = [];
  for (const p of projects) {
    const records = await store.mergeRecord.list({ project_id: p.id } as never, { limit: 2000 });
    const byPerson = mergeModeOf(p.settings) === "you";
    const left = records.filter((r) => waitsForPerson(r, byPerson));
    let prs = records.filter((r) => r.take_out_state === "open" || r.put_back_pr_number).length;
    for (const r of left) if ((await store.task.get(r.task_id))?.status === "done") prs++;
    const words = mergeWaitsWords(prs, docsWaiting(p.id));
    if (words)
      out.push({
        projectId: p.id,
        projectName: p.name,
        words: `${words.charAt(0).toUpperCase()}${words.slice(1)}.`,
      });
  }
  return out;
}

function waitsForPerson(r: MergeRecordRow, byPerson: boolean): boolean {
  if (r.state === "queued") return byPerson && waitsOnMode(r);
  return r.state === "left_to_you" && (waitsOnMode(r) || r.last_outcome === "not_allowed");
}
