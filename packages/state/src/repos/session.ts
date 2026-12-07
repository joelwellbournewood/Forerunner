import type { Clock } from "@forerunner/platform";
import { budgetAt, budgetWrite } from "../budget-chf.ts";
import type { Database, Row } from "../db/types.ts";
import { ENTITIES, type EntityDef } from "../schema.ts";
import type { JsonValue, RunRow, SessionRow, SessionStatus } from "../types.ts";
import { assertTransition, SESSION_TRANSITIONS } from "../workflow.ts";
import {
  type Actor,
  authorColumns,
  type ListOptions,
  Repository,
  requireChangeReason,
} from "./base.ts";
import type { StoreRate } from "./project.ts";

const TERMINAL: readonly SessionStatus[] = ["stopped", "completed", "failed", "killed"];

/**
 * Whether a session's `plan` value is the empty placeholder a session starts with (`{}`, `[]`,
 * or none): the runner inserts its row with `plan: {}` and writes the real plan later through
 * `setPlan`, with the reason. Anything else is a plan.
 */
export function isEmptyPlan(plan: unknown): boolean {
  if (plan === undefined || plan === null) return true;
  if (Array.isArray(plan)) return plan.length === 0;
  return typeof plan === "object" && Object.keys(plan).length === 0;
}

/**
 * Sessions. A change to the plan is versioned with its author and reason (spec B.5):
 * `setPlan` is the write path for an existing row, `insert` refuses a new row that already
 * carries a plan (anything but `{}` or `[]`, see `isEmptyPlan`) without a reason and an
 * author, and `updateWhere` refuses a patch that carries `plan` without them, so `update`,
 * `patch` and `insertMany` cannot bypass it. Spend, status, summary and handoff writes are
 * not plan changes and carry none.
 */
export class SessionRepo extends Repository<SessionRow> {
  constructor(
    db: Database,
    clock: Clock,
    private readonly rate: StoreRate = () => null,
  ) {
    super(db, ENTITIES.session as EntityDef, clock);
  }

  /**
   * w8j-start-truth (W8j-rvchf-sessioncap; ADR 0008's amendment of 2026-12-04): a session's cap is
   * its CHF figure, `budget_cap_chf_micro`; every row read builds `budget_cap_usd_micro` from it at
   * the store's rate of the day (`budgetAt`), so the session's page, its meter, Continue's figure
   * and the budget stop all read the CHF the person typed, whatever the rate after a restart.
   */
  protected override decode(row: Row): SessionRow {
    const s = super.decode(row);
    if (!(s.budget_cap_chf_micro > 0)) return s;
    const at = budgetAt(
      { budget_usd_micro: s.budget_cap_usd_micro, budget_chf_micro: s.budget_cap_chf_micro },
      this.rate(),
    );
    return at.usdMicro === s.budget_cap_usd_micro ? s : { ...s, budget_cap_usd_micro: at.usdMicro };
  }

  /** A write that names one cap figure stores the other (`budgetWrite`, at the day's rate). */
  private capWrite<P extends Record<string, unknown>>(patch: P): P {
    const usd = patch.budget_cap_usd_micro;
    const chf = patch.budget_cap_chf_micro;
    if ((typeof usd === "number") === (typeof chf === "number")) return patch;
    const written = budgetWrite(
      typeof usd === "number" ? { budget_usd_micro: usd } : { budget_chf_micro: chf as number },
      this.rate(),
    );
    return {
      ...patch,
      budget_cap_usd_micro: written.budget_usd_micro,
      budget_cap_chf_micro: written.budget_chf_micro,
    };
  }

  override async insert(input: Record<string, unknown>): Promise<SessionRow> {
    if (!isEmptyPlan(input.plan)) requireChangeReason(this.table, input);
    return super.insert(this.capWrite(input));
  }

  /**
   * Replace the plan with optimistic concurrency, recording why and by whom. A blank reason
   * or an actor naming neither agent nor human is ForerunnerError("validation"); a stale
   * `expectedVersion` is "version_conflict".
   */
  async setPlan(
    id: string,
    expectedVersion: number,
    plan: JsonValue,
    reason: string,
    actor: Actor,
  ): Promise<SessionRow> {
    return this.update(id, expectedVersion, {
      plan,
      reason: reason.trim(),
      ...authorColumns(actor),
    });
  }

  override async updateWhere(
    patch: Partial<SessionRow>,
    whereSql: string,
    whereParams: unknown[],
    extra: { set: string[]; params: unknown[] } = { set: [], params: [] },
  ): Promise<SessionRow[]> {
    if (patch.plan !== undefined) requireChangeReason(this.table, patch);
    return super.updateWhere(
      this.capWrite(patch as Record<string, unknown>) as Partial<SessionRow>,
      whereSql,
      whereParams,
      extra,
    );
  }

  /** planned -> running with started_at. */
  async start(
    id: string,
    expectedVersion: number,
    now: string = this.clock.nowIso(),
  ): Promise<SessionRow> {
    const current = await this.mustGet(id);
    assertTransition(SESSION_TRANSITIONS, "session", current.status, "running");
    return this.update(id, expectedVersion, {
      status: "running",
      started_at: current.started_at ?? now,
    });
  }

  /** Any legal status move; terminal statuses set ended_at and may carry summary and handoff. */
  async setStatus(
    id: string,
    expectedVersion: number,
    to: SessionStatus,
    extra: { summary?: string; handoff?: JsonValue; now?: string } = {},
  ): Promise<SessionRow> {
    const current = await this.mustGet(id);
    assertTransition(SESSION_TRANSITIONS, "session", current.status, to);
    const patch: Partial<SessionRow> = { status: to };
    if (TERMINAL.includes(to)) patch.ended_at = extra.now ?? this.clock.nowIso();
    if (to === "running" && !current.started_at)
      patch.started_at = extra.now ?? this.clock.nowIso();
    if (extra.summary !== undefined) patch.summary = extra.summary;
    if (extra.handoff !== undefined) patch.handoff = extra.handoff;
    return this.update(id, expectedVersion, patch);
  }

  /** Atomic increment of spend and steps (the ledger stays the truth; this is the fast counter). */
  async recordSpend(id: string, usdMicro: number, steps = 1): Promise<SessionRow> {
    const [row] = await this.updateWhere({}, '"id" = ?', [id], {
      set: ['"spent_usd_micro" = "spent_usd_micro" + ?', '"steps" = "steps" + ?'],
      params: [Math.round(usdMicro), Math.round(steps)],
    });
    if (!row) return this.mustGet(id);
    return row;
  }

  /**
   * helpers-core (HL-4, R-lateusage): the row's spend set to the ledger's sum for the session, in
   * one statement, so a booking that lands after the session's end (a stopped run's late usage)
   * reaches the figure whatever order the end's write and the booking run in. Like
   * `task.addCost`, it does not bump the row's version: a person's action sent with the version
   * they read never meets version_conflict because a late booking landed meanwhile.
   */
  async syncSpent(id: string): Promise<SessionRow> {
    const [row] = await this.rows(
      `UPDATE ${this.qt} SET "spent_usd_micro" = (SELECT CAST(COALESCE(SUM("usd_micro"), 0) AS BIGINT) FROM "cost_ledger" WHERE "session_id" = ?) WHERE "id" = ? RETURNING *`,
      [id, id],
    );
    if (!row) return this.mustGet(id);
    return row;
  }

  /** Running or paused sessions of an agent. */
  active(agentId: string): Promise<SessionRow[]> {
    return this.list({ agent_id: agentId, status: ["running", "paused"] });
  }

  forProject(projectId: string, opts: ListOptions = {}): Promise<SessionRow[]> {
    return this.list({ project_id: projectId }, { orderBy: "created_at desc", ...opts });
  }

  /**
   * The agent's newest session row by creation, or with `ended` the session that ended last
   * (`ended_at` set; newest end first, then creation, then id). The startup checklist asks
   * for the ended one: the runner has already inserted the row of the session being started,
   * so the newest row is never the session to diff against.
   */
  async latestForAgent(
    agentId: string,
    opts: { ended?: boolean } = {},
  ): Promise<SessionRow | undefined> {
    if (!opts.ended) {
      const [row] = await this.list(
        { agent_id: agentId },
        { orderBy: "created_at desc", limit: 1 },
      );
      return row;
    }
    const [row] = await this.rows(
      `SELECT * FROM ${this.qt}
       WHERE "agent_id" = ? AND "ended_at" IS NOT NULL
       ORDER BY "ended_at" DESC, "created_at" DESC, "id" DESC
       LIMIT 1`,
      [agentId],
    );
    return row;
  }

  /**
   * The listed rule of a project's sessions (d1109-sessions, ADR 0116) as SQL on the row `s`:
   * the project's sessions that ran a task or spent money or work now, planning calls included
   * (`plan.intake`); never the conversation's row, never an automatic start that ended without a
   * run and without a ledger row (it found nothing: not news, design §4.8).
   *
   * l4-starts-sessions (L4-money-201; ADR 0116 point 5, amended 2026-11-23): also every session
   * the person started (`plan.startedBy.by` 'person') or that goes on with one
   * ('continuation'), and every session that ended to wait for its Claude credential
   * (`handoff.stop_reason` 'credential_wait'), with or without a run: live check 4's Start with
   * only a refused key stopped at once to wait and the list said "No sessions yet." while Last
   * result and the continuation pointed to it. Rows from before `startedBy` keep the old rule.
   */
  private listedWhere(): string {
    const sqlite = this.db.dialect === "sqlite";
    const intake = sqlite
      ? `json_extract(s."plan", '$.intake') IS NOT NULL`
      : `(s."plan" -> 'intake') IS NOT NULL`;
    const startedBy = sqlite
      ? `json_extract(s."plan", '$.startedBy.by')`
      : `(s."plan" -> 'startedBy' ->> 'by')`;
    const stopReason = sqlite
      ? `json_extract(s."handoff", '$.stop_reason')`
      : `(s."handoff" ->> 'stop_reason')`;
    // w8f-own-devices-tail (W8e-left-40, W8b-left-30): also a session that stopped to wait for
    // the plan's approval (the Inbox's plan card points to it) and one another session goes on
    // with (that session's first line names it): before, the list left both out when they had
    // run nothing and spent nothing.
    const continuesIt = sqlite
      ? `json_extract(c2."plan", '$.startedBy.continues') = s."id"`
      : `(c2."plan" -> 'startedBy' ->> 'continues') = s."id"`;
    return `s."project_id" = ? AND s."summary" <> 'conversation' AND (
      s."status" IN ('planned', 'running', 'paused')
      OR EXISTS (SELECT 1 FROM "run" r WHERE r."session_id" = s."id")
      OR EXISTS (SELECT 1 FROM "cost_ledger" c WHERE c."session_id" = s."id")
      OR ${intake}
      OR ${startedBy} IN ('person', 'continuation')
      OR ${stopReason} IN ('credential_wait', 'plan_awaiting_approval')
      OR EXISTS (SELECT 1 FROM ${this.qt} c2 WHERE c2."project_id" = s."project_id" AND ${continuesIt}))`;
  }

  /**
   * One page of a project's listed sessions, newest first by (created_at, id): a keyset page,
   * so a session that starts between two pages never shifts or repeats a row. `before` is the
   * last row of the page before (its created_at and id); `ended` leaves out the sessions that
   * work now (the list shows those above its rows).
   */
  pageForProject(
    projectId: string,
    opts: { limit: number; before?: { createdAt: string; id: string }; ended?: boolean },
  ): Promise<SessionRow[]> {
    const params: unknown[] = [projectId];
    let sql = `SELECT s.* FROM ${this.qt} s WHERE ${this.listedWhere()}`;
    if (opts.ended) sql += ` AND s."status" NOT IN ('planned', 'running', 'paused')`;
    if (opts.before) {
      sql += ` AND (s."created_at" < ? OR (s."created_at" = ? AND s."id" < ?))`;
      params.push(opts.before.createdAt, opts.before.createdAt, opts.before.id);
    }
    sql += ` ORDER BY s."created_at" DESC, s."id" DESC LIMIT ?`;
    params.push(Math.max(1, Math.floor(opts.limit)));
    return this.rows(sql, params);
  }

  /** How many sessions of the project the list shows (the same rule as `pageForProject`). */
  async listedCountForProject(projectId: string): Promise<number> {
    const [row] = await this.db.query<{ n: unknown }>(
      `SELECT COUNT(*) AS n FROM ${this.qt} s WHERE ${this.listedWhere()}`,
      [projectId],
    );
    return Number(row?.n ?? 0);
  }
}

export class RunRepo extends Repository<RunRow> {
  constructor(db: Database, clock: Clock) {
    super(db, ENTITIES.run as EntityDef, clock);
  }

  forSession(sessionId: string, opts: ListOptions = {}): Promise<RunRow[]> {
    return this.list({ session_id: sessionId }, opts);
  }

  forTask(taskId: string, opts: ListOptions = {}): Promise<RunRow[]> {
    return this.list({ task_id: taskId }, opts);
  }

  /** Record the result of a run (tokens, cost, timing, outcome). */
  finish(id: string, expectedVersion: number, patch: Partial<RunRow>): Promise<RunRow> {
    return this.update(id, expectedVersion, patch);
  }

  children(parentRunId: string): Promise<RunRow[]> {
    return this.list({ parent_run_id: parentRunId });
  }
}
