import { type Clock, ForerunnerError } from "@forerunner/platform";
import type { Database } from "../db/types.ts";
import { ENTITIES, type EntityDef } from "../schema.ts";
import type { HumanRequestRow, JsonValue } from "../types.ts";
import { assertTransition, HUMAN_REQUEST_TRANSITIONS } from "../workflow.ts";
import { type ListOptions, Repository } from "./base.ts";

export class HumanRequestRepo extends Repository<HumanRequestRow> {
  constructor(db: Database, clock: Clock) {
    super(db, ENTITIES.human_request as EntityDef, clock);
  }

  /** Open requests, blocking ones first, then oldest first. */
  open(
    filter: { humanId?: string; projectId?: string } = {},
    opts: ListOptions = {},
  ): Promise<HumanRequestRow[]> {
    return this.list(
      {
        status: "open",
        ...(filter.humanId !== undefined ? { human_id: filter.humanId } : {}),
        ...(filter.projectId !== undefined ? { project_id: filter.projectId } : {}),
      },
      {
        orderBy: [
          { column: "blocking", direction: "desc" },
          { column: "created_at" },
          { column: "id" },
        ],
        ...opts,
      },
    );
  }

  /**
   * w8j-carried-rest (W8i-ma-syncpage): one page of a human's answered `decision` requests, in
   * the order they were last written (`updated_at`, then `id`), for the pull-request answers sync.
   * `since` keeps the rows written at or after it (ISO-8601, compared as text as every timestamp
   * is); `after` is the last row of the page before: keyset paging, so a row written while the
   * pages are read moves to the end and is read there, where an offset would skip the row after it.
   */
  answeredDecisions(
    humanId: string,
    opts: {
      since?: string | null;
      after?: { updatedAt: string; id: string } | null;
      limit: number;
    },
  ): Promise<HumanRequestRow[]> {
    const parts = ['"kind" = ?', '"human_id" = ?', '"status" = ?'];
    const params: unknown[] = ["decision", humanId, "answered"];
    if (opts.since) {
      parts.push('"updated_at" >= ?');
      params.push(opts.since);
    }
    if (opts.after) {
      parts.push('("updated_at" > ? OR ("updated_at" = ? AND "id" > ?))');
      params.push(opts.after.updatedAt, opts.after.updatedAt, opts.after.id);
    }
    params.push(Math.max(1, Math.floor(opts.limit)));
    return this.rows(
      `SELECT * FROM ${this.qt} WHERE ${parts.join(" AND ")} ORDER BY "updated_at" ASC, "id" ASC LIMIT ?`,
      params,
    );
  }

  async answer(
    id: string,
    expectedVersion: number,
    answer: JsonValue,
    by: string,
    now: string = this.clock.nowIso(),
  ): Promise<HumanRequestRow> {
    const current = await this.mustGet(id);
    assertTransition(HUMAN_REQUEST_TRANSITIONS, "human_request", current.status, "answered");
    return this.update(id, expectedVersion, {
      status: "answered",
      answer,
      answered_by: by,
      answered_at: now,
      author_human: by,
    });
  }

  async withdraw(id: string, expectedVersion: number): Promise<HumanRequestRow> {
    const current = await this.mustGet(id);
    assertTransition(HUMAN_REQUEST_TRANSITIONS, "human_request", current.status, "withdrawn");
    return this.update(id, expectedVersion, { status: "withdrawn" });
  }

  /**
   * Put a withdrawn request back to open: the Undo of a person's task action that withdrew it
   * (design §3.5: "every action has one Undo right after it"; Go ahead without, Cancel or Try
   * again close the task's open cards). The graph keeps `withdrawn` terminal for every other
   * move; only a withdrawn request is reopened, with the version check.
   */
  async reopenWithdrawn(id: string, expectedVersion: number): Promise<HumanRequestRow> {
    const current = await this.mustGet(id);
    if (current.status !== "withdrawn") {
      throw new ForerunnerError(
        "validation",
        `only a withdrawn request can be reopened; this one is ${current.status}`,
        { details: { requestId: id, status: current.status } },
      );
    }
    return this.update(id, expectedVersion, { status: "open" });
  }

  async expire(id: string, expectedVersion: number): Promise<HumanRequestRow> {
    const current = await this.mustGet(id);
    assertTransition(HUMAN_REQUEST_TRANSITIONS, "human_request", current.status, "expired");
    return this.update(id, expectedVersion, { status: "expired" });
  }
}
