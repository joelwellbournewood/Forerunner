import type { StateStore } from "@forerunner/state";
import { outcomeOfHandoff, resultTextNow, sessionSpends, spentOf } from "../daemon/session-list.ts";
import { withoutIds } from "../daemon/task-words.ts";

/** What came of a session the person started from this conversation: its result, once it ended. */
export interface SessionLine {
  id: string;
  /** When it ended. */
  at: string;
  /** The turn it comes after; null: before the first one shown. */
  afterTurn: string | null;
  sessionId: string;
  text: string;
}

/**
 * The person starts work from Chat and goes on talking or goes away: when it has ended, or
 * Forerunner closed while it ran, the conversation says so, in the words of the session's own
 * result (its page, the Overview), at the place in the conversation where it ended.
 */
export async function sessionLines(
  store: StateStore,
  sessionIds: readonly string[],
  turns: readonly { transcriptId: string; at: string }[],
): Promise<SessionLine[]> {
  const ids = [...new Set(sessionIds)];
  const spends = await sessionSpends(store, ids);
  const out: SessionLine[] = [];
  for (const id of ids) {
    const row = await store.session.get(id);
    if (!row?.ended_at) continue;
    const at = row.ended_at;
    const spent = spentOf(spends.get(id), row).usdMicro;
    const result = withoutIds(
      resultTextNow(row.summary ?? "", outcomeOfHandoff(row.handoff), spent),
    )
      .replace(/\s*\n\s*/g, " ")
      .trim();
    out.push({
      id: `session:${id}`,
      at,
      afterTurn: turns.findLast((t) => t.at <= at)?.transcriptId ?? null,
      sessionId: id,
      text: `The session you started here has ended.${result ? ` ${result}` : ""}`,
    });
  }
  return out.sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id));
}
