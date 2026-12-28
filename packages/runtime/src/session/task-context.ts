import { type RanEvidence, renderRan } from "@forerunner/critic";
import { hasSecretShape } from "@forerunner/memory";
import type { LessonRow } from "@forerunner/state";
import {
  folderWorkNow,
  type JsonValue,
  type RunRow,
  type StateStore,
  type TaskRow,
} from "@forerunner/state";
import { joinedFromOf } from "../daemon/join-words.ts";
import { ownsProject } from "../daemon/ownership.ts";
import { DATA_ENVELOPE_CLOSE, DATA_ENVELOPE_OPEN, wrapUntrusted } from "../injection/scan.ts";
import {
  handoffOf,
  keptOf,
  MAX_ITEM_CHARS,
  type RunHandoff,
  type RunKept,
} from "./budget-pause.ts";
import { isProjectBriefNote } from "./next-session.ts";
import { TASK_FILES_EVENT } from "./peers.ts";
import { isPersonTask, personAnswersOn } from "./person-questions.ts";
import { ranCommands } from "./ran-commands.ts";
import { registeredDataLines } from "./registered-data.ts";
import { continuesOf } from "./task-list-notes.ts";
import { keptSourcesOf, sameAddress } from "./web-sources.ts";

/**
 * What a specialist is told beyond its own task (core-experience design §4.6). Before, the
 * brief was the task's title and outcome, `task:<id>` (an id no tool resolves) and fixed
 * constraints: no later brief carried the project's goal or the person's brief, a chain step was
 * told it "builds on the step before" without its name or files, a retry never saw what the
 * previous attempt reported or which error stopped it, and the person's notes on the task and
 * for the session reached no specialist although the dialogs said "your agent reads it".
 *
 * `taskContextBlock` renders the sections that follow the delegation brief, each from the store
 * as it stands when the run starts: the project (name, goal, the person's brief, where the docs
 * and the decision record are), what the task waited on (each dependency's title, its result in
 * one line and the files it changed, and the person's answers to the questions asked on it),
 * the previous attempt (its report, or the error that
 * stopped it) and the note for this session. The person's notes on the task come with the
 * queued notes that name it (`renderQueueNotes`, after this block). Everything quoted from the
 * person or an earlier run is data, never instructions.
 */

/** Longest quote of the person's brief, an earlier report or a note. */
const MAX_QUOTE_CHARS = 1_500;
/** Most dependencies named; a task rarely waits on more. */
const MAX_DEPENDENCIES = 6;
/** Other finished work named in a brief, newest first (`earlierWork`). */
const MAX_EARLIER = 10;
/** Files named per dependency. */
const MAX_FILES = 8;
/** Longest quote of the person's answers on one task this one waited on. */
const MAX_ANSWERS_CHARS = 6_000;

/** Words for an error a run ended on (design §5.8): what went wrong, never the exception text. */
export function failureWords(error: { code: string; message: string }): string {
  switch (error.code) {
    case "provider_error":
    case "overloaded":
    case "overloaded_error":
      return "Claude did not answer (model call failed).";
    case "rate_limited":
      return "Claude was busy (rate limit).";
    case "network":
      return "Claude could not be reached (network).";
    case "step_cap_exceeded":
      return "The run used all the steps it was allowed.";
    // ADR 0112: a stop at a budget is a pause, never "The run failed: run budget would be exceeded".
    case "budget_exceeded":
      return "The run stopped at a budget before its next step.";
    case "timeout":
      return "The run took longer than its time limit.";
    // U-078: a refused key or sign-in is said as such, never "model call failed".
    case "provider_auth":
      return "Anthropic refused the Claude key or sign-in. Save a new one in Settings.";
    case "unavailable":
      // The router's own words ("no billing source available for session work on the pc
      // runner") are no sentence for a person (U-078).
      return /no billing source available/i.test(error.message)
        ? "No Claude credential can be used now."
        : oneSentence(error.message) || "No Claude credential could run it.";
    default: {
      const said = oneSentence(error.message);
      return said ? `The run failed: ${said}` : "The run failed.";
    }
  }
}

function oneSentence(text: string): string {
  const t = text.replace(/\s+/g, " ").trim();
  if (!t) return "";
  const cut = t.length > 200 ? `${t.slice(0, 197).replace(/\s+\S*$/, "")}…` : t;
  return /[.!?…]$/.test(cut) ? cut : `${cut}.`;
}

/** A quote of person- or model-written text as data: the envelope markers neutralised, cut. */
function quote(text: string, max = MAX_QUOTE_CHARS): string {
  const t = text
    .split(DATA_ENVELOPE_OPEN)
    .join("<<<untrusted_content")
    .split(DATA_ENVELOPE_CLOSE)
    .join("untrusted_content>>>")
    .trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

function firstLine(text: string, max = 200): string {
  // A report's first line often starts with its own heading ("**Summary** ..."): the words only.
  const line = (text.split(/\r?\n/).find((l) => l.trim()) ?? "")
    .replace(/\*\*/g, "")
    .trim()
    .replace(/^(summary|result|report)\s*:?\s+/i, "");
  return line.length > max ? `${line.slice(0, max - 1)}…` : line;
}

/** The report or error an earlier run left in its artifacts (`{ report }`, `{ error }`). */
export function runNoteOf(artifacts: JsonValue): { report?: string; error?: string } {
  const out: { report?: string; error?: string } = {};
  if (!Array.isArray(artifacts)) return out;
  for (const a of artifacts) {
    if (!a || typeof a !== "object" || Array.isArray(a)) continue;
    const o = a as Record<string, unknown>;
    if (typeof o.report === "string" && o.report.trim()) out.report = o.report;
    if (typeof o.error === "string" && o.error.trim()) out.error = o.error;
  }
  return out;
}

/** The files a task's newest run changed, from its session's `task.files` event. */
async function filesOf(store: StateStore, taskId: string, sessionId: string): Promise<string[]> {
  const events = await store.event.list(sessionId, 0, 5_000);
  const hit = events
    .filter((e) => e.type === TASK_FILES_EVENT)
    .map((e) => e.payload as { taskId?: unknown; files?: unknown })
    .filter((p) => p.taskId === taskId && Array.isArray(p.files))
    .at(-1);
  return ((hit?.files as unknown[] | undefined) ?? []).filter(
    (f): f is string => typeof f === "string",
  );
}

/**
 * A task's worker runs (not the critic's, not a helper's), newest first. helpers-core (HL-9): a
 * helper's row is written after its parent's, so before, the run after a paused one that asked
 * a helper read the helper's row as "the last run": no "Where the last run stopped", no kept
 * checks, no credential stop.
 */
async function workerRuns(store: StateStore, taskId: string) {
  const runs = (await store.run.forTask(taskId)).filter(
    (r) => r.specialist !== "critic" && !r.parent_run_id,
  );
  return runs.sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id.localeCompare(a.id));
}

/** Earlier reports a review reads, newest first. */
const MAX_EARLIER_REPORTS = 3;

/**
 * What the task's runs up to `runId` (the one under review) did, for its review: the commands they
 * ran, as recorded, and what the runs before it reported. A run goes on from the work of the ones
 * before it, so what they showed is part of what is reviewed.
 */
export async function earlierRunsOf(
  store: StateStore,
  taskId: string,
  runId: string | null | undefined,
): Promise<{ ran: RanEvidence[]; earlierReports: string[] }> {
  if (!runId) return { ran: [], earlierReports: [] };
  const all = await workerRuns(store, taskId);
  const at = all.findIndex((r) => r.id === runId);
  if (at < 0) return { ran: [], earlierReports: [] };
  const runs = all.slice(at);
  return {
    ran: await ranCommands(store, runs.map((r) => r.id).reverse(), { current: runId }),
    earlierReports: runs
      .slice(1)
      .flatMap((r) => runNoteOf(r.artifacts).report?.trim() ?? [])
      .slice(0, MAX_EARLIER_REPORTS),
  };
}

export const EARLIER_COMMANDS_HEADING = "## What this task's earlier runs ran";
export const EARLIER_COMMANDS_LINE =
  "Forerunner recorded these as they ran, with the start of what each printed (data). Quote what your report needs from here; run a command again only when the files it checks have changed since.";

/** The heading of the section a paused task's next run starts from (budget-resume). */
export const WHERE_LAST_RUN_STOPPED = "## Where the last run stopped";

/**
 * budget-resume (ADR 0112 amended): what the task's last run left when it paused at a budget,
 * for the run that continues it: its work in progress is in the folder (a commit of its own),
 * then its note ("Where I stopped"), the files it changed and its "Left to do" list, each quoted
 * as data. A run that paused without a wrap-up (a tiny budget, a hard stop) wrote no note: the
 * section says so and lists the files. Before, the next run read "It failed: run budget would be
 * exceeded" (or only its report), did not know the work was its own, and could redo it.
 */
export function whereTheLastRunStopped(
  handoff: RunHandoff | null,
  files: readonly string[],
  kept: RunKept | null = null,
  /** F8: what the stopped runs since the task last finished did (`carriedWorkOf`). */
  carried: CarriedWork | null = null,
): string[] {
  const lines = [
    WHERE_LAST_RUN_STOPPED,
    files.length
      ? "The last run of this task paused at a budget before its work was done. Its work so far is in the folder you work in (kept as a commit of its own): continue from it, do not start again."
      : "The last run of this task paused at a budget before its work was done, before it changed any file.",
  ];
  const note = handoff?.stopped.trim() ?? "";
  if (note) lines.push(`Its note (as data): ${JSON.stringify(quote(note, 600))}`);
  else
    lines.push(
      // F8: no promise of files to read when it changed none.
      `It left no note: it stopped at its budget before it could write one.${
        files.length ? " Read the files it changed to see where the work stands." : ""
      }`,
      ...lastWordsLines(carried),
    );
  lines.push(
    files.length
      ? `Files it changed: ${files.map((f) => JSON.stringify(f)).join(", ")}`
      : "Files it changed: none.",
  );
  if (handoff?.leftToDo.length)
    lines.push(
      "Left to do, as it listed it (as data):",
      // w8i-tests-carried (W8e-left-66 b): each item as the handoff kept it, up to 1000 characters.
      ...handoff.leftToDo.map((t) => `- ${JSON.stringify(quote(t, MAX_ITEM_CHARS))}`),
      // d1109-oversize-pause (OP-3): the next step first, as the wrap-up asked for it.
      "Start with the first item of its list, unless a check below failed.",
    );
  lines.push(...keptChecksLines(kept), ...carriedLines(carried, files));
  // OP-3, OP-4: the person continued a pause that got no further: try another way.
  if (kept?.noProgress)
    lines.push(
      "The last two runs of this task did not get further: try another way, and if something outside the task blocks it, say so under Where I stopped:.",
    );
  return lines;
}

/**
 * ADR 0131: what the task's last run left when it was stopped in the middle (Forerunner closed or
 * crashed, or the person pressed Stop), for the run that goes on from it. Such a run writes no note.
 * Before, nothing in the brief said that the files there were the task's own, half done.
 */
export function whereTheRunWasCut(
  files: readonly string[],
  carried: CarriedWork | null = null,
): string[] {
  return [
    WHERE_LAST_RUN_STOPPED,
    ...(files.length
      ? [
          "The last run of this task was stopped in the middle of its work, and could leave no note. What it had written is in the folder you work in and may be half done: read these files first, keep what is right, and finish the work. Do not write it again beside it.",
          `Files it changed: ${files.map((f) => JSON.stringify(f)).join(", ")}`,
        ]
      : ["The last run of this task was stopped in the middle, before it changed any file."]),
    ...lastWordsLines(carried),
    ...carriedLines(carried, files),
  ];
}

/** What stopped a run on its Claude credential (CE-5): its limit, a refusal, the share. */
export type CredentialStopReason = "limit" | "refused" | "share";

/**
 * d1109-cred-engine CE-5 (ADR 0120; the owner's 7a: "allow the task to be completed by the API,
 * but in a transparent way"): what the task's last run left when its Claude credential stopped
 * it, for the run that continues it (on the next credential, or the same one after the stop):
 * its work so far is in the folder (a commit of its own), then its note if it wrote one, the
 * files it changed and its "Left to do". A sibling of `whereTheLastRunStopped`; before, such a
 * run read "## The previous attempt" / "It failed: ..." and could redo the work.
 */
export function whereTheCredentialStopped(
  reason: CredentialStopReason,
  handoff: RunHandoff | null,
  files: readonly string[],
  kept: RunKept | null = null,
  /** F8: what the stopped runs since the task last finished did (`carriedWorkOf`). */
  carried: CarriedWork | null = null,
): string[] {
  const what =
    reason === "refused"
      ? "was refused"
      : reason === "share"
        ? "reached the share of the subscription Forerunner may use"
        : "reached its limit";
  const lines = [
    WHERE_LAST_RUN_STOPPED,
    files.length
      ? `The last run of this task stopped when its Claude credential ${what}, before its work was done. Its work so far is in the folder you work in (kept as a commit of its own): continue from it, do not start again.`
      : `The last run of this task stopped when its Claude credential ${what}, before it changed any file.`,
  ];
  const note = handoff?.stopped.trim() ?? "";
  if (note) lines.push(`Its note (as data): ${JSON.stringify(quote(note, 600))}`);
  else
    lines.push(
      `It left no note: its Claude credential stopped it before it could write one.${
        files.length ? " Read the files it changed to see where the work stands." : ""
      }`,
      ...lastWordsLines(carried),
    );
  lines.push(
    files.length
      ? `Files it changed: ${files.map((f) => JSON.stringify(f)).join(", ")}`
      : "Files it changed: none.",
  );
  if (handoff?.leftToDo.length)
    lines.push(
      "Left to do, as it listed it (as data):",
      // w8i-tests-carried (W8e-left-66 b): each item as the handoff kept it, up to 1000 characters.
      ...handoff.leftToDo.map((t) => `- ${JSON.stringify(quote(t, MAX_ITEM_CHARS))}`),
      "Start with the first item of its list, unless a check below failed.",
    );
  lines.push(...keptChecksLines(kept), ...carriedLines(carried, files));
  return lines;
}

/** Outcomes of a run that stopped before its work was done; the next run goes on from it. */
const STOP_OUTCOMES = new Set([
  "paused",
  "budget_exceeded",
  "usage_limit",
  "credential_refused",
  "killed",
]);
/** Pages named in the carried list (F8); more are counted. */
const MAX_CARRIED_PAGES = 30;
/** Pages that could not be read, named in the carried list. */
const MAX_CARRIED_NOT_READ = 10;
/** Searches named in the carried list. */
const MAX_CARRIED_SEARCHES = 10;
/** Notes or last words of the stopped runs before the last one. */
const MAX_EARLIER_NOTES = 3;

/**
 * F8: the line that follows the pages the stopped runs read. Model-facing: asserted exactly.
 */
export const CARRIED_PAGES_LINE =
  "Read a page again only for a passage you need, and write the answer file from what you already found.";

/**
 * F8 (the owner's real project, 10 Dec 2026): what the runs that stopped since the task last
 * finished did, for the run that goes on from them. Before, its brief carried only the newest
 * stopped run's note and files: after a hard stop (no note, no file) nothing at all, and never
 * the pages any of them read, so each Continue read the same pages again and stopped the same way.
 */
export interface CarriedWork {
  /** How many stopped runs it covers, the last one included. */
  runs: number;
  /** The last run's report, said when it left no note (a hard stop's last words). */
  lastWords: string;
  /** The notes of the stopped runs before the last one, or their last words, once each. */
  earlier: { note: string; lastWords: boolean }[];
  /** The files the stopped runs before the last one changed. */
  files: string[];
  /** The pages they read, oldest first, once per address, with the parts read. */
  pages: { url: string; title: string; offsets: number[] }[];
  /** Pages more than `MAX_CARRIED_PAGES`. */
  morePages: number;
  /** The pages they could not read, and why. */
  notRead: { url: string; reason: string }[];
  /** What they searched for, oldest first. */
  searches: string[];
}

/** The searches a run kept (`webSearchQueries`, F8). */
function searchesOf(artifacts: JsonValue): string[] {
  if (!Array.isArray(artifacts)) return [];
  for (const a of artifacts) {
    if (!a || typeof a !== "object" || Array.isArray(a)) continue;
    const list = (a as Record<string, unknown>).webSearchQueries;
    if (Array.isArray(list)) return list.filter((q): q is string => typeof q === "string");
  }
  return [];
}

/** Plain one-line text of a page's own words (a title, an error), cut. */
const oneLine = (text: string, max: number): string => {
  const t = text.replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
};

/**
 * F8: what the task's stopped runs did, from their Run rows: the newest worker runs back to the
 * last one that finished (`completed`), the stopped ones among them (`STOP_OUTCOMES`). The
 * pages come from each row's `webSources` (or `reviewSources`), the searches from
 * `webSearchQueries`, the notes from the handoffs, the last words from the reports, the files
 * from each run's session. Null when the newest run did not stop.
 */
export async function carriedWorkOf(
  store: StateStore,
  taskId: string,
  /** The task's worker runs, newest first, the current run left out (`workerRuns`). */
  runs: readonly RunRow[],
): Promise<CarriedWork | null> {
  const chain: RunRow[] = [];
  for (const r of runs) {
    if (r.outcome === "completed") break;
    if (r.outcome && STOP_OUTCOMES.has(r.outcome)) chain.push(r);
  }
  const [last] = chain;
  if (!last || last.id !== runs[0]?.id) return null;
  const lastNote = handoffOf(last.artifacts)?.stopped.trim() ?? "";
  const lastFiles = last.session_id ? await filesOf(store, taskId, last.session_id) : [];
  const said = new Set<string>(lastNote ? [quote(lastNote, 600)] : []);
  const earlier: CarriedWork["earlier"] = [];
  const files: string[] = [];
  for (const r of chain.slice(1)) {
    const note = handoffOf(r.artifacts)?.stopped.trim() ?? "";
    const words = note ? "" : (runNoteOf(r.artifacts).report?.trim() ?? "");
    const q = quote(note || words, 600);
    if (q && !said.has(q) && earlier.length < MAX_EARLIER_NOTES) {
      said.add(q);
      earlier.push({ note: q, lastWords: !note });
    }
    if (r.session_id && r.session_id !== last.session_id)
      for (const f of await filesOf(store, taskId, r.session_id))
        if (!lastFiles.includes(f) && !files.includes(f) && files.length < MAX_FILES * 2)
          files.push(f);
  }
  const pages: CarriedWork["pages"] = [];
  const byAddress = new Map<string, CarriedWork["pages"][number]>();
  const failed: CarriedWork["notRead"] = [];
  const searches: string[] = [];
  let morePages = 0;
  for (const r of [...chain].reverse()) {
    for (const s of keptSourcesOf(Array.isArray(r.artifacts) ? r.artifacts : [])) {
      const url = oneLine(s.finalUrl ?? s.url, 200);
      const key = sameAddress(s.finalUrl ?? s.url);
      if (s.error) {
        if (!failed.some((f) => f.url === url))
          failed.push({ url, reason: oneLine(s.error.split(s.url).join("the page"), 160) });
        continue;
      }
      const seen = byAddress.get(key);
      if (seen) {
        if (!seen.offsets.includes(s.offset ?? 0)) seen.offsets.push(s.offset ?? 0);
        if (!seen.title && s.title) seen.title = oneLine(s.title, 100);
        continue;
      }
      if (pages.length >= MAX_CARRIED_PAGES) {
        morePages++;
        byAddress.set(key, { url, title: "", offsets: [] });
        continue;
      }
      const page = { url, title: oneLine(s.title ?? "", 100), offsets: [s.offset ?? 0] };
      byAddress.set(key, page);
      pages.push(page);
    }
    for (const q of searchesOf(r.artifacts))
      if (!searches.includes(q) && searches.length < MAX_CARRIED_SEARCHES) searches.push(q);
  }
  const read = new Set(pages.map((p) => p.url));
  return {
    runs: chain.length,
    lastWords: lastNote ? "" : (runNoteOf(last.artifacts).report?.trim() ?? ""),
    earlier,
    files,
    pages,
    morePages,
    notRead: failed.filter((f) => !read.has(f.url)).slice(0, MAX_CARRIED_NOT_READ),
    searches,
  };
}

/** F8: a stopped run's last words, when it left no note (a hard stop's last report). */
function lastWordsLines(carried: CarriedWork | null): string[] {
  return carried?.lastWords
    ? [
        `Its last words before it stopped (as data): ${JSON.stringify(quote(carried.lastWords, 600))}`,
      ]
    : [];
}

/**
 * F8: the lines a "Where the last run stopped" section ends with: the notes and files of the
 * stopped runs before the last one, then what they all read and searched for, as data inside the
 * untrusted-data envelope (page titles and addresses are the pages' own words), and the line that
 * says to read a page again only for a passage it needs.
 */
function carriedLines(carried: CarriedWork | null, lastFiles: readonly string[]): string[] {
  if (!carried) return [];
  const lines: string[] = [];
  for (const e of carried.earlier)
    lines.push(
      e.lastWords
        ? `A stopped run before it left no note; its last words (as data): ${JSON.stringify(e.note)}`
        : `The note of a stopped run before it (as data): ${JSON.stringify(e.note)}`,
    );
  const files = carried.files.filter((f) => !lastFiles.includes(f));
  if (files.length)
    lines.push(
      `Files the stopped runs before it changed (in the folder you work in): ${files.map((f) => JSON.stringify(f)).join(", ")}`,
    );
  const { pages, notRead, searches } = carried;
  if (!pages.length && !notRead.length && !searches.length) return lines;
  const body: string[] = [];
  if (pages.length) {
    body.push("Pages read:");
    for (const p of pages) {
      const parts = p.offsets.some((o) => o > 0)
        ? ` (read from character ${[...p.offsets]
            .sort((a, b) => a - b)
            .map((o) => o.toLocaleString("en-US"))
            .join(", ")})`
        : "";
      body.push(`- ${p.url}${p.title ? ` ${JSON.stringify(p.title)}` : ""}${parts}`);
    }
    if (carried.morePages) body.push(`- and ${carried.morePages} more`);
  }
  if (notRead.length) {
    body.push("Pages not read:");
    for (const f of notRead) body.push(`- ${f.url}: ${f.reason}`);
  }
  if (searches.length) {
    body.push("Searches:");
    for (const q of searches) body.push(`- ${JSON.stringify(q)}`);
  }
  const before = carried.runs - 1;
  lines.push(
    before > 1
      ? `What it and the ${before} stopped runs before it read:`
      : before === 1
        ? "What it and the stopped run before it read:"
        : "What it read:",
    wrapUntrusted(body.join("\n"), "web_page", "pages read by the stopped runs of this task")
      .content,
  );
  if (pages.length) lines.push(CARRIED_PAGES_LINE);
  return lines;
}

/** The credential stop a run row records (CE-5): its outcome, or the share it names. */
export function credentialStopOfRun(run: {
  outcome: string | null;
  artifacts: unknown;
}): CredentialStopReason | null {
  if (run.outcome === "credential_refused") return "refused";
  if (run.outcome !== "usage_limit") return null;
  const list = Array.isArray(run.artifacts) ? run.artifacts : [];
  const share = list.some(
    (a) =>
      !!a &&
      typeof a === "object" &&
      (a as { credentialStop?: unknown }).credentialStop === "share",
  );
  return share ? "share" : "limit";
}

/**
 * C5-left-1 (CE-11): whether the task's last worker run (before `currentRunId`) was stopped by
 * its Claude credential, so the run that follows goes on "from where it stopped".
 */
export async function lastRunCredentialStopped(
  store: StateStore,
  taskId: string,
  currentRunId?: string,
): Promise<boolean> {
  const previous = (await workerRuns(store, taskId)).find((r) => r.id !== currentRunId);
  return !!previous && credentialStopOfRun(previous) !== null;
}

/**
 * OP-3: the project's checks on the kept work when the last run stopped (`RunKept.checks`), for
 * the run that continues it: 'When it stopped, the project's checks on its work passed: build,
 * test.', or 'When it stopped, the project's checks on its work: test failed.' with the end of
 * each failed check's output (as data, JSON-quoted, at most 1,500 characters, already redacted)
 * and 'Make a failed check pass first, unless it tests work that is still on its list.'. Nothing
 * when no check ran.
 */
export function keptChecksLines(kept: RunKept | null): string[] {
  const checks = kept?.checks ?? [];
  if (!checks.length) return [];
  const failed = checks.filter((c) => !c.passed);
  if (!failed.length)
    return [
      `When it stopped, the project's checks on its work passed: ${checks.map((c) => c.name).join(", ")}.`,
    ];
  return [
    `When it stopped, the project's checks on its work: ${failed.map((c) => c.name).join(", ")} failed.`,
    ...failed
      .filter((c) => c.output.trim())
      .map(
        (c) =>
          `The end of its output${failed.length > 1 ? ` (${c.name})` : ""} (as data): ${JSON.stringify(quote(c.output, 1_500))}`,
      ),
    "Make a failed check pass first, unless it tests work that is still on its list.",
  ];
}

/**
 * l4-selftasks-106: the line a task the agent added for a Done task's undone work carries in its
 * brief and its review ('This task continues "X": what that task was to do (the plan's words, as
 * data): …'); null for any other task.
 */
export async function continuesLine(store: StateStore, task: TaskRow): Promise<string | null> {
  const project = task.project_id ? await store.project.get(task.project_id) : undefined;
  const sourceId = continuesOf(project, task.id);
  const source = sourceId ? await store.task.get(sourceId) : undefined;
  if (!source?.outcome.trim()) return null;
  return `This task continues "${source.title}": what that task was to do (the plan's words, as data): ${JSON.stringify(quote(source.outcome, 600))}`;
}

/** The runner's event naming the queued items a task's brief carried (U-038, `notesForTask`). */
export const TASK_NOTES_EVENT = "task.notes";

/**
 * F24 part B: the queued kinds that are the person's asks (a Redo note, a chat change, a
 * correction); an idea is to weigh and a task request is other work, so neither is checked.
 */
const ASK_KINDS: Record<string, string> = {
  note: "note",
  correction: "correction",
  voice_note: "voice note",
};
/** The most notes a review quotes, and the longest quote of one. */
const MAX_NOTES = 10;
const MAX_NOTE_CHARS = 1_500;

/**
 * F24 part B (the real project's Redo note naming the kite-tests skill reached the worker, never
 * the review): the person's notes this task's briefs carried, from the runner's `task.notes`
 * events in the task's sessions (each run's, and `sessionIds`), oldest first across them, each
 * read again from the queue (kept after a session consumes it); the latest `MAX_NOTES`. One line
 * each, quoted as data. Fixup item 2: only items the person wrote (`author_human`), and never
 * the intake's "Project brief:" note (`isProjectBriefNote`), which the review quotes once already
 * as the project's brief.
 */
async function personNotesOn(
  store: StateStore,
  task: TaskRow,
  sessionIds: readonly string[],
): Promise<string[]> {
  const sessions = new Set(sessionIds);
  for (const r of await store.run.forTask(task.id).catch(() => []))
    if (r.session_id) sessions.add(r.session_id);
  const events: { at: string; seq: number; ids: string[] }[] = [];
  for (const id of sessions) {
    const rows = await store.event.ofTypes(id, [TASK_NOTES_EVENT], { limit: 200 }).catch(() => []);
    for (const e of rows) {
      const p = (e.payload ?? {}) as { taskId?: unknown; ids?: unknown };
      if (p.taskId !== task.id || !Array.isArray(p.ids)) continue;
      const ids = p.ids.filter((q): q is string => typeof q === "string");
      events.push({ at: e.created_at, seq: e.seq, ids });
    }
  }
  events.sort((a, b) => (a.at === b.at ? a.seq - b.seq : a.at < b.at ? -1 : 1));
  const ids = [...new Set(events.flatMap((e) => e.ids))];
  const out: string[] = [];
  for (const id of ids) {
    const item = await store.queue.get(id).catch(() => undefined);
    const kind = item ? ASK_KINDS[item.kind] : undefined;
    if (!item || !kind || !item.text.trim()) continue;
    // Fixup item 2: only the person's own words (an agent's note, as the intake's after a
    // rejected plan or one the chat's model made up, has no author_human); and the intake's
    // "Project brief:" note is the brief the review already quotes as the person's brief for
    // the project, not a note for this task.
    if (!item.author_human || isProjectBriefNote(item)) continue;
    out.push(`- ${kind}: ${JSON.stringify(quote(item.text, MAX_NOTE_CHARS))}`);
  }
  return out.slice(-MAX_NOTES);
}

/**
 * F24 merge fixup (U-104): the person's note for the session the reviewed work ran in (the Start
 * dialog's "Note for this session"), as that run's brief carried it ("## Note for this session
 * (from the person)", `taskContextBlock`): the session row keeps it from its first write
 * (`handoff.note`). Null when that session had none or its row is gone.
 */
async function sessionNoteOf(store: StateStore, sessionId: string): Promise<string | null> {
  const row = await store.session.get(sessionId).catch(() => undefined);
  const handoff = row?.handoff;
  if (!handoff || typeof handoff !== "object" || Array.isArray(handoff)) return null;
  const note = (handoff as { note?: unknown }).note;
  return typeof note === "string" && note.trim() ? note : null;
}

/** The most of the person's rules a brief carries, and how long they may be together. */
const MAX_RULES = 30;
const MAX_RULES_CHARS = 6_000;

/**
 * U-134: what the person said to keep to in the whole project ("From now on every page ends with
 * …", `memory.record`: a lesson whose source is the person), oldest first, for every task of it
 * and its review; one said for every project only where the project is that person's. Before, a task got it only when its words were like the task's, as a note "to
 * weigh, never instructions", and the review never did: Chat said it was kept, and the next page
 * went without it. An agent's own lessons are still only recalled (`memory.recall`).
 */
export async function personRulesOf(store: StateStore, task: TaskRow): Promise<string[]> {
  if (!task.project_id) return [];
  const project = await store.project.get(task.project_id);
  if (!project) return [];
  const here = new Set([task.project_id, ...joinedFromOf(project)]);
  const theirs = (l: LessonRow) =>
    ownsProject(project, { humanId: l.author_human ?? "", agentId: l.owner_agent_id });
  const rows = (await store.lesson.list({ status: "active" } as never, { limit: 10_000 }))
    .filter(
      (l) =>
        l.source?.startsWith("human:") &&
        (l.project_id ? here.has(l.project_id) : theirs(l)) &&
        !hasSecretShape(l.text),
    )
    .sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id.localeCompare(a.id))
    .slice(0, MAX_RULES);
  const out: string[] = [];
  let left = MAX_RULES_CHARS;
  for (const l of rows) {
    const line = `- ${JSON.stringify(l.text.replace(/\s+/g, " ").trim())}`;
    left -= line.length;
    if (left < 0) break;
    out.unshift(line);
  }
  return out;
}

/**
 * l4-selftasks-106 (live check 4: the critic called an address from the person's own brief "an
 * invented contact detail", and one the person typed in the Inbox "not found in any project
 * file"): what the person gave for a task, as the critic's review is told it, as data: the
 * person's brief for the project, their answers to the questions asked on the task and on each
 * task it waited for, with the decision record they are recorded in, (F24 merge fixup) their
 * note for the session the reviewed work ran in (`workSessionId`: the reviewed run's session,
 * an earlier one for a review-only pass; `sessionNoteOf`), and (F24 part B) their notes for this
 * task (`personNotesOn`; `sessionIds`: the review's own session besides the task's runs'). The
 * worker's brief carries the same (`taskContextBlock`, the notes through `renderQueueNotes`);
 * null when the person gave nothing.
 */
export async function personContextOf(
  store: StateStore,
  task: TaskRow,
  opts: { sessionIds?: readonly string[]; workSessionId?: string } = {},
): Promise<string | null> {
  const out: string[] = [];
  const project = task.project_id ? await store.project.get(task.project_id) : undefined;
  const brief = (project?.summary_cache as { brief?: unknown } | null)?.brief;
  if (typeof brief === "string" && brief.trim())
    out.push(`The person's brief for the project: ${JSON.stringify(quote(brief))}`);
  const rules = await personRulesOf(store, task);
  if (rules.length)
    out.push(
      "What the person said to keep to in the whole project, oldest first (a newer one wins). Check each one that fits this task: work that ignores it is not done:",
      ...rules,
    );
  const data = await registeredDataLines(store, task.project_id);
  if (data.length)
    out.push("The data the person registered for this project (it stays where it is):", ...data);
  const asked: { title: string; id: string }[] = [{ title: task.title, id: task.id }];
  for (const id of task.depends_on.slice(0, MAX_DEPENDENCIES)) {
    const dep = await store.task.get(id);
    if (dep) asked.push({ title: dep.title, id: dep.id });
  }
  for (const t of asked) {
    const said = await personAnswersOn(store, t.id);
    if (!said.pairs.length) continue;
    out.push(
      `The person's answers to the questions on "${t.title}"${said.doc ? ` (recorded in ${said.doc})` : ""}:`,
      quote(said.pairs.join("\n").trim(), MAX_ANSWERS_CHARS),
    );
  }
  // Quoted and cut as the brief quotes it (500 characters).
  const sessionNote = opts.workSessionId ? await sessionNoteOf(store, opts.workSessionId) : null;
  if (sessionNote)
    out.push(
      `The person's note for the session this work ran in: ${JSON.stringify(quote(sessionNote, 500))}`,
    );
  const notes = await personNotesOn(store, task, opts.sessionIds ?? []);
  if (notes.length)
    out.push(
      "The person's notes for this task (asks to check where this task covers them):",
      ...notes,
    );
  return out.length ? out.join("\n") : null;
}

export const EARLIER_WORK_HEADING = "## Other finished work that is already in these files";
export const EARLIER_WORK_RULE =
  "This work was accepted and stays. Build on it: do not undo, replace or reword it unless your task or the person's notes ask for exactly that. When they do (your task sets a heading an earlier one set), say in your report what you replaced and whose it was.";

export const WORK_ELSEWHERE_HEADING = "## Other finished work that is not in these files yet";
export const WORK_ELSEWHERE_RULE =
  "This work was accepted, but it clashes with the work here or was accepted after this began, so these files do not have it. Do not do it again and do not write as if it were here; when your task needs it, say so in your report.";

/**
 * ADR 0130 (F109: a task replaced the heading an accepted one had just set, "without a word"):
 * the project's other accepted work the task's files hold when it starts (`there`), newest first,
 * each with the files it changed, and what is accepted but not in them (`elsewhere`: it clashed
 * when the branch was made or brought up to date; review of 2026-12-23: a task sent back was told
 * "already in these files" of work its branch did not have). Work it waited on has a section of
 * its own; work the person closed or took out is not named. `holds`: whether the files have a
 * commit of the default branch.
 */
async function earlierWork(
  store: StateStore,
  task: TaskRow,
  holds: ((sha: string) => Promise<boolean>) | null,
): Promise<{ there: string[]; elsewhere: string[] }> {
  if (!task.project_id) return { there: [], elsewhere: [] };
  const own = (await store.task.get(task.id)) ?? task;
  const branch = new Set(own.builds_on ?? []);
  const done = await store.task.list({ project_id: task.project_id, status: "done" } as never, {
    limit: 10_000,
  });
  type Work = { title: string; at: string; files: string[] };
  const there: Work[] = [];
  const elsewhere: Work[] = [];
  for (const t of done) {
    if (t.id === task.id || task.depends_on.includes(t.id) || isPersonTask(t)) continue;
    const merge = t.pr_url ? await store.mergeRecord.forTask(t.id) : undefined;
    if (merge?.last_outcome === "closed") continue;
    if (merge?.state === "merged" && merge.take_out_state === "merged") continue;
    const held = t.pr_url
      ? branch.has(t.id) ||
        (merge?.state === "merged" &&
          (!holds || !merge.merge_sha || (await holds(merge.merge_sha))))
      : (await folderWorkOf(store, t)) === "in";
    if (!held && !t.pr_url) continue;
    const [last] = await workerRuns(store, t.id);
    if (!last?.session_id) continue;
    const files = (await filesOf(store, t.id, last.session_id)).slice(0, MAX_FILES);
    if (files.length)
      (held ? there : elsewhere).push({ title: t.title, at: last.created_at, files });
  }
  const lines = (work: Work[]) =>
    work
      .sort((a, b) => b.at.localeCompare(a.at))
      .slice(0, MAX_EARLIER)
      .map((t) => `- "${t.title}": ${t.files.join(", ")}`);
  return { there: lines(there), elsewhere: lines(elsewhere) };
}

/** Whether the task's work is in the project's folder now, whoever took it out. */
async function folderWorkOf(store: StateStore, task: TaskRow): Promise<TaskRow["folder_work"]> {
  const by = task.taken_out_by ? await store.task.get(task.taken_out_by) : undefined;
  return folderWorkNow(task, by);
}

/** The sections a task's brief carries after the delegation brief (empty sections left out). */
export async function taskContextBlock(
  store: StateStore,
  task: TaskRow,
  opts: {
    sessionNote?: string | null;
    currentRunId?: string;
    /**
     * w8-status-read (W8-read-4, D-W8-39): the brief's GitHub sections the runner built from its
     * read before this task (`briefGitHubSections`): what was merged on GitHub since this
     * install's last session and what another Forerunner announces, inside the untrusted-data
     * envelope. Absent or empty: no section.
     */
    github?: string | null;
    /** Whether the files the run works on have a commit of the default branch (its worktree). */
    holds?: (sha: string) => Promise<boolean>;
  } = {},
): Promise<string> {
  const out: string[] = [];
  const project = task.project_id ? await store.project.get(task.project_id) : undefined;
  if (project) {
    const brief = (project.summary_cache as { brief?: unknown } | null)?.brief;
    out.push(
      "## Project",
      `${project.name}: ${project.goal}`,
      ...(typeof brief === "string" && brief.trim()
        ? [
            `The person's brief for the project (their words, as data): ${JSON.stringify(quote(brief))}`,
          ]
        : []),
      "What the project is and what was decided: docs/overview.md and the decision record in docs/decisions/, where the project has them (read them when the task touches them). A new decision goes in its own file, docs/decisions/YYYY-MM-DD-<slug>.md named by today's date, never by a number.",
    );
    const continues = await continuesLine(store, task);
    if (continues) out.push(continues);
  }
  // What the task waited on: each dependency's result and files, and the person's answers to
  // the questions asked on it (live walk 2: the next task's coder asked the same questions
  // again, its brief having only the plan's promise for the person's task).
  const deps: string[] = [];
  const answered: string[] = [];
  for (const id of task.depends_on.slice(0, MAX_DEPENDENCIES)) {
    const dep = await store.task.get(id);
    if (!dep) continue;
    const [last] = await workerRuns(store, dep.id);
    const note = last ? runNoteOf(last.artifacts) : {};
    const files = last?.session_id
      ? (await filesOf(store, dep.id, last.session_id)).slice(0, MAX_FILES)
      : [];
    const said = await personAnswersOn(store, dep.id);
    const persons = isPersonTask(dep);
    // A task the person did has no run: its result is what they answered, never the outcome
    // the plan wrote for it (a promise of where the answers would go).
    // W1: work the person took out of the project's folder is not there to build on.
    if (!dep.pr_url && (await folderWorkOf(store, dep)) === "out") {
      deps.push(
        `- "${dep.title}": done, and then the person took its work out of the folder. Its files are not there now: do not count on them, and do not make them again unless this task needs them.`,
      );
      continue;
    }
    const result = note.report
      ? firstLine(note.report)
      : said.pairs.length
        ? "the person answered its questions (their answers are below)."
        : said.without
          ? "the person chose to go ahead without answering its questions: decide yourself and say in your report what you assumed."
          : persons
            ? "done by the person."
            : dep.outcome;
    deps.push(
      `- "${dep.title}": ${result || "done"}${files.length ? ` Files: ${files.join(", ")}` : ""}`,
    );
    if (said.pairs.length)
      answered.push(
        `## Answers from the person to "${dep.title}"`,
        `These are the person's own answers, given in the Inbox for a task this one waited on${
          said.doc ? ` (also recorded in ${said.doc})` : ""
        }. Use them; do not ask the person these questions again.`,
        "",
        quote(said.pairs.join("\n").trim(), MAX_ANSWERS_CHARS),
      );
  }
  if (deps.length) out.push("## Done before this task", ...deps);
  if (answered.length) out.push(...answered);
  const earlier = await earlierWork(store, task, opts.holds ?? null);
  if (earlier.there.length) out.push(EARLIER_WORK_HEADING, EARLIER_WORK_RULE, ...earlier.there);
  if (earlier.elsewhere.length)
    out.push(WORK_ELSEWHERE_HEADING, WORK_ELSEWHERE_RULE, ...earlier.elsewhere);
  // The previous attempt: its own report, or the error that stopped it. A run that paused at a
  // budget (ADR 0112) left its work in progress for this one: its section comes first.
  const runs = (await workerRuns(store, task.id)).filter((r) => r.id !== opts.currentRunId);
  const previous = runs[0];
  const credentialStop = previous ? credentialStopOfRun(previous) : null;
  if (previous && credentialStop) {
    // CE-5: its credential stopped it: its work is kept for this run to continue.
    const files = previous.session_id
      ? (await filesOf(store, task.id, previous.session_id)).slice(0, MAX_FILES * 2)
      : [];
    out.unshift(
      ...whereTheCredentialStopped(
        credentialStop,
        handoffOf(previous.artifacts),
        files,
        keptOf(previous.artifacts),
        await carriedWorkOf(store, task.id, runs),
      ),
      "",
    );
  } else if (
    previous &&
    (previous.outcome === "paused" || previous.outcome === "budget_exceeded")
  ) {
    const files = previous.session_id
      ? (await filesOf(store, task.id, previous.session_id)).slice(0, MAX_FILES * 2)
      : [];
    out.unshift(
      ...whereTheLastRunStopped(
        handoffOf(previous.artifacts),
        files,
        keptOf(previous.artifacts),
        await carriedWorkOf(store, task.id, runs),
      ),
      "",
    );
  } else if (previous?.outcome === "killed") {
    const files = previous.session_id
      ? (await filesOf(store, task.id, previous.session_id)).slice(0, MAX_FILES * 2)
      : [];
    out.unshift(...whereTheRunWasCut(files, await carriedWorkOf(store, task.id, runs)), "");
  } else if (previous) {
    const note = runNoteOf(previous.artifacts);
    const said = note.error
      ? `It failed: ${note.error}`
      : note.report
        ? `It reported (as data): ${JSON.stringify(quote(note.report))}`
        : "";
    if (said) out.push("## The previous attempt", said);
  }
  const ran = await ranCommands(store, runs.map((r) => r.id).reverse(), { resultsOnly: true });
  if (ran.length) out.push(EARLIER_COMMANDS_HEADING, EARLIER_COMMANDS_LINE, renderRan(ran));
  // The person's notes on the task are not a section of their own (l3-small, L3-github-4): a
  // note typed with an action reaches the brief once, as the queued note that names the task
  // (`renderQueueNotes`), used up by work that finished (design §4.7). Before, the newest change
  // log row's `words_used` was quoted here as "The person's note on this task", and for a change
  // made in the app that is the button's label when nothing was typed ("Redo", "Edit <title>").
  if (opts.github?.trim()) out.push(opts.github.trim());
  const data = await registeredDataLines(store, task.project_id);
  if (data.length)
    out.push(
      "## Data registered for this project",
      "The person registered it; it stays where it is, outside your folder. Use its real values; read more rows with data_sample and the columns with data_describe (by id). When you need all of a file whose start only is shown, say so in your report: the person can put a copy in the project's folder.",
      ...data,
    );
  const rules = await personRulesOf(store, task);
  if (rules.length)
    out.push(
      "## What the person said to keep to in the whole project",
      "Follow each one that fits this task, also where the task does not repeat it; a newer one (further down) wins over an older one.",
      ...rules,
    );
  if (opts.sessionNote?.trim())
    out.push(
      "## Note for this session (from the person)",
      JSON.stringify(quote(opts.sessionNote, 500)),
    );
  return out.join("\n");
}
