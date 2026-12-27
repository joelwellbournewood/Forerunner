import { type Clock, errorMessage, log } from "@forerunner/platform";
import type { MessageRow, SessionRow, StateStore, TaskRow } from "@forerunner/state";
import { holdsTask } from "../daemon/task-words.ts";
import { clashLine } from "./beside.ts";
import { clockTime } from "./credential-wait.ts";
import type { LastSessionOutcome } from "./result.ts";
import { reviewWaitsFor } from "./review-pending.ts";

/**
 * Crash recovery (core-experience design §4.10, ADR 0102). A daemon that died while a session
 * ran (a crash, a forced close, a power cut) left the session row `running` (or `paused`), its
 * run rows `running` and its tasks `claimed` or `in_progress` with a claim nobody renews. The
 * runner refuses every later start of the agent while such a row exists (one active session per
 * agent), so before this one crash locked the agent for good: "agent Alice already has an
 * active session <uuid>", and Stop, Stop all and a restart changed nothing.
 *
 * At daemon start nothing of this install runs yet, so every such row is a ghost: it is ended
 * `stopped` with the stop reason `interrupted` and a one-line result, its running run rows are
 * closed, the tasks its agent still holds and the tasks its runs left in review (claimed or
 * not: Quit releases every claim, L-1) go back to ready with the reason
 * `INTERRUPTED_TASK_REASON`, and the person gets one Update naming what is ready again. An
 * intake session (the plan's `intake`) is the intake's own (`IntakeService.closeExpired`), a
 * cloud runner's session runs elsewhere, and a row another device ran is that device's.
 */

/** The stop reason an interrupted session carries (handoff `stop_reason`, `session.ended`). */
export const INTERRUPTED_STOP_REASON = "interrupted";

import { INTERRUPTED_UPDATE_LEAD, OTHER_COMPUTER_NOT_SEEN_WHAT } from "./recovery-words.ts";
import { TASK_FILES_EVENT } from "./task-files-event.ts";

export { INTERRUPTED_UPDATE_LEAD };

/**
 * w8f-own-devices (W8e-left-26): whether a session row belongs to the runtime whose device is
 * `deviceId` (compose's desktop row, or the cloud runner's `runner` row), so that runtime may end
 * it as dead when nothing in its process runs it. A row names the device that runs it (compose
 * passes its device to every session it starts); a row with no device is a desktop's from
 * before that (runner `pc`). A cloud runner's row is the runner's own, and another device's row
 * is that device's: the desktop's crash recovery, Stop now and Stop after this task leave them
 * running. Without a device of its own (a one-shot, a test home) a runtime keeps the old rule:
 * every `pc` row with no other device named.
 */
export function sessionOfThisDevice(
  s: Pick<SessionRow, "runner" | "device_id">,
  deviceId: string | null | undefined,
): boolean {
  if (s.device_id && deviceId) return s.device_id === deviceId;
  return s.runner === "pc";
}

/**
 * w8f-own-devices (W8e-left-26): what Stop now and Stop after this task answer for a session
 * another of the person's devices runs (exact text tested; the fake daemon answers alike).
 */
export function runsElsewhereSentence(
  s: Pick<SessionRow, "runner">,
  seen?: ElsewhereSeen | null,
  clock?: { timezone?: string | undefined; nowMs: number },
): string {
  if (seen?.gone && clock) return goneComputerSentence(seen, clock);
  return s.runner === "cloud"
    ? "This session runs on your cloud runner, not on this computer, so it keeps running."
    : "This session runs on your other computer, not on this one, so it keeps running.";
}

/**
 * w8g-own-devices (W8f-left-8): how long the person's other computer may go unseen before its
 * session is no longer said to run: the claim's TTL (after it, the computer's claims lapse too).
 */
export const OTHER_COMPUTER_GONE_MS = 30 * 60_000;

/** Where a session another of the person's devices runs is, and whether it was seen lately. */
export interface ElsewhereSeen {
  where: "cloud" | "computer";
  /**
   * The other computer's last sign: its device row's `last_seen` (else when the row was added)
   * or the session row's last write, whichever is later; null for the cloud runner.
   */
  lastSeen: string | null;
  /** Not seen within `OTHER_COMPUTER_GONE_MS`: crashed, asleep or off. */
  gone: boolean;
}

/**
 * w8g-own-devices (W8f-left-8): for a working session another of the person's devices runs
 * (`sessionOfThisDevice` false), where it runs and when that computer was last seen; null for
 * this device's own rows and ended ones. Before, a session whose computer was gone (crashed or
 * asleep for good) read as working with a growing minute count, and Stop answered that it
 * "keeps running", which nothing here could know. The cloud runner keeps its own words.
 */
export async function elsewhereOf(
  store: Pick<StateStore, "device">,
  row: Pick<SessionRow, "runner" | "device_id" | "status" | "updated_at">,
  here: { deviceId: string | null | undefined; nowMs: number },
): Promise<ElsewhereSeen | null> {
  if (!["planned", "running", "paused"].includes(row.status)) return null;
  if (sessionOfThisDevice(row, here.deviceId)) return null;
  if (row.runner === "cloud") return { where: "cloud", lastSeen: null, gone: false };
  const device = row.device_id
    ? await store.device.get(row.device_id).catch(() => undefined)
    : undefined;
  const signs = [device?.last_seen ?? device?.created_at, row.updated_at]
    .filter((t): t is string => typeof t === "string" && Number.isFinite(Date.parse(t)))
    .sort();
  const lastSeen = signs.at(-1) ?? null;
  const gone = !lastSeen || here.nowMs - Date.parse(lastSeen) > OTHER_COMPUTER_GONE_MS;
  return { where: "computer", lastSeen, gone };
}

/** "at 09:05" today, "on Wed 4 Nov, 09:05" on another day, in the person's zone. */
export function lastSeenWords(
  iso: string,
  clock: { timezone?: string | undefined; nowMs: number },
): string {
  const t = clockTime(iso, clock.timezone, clock.nowMs);
  return /^\d{2}:\d{2}$/.test(t) ? `at ${t}` : `on ${t}`;
}

/**
 * Stop now and Stop after this task on a session whose computer was not seen within the claim's
 * TTL (exact text tested; the fake daemon answers alike): when it was last seen, and what ends
 * its session (Forerunner starting there again ends it as interrupted), never "keeps running".
 */
export function goneComputerSentence(
  seen: Pick<ElsewhereSeen, "lastSeen">,
  clock: { timezone?: string | undefined; nowMs: number },
): string {
  const when = seen.lastSeen
    ? `was last seen ${lastSeenWords(seen.lastSeen, clock)}`
    : "has not been seen";
  return `Your other computer ${when}: its session ends when Forerunner starts there again, or goes on if it wakes.`;
}

/** The run bar's and the Sessions row's words for it: "on your other computer, last seen at 09:05". */
export function goneComputerWhat(
  seen: Pick<ElsewhereSeen, "lastSeen">,
  clock: { timezone?: string | undefined; nowMs: number },
): string {
  return seen.lastSeen
    ? `on your other computer, last seen ${lastSeenWords(seen.lastSeen, clock)}`
    : OTHER_COMPUTER_NOT_SEEN_WHAT;
}

/**
 * w8h-own-devices-rest (W8g-od2-sessionpage): the session page's status for a session whose
 * computer is gone, in the run bar's words: "On your other computer, last seen at 09:05" (never
 * "Working": nothing here knows it works).
 */
export function goneComputerStatus(
  seen: Pick<ElsewhereSeen, "lastSeen">,
  clock: { timezone?: string | undefined; nowMs: number },
): string {
  const what = goneComputerWhat(seen, clock);
  return `${what.charAt(0).toUpperCase()}${what.slice(1)}`;
}

/** What a task a dead session held reads after the recovery (the task's reason). */
export const INTERRUPTED_TASK_REASON = "Forerunner closed while it ran";

/** The session's one-line result after the recovery. */
export function interruptedSummary(
  titles: readonly string[],
  begun: readonly string[] = [],
): string {
  if (titles.length === 0) return "Interrupted: Forerunner closed while this session ran.";
  return `Interrupted: Forerunner closed while this session ran. ${readyAgainWords(titles, begun)}`;
}

/** '"X" is ready again: its work so far is kept.' (`begun`: the ones with half-done work). */
export function readyAgainWords(titles: readonly string[], begun: readonly string[]): string {
  const ready = `${namesOf(titles)} ${titles.length === 1 ? "is" : "are"} ready again`;
  if (!begun.length) return `${ready}.`;
  if (titles.length === 1) return `${ready}: its work so far is kept.`;
  return `${ready}. The work so far on ${namesOf(begun)} is kept.`;
}

/**
 * w8j-quit-wait: what a restart says of a task whose run kept its work on this computer for the
 * review the end cut (the runner keeps it ahead of its push, W8i-ma-quitpush): Quit, Quit now or
 * a power cut while the push was under way or after it. The next Start reviews that work with no
 * specialist call, and pushes it and opens its pull request when GitHub does not have it yet.
 * '"X" keeps its work on this computer; your next Start reviews it without running it again.'
 * w8j-plain-words (W8j-rvquit-prword): when the push finished while Quit waited and
 * the pull request opened, the same sentence names it: '"X" keeps its work in pull request #7;
 * ...'; before, it said only "on this computer" though #7 was open.
 */
export function keptHereSentence(
  kept: readonly (string | Pick<TaskRow, "title" | "pr_url">)[],
): string {
  const rows = kept.map((k) => (typeof k === "string" ? { title: k, pr_url: null } : k));
  const titles = rows.map((r) => r.title);
  const one = titles.length === 1;
  const it = one ? "it" : "them";
  return `${namesOf(titles)} ${one ? "keeps its" : "keep their"} work ${keptWhere(rows)}; your next Start reviews ${it} without running ${it} again.`;
}

/**
 * U-111 (W8j-lce-stopkept-words): the same sentence after Stop now cut a task whose work was
 * finished and kept for its review, about the task the stop's log line already names ('Stopped
 * by you during "X". It keeps its work on this computer; your next Start reviews it without
 * running it again.'). Before, that line said only 'It is ready again.', as for a task whose
 * work was cut off, though the next Start only reviews it.
 */
export function keptItSentence(kept: Pick<TaskRow, "pr_url">): string {
  return `It keeps its work ${keptWhere([kept])}; your next Start reviews it without running it again.`;
}

/** Where kept work is: on this computer, in its pull request, or both (`keptHereSentence`). */
function keptWhere(rows: readonly Pick<TaskRow, "pr_url">[]): string {
  const prs = rows
    .map((r) => /\/pull\/(\d+)(?:[/?#]|$)/.exec(r.pr_url ?? "")?.[1])
    .filter((n): n is string => n !== undefined)
    .map((n) => `#${n}`);
  const shown = prs.length > 3 ? [...prs.slice(0, 3), `${prs.length - 3} more`] : prs;
  const prList = `pull request${prs.length > 1 ? "s" : ""} ${
    shown.length <= 1 ? shown.join("") : `${shown.slice(0, -1).join(", ")} and ${shown.at(-1)}`
  }`;
  return prs.length === 0
    ? "on this computer"
    : prs.length === rows.length
      ? `in ${prList}`
      : `on this computer, with ${prList} open`;
}

/**
 * w8j-plain-words (W8j-rvquit-staleupdate, review NB7 of w8j-quit-wait): a restart's Update
 * replaces the earlier restarts' Updates of the same project that are about the same tasks. After
 * a second Quit the Inbox kept both, and the older one was stale ('"X" keeps its work on this
 * computer; ...' above '"X" keeps its work in pull request #7; ...'). An older Update is removed
 * only when every task of the project it names is named in the new one: one about another task
 * stays, and so does one whose names are cut ("and 2 more") or that names no task ("Nothing was
 * left half done."). The names are the titles as `namesOf` quotes them.
 */
async function replaceOlderUpdates(
  store: StateStore,
  humanId: string,
  projectIds: readonly (string | null)[],
  sent: Pick<MessageRow, "id" | "body">,
): Promise<void> {
  for (const projectId of projectIds) {
    if (!projectId) continue;
    const older = (
      await store.message.list(
        { to_human_id: humanId, project_id: projectId, type: "info" },
        {
          limit: 500,
        },
      )
    ).filter((m) => m.id !== sent.id && m.body.startsWith(INTERRUPTED_UPDATE_LEAD));
    if (!older.length) continue;
    const quotedTitles = [
      ...new Set(
        (await store.task.forProject(projectId, {}, { limit: 10_000 })).map((t) => `"${t.title}"`),
      ),
    ];
    for (const m of older) {
      if (/ and \d+ more\b/.test(m.body)) continue;
      const named = quotedTitles.filter((q) => m.body.includes(q));
      if (named.length && named.every((q) => sent.body.includes(q)))
        await store.message.delete(m.id);
    }
  }
}

/** "X", "X" and "Y", "X", "Y" and 2 more (writing rules §5.5). */
export function namesOf(titles: readonly string[], max = 3): string {
  const quoted = titles.map((t) => `"${t}"`);
  if (quoted.length <= 1) return quoted.join("");
  if (quoted.length <= max)
    return `${quoted.slice(0, -1).join(", ")} and ${quoted[quoted.length - 1]}`;
  return `${quoted.slice(0, max).join(", ")} and ${quoted.length - max} more`;
}

export interface RecoveryDeps {
  store: StateStore;
  clock: Clock;
  /** The agents of this install whose sessions may be ghosts (the human's own). */
  agentIds: readonly string[];
  /** Who hears about it (the Update). */
  humanId: string;
  /** The principal: the Update's sender. */
  principalId: string;
  /** Whether a session still runs in this process; at daemon start nothing does. */
  isLive?: (sessionId: string) => boolean;
  /** This daemon's device row, when it has one: a row another device ran is left alone. */
  deviceId?: string | null;
  /**
   * W8-own-4: the device row this runtime claims tasks as. A dead session's claim is released
   * only when this runtime holds it: the same agent's claim on another of the person's devices
   * (the cloud runner) belongs to a run this install never had.
   */
  claimDeviceId?: string | null;
  /**
   * ADR 0131: keeps what the task's run had written when the app died in it, for its next run to go
   * on from, and says which files (`PrTaskExecutor.keepCutShortWork`).
   */
  keepCutShortWork?: (task: TaskRow) => Promise<string[]>;
  /**
   * ADR 0136: the files on which what the task had done beside another one no longer fitted the
   * folder: it was not added, and the session's end says so.
   */
  clashedWithTheFolder?: (taskId: string) => string[];
}

export interface RecoveredSession {
  session: SessionRow;
  tasks: TaskRow[];
  /** w8j-quit-wait: the tasks whose work its runs kept on this computer (`keptHere`). */
  kept: TaskRow[];
  /** Of `tasks`, the ones with half-done work its next run goes on from (ADR 0131). */
  begun: TaskRow[];
}

/** Whether a session row is the intake's planning call (ADR 0055), which has its own close. */
export function isIntakeSession(s: Pick<SessionRow, "plan">): boolean {
  const plan = s.plan as { intake?: unknown } | null;
  return !!plan && typeof plan === "object" && !Array.isArray(plan) && !!plan.intake;
}

/**
 * End one session row nothing runs any more: status `stopped`, the stop reason, the result
 * line and `ended_at`; its running run rows closed; the tasks it held back to ready. Returns
 * the tasks put back. Safe to call on a row that ended meanwhile (it is left as it is).
 */
export async function endDeadSession(
  deps: Pick<RecoveryDeps, "store" | "clock" | "keepCutShortWork" | "clashedWithTheFolder">,
  row: SessionRow,
  opts: {
    stopReason: string;
    taskReason: string;
    summary?: (titles: string[], begun: string[]) => string;
    /** W8-own-4: release only the claims this runtime holds (see RecoveryDeps.claimDeviceId). */
    claimDeviceId?: string | null;
    /**
     * w8j-quit-wait: the session ran on this computer (the start's own recovery), so a task whose
     * run kept its work for its review is named as kept here (`keptHereSentence`), not as ready
     * again or not at all.
     */
    keptHere?: boolean;
  },
): Promise<RecoveredSession | null> {
  const { store, clock } = deps;
  const logger = log("session-recovery");
  const fresh = await store.session.get(row.id);
  if (!fresh || !["running", "paused", "planned"].includes(fresh.status)) return null;
  // Runs of the session that never ended: closed, so run history and the cost view see an end.
  for (const r of await store.run.forSession(row.id)) {
    if (r.outcome !== "running") continue;
    try {
      await store.run.patch(r.id, { outcome: "killed" });
    } catch (e) {
      logger.warn("interrupted run not closed", { runId: r.id, error: errorMessage(e) });
    }
  }
  // The tasks this session held: those its runs worked on, and those its agent still claims
  // in the session's project (a claim the dead process can never renew or release).
  const runTaskIds = new Set(
    (await store.run.forSession(row.id)).map((r) => r.task_id).filter((id): id is string => !!id),
  );
  const held = (await store.task.claimedBy(row.agent_id)).filter(
    (t) =>
      (runTaskIds.has(t.id) || !row.project_id || t.project_id === row.project_id) &&
      (!t.claimed_device ||
        opts.claimDeviceId === undefined ||
        t.claimed_device === opts.claimDeviceId),
  );
  // And a task its runs worked on that was being reviewed, claimed or not (L-1, live check of
  // phase C): Quit stops every run and releases every claim (`POST /shutdown`), and releasing
  // the claim of a task in review leaves it in review. When the process ended before the
  // session put it back, the claim alone missed it, and it read "Being reviewed" for good: no
  // review runs once the session that ran it is gone, and no session plans a task in review.
  const reviewing: TaskRow[] = [];
  for (const id of runTaskIds) {
    if (held.some((t) => t.id === id)) continue;
    const t = await store.task.get(id);
    if (t?.status === "in_review" && (t.claimed_by ?? row.agent_id) === row.agent_id)
      reviewing.push(t);
  }
  const tasks: TaskRow[] = [];
  for (const t of [...held, ...reviewing]) {
    try {
      const released = t.claimed_by
        ? await store.task.releaseClaim(
            t.id,
            row.agent_id,
            opts.taskReason,
            t.claimed_device ?? null,
          )
        : t;
      const back = await reviewBackToReady(store, released, row.agent_id, opts.taskReason);
      if (back) tasks.push(back);
    } catch (e) {
      logger.warn("interrupted task not released", { taskId: t.id, error: errorMessage(e) });
    }
  }
  // w8j-quit-wait: the tasks its runs worked on whose work is kept on this computer for the
  // review the end cut (kept ahead of the push, W8i-ma-quitpush). Quit's stop gave them back
  // before the process ended, so nothing above names them, and the Update said "Nothing was left
  // half done." though the next Start finishes their work: it reviews it with no specialist call
  // (and pushes it and opens its pull request when the push was cut). A task put back above that
  // keeps its work is named once, as kept.
  // w8j-plain-words (W8j-rvquit-staleupdate, bench walk): and a task put back whose work an
  // earlier session kept: the next Start's review-only pass claims it and the critic reads the
  // kept work, with no work run of its own, and a hard end then said it "is ready again" in the
  // Update that took the place of the one saying where its work is. The next Start still reviews
  // it without running it again.
  const kept: TaskRow[] = [];
  if (opts.keptHere) {
    for (const id of new Set([...runTaskIds, ...tasks.map((t) => t.id)])) {
      const t = tasks.find((x) => x.id === id) ?? (await store.task.get(id).catch(() => undefined));
      if (!t || t.status === "done" || t.status === "cancelled") continue;
      if (await reviewWaitsFor(store, t).catch(() => false)) kept.push(t);
    }
  }
  const begun: { task: TaskRow; files: string[] }[] = [];
  for (const t of tasks) {
    if (kept.some((k) => k.id === t.id)) continue;
    try {
      const files = (await deps.keepCutShortWork?.(t)) ?? [];
      if (files.length) begun.push({ task: t, files });
    } catch (e) {
      logger.warn("the work of a run cut short was not kept", {
        taskId: t.id,
        error: errorMessage(e),
      });
    }
  }
  const titles = tasks.filter((t) => !kept.some((k) => k.id === t.id)).map((t) => t.title);
  const said = (opts.summary ?? interruptedSummary)(
    titles,
    begun.map((b) => b.task.title),
  );
  const clashed = tasks.flatMap((t) => {
    const files = deps.clashedWithTheFolder?.(t.id) ?? [];
    return files.length ? [clashLine(t.title, files, "no")] : [];
  });
  const summary = [said, ...(kept.length ? [keptHereSentence(kept)] : []), ...clashed].join(" ");
  // What the session did before it died (the leftovers of wave 7): the tasks its runs worked on
  // that are done now, and what it spent (the cost ledger's rows for it, else the row's own
  // count). Before, its end said "nothing done. $0.00." whatever it had finished.
  const done: TaskRow[] = [];
  for (const id of runTaskIds) {
    const t = await store.task.get(id).catch(() => undefined);
    if (t?.status === "done") done.push(t);
  }
  const booked = await store.costLedger.sum({ sessionId: fresh.id }).catch(() => null);
  const spentUsdMicro = booked && booked.entries > 0 ? booked.usd_micro : fresh.spent_usd_micro;
  // What it did, named, on its own row (d1109-sessions, ADR 0116), and the last moment it
  // worked: the last line it logged before this end. A session that died on Friday and is ended
  // on Monday worked until Friday; its length is not the time Forerunner was closed.
  const outcome = endedOutcome({
    stopReason: opts.stopReason,
    done,
    released: tasks,
    spentUsdMicro,
  });
  const lastEvent = (await store.event.list(fresh.id, 0, 100_000).catch(() => [])).at(-1);
  const lastWorkedAt = lastEvent?.created_at ?? fresh.started_at ?? fresh.created_at;
  const handoff = {
    ...((fresh.handoff as Record<string, unknown> | null) ?? {}),
    stop_reason: opts.stopReason,
    released: tasks.map((t) => t.id),
    outcome,
    last_worked_at: lastWorkedAt,
  };
  // w8f-own-devices (W8e-left-34): a session the restart finds interrupted ended when it last
  // worked (Friday), not at the restart (Monday): its ended_at and its session.ended line say
  // so. A person's Stop of a dead session ends it at the press.
  const endedAt = opts.stopReason === INTERRUPTED_STOP_REASON ? lastWorkedAt : clock.nowIso();
  // The row's spend is the ledger's too, as the runner's own end writes it: the live counter
  // misses what only the ledger books (the critic's review), and the session page's "Spent of
  // this session's budget" and the session lists read the row (the fix-up of R-recovery: the
  // page read $0.00 above an end line of $0.01).
  const settled =
    booked && booked.entries > 0 && booked.usd_micro !== fresh.spent_usd_micro
      ? await store.session.update(fresh.id, fresh.version, { spent_usd_micro: booked.usd_micro })
      : fresh;
  // What each cut run had changed, as the runner says it at a run's end: the session's page lists
  // it, and the task's next run is told of it.
  for (const b of begun)
    await store.event.append(
      fresh.id,
      TASK_FILES_EVENT,
      { taskId: b.task.id, files: b.files } as never,
      0,
      opts.stopReason === INTERRUPTED_STOP_REASON ? { createdAt: endedAt } : {},
    );
  // `paused` and `planned` may move to `stopped` directly; so may `running`.
  const ended = await store.session.setStatus(settled.id, settled.version, "stopped", {
    summary,
    handoff: handoff as never,
    now: endedAt,
  });
  await store.event.append(
    fresh.id,
    "session.ended",
    {
      status: "stopped",
      stopReason: opts.stopReason,
      // W8e-left-34: the moment the session ended, which the log line shows (`eventView`'s `at`).
      endedAt,
      released: tasks.map((t) => ({ taskId: t.id, title: t.title })),
      // The end line's counts and money, as a session that ended by itself says them.
      completed: done.length,
      ...(begun.length ? { begun: begun.length } : {}),
      spentUsdMicro,
    } as never,
    0,
    // w8g-own-devices (W8f-left-12): the stored row says it too (its created_at), so a raw read
    // of the log (an export, the state service) never shows the restart as the end.
    opts.stopReason === INTERRUPTED_STOP_REASON ? { createdAt: endedAt } : {},
  );
  await recordLastSession(deps, ended, { summary, stopReason: opts.stopReason, outcome }).catch(
    (e: unknown) =>
      logger.warn("the interrupted session was not recorded as the project's last", {
        sessionId: fresh.id,
        error: errorMessage(e),
      }),
  );
  return { session: ended, tasks, kept, begun: begun.map((b) => b.task) };
}

/** What a session a dead process left did: the tasks it finished, those it put back, its spend. */
function endedOutcome(facts: {
  stopReason: string;
  done: readonly TaskRow[];
  released: readonly TaskRow[];
  spentUsdMicro: number;
}): LastSessionOutcome {
  const named = (t: TaskRow) => ({ id: t.id, title: t.title });
  return {
    done: facts.done.map(named),
    failed: [],
    needsYou: [],
    leftOver: facts.released.map(named),
    waiting: [],
    waitingForDocker: [],
    stopReason: facts.stopReason,
    spentUsdMicro: facts.spentUsdMicro,
  };
}

/**
 * The project's last session (`summary_cache.last_session`, the Overview's "Last session") is
 * the one that ended here, unless a later one of the project already ended (the leftovers of
 * wave 7: only the live runner wrote it, so after a crash the Overview read "No session yet"
 * though the session had done work). Its outcome holds what it did and what it left ready.
 */
async function recordLastSession(
  deps: Pick<RecoveryDeps, "store" | "clock">,
  session: SessionRow,
  facts: { summary: string; stopReason: string; outcome: LastSessionOutcome },
): Promise<void> {
  const { store, clock } = deps;
  if (!session.project_id) return;
  const project = await store.project.get(session.project_id);
  if (!project) return;
  const cache = (project.summary_cache ?? {}) as Record<string, unknown>;
  const last = cache.last_session as { ended_at?: unknown } | undefined;
  const lastEnded = typeof last?.ended_at === "string" ? last.ended_at : null;
  // A session of the project that ended after this one started is newer news.
  if (lastEnded && session.started_at && lastEnded > session.started_at) return;
  const outcome = facts.outcome;
  await store.project.patch(project.id, {
    summary_cache: {
      ...cache,
      last_session: {
        id: session.id,
        ended_at: session.ended_at ?? clock.nowIso(),
        summary: facts.summary,
        stop_reason: facts.stopReason,
        outcome,
      },
    } as never,
  });
}

/**
 * A released task that was being reviewed when its session ended without a verdict (phase C
 * review): releasing a claim puts back only a claimed or running task, so it stayed "Being
 * reviewed" for good, while the session's result said it was ready again, and no session plans
 * a task in review. It goes back to ready, as a stopped review does in a live session (design
 * §4.9, §4.10), unless a card waits on the person for it (its review failed, or a finding is
 * still open): then it stays, and null says it is not ready again. Any other task is returned
 * as it is.
 */
async function reviewBackToReady(
  store: StateStore,
  t: TaskRow,
  agentId: string,
  reason: string,
): Promise<TaskRow | null> {
  if (t.status !== "in_review") return t;
  const open = await store.humanRequest.list({ task_id: t.id, status: "open" } as never, {
    limit: 20,
  });
  if (open.some(holdsTask)) return null;
  return store.task.restoreStatus(t.id, t.version, "in_review", reason, { agentId });
}

/**
 * w8f-own-devices (W8e-left-33): lapsed claims back to ready, read by the one start check
 * before its ready count (before, only a session's start released them, so a lapsed claim could
 * leave Start with nothing to run). `expireClaims` releases claimed and in-progress tasks whose
 * claim nobody renewed; an in_review task whose claim lapsed (the device reviewing it never came
 * back) goes back to ready as a stopped review does (`reviewBackToReady`: it stays while a card
 * waits on the person for it). The person's agents' claims only.
 */
export async function lapseClaims(deps: {
  store: StateStore;
  clock: Pick<Clock, "now">;
  agentIds: readonly string[];
}): Promise<TaskRow[]> {
  const now = deps.clock.now();
  const released = await deps.store.task.expireClaims(now);
  for (const agentId of deps.agentIds) {
    for (const t of await deps.store.task.claimedBy(agentId)) {
      const expires = t.claim_expires ? Date.parse(t.claim_expires) : Number.NaN;
      if (t.status !== "in_review" || !(expires < now)) continue;
      const back = await reviewBackToReady(deps.store, t, agentId, LAPSED_REVIEW_REASON);
      if (back) released.push(back);
    }
  }
  return released;
}

/** The task's reason when its review's claim lapsed (as `expireClaims` words its own). */
export const LAPSED_REVIEW_REASON = "claim expired";

/**
 * The startup recovery: every running or paused work session of this install's agents that
 * nothing runs is ended as interrupted (see the module comment). One Update per recovery, not
 * per session. Returns what was ended.
 */
export async function recoverInterruptedSessions(deps: RecoveryDeps): Promise<RecoveredSession[]> {
  const { store } = deps;
  const logger = log("session-recovery");
  const out: RecoveredSession[] = [];
  for (const agentId of deps.agentIds) {
    for (const s of await store.session.active(agentId)) {
      if (deps.isLive?.(s.id)) continue;
      if (isIntakeSession(s)) continue;
      // W8e-left-26: only this install's rows; the cloud runner's and another device's stay.
      if (!sessionOfThisDevice(s, deps.deviceId)) continue;
      try {
        const ended = await endDeadSession(deps, s, {
          stopReason: INTERRUPTED_STOP_REASON,
          taskReason: INTERRUPTED_TASK_REASON,
          claimDeviceId: deps.claimDeviceId,
          keptHere: true,
        });
        if (ended) out.push(ended);
      } catch (e) {
        logger.warn("interrupted session not ended", { sessionId: s.id, error: errorMessage(e) });
      }
    }
  }
  // The person hears about their own work only: a background job's row on no project (the
  // critic's monthly calibration) is ended so it holds nothing, without an Update that would
  // read "Your last session was interrupted" for a session the person never started.
  const theirs = out.filter((r) => r.session.project_id !== null);
  if (theirs.length) {
    // w8j-quit-wait: a task whose work is kept on this computer is named as kept, once.
    const kept = theirs.flatMap((r) => r.kept);
    const titles = theirs.flatMap((r) =>
      r.tasks.filter((t) => !r.kept.some((k) => k.id === t.id)).map((t) => t.title),
    );
    const projectIds = [...new Set(theirs.map((r) => r.session.project_id))];
    const said = [
      ...(titles.length > 0
        ? [
            readyAgainWords(
              titles,
              theirs.flatMap((r) => r.begun.map((t) => t.title)),
            ),
          ]
        : []),
      ...(kept.length > 0 ? [keptHereSentence(kept)] : []),
    ];
    const names: string[] = [];
    for (const id of projectIds) {
      const name = id ? (await store.project.get(id))?.name : null;
      if (name) names.push(name);
    }
    const on = names.length ? `On ${names.join(" and ")}, ` : "";
    const nothing = `${on ? "n" : "N"}othing was left half done.`;
    const body = `${INTERRUPTED_UPDATE_LEAD} ${on}${said.length > 0 ? said.join(" ") : nothing}`;
    const sent = await store.message.send({
      from_agent_id: deps.principalId,
      to_human_id: deps.humanId,
      project_id: projectIds.length === 1 ? (projectIds[0] ?? null) : null,
      type: "info",
      body,
      requires_ack: false,
      author_agent: deps.principalId,
    });
    await replaceOlderUpdates(store, deps.humanId, projectIds, sent).catch((e: unknown) =>
      logger.warn("older interrupted Updates not replaced", { error: errorMessage(e) }),
    );
  }
  if (out.length)
    logger.warn("interrupted sessions ended at start", {
      sessions: out.map((r) => r.session.id),
      tasks: out.flatMap((r) => r.tasks.map((t) => t.id)),
    });
  return out;
}
