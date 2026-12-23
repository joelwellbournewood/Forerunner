import type { JsonObject, ProjectRow, StateStore } from "@forerunner/state";
import { MERGE_MODE_SETTING } from "../loop/merge-mode.ts";

/** The key of the one Inbox notice that accepted work now joins by itself (ADR 0130). */
export const AUTOMATIC_MERGING_NOTICE_KEY = "merge:automatic_now";

/** The migration the change came with: a project older than it was made under the old default. */
const CAME_WITH = 19;

/**
 * The owner's D7 of 2026-12-22 made "Merge automatically after review" the default. A project made
 * before that, whose person never chose, waited for their Merge until now: it is told once, by
 * name, and how to keep it (review of 2026-12-23: work began to join main on its own with no word
 * in the app). A new project's plan card says it, so it is not named here.
 */
export async function tellAutomaticMerging(
  store: StateStore,
  humanId: string,
  agentId: string,
): Promise<void> {
  const [came] = await store.db.query<{ applied_at: string }>(
    'SELECT "applied_at" FROM "schema_migrations" WHERE "version" = ?',
    [CAME_WITH],
  );
  if (!came) return;
  const told = (await store.humanRequest.list({ kind: "info" }, { limit: 10_000 })).some(
    (r) => (r.change_card as JsonObject | null)?.key === AUTOMATIC_MERGING_NOTICE_KEY,
  );
  if (told) return;
  const projects = (await store.project.list({}, { limit: 10_000 }))
    .filter((p) => changed(p) && p.created_at < came.applied_at)
    .map((p) => ({ id: p.id, name: p.name }));
  if (!projects.length) return;
  await store.humanRequest.insert({
    human_id: humanId,
    project_id: projects.length === 1 ? (projects[0]?.id as string) : null,
    task_id: null,
    session_id: null,
    kind: "info",
    why: `Accepted work now joins the project by itself: ${projects.map((p) => p.name).join(", ")}.`,
    steps: [],
    options: [],
    blocking: false,
    risk: "low",
    change_card: { key: AUTOMATIC_MERGING_NOTICE_KEY, projects: projects.map((p) => p.name) },
    author_agent: agentId,
  });
}

/** A project on GitHub that is still worked on, whose person never chose who merges. */
function changed(p: ProjectRow): boolean {
  return p.repos.length > 0 && p.status !== "archived" && p.settings[MERGE_MODE_SETTING] == null;
}
