import { STOPPING_STEP } from "./answer-words.ts";

/**
 * The chat turns in flight (d1109-chat-depth, ADR 0114; the owner's words of 2026-11-09: "There
 * should be something indicating what the chat is doing when waiting"): one entry per turn while
 * its answer is made, with what it is doing now, since when and the controller that stops it. The daemon serves it on the conversation view (`answering`), so a reload or the
 * other surface (the Chat tab, Talk) shows the same line and Stop; Stop aborts the controller,
 * which every model run of the turn receives as its signal. A dropped stream, a reload or a
 * closed Talk panel never ends a turn: only Stop, the turn's own end or the daemon's.
 */
export interface ChatTurnEntry {
  turnId: string;
  humanId: string;
  /** The conversation's project, null for the one outside any project. */
  conversationProjectId: string | null;
  /** What chat is doing now, in the step line's words; null before the first step. */
  step: string | null;
  /** When the turn started (ISO-8601 UTC). */
  since: string;
  /** Aborted by Stop: every model run of the turn ends as killed. */
  controller: AbortController;
  /** Set by Stop, so the reply says the person stopped it. */
  stopped: boolean;
  /** Answer now: the next call finishes the answer with what it has. */
  answerNow?: () => boolean;
}

/**
 * Something new for the person to read came into a conversation (ADR 0129): Chat's answer to a line
 * they typed, or an agent's answer to their message. A window that does not show the conversation
 * says so; one that does shows it already.
 */
export interface Arrived {
  from: "chat" | "agent";
  /** The task whose agent answered; null for Chat. */
  title: string | null;
  text: string;
  /** Chat could not answer. */
  failed?: boolean;
}

const ARRIVED_MAX = 160;

/** The start of an answer, on one line, for the notice. */
export function arrivedText(text: string): string {
  const line = text.replace(/\s+/g, " ").trim();
  return line.length <= ARRIVED_MAX
    ? line
    : `${line.slice(0, ARRIVED_MAX).replace(/\s+\S*$/, "")}…`;
}

export type ChatTurnListener = (conversationProjectId: string | null, arrived?: Arrived) => void;

export class ChatTurns {
  private readonly turns = new Map<string, ChatTurnEntry>();
  private readonly listeners = new Set<ChatTurnListener>();

  /**
   * `startedAt`: when this daemon started (ISO, from its Clock: AGENTS.md): a person's line older
   * than it without a reply was cut off by a restart.
   */
  constructor(readonly startedAt: string) {}

  begin(o: {
    turnId: string;
    humanId: string;
    conversationProjectId: string | null;
    since: string;
  }): ChatTurnEntry {
    const entry: ChatTurnEntry = {
      ...o,
      step: null,
      controller: new AbortController(),
      stopped: false,
    };
    this.turns.set(o.turnId, entry);
    this.changed(entry);
    return entry;
  }

  /** A new step line (the conversation's screens re-read on it). */
  step(turnId: string, line: string): void {
    const e = this.turns.get(turnId);
    if (!e || e.step === line) return;
    e.step = line;
    this.changed(e);
  }

  end(turnId: string, arrived?: Arrived): void {
    const e = this.turns.get(turnId);
    if (!e) return;
    this.turns.delete(turnId);
    this.touched(e.conversationProjectId, arrived);
  }

  get(turnId: string): ChatTurnEntry | undefined {
    return this.turns.get(turnId);
  }

  /** The turn in flight in a conversation, if any (the newest). */
  inFlight(conversationProjectId: string | null): ChatTurnEntry | undefined {
    let found: ChatTurnEntry | undefined;
    for (const e of this.turns.values())
      if (e.conversationProjectId === conversationProjectId) found = e;
    return found;
  }

  /** Stop: the turn's runs end as killed; false when it is not in flight (finished already). */
  stop(turnId: string): boolean {
    const e = this.turns.get(turnId);
    if (!e) return false;
    if (!e.stopped) {
      e.stopped = true;
      // The answering line says it while the run ends (a reload shows the same).
      e.step = STOPPING_STEP;
      this.changed(e);
      e.controller.abort(new Error("stopped by the person"));
    }
    return true;
  }

  /**
   * l4-selftasks-chat (L4-selftasks-117): something a conversation shows changed outside a turn
   * (a card it read back lapsed or was answered elsewhere): its screens read it again.
   */
  touched(conversationProjectId: string | null, arrived?: Arrived): void {
    for (const l of this.listeners) {
      try {
        l(conversationProjectId, arrived);
      } catch {
        // A listener's failure never stops the others, and never ends a turn.
      }
    }
  }

  on(listener: ChatTurnListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private changed(e: ChatTurnEntry): void {
    this.touched(e.conversationProjectId);
  }
}
