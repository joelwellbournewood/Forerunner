import { existsSync, readdirSync, readFileSync } from "node:fs";
import { fromPosix, join } from "@forerunner/platform";
import type { HumanRequestRow, ProjectRow, StateStore } from "@forerunner/state";
import { ANSWER_CARD_KEYS, intakeAnswer } from "../wiring/request-answers.ts";
import { plainRows } from "../wiring/state-ports.ts";
import type { DecisionView } from "./api-types.ts";
import { shownHumanName } from "./human-name.ts";

/**
 * The project's decisions as the Overview lists them (design §3.4, §5 "Decision"): plain
 * question and answer pairs with who answered and when, the plan the person approved, and the
 * decision records in the project's folder. Before, the list showed the card's instructions as
 * the question, the form's JSON as the answer, the options not chosen and the person's id;
 * an approved plan and its decision record were missing ("No decisions yet").
 */
export async function decisionViews(
  store: StateStore,
  project: ProjectRow,
  docsDirs: readonly string[],
  /**
   * The newest decisions read at most (d1109-chat-recall's bounded read); absent, every current
   * one, as the Overview has always read them.
   */
  opts: { limit?: number } = {},
): Promise<DecisionView[]> {
  const names = new Map<string, string>();
  const nameOf = async (humanId: string | null): Promise<string> => {
    if (!humanId) return "you";
    if (!names.has(humanId))
      names.set(humanId, shownHumanName((await store.human.get(humanId))?.name) || "you");
    return names.get(humanId) as string;
  };
  const out: DecisionView[] = [];
  const current =
    opts.limit === undefined
      ? await store.decision.current(project.id)
      : await store.decision.list({ project_id: project.id, superseded_by: null } as never, {
          orderBy: "created_at desc",
          limit: opts.limit,
        });
  for (const d of current) {
    const who = await nameOf(d.decided_by);
    for (const [i, pair] of plainRows(d).entries())
      out.push({
        id: i === 0 ? d.id : `${d.id}:${i}`,
        projectId: d.project_id,
        kind: "answer",
        question: pair.question,
        options: [],
        chosen: pair.chosen,
        decidedBy: d.decided_by,
        decidedByName: who,
        rationale: d.rationale,
        supersedes: d.supersedes ?? null,
        path: null,
        createdAt: d.created_at,
      });
  }
  // The plan the person approved (or turned down) is a decision too.
  const plans = (
    (await store.humanRequest.list(
      { project_id: project.id, kind: "approval", status: "answered" } as never,
      { limit: 200 },
    )) as HumanRequestRow[]
  ).filter((r) => {
    const key = (r.change_card as Record<string, unknown> | null)?.key;
    return typeof key === "string" && key.startsWith(ANSWER_CARD_KEYS.intakePrefix);
  });
  for (const r of plans) {
    const read = intakeAnswer(r.answer);
    if (!read) continue;
    out.push({
      id: r.id,
      projectId: project.id,
      kind: "plan",
      question: `The plan for ${project.name}`,
      options: [],
      chosen:
        read === "approve"
          ? "Approved."
          : read === "reject"
            ? "Rejected; nothing from it was written."
            : "You asked for changes.",
      decidedBy: r.answered_by ?? r.human_id ?? "",
      decidedByName: await nameOf(r.answered_by ?? r.human_id ?? null),
      rationale: "",
      supersedes: null,
      path: null,
      createdAt: r.answered_at ?? r.updated_at,
    });
  }
  // The decision records written to the project's folder (docs/decisions/*.md), dated by the
  // day each names ("YYYY-MM-DD"), "" when it names none (live-early fixup 3, R2).
  for (const record of decisionRecords(docsDirs))
    out.push({
      id: `record:${record.path}`,
      projectId: project.id,
      kind: "record",
      question: record.title,
      options: [],
      chosen: record.path,
      decidedBy: "",
      decidedByName: null,
      rationale: "",
      supersedes: null,
      path: record.path,
      createdAt: record.day ?? "",
    });
  // Newest first; a record without a day last.
  return out.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/**
 * The decision records in the project's docs roots (newest day first, at most 20), the first
 * root winning on the same name, as the Docs route opens them (`docs-routes.ts` locate).
 * fixup-w8-l4-leftovers-chat (W8a-left-24): every root, not only the first that has
 * docs/decisions: a repository project whose copy has decision records of its own keeps the
 * person's answers in the app's record (the workspace, `writeAnswersToDecisionDoc`), which the
 * card says is kept in the app on this computer; before, the list showed only the copy's.
 * live-early fixup 3 (R2): a record's day is the day it names (`decisionRecordDay`), never the
 * file's time: a clone, a pull or an edit sets that, so chat dated a decision of 21 Oct by the
 * day the file was last written and the Overview listed the records in that order. The 20 kept
 * are the newest by that day (a record without one last), not the last by name.
 */
function decisionRecords(
  roots: readonly string[],
): { path: string; title: string; day: string | null }[] {
  const found = new Map<string, string>();
  for (const root of roots) {
    const dir = join(root, fromPosix("docs/decisions"));
    if (!existsSync(dir)) continue;
    let names: string[];
    try {
      names = readdirSync(dir).filter((n) => n.endsWith(".md") && n.toLowerCase() !== "readme.md");
    } catch {
      continue;
    }
    for (const n of names) if (!found.has(n)) found.set(n, dir);
  }
  const records = [...found.keys()]
    .sort()
    .reverse()
    .slice(0, RECORDS_READ)
    .map((n) => {
      const head = recordHead(join(found.get(n) as string, n));
      return { n, head, day: decisionRecordDay(n, head ?? "") };
    })
    .sort((a, b) => (b.day ?? "").localeCompare(a.day ?? "") || b.n.localeCompare(a.n));
  return records.slice(0, 20).map(({ n, head, day }) => {
    let title = n.replace(/\.md$/, "").replace(/^\d+-/, "").replace(/-/g, " ");
    // An unreadable record keeps its file name as its title.
    const h = head === null ? null : /^#\s+(.+)$/m.exec(head);
    if (h?.[1]) title = h[1].replace(/^\d+\s*[-:.]?\s*/, "").trim();
    return { path: `docs/decisions/${n}`, title, day };
  });
}

/** The records whose day is read at most (the first by name): bounds a very large folder. */
const RECORDS_READ = 500;

/** The first 2000 characters of a record (its title and its Date line); null when unreadable. */
function recordHead(file: string): string | null {
  try {
    return readFileSync(file, "utf8").slice(0, 2000);
  } catch {
    return null;
  }
}

/** A record named by its day: `2026-10-21-hosting.md` (the app's and the plan's records). */
const NAMED_DAY = /^(\d{4}-\d{2}-\d{2})(?=[-_.]|$)/;

/**
 * Its "Date:" line as docs/decisions/README.md's template writes it (`Date: 2026-10-21`), also
 * as a list item or in bold (`- Date: …`, `**Date:** …`, `**Date**: …`).
 */
const DATE_LINE =
  /^[ \t]*(?:[-*][ \t]+)?(?:\*\*|__)?Date(?:\*\*|__)?[ \t]*:[ \t]*(?:\*\*|__)?[ \t]*(\d{4}-\d{2}-\d{2})\b/im;

/** A calendar day that exists (2026-02-30 does not). */
function realDay(day: string): boolean {
  const ms = Date.parse(`${day}T00:00:00.000Z`);
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === day;
}

/**
 * live-early fixup 3 (R2): the day a decision record was made (YYYY-MM-DD): the day its name
 * starts with (the app's and the plan's records, `docs/decisions/<day>-<slug>.md`), else the
 * "Date:" line in its `head` (the template's, as a numbered record `0001-stack.md` has it); null
 * when it names neither. Never the file's time, which says when this computer last wrote it.
 * The Overview's order and chat's decisions and documents (`recall.ts`) read it from here.
 */
export function decisionRecordDay(name: string, head: string): string | null {
  const named = NAMED_DAY.exec(name)?.[1];
  if (named && realDay(named)) return named;
  const lined = DATE_LINE.exec(head)?.[1];
  return lined && realDay(lined) ? lined : null;
}

/** `decisionRecordDay` of the record at `file` (an absolute path), its head read from it. */
export function decisionRecordDayOf(file: string): string | null {
  return decisionRecordDay(file.split(/[\\/]/).pop() ?? "", recordHead(file) ?? "");
}
