import type { ConversationView, DaemonClient } from "../api/client.ts";
import type { UiStore } from "./store.ts";

/**
 * One conversation as the screens show it (design §3.9): the turns the daemon keeps
 * (`GET /projects/:id/conversation`, or `GET /conversation` outside any project), the change
 * waiting for a yes, and the line being sent now with its reply as it streams. The Chat tab and
 * Talk read the same state, so they never disagree; before, the Chat tab kept its lines in the
 * browser's storage and Talk in its own memory, and neither showed the other's (U-071).
 */
export interface ConversationState {
  view: ConversationView | null;
  /**
   * The line being sent and its reply as it streams; null when nothing is in flight.
   * Its turn (for Stop), what chat is doing now and since when, and whether the person pressed
   * Stop.
   */
  live: {
    said: string;
    text: string;
    error: string | null;
    turnId?: string | null;
    step?: string | null;
    since?: string | null;
    stopping?: boolean;
    /** The person pressed Answer now: the answer is made from what was looked up so far. */
    answeringNow?: boolean;
    /**
     * l4-cred-screens (L4-creds-19): the held turn the one-off press answers in its place: it is
     * not shown beside the live bubble, so the question shows once.
     */
    replaces?: string | null;
  } | null;
  /**
   * What was typed while an answer was being made (ADR 0129): it is sent once that answer is
   * there, also when the person looks at another page by then.
   */
  queued?: string | null;
  /** The question on the screen when that was typed: a "yes" among it answers that one alone. */
  queuedShown?: string | null;
  /** What stands in the message field: kept when the person looks at another page or closes it. */
  draft?: string | null;
  /**
   * Lines the daemon never took (it did not answer): shown as not sent, with Send again, until
   * the person sends them, takes them back, or the conversation turns out to have them.
   */
  unsent?: readonly UnsentLine[];
  /** The daemon did not answer the read; the screen offers Retry. */
  error: string | null;
}

export interface UnsentLine {
  said: string;
  /** When it was sent (ISO-8601 UTC): a turn with the same words after it is this line. */
  at: string;
  error: string;
  /** What went with it: the question on the screen, or the one its Yes or No was pressed under. */
  extra?: { oneOff?: boolean; heldTurn?: string; card?: string; shown?: string | null };
}

export const EMPTY_CONVERSATION: ConversationState = { view: null, live: null, error: null };

/** The key of a conversation in the store: the project id, "" outside any project. */
export function conversationKey(projectId: string | null): string {
  return projectId ?? "";
}

/** Reads the conversation from the daemon into the store. */
export async function loadConversation(
  client: DaemonClient,
  store: UiStore,
  projectId: string | null,
  signal?: AbortSignal,
): Promise<void> {
  const key = conversationKey(projectId);
  try {
    const view = await client.conversation(projectId, signal);
    store.dispatch({
      type: "conversation",
      key,
      update: (c) => ({
        ...c,
        view,
        error: null,
        // A line whose answer broke off, or that seemed not sent, and that the daemon has after
        // all: its turn says what came of it.
        live: c.live?.error && view.turns.some((t) => t.id === c.live?.turnId) ? null : c.live,
        unsent: c.unsent?.filter((u) => !view.turns.some((t) => t.said === u.said && t.at >= u.at)),
      }),
    });
  } catch (e) {
    if (signal?.aborted) return;
    const message = e instanceof Error ? e.message : String(e);
    store.dispatch({ type: "conversation", key, update: (c) => ({ ...c, error: message }) });
  }
}
