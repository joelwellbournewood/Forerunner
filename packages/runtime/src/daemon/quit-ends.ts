import { errorMessage, log } from "@forerunner/platform";
import type { SessionRow } from "@forerunner/state";
import {
  endDeadSession,
  isIntakeSession,
  namesOf,
  type RecoveryDeps,
  sessionOfThisDevice,
} from "../session/recovery.ts";
import { stopWords } from "../session/result.ts";
import { taskReasonForStop } from "../session/stop-words.ts";
import type { RuntimeApp } from "./compose.ts";

/**
 * w8j-carried-rest (W8j-quit-interrupted, never cut): the sessions Quit stops write their end
 * before the process ends. `POST /shutdown` stops every run, waits for the push or sync under
 * way, and then asked the process to end 100 ms later whatever the stopped session was still
 * writing: on the bench the push went through, the process was gone 0.5 s later, the session
 * row stayed `running`, and the restart's recovery ended it "Interrupted: Forerunner closed
 * while this session ran." with the Update "Your last session was interrupted when Forerunner
 * closed.", though the person had quit. Now Quit waits for each session it stopped to end
 * (its row and its run), at most `SESSION_END_AT_MOST_MS`; a session still not ended then is
 * ended here as stopped by Quit ("Stopped: Forerunner was closed.", design §4.9), its tasks
 * back to ready as a Stop of a dead session puts them. "Interrupted" stays the words of a
 * crash, a power cut and Quit now (the shell ends the process: nothing here runs any more).
 */

/** How long Quit waits for a session it stopped to write its end (as `HELD_AT_MOST_MS`). */
export const SESSION_END_AT_MOST_MS = 8_000;

const ACTIVE = ["running", "paused", "planned"];

/** What a session Quit stops is, read before the stop: its row and the start running it. */
export interface QuitStopped {
  row: SessionRow;
  /** The scheduler's start that runs it (`activeStart`), when one does. */
  startId: string | null;
}

export interface QuitEndDeps extends Pick<RecoveryDeps, "store" | "clock" | "chfPerUsd"> {
  /** This install's agents (the human's own). */
  agentIds: () => Promise<readonly string[]>;
  /** This daemon's device row (a row another device runs is that device's). */
  deviceId: string | null;
  /** Whether a run of the session is registered with the kill switch here (it runs here). */
  runsHere: (sessionId: string) => boolean;
  /** The start the agent runs now (`TriggerScheduler.activeStart`). */
  activeStart: (agentId: string) => { id: string } | undefined;
  /** Says the session ended (the stop route's `session.ended` and project events). */
  ended?: (row: SessionRow) => void;
}

/** The runtime's ports for it, as `POST /shutdown` uses them. */
export function quitEndDeps(
  rt: Pick<
    RuntimeApp,
    "store" | "clock" | "chfPerUsd" | "human" | "kill" | "scheduler" | "events" | "sessionDeviceId"
  >,
): QuitEndDeps {
  return {
    store: rt.store,
    clock: rt.clock,
    chfPerUsd: rt.chfPerUsd,
    agentIds: async () =>
      (await rt.store.agent.forOwner(rt.human.id, { limit: 100 })).map((a) => a.id),
    deviceId: rt.sessionDeviceId(),
    runsHere: (sessionId) => rt.kill.activeCount({ sessionId }) > 0,
    activeStart: (agentId) => rt.scheduler.activeStart(agentId),
    // As Stop on a session nothing runs says it ended (`POST /sessions/:id/stop`).
    ended: (row) => {
      rt.events.emit("session", {
        type: "session.ended",
        payload: { sessionId: row.id, status: "stopped", stopReason: "quit" },
        agentId: row.agent_id,
        projectId: row.project_id,
      });
      if (row.project_id) rt.events.emit("project", { id: row.project_id });
    },
  };
}

/**
 * The work sessions running in this process that a Quit stops: this install's agents' active
 * rows of this device with a run registered here (read before `kill.stop`, which unregisters
 * them). An intake's planning call has its own close.
 */
export async function sessionsQuitStops(deps: QuitEndDeps): Promise<QuitStopped[]> {
  const out: QuitStopped[] = [];
  for (const agentId of await deps.agentIds()) {
    for (const row of await deps.store.session.active(agentId)) {
      if (isIntakeSession(row) || !sessionOfThisDevice(row, deps.deviceId)) continue;
      if (!deps.runsHere(row.id)) continue;
      out.push({ row, startId: deps.activeStart(agentId)?.id ?? null });
    }
  }
  return out;
}

/** The result line of a session Quit ended here: 'Stopped: Forerunner was closed. "X" is ready again.' */
export function quitEndSummary(titles: readonly string[]): string {
  const said = stopWords("quit");
  if (titles.length === 0) return said;
  return `${said} ${namesOf(titles)} ${titles.length === 1 ? "is" : "are"} ready again.`;
}

/**
 * Waits until every session Quit stopped has ended (its row left running and its start is no
 * longer the agent's active one), at most `atMostMs`; ends the ones still open then as stopped
 * by Quit. Returns the ids it ended itself.
 */
export async function endQuitStoppedSessions(
  deps: QuitEndDeps,
  stopped: readonly QuitStopped[],
  opts: { atMostMs?: number; pollMs?: number } = {},
): Promise<string[]> {
  if (stopped.length === 0) return [];
  const logger = log("quit");
  const deadline = Date.now() + (opts.atMostMs ?? SESSION_END_AT_MOST_MS);
  const pollMs = opts.pollMs ?? 50;
  const open = async (): Promise<SessionRow[]> => {
    const rows: SessionRow[] = [];
    for (const s of stopped) {
      const row = await deps.store.session.get(s.row.id).catch(() => undefined);
      if (row && ACTIVE.includes(row.status)) rows.push(row);
    }
    return rows;
  };
  const running = () =>
    stopped.some((s) => s.startId !== null && deps.activeStart(s.row.agent_id)?.id === s.startId);
  let left = await open();
  while ((left.length > 0 || running()) && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, pollMs));
    left = await open();
  }
  const endedHere: string[] = [];
  for (const row of left) {
    try {
      const ended = await endDeadSession(deps, row, {
        stopReason: "quit",
        taskReason: taskReasonForStop("quit"),
        summary: quitEndSummary,
        keptHere: true,
      });
      if (!ended) continue;
      endedHere.push(row.id);
      deps.ended?.(ended.session);
    } catch (e) {
      logger.warn("a session Quit stopped was not ended", {
        sessionId: row.id,
        error: errorMessage(e),
      });
    }
  }
  if (endedHere.length)
    logger.warn("sessions Quit stopped did not end in time; ended as stopped by Quit", {
      sessions: endedHere,
    });
  return endedHere;
}
