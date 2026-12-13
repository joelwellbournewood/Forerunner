import { z } from "zod";
import { buildCard } from "../change-card.ts";
import type { CommandDef } from "../types.ts";
import { asObject, authorOf, notesPersons, quote, resolveProject } from "./shared.ts";

/** note.add (spec J next-session queue): a note, idea or correction for the next session. */
const params = z.object({
  text: z.string().min(1).max(4000),
  kind: z.enum(["note", "idea", "correction"]).default("note"),
  priority: z.number().int().min(0).max(5).default(3),
  project: z.string().optional(),
});
export type NoteAddParams = z.infer<typeof params>;

function sentenceOf(p: NoteAddParams, projectName: string): string {
  return `Noted for the next session on ${projectName}: ${quote(p.text)}. Undo.`;
}

export const noteAdd: CommandDef<NoteAddParams> = {
  name: "note.add",
  description: "Add a note, idea or correction to the next-session queue of a project.",
  params,
  risk: "low",
  scope: "project",
  reversible: true,
  undoStrategy: "dismiss the queued item",
  async plan(p, ctx) {
    const { project, usedActive } = await resolveProject(ctx, p.project);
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
    const { project } = await resolveProject(ctx, p.project);
    const item = await ctx.store.queue.enqueue({
      project_id: project.id,
      human_id: ctx.humanId,
      kind: p.kind,
      text: p.text,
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
      after: { queue_item_id: item.id, project_id: project.id },
      sentence: sentenceOf(p, project.name),
      projectId: project.id,
    };
  },
  // U-061: the undo dismisses the queued note; once a session took it, there is nothing to take back.
  async undoBlocked(_p, _before, after, ctx) {
    const a = asObject(after);
    if (typeof a.queue_item_id !== "string") return "this change does not name the note it queued";
    const item = await ctx.store.queue.get(a.queue_item_id);
    if (!item) return "the note is no longer in the queue";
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
