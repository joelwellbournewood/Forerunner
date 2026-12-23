import { z } from "zod";
import { buildCard } from "../change-card.ts";
import type { CommandContext, CommandDef } from "../types.ts";
import { asObject, authorOf, notesPersons, quote, resolveProject } from "./shared.ts";
import { findTask, MESSAGE_READ, messageSentence, taskNoteText } from "./task.ts";

/**
 * note.add (spec J next-session queue): a note, idea or correction for the next session; with a
 * task, a message to that task's agent (ADR 0129): one that works on it reads it at its next step
 * and answers, else the task's next run has it.
 */
const params = z.object({
  text: z
    .string()
    .min(1)
    .max(4000)
    .describe("The note, in the person's own words as they wrote them."),
  kind: z.enum(["note", "idea", "correction"]).default("note"),
  priority: z.number().int().min(0).max(5).default(3),
  project: z.string().optional(),
  /** The task whose agent it is for (a title or an id); absent: the project's next session. */
  task: z
    .string()
    .min(1)
    .optional()
    .describe(
      "The task whose agent it is for, by its title or id. Leave it out only for something no single task is about.",
    ),
});
export type NoteAddParams = z.infer<typeof params>;

function sentenceOf(p: NoteAddParams, projectName: string): string {
  return `Noted for the next session on ${projectName}: ${quote(p.text)}. Undo.`;
}

/** The task the message is for, as it is now. */
async function messageTo(p: NoteAddParams, ctx: CommandContext) {
  if (!p.task) return null;
  const task = await findTask({ task: p.task, project: p.project }, ctx);
  return { task, sentence: messageSentence(task, p.text) };
}

export const noteAdd: CommandDef<NoteAddParams> = {
  name: "note.add",
  description:
    "Add a note, idea or correction to the next-session queue of a project; or, with `task`, tell that task's agent something: an agent that works on it reads it at its next step and answers in Chat, else the task's next run reads it.",
  params,
  risk: "low",
  scope: "project",
  reversible: true,
  undoStrategy: "dismiss the queued item",
  async plan(p, ctx) {
    const to = await messageTo(p, ctx);
    const { project, usedActive } = await resolveProject(ctx, to?.task.project_id ?? p.project);
    if (to)
      return buildCard({
        command: "note.add",
        what: `the agent on ${quote(to.task.title)}`,
        oldValue: "no message",
        newValue: quote(p.text),
        scope: "project",
        risk: "low",
        sentence: to.sentence,
        ask: `Tell the agent on ${quote(to.task.title)}: ${quote(p.text)}?`,
        reversible: true,
        projectId: project.id,
        projectName: project.name,
        usesActiveProject: usedActive,
      });
    const pending = await ctx.store.queue.pending(project.id);
    return buildCard({
      command: "note.add",
      what: `the next-session queue of ${project.name}`,
      oldValue: `${pending.length} item${pending.length === 1 ? "" : "s"}`,
      newValue: `+ ${p.kind} ${quote(p.text)}`,
      scope: "project",
      risk: "low",
      sentence: sentenceOf(p, project.name),
      // The one-line read-back when it waits for a yes (d1109-chat-guard: after a record).
      ask: `Leave this ${p.kind} for the next session on ${project.name}: ${quote(p.text)}?`,
      reversible: true,
      projectId: project.id,
      projectName: project.name,
      usesActiveProject: usedActive,
    });
  },
  async run(p, ctx) {
    const to = await messageTo(p, ctx);
    const { project } = await resolveProject(ctx, to?.task.project_id ?? p.project);
    const item = await ctx.store.queue.enqueue({
      project_id: project.id,
      human_id: ctx.humanId,
      kind: p.kind,
      text: to ? taskNoteText(to.task, p.text) : p.text,
      task_id: to?.task.id ?? null,
      priority: p.priority,
      transcript: ctx.source === "voice" ? ctx.wordsUsed : null,
      // F24 part B follow-up (b): the person's own words the chat's model passed are the
      // person's note (the rule task moves use, `notesPersons`), so a note about a task reaches
      // its review; one the model made up stays the agent's, as the intake's notes are.
      ...(notesPersons(ctx, p.text)
        ? {
            author_human: ctx.actor.kind === "human" ? ctx.actor.id : ctx.humanId,
            author_agent: null,
          }
        : authorOf(ctx)),
    });
    return {
      before: { queue_item_id: null },
      after: {
        queue_item_id: item.id,
        project_id: project.id,
        ...(to ? { task_id: to.task.id } : {}),
      },
      sentence: to?.sentence ?? sentenceOf(p, project.name),
      projectId: project.id,
    };
  },
  // U-061: the undo dismisses the queued note; once a session took it, there is nothing to take back.
  async undoBlocked(_p, _before, after, ctx) {
    const a = asObject(after);
    if (typeof a.queue_item_id !== "string") return "this change does not name the note it queued";
    const item = await ctx.store.queue.get(a.queue_item_id);
    if (!item) return "the note is no longer in the queue";
    if (item.read_at) return MESSAGE_READ;
    if (item.status === "queued") return null;
    return item.status === "dismissed"
      ? "the note was already dismissed"
      : "a session already read the note; it cannot be taken back";
  },
  async undo(_p, _before, after, ctx) {
    const a = asObject(after);
    if (typeof a.queue_item_id !== "string") return;
    const item = await ctx.store.queue.get(a.queue_item_id);
    if (item?.status === "queued") await ctx.store.queue.dismiss(item.id, item.version);
  },
};
