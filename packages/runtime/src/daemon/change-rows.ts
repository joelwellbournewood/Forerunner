import type { ChangeLogRow, StateStore } from "@forerunner/state";
import { joinedIntoOf } from "./join-words.ts";
import { changeLogView } from "./views.ts";

/**
 * Whether the person asked for it in their own words, in Chat, by voice or by email: the agent
 * made the change, on their line.
 */
export function askedInWords(row: Pick<ChangeLogRow, "source" | "words_used">): boolean {
  return ["chat", "voice", "email"].includes(row.source) && !!row.words_used.trim();
}

/**
 * The Changes page's rows with their project and people in words (W15-36, design §5 rule 3:
 * never another person's or a removed project's id), read once per id: the one function behind
 * `GET /changes` and chat's recall of changes (d1109-chat-recall, ADR 0114), so both name a
 * change's who and where alike. A removed project is the archived row its creation's Undo renamed
 * "<name> (removed)". Undo's availability is the route's own (it asks the command loop).
 */
export async function changeRowViews(
  store: Pick<StateStore, "project" | "human" | "agent" | "changeLog">,
  rows: readonly ChangeLogRow[],
  nowIso: string,
) {
  const nameOf = new Map<string, Promise<{ name: string; removed: boolean } | null>>();
  const lookup = (key: string, read: () => Promise<{ name: string; removed: boolean } | null>) => {
    let found = nameOf.get(key);
    if (!found) {
      found = read().catch(() => null);
      nameOf.set(key, found);
    }
    return found;
  };
  const projectOf = (id: string) =>
    lookup(`p:${id}`, async () => {
      const p = await store.project.get(id);
      // d1109-onerepo-join: a project closed into another is no removed one; its rows keep their
      // link to its page, which says where its work went.
      return p ? { name: p.name, removed: p.status === "archived" && !joinedIntoOf(p) } : null;
    });
  const humanOf = (id: string) =>
    lookup(`h:${id}`, async () => {
      const h = await store.human.get(id);
      return h ? { name: h.name, removed: false } : null;
    });
  const agentOf = (id: string) =>
    lookup(`a:${id}`, async () => {
      const a = await store.agent.get(id);
      return a ? { name: a.name, removed: false } : null;
    });
  return Promise.all(
    rows.map(async (row) => {
      // The walk of 2026-12-23, point 19: the monthly cap, quiet hours and the like are for all
      // projects, whichever project's page they were changed from.
      const forAll = row.scope === "global" && !(await aboutAProject(store, row));
      const project = row.project_id && !forAll ? await projectOf(row.project_id) : null;
      return {
        ...changeLogView(row, nowIso),
        ...(forAll ? { projectId: null } : {}),
        projectName: project?.name ?? null,
        projectRemoved: project?.removed === true,
        humanName: row.human_id ? ((await humanOf(row.human_id))?.name ?? null) : null,
        agentName: row.agent_id ? ((await agentOf(row.agent_id))?.name ?? null) : null,
        // d1109-selftasks-chat (SC-7): the agent's own change, said as the agent's.
        byAgent: !!row.author_agent && !row.author_human,
        askedByYou: !!row.author_agent && !row.author_human && !!row.human_id && askedInWords(row),
        // l4-selftasks-carried (L4f-left-4): a set of the agent's fixes with a change the person
        // named (one card, one yes): the row names both.
        byYouAndAgent: !!row.author_agent && !!row.author_human,
      };
    }),
  );
}

const namesOf = (row: ChangeLogRow): string[] =>
  (row.commands as { name?: unknown }[]).map((c) => String(c?.name ?? ""));

/** Whether a change of global scope is one project's own: its creation, its removal, or their Undo. */
async function aboutAProject(
  store: Pick<StateStore, "changeLog">,
  row: ChangeLogRow,
): Promise<boolean> {
  const names = namesOf(row);
  if (names.some((n) => n.startsWith("project."))) return true;
  if (!names.includes("undo")) return false;
  const id = (row.commands as { params?: { change_log_id?: unknown } }[])[0]?.params?.change_log_id;
  const undone = typeof id === "string" ? await store.changeLog.get(id) : undefined;
  return !!undone && namesOf(undone).some((n) => n.startsWith("project."));
}
