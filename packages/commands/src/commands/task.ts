import { formatUsd, isWholeCents, TWO_DECIMALS } from "@forerunner/billing/cents";
import { ForerunnerError } from "@forerunner/platform";
import { defaultRiskTier, riskTierFor } from "@forerunner/runtime";
// The module itself (a pure module of words), as the priority one below.
import {
  type CancelWorkKind,
  cancelledWorkWords,
  cancelWorkKind,
  cancelWorkLine,
  prNumberOf as prNumberOfUrl,
} from "@forerunner/runtime/daemon/cancel-words";
import {
  redoWhilePuttingBackSentence,
  redoWhileTakingOutSentence,
} from "@forerunner/runtime/daemon/take-out-words";
// The module itself (import-free): a merge card's key and its Redo's mark (W15-04).
import {
  MERGE_CARD_KEY,
  notRedoneMergeCard,
  redoMarkOf,
  redoneMergeCard,
} from "@forerunner/runtime/loop/merge-mode";
// The module itself, not the package index: the index loads this package (a cycle), and the
// schema is needed when this module is evaluated.
import {
  DEFAULT_TASK_PRIORITY,
  frontPriority,
  movedToFront,
  PRIORITY_LABELS,
  PRIORITY_VALUES,
  priorityLevel,
  TaskPrioritySchema,
} from "@forerunner/runtime/priority";
import { fileTheWordsWrite, writesNoFileLine } from "@forerunner/runtime/registry/tools";
import { expectedFiles } from "@forerunner/runtime/session/beside";
import { dropKeptForRedo } from "@forerunner/runtime/session/review-pending";
import {
  buildsOn,
  canTransition,
  type JsonObject,
  type JsonValue,
  type QueueItemRow,
  reopenTarget,
  TASK_STATUSES,
  TASK_TRANSITIONS,
  type TaskRow,
  type TaskStatus,
} from "@forerunner/state";
import { z } from "zod";
import { buildCard, type CardSubject } from "../change-card.ts";
import { taskSubject } from "../readback-check.ts";
import type { CommandContext, CommandDef, CommandOutcome } from "../types.ts";
import { asObject, authorOf, notesPersons, quote, resolveProject } from "./shared.ts";

/*
 * The person's task commands (design §3.5, core-experience.md; ADR 0102): create, the moves of
 * the Tasks tab (make ready, pause and stop, resume and go ahead without answers, try again,
 * cancel, reopen and redo), edit and what a task waits for. Each is logged with a plain
 * sentence (no "Undo." in it: the Undo is a button next to it) and each can be undone right
 * after: the undo puts back the status, the fields or the dependencies the task had. A note
 * for the agent goes into the task's next brief as a queued note that names the task
 * (`notesForTask` in the runtime's next-session module routes it to that task's brief only).
 */

// --- Words -----------------------------------------------------------------------------------

/** A stored status in the words of design §2, for sentences ("is ready again"). */
export function statusWords(status: TaskStatus): string {
  switch (status) {
    case "draft":
      return "a draft";
    case "ready":
      return "ready";
    case "claimed":
    case "in_progress":
      return "running";
    case "in_review":
      return "being reviewed";
    case "needs_human":
      return "paused";
    case "failed":
      return "failed";
    case "done":
      return "done";
    case "cancelled":
      return "cancelled";
  }
}

/**
 * The review levels as New task and Edit name them (ADR 0102 point 5). Every task is reviewed
 * (ADR 0104): a stored tier 0 is the light review, never "checks only".
 */
export function reviewLevelWords(tier: number): string {
  if (tier <= 1) return "Light review";
  if (tier === 2) return "Full review";
  return "Full review and your sign-off";
}

/** "Who does it" in words: the agent's choice, the person, or a specialist. */
export function whoWords(specialist: string | null | undefined): string {
  if (!specialist) return "the agent's choice";
  if (specialist === PERSON_SPECIALIST) return "you";
  return specialist;
}

/** The specialist name New task's "Me: ask me in the Inbox" sets: a task for the person. */
export const PERSON_SPECIALIST = "person";

/** Statuses a session may be working on: a person's move stops that run (U-039). */
const RUNNING: readonly TaskStatus[] = ["claimed", "in_progress"];
/** Statuses a person's move out of withdraws the task's open Inbox cards. */
const WAITS_ON_CARDS: readonly TaskStatus[] = ["needs_human", "failed", "in_review"];

// --- Shared steps ----------------------------------------------------------------------------

const taskRef = {
  /** Task id, or a title (prefix or part) within the project. */
  task: z.string().min(1),
  project: z.string().optional(),
};
/**
 * A note for the specialist: it goes into the task's next brief. l4-selftasks-chat
 * (L4-selftasks-120; live check 4, L4-chat-20: the chat model wrote "Put on hold by the person."
 * on a pause the person never noted): its description tells the chat model to pass only the
 * person's own words, and a note the model passes is read back before it is made.
 */
export const NOTE_PARAM_DESCRIPTION =
  "Only words the person gave for the specialist, quoted as they said them; leave it out when they gave none. Never a summary of the move.";
const noteParam = z.string().trim().max(2000).optional().describe(NOTE_PARAM_DESCRIPTION);

/**
 * A task's own budget is the amount the person said, never one the model worked out. Model-facing
 * text: asserted word for word (commands test "w8j-chf-budgets, wave 8").
 */
export const TASK_BUDGET_USD_PARAM =
  "The task's own budget in micro-dollars, the amount the person said ($2.40 is 2400000); 0: none of its own.";
// A01 (W8j-lce-budgetround): whole cents only, refused in one sentence.
const budgetUsdParam = z
  .number()
  .int()
  .nonnegative()
  .refine(isWholeCents, { message: TWO_DECIMALS })
  .describe(TASK_BUDGET_USD_PARAM);

/**
 * L4-selftasks-120: a note is the person's only when the person gave it: their own command (the
 * Tasks tab, the drawer, chat's patterns) or, l4-chat-final (L4h-left-1; session lead decision
 * 2026-11-24), a note the chat's model passed whose words are in the person's own line
 * (`notesPersons`, commands/shared.ts). One the model wrote without them stays the agent's, also
 * after the person's yes (the executor runs that yes as them and marks it `onPersonsWords`).
 * Before, every note in chat was the model's, so the words of "try the digest page again and tell
 * it to use the old layout" were read back and kept as the agent's. The redirect guards of
 * task.transition and task.resume judge a note by it too (`moveAsCardAnswer`).
 */
const ownNote = (ctx: CommandContext, note: string | undefined): boolean => notesPersons(ctx, note);

/** The note a read-back shows when the model made it up ('Note for its next brief: "…"'). */
function noteClause(ctx: CommandContext, note: string | undefined): string {
  const text = note?.trim();
  // fixup-l4-selftasks-chat: a note that ends its own sentence gets no second period after
  // the quote (before: 'Note for its next brief: "Put on hold by the person.".').
  const end = text && /[.!?]$/.test(text) ? "" : ".";
  return text && !ownNote(ctx, text) ? ` Note for its next brief: ${quote(text)}${end}` : "";
}

/** The note's end of a sentence: the person's own, or one the agent passed. */
function noteGoes(ctx: CommandContext, note: string | undefined, cancelled = false): string {
  // One the model wrote is quoted: the change is made at once, so its words are told here (D10).
  const whose = ownNote(ctx, note) ? "Your note" : `The note ${quote(note?.trim() ?? "")}`;
  return cancelled
    ? ` ${whose} goes into its brief if you reopen it.`
    : ` ${whose} goes into its next brief.`;
}

/**
 * l4-chat-final (L4h-left-6): the words a change keeps as its reason on the task (the drawer's
 * line, the task's history): a reason or a note the caller gave, unless the chat's model wrote it.
 * In a chat or voice turn only the person's own words stand (`ownNote`); the session and the app's
 * own code give theirs as before. Null: the command's own sentence ("Paused by you"). Before, a
 * note the model made up stood as the reason of a change made as the person.
 */
function givenReason(ctx: CommandContext, ...texts: (string | undefined)[]): string | null {
  const conversation = ctx.source === "chat" || ctx.source === "voice";
  for (const t of texts) {
    const text = t?.trim();
    if (text && (!conversation || ownNote(ctx, text))) return text;
  }
  return null;
}

/** A title as two tasks are compared by it: trimmed, lower case, one space between words. */
const sameTitle = (title: string) => title.trim().toLowerCase().replace(/\s+/g, " ");

/** The pull request number of a task's work, when it has one. */
const prNumberOf = (t: TaskRow): number | null => {
  const m = /\/pull\/(\d+)\b/.exec(t.pr_url ?? "");
  return m ? Number(m[1]) : null;
};

/** Tasks of one title from the oldest: the order their age words follow. */
const oldestFirst = (tasks: readonly TaskRow[]): TaskRow[] =>
  [...tasks].sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id));

/** A task's state as a same-title tag says it: "done", "paused", "draft". */
const stateTag = (t: TaskRow): string => statusWords(t.status).replace(/^a /, "");

const ORDINALS = ["first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth"];

/** The age word of the `i`th oldest of `n` same-titled tasks, and the words that pick it. */
function ageTag(i: number, n: number): { word: string; says: RegExp } {
  const word = n === 2 ? (i === 0 ? "older" : "newer") : (ORDINALS[i] ?? `number ${i + 1}`);
  const also =
    n === 2
      ? i === 0
        ? "|oldest|first|1st"
        : "|newest|latest|last|second|2nd"
      : i === 0
        ? "|oldest|1st"
        : i === n - 1
          ? "|newest|latest|last"
          : "";
  return { word, says: new RegExp(`^(?:${word}${also})$`) };
}

/**
 * What tells tasks with one title apart (W15-37), as the person reads it in a refusal and says
 * it back: their pull requests ("#17"), else their states ("the done one"), else their age ("the
 * older one", "the first one"); each with the words that pick it. The refusal names one kind;
 * `sameTitlePickers` decides what a word picks.
 */
export function sameTitleTags(
  tasks: readonly TaskRow[],
): { task: TaskRow; tag: string; says: RegExp }[] {
  const byAge = oldestFirst(tasks);
  const prs = byAge.map(prNumberOf);
  if (prs.every((n) => n !== null) && new Set(prs).size === prs.length)
    return byAge.map((task, i) => ({
      task,
      tag: `#${prs[i]}`,
      says: new RegExp(`^#?${prs[i]}$`),
    }));
  const states = byAge.map(stateTag);
  if (new Set(states).size === states.length)
    return byAge.map((task, i) => ({
      task,
      tag: `the ${states[i]} one`,
      says: new RegExp(`^${states[i]}$`),
    }));
  return byAge.map((task, i) => {
    const age = ageTag(i, byAge.length);
    return { task, tag: `the ${age.word} one`, says: age.says };
  });
}

/**
 * The words that pick each of several same-titled tasks (l3-small, run L3; live check 3,
 * L3-run-6): every kind of tag that tells it apart from the others, not only the kind a refusal
 * names now. Its pull request ("#17") when no other task of the group has that number, its
 * state ("paused") when no other is in that state, and its age ("older", "first") always. So a
 * word the app offered keeps picking its task after a pause, a pull request or a state change:
 * before, "Write the guide (the older one)" was refused as soon as the older one was paused,
 * since the tags had become "the paused one" and "the ready one". The kinds' words never
 * overlap (a number, a state, an age), so one word picks at most one task of each kind.
 */
export function sameTitlePickers(tasks: readonly TaskRow[]): { task: TaskRow; says: RegExp[] }[] {
  const byAge = oldestFirst(tasks);
  const prs = byAge.map(prNumberOf);
  const states = byAge.map(stateTag);
  const once = <T>(all: readonly T[], v: T) => all.filter((x) => x === v).length === 1;
  return byAge.map((task, i) => {
    const pr = prs[i] ?? null;
    const state = states[i] as string;
    return {
      task,
      says: [
        ...(pr !== null && once(prs, pr) ? [new RegExp(`^#?${pr}$`)] : []),
        ...(once(states, state) ? [new RegExp(`^${state}$`)] : []),
        ageTag(i, byAge.length).says,
      ],
    };
  });
}

/** The one task of a same-titled group that `word` picks, else undefined (none, or several). */
export function pickSameTitled(tasks: readonly TaskRow[], word: string): TaskRow | undefined {
  const hit = sameTitlePickers(tasks).filter((p) => p.says.some((r) => r.test(word)));
  return hit.length === 1 ? hit[0]?.task : undefined;
}

/** The words that pick one of several same-titled tasks: "#17", "the done one", "older". */
export function pickWord(rest: string): string {
  return rest
    .toLowerCase()
    .replace(/^[\s,;:.()\-–—]+|[\s,;:.()\-–—]+$/g, "")
    .replace(/^(?:the|die|der|das)\s+/, "")
    .replace(/\s+(?:one|task)$/, "")
    .trim();
}

/** "Two tasks are called "X": #17 and #18. Say which, for example "X #17"." (W15-37). */
function sameTitleRefusal(title: string, tags: readonly { tag: string }[]): ForerunnerError {
  const named = tags.map((t) => t.tag);
  const list =
    named.length === 2
      ? `${named[0]} and ${named[1]}`
      : `${named.slice(0, -1).join(", ")} and ${named.at(-1)}`;
  const first = named[0] ?? "";
  // In brackets, not after a comma: chat splits a line at its commas into separate requests,
  // so "X, the older one" never reached this command (review of W15-37, bench).
  const example = first.startsWith("#") ? `${title} ${first}` : `${title} (${first})`;
  const COUNTS = ["Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine"];
  const count = COUNTS[tags.length - 2] ?? String(tags.length);
  return new ForerunnerError(
    "validation",
    `${count} tasks are called ${quote(title)}: ${list}. Say which, for example ${quote(example)}.`,
    { details: { candidates: named } },
  );
}

/**
 * L4-selftasks-117: the task a change names, as it is now (`CommandDef.subjects`): a read-back
 * keeps it, and its Yes is compared with the task then (`changedSince`).
 */
async function taskSubjects(
  params: { task: string; project?: string | undefined },
  ctx: CommandContext,
): Promise<CardSubject[]> {
  return [taskSubject(await findTask(params, ctx))];
}

export async function findTask(
  params: { task: string; project?: string | undefined },
  ctx: CommandContext,
): Promise<TaskRow> {
  const direct = await ctx.store.task.get(params.task);
  if (direct) return direct;
  const { project } = await resolveProject(ctx, params.project);
  const tasks = await ctx.store.task.forProject(project.id);
  const needle = params.task.trim().toLowerCase();
  // W15-37: tasks of one title are told apart by a word after it ("Write the guide #17",
  // "Write the guide, the done one"), the words the refusal below gives; any kind of word that
  // tells them apart picks one, so a refusal's word still works once they change (L3-run-6).
  const said = sameTitle(params.task);
  const titled = tasks.filter(
    (t) => said.startsWith(sameTitle(t.title)) && said.length > sameTitle(t.title).length,
  );
  const longest = Math.max(0, ...titled.map((t) => sameTitle(t.title).length));
  const group = titled.filter((t) => sameTitle(t.title).length === longest);
  if (group.length > 1) {
    const picked = pickSameTitled(group, pickWord(said.slice(longest)));
    if (picked) return picked;
  }
  const matches = tasks.filter((t) => t.title.toLowerCase().includes(needle));
  if (matches.length === 1) return matches[0] as TaskRow;
  if (matches.length > 1 && new Set(matches.map((m) => sameTitle(m.title))).size === 1)
    throw sameTitleRefusal((matches[0] as TaskRow).title, sameTitleTags(matches));
  if (matches.length === 0 && group.length > 1)
    throw sameTitleRefusal((group[0] as TaskRow).title, sameTitleTags(group));
  if (matches.length > 1) {
    // Design §5 rule 8: what went wrong and what to do. The matches by name, up to three, and
    // the words that pick one (wave 2: 'several tasks match "style"' said neither).
    const named = matches.slice(0, 3).map((m) => quote(m.title));
    const more = matches.length > 3 ? ` and ${matches.length - 3} more` : "";
    const list =
      named.length === 2 && !more ? `${named[0]} and ${named[1]}` : `${named.join(", ")}${more}`;
    throw new ForerunnerError(
      "validation",
      `${matches.length} tasks match ${quote(params.task)}: ${list}. Say more of the title, for example ${named[0]}`,
      { details: { candidates: matches.map((m) => m.title) } },
    );
  }
  throw new ForerunnerError(
    "not_found",
    `no task matches ${quote(params.task)} in ${project.name}`,
  );
}

function actorOf(ctx: CommandContext): { humanId: string | null; agentId: string | null } {
  return {
    humanId: ctx.actor.kind === "human" ? ctx.actor.id : null,
    agentId: ctx.actor.kind === "agent" ? ctx.actor.id : null,
  };
}

/** The text of a note queued for a task: it names the task, so it reaches that brief only. */
export function taskNoteText(task: Pick<TaskRow, "id" | "title">, note: string): string {
  // `notesForTask` matches a title of four characters or more; a shorter one is named by id.
  const named = task.title.trim().length >= 4 ? quote(task.title, 200) : `task ${task.id}`;
  return `About ${named}: ${note.trim()}`;
}

/** What the person chose when they moved a task on without answering its questions. */
export const WITHOUT_ANSWERS_NOTE =
  "The person chose to go ahead without answering the questions asked about this task: decide yourself and say in the report what you assumed.";

/** Why a message an agent has read has no Undo. */
export const MESSAGE_READ = "the agent already read the message; it cannot be taken back";

/** When the agent of a task in this state reads a message, or null when none will. */
function readWhen(status: TaskStatus): string | null {
  switch (status) {
    case "claimed":
    case "in_progress":
      return "It reads this at its next step and answers here.";
    case "in_review":
      return "Its work is being reviewed: it reads this if the review sends the work back.";
    case "needs_human":
      return "It reads this when the task goes on.";
    case "failed":
      return "It reads this when the task is tried again.";
    case "done":
    case "cancelled":
      return null;
    default:
      return "It reads this when the task starts.";
  }
}

/**
 * What the person is told about a message to a task's agent (ADR 0129); refused when no agent will
 * work on the task again. One sentence for `note.add` and for an edit that carries only a note.
 */
export function messageSentence(task: TaskRow, text: string): string {
  const when = readWhen(task.status);
  if (!when)
    throw new ForerunnerError(
      "validation",
      `${quote(task.title)} is ${task.status}, so no agent works on it. ${task.status === "done" ? "Redo" : "Reopen"} it with this message, or add a new task for it.`,
      { details: { cause: "task_closed", taskId: task.id, status: task.status } },
    );
  return `${RUNNING.includes(task.status) ? "Sent to" : "Kept for"} the agent on ${quote(task.title)}: ${quote(text)}. ${when} Undo.`;
}

/**
 * Queue the person's note for the task's next brief (`kind: "note"`), returning its id for the
 * undo; nothing for an empty note.
 */
async function queueNote(
  ctx: CommandContext,
  task: TaskRow,
  note: string | undefined,
): Promise<string | null> {
  const text = note?.trim();
  if (!text) return null;
  const row: QueueItemRow = await ctx.store.queue.enqueue({
    project_id: task.project_id,
    human_id: ctx.humanId,
    kind: "note",
    text: taskNoteText(task, text),
    // ADR 0129: a message to the task's agent; the app's own sentence about its cards is none.
    task_id: text === WITHOUT_ANSWERS_NOTE ? null : task.id,
    priority: 0,
    status: "queued",
    // L4-selftasks-120: the person's note is theirs; one the chat's model made up is the agent's.
    // l4-chat-final (L4h-left-1): the person's own words the model passed are the person's too.
    ...(ownNote(ctx, text)
      ? { author_human: ctx.actor.kind === "human" ? ctx.actor.id : ctx.humanId }
      : { author_agent: ctx.actor.kind === "agent" ? ctx.actor.id : (ctx.agentId ?? null) }),
  });
  return row.id;
}

/** The undo of a move takes back its note while no session has read it yet. */
async function dismissNotes(ctx: CommandContext, after: JsonValue): Promise<void> {
  const a = asObject(after);
  const ids = [a.note_id, a.without_answers_note_id].filter(
    (id): id is string => typeof id === "string",
  );
  for (const id of ids) {
    const row = await ctx.store.queue.get(id);
    if (row?.status === "queued") await ctx.store.queue.dismiss(row.id, row.version);
  }
}

/** The task's open cards about its pull request's merge (`MERGE_LEFT_OPEN_KEY`). */
async function openMergeCards(ctx: CommandContext, taskId: string) {
  return (
    await ctx.store.humanRequest.list({ task_id: taskId, status: "open" } as never, { limit: 100 })
  ).filter((r) => (r.change_card as { key?: unknown } | null)?.key === MERGE_CARD_KEY);
}

/**
 * W15-04: a done task's open merge cards (a conflict notice, a rebuild's card), answered as
 * their own Redo answers them when the Tasks tab's Redo reopens the task: closed "redone" with
 * `REDO_FROM_BASE`, so the next run does the task again from main. Returns the ids withdrawn and
 * what each card held where the mark goes (`redoMarkOf`), for the Undo (fix-up of the review:
 * the Undo left the card withdrawn for good, with the mark).
 */
async function redoMergeCards(
  ctx: CommandContext,
  taskId: string,
): Promise<{ ids: string[]; marks: Record<string, JsonObject> }> {
  const ids: string[] = [];
  const marks: Record<string, JsonObject> = {};
  for (const card of await openMergeCards(ctx, taskId)) {
    const marked = await ctx.store.humanRequest.patch(card.id, {
      change_card: redoneMergeCard(card.change_card, ctx.clock.nowIso()) as JsonObject,
    });
    await ctx.store.humanRequest.withdraw(marked.id, marked.version);
    ids.push(card.id);
    marks[card.id] = redoMarkOf(card.change_card) as JsonObject;
  }
  return { ids, marks };
}

/**
 * Close the task's open Inbox cards (questions, a sign-off, a retry card) when a person moves
 * the task on: design §3.8, "a card whose task has moved on is closed with a line saying so;
 * it never lingers as blocking". Returns the ids it withdrew.
 */
async function withdrawCards(ctx: CommandContext, taskId: string): Promise<string[]> {
  const open = await ctx.store.humanRequest.list({ task_id: taskId, status: "open" } as never, {
    limit: 100,
  });
  const out: string[] = [];
  for (const r of open) {
    await ctx.store.humanRequest.withdraw(r.id, r.version);
    out.push(r.id);
  }
  return out;
}

/**
 * W7: the project's open suggestion card ("make these changes?") whose every change is about the
 * task that was just cancelled: there is nothing left to say yes to. One that also changes other
 * tasks stays.
 */
async function withdrawSuggestions(
  ctx: CommandContext,
  task: { id: string; project_id: string | null },
): Promise<string[]> {
  if (!task.project_id) return [];
  const open = await ctx.store.humanRequest.list(
    { project_id: task.project_id, status: "open" } as never,
    { limit: 200 },
  );
  const out: string[] = [];
  for (const r of open) {
    const card = r.change_card as { key?: unknown; changes?: { calls?: unknown }[] } | null;
    if (card?.key !== "task_proposal" || !card.changes?.length) continue;
    if (!card.changes.every((c) => JSON.stringify(c.calls ?? []).includes(`"${task.id}"`)))
      continue;
    await ctx.store.humanRequest.withdraw(r.id, r.version);
    out.push(r.id);
  }
  return out;
}

/** Normalised as the answer readers compare words: case, spaces, `_` and `-` do not matter. */
const optionWord = (s: string) =>
  s
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, " ");

/**
 * A move said in chat or voice as the answer of the task's open card that offers it (design
 * §3.8: one card per question; §3.9: an answer to a card is read back once): "try X again" on
 * a task whose failed card offers Try again is that card's Try again, "cancel X" its Cancel
 * task, "mark X done" its Mark done anyway, "go ahead without the answers" its Go ahead without.
 * Before (phase E review), the move was filed as a second card ('Resume "X"?') beside the one
 * about the same task, and a yes there moved the task past what its card does (the session the
 * card's Try again starts, its Done line). The answer then goes the card's way: read back in the
 * card's words when the chat may answer it, or the reply points to the card when it needs this
 * computer's OK. The Tasks tab's buttons (source ui) move the task as before. Null: no card of
 * the task offers it, so the move is planned as said.
 */
export async function moveAsCardAnswer(
  ctx: CommandContext,
  params: { task: string; project?: string | undefined; note?: string | undefined },
  option: string,
  movable: (task: TaskRow) => boolean,
): Promise<{
  name: "request.answer";
  params: { request: string; answer: string; note?: string };
} | null> {
  if (ctx.source !== "chat" && ctx.source !== "voice") return null;
  if (!ctx.ports.cardWords) return null;
  const task = await findTask(params, ctx).catch(() => null);
  if (!task) return null;
  const open = await ctx.store.humanRequest.list({ task_id: task.id, status: "open" } as never, {
    orderBy: [{ column: "created_at" }, { column: "id" }],
    limit: 50,
  });
  for (const r of open) {
    const words = await ctx.ports.cardWords(r).catch(() => null);
    const choice = words?.choices.find((c) => optionWord(c.label) === optionWord(option));
    // fixup-l4-selftasks-carried (the review of L4-selftasks-120): the note the move carried
    // goes with an option that takes one (Try again), read back so the Yes covers it, and
    // reaches the task's next brief as the Inbox's Try again with a note does. Before, the
    // redirect dropped it unsaid.
    // l4-chat-final (L4h-left-4): a card that needs this computer's OK keeps the note too, so the
    // chat's reply can say it was not kept (request.answer reads a note only for an option that
    // takes one, `noteOf`).
    // l4-chat-final (L4h-left-1): the person's own note on an option that takes none (Cancel task)
    // keeps the move, which carries it to the task's brief; a card that needs this computer's OK
    // stays the one way to its answer (the move would not ask for that OK).
    // fixup-l4-chat-final (the review of L4h-left-1): only a move the task can make keeps it. A
    // failed task, or one that waits for the person, cannot move to done: only its card's Mark
    // done anyway closes it. Before, "mark the digest page done anyway, the client accepted it as
    // it is" kept the move, which was then refused ('... is failed now, so it cannot be done;
    // nothing changed.'), where without the note the card was answered. The card is answered, and
    // the person's note goes with it so its read-back says the note is not kept (request.answer).
    const own = ownNote(ctx, params.note);
    if (choice && choice.input !== "note" && r.risk !== "high" && own && movable(task)) return null;
    const note =
      choice?.input === "note" || r.risk === "high" || own ? params.note?.trim() : undefined;
    if (choice)
      return {
        name: "request.answer",
        params: { request: r.id, answer: choice.label, ...(note ? { note } : {}) },
      };
  }
  return null;
}

/** The card option a move to `to` is, when a card offers it. */
function cardOptionFor(to: TaskStatus): string | null {
  if (to === "ready") return "Try again";
  if (to === "cancelled") return "Cancel task";
  if (to === "done") return "Mark done anyway";
  return null;
}

/** The open tasks of the project that wait on this one: Cancel names them (design §3.5). */
export async function waitingOn(
  ctx: Pick<CommandContext, "store">,
  task: Pick<TaskRow, "id" | "project_id">,
): Promise<TaskRow[]> {
  const all = await ctx.store.task.forProject(task.project_id, {}, { limit: 10_000 });
  return all.filter(
    (t) => t.depends_on.includes(task.id) && t.status !== "done" && t.status !== "cancelled",
  );
}

/** The finished tasks whose work builds on this one's: the question before a Redo names them. */
async function builtOn(
  ctx: Pick<CommandContext, "store">,
  task: Pick<TaskRow, "id" | "project_id">,
): Promise<string[]> {
  const all = await ctx.store.task.forProject(task.project_id, {}, { limit: 10_000 });
  return all
    .filter((t) => t.status === "done" && buildsOn(t).includes(task.id))
    .map((t) => t.title);
}

/** ADR 0130 item 4 (F82): what a redo means for what was built on the work. */
function redoAsk(t: string, on: readonly string[]): string {
  if (!on.length) return `Redo ${t}?`;
  return `Redo ${t}? ${namesList(on)} ${on.length === 1 ? "builds" : "build"} on it and ${
    on.length === 1 ? "stays as it is" : "stay as they are"
  } until the new work is accepted.`;
}

/** What a Cancel of the task does to its work now, for its read-back (`moveAsk`). */
async function cancelWorkFor(
  ctx: CommandContext,
  task: TaskRow,
  live: boolean | undefined,
): Promise<CancelWorkKind | null> {
  const open =
    task.status === "needs_human"
      ? await ctx.store.humanRequest.list({ task_id: task.id, status: "open" } as never, {
          limit: 50,
        })
      : [];
  return cancelWorkKind({
    running: RUNNING.includes(task.status),
    liveReview: task.status === "in_review" && live === true,
    paused: open.some(
      (r) => (r.change_card as { key?: unknown } | null)?.key === "task:budget_stop",
    ),
    pullRequest: !!task.pr_url,
  });
}

function namesList(titles: readonly string[]): string {
  const shown = titles.slice(0, 3).map((t) => quote(t, 60));
  const more = titles.length > 3 ? ` and ${titles.length - 3} more` : "";
  if (shown.length <= 1) return `${shown.join("")}${more}`;
  return more
    ? `${shown.join(", ")}${more}`
    : `${shown.slice(0, -1).join(", ")} and ${shown.at(-1)}`;
}

/**
 * The task a move's words name: its title, and (`apart`, `apartWords`) what tells it from the
 * project's other tasks of that title.
 */
type MovedTask = Pick<TaskRow, "title"> &
  Partial<Pick<TaskRow, "pr_url">> & { apart?: string | null };

/**
 * w8-together (L4i-left-20, live check 4's L4-money-215): a moved task by its title, and in
 * brackets what tells it apart when another task of the project has that title ('"Write the
 * guide" (the older one)'), so the read-back and the line after Yes say which one moved.
 */
function movedName(task: MovedTask): string {
  return task.apart ? `${quote(task.title)} (${task.apart})` : quote(task.title);
}

/**
 * What tells `task` apart from the project's other tasks of its title, in a move's read-back and
 * sentence (L4i-left-20): its pull request when each of them has its own ("#17"), else its age
 * ("the older one", "the first one"); never its state, which the move itself changes. The same
 * words pick it again (`sameTitlePickers`). Null when no other task has its title.
 */
async function apartWords(ctx: CommandContext, task: TaskRow): Promise<string | null> {
  const same = (await ctx.store.task.forProject(task.project_id)).filter(
    (t) => sameTitle(t.title) === sameTitle(task.title),
  );
  if (same.length < 2) return null;
  const byAge = oldestFirst(same);
  const i = byAge.findIndex((t) => t.id === task.id);
  if (i < 0) return null;
  const prs = byAge.map(prNumberOf);
  if (prs.every((n) => n !== null) && new Set(prs).size === prs.length) return `#${prs[i]}`;
  return `the ${ageTag(i, byAge.length).word} one`;
}

/** The task with the words that tell it apart, for `moveAsk` and `moveSentence`. */
async function namedForMove(ctx: CommandContext, task: TaskRow): Promise<TaskRow & MovedTask> {
  return { ...task, apart: await apartWords(ctx, task) };
}

/**
 * A move as one question for the chat's read-back (design §3.9, §5 "Move dialog": 'Pause
 * "Create notes/todo.md"? No session runs it until you press Resume.'), with the button's
 * one-line consequence (design §3.5).
 */
export function moveAsk(
  task: MovedTask,
  from: TaskStatus,
  to: TaskStatus,
  stuck = 0,
  /** Whether a run or review of the task goes on now (`CommandPorts.liveWork`); see there. */
  live?: boolean,
  /**
   * What Cancel does to its work (`cancelWorkFor`: a paused task's work set aside); absent:
   * worded from the status, the pull request and `live`.
   */
  work?: CancelWorkKind | null,
  /** The finished tasks that build on it (`builtOn`), for a Redo. */
  on: readonly string[] = [],
): string {
  const t = movedName(task);
  if (to === "cancelled") {
    // As the row's Cancel dialog (L-10, `cancelWorkLine`) and the line after Yes
    // (`personMove`): what Yes does to a task whose run is going (C-38), whose review goes on
    // here (L-7), or that paused with its work in progress (budget-resume); a task left in
    // review with no review running is only dropped. One line, as the dialog's (W6-7: at most
    // 100 characters after "Drops it.").
    const kind =
      work !== undefined
        ? work
        : cancelWorkKind({
            running: RUNNING.includes(from),
            liveReview: from === "in_review" && live === true,
            paused: false,
            pullRequest: !!task.pr_url,
          });
    const parts = [
      "Drops it.",
      // L3-github-10: a pull request that stays open is named, with what to do about it.
      kind ? cancelWorkLine(kind, prNumberOfUrl(task.pr_url)) : null,
      stuck ? `${stuck === 1 ? "1 task" : `${stuck} tasks`} waiting on it will be stuck.` : null,
    ];
    return `Cancel ${t}? ${parts.filter(Boolean).join(" ")}`;
  }
  if (to === "needs_human")
    return RUNNING.includes(from)
      ? `Stop ${t}? Its run stops now and it is paused; the session goes on with the rest.`
      : `Pause ${t}? No session runs it until you press Resume.`;
  if (to === "ready" && from === "draft") return `Make ${t} ready?`;
  if (to === "ready" && from === "failed") return `Try ${t} again? It is ready again.`;
  if (to === "ready" && from === "cancelled") return `Reopen ${t}? It is ready again.`;
  if (to === "ready" && from === "done") return redoAsk(t, on);
  if (to === "ready") return `Resume ${t}? It is ready again.`;
  return `Mark ${t} ${statusWords(to)}?`;
}

/** What Undo of such a cancel says when the same files changed since (L-6). */
export const UNDO_CONFLICT_WORDS =
  "What it changed could not be put back: the same files changed since. Its next run does the work again.";

/** What a person's move did, in one line (design §5): the task by name, no raw state. */
export function moveSentence(
  task: MovedTask,
  from: TaskStatus,
  to: TaskStatus,
  extra: {
    withdrawn?: number;
    /** The end that says where the note goes, and whose it is (`noteGoes`). */
    noted?: string | null;
    stuck?: readonly string[];
    redo?: boolean;
    /** W15-04: the redo answered the task's merge card, so the next run starts from main. */
    fromMain?: boolean;
    /**
     * What happened to the work of a cancelled task (phase C, live walk 2 C1; budget-resume): a
     * run or review stopped and its changes removed (Undo restores them), its pull request kept,
     * or a paused task's work set aside.
     */
    work?: CancelWorkKind;
    /** A task's work, or some of it, stays in the project's folder: why ('"Y" built on it'). */
    kept?: string | null;
    /** Some of it was set aside all the same. */
    partly?: boolean;
  } = {},
): string {
  const t = movedName(task);
  let s: string;
  if (to === "cancelled" && extra.work)
    s = `Cancelled ${t}: ${cancelledWorkWords(extra.work, extra.kept, prNumberOfUrl(task.pr_url), extra.partly)}`;
  else if (to === "cancelled") s = `Cancelled ${t}.`;
  else if (to === "needs_human")
    s = RUNNING.includes(from)
      ? `Stopped ${t}: its run ended and it is paused until you press Resume.`
      : `Paused ${t}: no session runs it until you press Resume.`;
  else if (to === "ready" && from === "draft") s = `${t} is ready.`;
  else if (to === "ready" && from === "failed") s = `${t} is ready to try again.`;
  else if (to === "ready" && from === "cancelled") s = `Reopened ${t}: it is ready again.`;
  else if (to === "ready" && (from === "done" || extra.redo))
    s = `Reopened ${t} to redo it${extra.fromMain ? " from main" : ""}.`;
  else if (to === "ready") s = `${t} is ready again.`;
  else s = `${t} is ${statusWords(to)} now.`;
  if (extra.withdrawn)
    s += ` Its ${extra.withdrawn === 1 ? "card" : `${extra.withdrawn} cards`} in the Inbox ${
      extra.withdrawn === 1 ? "was" : "were"
    } withdrawn.`;
  if (extra.stuck?.length)
    s += ` ${namesList(extra.stuck)} ${extra.stuck.length === 1 ? "waits" : "wait"} on it and ${
      extra.stuck.length === 1 ? "is" : "are"
    } stuck now.`;
  if (extra.noted) s += extra.noted;
  return s;
}

/**
 * A person's move of a task (`task.transition`, `task.pause`, `task.resume`, `task.reopen`):
 * the move, the cards it closes, the note it queues, and the change log's before and after.
 * `reopen` takes a cancelled or done task back to ready (the graph keeps those final).
 */
async function personMove(
  ctx: CommandContext,
  task: TaskRow,
  to: TaskStatus,
  opts: {
    reason: string;
    note?: string | undefined;
    reopen?: boolean;
    withoutAnswers?: boolean;
    /** Recorded as the person's own move even when the chat's agent carries it out (a pause). */
    asPerson?: boolean;
    /** W15-04: a done task's Redo answers its open merge cards as their own Redo does. */
    redoMergeCards?: boolean;
  },
) {
  const from = task.status;
  const actor = opts.asPerson ? { humanId: ctx.humanId, agentId: null } : actorOf(ctx);
  const moved = opts.reopen
    ? await ctx.store.task.reopen(task.id, task.version, "ready", opts.reason, actor)
    : await ctx.store.task.transition(task.id, task.version, to, opts.reason, actor);
  const withdrawn =
    WAITS_ON_CARDS.includes(from) || to === "cancelled" ? await withdrawCards(ctx, task.id) : [];
  if (to === "cancelled") withdrawn.push(...(await withdrawSuggestions(ctx, task)));
  // W15-04: recorded with the move's other cards, so its Undo opens them again (fix-up).
  const redone =
    opts.redoMergeCards && from === "done"
      ? await redoMergeCards(ctx, task.id)
      : { ids: [], marks: {} };
  withdrawn.push(...redone.ids);
  // Moved on without the answers its cards asked for: the specialist is told so (design §4.6).
  const withoutAnswersNoteId =
    opts.withoutAnswers ||
    (from === "needs_human" && withdrawn.length > 0 && moved.status === "ready")
      ? await queueNote(ctx, task, WITHOUT_ANSWERS_NOTE)
      : null;
  const noteId = await queueNote(ctx, task, opts.note);
  // A task that is running stops now (U-039), and one being reviewed too (a cancelled task is
  // never reviewed, phase C); the session goes on with the rest.
  const stopped =
    RUNNING.includes(from) || from === "in_review"
      ? await ctx.ports.stopTask?.(task.id, `${statusWords(to)} by you`)
      : undefined;
  const stuck = to === "cancelled" ? (await waitingOn(ctx, task)).map((t) => t.title) : [];
  // What happens to the work of a cancelled task. A run or review the cancel stopped: the
  // session's runner takes what it changed out of the folder once it stops (phase C), a pull
  // request already opened stays open. Said only when a live run or review was stopped: a task in review that
  // no session reviews has nothing taken out. A task that does not run (a paused one,
  // budget-resume): its work in progress is set aside now, Undo and Reopen bring it back.
  let work: CancelWorkKind | undefined;
  let kept: string | null = null;
  let setAside = false;
  if (to === "cancelled") {
    if (stopped === true)
      work =
        cancelWorkKind({
          running: RUNNING.includes(from),
          liveReview: from === "in_review",
          paused: false,
          pullRequest: !!task.pr_url,
        }) ?? undefined;
    else if (ctx.ports.setAsideWork) {
      const aside = await ctx.ports.setAsideWork(task.id).catch(() => null);
      if (aside && (aside.files.length > 0 || aside.kept)) {
        work = "paused";
        kept = aside.kept;
        setAside = aside.files.length > 0;
      }
    }
  }
  return {
    // The row as it was, so the undo puts it back whole: its reason and who set the status
    // (an agent's pause reads "Needs your answer" or "Paused", a person's "Paused by you"), and
    // the retry count a Try again raises.
    before: {
      task_id: task.id,
      status: from,
      title: task.title,
      reason: task.reason,
      author_human: task.author_human,
      author_agent: task.author_agent,
      attempt: task.attempt,
    },
    after: {
      task_id: task.id,
      status: moved.status,
      title: task.title,
      ...(noteId ? { note_id: noteId } : {}),
      ...(withoutAnswersNoteId ? { without_answers_note_id: withoutAnswersNoteId } : {}),
      ...(withdrawn.length ? { withdrawn_requests: withdrawn } : {}),
      ...(redone.ids.length ? { redone_cards: redone.marks } : {}),
      ...(setAside ? { set_aside: true } : {}),
    },
    // L4i-left-20: the line after Yes says which of two same-titled tasks moved.
    sentence: moveSentence(await namedForMove(ctx, task), from, moved.status, {
      withdrawn: withdrawn.length,
      noted: noteId ? noteGoes(ctx, opts.note, to === "cancelled") : null,
      stuck,
      redo: from === "done",
      fromMain: redone.ids.length > 0,
      ...(work ? { work, kept, partly: setAside } : {}),
    }),
    projectId: task.project_id,
    reversible: true,
  };
}

/**
 * Why the undo of a move cannot be done now (U-061): the task moved on since (a session took
 * it, someone moved it again), or it is gone. Null when it can.
 */
async function moveUndoBlocked(before: JsonValue, after: JsonValue, ctx: CommandContext) {
  const b = asObject(before);
  const a = asObject(after);
  if (typeof a.task_id !== "string" || typeof b.status !== "string") {
    return "this change does not name the task it moved";
  }
  const task = await ctx.store.task.get(a.task_id);
  if (!task) {
    return `${typeof a.title === "string" ? `the task ${quote(a.title)}` : "the task"} no longer exists`;
  }
  if (task.status !== a.status) {
    return `the task ${quote(task.title)} is ${statusWords(task.status)} now; undo would not put it back where it was`;
  }
  // Back to done (the undo of a Redo) is a close: refused while the critic still asks for
  // changes, said in words here rather than as the store's refusal.
  if (b.status === "done" && (await ctx.store.finding.openFor(task.id)).length > 0) {
    return `the critic still asks for changes to ${quote(task.title)}, so it cannot be done again`;
  }
  return null;
}

/** The cards a move withdrew (`after.withdrawn_requests`). */
function withdrawnIds(after: JsonValue): string[] {
  const ids = asObject(after).withdrawn_requests;
  return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === "string") : [];
}

/**
 * The undo of a person's move: the task as it was (its status, its reason and who set it, the
 * retry count), the Inbox cards the move withdrew open again, the note taken back. Before
 * these were recorded (an older change) the undo writes its own reason and author.
 */
async function undoMove(before: JsonValue, after: JsonValue, ctx: CommandContext) {
  const b = asObject(before);
  const a = asObject(after);
  if (typeof a.task_id !== "string" || typeof b.status !== "string") {
    throw new ForerunnerError("validation", "this change does not name the task it moved");
  }
  const task = await ctx.store.task.mustGet(a.task_id);
  // The reason and author come back with the status they explain; a running or reviewed task
  // comes back as ready, which its old reason ("claimed by …") does not describe.
  const recorded =
    typeof b.reason === "string" && !["claimed", "in_progress", "in_review"].includes(b.status);
  const id = (v: JsonValue | undefined) => (typeof v === "string" ? v : null);
  await ctx.store.task.restoreStatus(
    task.id,
    task.version,
    b.status as TaskStatus,
    recorded ? String(b.reason) : "undo",
    recorded ? { humanId: id(b.author_human), agentId: id(b.author_agent) } : actorOf(ctx),
    typeof b.attempt === "number" ? { attempt: b.attempt } : {},
  );
  // W15-04 fix-up: a merge card the Redo answered comes back without the Redo's mark.
  const redone = asObject(asObject(after).redone_cards ?? {});
  for (const requestId of withdrawnIds(after)) {
    let card = await ctx.store.humanRequest.get(requestId);
    if (card?.status !== "withdrawn") continue;
    if (requestId in redone)
      card = await ctx.store.humanRequest.patch(card.id, {
        change_card: notRedoneMergeCard(card.change_card, redone[requestId]) as JsonObject,
      });
    await ctx.store.humanRequest.reopenWithdrawn(card.id, card.version);
  }
  await dismissNotes(ctx, after);
  // The cancel of a task that ran took what it changed out of the folder (phase C), and the
  // cancel of a paused task its work in progress (budget-resume): the undo puts it back, on top
  // of the folder as it is now (a paused task's as work in progress again, which its next run
  // continues from).
  const ran = RUNNING.includes(b.status as TaskStatus) || b.status === "in_review";
  if (a.status === "cancelled" && (ran || a.set_aside === true) && ctx.ports.bringBackWork) {
    const back = await ctx.ports.bringBackWork(task.id);
    if (back === "restored")
      return ran ? "What it changed is back in the folder." : "Its work so far is back.";
    if (back === "conflict") return UNDO_CONFLICT_WORDS;
    if (typeof back === "object") return back.said;
  }
  return undefined;
}

/** How the task reads again after an undo, for its sentence ("needs your answer again"). */
function againWords(status: TaskStatus, cards: number): string {
  if (status === "needs_human" && cards > 0) return "needs your answer again";
  if (status === "failed") return "is marked failed again";
  return `is ${statusWords(status)} again`;
}

function undoMoveSentence(before: JsonValue, after: JsonValue): string {
  const b = asObject(before);
  const a = asObject(after);
  const title = typeof a.title === "string" ? `the task ${quote(a.title)}` : "the task";
  const previous = String(b.status) as TaskStatus;
  const cards = withdrawnIds(after).length;
  const cardsBack =
    cards === 0
      ? ""
      : cards === 1
        ? "its card is back in the Inbox"
        : `its ${cards} cards are back in the Inbox`;
  if (a.status === "cancelled") {
    const to = reopenTarget(previous);
    // C-30: the undo starts no session (before: "... and a session picks it up").
    if (to !== previous) return `Undone: reopened ${title}; it is ready again.`;
    return `Undone: reopened ${title}; it ${againWords(to, cards)}${cardsBack ? ` and ${cardsBack}` : ""}.`;
  }
  const back: TaskStatus = ["claimed", "in_progress", "in_review"].includes(previous)
    ? "ready"
    : previous;
  return `Undone: ${title} ${againWords(back, cards)}${cardsBack ? `; ${cardsBack}` : ""}.`;
}

// --- task.create -----------------------------------------------------------------------------

const filesParam = z.array(z.string().max(1000)).max(200);
/** The files as stored: cleaned (`expectedFiles`), null when none is named. */
const filesOf = (files: readonly string[] | undefined): string[] | null =>
  files?.length ? expectedFiles(files) : null;

const createParams = z.object({
  title: z.string().min(3).max(200),
  outcome: z.string().default(""),
  acceptance_criteria: z.array(z.string()).default([]),
  /**
   * Low, medium or high (U-041), medium when not said, as the New task dialog; an old number
   * is read as its level. Stored as the level's number (higher runs first).
   */
  priority: TaskPrioritySchema.default(DEFAULT_TASK_PRIORITY),
  /** Left out, the project's default applies: tier 0 in small-project mode, else 1 (B.6). */
  risk_tier: z.number().int().min(0).max(3).optional(),
  /**
   * Ready unless a draft is asked for (design §3.9: "add a task (ready)"): a draft is planned
   * by no session, so a task made by chat or the app would wait silently.
   */
  status: z.enum(["draft", "ready"]).default("ready"),
  /** The tasks it waits for: ids or titles of tasks of the same project. */
  depends_on: z.array(z.string()).default([]),
  /**
   * The files and folders it will change, as paths in the project (ADR 0136): given when known,
   * it may run at the same time as a task that changes others.
   */
  files: filesParam.optional(),
  /** Its own budget in micro-USD; 0: none (each run stops at its specialist's limit). */
  budget_usd_micro: budgetUsdParam.default(0),
  /** Who does it: a specialist, `person` (the person, by Inbox questions), or the agent's choice. */
  specialist: z.string().trim().min(1).max(80).nullable().optional(),
  milestone_id: z.string().optional(),
  project: z.string().optional(),
  /**
   * d1109-selftasks-run (ADR 0119): the tasks (ids or titles of this project) that wait for the
   * new one: a step added before them ("Added "Check the links" before "Publish"."). Each of them
   * must be a draft or ready; the new task may not also wait for one of them.
   */
  before: z.array(z.string()).default([]),
  /** The id of the task whose work this one takes out by hand (`TaskTakeOut`; never the model's). */
  takes_out: z.string().optional(),
  /** The agent's one-sentence why, kept with the change (ADR 0119); never shown as an id. */
  why: z.string().trim().max(300).optional(),
});
export type TaskCreateParams = z.infer<typeof createParams>;

/**
 * l4-selftasks-carried (L4-other-1 D-6; ADR 0109 decision 1 covers New task, Edit and chat): a
 * task for a specialist that writes no file is read back, and told, with the line New task and
 * Edit show ("The reviewer writes no file, so review.md is not written: ..."), naming a file the
 * task's words ask for. Empty for every other specialist, or without the port.
 */
function noFileClause(
  ctx: CommandContext,
  specialist: string | null | undefined,
  words: readonly string[],
): string {
  if (!specialist || specialist === PERSON_SPECIALIST) return "";
  if (ctx.ports.modelSettings?.writesNoFile?.(specialist) !== true) return "";
  return ` ${writesNoFileLine(specialist, fileTheWordsWrite(words))}`;
}

/**
 * l4-selftasks-carried (L4-other-1 D-6): the line for an edit that gives a task to a specialist
 * that writes no file, or changes such a task's words; empty for any other edit (a priority).
 */
function editNoFile(
  ctx: CommandContext,
  patch: { specialist?: string | null; outcome?: string; acceptance_criteria?: string[] },
  task: Pick<TaskRow, "specialist" | "outcome" | "acceptance_criteria">,
): string {
  if (
    patch.specialist === undefined &&
    patch.outcome === undefined &&
    patch.acceptance_criteria === undefined
  )
    return "";
  return noFileClause(ctx, patch.specialist !== undefined ? patch.specialist : task.specialist, [
    patch.outcome ?? task.outcome,
    ...(patch.acceptance_criteria ?? task.acceptance_criteria ?? []),
  ]);
}

function createSentence(
  p: TaskCreateParams,
  projectName: string,
  before?: readonly string[],
): string {
  // d1109-selftasks-run: a step added before other tasks says where it goes.
  if (before?.length) return `Added ${quote(p.title)} before ${namesList(before)}.`;
  const parts: string[] = [];
  if (p.priority !== DEFAULT_TASK_PRIORITY) parts.push(`${p.priority} priority`);
  if (p.specialist === PERSON_SPECIALIST) parts.push("it asks you in the Inbox");
  else if (p.specialist) parts.push(`for the ${p.specialist}`);
  return `Added ${quote(p.title)} to ${projectName}${draftWords(p)}${parts.length ? `, ${parts.join(", ")}` : ""}.`;
}

/**
 * w8-l4-leftovers-chat (W8b-left-11): what the model wrote for a new task that the person did
 * not say, read back with it, so the person's Yes covers the words it adds ("Added by you"):
 * the outcome (' It is to: "…".') and the criteria (' Done when: "…"; "…".', up to three, then
 * "and N more"), each cut at a whole sentence. Empty when the person said them all, and outside
 * chat and voice (nothing is read back there).
 */
function modelsWordsClause(
  params: Pick<TaskCreateParams, "outcome" | "acceptance_criteria">,
  ctx: CommandContext,
): string {
  if (ctx.source !== "chat" && ctx.source !== "voice") return "";
  const theirs = (t: string) => t.trim().length > 0 && !notesPersons(ctx, t);
  const said = (t: string) => {
    const s = wholeSentences(t.replace(/\s+/g, " ").trim(), 160);
    return `"${s}"`;
  };
  const end = (t: string) => (/[.!?]"$/.test(t) ? "" : ".");
  let out = "";
  if (theirs(params.outcome)) {
    const s = said(params.outcome);
    out += ` It is to: ${s}${end(s)}`;
  }
  const criteria = params.acceptance_criteria.filter(theirs);
  if (criteria.length) {
    const shown = criteria.slice(0, 3).map(said);
    const more = criteria.length > 3 ? `; and ${criteria.length - 3} more` : "";
    const last = more || (shown.at(-1) ?? "");
    out += ` Done when: ${shown.join("; ")}${more}${more ? "." : end(last)}`;
  }
  return out;
}

/** `text` cut at the last whole sentence within `max` characters, else at a word with "…". */
function wholeSentences(text: string, max: number): string {
  if (text.length <= max) return text;
  const head = text.slice(0, max);
  const stop = Math.max(head.lastIndexOf(". "), head.lastIndexOf("! "), head.lastIndexOf("? "));
  if (stop > 0) return head.slice(0, stop + 1);
  const space = head.lastIndexOf(" ");
  return `${head.slice(0, space > 0 ? space : max - 1).trimEnd()}…`;
}

/** A draft's words in task.create's sentence and read-back; empty for a ready task. */
const draftWords = (p: Pick<TaskCreateParams, "status">): string =>
  p.status === "draft" ? " as a draft (no session picks it up)" : "";

/** Dependencies named by id or by title, as ids of the project's tasks (unknown ones kept). */
async function resolveDependencies(
  ctx: CommandContext,
  projectId: string,
  named: readonly string[],
): Promise<string[]> {
  if (!named.length) return [];
  const tasks = await ctx.store.task.forProject(projectId, {}, { limit: 10_000 });
  return named.map((n) => {
    const id = n.trim();
    if (tasks.some((t) => t.id === id)) return id;
    const needle = id.toLowerCase();
    const matches = tasks.filter((t) => t.title.toLowerCase().includes(needle));
    return matches.length === 1 ? (matches[0] as TaskRow).id : id;
  });
}

export const taskCreate: CommandDef<TaskCreateParams> = {
  name: "task.create",
  description:
    "Add a task to a project, ready unless a draft is asked for (it joins the running session if it fits, else waits for the person's next Start): title, outcome, acceptance criteria, priority (low, medium or high; medium when not said), the tasks it waits for (titles), its review level (1 light review, the default; 2 full review: needs Docker; 3 full review and the person's sign-off) and who does it (a specialist, or 'person' for a question only the person can answer), and the files it will change when you know them (it can then run at the same time as a task that changes others).",
  params: createParams,
  risk: "low",
  scope: "project",
  reversible: true,
  undoStrategy: "cancel the created task",
  async plan(params, ctx) {
    const { project, usedActive } = await resolveProject(ctx, params.project);
    const count = await ctx.store.task.count({ project_id: project.id });
    const beforeTitles = (await stepBefore(ctx, project, params)).map((t) => t.title);
    const noFile = noFileClause(ctx, params.specialist, [
      params.outcome,
      ...params.acceptance_criteria,
    ]);
    return buildCard({
      command: "task.create",
      what: `the tasks of ${project.name}`,
      oldValue: `${count} task${count === 1 ? "" : "s"}`,
      newValue: `+ ${quote(params.title)}`,
      scope: "project",
      risk: "low",
      sentence: `${createSentence(params, project.name, beforeTitles)}${noFile}`,
      // The one-line read-back when it waits for a yes (d1109-chat-guard: after a record;
      // w8-together, L4i-left-4: a task the model worded). fixup-w8-together: a draft says so,
      // as its sentence does, so the yes promises no work that no session picks up (the O.8
      // hand-over of real work as a draft, closeout-conversation.test.ts).
      ask: `${
        beforeTitles.length
          ? `Add ${quote(params.title)} before ${namesList(beforeTitles)}?`
          : `Add ${quote(params.title)} to ${project.name}${draftWords(params)}?`
      }${modelsWordsClause(params, ctx)}${noFile}`,
      reversible: true,
      projectId: project.id,
      projectName: project.name,
      usesActiveProject: usedActive,
    });
  },
  async run(params, ctx) {
    const { project } = await resolveProject(ctx, params.project);
    // U-040: a dependency that is no task of the project (a typo) or a cancelled one would
    // keep the task from ever running; it is refused with the names, nothing is written.
    const dependsOn = await ctx.store.task.checkDependencies(
      project.id,
      null,
      await resolveDependencies(ctx, project.id, params.depends_on),
    );
    // d1109-selftasks-run: the tasks it comes before, checked before anything is written.
    const comesBefore = await stepBefore(ctx, project, params, dependsOn);
    const task = await ctx.store.task.insert({
      project_id: project.id,
      milestone_id: params.milestone_id ?? null,
      title: params.title,
      outcome: params.outcome,
      acceptance_criteria: params.acceptance_criteria,
      // C-2: a deploy or a migration is stored at the full review at least (`riskTierFor`).
      risk_tier: riskTierFor(params.specialist, params.risk_tier ?? defaultRiskTier(project)),
      status: params.status,
      priority: PRIORITY_VALUES[params.priority],
      depends_on: dependsOn,
      files: filesOf(params.files),
      budget_usd_micro: params.budget_usd_micro,
      specialist: params.specialist ?? null,
      // Who made it, on the row (spec B.5): the person, or which agent through which channel.
      reason:
        ctx.actor.kind === "human"
          ? "Added by you"
          : // d1109-selftasks-chat (SC-12): who made it, in words; never an id or the channel.
            agentReason("Added", params.why),
      ...authorOf(ctx),
    });
    const takesOut = params.takes_out ? await ctx.store.task.get(params.takes_out) : undefined;
    if (takesOut?.project_id === project.id)
      await ctx.store.task.setTakenOutBy(takesOut.id, task.id);
    // Each task it comes before waits for it too (what it waited for before is kept for Undo).
    const waitedBefore: JsonObject[] = [];
    for (const next of comesBefore) {
      await ctx.store.task.setDependencies(
        next.id,
        next.version,
        [...next.depends_on, task.id],
        `waits for ${quote(task.title)}, added before it`,
        actorOf(ctx),
      );
      waitedBefore.push({ task_id: next.id, title: next.title, depends_on: next.depends_on });
    }
    const created: CommandOutcome = {
      before: { task_id: null, project_id: project.id },
      after: {
        task_id: task.id,
        project_id: project.id,
        status: task.status,
        title: task.title,
        ...(waitedBefore.length ? { before_tasks: waitedBefore } : {}),
      },
      // l4-selftasks-carried (L4-other-1 D-6): a task made at once says the line too (the
      // done sentence is this one, not the card's).
      sentence: `${createSentence(
        params,
        project.name,
        comesBefore.map((t) => t.title),
        // D10: said in chat it is made at once, so what the model wrote of it is told here.
      )}${modelsWordsClause(params, ctx)}${noFileClause(ctx, params.specialist, [params.outcome, ...params.acceptance_criteria])}`,
      projectId: project.id,
    };
    // S-9: a task made ready (Make this a task too, ADR 0093) is prepared and its line says so.
    return task.status === "ready" ? withNextLine(ctx, created, task) : created;
  },
  // U-061: the undo cancels the task, which only works while it can still be cancelled.
  async undoBlocked(params, _before, after, ctx) {
    const task = await createdTask(after, ctx);
    if (!task) return `the task ${quote(params.title)} no longer exists`;
    if (task.status === "cancelled") return `the task ${quote(task.title)} is already cancelled`;
    if (!canTransition(TASK_TRANSITIONS, task.status, "cancelled")) {
      return `the task ${quote(task.title)} is ${task.status}; a ${task.status} task cannot be cancelled, so its creation cannot be undone`;
    }
    return null;
  },
  undoSentence: (params, _before, after) => {
    // d1109-selftasks-run: the step's Undo also says the tasks after it wait as before.
    const next = beforeTasksOf(after).map((t) => t.title);
    return next.length
      ? `Undone: cancelled ${quote(params.title)}; ${namesList(next)} ${next.length === 1 ? "waits" : "wait"} for what ${next.length === 1 ? "it" : "they"} waited for before.`
      : `Undone: cancelled the task ${quote(params.title)} you created.`;
  },
  async undo(params, _before, after, ctx) {
    const task = await createdTask(after, ctx);
    if (!task || !canTransition(TASK_TRANSITIONS, task.status, "cancelled")) {
      // Never "Undone" when nothing changed (U-061); `undoBlocked` says why in words first.
      throw new ForerunnerError(
        "validation",
        `the task ${quote(params.title)} cannot be cancelled any more, so its creation cannot be undone`,
      );
    }
    // d1109-selftasks-run: the tasks it came before stop waiting for it first (a cancelled task
    // is no dependency), keeping whatever else they wait for now.
    for (const next of beforeTasksOf(after)) {
      const row = await ctx.store.task.get(next.task_id);
      if (!row?.depends_on.includes(task.id)) continue;
      await ctx.store.task.setDependencies(
        row.id,
        row.version,
        row.depends_on.filter((d) => d !== task.id),
        "undo of a step added before it",
        actorOf(ctx),
      );
    }
    await ctx.store.task.transition(
      task.id,
      task.version,
      "cancelled",
      "undo of task.create",
      actorOf(ctx),
    );
  },
};

async function createdTask(after: JsonValue, ctx: CommandContext): Promise<TaskRow | undefined> {
  const a = asObject(after);
  return typeof a.task_id === "string" ? ctx.store.task.get(a.task_id) : undefined;
}

/** The tasks a created step came before (`after.before_tasks`), as recorded. */
function beforeTasksOf(after: JsonValue): { task_id: string; title: string }[] {
  const list = asObject(after).before_tasks;
  if (!Array.isArray(list)) return [];
  return list
    .map((x) => asObject(x))
    .filter((x) => typeof x.task_id === "string")
    .map((x) => ({
      task_id: String(x.task_id),
      title: typeof x.title === "string" ? x.title : "",
    }));
}

/** The tasks a project's task waits for, directly or through others (the cycle check). */
async function waitsOnAll(
  ctx: CommandContext,
  projectId: string,
  start: readonly string[],
): Promise<Set<string>> {
  const all = await ctx.store.task.forProject(projectId, {}, { limit: 10_000 });
  const depsOf = new Map(all.map((t) => [t.id, t.depends_on]));
  const seen = new Set<string>();
  const stack = [...start];
  while (stack.length) {
    const id = stack.pop() as string;
    if (seen.has(id)) continue;
    seen.add(id);
    stack.push(...(depsOf.get(id) ?? []));
  }
  return seen;
}

/**
 * d1109-selftasks-run (ADR 0119): the tasks a new step comes before (`task.create`'s `before`),
 * each a draft or ready task of the project; refused in words when one is not, or when the new
 * task would also wait for one of them (a cycle). `dependsOn`: what the new task waits for.
 */
async function stepBefore(
  ctx: CommandContext,
  project: { id: string; name: string },
  params: Pick<TaskCreateParams, "before" | "title" | "depends_on">,
  dependsOn?: readonly string[],
): Promise<TaskRow[]> {
  if (!params.before.length) return [];
  const out: TaskRow[] = [];
  for (const named of params.before) {
    const next = await findTask({ task: named, project: project.id }, ctx);
    if (next.project_id !== project.id)
      throw new ForerunnerError(
        "validation",
        `${quote(next.title)} is not a task of ${project.name}. Nothing was added.`,
        { details: { reason: "other_project" } },
      );
    // A failed task, or one the person paused, waits for the new step when it is tried again.
    if (!["draft", "ready", "failed", "needs_human"].includes(next.status))
      throw new ForerunnerError(
        "validation",
        `${quote(next.title)} is ${statusWords(next.status)}, so nothing is added before it.`,
        { details: { taskId: next.id, status: next.status, reason: "not_offered" } },
      );
    if (!out.some((t) => t.id === next.id)) out.push(next);
  }
  const waits = await waitsOnAll(
    ctx,
    project.id,
    dependsOn ?? (await resolveDependencies(ctx, project.id, params.depends_on)),
  );
  const looped = out.find((t) => waits.has(t.id));
  if (looped)
    throw new ForerunnerError(
      "validation",
      `${quote(params.title)} cannot both wait for ${quote(looped.title)} and come before it. Nothing was added.`,
      { details: { reason: "cycle" } },
    );
  return out;
}

// --- task.transition -------------------------------------------------------------------------

const transitionParams = z
  .object({
    ...taskRef,
    to: z.enum(TASK_STATUSES),
    reason: z.string().default(""),
    note: noteParam,
    /**
     * d1109-selftasks-run (ADR 0119): with `to: cancelled`, the task (id or title of this project)
     * this one is the same as: a duplicate dropped. Only a task that never ran is dropped so (low
     * risk); the tasks that waited for it wait for that task instead.
     */
    duplicate_of: z.string().trim().min(1).max(200).optional(),
  })
  .refine((p) => p.duplicate_of === undefined || p.to === "cancelled", {
    message: "duplicate_of drops a task: it goes with to: cancelled",
  });
export type TaskTransitionParams = z.infer<typeof transitionParams>;

/** Whether a task has never run: a draft or ready task with no try and no run (ADR 0119). */
async function neverRan(ctx: CommandContext, task: TaskRow): Promise<boolean> {
  if (task.status !== "draft" && task.status !== "ready") return false;
  if (task.attempt > 0) return false;
  const runs = await ctx.store.run.list({ task_id: task.id } as never, { limit: 1 });
  return runs.length === 0;
}

/**
 * d1109-selftasks-run (ADR 0119): the task a duplicate is dropped for, checked in words: the
 * dropped task never ran, the named one is another task of the same project that is not
 * cancelled.
 */
async function duplicateOf(ctx: CommandContext, task: TaskRow, named: string): Promise<TaskRow> {
  const project = await ctx.store.project.mustGet(task.project_id);
  if (!(await neverRan(ctx, task)))
    throw new ForerunnerError(
      "validation",
      `${quote(task.title)} has run, so it is not dropped as a duplicate.`,
      { details: { taskId: task.id, reason: "ran" } },
    );
  const same = await findTask({ task: named, project: project.id }, ctx);
  const notDropped = `so ${quote(task.title)} is not dropped as the same.`;
  if (same.project_id !== project.id)
    throw new ForerunnerError(
      "validation",
      `${quote(same.title)} is not a task of ${project.name}, ${notDropped}`,
      { details: { reason: "other_project" } },
    );
  if (same.id === task.id)
    throw new ForerunnerError("validation", `A task is not the same as itself; nothing changed.`, {
      details: { reason: "self" },
    });
  if (same.status === "cancelled")
    throw new ForerunnerError("validation", `${quote(same.title)} is cancelled, ${notDropped}`, {
      details: { reason: "cancelled" },
    });
  return same;
}

/** The sentence of a dropped duplicate (ADR 0119). */
export function droppedSentence(title: string, same: string): string {
  return `Dropped ${quote(title)}: same as ${quote(same)}.`;
}

/**
 * d1109-selftasks-chat (SC-12, ADR 0119): a change the project's agent made says so where it is
 * stored ("Added by the agent: nothing checks the links"); before, "created by agent <id> via
 * session" put an id and a channel in the row's reason.
 */
function agentReason(verb: string, why: string | undefined): string {
  const said = why
    ?.trim()
    .replace(/\s+/g, " ")
    .replace(/[.\s]+$/, "");
  if (!said) return `${verb} by the agent`;
  // "Nothing checks …" reads "nothing checks …" after the colon; "README is missing", "CSS …"
  // and "I …" keep their capitals.
  const lower = /^[A-Z][a-z]/.test(said) ? `${said.charAt(0).toLowerCase()}${said.slice(1)}` : said;
  return `${verb} by the agent: ${lower}`;
}

/** A move the agent made, in words (never an id or the channel). */
function movedByAgent(from: TaskStatus, to: TaskStatus): string {
  if (to === "needs_human")
    return RUNNING.includes(from) ? "Stopped by the agent" : "Paused by the agent";
  if (to === "cancelled") return "Cancelled by the agent";
  if (to === "ready" && from === "draft") return "Made ready by the agent";
  if (to === "ready") return "Made ready again by the agent";
  return `Marked ${statusWords(to)} by the agent`;
}

/** The reason a person's move leaves on the row when none was given. */
function movedByYou(from: TaskStatus, to: TaskStatus): string {
  if (to === "needs_human") return RUNNING.includes(from) ? "Stopped by you" : "Paused by you";
  if (to === "cancelled") return "Cancelled by you";
  if (to === "ready" && from === "failed") return "Try again: asked by you";
  if (to === "ready" && from === "draft") return "Made ready by you";
  if (to === "ready") return "Resumed by you";
  return `Marked ${statusWords(to)} by you`;
}

/**
 * Every move can be undone (design §3.5): the undo restores the status the task had. Kept for
 * the callers that asked; it is true for every move from a status other than the target.
 */
export function transitionUndoable(from: TaskStatus, to: TaskStatus): boolean {
  return from !== to;
}

export const taskTransition: CommandDef<TaskTransitionParams> = {
  name: "task.transition",
  subjects: taskSubjects,
  description:
    "Move a task along its workflow: ready (make ready, try again; it joins the running session if it fits, else waits for the person's next Start), needs_human (pause), cancelled; agents also use in_progress, in_review, done and failed. Prefer task.pause, task.resume and task.reopen for those moves.",
  params: transitionParams,
  async risk(params, ctx) {
    // d1109-selftasks-run: a duplicate that never ran is dropped at low risk (its Undo brings it
    // back as it was); any other cancel or close is medium, as before.
    if (params.duplicate_of) {
      const task = await findTask(params, ctx).catch(() => null);
      return task && (await neverRan(ctx, task)) ? "low" : "medium";
    }
    return params.to === "cancelled" || params.to === "done" ? "medium" : "low";
  },
  maxRisk: "medium",
  askFromChatWhen: (params) => params.to === "cancelled" || params.to === "done",
  scope: "project",
  reversible: true,
  undoStrategy: "put the task back to the status it had",
  async redirect(params, ctx) {
    // A duplicate dropped is no card's answer: it names the task it is the same as.
    if (params.duplicate_of) return null;
    const option = cardOptionFor(params.to);
    // l4-selftasks-carried (L4-selftasks-120): a note the chat's model wrote no longer keeps the
    // move off the card. l4-chat-final (L4h-left-1): the person's own note goes with the card's
    // answer when its option takes one (Try again), else it keeps the move, so their words are
    // kept either way (`moveAsCardAnswer`).
    return option
      ? moveAsCardAnswer(ctx, params, option, (t) =>
          canTransition(TASK_TRANSITIONS, t.status, params.to),
        )
      : null;
  },
  async plan(params, ctx) {
    const task = await findTask(params, ctx);
    assertMove(task, params.to);
    const project = await ctx.store.project.mustGet(task.project_id);
    if (params.duplicate_of) {
      const same = await duplicateOf(ctx, task, params.duplicate_of);
      return buildCard({
        command: "task.transition",
        what: `the task ${quote(task.title)}`,
        oldValue: statusWords(task.status),
        newValue: statusWords("cancelled"),
        scope: "project",
        risk: "low",
        sentence: droppedSentence(task.title, same.title),
        reversible: true,
        projectId: project.id,
        projectName: project.name,
        usesActiveProject: !params.project && !(await ctx.store.task.get(params.task)),
        ask: `Drop ${quote(task.title)} as the same as ${quote(same.title)}?`,
      });
    }
    return buildCard({
      command: "task.transition",
      what: `the task ${quote(task.title)}`,
      oldValue: statusWords(task.status),
      newValue: statusWords(params.to),
      scope: "project",
      risk: params.to === "cancelled" || params.to === "done" ? "medium" : "low",
      sentence: moveSentence(await namedForMove(ctx, task), task.status, params.to),
      reversible: transitionUndoable(task.status, params.to),
      projectId: project.id,
      projectName: project.name,
      usesActiveProject: !params.project && !(await ctx.store.task.get(params.task)),
      // l4-starts-carried (L4g-left-2): a move to ready reads back what happens next, as Resume
      // and Reopen do (S-9); before, chat's "make it ready" read back no line at all.
      ask: await withPreview(
        ctx,
        moveAsk(
          await namedForMove(ctx, task),
          task.status,
          params.to,
          params.to === "cancelled" ? (await waitingOn(ctx, task)).length : 0,
          ctx.ports.liveWork?.(task.id),
          params.to === "cancelled"
            ? await cancelWorkFor(ctx, task, ctx.ports.liveWork?.(task.id))
            : undefined,
          await builtOn(ctx, task),
        ),
        task,
        params.to,
      ),
    });
  },
  async run(params, ctx) {
    const task = await findTask(params, ctx);
    // The task may have moved on between the read-back and the yes (C-38).
    assertMove(task, params.to);
    if (params.duplicate_of) return dropDuplicate(ctx, task, params);
    const moved = await personMove(ctx, task, params.to, {
      // l4-chat-final (L4h-left-6): the chat model's own reason or note never stands as the reason.
      reason:
        givenReason(ctx, params.reason, params.note) ??
        (ctx.actor.kind === "human"
          ? movedByYou(task.status, params.to)
          : movedByAgent(task.status, params.to)),
      note: params.note,
    });
    return params.to === "ready" ? withNextLine(ctx, moved, task) : moved;
  },
  undoBlocked: (_params, before, after, ctx) => moveUndoBlocked(before, after, ctx),
  undoSentence: (_params, before, after) => undoMoveSentence(before, after),
  async undo(_params, before, after, ctx) {
    const said = await undoMove(before, after, ctx);
    // d1109-selftasks-run: the tasks that waited for a dropped duplicate wait for it again (it is
    // back first: a cancelled task is no dependency).
    await restoreRepointed(ctx, after);
    return said;
  },
};

/**
 * d1109-selftasks-run (ADR 0119): drop a duplicate that never ran. It is cancelled with the
 * reason that names the task it is the same as, and every task that waited for it waits for that
 * task instead (what each waited for before is kept for Undo).
 */
async function dropDuplicate(
  ctx: CommandContext,
  task: TaskRow,
  params: TaskTransitionParams,
): Promise<CommandOutcome> {
  const same = await duplicateOf(ctx, task, params.duplicate_of as string);
  const waiting = (await waitingOn(ctx, task)).filter((t) => t.id !== same.id);
  // A task that waits for the dropped one and that the kept one waits for would close a cycle.
  const keptWaits = await waitsOnAll(ctx, task.project_id, [same.id]);
  const looped = waiting.find((t) => keptWaits.has(t.id));
  if (looped)
    throw new ForerunnerError(
      "validation",
      `${quote(looped.title)} waits for ${quote(task.title)} and ${quote(same.title)} waits for it, so ${quote(task.title)} is not dropped as the same.`,
      { details: { reason: "cycle" } },
    );
  const by = ctx.actor.kind === "agent" ? "the agent" : "you";
  const moved = await personMove(ctx, task, "cancelled", {
    reason: `Dropped by ${by}: same as ${quote(same.title)}`,
    note: params.note,
  });
  const repointed: JsonObject[] = [];
  for (const w of waiting) {
    const row = await ctx.store.task.get(w.id);
    if (!row?.depends_on.includes(task.id)) continue;
    const next = [...new Set(row.depends_on.map((d) => (d === task.id ? same.id : d)))];
    await ctx.store.task.setDependencies(
      row.id,
      row.version,
      next,
      `waits for ${quote(same.title)}: ${quote(task.title)} was the same`,
      actorOf(ctx),
    );
    repointed.push({ task_id: row.id, depends_on: row.depends_on });
  }
  return {
    ...moved,
    after: {
      ...asObject(moved.after),
      duplicate_of: same.id,
      ...(repointed.length ? { repointed } : {}),
    },
    sentence: droppedSentence(task.title, same.title),
  };
}

/** The undo's half of `dropDuplicate`: what each waiting task waited for before. */
async function restoreRepointed(ctx: CommandContext, after: JsonValue): Promise<void> {
  const list = asObject(after).repointed;
  if (!Array.isArray(list)) return;
  for (const item of list) {
    const r = asObject(item);
    if (typeof r.task_id !== "string" || !Array.isArray(r.depends_on)) continue;
    const row = await ctx.store.task.get(r.task_id);
    if (!row) continue;
    await ctx.store.task.setDependencies(
      row.id,
      row.version,
      r.depends_on.filter((d): d is string => typeof d === "string"),
      "undo of a dropped duplicate",
      actorOf(ctx),
    );
  }
}

// --- task.pause, task.resume -----------------------------------------------------------------

const pauseParams = z.object({ ...taskRef, note: noteParam });
export type TaskPauseParams = z.infer<typeof pauseParams>;

export const taskPause: CommandDef<TaskPauseParams> = {
  name: "task.pause",
  subjects: taskSubjects,
  description:
    "Pause a task: no session runs it until the person resumes it. A running task's run stops now (Stop); the session goes on with the other tasks.",
  params: pauseParams,
  risk: "low",
  scope: "project",
  reversible: true,
  undoStrategy: "put the task back to ready",
  async plan(params, ctx) {
    const task = await findTask(params, ctx);
    assertCan(task, "needs_human", "paused");
    return moveCard(ctx, "task.pause", task, "needs_human", params);
  },
  async run(params, ctx) {
    const task = await findTask(params, ctx);
    assertCan(task, "needs_human", "paused");
    return personMove(ctx, task, "needs_human", {
      reason: RUNNING.includes(task.status) ? "Stopped by you" : "Paused by you",
      note: params.note,
      asPerson: true,
    });
  },
  undoBlocked: (_params, before, after, ctx) => moveUndoBlocked(before, after, ctx),
  undoSentence: (_params, before, after) => undoMoveSentence(before, after),
  undo: (_params, before, after, ctx) => undoMove(before, after, ctx),
};

const resumeParams = z.object({
  ...taskRef,
  note: noteParam,
  /** The task waits for answers (an Inbox card): go ahead without them (design §3.8). */
  without_answers: z.boolean().default(false),
});
export type TaskResumeParams = z.infer<typeof resumeParams>;

export const taskResume: CommandDef<TaskResumeParams> = {
  name: "task.resume",
  subjects: taskSubjects,
  description:
    "Resume a paused task, or let a task that waits for the person's answers go ahead without them: it is ready again and joins the running session if it fits, else waits for the person's next Start. Its open Inbox cards are withdrawn.",
  params: resumeParams,
  risk: "low",
  scope: "project",
  reversible: true,
  undoStrategy: "pause the task again",
  async redirect(params, ctx) {
    // l4-selftasks-carried (L4-selftasks-120): a note the chat's model wrote does not keep the
    // resume off the card. l4-chat-final (L4h-left-1): the person's own note goes with an option
    // that takes one, else it keeps the resume (`moveAsCardAnswer`).
    return moveAsCardAnswer(
      ctx,
      params,
      params.without_answers ? "Go ahead without" : "Try again",
      // The resume's own checks (`plan`): only a task that waits for the person, and one someone
      // else can do when it goes ahead without the answers.
      (t) =>
        t.status === "needs_human" &&
        !(params.without_answers && t.specialist === PERSON_SPECIALIST),
    );
  },
  async plan(params, ctx) {
    const task = await findTask(params, ctx);
    assertFrom(task, ["needs_human"], "paused or waiting for your answers");
    assertSomeoneElse(task, params.without_answers);
    return moveCard(ctx, "task.resume", task, "ready", params);
  },
  async run(params, ctx) {
    const task = await findTask(params, ctx);
    assertFrom(task, ["needs_human"], "paused or waiting for your answers");
    assertSomeoneElse(task, params.without_answers);
    const moved = await personMove(ctx, task, "ready", {
      reason: params.without_answers
        ? "Go ahead without the answers: asked by you"
        : "Resumed by you",
      note: params.note,
      withoutAnswers: params.without_answers,
    });
    return withNextLine(ctx, moved, task);
  },
  undoBlocked: (_params, before, after, ctx) => moveUndoBlocked(before, after, ctx),
  undoSentence: (_params, before, after) => undoMoveSentence(before, after),
  undo: (_params, before, after, ctx) => undoMove(before, after, ctx),
};

// --- task.reopen -----------------------------------------------------------------------------

/**
 * Redo of a done task whose work is being taken out (its take-out pull request is open) is
 * refused in words (R-pin, leftovers7-merge): the redo's new pull request would queue the merge
 * record that keeps the take-out, which would then be neither listed nor settled. Once the
 * take-out is merged or closed, Redo is offered again. The same while it is being put back, and
 * while a task takes it out by hand.
 */
async function assertNotTakingOut(task: TaskRow, ctx: CommandContext): Promise<void> {
  if (task.status !== "done") return;
  const record = await ctx.store.mergeRecord.forTask(task.id).catch(() => undefined);
  if (record?.take_out_state === "open" && record.take_out_pr_number)
    throw new ForerunnerError(
      "validation",
      redoWhileTakingOutSentence(task.title, record.take_out_pr_number),
      { details: { taskId: task.id, takeOut: record.take_out_pr_number, reason: "taking_out" } },
    );
  if (record?.put_back_pr_number)
    throw new ForerunnerError(
      "validation",
      redoWhilePuttingBackSentence(task.title, record.put_back_pr_number),
      { details: { taskId: task.id, putBack: record.put_back_pr_number, reason: "taking_out" } },
    );
  const byHand = task.taken_out_by ? await ctx.store.task.get(task.taken_out_by) : undefined;
  if (byHand && byHand.status !== "done" && byHand.status !== "cancelled")
    throw new ForerunnerError(
      "validation",
      `${quote(task.title)} is being taken out by the task ${quote(byHand.title)}: cancel that one first, then redo it.`,
      { details: { taskId: task.id, byHand: byHand.id, reason: "taking_out" } },
    );
}

const reopenParams = z.object({ ...taskRef, note: noteParam });
export type TaskReopenParams = z.infer<typeof reopenParams>;

export const taskReopen: CommandDef<TaskReopenParams> = {
  name: "task.reopen",
  subjects: taskSubjects,
  description:
    "Reopen a cancelled task (Reopen), redo a done task (Redo), or try a failed task again (Try again): it is ready again and joins the running session if it fits, else waits for the person's next Start; the person's note says what to fix and goes into its brief.",
  params: reopenParams,
  risk: "low",
  // Redo of finished work asks; bringing back a cancelled or a failed task does not (D10).
  askFromChatWhen: async (params, ctx) => (await findTask(params, ctx)).status === "done",
  scope: "project",
  reversible: true,
  undoStrategy: "put the task back to cancelled or done",
  async redirect(params, ctx) {
    // Said of a failed task ("do it again"), it is its Try again, and its card's when one is open.
    const task = await findTask(params, ctx).catch(() => null);
    if (task?.status !== "failed") return null;
    const again = { ...params, to: "ready" as const, reason: "" };
    return (
      (await taskTransition.redirect?.(again, ctx)) ?? { name: "task.transition", params: again }
    );
  },
  async plan(params, ctx) {
    const task = await findTask(params, ctx);
    assertFrom(task, ["cancelled", "done"], "cancelled or done");
    await assertNotTakingOut(task, ctx);
    return moveCard(ctx, "task.reopen", task, "ready", params);
  },
  async run(params, ctx) {
    const task = await findTask(params, ctx);
    assertFrom(task, ["cancelled", "done"], "cancelled or done");
    await assertNotTakingOut(task, ctx);
    // W15-04: a done task's open merge card (a conflict notice, a rebuild's card) is answered
    // as its own Redo answers it, in the same transaction as the reopen: closed "redone", and
    // the next run does the task again from main. Before (live check 2, F3), the card stayed
    // open beside the run's own rebase-conflict card, and outlived the task's next accept. No
    // session starts here (the Tasks-row owner question stays open). The move's line says the
    // card closed and the redo is from main, and its Undo opens the card again (fix-up).
    const moved = await ctx.store.transaction(async (tx) => {
      const back = await personMove({ ...ctx, store: tx }, task, "ready", {
        // l4-chat-final (L4h-left-6): a note the chat model made up is no part of the reason.
        reason:
          task.status === "done"
            ? `Redo asked by you${givenReason(ctx, params.note) ? `: ${givenReason(ctx, params.note)}` : ""}`
            : "Reopened by you",
        note: params.note,
        reopen: true,
        redoMergeCards: true,
      });
      // w8i-redo-minor-a (W8h-od3-redowindow): a Redo does the work again: a result kept for a
      // review-only pass and left on a done task's run (an app that ended between the verdict
      // and its drop) is dropped, or the next session reviewed the old work again instead.
      if (task.status === "done") await dropKeptForRedo(tx, task.id);
      return back;
    });
    // fixup-w8h-github-work-rest (W8f-left-2): the Redo of a done task is the person's wish to
    // have it done here: recorded, so no merged pull request for the same work holds it again,
    // whatever reason follows (the critic sends it back, Stop now, Try again, an Edit).
    if (task.status === "done") ctx.ports.redone?.(task);
    // budget-resume: what its cancel set aside comes back with it (the Inbox card's Cancel task
    // has no Undo: Reopen is the way back), its work in progress continued by its next run.
    if (task.status === "cancelled" && ctx.ports.bringBackWork) {
      const back = await ctx.ports.bringBackWork(task.id).catch(() => "missing" as const);
      if (back === "restored") moved.sentence += " Its work so far is back.";
      if (back === "conflict") moved.sentence += ` ${UNDO_CONFLICT_WORDS}`;
      if (typeof back === "object") moved.sentence += ` ${back.said}`;
    }
    return withNextLine(ctx, moved, task);
  },
  undoBlocked: (_params, before, after, ctx) => moveUndoBlocked(before, after, ctx),
  undoSentence: (_params, before, after) => {
    const b = asObject(before);
    const a = asObject(after);
    const title = typeof a.title === "string" ? `the task ${quote(a.title)}` : "the task";
    // W15-04 fix-up: the merge card its Redo closed is open again.
    const cards = withdrawnIds(after).length;
    const back =
      cards === 0
        ? ""
        : cards === 1
          ? "; its card is back in the Inbox"
          : `; its ${cards} cards are back in the Inbox`;
    return `Undone: ${title} is ${statusWords(String(b.status) as TaskStatus)} again${back}.`;
  },
  undo: (_params, before, after, ctx) => undoMove(before, after, ctx),
};

// --- task.mark_done --------------------------------------------------------------------------

const markDoneParams = z.object({ ...taskRef });
export type TaskMarkDoneParams = z.infer<typeof markDoneParams>;

/**
 * fixup-w8h-github-work-rest (W8f-left-2, review blocking 2; design §3.5: every action has one
 * Undo right after it, and the person's own clicks are in Changes): the Tasks row's Mark done of
 * a ready task whose same work another Forerunner's pull request did and is merged
 * (`ports.doneElsewhere`, the runner's rule over the status board's last good read; refused for
 * any other task). It closes along the workflow's own edges in one transaction (nothing observes
 * the steps between) with the reason that names that pull request, so the row reads "Done in
 * bob's merged pull request #7". No session, no run, no cost. Logged with its Undo, which puts
 * the task back to ready as it was: still left to the person, so no Start runs it. Not a chat
 * tool: only the row's button, where that hold is shown, offers it.
 */
export const taskMarkDone: CommandDef<TaskMarkDoneParams> = {
  name: "task.mark_done",
  subjects: taskSubjects,
  description:
    "Mark done a ready task whose same work another Forerunner's pull request did and is merged on GitHub: it closes as done and nothing runs. Only the Tasks row's Mark done offers it.",
  params: markDoneParams,
  risk: "low",
  chatTool: false,
  scope: "project",
  reversible: true,
  undoStrategy: "put the task back to ready, still left to the person",
  // The card in words (names, never the ids of the request: before, the generic card's value
  // was the raw parameters).
  async plan(params, ctx) {
    const task = await findTask(params, ctx);
    const where = task.status === "ready" ? await ctx.ports.doneElsewhere?.(task.id) : null;
    const project = await ctx.store.project.mustGet(task.project_id);
    return buildCard({
      command: "task.mark_done",
      what: `the task ${quote(task.title)}`,
      oldValue: statusWords(task.status),
      newValue: statusWords("done"),
      scope: "project",
      risk: "low",
      sentence: where?.sentence ?? `Mark ${quote(task.title)} done.`,
      reversible: true,
      projectId: project.id,
      projectName: project.name,
      ask: `Mark ${quote(task.title)} done?`,
    });
  },
  async run(params, ctx) {
    const task = await findTask(params, ctx);
    const where = task.status === "ready" ? await ctx.ports.doneElsewhere?.(task.id) : null;
    if (!where)
      throw new ForerunnerError(
        "validation",
        `${quote(task.title)} is not done in a merged pull request now: Mark done is not offered for it.`,
        { details: { taskId: task.id, reason: "not_offered" } },
      );
    // The claim's steps are an agent's (the store refuses them to a person alone); the person's
    // name is on the close.
    const actor = { humanId: ctx.humanId, agentId: ctx.agentId };
    await ctx.store.transaction(async (tx) => {
      let current = await tx.task.mustGet(task.id);
      for (const to of ["claimed", "in_progress", "in_review", "done"] as const)
        current = await tx.task.transition(current.id, current.version, to, where.reason, actor);
    });
    return {
      // The row as it was, so the undo puts it back whole (`undoMove`).
      before: {
        task_id: task.id,
        status: task.status,
        title: task.title,
        reason: task.reason,
        author_human: task.author_human,
        author_agent: task.author_agent,
        attempt: task.attempt,
      },
      // The Undo's line is kept with the change, so it reads the same after a restart.
      after: { task_id: task.id, status: "done", title: task.title, undone: where.undone },
      sentence: where.sentence,
      projectId: task.project_id,
      reversible: true,
    };
  },
  undoBlocked: (_params, before, after, ctx) => moveUndoBlocked(before, after, ctx),
  undoSentence: (_params, _before, after) => {
    const a = asObject(after);
    if (typeof a.undone === "string" && a.undone) return a.undone;
    return `Undone: ${typeof a.title === "string" ? quote(a.title) : "the task"} is open again.`;
  },
  undo: (_params, before, after, ctx) => undoMove(before, after, ctx),
};

/**
 * A move the task's status no longer allows, in words (phase C leftover C-38: before, "task:
 * illegal transition done -> cancelled", which the chat said as "Not done: task: illegal
 * transition ..."): a task already where the move would take it, or finished, says so and that
 * nothing changed; any other says what it is now.
 */
function assertMove(task: TaskRow, to: TaskStatus): void {
  if (canTransition(TASK_TRANSITIONS, task.status, to)) return;
  const now = statusWords(task.status);
  const settled = task.status === to || task.status === "done" || task.status === "cancelled";
  throw new ForerunnerError(
    "validation",
    settled
      ? `${quote(task.title)} is already ${now}; nothing changed.`
      : `${quote(task.title)} is ${now} now, so it cannot be ${statusWords(to)}; nothing changed.`,
    {
      details: {
        taskId: task.id,
        status: task.status,
        reason: "not_offered",
        allowed: [...TASK_TRANSITIONS[task.status]],
      },
    },
  );
}

function assertCan(task: TaskRow, to: TaskStatus, word: string): void {
  if (!canTransition(TASK_TRANSITIONS, task.status, to)) {
    throw new ForerunnerError(
      "validation",
      `${quote(task.title)} is ${statusWords(task.status)}; a ${statusWords(task.status)} task cannot be ${word}.`,
      { details: { taskId: task.id, status: task.status, reason: "not_offered" } },
    );
  }
}

/**
 * A task only the person can do (`specialist: person`) has nobody to go ahead without its
 * answers: the next session would ask the same questions again.
 */
function assertSomeoneElse(task: TaskRow, withoutAnswers: boolean): void {
  if (withoutAnswers && task.specialist === PERSON_SPECIALIST) {
    throw new ForerunnerError(
      "validation",
      `${quote(task.title)} is a task only you can do: answer its card in the Inbox, or cancel it.`,
      { details: { taskId: task.id, status: task.status, reason: "not_offered" } },
    );
  }
}

function assertFrom(task: TaskRow, from: readonly TaskStatus[], words: string): void {
  if (!from.includes(task.status)) {
    throw new ForerunnerError(
      "validation",
      `${quote(task.title)} is ${statusWords(task.status)}, not ${words}.`,
      { details: { taskId: task.id, status: task.status, reason: "not_offered" } },
    );
  }
}

async function moveCard(
  ctx: CommandContext,
  command: string,
  task: TaskRow,
  to: TaskStatus,
  params: { project?: string | undefined; task: string; note?: string | undefined },
) {
  const project = await ctx.store.project.mustGet(task.project_id);
  // L4i-left-20: which of two same-titled tasks, in the read-back and the sentence.
  const named = await namedForMove(ctx, task);
  return buildCard({
    command,
    what: `the task ${quote(task.title)}`,
    oldValue: statusWords(task.status),
    newValue: statusWords(to),
    scope: "project",
    risk: "low",
    sentence: moveSentence(named, task.status, to, {
      noted: params.note?.trim() ? noteGoes(ctx, params.note, to === "cancelled") : null,
    }),
    reversible: true,
    projectId: project.id,
    projectName: project.name,
    usesActiveProject: !params.project && !(await ctx.store.task.get(params.task)),
    // L4-selftasks-120: a note the model made up is read back, so the yes covers it.
    ask: await withPreview(
      ctx,
      `${moveAsk(named, task.status, to, 0, undefined, undefined, await builtOn(ctx, task))}${noteClause(ctx, params.note)}`,
      task,
      to,
    ),
  });
}

/**
 * d1109-starts-engine (S-9, ADR 0118 amending 0102 point 2): a move that makes a task ready
 * prepares it (it joins the project's running session if it fits, else it waits for the
 * person's next Start) and its line says so, after the move's own sentence.
 */
async function withNextLine(
  ctx: CommandContext,
  outcome: CommandOutcome,
  task: Pick<TaskRow, "id" | "project_id">,
): Promise<CommandOutcome> {
  if (!ctx.ports.prepareWork) return outcome;
  const line = await ctx.ports
    .prepareWork({
      projectId: task.project_id,
      taskIds: [task.id],
      by: workBy(ctx),
    })
    .catch(() => null);
  return line ? { ...outcome, sentence: `${outcome.sentence} ${afterMove(line)}` } : outcome;
}

/**
 * The prepared line after a move's own sentence, which already says the task is ready: "It runs
 * at your next Start.", not "... is ready again. Ready: it runs at your next Start.".
 */
function afterMove(line: string): string {
  return line.replace(/^Ready: (\S)/, (_m, c: string) => c.toUpperCase());
}

/**
 * w8f-chat-tail (W8g-sm2-preview): whose the work is that a move makes ready. The person asked
 * for it in their own words in Chat (`onPersonsWords`, set in code by the conversation loop): it
 * is theirs, said before a Yes (`withPreview`) and done, at once or after one (`withNextLine`), so
 * the hands-off setting may start a session for it and the line says what holds it. Any other
 * move of the agent's stays the agent's. ADR 0129: such a move happens at once, and its line said
 * "It runs at your next Start." whatever the settings were, and started nothing. The change
 * itself stays the agent's act on Changes until a Yes (`CommandContext.onPersonsWords`).
 */
function workBy(ctx: CommandContext): "person" | "agent" {
  return ctx.actor.kind === "agent" && ctx.onPersonsWords !== true ? "agent" : "person";
}

/** The read-back of such a move with what would happen next, read-only (S-9). */
async function withPreview(
  ctx: CommandContext,
  ask: string,
  task: Pick<TaskRow, "id" | "project_id">,
  to: TaskStatus,
): Promise<string> {
  if (to !== "ready" || !ctx.ports.previewWork) return ask;
  const line = await ctx.ports
    .previewWork({
      projectId: task.project_id,
      by: workBy(ctx),
      // L4g-left-2: the running session reads the task's estimate, as its admit does.
      taskIds: [task.id],
    })
    .catch(() => null);
  return line ? `${ask} ${afterMove(line)}` : ask;
}

// --- task.update -----------------------------------------------------------------------------

const updateParams = z.object({
  ...taskRef,
  title: z.string().trim().min(3).max(200).optional(),
  outcome: z.string().trim().min(3).optional(),
  acceptance_criteria: z.array(z.string()).optional(),
  priority: TaskPrioritySchema.optional(),
  first: z
    .boolean()
    .optional()
    .describe("true: it runs before every other open task ('do this first', 'move it to the top')"),
  /** 1 light review (0 is reviewed as light too, ADR 0104), 2 full review (needs Docker), 3 full and your sign-off. */
  risk_tier: z.number().int().min(0).max(3).optional(),
  budget_usd_micro: budgetUsdParam.optional(),
  /** A specialist's name, `person`, or null for the agent's choice. */
  specialist: z.string().trim().min(1).max(80).nullable().optional(),
  note: noteParam,
});
export type TaskUpdateParams = z.infer<typeof updateParams>;

/** The fields Edit changes, as stored. */
const EDIT_FIELDS = [
  "title",
  "outcome",
  "acceptance_criteria",
  "priority",
  "risk_tier",
  "budget_usd_micro",
  "specialist",
] as const;
type EditField = (typeof EDIT_FIELDS)[number];
type EditPatch = Partial<Pick<TaskRow, EditField>>;

/** `front`: the priority that puts it before the project's other open tasks (`frontOf`). */
function editPatch(
  params: TaskUpdateParams,
  task: TaskRow,
  front: number | null = null,
): EditPatch {
  const patch: EditPatch = {};
  if (params.title !== undefined && params.title !== task.title) patch.title = params.title;
  if (params.outcome !== undefined && params.outcome !== task.outcome)
    patch.outcome = params.outcome;
  if (params.acceptance_criteria !== undefined) {
    const next = params.acceptance_criteria.map((c) => c.trim()).filter(Boolean);
    if (JSON.stringify(next) !== JSON.stringify(task.acceptance_criteria))
      patch.acceptance_criteria = next;
  }
  if (front !== null) patch.priority = front;
  else if (
    params.priority !== undefined &&
    PRIORITY_VALUES[params.priority] !== task.priority &&
    // One moved to the front is High already, and stays in front.
    !(params.priority === "high" && movedToFront(task.priority))
  )
    patch.priority = PRIORITY_VALUES[params.priority];
  if (params.risk_tier !== undefined && params.risk_tier !== task.risk_tier)
    patch.risk_tier = params.risk_tier;
  if (params.budget_usd_micro !== undefined && params.budget_usd_micro !== task.budget_usd_micro)
    patch.budget_usd_micro = params.budget_usd_micro;
  if (params.specialist !== undefined && (params.specialist ?? null) !== task.specialist)
    patch.specialist = params.specialist ?? null;
  // C-2: a task handed to a deploy or a migration, or one lowered below the full review while it
  // stays theirs, is stored at the full review at least (`riskTierFor`).
  const specialist = patch.specialist !== undefined ? patch.specialist : task.specialist;
  const tier = patch.risk_tier ?? task.risk_tier;
  const floored = riskTierFor(specialist, tier);
  if (floored !== tier) {
    if (floored === task.risk_tier) delete patch.risk_tier;
    else patch.risk_tier = floored;
  }
  return patch;
}

function fieldsOf(task: TaskRow, fields: readonly string[]): Record<string, JsonValue> {
  const out: Record<string, JsonValue> = {};
  for (const f of fields) out[f] = task[f as EditField] as JsonValue;
  return out;
}

/** U-105 (F6): the longest new outcome and new criterion an edit's words quote. */
const EDIT_OUTCOME_MAX = 120;
const EDIT_CRITERION_MAX = 100;
/** The criterion a change replaces, quoted shorter beside its new words. */
const EDIT_OLD_CRITERION_MAX = 60;
/** Words kept before the change when a quote starts where the words change (U-105, F6). */
const EDIT_CONTEXT_WORDS = 3;
/** A change that starts this far before the quote's end is shown from the words' start. */
const EDIT_SHOWN_AFTER = 30;
/** Words a cut quote does not end on ("…shown first and…"). */
const DANGLING_END = /\s+(?:and|or|but|the|a|an|to|of|with|in|on|for|by|at|from)$/i;

/**
 * Words a person wrote, as an edit's line quotes them (U-105, F6): whitespace folded, their own
 * double quotes single and their end mark dropped, so the sentence around them closes the quote.
 */
function saidText(text: string): string {
  return text
    .replace(/\s+/g, " ")
    .replace(/\s+([:;,.])/g, "$1")
    .trim()
    .replace(/"/g, "'")
    .replace(/[.;:,!]+$/, "");
}

/**
 * Said text `t` quoted from `from` (the start of a word): whole when it fits in `max`, else from
 * `from` with "…" in front when that is not its start, cut at a word with "…" when the rest does
 * not fit (as the task check's lines, `quoteOf`).
 */
function windowQuote(t: string, from: number, max: number): string {
  if (t.length <= max) return `"${t}"`;
  const lead = from > 0 ? "…" : "";
  const body = t.slice(from);
  if (lead.length + body.length <= max) return `"${lead}${body}"`;
  const room = max - lead.length - 1;
  const cut = body.slice(0, room);
  const space = cut.lastIndexOf(" ");
  const kept = (space > room / 2 ? cut.slice(0, space) : cut)
    .replace(DANGLING_END, "")
    .replace(/[\s.;:,]+$/, "");
  return `"${lead}${kept}…"`;
}

/** Words a person wrote, quoted from their start (`saidText`, `windowQuote`). */
function saidQuote(text: string, max: number): string {
  return windowQuote(saidText(text), 0, max);
}

/**
 * Where a quote of `after` starts so that it shows what changed from `before` (both said text;
 * U-105 review of F6): 0 when the first changed word shows within `limit` characters of the start,
 * else that word's start moved back `EDIT_CONTEXT_WORDS` words. The two share every character
 * before it, so it is a word's start in both. Before, a quote always started at the start and a
 * criterion of 200 characters with words added at its end read the same before and after.
 */
function changeFrom(before: string, after: string, limit: number): number {
  let i = 0;
  const n = Math.min(before.length, after.length);
  while (i < n && before[i] === after[i]) i++;
  let from = i > 0 ? after.lastIndexOf(" ", i - 1) + 1 : 0;
  if (from + EDIT_SHOWN_AFTER <= limit) return 0;
  for (let k = 0; k < EDIT_CONTEXT_WORDS && from > 1; k++)
    from = after.lastIndexOf(" ", from - 2) + 1;
  return from;
}

/** Up to two quoted criteria, then "and N more": the count is said, never every one. */
function criteriaList(items: readonly string[]): string {
  const said = items.slice(0, 2).map((c) => saidQuote(c, EDIT_CRITERION_MAX));
  if (items.length > 2) return `${said.join(", ")} and ${items.length - 2} more`;
  return said.join(" and ");
}

/**
 * One criterion changed in place, from and to (U-105, F6): each quoted from where the words
 * change when it is too long to quote whole ('the criterion "…not a style attribute" to "…not a
 * style attribute; 'All months' is shown first…"').
 */
function changedCriterionWords(was: string, now: string): string {
  const a = saidText(was);
  const b = saidText(now);
  const limits = [
    ...(a.length > EDIT_OLD_CRITERION_MAX ? [EDIT_OLD_CRITERION_MAX] : []),
    ...(b.length > EDIT_CRITERION_MAX ? [EDIT_CRITERION_MAX] : []),
  ];
  const from = limits.length ? changeFrom(a, b, Math.min(...limits)) : 0;
  return `the criterion ${windowQuote(a, from, EDIT_OLD_CRITERION_MAX)} to ${windowQuote(b, from, EDIT_CRITERION_MAX)}`;
}

/**
 * What an edit does to the criteria, in words (U-105, F6): each one added quoted, one changed in
 * place from and to, each one removed named, several counted, and a new order said as such.
 * Before, every change of the criteria read "the criteria", so the person said yes without
 * seeing what was added or dropped (the test showed it red: 'Change "Build the season page": the
 * criteria?').
 */
function criteriaWords(before: readonly string[], after: readonly string[]): string[] {
  const was = before.map((c) => c.trim()).filter(Boolean);
  const added = after.filter((c) => !was.includes(c));
  const removed = was.filter((c) => !after.includes(c));
  if (!added.length && !removed.length) return ["the order of the criteria"];
  if (added.length === 1 && removed.length === 1)
    return [changedCriterionWords(removed[0] ?? "", added[0] ?? "")];
  const parts: string[] = [];
  if (added.length === 1) parts.push(`a new criterion ${criteriaList(added)}`);
  else if (added.length > 1) parts.push(`${added.length} new criteria: ${criteriaList(added)}`);
  if (removed.length === 1) parts.push(`the criterion ${criteriaList(removed)} removed`);
  else if (removed.length > 1)
    parts.push(`${removed.length} criteria removed: ${criteriaList(removed)}`);
  return parts;
}

/**
 * The new outcome as an edit's line quotes it (U-105, F6): from where it differs from the old one
 * when it is too long to quote whole (review: a sentence added at the end of a 290-character
 * outcome read back as the old outcome's first 120 characters).
 */
function outcomeQuote(was: string, now: string): string {
  const b = saidText(now);
  const a = saidText(was);
  const from = a && b.length > EDIT_OUTCOME_MAX ? changeFrom(a, b, EDIT_OUTCOME_MAX) : 0;
  return windowQuote(b, from, EDIT_OUTCOME_MAX);
}

/**
 * The old outcome's words a change drops (U-105 join review): what lies between the words the
 * two share at their end and at their start, an end mark ignored ("day." is "day"), the shared
 * end matched first so a dropped sentence starts at its own first word. Empty when nothing goes,
 * or when every one of those words is still in the new outcome (words that only moved: 'shows
 * dates and the email' to 'shows the dates and email' named "dates and the" as removed).
 * The real run's model dropped the calendar links, the email and the leaders, and the line
 * quoted only the new words.
 */
function droppedWords(was: string, now: string): string {
  const a = saidText(was).split(" ").filter(Boolean);
  const b = saidText(now).split(" ").filter(Boolean);
  const bare = (w: string) => w.replace(/[.;:,!]+$/, "");
  const same = (x?: string, y?: string) =>
    x !== undefined && y !== undefined && bare(x) === bare(y);
  let end = 0;
  while (end < a.length && end < b.length && same(a[a.length - 1 - end], b[b.length - 1 - end]))
    end++;
  let start = 0;
  while (start < a.length - end && start < b.length - end && same(a[start], b[start])) start++;
  const gone = a.slice(start, a.length - end);
  const kept = new Set(b.map((w) => bare(w).toLowerCase()));
  if (gone.every((w) => kept.has(bare(w).toLowerCase()))) return "";
  return gone.join(" ").replace(/^[\s.;:,!]+|[\s.;:,!]+$/g, "");
}

/**
 * A new outcome in words (U-105, F6): to what, and what it drops, quoted as an old criterion is
 * (join review: 'what done looks like to "…for each club day", removing "It shows the contact
 * email, and leader first names only if…"').
 */
function outcomeWords(was: string, now: string): { words: string; drops: boolean } {
  const gone = droppedWords(was, now);
  const removing = gone ? `, removing ${windowQuote(gone, 0, EDIT_OLD_CRITERION_MAX)}` : "";
  return { words: `what done looks like to ${outcomeQuote(was, now)}${removing}`, drops: !!gone };
}

/**
 * What an edit changed, in words: "review level to Light review, priority to High"; a new
 * outcome and the criteria with their words (U-105, F6), from `task` as it was. Live (10 Dec
 * 2026) the read-back of a new outcome was only 'Change "Build kite/season.html with month
 * filter and Next club day line": what done looks like?', so the person said yes to words they
 * could not see. An outcome that drops words is said last, so what it removes reads as its own
 * and not as the words after it (join review).
 */
function editWords(
  patch: EditPatch,
  task: Pick<TaskRow, "acceptance_criteria" | "outcome">,
): string {
  const parts: string[] = [];
  if (patch.title !== undefined) parts.push(`the title to ${quote(patch.title)}`);
  const outcome =
    patch.outcome === undefined ? undefined : outcomeWords(task.outcome, patch.outcome);
  if (outcome && !outcome.drops) parts.push(outcome.words);
  if (patch.acceptance_criteria !== undefined)
    parts.push(...criteriaWords(task.acceptance_criteria, patch.acceptance_criteria));
  if (patch.priority !== undefined && !movedToFront(patch.priority))
    parts.push(`priority to ${PRIORITY_LABELS[priorityLevel(patch.priority)]}`);
  if (patch.risk_tier !== undefined)
    parts.push(`review level to ${reviewLevelWords(patch.risk_tier)}`);
  if (patch.budget_usd_micro !== undefined) {
    if (patch.budget_usd_micro <= 0) parts.push("no budget of its own");
    else parts.push(`budget to ${formatUsd(patch.budget_usd_micro)}`);
  }
  if (patch.specialist !== undefined) parts.push(`who does it to ${whoWords(patch.specialist)}`);
  if (outcome?.drops) parts.push(outcome.words);
  if (parts.length <= 1) return parts.join("");
  return `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`;
}

/**
 * The priority that puts the task before every other open task of its project; null when it is
 * not asked for, or when the task is already there.
 */
async function frontOf(params: TaskUpdateParams, task: TaskRow, ctx: CommandContext) {
  if (!params.first) return null;
  const others = (await ctx.store.task.forProject(task.project_id, {}, { limit: 10_000 })).filter(
    (t) => t.id !== task.id && !["done", "cancelled"].includes(t.status),
  );
  const front = frontPriority(others.map((t) => t.priority));
  return task.priority >= front ? null : front;
}

/** When a task moved to the front runs: what it still waits for, else what runs next. */
async function frontLine(task: TaskRow, ctx: CommandContext): Promise<string> {
  const deps = await Promise.all(task.depends_on.map((id) => ctx.store.task.get(id)));
  const undone = deps.filter((d) => d && d.status !== "done").map((d) => d?.title ?? "");
  if (undone.length)
    return `It still waits for ${namesList(undone)}: it runs first once ${undone.length === 1 ? "that is" : "they are"} done.`;
  if (task.specialist === PERSON_SPECIALIST) return "It is yours to do.";
  if (task.status !== "ready") return "";
  const working = (
    await ctx.store.session.list({ project_id: task.project_id, status: "running" }, { limit: 1 })
  ).length;
  return working
    ? "It runs next, when the task that runs now is done, if the session's budget has room for it."
    : "It runs first at your next Start.";
}

/** D10: an edit that raises the task's budget or lowers its review level is asked first in Chat. */
async function loosens(params: TaskUpdateParams, ctx: CommandContext): Promise<boolean> {
  const task = await findTask(params, ctx);
  const patch = editPatch(params, task);
  const { budget_usd_micro: budget, risk_tier: level } = patch;
  const had = task.budget_usd_micro;
  // 0 is no budget of its own: from a budget to none is a raise, from none to one is not.
  const raised = budget !== undefined && had > 0 && (budget <= 0 || budget > had);
  return raised || (level !== undefined && level < task.risk_tier);
}

const nothingToChange = (task: TaskRow, params: TaskUpdateParams) =>
  new ForerunnerError(
    "validation",
    params.first
      ? `${quote(task.title)} is already before every other open task.`
      : `Nothing to change on ${quote(task.title)}.`,
    { details: { taskId: task.id, reason: "unchanged" } },
  );

/** An edit in words: what is asked, what it is afterwards, and the sentence in Changes. */
async function changeWords(patch: EditPatch, task: TaskRow, ctx: CommandContext) {
  const title = quote(task.title);
  const fields = editWords(patch, task);
  if (!movedToFront(patch.priority ?? 0))
    return {
      value: fields || "unchanged",
      ask: `Change ${title}: ${fields || "nothing"}?`,
      done: `Changed ${title}: ${fields || "nothing"}.`,
    };
  const when = await frontLine({ ...task, ...patch }, ctx);
  return {
    value: `before every other open task${fields ? `, ${fields}` : ""}`,
    ask: `Move ${title} to the front${fields ? ` and change ${fields}` : ""}?`,
    done: `Moved ${title} to the front${fields ? ` and changed ${fields}` : ""}.${when ? ` ${when}` : ""}`,
  };
}

export const taskUpdate: CommandDef<TaskUpdateParams> = {
  name: "task.update",
  subjects: taskSubjects,
  description:
    "Edit a task that is not running, done or cancelled: its title, outcome, acceptance criteria, priority, its place at the front (first), review level (1 light review; 2 full review: needs Docker; 3 full review and sign-off), budget or specialist ('person' for the person).",
  params: updateParams,
  risk: "low",
  askFromChatWhen: loosens,
  scope: "project",
  reversible: true,
  undoStrategy: "put the fields back as they were",
  async plan(params, ctx) {
    const task = await findTask(params, ctx);
    const patch = editPatch(params, task, await frontOf(params, task, ctx));
    const words = await changeWords(patch, task, ctx);
    const project = await ctx.store.project.mustGet(task.project_id);
    // ADR 0129: an edit of nothing is refused before anything is asked, and one that carries only
    // words for the agent is that message (before: 'Change "Add the night mode": nothing?').
    if (Object.keys(patch).length === 0) {
      const text = params.note?.trim();
      if (!text) throw nothingToChange(task, params);
      return buildCard({
        command: "task.update",
        what: `the message to the agent on ${quote(task.title)}`,
        oldValue: "no message",
        newValue: text,
        scope: "project",
        risk: "low",
        sentence: messageSentence(task, text),
        reversible: true,
        projectId: project.id,
        projectName: project.name,
        usesActiveProject: !params.project && !(await ctx.store.task.get(params.task)),
        ask: `Tell the agent on ${quote(task.title)}: ${quote(text)}?`,
      });
    }
    // l4-selftasks-carried (L4-other-1 D-6): an edit that gives the task to a specialist that
    // writes no file, or changes such a task's words, says what New task and Edit say.
    const noFile = editNoFile(ctx, patch, task);
    return buildCard({
      command: "task.update",
      what: `the task ${quote(task.title)}`,
      oldValue: "as it is",
      newValue: words.value,
      scope: "project",
      risk: "low",
      sentence: words.done,
      reversible: true,
      projectId: project.id,
      projectName: project.name,
      usesActiveProject: !params.project && !(await ctx.store.task.get(params.task)),
      ask: `${words.ask}${noFile}${noteClause(ctx, params.note)}`,
    });
  },
  async run(params, ctx) {
    const task = await findTask(params, ctx);
    const patch = editPatch(params, task, await frontOf(params, task, ctx));
    const fields = Object.keys(patch);
    if (fields.length === 0 && !params.note?.trim()) throw nothingToChange(task, params);
    // S-8 (ADR 0118): edits apply before a task starts and never during its run (a change mid-run
    // would mix two briefs): the fields stay as they are, and the note it carries is a message to
    // the agent, which reads it at its next step. Before, the refusal dropped the note.
    if (fields.length > 0 && RUNNING.includes(task.status)) {
      const kept = await queueNote(ctx, task, params.note);
      throw new ForerunnerError(
        "validation",
        `${quote(task.title)} is running now: it is not changed mid-run${kept ? `; ${ownNote(ctx, params.note) ? "your" : "the"} note is sent to its agent, which reads it at its next step` : ""}.`,
        { details: { taskId: task.id, reason: "running", ...(kept ? { noteId: kept } : {}) } },
      );
    }
    const words = await changeWords(patch, task, ctx);
    // Before the write: a closed task refuses the message and keeps nothing.
    const told = fields.length ? null : messageSentence(task, params.note?.trim() ?? "");
    const updated = fields.length
      ? await ctx.store.task.edit(
          task.id,
          task.version,
          patch,
          // l4-chat-final (L4h-left-6): a note the chat model made up is never the reason.
          givenReason(ctx, params.note) ??
            (ctx.actor.kind === "agent"
              ? `Changed by the agent: ${words.value}`
              : `Changed by you: ${words.value}`),
          actorOf(ctx),
        )
      : task;
    const noteId = await queueNote(ctx, task, params.note);
    return {
      before: { task_id: task.id, title: task.title, fields: fieldsOf(task, fields) },
      after: {
        task_id: task.id,
        title: updated.title,
        fields: fieldsOf(updated, fields),
        ...(noteId ? { note_id: noteId } : {}),
      },
      sentence:
        told ??
        `${words.done}${editNoFile(ctx, patch, task)}${noteId ? noteGoes(ctx, params.note) : ""}`,
      projectId: task.project_id,
      reversible: true,
    };
  },
  async undoBlocked(_params, _before, after, ctx) {
    const a = asObject(after);
    if (typeof a.task_id !== "string") return "this change does not name the task it changed";
    const task = await ctx.store.task.get(a.task_id);
    if (!task) return "the task no longer exists";
    const now = fieldsOf(task, Object.keys(asObject(a.fields)));
    if (JSON.stringify(now) !== JSON.stringify(asObject(a.fields)))
      return `${quote(task.title)} was changed again since; undo would not put it back as it was`;
    // Only a message, and the agent has it: there is nothing left to put back.
    if (!Object.keys(asObject(a.fields)).length && typeof a.note_id === "string")
      return (await ctx.store.queue.get(a.note_id))?.read_at ? MESSAGE_READ : null;
    return null;
  },
  undoSentence(_params, before) {
    const b = asObject(before);
    return `Undone: ${typeof b.title === "string" ? quote(b.title) : "the task"} is as it was.`;
  },
  async undo(_params, before, after, ctx) {
    const a = asObject(after);
    const task = await ctx.store.task.mustGet(String(a.task_id));
    const fields = asObject(asObject(before).fields) as EditPatch;
    if (Object.keys(fields).length)
      await ctx.store.task.edit(task.id, task.version, fields, "undo", actorOf(ctx));
    await dismissNotes(ctx, after);
  },
};

// --- task.dependencies -----------------------------------------------------------------------

const dependenciesParams = z
  .object({
    ...taskRef,
    /** Every task it waits for (ids or titles); an empty list: it waits for nothing. */
    depends_on: z.array(z.string()).optional(),
    /**
     * Tasks (ids or titles) it should wait for besides what it waits for now ("make the FAQ
     * wait for the README", design §3.9); used when `depends_on` is not given.
     */
    add: z.array(z.string()).optional(),
    reason: z.string().default(""),
    note: noteParam,
  })
  .refine((p) => p.depends_on !== undefined || (p.add?.length ?? 0) > 0, {
    message: "name the tasks it waits for (depends_on) or the ones to add (add)",
  });
export type TaskDependenciesParams = z.infer<typeof dependenciesParams>;

async function titlesOf(ctx: CommandContext, ids: readonly string[]): Promise<string[]> {
  const out: string[] = [];
  for (const id of ids) out.push((await ctx.store.task.get(id))?.title ?? "a task that is gone");
  return out;
}

function dependenciesSentence(title: string, titles: readonly string[]): string {
  return titles.length
    ? `${quote(title)} now waits for ${namesList(titles)}.`
    : `${quote(title)} waits for no other task now.`;
}

/**
 * w8f-start-money (W8e-left-13; W8b-left-28's answer): with "Start a session by itself" on, the
 * runtime's preview of a ready task is the hands-off line ("A session started for it (this
 * project starts by itself when work is ready)."). A dependency change that does not make the
 * task newly runnable starts nothing (the setting starts a session only for work the person makes
 * ready, `prepareWork`), so its line promises no start and names what does start one.
 */
const HANDS_OFF_PREVIEW = /starts by itself/;
/**
 * w8g-start-money (W8f-left-28): plain and short; before, "at your next Start or in a session that
 * new work you make ready starts" (118 characters in the fallback line).
 */
const HANDS_OFF_WHEN = "at your next Start or when you make other work ready";

/**
 * When a task that still waits runs (l4-chat-depth, L4-chat-207; ADR 0118 point 3: a chat change
 * says what happens next): after the tasks it waits for that are not done, then when, read from
 * the prepared line (read-only). "It runs after it is done, at your next Start." when every task
 * named in the sentence before is undone; else the undone ones by name, at most 100 characters
 * (else "It runs after those tasks are done, ..."). With "Start a session by itself" on: "..., at
 * your next Start or when you make other work ready." (W8e-left-13, W8f-left-28).
 */
function afterDependenciesLine(
  preview: string | null,
  undone: readonly string[],
  named: readonly string[],
): string {
  const when = !preview
    ? "at your next Start"
    : /once you allow them again/.test(preview)
      ? "at your next Start once you allow sessions again"
      : /^Ready: it joins this session/.test(preview)
        ? "in this session if budget is left, else your next Start"
        : /^Ready: it joins your session when it goes on/.test(preview)
          ? "when your session goes on if it fits, else your next Start"
          : /quiet hours/.test(preview)
            ? "once your quiet hours are over"
            : HANDS_OFF_PREVIEW.test(preview)
              ? HANDS_OFF_WHEN
              : "at your next Start";
  const all = undone.length === named.length;
  const one = undone.length === 1;
  const who = all ? (one ? "it is" : "they are") : `${namesList(undone)} ${one ? "is" : "are"}`;
  const line = `It runs after ${who} done, ${when}.`;
  // W8f-left-28: every form of the fallback within 100 characters ("those tasks": the sentence
  // before names them); before, "It runs after the tasks it waits for are done, ..." ran to 118.
  return line.length <= 100 ? line : `It runs after those tasks are done, ${when}.`;
}

/**
 * w8i-words-nc (W8h-ct8-persontask, never cut): the same line for a task planned for the person
 * (`PERSON_SPECIALIST`): no session runs it (a running session files its Inbox card, "Waiting for
 * you: ..."), so the line says whose it is, not when it runs: "It is yours to do once it is done."
 * Before: "It runs after it is done, at your next Start.", a promise no Start keeps.
 */
function personAfterDependenciesLine(undone: readonly string[], named: readonly string[]): string {
  const all = undone.length === named.length;
  const one = undone.length === 1;
  const who = all ? (one ? "it is" : "they are") : `${namesList(undone)} ${one ? "is" : "are"}`;
  const line = `It is yours to do once ${who} done.`;
  return line.length <= 100 ? line : "It is yours to do once those tasks are done.";
}

/**
 * The line after a dependency change (L4-chat-207): a ready task whose every dependency is done
 * is prepared (it joins a running session if it fits, else it waits for the next Start), as any
 * move that makes a task ready; one that still waits says after what and when. Other statuses
 * (a draft, a paused or a done task) run on nothing a dependency says: no line.
 */
async function dependenciesNextLine(
  ctx: CommandContext,
  task: TaskRow,
  outcome: CommandOutcome,
  wasRunnable: boolean,
): Promise<CommandOutcome> {
  if (task.status !== "ready") return outcome;
  const deps = await Promise.all(task.depends_on.map((id) => ctx.store.task.get(id)));
  const undone = deps.filter((d) => d && d.status !== "done").map((d) => d?.title ?? "");
  if (!undone.length) {
    if (!wasRunnable) return withNextLine(ctx, outcome, task);
    const preview = ctx.ports.previewWork
      ? await ctx.ports
          .previewWork({
            projectId: task.project_id,
            by: ctx.actor.kind === "agent" ? "agent" : "person",
            taskIds: [task.id],
          })
          .catch(() => null)
      : null;
    if (!preview) return outcome;
    // W8e-left-13: it could run before, so nothing is prepared and the setting starts nothing.
    const line = HANDS_OFF_PREVIEW.test(preview)
      ? `It runs ${HANDS_OFF_WHEN}.`
      : afterMove(preview);
    return { ...outcome, sentence: `${outcome.sentence} ${line}` };
  }
  const named = deps.filter(Boolean).map((d) => d?.title ?? "");
  // W8h-ct8-persontask: a task planned for the person is theirs to do, never a session's run.
  if (task.specialist === PERSON_SPECIALIST)
    return {
      ...outcome,
      sentence: `${outcome.sentence} ${personAfterDependenciesLine(undone, named)}`,
    };
  // fixup-w8f-chat-tail: the "when" once what it waits for is done (`afterWaits`); read as it is
  // now, a task that waits previews no line (the Yes of a move prepares nothing for it).
  const preview = ctx.ports.previewWork
    ? await ctx.ports
        .previewWork({
          projectId: task.project_id,
          by: ctx.actor.kind === "agent" ? "agent" : "person",
          taskIds: [task.id],
          afterWaits: true,
        })
        .catch(() => null)
    : null;
  return {
    ...outcome,
    sentence: `${outcome.sentence} ${afterDependenciesLine(preview, undone, named)}`,
  };
}

/**
 * The read-back of a change to what a task waits for (design §3.9): 'Make "Write the FAQ" wait
 * for "Write the README"?', or with tasks added to some it waits for already, 'Make "X" also
 * wait for "Y"?' (only the new ones named).
 */
async function dependenciesAsk(
  ctx: CommandContext,
  task: TaskRow,
  params: Pick<TaskDependenciesParams, "depends_on" | "add">,
  titles: readonly string[],
): Promise<string> {
  if (!params.depends_on && task.depends_on.length && params.add?.length) {
    const added = (await resolveDependencies(ctx, task.project_id, params.add)).filter(
      (id) => !task.depends_on.includes(id),
    );
    if (added.length)
      return `Make ${quote(task.title)} also wait for ${namesList(await titlesOf(ctx, added))}?`;
  }
  return titles.length
    ? `Make ${quote(task.title)} wait for ${namesList(titles)}?`
    : `Let ${quote(task.title)} run without waiting for another task?`;
}

/** What the task should wait for: the whole list given, or what it waits for now plus `add`. */
async function wantedDependencies(
  ctx: CommandContext,
  task: TaskRow,
  params: Pick<TaskDependenciesParams, "depends_on" | "add">,
): Promise<string[]> {
  if (params.depends_on) return resolveDependencies(ctx, task.project_id, params.depends_on);
  const added = await resolveDependencies(ctx, task.project_id, params.add ?? []);
  return [...new Set([...task.depends_on, ...added])];
}

export const taskDependencies: CommandDef<TaskDependenciesParams> = {
  name: "task.dependencies",
  subjects: taskSubjects,
  description:
    "Change what a task waits for: the tasks (by title) that must be done before it runs (depends_on: the whole list; an empty list lets it run on its own), or add: tasks to wait for besides what it waits for now. Refused for a cancelled task, the task itself or a cycle.",
  params: dependenciesParams,
  risk: "low",
  scope: "project",
  reversible: true,
  undoStrategy: "put back what it waited for",
  async plan(params, ctx) {
    const task = await findTask(params, ctx);
    const ids = await ctx.store.task.checkDependencies(
      task.project_id,
      task.id,
      await wantedDependencies(ctx, task, params),
    );
    const project = await ctx.store.project.mustGet(task.project_id);
    const titles = await titlesOf(ctx, ids);
    return buildCard({
      command: "task.dependencies",
      what: `what ${quote(task.title)} waits for`,
      oldValue: namesList(await titlesOf(ctx, task.depends_on)) || "nothing",
      newValue: namesList(titles) || "nothing",
      scope: "project",
      risk: "low",
      sentence: dependenciesSentence(task.title, titles),
      reversible: true,
      projectId: project.id,
      projectName: project.name,
      usesActiveProject: !params.project && !(await ctx.store.task.get(params.task)),
      ask: `${await dependenciesAsk(ctx, task, params, titles)}${noteClause(ctx, params.note)}`,
    });
  },
  async run(params, ctx) {
    const task = await findTask(params, ctx);
    const ids = await wantedDependencies(ctx, task, params);
    // Whether it could run before the change (L4-chat-207: only a change that makes it runnable
    // prepares it; one that leaves it runnable only says when it runs).
    const wasRunnable = (
      await Promise.all(task.depends_on.map((id) => ctx.store.task.get(id)))
    ).every((d) => !d || d.status === "done");
    const updated = await ctx.store.task.setDependencies(
      task.id,
      task.version,
      ids,
      // l4-chat-final (L4h-left-6): the chat model's own reason or note never stands as the reason.
      givenReason(ctx, params.reason, params.note) ??
        (ctx.actor.kind === "agent"
          ? "What it waits for changed by the agent"
          : "What it waits for changed by you"),
      actorOf(ctx),
    );
    const noteId = await queueNote(ctx, task, params.note);
    // l4-chat-depth (L4-chat-207): the sentence says when the task runs; a change that made it
    // runnable prepares it (it joins a running session if it fits, ADR 0118 point 3).
    const said = await dependenciesNextLine(
      ctx,
      updated,
      {
        before: { task_id: task.id, title: task.title, depends_on: task.depends_on },
        after: {
          task_id: task.id,
          title: task.title,
          depends_on: updated.depends_on,
          ...(noteId ? { note_id: noteId } : {}),
        },
        sentence: dependenciesSentence(task.title, await titlesOf(ctx, updated.depends_on)),
        projectId: task.project_id,
        reversible: true,
      },
      wasRunnable,
    );
    return {
      ...said,
      sentence: `${said.sentence}${noteId ? noteGoes(ctx, params.note) : ""}`,
    };
  },
  async undoBlocked(_params, _before, after, ctx) {
    const a = asObject(after);
    if (typeof a.task_id !== "string") return "this change does not name the task it changed";
    const task = await ctx.store.task.get(a.task_id);
    if (!task) return "the task no longer exists";
    if (JSON.stringify(task.depends_on) !== JSON.stringify(a.depends_on))
      return `what ${quote(task.title)} waits for changed again since; undo would not put it back as it was`;
    return null;
  },
  undoSentence(_params, before) {
    const b = asObject(before);
    return `Undone: ${typeof b.title === "string" ? quote(b.title) : "the task"} waits for what it waited for before.`;
  },
  async undo(_params, before, after, ctx) {
    const b = asObject(before);
    const task = await ctx.store.task.mustGet(String(asObject(after).task_id));
    const previous = Array.isArray(b.depends_on)
      ? b.depends_on.filter((d): d is string => typeof d === "string")
      : [];
    await ctx.store.task.setDependencies(task.id, task.version, previous, "undo", actorOf(ctx));
    await dismissNotes(ctx, after);
  },
};

// --- task.split (d1109-selftasks-run, ADR 0119) ----------------------------------------------

const splitPart = z.object({
  title: z.string().trim().min(3).max(200),
  /** Absent on the first part: the task keeps its own; absent on a new part: none. */
  outcome: z.string().trim().max(2000).optional(),
  acceptance_criteria: z.array(z.string()).default([]),
  /** Absent: the task's own specialist (the fence asks before a part reaches further). */
  specialist: z.string().trim().min(1).max(80).optional(),
  /** The files and folders the part changes (ADR 0136); absent: it runs alone. */
  files: filesParam.optional(),
});

const splitParams = z.object({
  ...taskRef,
  /**
   * The parts, two to four: the first is the task itself (its id, folder, branch and earlier
   * work carry on with it), the rest are new tasks. Every acceptance criterion of the task goes
   * word for word into one of them.
   */
  parts: z.array(splitPart).min(1).max(8),
  /** `in_turn`: each part waits for the one before; `side_by_side`: they run apart. */
  order: z.enum(["in_turn", "side_by_side"]).default("in_turn"),
  /** The agent's one-sentence why, kept with the change; never shown as an id. */
  why: z.string().trim().max(300).optional(),
});
export type TaskSplitParams = z.infer<typeof splitParams>;

/** The fields a split changes on the task it keeps as its first part (and its Undo restores). */
const SPLIT_FIELDS = [
  "title",
  "outcome",
  "acceptance_criteria",
  "budget_usd_micro",
  "est_cost_usd_micro",
  "specialist",
  "files",
] as const;

/** 'Split "Style the page" into "Style the layout" and "Style the colours".' */
export function splitSentence(title: string, parts: readonly string[]): string {
  return `Split ${quote(title)} into ${namesList(parts)}.`;
}

/**
 * Why a task cannot be split as asked, in words (ADR 0119): only a draft or ready task; two to
 * four parts; every criterion of the task word for word in a part.
 */
function assertSplit(task: TaskRow, params: TaskSplitParams): void {
  if (task.status !== "draft" && task.status !== "ready")
    throw new ForerunnerError(
      "validation",
      `${quote(task.title)} is ${statusWords(task.status)}, so it is not split.`,
      { details: { taskId: task.id, status: task.status, reason: "not_offered" } },
    );
  if (params.parts.length < 2 || params.parts.length > 4)
    throw new ForerunnerError(
      "validation",
      `A split makes two to four parts of ${quote(task.title)}; nothing was split.`,
      { details: { taskId: task.id, reason: "parts" } },
    );
  const carried = new Set(params.parts.flatMap((p) => p.acceptance_criteria.map((c) => c.trim())));
  const left = task.acceptance_criteria.filter((c) => !carried.has(c.trim()));
  if (left.length)
    throw new ForerunnerError(
      "validation",
      `The parts leave out ${left.length === 1 ? "a criterion" : "criteria"} of ${quote(task.title)}: ${namesList(left)}. Nothing was split.`,
      { details: { taskId: task.id, reason: "criteria", left } },
    );
}

/**
 * Shares of a whole for the parts, by their criteria (at least one each), the remainder on the
 * first part so they add up exactly: a task's budget and estimate are shared, never raised.
 */
function shares(whole: number, parts: readonly { acceptance_criteria: string[] }[]): number[] {
  const weights = parts.map((p) => Math.max(1, p.acceptance_criteria.length));
  const total = weights.reduce((s, x) => s + x, 0);
  const out = weights.map((w) => Math.floor((whole * w) / total));
  out[0] = (out[0] ?? 0) + (whole - out.reduce((s, x) => s + x, 0));
  return out;
}

export const taskSplit: CommandDef<TaskSplitParams> = {
  name: "task.split",
  subjects: taskSubjects,
  description:
    "Split a draft or ready task that is two or more jobs: the task stays as its first part (its folder, branch and earlier work carry on) and one to three new tasks hold the rest; every acceptance criterion goes word for word into one part; the parts wait for each other in turn or run side by side; the tasks that waited for it wait for all its parts; its own budget is shared, never raised.",
  params: splitParams,
  risk: "low",
  // d1109-selftasks-chat: the person's own split in chat, read back first (askFromChat).
  askFromChat: true,
  scope: "project",
  reversible: true,
  undoStrategy: "put the task back as it was and cancel the new parts",
  async plan(params, ctx) {
    const task = await findTask(params, ctx);
    assertSplit(task, params);
    const project = await ctx.store.project.mustGet(task.project_id);
    const titles = params.parts.map((p) => p.title);
    return buildCard({
      command: "task.split",
      what: `the task ${quote(task.title)}`,
      oldValue: "one task",
      newValue: `${params.parts.length} tasks`,
      scope: "project",
      risk: "low",
      sentence: splitSentence(task.title, titles),
      reversible: true,
      projectId: project.id,
      projectName: project.name,
      usesActiveProject: !params.project && !(await ctx.store.task.get(params.task)),
      ask: `Split ${quote(task.title)} into ${namesList(titles)}?`,
    });
  },
  async run(params, ctx) {
    const task = await findTask(params, ctx);
    assertSplit(task, params);
    const [first, ...rest] = params.parts as [
      TaskSplitParams["parts"][number],
      ...TaskSplitParams["parts"],
    ];
    const by = ctx.actor.kind === "agent" ? "the agent" : "you";
    // The budget left (never raised) and the estimate, shared by the parts' criteria.
    const budgetLeft =
      task.budget_usd_micro > 0
        ? Math.max(0, task.budget_usd_micro - task.actual_cost_usd_micro)
        : 0;
    const budgets = shares(budgetLeft, params.parts);
    const estimates = shares(task.est_cost_usd_micro, params.parts);
    const waiting = await waitingOn(ctx, task);
    const titles = params.parts.map((p) => p.title);
    const reason = `Split into ${namesList(titles)} by ${by}`;
    const beforeFields = fieldsOf(task, SPLIT_FIELDS);
    let kept = await ctx.store.task.edit(
      task.id,
      task.version,
      {
        title: first.title,
        ...(first.outcome !== undefined ? { outcome: first.outcome } : {}),
        acceptance_criteria: first.acceptance_criteria.map((c) => c.trim()).filter(Boolean),
        ...(first.specialist !== undefined ? { specialist: first.specialist } : {}),
        // The part's own files (ADR 0136): the whole task's would keep it apart from the rest.
        ...(first.files?.length ? { files: filesOf(first.files) } : {}),
        ...(task.budget_usd_micro > 0
          ? { budget_usd_micro: task.actual_cost_usd_micro + (budgets[0] ?? 0) }
          : {}),
      },
      reason,
      actorOf(ctx),
    );
    kept = await ctx.store.task.update(kept.id, kept.version, {
      est_cost_usd_micro: estimates[0] ?? 0,
    });
    const made: TaskRow[] = [];
    for (const [i, part] of rest.entries()) {
      const specialist = part.specialist ?? task.specialist ?? null;
      const previous = made.at(-1)?.id ?? task.id;
      made.push(
        await ctx.store.task.insert({
          project_id: task.project_id,
          milestone_id: task.milestone_id,
          title: part.title,
          outcome: part.outcome ?? "",
          acceptance_criteria: part.acceptance_criteria.map((c) => c.trim()).filter(Boolean),
          // A part is reviewed as the task was, raised for a deploy or a migration (C-2).
          risk_tier: riskTierFor(specialist, task.risk_tier),
          status: task.status,
          priority: task.priority,
          depends_on: params.order === "in_turn" ? [previous] : [...task.depends_on],
          files: filesOf(part.files),
          budget_usd_micro: budgets[i + 1] ?? 0,
          est_cost_usd_micro: estimates[i + 1] ?? 0,
          specialist,
          // skills-agents (SK-27, ADR 0124 item 37): each part keeps the skills the project
          // manager named for the task, as stored (null every skill on for the specialist, []
          // none, a list those names); the run's start narrows them to what its specialist has
          // on, as for the task kept as the first part. It keeps what was on when they were named
          // too (F20): a part that runs as the same specialist takes a skill added for it since;
          // one that runs as another reads the list alone.
          skills: task.skills ?? null,
          skills_seen: task.skills_seen ?? null,
          reason: `Split from ${quote(task.title)} by ${by}`,
          ...authorOf(ctx),
        }),
      );
    }
    // The tasks that waited for the task wait for all its parts.
    const waited: JsonObject[] = [];
    for (const w of waiting) {
      const row = await ctx.store.task.mustGet(w.id);
      await ctx.store.task.setDependencies(
        row.id,
        row.version,
        [...new Set([...row.depends_on, ...made.map((m) => m.id)])],
        `waits for every part of ${quote(task.title)}`,
        actorOf(ctx),
      );
      waited.push({ task_id: row.id, depends_on: row.depends_on });
    }
    return {
      before: { task_id: task.id, title: task.title, fields: beforeFields },
      after: {
        task_id: task.id,
        title: kept.title,
        fields: fieldsOf(kept, SPLIT_FIELDS),
        attempt: kept.attempt,
        // What each part waits for as the split made it (C4-left-6: its Undo checks it).
        parts: made.map((m) => ({
          task_id: m.id,
          title: m.title,
          attempt: m.attempt,
          depends_on: m.depends_on,
        })),
        ...(waited.length ? { waited } : {}),
      },
      sentence: splitSentence(task.title, titles),
      projectId: task.project_id,
      reversible: true,
    };
  },
  async undoBlocked(params, _before, after, ctx, change) {
    const a = asObject(after);
    if (typeof a.task_id !== "string") return "this change does not name the task it split";
    const task = await ctx.store.task.get(a.task_id);
    if (!task) return "the task no longer exists";
    for (const part of splitPartsOf(after)) {
      const row = await ctx.store.task.get(part.task_id);
      if (!row) continue;
      const moved = movedSinceSplit(row, part.attempt);
      if (moved) return moved;
    }
    const moved = movedSinceSplit(task, typeof a.attempt === "number" ? a.attempt : 0);
    if (moved) return moved;
    const made = asObject(a.fields);
    // A split recorded before a field was kept says nothing about it.
    const known = SPLIT_FIELDS.filter((f) => f in made);
    if (JSON.stringify(fieldsOf(task, known)) !== JSON.stringify(made))
      return `${quote(task.title)} was changed again since; undo would not put it back as it was`;
    // l4-chat-carried (C4-left-6, ADR 0030 point 6): the Undo puts back what the tasks after it
    // waited for and cancels the parts, so a wait added or taken away after the split (a step
    // before one of them) would be lost: refused in words, never done in part. The same change's
    // own steps (the task check's set) are no later change.
    return waitsChangedSinceSplit(params, after, ctx, sameChangeTasks(change));
  },
  undoSentence(_params, before) {
    const b = asObject(before);
    return `Undone: ${typeof b.title === "string" ? quote(b.title) : "the task"} is one task again.`;
  },
  async undo(_params, before, after, ctx) {
    const a = asObject(after);
    const parts = splitPartsOf(after).map((p) => p.task_id);
    // What waited for the task waits as before (no part is a dependency once cancelled).
    const waited = Array.isArray(a.waited) ? a.waited : [];
    for (const item of waited) {
      const w = asObject(item);
      if (typeof w.task_id !== "string" || !Array.isArray(w.depends_on)) continue;
      const row = await ctx.store.task.get(w.task_id);
      if (!row) continue;
      await ctx.store.task.setDependencies(
        row.id,
        row.version,
        w.depends_on.filter((d): d is string => typeof d === "string"),
        "undo of a split",
        actorOf(ctx),
      );
    }
    for (const id of parts) {
      const row = await ctx.store.task.get(id);
      if (!row || !canTransition(TASK_TRANSITIONS, row.status, "cancelled")) continue;
      await ctx.store.task.transition(
        row.id,
        row.version,
        "cancelled",
        "undo of a split",
        actorOf(ctx),
      );
    }
    const task = await ctx.store.task.mustGet(String(a.task_id));
    const fields = asObject(asObject(before).fields);
    const { est_cost_usd_micro: est, ...edit } = fields as Record<string, JsonValue>;
    const edited = await ctx.store.task.edit(
      task.id,
      task.version,
      edit as Parameters<typeof ctx.store.task.edit>[2],
      "undo of a split",
      actorOf(ctx),
    );
    if (typeof est === "number")
      await ctx.store.task.update(edited.id, edited.version, { est_cost_usd_micro: est });
  },
};

/** The new parts a split made (`after.parts`), with the try each had then. */
function splitPartsOf(
  after: JsonValue,
): { task_id: string; attempt: number; depends_on: string[] | null }[] {
  const list = asObject(after).parts;
  if (!Array.isArray(list)) return [];
  return list
    .map((x) => asObject(x))
    .filter((x) => typeof x.task_id === "string")
    .map((x) => ({
      task_id: String(x.task_id),
      attempt: typeof x.attempt === "number" ? x.attempt : 0,
      // Absent on a split recorded before l4-chat-carried.
      depends_on: Array.isArray(x.depends_on)
        ? x.depends_on.filter((d): d is string => typeof d === "string")
        : null,
    }));
}

/**
 * Why a part (or the task kept as the first part) keeps its split from being undone, in words
 * (L4-selftasks-129): a part a session took or works on is running now; one that ran, failed or
 * waits for the person has run since; a cancelled one was cancelled. Never "has run since" for a
 * part that has not started (before: any status but draft or ready read so).
 */
function movedSinceSplit(row: TaskRow, attempt: number): string | null {
  if ((row.status === "draft" || row.status === "ready") && row.attempt === attempt) return null;
  if (row.status === "claimed" || row.status === "in_progress" || row.status === "in_review")
    return `${quote(row.title)} is running now, so the split cannot be undone`;
  if (row.status === "cancelled")
    return `${quote(row.title)} was cancelled since, so the split cannot be undone`;
  return `${quote(row.title)} has run since, so the split cannot be undone`;
}

/** The tasks the other steps of the same change made (a step added with the split). */
function sameChangeTasks(change?: {
  steps: readonly { name: string; after: JsonValue }[];
}): Set<string> {
  const out = new Set<string>();
  for (const s of change?.steps ?? []) {
    const a = asObject(s.after);
    if (s.name === "task.create" && typeof a.task_id === "string") out.add(a.task_id);
  }
  return out;
}

/**
 * l4-chat-carried (C4-left-6): a wait added or taken away after the split, on a task that waited
 * for it or on one of its parts, in words naming the task and what came after ('"Publish" was made
 * to wait for "Check the links" after the split; undo would drop that'); null when every one
 * waits as the split left it (or as the same change's own steps left it).
 */
async function waitsChangedSinceSplit(
  params: TaskSplitParams,
  after: JsonValue,
  ctx: CommandContext,
  sameChange: ReadonlySet<string>,
): Promise<string | null> {
  const a = asObject(after);
  const parts = splitPartsOf(after);
  const partIds = parts.map((p) => p.task_id);
  const expected: { taskId: string; dependsOn: string[] }[] = [];
  for (const item of Array.isArray(a.waited) ? a.waited : []) {
    const w = asObject(item);
    if (typeof w.task_id !== "string" || !Array.isArray(w.depends_on)) continue;
    const before = w.depends_on.filter((d): d is string => typeof d === "string");
    expected.push({ taskId: w.task_id, dependsOn: [...new Set([...before, ...partIds])] });
  }
  for (const [i, part] of parts.entries()) {
    // A split recorded before the parts' waits were kept: in turn, each waited for the one before.
    const dependsOn =
      part.depends_on ??
      (params.order === "in_turn" ? [i === 0 ? String(a.task_id) : String(partIds[i - 1])] : null);
    if (dependsOn) expected.push({ taskId: part.task_id, dependsOn });
  }
  for (const e of expected) {
    const row = await ctx.store.task.get(e.taskId);
    if (!row || row.status === "cancelled") continue;
    const added = row.depends_on.filter((d) => !e.dependsOn.includes(d) && !sameChange.has(d));
    if (added.length) {
      const titles: string[] = [];
      for (const id of added) titles.push((await ctx.store.task.get(id))?.title ?? "another task");
      return `${quote(row.title)} was made to wait for ${namesList(titles)} after the split; undo would drop that`;
    }
    if (e.dependsOn.some((d) => !row.depends_on.includes(d)))
      return `what ${quote(row.title)} waits for was changed after the split; undo would not put it back as it was`;
  }
  return null;
}
