import type { QueueItemRow, StateStore, TaskRow } from "@forerunner/state";
import { messageWords } from "../session/person-messages.ts";
import { factDay } from "./project-facts.ts";

/**
 * What became of the person's messages to their tasks' agents (ADR 0129, D10): read, answered, or
 * never read because the task was finished first. Built from the messages' own records, so the
 * conversation, Chat's facts and the timeline say the same, across a reload or a restart.
 */
export interface AgentMessage {
  id: string;
  taskId: string;
  title: string;
  /** The person's words, without the lead that names the task. */
  text: string;
  sentAt: string;
  readAt: string | null;
  answer: string | null;
  answeredAt: string | null;
  /** The task ended before any agent read it. */
  missed: boolean;
  taskStatus: TaskRow["status"];
}

/** The newest messages looked at, for a conversation's lines and for Chat's facts. */
export const AGENT_MESSAGES_SHOWN = 100;
const FACT_MESSAGES = 6;

/**
 * The message to a task's agent a change sent (the change log's `after`), or null; `only`: the
 * change did nothing else, so its Undo is the message's.
 */
export function messageOf(after: unknown): { id: string; only: boolean } | null {
  if (!after || typeof after !== "object" || Array.isArray(after)) return null;
  const a = after as Record<string, unknown>;
  if (typeof a.task_id !== "string") return null;
  if (typeof a.queue_item_id === "string") return { id: a.queue_item_id, only: true };
  if (typeof a.note_id !== "string") return null;
  const fields = a.fields;
  return {
    id: a.note_id,
    only: !!fields && typeof fields === "object" && Object.keys(fields).length === 0,
  };
}

/** The messages to agents these changes sent (their change log ids), for a conversation's own. */
export async function messagesSentIn(
  store: Pick<StateStore, "changeLog">,
  changes: readonly string[],
): Promise<string[]> {
  const out: string[] = [];
  for (const id of changes) {
    const sent = messageOf((await store.changeLog.get(id))?.after);
    if (sent) out.push(sent.id);
  }
  return out;
}

const ENDED: readonly TaskRow["status"][] = ["done", "cancelled"];

/**
 * The person's messages, oldest first: a project's, or the ones with these ids (a conversation
 * outside any project shows what was sent from it). One taken back is no message any more.
 */
export async function agentMessages(
  store: Pick<StateStore, "queue" | "task">,
  of: { projectId: string; humanId: string } | { ids: readonly string[] },
  limit = AGENT_MESSAGES_SHOWN,
): Promise<AgentMessage[]> {
  let rows: QueueItemRow[];
  if ("ids" in of) {
    rows = [];
    for (const id of of.ids.slice(-limit)) {
      const q = await store.queue.get(id);
      if (q) rows.push(q);
    }
  } else rows = await store.queue.messagesIn(of.projectId, { humanId: of.humanId, limit });
  const out: AgentMessage[] = [];
  for (const q of rows) {
    if (!q.task_id || q.status === "dismissed") continue;
    const task = await store.task.get(q.task_id);
    if (!task) continue;
    out.push({
      id: q.id,
      taskId: task.id,
      title: task.title,
      text: messageWords(q),
      sentAt: q.created_at,
      readAt: q.read_at,
      answer: q.answer,
      answeredAt: q.answered_at,
      missed: q.read_at === null && ENDED.includes(task.status),
      taskStatus: task.status,
    });
  }
  return out.sort((a, b) => a.sentAt.localeCompare(b.sentAt) || a.id.localeCompare(b.id));
}

/** One line of the conversation that an agent, not Chat, wrote or caused. */
export interface AgentLine {
  id: string;
  at: string;
  /** The turn it comes after; null: before the first one shown. */
  afterTurn: string | null;
  kind: "read" | "answer" | "missed";
  taskId: string;
  title: string;
  /** An answer's words are the agent's own; the other lines are the app's. */
  text: string;
}

/** The lines of a conversation's messages, each after the turn that was the newest then. */
export function agentLines(
  messages: readonly AgentMessage[],
  turns: readonly { transcriptId: string; at: string }[],
): AgentLine[] {
  const after = (at: string) => turns.findLast((t) => t.at <= at)?.transcriptId ?? null;
  const out: AgentLine[] = [];
  for (const m of messages) {
    const base = { taskId: m.taskId, title: m.title };
    const line = (kind: AgentLine["kind"], at: string, text: string) =>
      out.push({ id: `${kind}:${m.id}`, at, afterTurn: after(at), kind, ...base, text });
    if (m.missed)
      line(
        "missed",
        m.sentAt,
        `"${m.title}" was ${m.taskStatus === "done" ? "finished" : "cancelled"} before the agent read this. Ask me to ${m.taskStatus === "done" ? "redo" : "reopen"} it with your message, or to add a task for it.`,
      );
    if (m.readAt && !m.answer)
      line("read", m.readAt, `The agent on "${m.title}" read your message.`);
    if (m.answer && m.answeredAt) line("answer", m.answeredAt, m.answer);
  }
  // Older than every turn shown: it belongs to turns further back.
  const oldest = turns[0]?.at;
  return out
    .filter((l) => !oldest || l.at >= oldest)
    .sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id));
}

const quote = (s: string) => `"${s.replace(/\s+/g, " ").trim()}"`;

/** `# Your messages to agents`: what Chat knows of them, the newest last; "" with none. */
export function agentMessagesBlock(messages: readonly AgentMessage[], timeZone?: string): string {
  if (!messages.length) return "";
  const time = (iso: string) => {
    const of = (zone: string) =>
      new Intl.DateTimeFormat("en-GB", { timeZone: zone, hour: "2-digit", minute: "2-digit" });
    let clock: string;
    try {
      clock = of(timeZone?.trim() || "UTC").format(new Date(iso));
    } catch {
      clock = of("UTC").format(new Date(iso));
    }
    return `${factDay(iso, timeZone)} ${clock}`;
  };
  return [
    "# Your messages to agents",
    ...messages.slice(-FACT_MESSAGES).map((m) => {
      const state = m.missed
        ? `Never read: the task was ${m.taskStatus === "done" ? "finished" : "cancelled"} first`
        : !m.readAt
          ? "Not read yet"
          : m.answer
            ? `Read. The agent answered ${time(m.answeredAt ?? m.readAt)}: ${quote(m.answer)}`
            : `Read ${time(m.readAt)}, no answer yet`;
      return `- To the agent on ${quote(m.title)}, sent ${time(m.sentAt)}: ${quote(m.text)}. ${state}.`;
    }),
  ].join("\n");
}
