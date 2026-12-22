import { type Clock, ForerunnerError } from "@forerunner/platform";
import { budgetAt, budgetWrite } from "../budget-chf.ts";
import type { Database, Row } from "../db/types.ts";
import { ENTITIES, type EntityDef } from "../schema.ts";
import type { TaskRow, TaskStatus } from "../types.ts";
import { assertTransition, TASK_TRANSITIONS } from "../workflow.ts";
import { type Actor, type ListOptions, Repository } from "./base.ts";
import type { StoreRate } from "./project.ts";
import type { FindingRepo } from "./review.ts";

export type ClaimResult =
  | { ok: true; task: TaskRow }
  | {
      ok: false;
      reason: "held_by";
      holder: string;
      /** The device row of the runtime holding it (W8-own-4); null for a claim with none. */
      holderDevice: string | null;
      expires: string | null;
    }
  | { ok: false; reason: "not_claimable"; status: TaskStatus }
  | { ok: false; reason: "version_conflict"; version: number };

/**
 * w8-own-devices (W8-own-4, D-W8-42, ADR 0123): a claim's holder is the agent AND the runtime
 * that holds it (`claimed_device`, the device row of the desktop or the cloud runner), because
 * one person's desktop and cloud runner run as the same principal agent. A runtime with no
 * device row of its own holds with `null`. `undefined` (a caller that names no runtime: a
 * person's stop, a test) checks the agent only.
 */
export type ClaimDevice = string | null | undefined;

/** SQL that matches the row's `claimed_device` to one parameter, NULL equal to NULL. */
const SAME_DEVICE_SQL = `COALESCE("claimed_device", '') = COALESCE(?, '')`;

/** True when `row` is held by `agentId` from `deviceId` (`undefined`: the agent alone). */
export function heldBy(
  row: Pick<TaskRow, "claimed_by" | "claimed_device">,
  agentId: string,
  deviceId: ClaimDevice,
): boolean {
  if (row.claimed_by !== agentId) return false;
  return deviceId === undefined || (row.claimed_device ?? null) === (deviceId ?? null);
}

/** States in which a claim may be held. */
const CLAIMABLE: readonly TaskStatus[] = ["ready", "claimed", "in_progress"];
/** Statuses that keep the claim when transitioned to. */
const KEEPS_CLAIM: readonly TaskStatus[] = ["claimed", "in_progress", "in_review"];
/**
 * Statuses only an agent's claim puts a task in. A person moving a task there left it with no
 * holder and no expiry: no session would pick it up and nothing returned it to ready.
 */
export const AGENT_ONLY_STATUSES: readonly TaskStatus[] = ["claimed", "in_progress"];
/** Statuses a reopened task goes back to as they were; from any other it goes to `ready`. */
export const REOPEN_STATUSES: readonly TaskStatus[] = ["draft", "ready", "needs_human", "failed"];
/** Statuses an undo restores as `ready`: only an agent's session puts a task there. */
const RESTORED_AS_READY: readonly TaskStatus[] = ["claimed", "in_progress", "in_review"];

/**
 * Why a task cannot be closed, in words a person reads (an Undo's "Not undone: …" line): its
 * title, never its id, and the number as a plural (design §5).
 */
export function openFindingsWords(title: string, count: number): string {
  return `"${title}" still has ${count === 1 ? "1 open finding" : `${count} open findings`} from the critic, so it cannot be closed`;
}
/** Statuses in which a person may edit a task (design §3.5: Draft/Ready/Waiting/Failed/Paused). */
export const EDITABLE_STATUSES: readonly TaskStatus[] = ["draft", "ready", "needs_human", "failed"];

/**
 * Statuses whose reason and author say why the task waits ("Failed: tried 4 times", an agent's
 * pause, "Paused by you"): a change that leaves the status as it is (an edit, what it waits
 * for) keeps them, so the task still reads as it did; the change log records the change.
 */
export const STATUS_EXPLAINED_BY_REASON: readonly TaskStatus[] = ["needs_human", "failed"];

/**
 * w8i-words-nc (W8h-ct8-waitkept, never cut): the reasons a session writes on a ready task that
 * waits for something outside it: it could not begin because GitHub did not answer (the
 * runtime's `GITHUB_WAIT_REASON`), or it waits for a Claude credential (`CREDENTIAL_WAIT_REASON`).
 * The row reads "Waiting for GitHub" (or "Waiting for Claude") from it, and "Start a session by
 * itself" starts nothing for a task that only waits for GitHub. A change that keeps the status (an
 * edit, what it waits for) keeps such a reason: before, the person's reason replaced it, so the
 * row read "Ready" while GitHub had not answered and the setting counted it as work a session
 * starts for. The strings are the runtime's (a runtime test asserts they are the same).
 */
export const READY_WAIT_REASONS: readonly string[] = [
  "waits for GitHub to answer: back to ready",
  "waits for a Claude credential: back to ready",
];

/** The reason and author a change that keeps the status writes on the row. */
function changeAuthor(
  current: TaskRow,
  reason: string,
  actor: Actor,
): Pick<TaskRow, "reason" | "author_agent" | "author_human"> {
  if (STATUS_EXPLAINED_BY_REASON.includes(current.status))
    return {
      reason: current.reason,
      author_agent: current.author_agent,
      author_human: current.author_human,
    };
  // W8h-ct8-waitkept: the wait stays; the change is the person's (the change log records it).
  const kept = current.status === "ready" && READY_WAIT_REASONS.includes(current.reason);
  return {
    reason: kept ? current.reason : reason,
    author_agent: actor.agentId ?? null,
    author_human: actor.humanId ?? null,
  };
}

/**
 * Where a cancelled task reopens to (U-061): the status it had before the cancel when a person
 * can set it, else `ready`, so a session plans it again (an agent's `claimed`, `in_progress`
 * or `in_review` needs a session's claim).
 */
export function reopenTarget(previous: TaskStatus): TaskStatus {
  return REOPEN_STATUSES.includes(previous) ? previous : "ready";
}

/** A dependency a ready task still waits on: the task it names, or null when no such task exists. */
export interface WaitsOn {
  id: string;
  title: string | null;
  status: TaskStatus | null;
}

/** A ready task that cannot run yet, and what it waits on (U-040). */
export interface WaitingTask {
  task: TaskRow;
  waitsOn: WaitsOn[];
}

/**
 * Dependency states a task never leaves by itself: a task that waits on one is stuck until a
 * person changes its dependencies or moves the other task (U-040). A missing task (deleted, a
 * typo kept from before the check) is stuck too.
 */
export const STUCK_DEPENDENCY_STATUSES: readonly TaskStatus[] = ["cancelled", "failed"];

/**
 * Tasks: the workflow graph, atomic claims with expiry, dependency-aware readiness and
 * the "no close with open findings" rule.
 */
export class TaskRepo extends Repository<TaskRow> {
  constructor(
    db: Database,
    clock: Clock,
    private readonly findings: FindingRepo,
    private readonly rate: StoreRate = () => null,
  ) {
    super(db, ENTITIES.task as EntityDef, clock);
  }

  /**
   * w8j-chf-budgets (ADR 0008's amendment of 2026-12-03): a task's budget is its CHF figure,
   * `budget_chf_micro`; every row read builds `budget_usd_micro` from it at the store's rate of
   * the day (`budgetAt`), so the planner, the runner, the budget card and the Tasks tab all read
   * the USD a typed CHF budget allows today.
   */
  protected override decode(row: Row): TaskRow {
    const t = super.decode(row);
    if (!(t.budget_chf_micro > 0)) return t;
    const at = budgetAt(t, this.rate());
    return at.usdMicro === t.budget_usd_micro ? t : { ...t, budget_usd_micro: at.usdMicro };
  }

  /** A write that names one budget figure stores the other (`budgetWrite`). */
  override insert(input: Record<string, unknown>): Promise<TaskRow> {
    return super.insert(budgetWrite(input, this.rate()));
  }

  override updateWhere(
    patch: Partial<TaskRow>,
    whereSql: string,
    whereParams: unknown[],
    extra: { set: string[]; params: unknown[] } = { set: [], params: [] },
  ): Promise<TaskRow[]> {
    return super.updateWhere(budgetWrite(patch, this.rate()), whereSql, whereParams, extra);
  }

  /**
   * Adds `usdMicro` to the task's spent figure (`actual_cost_usd_micro`) in one statement, so
   * two additions landing together (a run's cost after it returned, and the tail a stopped
   * run reported later) both count (leftovers7-tailrun TR-13). The ledger stays the truth;
   * this is the task's own counter, as `session.recordSpend` is the session's.
   */
  async addCost(id: string, usdMicro: number): Promise<TaskRow> {
    // W15-21: the spend is booked after every model call while a task runs, so it does not bump
    // the row's version: a person's action sent with the version they read (Pause, Edit, Cancel
    // in the drawer) never meets version_conflict because a call was booked meanwhile.
    const [row] = await this.rows(
      `UPDATE ${this.qt} SET "actual_cost_usd_micro" = "actual_cost_usd_micro" + ?, "updated_at" = ? WHERE "id" = ? RETURNING *`,
      [Math.max(0, Math.round(usdMicro)), this.clock.nowIso(), id],
    );
    if (!row) return this.mustGet(id);
    return row;
  }

  /**
   * W1 (ADR 0127): whether the task's work is in the project's folder (`folder_work`). Written
   * while the task runs, so, as `addCost`, it bumps no version.
   */
  async setFolderWork(id: string, state: TaskRow["folder_work"]): Promise<void> {
    await this.rows(
      `UPDATE ${this.qt} SET "folder_work" = ?, "updated_at" = ? WHERE "id" = ? RETURNING "id"`,
      [state, this.clock.nowIso(), id],
    );
  }

  /**
   * Claim in ONE atomic update: succeeds when the task is unclaimed, held by the same
   * agent from the same runtime (`opts.deviceId`, W8-own-4), or the previous claim has expired,
   * and the task is ready / claimed / in_progress. A ready task becomes claimed; an in_progress
   * task keeps its status (re-claim by holder). The claim records the runtime's device row
   * (`claimed_device`, NULL without one): the same agent on another of the person's devices
   * cannot take a live claim, only a lapsed one.
   */
  async claim(
    taskId: string,
    agentId: string,
    ttlMs: number,
    now: number = this.clock.now(),
    opts: { expectedVersion?: number; reason?: string; deviceId?: string | null } = {},
  ): Promise<ClaimResult> {
    const deviceId = opts.deviceId ?? null;
    const nowIso = new Date(now).toISOString();
    const expires = new Date(now + Math.max(0, ttlMs)).toISOString();
    const versionSql = opts.expectedVersion === undefined ? "" : ' AND "version" = ?';
    const versionParams = opts.expectedVersion === undefined ? [] : [opts.expectedVersion];
    const rows = await this.rows(
      `UPDATE ${this.qt}
         SET "claimed_by" = ?, "claimed_device" = ?, "claim_expires" = ?,
             "status" = CASE WHEN "status" = 'ready' THEN 'claimed' ELSE "status" END,
             "updated_at" = ?, "version" = "version" + 1, "author_agent" = ?, "reason" = ?
       WHERE "id" = ?
         AND ("claimed_by" IS NULL OR ("claimed_by" = ? AND ${SAME_DEVICE_SQL}) OR "claim_expires" IS NULL OR "claim_expires" < ?)
         AND "status" IN ('ready', 'claimed', 'in_progress')${versionSql}
       RETURNING *`,
      [
        agentId,
        deviceId,
        expires,
        this.clock.nowIso(),
        agentId,
        opts.reason ?? "claimed",
        taskId,
        agentId,
        deviceId,
        nowIso,
        ...versionParams,
      ],
    );
    const task = rows[0];
    if (task) return { ok: true, task };
    const current = await this.mustGet(taskId);
    if (opts.expectedVersion !== undefined && current.version !== opts.expectedVersion) {
      return { ok: false, reason: "version_conflict", version: current.version };
    }
    if (!CLAIMABLE.includes(current.status))
      return { ok: false, reason: "not_claimable", status: current.status };
    return {
      ok: false,
      reason: "held_by",
      holder: current.claimed_by ?? "",
      holderDevice: current.claimed_device ?? null,
      expires: current.claim_expires,
    };
  }

  /**
   * Extend the holder's claim. Throws claim_conflict when `agentId` from `deviceId` (W8-own-4;
   * `undefined` checks the agent alone) is not the holder: another of the person's runtimes took
   * the claim after it lapsed, although the agent id is the same. A task under review keeps its
   * claim too (`KEEPS_CLAIM`), and its runtime renews it for as long as the critic reviews
   * (w8g-own-devices, W8f-left-7): before, only a claimed or running task could be renewed, so
   * a review longer than the claim's TTL lapsed and a start check put the task back to ready.
   */
  async renewClaim(
    taskId: string,
    agentId: string,
    ttlMs: number,
    now: number = this.clock.now(),
    deviceId?: ClaimDevice,
  ): Promise<TaskRow> {
    const expires = new Date(now + Math.max(0, ttlMs)).toISOString();
    const deviceSql = deviceId === undefined ? "" : ` AND ${SAME_DEVICE_SQL}`;
    const [row] = await this.updateWhere(
      { claim_expires: expires },
      `"id" = ? AND "claimed_by" = ?${deviceSql} AND "status" IN ('claimed', 'in_progress', 'in_review')`,
      deviceId === undefined ? [taskId, agentId] : [taskId, agentId, deviceId],
    );
    if (row) return row;
    const current = await this.mustGet(taskId);
    throw new ForerunnerError("claim_conflict", `task ${taskId} is not held by ${agentId}`, {
      details: {
        taskId,
        holder: current.claimed_by,
        holderDevice: current.claimed_device ?? null,
        status: current.status,
      },
    });
  }

  /**
   * Give the claim back; a claimed or in_progress task returns to ready. With `deviceId`
   * (W8-own-4) only the claim this runtime holds is given back, never the same agent's claim
   * on another of the person's devices.
   */
  async releaseClaim(
    taskId: string,
    agentId: string,
    reason = "claim released",
    deviceId?: ClaimDevice,
  ): Promise<TaskRow> {
    const deviceSql = deviceId === undefined ? "" : ` AND ${SAME_DEVICE_SQL}`;
    const rows = await this.rows(
      `UPDATE ${this.qt}
         SET "claimed_by" = NULL, "claimed_device" = NULL, "claim_expires" = NULL,
             "status" = CASE WHEN "status" IN ('claimed', 'in_progress') THEN 'ready' ELSE "status" END,
             "updated_at" = ?, "version" = "version" + 1, "author_agent" = ?, "reason" = ?
       WHERE "id" = ? AND "claimed_by" = ?${deviceSql}
       RETURNING *`,
      [
        this.clock.nowIso(),
        agentId,
        reason,
        taskId,
        agentId,
        ...(deviceId === undefined ? [] : [deviceId]),
      ],
    );
    const row = rows[0];
    if (row) return row;
    const current = await this.mustGet(taskId);
    throw new ForerunnerError("claim_conflict", `task ${taskId} is not held by ${agentId}`, {
      details: {
        taskId,
        holder: current.claimed_by,
        holderDevice: current.claimed_device ?? null,
        status: current.status,
      },
    });
  }

  /**
   * Expire lapsed claims: claimed / in_progress tasks whose claim_expires is in the past go back
   * to ready. A `claimed` task nobody holds (a person clicked Claim, U-013) goes back too.
   */
  async expireClaims(now: number = this.clock.now()): Promise<TaskRow[]> {
    const lapsed = await this.rows(
      `UPDATE ${this.qt}
         SET "claimed_by" = NULL, "claimed_device" = NULL, "claim_expires" = NULL, "status" = 'ready',
             "updated_at" = ?, "version" = "version" + 1, "reason" = 'claim expired'
       WHERE "claimed_by" IS NOT NULL AND "claim_expires" < ? AND "status" IN ('claimed', 'in_progress')
       RETURNING *`,
      [this.clock.nowIso(), new Date(now).toISOString()],
    );
    const unheld = await this.rows(
      `UPDATE ${this.qt}
         SET "claim_expires" = NULL, "status" = 'ready',
             "updated_at" = ?, "version" = "version" + 1,
             "reason" = 'claimed by no agent: back to ready'
       WHERE "claimed_by" IS NULL AND "status" = 'claimed'
       RETURNING *`,
      [this.clock.nowIso()],
    );
    return [...lapsed, ...unheld];
  }

  /**
   * Move along the workflow graph with optimistic concurrency. Closing to done is refused
   * with ForerunnerError("findings_open") while open findings exist. Leaving an active state
   * clears the claim; failed -> ready counts an attempt.
   *
   * `opts.expectedHolder` (W8-own-4): a runtime's move of a task it claimed names itself, the
   * agent and its device row; the move is refused with claim_conflict when the task is held by
   * anyone else, the same agent on another of the person's devices included. The version check
   * makes the read and the write one step: a claim taken in between bumps the version.
   */
  async transition(
    id: string,
    expectedVersion: number,
    to: TaskStatus,
    reason: string,
    actor: Actor = {},
    opts: { expectedHolder?: { agentId: string; deviceId: string | null } } = {},
  ): Promise<TaskRow> {
    const current = await this.mustGet(id);
    const holder = opts.expectedHolder;
    if (holder && !heldBy(current, holder.agentId, holder.deviceId)) {
      throw new ForerunnerError("claim_conflict", `task ${id} is not held by ${holder.agentId}`, {
        details: {
          taskId: id,
          holder: current.claimed_by,
          holderDevice: current.claimed_device ?? null,
          status: current.status,
        },
      });
    }
    assertTransition(TASK_TRANSITIONS, "task", current.status, to);
    if (actor.humanId && !actor.agentId && AGENT_ONLY_STATUSES.includes(to)) {
      throw new ForerunnerError(
        "validation",
        `only an agent's session moves a task to ${to}; mark it ready and start a session`,
        { details: { taskId: id, status: current.status, to, reason: "agent_only_status" } },
      );
    }
    if (to === "done") {
      const open = await this.findings.openFor(id);
      if (open.length > 0) {
        throw new ForerunnerError("findings_open", openFindingsWords(current.title, open.length), {
          details: { taskId: id, findings: open.map((f) => f.id) },
        });
      }
    }
    const patch: Partial<TaskRow> = {
      status: to,
      reason,
      author_agent: actor.agentId ?? null,
      author_human: actor.humanId ?? null,
    };
    if (!KEEPS_CLAIM.includes(to)) {
      patch.claimed_by = null;
      patch.claimed_device = null;
      patch.claim_expires = null;
    }
    if (current.status === "failed" && to === "ready") patch.attempt = current.attempt + 1;
    return this.update(id, expectedVersion, patch);
  }

  /**
   * Reopen a cancelled or done task: the person's Reopen and Redo (U-080, design §3.5) and the
   * undo of a cancel (U-061), the ways out of `cancelled` and `done`, which the workflow graph
   * keeps terminal for every other move. The task goes to `reopenTarget(previous)` (`ready`
   * unless said) without a claim; any other status is refused.
   */
  async reopen(
    id: string,
    expectedVersion: number,
    previous: TaskStatus,
    reason: string,
    actor: Actor = {},
  ): Promise<TaskRow> {
    const current = await this.mustGet(id);
    if (current.status !== "cancelled" && current.status !== "done") {
      throw new ForerunnerError(
        "validation",
        `only a cancelled or done task can be reopened; this one is ${current.status}`,
        { details: { taskId: id, status: current.status } },
      );
    }
    return this.update(id, expectedVersion, {
      status: reopenTarget(previous),
      reason,
      claimed_by: null,
      claimed_device: null,
      claim_expires: null,
      author_agent: actor.agentId ?? null,
      author_human: actor.humanId ?? null,
    });
  }

  /**
   * Put a task back to the status it had before a person's change: the Undo of every action
   * on the Tasks tab (design §3.5: "every action has one Undo right after it"), which may lead
   * where the workflow graph has no edge (back to done after a Redo, to cancelled, to draft).
   * A status only an agent's claim sets (`claimed`, `in_progress`, `in_review`) is restored as
   * `ready`, without a claim; a session picks it up again. The version is checked. The caller
   * passes the reason and author the row had before the action, so the task reads as it did
   * ("Failed: tried 4 times", an agent's pause); the change log records the undo itself.
   * `attempt` puts back the retry count a Try again raised when the task goes back to failed.
   */
  async restoreStatus(
    id: string,
    expectedVersion: number,
    previous: TaskStatus,
    reason: string,
    actor: Actor = {},
    opts: { attempt?: number } = {},
  ): Promise<TaskRow> {
    const current = await this.mustGet(id);
    const to: TaskStatus = RESTORED_AS_READY.includes(previous) ? "ready" : previous;
    if (to === "done") {
      const open = await this.findings.openFor(id);
      if (open.length > 0) {
        throw new ForerunnerError("findings_open", openFindingsWords(current.title, open.length), {
          details: { taskId: id, findings: open.map((f) => f.id) },
        });
      }
    }
    return this.update(id, expectedVersion, {
      status: to,
      reason,
      claimed_by: null,
      claimed_device: null,
      claim_expires: null,
      ...(current.status === "failed" && to === "ready" ? { attempt: current.attempt + 1 } : {}),
      ...(to === "failed" && opts.attempt !== undefined && opts.attempt >= 0
        ? { attempt: opts.attempt }
        : {}),
      author_agent: actor.agentId ?? null,
      author_human: actor.humanId ?? null,
    });
  }

  /**
   * A person's Edit (design §3.5): the wording, criteria, priority, budget, review level or
   * specialist, with the version check and the reason on the row. Refused while a session
   * works on the task or reviews it, and once it is done or cancelled (Redo or Reopen first):
   * the run and the review would go on with what the task said before.
   */
  async edit(
    id: string,
    expectedVersion: number,
    patch: Partial<
      Pick<
        TaskRow,
        | "title"
        | "outcome"
        | "acceptance_criteria"
        | "priority"
        | "risk_tier"
        | "budget_usd_micro"
        | "budget_chf_micro"
        | "specialist"
      >
    >,
    reason: string,
    actor: Actor = {},
  ): Promise<TaskRow> {
    const current = await this.mustGet(id);
    if (!EDITABLE_STATUSES.includes(current.status)) {
      throw new ForerunnerError(
        "validation",
        current.status === "done" || current.status === "cancelled"
          ? `"${current.title}" is ${current.status}: ${current.status === "done" ? "Redo" : "Reopen"} it first, then edit it.`
          : `"${current.title}" is being worked on now: stop it first, then edit it.`,
        { details: { taskId: id, status: current.status, reason: "not_editable" } },
      );
    }
    return this.update(id, expectedVersion, {
      ...patch,
      ...changeAuthor(current, reason, actor),
    });
  }

  /** Ready tasks of a project whose dependencies are all done, highest priority first. */
  async readyTasks(projectId: string, opts: ListOptions = {}): Promise<TaskRow[]> {
    const { ready, depById } = await this.readyWithDependencies(projectId);
    const runnable = ready.filter((t) =>
      t.depends_on.every((d) => depById.get(d)?.status === "done"),
    );
    const offset = opts.offset ?? 0;
    return opts.limit === undefined
      ? runnable.slice(offset)
      : runnable.slice(offset, offset + opts.limit);
  }

  /**
   * Ready tasks of a project that cannot run yet because a dependency is not done (U-040),
   * highest priority first, each with the dependencies it still waits on (title and status,
   * null for a task that does not exist). The Start dialog and the session summary name them,
   * so a task waiting on a cancelled or failed task is never stuck silently.
   */
  async waitingTasks(projectId: string): Promise<WaitingTask[]> {
    const { ready, depById } = await this.readyWithDependencies(projectId);
    const out: WaitingTask[] = [];
    for (const task of ready) {
      const waitsOn = task.depends_on
        .filter((d) => depById.get(d)?.status !== "done")
        .map((d) => {
          const dep = depById.get(d);
          return { id: d, title: dep?.title ?? null, status: dep?.status ?? null };
        });
      if (waitsOn.length) out.push({ task, waitsOn });
    }
    return out;
  }

  /** The project's ready tasks in plan order and the rows their dependencies name. */
  private async readyWithDependencies(projectId: string): Promise<{
    ready: TaskRow[];
    depById: Map<string, { status: TaskStatus; title: string }>;
  }> {
    const ready = await this.list(
      { project_id: projectId, status: "ready" },
      {
        orderBy: [
          { column: "priority", direction: "desc" },
          { column: "created_at" },
          { column: "id" },
        ],
      },
    );
    const depIds = [...new Set(ready.flatMap((t) => t.depends_on))];
    const depById = new Map<string, { status: TaskStatus; title: string }>();
    for (let i = 0; i < depIds.length; i += 500) {
      const chunk = depIds.slice(i, i + 500);
      const rows = await this.db.query<{ id: string; status: TaskStatus; title: string }>(
        `SELECT "id", "status", "title" FROM ${this.qt} WHERE "id" IN (${chunk.map(() => "?").join(", ")})`,
        chunk,
      );
      for (const r of rows) depById.set(r.id, { status: r.status, title: r.title });
    }
    return { ready, depById };
  }

  /**
   * Check the dependencies a person gives a task (U-040) and return them without duplicates.
   * Each must be a task of the same project, not the task itself, not cancelled (a task that
   * waits on a cancelled one never runs), and the new edges must not close a cycle (the tasks
   * on it would wait on each other for good). Refused with `validation`, a message that names
   * each problem by the task's title where there is one, and `details.reason`:
   * `unknown_dependency`, `self_dependency`, `cancelled_dependency` or `dependency_cycle`.
   * `taskId` is null for a task about to be created (it cannot be part of a cycle yet).
   */
  async checkDependencies(
    projectId: string,
    taskId: string | null,
    dependsOn: readonly string[],
  ): Promise<string[]> {
    const ids = [...new Set(dependsOn.map((d) => d.trim()).filter((d) => d.length > 0))];
    if (taskId !== null && ids.includes(taskId)) {
      throw new ForerunnerError("validation", "A task cannot depend on itself.", {
        details: { reason: "self_dependency", taskId },
      });
    }
    const rows = new Map<string, TaskRow>();
    for (const id of ids) {
      const row = await this.get(id);
      if (row && row.project_id === projectId) rows.set(id, row);
    }
    const unknown = ids.filter((id) => !rows.has(id));
    if (unknown.length) {
      throw new ForerunnerError(
        "validation",
        `Depends on: ${unknown.map((u) => `"${u}"`).join(", ")} ${
          unknown.length === 1 ? "is not a task" : "are not tasks"
        } of this project. Pick the tasks it waits on from the project's list.`,
        { details: { reason: "unknown_dependency", unknown } },
      );
    }
    const cancelled = ids.filter((id) => rows.get(id)?.status === "cancelled");
    if (cancelled.length) {
      throw new ForerunnerError(
        "validation",
        `Depends on: ${cancelled.map((c) => `"${rows.get(c)?.title}"`).join(", ")} ${
          cancelled.length === 1 ? "is" : "are"
        } cancelled and will never be done, so a task waiting on ${
          cancelled.length === 1 ? "it" : "them"
        } would never run.`,
        { details: { reason: "cancelled_dependency", cancelled } },
      );
    }
    if (taskId !== null) {
      // A new edge task -> dep closes a cycle when the dependency already waits on the task,
      // directly or through others. Walk the project's graph from each new dependency.
      const all = await this.list({ project_id: projectId }, { limit: 10_000 });
      const depsOf = new Map(all.map((t) => [t.id, t.depends_on]));
      for (const start of ids) {
        const seen = new Set<string>();
        const stack = [start];
        while (stack.length) {
          const at = stack.pop() as string;
          if (at === taskId) {
            const self = all.find((t) => t.id === taskId);
            throw new ForerunnerError(
              "validation",
              `Depends on: "${rows.get(start)?.title}" already waits on "${self?.title ?? taskId}" (directly or through other tasks), so "${self?.title ?? taskId}" cannot wait on it: neither would ever run.`,
              { details: { reason: "dependency_cycle", taskId, dependency: start } },
            );
          }
          if (seen.has(at)) continue;
          seen.add(at);
          stack.push(...(depsOf.get(at) ?? []));
        }
      }
    }
    return ids;
  }

  /**
   * Change the tasks a task waits on (U-040), checked as `checkDependencies` does, with the
   * version check and the person's reason on the row (spec B.5).
   */
  async setDependencies(
    id: string,
    expectedVersion: number,
    dependsOn: readonly string[],
    reason: string,
    actor: Actor = {},
  ): Promise<TaskRow> {
    const current = await this.mustGet(id);
    const ids = await this.checkDependencies(current.project_id, current.id, dependsOn);
    return this.update(id, expectedVersion, {
      depends_on: ids,
      ...changeAuthor(current, reason, actor),
    });
  }

  /** Tasks currently claimed by an agent (the peer-awareness feed). */
  async claimedBy(agentId: string): Promise<TaskRow[]> {
    return this.list({ claimed_by: agentId }, { orderBy: "claim_expires" });
  }

  async forProject(
    projectId: string,
    filter: { status?: TaskStatus | TaskStatus[] } = {},
    opts: ListOptions = {},
  ): Promise<TaskRow[]> {
    return this.list(
      { project_id: projectId, ...(filter.status ? { status: filter.status } : {}) },
      opts,
    );
  }
}
