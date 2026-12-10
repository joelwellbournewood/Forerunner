import {
  type Clock,
  type ForerunnerError,
  isForerunnerError,
  SimulatedClock,
} from "@forerunner/platform";
import { beforeEach, describe, expect, it } from "vitest";
import {
  isAppendOnlyViolation,
  isCheckViolation,
  isForeignKeyViolation,
} from "../src/db/dialect.ts";
import { MIGRATIONS, migrate, pendingMigrations } from "../src/migrations/index.ts";
import { Repository } from "../src/repos/base.ts";
import { allColumns, type ColumnDef, ENTITIES, type EntityDef, tableOrder } from "../src/schema.ts";
import type { StateStore } from "../src/store.ts";
import type { BaseRow, TaskRow } from "../src/types.ts";
import { canTransition, MERGE_RECORD_TRANSITIONS } from "../src/workflow.ts";

/**
 * Conformance suite run against every adapter. `fresh(clock)` must return an empty,
 * migrated store bound to `clock` (a new in-memory database, or a truncated shared one).
 */
export interface SuiteTarget {
  name: string;
  fresh: (clock: Clock) => Promise<StateStore>;
}

const START = "2026-03-01T09:00:00.000Z";

async function seed(store: StateStore) {
  const human = await store.human.insert({ name: "Ada", email: "ada@example.test" });
  const human2 = await store.human.insert({ name: "Bob", email: "bob@example.test" });
  const alice = await store.agent.insert({ name: "Alice", owner_human_id: human.id });
  const bob = await store.agent.insert({ name: "Bob", owner_human_id: human2.id });
  const project = await store.project.insert({ name: "Demo" });
  const session = await store.session.insert({ agent_id: alice.id, project_id: project.id });
  return { human, human2, alice, bob, project, session };
}

async function expectCode(
  p: Promise<unknown>,
  code: ForerunnerError["code"],
): Promise<ForerunnerError> {
  try {
    await p;
  } catch (e) {
    if (isForerunnerError(e, code)) return e;
    throw new Error(`expected ForerunnerError(${code}), got ${String(e)}`);
  }
  throw new Error(`expected ForerunnerError(${code}), nothing was thrown`);
}

function minimalValue(col: ColumnDef, now: string): unknown {
  if (col.enum) return col.enum[col.enum.length - 1];
  if (col.check && col.default !== undefined) return col.default; // stay inside the range check
  switch (col.type) {
    case "text":
      return `${col.name}-value`;
    case "int":
      return 7;
    case "money":
      return 1_250_000;
    case "real":
      return 1.5;
    case "bool":
      return true;
    case "json":
      return { k: [1, "two", { three: null }] };
    case "timestamp":
      return now;
  }
}

export function defineStateSuite(target: SuiteTarget): void {
  describe(`state conformance: ${target.name}`, () => {
    let clock: SimulatedClock;
    let store: StateStore;
    let s: Awaited<ReturnType<typeof seed>>;

    beforeEach(async () => {
      clock = new SimulatedClock(START);
      store = await target.fresh(clock);
      s = await seed(store);
    });

    async function readyTask(title = "Task", extra: Partial<TaskRow> = {}): Promise<TaskRow> {
      const t = await store.task.insert({ project_id: s.project.id, title, ...extra });
      return store.task.transition(t.id, t.version, "ready", "planned", { agentId: s.alice.id });
    }

    describe("migrations", () => {
      it("are idempotent: a second migrate applies nothing and records one row per version", async () => {
        const again = await migrate(store.db, { clock });
        expect(again.applied).toEqual([]);
        expect(again.version).toBe(MIGRATIONS.length);
        const rows = await store.db.query<{ version: number; name: string; applied_at: string }>(
          'SELECT * FROM "schema_migrations" ORDER BY "version"',
        );
        expect(rows.map((r) => Number(r.version))).toEqual(MIGRATIONS.map((m) => m.version));
        expect(rows[0]?.name).toBe("initial");
        expect(await pendingMigrations(store.db)).toEqual([]);
      });

      it("created every table of the schema", async () => {
        for (const table of tableOrder()) {
          const rows = await store.db.query(`SELECT COUNT(*) AS n FROM "${table}"`);
          expect(rows).toHaveLength(1);
        }
      });
    });

    describe("round trips", () => {
      it("every entity inserts a full row and reads it back with identical JS types", async () => {
        const fresh = await target.fresh(new SimulatedClock(START));
        try {
          const ids = new Map<string, string>();
          for (const table of tableOrder()) {
            const entity = ENTITIES[table] as EntityDef;
            if (!entity.envelope) continue;
            const repo = new Repository<BaseRow>(fresh.db, entity, fresh.clock);
            const input: Record<string, unknown> = {};
            for (const col of entity.columns) {
              if (col.references) {
                input[col.name] =
                  col.references.table === table ? null : ids.get(col.references.table);
                if (input[col.name] === undefined)
                  throw new Error(`no parent for ${table}.${col.name}`);
              } else input[col.name] = minimalValue(col, fresh.clock.nowIso());
            }
            const inserted = await repo.insert(input);
            ids.set(table, inserted.id);
            const read = await repo.mustGet(inserted.id);
            expect(read, table).toEqual(inserted);
            for (const col of allColumns(entity)) {
              const v = (read as unknown as Record<string, unknown>)[col.name];
              if (v === null) continue;
              const expected =
                col.type === "bool"
                  ? "boolean"
                  : col.type === "json"
                    ? "object"
                    : col.type === "text" || col.type === "timestamp"
                      ? "string"
                      : "number";
              expect(typeof v, `${table}.${col.name}`).toBe(expected);
            }
            expect(read.version).toBe(1);
            expect(read.created_at).toBe(START);
            expect(read.updated_at).toBe(START);
          }
          expect(ids.size).toBe(Object.values(ENTITIES).filter((e) => e.envelope).length);
        } finally {
          if (fresh !== store) await fresh.close();
        }
      });

      it("booleans, JSON, money and nullable columns keep their shape", async () => {
        const p = await store.project.insert({
          name: "Shapes",
          repos: ["https://example.test/a.git", "https://example.test/b.git"],
          settings: { speed_quality_offset: -1, critic_ceiling: 2, nested: { ok: true } },
          small_project_mode: true,
          active: false,
          budget_usd_micro: 9_007_199_254_740_991,
        });
        const read = await store.project.mustGet(p.id);
        expect(read.small_project_mode).toBe(true);
        expect(read.active).toBe(false);
        expect(read.repos).toEqual(["https://example.test/a.git", "https://example.test/b.git"]);
        expect(read.settings).toEqual({
          speed_quality_offset: -1,
          critic_ceiling: 2,
          nested: { ok: true },
        });
        expect(read.budget_usd_micro).toBe(9_007_199_254_740_991);
        const t = await store.task.insert({ project_id: s.project.id, title: "nulls" });
        expect(t.milestone_id).toBeNull();
        expect(t.claim_expires).toBeNull();
        expect(t.depends_on).toEqual([]);
        expect(t.acceptance_criteria).toEqual([]);
        expect(t.status).toBe("draft");
        expect(typeof t.budget_usd_micro).toBe("number");
      });

      it("fills the envelope from the clock and bumps version and updated_at on every write", async () => {
        const t = await store.task.insert({ project_id: s.project.id, title: "env" });
        expect(t.created_at).toBe(START);
        expect(t.updated_at).toBe(START);
        expect(t.version).toBe(1);
        expect(t.author_agent).toBeNull();
        await clock.advance(5_000);
        const u = await store.task.update(t.id, 1, { title: "env2", author_agent: s.alice.id });
        expect(u.version).toBe(2);
        expect(u.updated_at).toBe("2026-03-01T09:00:05.000Z");
        expect(u.created_at).toBe(START);
        expect(u.author_agent).toBe(s.alice.id);
      });

      it("rejects a missing required column, an unknown column, a bad enum and an unsafe integer", async () => {
        await expectCode(store.task.insert({ title: "no project" }), "validation");
        await expectCode(
          store.task.insert({ project_id: s.project.id, title: "x", nope: 1 }),
          "validation",
        );
        await expectCode(
          store.task.insert({ project_id: s.project.id, title: "x", status: "bogus" }),
          "validation",
        );
        await expectCode(
          store.task.insert({
            project_id: s.project.id,
            title: "x",
            budget_usd_micro: 2 ** 53 + 2,
          }),
          "validation",
        );
        await expectCode(
          store.task.insert({ project_id: s.project.id, title: "x", priority: 1.5 }),
          "validation",
        );
      });

      it("the database itself refuses bad enums, ranges and dangling references", async () => {
        const now = clock.nowIso();
        const raw = (status: string, tier: number, project: string) =>
          store.db.query(
            `INSERT INTO "task" ("id","created_at","updated_at","version","project_id","title","status","risk_tier")
             VALUES (?, ?, ?, 1, ?, 'raw', ?, ?)`,
            [`raw-${status}-${tier}`, now, now, project, status, tier],
          );
        await expect(raw("bogus", 0, s.project.id)).rejects.toSatisfy(isCheckViolation);
        await expect(raw("draft", 9, s.project.id)).rejects.toSatisfy(isCheckViolation);
        await expect(raw("draft", 0, "no-such-project")).rejects.toSatisfy(isForeignKeyViolation);
      });
    });

    describe("generic repository", () => {
      it("update with a stale version throws version_conflict with details, missing rows not_found", async () => {
        const t = await store.task.insert({ project_id: s.project.id, title: "occ" });
        await store.task.update(t.id, 1, { title: "first" });
        const err = await expectCode(
          store.task.update(t.id, 1, { title: "second" }),
          "version_conflict",
        );
        expect(err.details).toMatchObject({ expected: 1, actual: 2, table: "task" });
        expect(err.retryable).toBe(true);
        expect((await store.task.mustGet(t.id)).title).toBe("first");
        await expectCode(store.task.update("missing", 1, { title: "x" }), "not_found");
        await expectCode(store.task.mustGet("missing"), "not_found");
        expect(await store.task.get("missing")).toBeUndefined();
      });

      it("list filters by equality, NULL and IN, orders, paginates and counts", async () => {
        const ms = await store.milestone.insert({
          project_id: s.project.id,
          name: "M1",
          reason: "seed",
          author_human: s.human.id,
        });
        await store.task.insert({
          project_id: s.project.id,
          title: "a",
          priority: 1,
          milestone_id: ms.id,
        });
        await store.task.insert({ project_id: s.project.id, title: "b", priority: 3 });
        await store.task.insert({
          project_id: s.project.id,
          title: "c",
          priority: 2,
          status: "ready",
        });
        const byPriority = await store.task.list(
          { project_id: s.project.id },
          { orderBy: "priority desc" },
        );
        expect(byPriority.map((t) => t.title)).toEqual(["b", "c", "a"]);
        expect((await store.task.list({ milestone_id: null })).map((t) => t.title).sort()).toEqual([
          "b",
          "c",
        ]);
        expect((await store.task.list({ status: ["ready", "done"] })).map((t) => t.title)).toEqual([
          "c",
        ]);
        expect(await store.task.list({ status: [] })).toEqual([]);
        const page = await store.task.list(
          { project_id: s.project.id },
          { orderBy: "priority", limit: 1, offset: 1 },
        );
        expect(page.map((t) => t.title)).toEqual(["c"]);
        const offsetOnly = await store.task.list(
          { project_id: s.project.id },
          { orderBy: "priority", offset: 2 },
        );
        expect(offsetOnly.map((t) => t.title)).toEqual(["b"]);
        expect(await store.task.count({ project_id: s.project.id })).toBe(3);
        await expectCode(store.task.list({ depends_on: ["x"] } as never), "validation");
        await expectCode(store.task.list({}, { orderBy: "nope; DROP TABLE task" }), "validation");
      });

      it("delete returns true once, then false", async () => {
        const q = await store.queue.enqueue({
          project_id: s.project.id,
          human_id: s.human.id,
          kind: "note",
          text: "n",
        });
        expect(await store.queue.delete(q.id)).toBe(true);
        expect(await store.queue.delete(q.id)).toBe(false);
        expect(await store.queue.exists(q.id)).toBe(false);
      });
    });

    describe("task workflow", () => {
      it("walks draft -> ready -> claimed -> in_progress -> in_review -> done recording reason and actor", async () => {
        let t = await store.task.insert({ project_id: s.project.id, title: "flow" });
        t = await store.task.transition(t.id, t.version, "ready", "planned", {
          humanId: s.human.id,
        });
        expect(t.status).toBe("ready");
        expect(t.reason).toBe("planned");
        expect(t.author_human).toBe(s.human.id);
        const c = await store.task.claim(t.id, s.alice.id, 60_000);
        if (!c.ok) throw new Error("claim failed");
        t = c.task;
        expect(t.status).toBe("claimed");
        t = await store.task.transition(t.id, t.version, "in_progress", "started", {
          agentId: s.alice.id,
        });
        expect(t.claimed_by).toBe(s.alice.id);
        t = await store.task.transition(t.id, t.version, "in_review", "pr opened", {
          agentId: s.alice.id,
        });
        expect(t.claimed_by).toBe(s.alice.id);
        t = await store.task.transition(t.id, t.version, "done", "accepted", {
          agentId: s.alice.id,
        });
        expect(t.status).toBe("done");
        expect(t.claimed_by).toBeNull();
        expect(t.claim_expires).toBeNull();
        expect(t.author_agent).toBe(s.alice.id);
        expect(t.version).toBe(6);
      });

      it("refuses illegal transitions with validation and the allowed targets", async () => {
        const t = await store.task.insert({ project_id: s.project.id, title: "illegal" });
        const err = await expectCode(
          store.task.transition(t.id, t.version, "done", "skip"),
          "validation",
        );
        expect(err.details).toMatchObject({
          from: "draft",
          to: "done",
          allowed: ["ready", "cancelled"],
        });
        await expectCode(store.task.transition(t.id, t.version, "in_review", "skip"), "validation");
        const r = await store.task.transition(t.id, t.version, "ready", "ok");
        await expectCode(store.task.transition(r.id, r.version, "in_review", "skip"), "validation");
        const cancelled = await store.task.transition(r.id, r.version, "cancelled", "nope");
        await expectCode(
          store.task.transition(cancelled.id, cancelled.version, "ready", "revive"),
          "validation",
        );
      });

      it("side exits clear the claim; failed -> ready counts an attempt; needs_human -> ready retries", async () => {
        let t = await readyTask("exits");
        const c = await store.task.claim(t.id, s.alice.id, 60_000);
        if (!c.ok) throw new Error("claim failed");
        t = await store.task.transition(c.task.id, c.task.version, "in_progress", "go");
        t = await store.task.transition(t.id, t.version, "failed", "tests red");
        expect(t.claimed_by).toBeNull();
        expect(t.attempt).toBe(0);
        t = await store.task.transition(t.id, t.version, "ready", "retry");
        expect(t.attempt).toBe(1);
        t = await store.task.transition(t.id, t.version, "needs_human", "credential missing");
        t = await store.task.transition(t.id, t.version, "ready", "credential provided");
        expect(t.status).toBe("ready");
        expect(t.attempt).toBe(1);
        const rev = await store.task.claim(t.id, s.alice.id, 60_000);
        if (!rev.ok) throw new Error("claim failed");
        t = await store.task.transition(rev.task.id, rev.task.version, "in_progress", "go");
        t = await store.task.transition(t.id, t.version, "in_review", "pr");
        t = await store.task.transition(t.id, t.version, "in_progress", "critic says revise");
        expect(t.status).toBe("in_progress");
        expect(t.claimed_by).toBe(s.alice.id);
      });

      it("transition honours the expected version", async () => {
        const t = await store.task.insert({ project_id: s.project.id, title: "stale" });
        await store.task.transition(t.id, t.version, "ready", "ok");
        await expectCode(
          store.task.transition(t.id, t.version, "cancelled", "stale"),
          "version_conflict",
        );
      });
    });

    describe("claims", () => {
      it("two agents claiming concurrently: exactly one wins, the other learns who holds it", async () => {
        const t = await readyTask("contested");
        const [a, b] = await Promise.all([
          store.task.claim(t.id, s.alice.id, 30 * 60_000),
          store.task.claim(t.id, s.bob.id, 30 * 60_000),
        ]);
        const winners = [a, b].filter((r) => r.ok);
        const losers = [a, b].filter((r) => !r.ok);
        expect(winners).toHaveLength(1);
        expect(losers).toHaveLength(1);
        const winner = winners[0];
        const loser = losers[0];
        if (!winner?.ok || !loser || loser.ok) throw new Error("unreachable");
        expect(loser.reason).toBe("held_by");
        if (loser.reason !== "held_by") throw new Error("unreachable");
        expect(loser.holder).toBe(winner.task.claimed_by);
        expect(loser.expires).toBe("2026-03-01T09:30:00.000Z");
        const stored = await store.task.mustGet(t.id);
        expect(stored.status).toBe("claimed");
        expect(stored.version).toBe(3);
      });

      it("the holder can re-claim and renew; a non-holder cannot renew", async () => {
        const t = await readyTask("renew");
        const first = await store.task.claim(t.id, s.alice.id, 60_000);
        expect(first.ok).toBe(true);
        await clock.advance(30_000);
        const again = await store.task.claim(t.id, s.alice.id, 60_000);
        expect(again.ok).toBe(true);
        if (!again.ok) throw new Error("unreachable");
        expect(again.task.claim_expires).toBe("2026-03-01T09:01:30.000Z");
        expect(again.task.claimed_by).toBe(s.alice.id);
        const renewed = await store.task.renewClaim(t.id, s.alice.id, 120_000);
        expect(renewed.claim_expires).toBe("2026-03-01T09:02:30.000Z");
        expect(renewed.version).toBe(again.task.version + 1);
        const err = await expectCode(
          store.task.renewClaim(t.id, s.bob.id, 120_000),
          "claim_conflict",
        );
        expect(err.details).toMatchObject({ holder: s.alice.id });
      });

      it("an expired claim can be taken by another agent and expireClaims returns tasks to ready", async () => {
        const t = await readyTask("expiring");
        const c = await store.task.claim(t.id, s.alice.id, 60_000);
        if (!c.ok) throw new Error("claim failed");
        await store.task.transition(c.task.id, c.task.version, "in_progress", "working");
        const tooEarly = await store.task.claim(t.id, s.bob.id, 60_000);
        expect(tooEarly.ok).toBe(false);
        await clock.advance(61_000);
        expect(await store.task.expireClaims()).toHaveLength(1);
        const back = await store.task.mustGet(t.id);
        expect(back.status).toBe("ready");
        expect(back.claimed_by).toBeNull();
        expect(back.reason).toBe("claim expired");
        const other = await readyTask("expiring-2");
        await store.task.claim(other.id, s.alice.id, 60_000);
        await clock.advance(61_000);
        const taken = await store.task.claim(other.id, s.bob.id, 60_000);
        expect(taken.ok).toBe(true);
        if (!taken.ok) throw new Error("unreachable");
        expect(taken.task.claimed_by).toBe(s.bob.id);
        expect(await store.task.expireClaims()).toHaveLength(0);
      });

      it("w8-own-devices, wave 8: one agent on two of the person's devices: a live claim stays its runtime's; renew, release and a move from the other are refused (W8-own-4)", async () => {
        const t = await readyTask("two devices");
        const desk = { agentId: s.alice.id, deviceId: "dev-desk" };
        const run = { agentId: s.alice.id, deviceId: "dev-runner" };
        const a = await store.task.claim(t.id, s.alice.id, 60_000, clock.now(), {
          deviceId: desk.deviceId,
        });
        if (!a.ok) throw new Error("claim failed");
        expect(a.task.claimed_device).toBe("dev-desk");
        const working = await store.task.transition(
          a.task.id,
          a.task.version,
          "in_progress",
          "working",
          { agentId: s.alice.id },
          { expectedHolder: desk },
        );
        // The same agent from the cloud runner cannot take the desktop's live claim.
        const early = await store.task.claim(t.id, s.alice.id, 60_000, clock.now(), {
          deviceId: run.deviceId,
        });
        expect(early).toMatchObject({
          ok: false,
          reason: "held_by",
          holder: s.alice.id,
          holderDevice: "dev-desk",
        });
        expect((await store.task.mustGet(t.id)).version).toBe(working.version);
        await store.task.renewClaim(t.id, s.alice.id, 60_000, clock.now(), desk.deviceId);
        // The desktop sleeps past the claim; the runner takes the lapsed claim.
        await clock.advance(61_000);
        const taken = await store.task.claim(t.id, s.alice.id, 60_000, clock.now(), {
          deviceId: run.deviceId,
        });
        if (!taken.ok) throw new Error("the runner could not take the lapsed claim");
        expect(taken.task).toMatchObject({
          status: "in_progress",
          claimed_by: s.alice.id,
          claimed_device: "dev-runner",
        });
        // The desktop wakes: its renewal, its release and its move are refused although the
        // agent id matches, and the task stays the runner's.
        const renew = await expectCode(
          store.task.renewClaim(t.id, s.alice.id, 60_000, clock.now(), desk.deviceId),
          "claim_conflict",
        );
        expect(renew.details).toMatchObject({ holder: s.alice.id, holderDevice: "dev-runner" });
        await expectCode(
          store.task.releaseClaim(t.id, s.alice.id, "the desktop let go", desk.deviceId),
          "claim_conflict",
        );
        const now = await store.task.mustGet(t.id);
        await expectCode(
          store.task.transition(
            now.id,
            now.version,
            "in_review",
            "the desktop's run ended",
            { agentId: s.alice.id },
            { expectedHolder: desk },
          ),
          "claim_conflict",
        );
        expect((await store.task.claim(t.id, s.alice.id, 60_000, clock.now(), desk)).ok).toBe(
          false,
        );
        expect(await store.task.mustGet(t.id)).toMatchObject({
          status: "in_progress",
          claimed_by: s.alice.id,
          claimed_device: "dev-runner",
          version: now.version,
        });
        // The holder moves it; leaving the active states clears the device with the claim.
        const review = await store.task.transition(
          now.id,
          now.version,
          "in_review",
          "the runner's run ended",
          { agentId: s.alice.id },
          { expectedHolder: run },
        );
        expect(review.claimed_device).toBe("dev-runner");
        const failed = await store.task.transition(
          review.id,
          review.version,
          "failed",
          "review failed",
          { agentId: s.alice.id },
          { expectedHolder: run },
        );
        expect(failed).toMatchObject({ claimed_by: null, claimed_device: null });
        // A lapsed claim expired by the sweep and a released one read no device either.
        const other = await readyTask("two devices, swept");
        await store.task.claim(other.id, s.alice.id, 60_000, clock.now(), desk);
        await clock.advance(61_000);
        expect((await store.task.expireClaims()).map((x) => x.claimed_device)).toEqual([null]);
        const third = await readyTask("two devices, released");
        await store.task.claim(third.id, s.alice.id, 60_000, clock.now(), run);
        expect(
          (await store.task.releaseClaim(third.id, s.alice.id, "done here", run.deviceId))
            .claimed_device,
        ).toBeNull();
      });

      it("a person cannot move a task to claimed or in_progress; a claimed task nobody holds goes back to ready (U-013)", async () => {
        const t = await readyTask("clicked claim");
        const err = await expectCode(
          store.task.transition(t.id, t.version, "claimed", "Claimed in the app", {
            humanId: s.human.id,
          }),
          "validation",
        );
        expect(err.details).toMatchObject({ reason: "agent_only_status", to: "claimed" });
        expect((await store.task.mustGet(t.id)).status).toBe("ready");
        // A row 1.0.3 left behind: claimed by a person's click, so no holder and no expiry.
        const stuck = await store.task.transition(t.id, t.version, "claimed", "Claimed in the app");
        expect(stuck.claimed_by).toBeNull();
        expect(await store.task.readyTasks(s.project.id)).toEqual([]);
        const back = await store.task.expireClaims();
        expect(back.map((x) => x.id)).toEqual([t.id]);
        expect(await store.task.mustGet(t.id)).toMatchObject({
          status: "ready",
          reason: "claimed by no agent: back to ready",
        });
        expect((await store.task.readyTasks(s.project.id)).map((x) => x.id)).toEqual([t.id]);
        // A live claim is left alone.
        const held = await store.task.claim(t.id, s.alice.id, 60_000);
        expect(held.ok).toBe(true);
        expect(await store.task.expireClaims()).toEqual([]);
      });

      it("releaseClaim returns the task to ready; only the holder may release", async () => {
        const t = await readyTask("release");
        await store.task.claim(t.id, s.alice.id, 60_000);
        await expectCode(store.task.releaseClaim(t.id, s.bob.id), "claim_conflict");
        const released = await store.task.releaseClaim(t.id, s.alice.id);
        expect(released.status).toBe("ready");
        expect(released.claimed_by).toBeNull();
        expect(await store.task.claimedBy(s.alice.id)).toEqual([]);
      });

      it("reports not_claimable, version_conflict and not_found", async () => {
        const draft = await store.task.insert({ project_id: s.project.id, title: "draft" });
        expect(await store.task.claim(draft.id, s.alice.id, 1000)).toEqual({
          ok: false,
          reason: "not_claimable",
          status: "draft",
        });
        const t = await readyTask("versioned");
        expect(
          await store.task.claim(t.id, s.alice.id, 1000, clock.now(), { expectedVersion: 99 }),
        ).toEqual({
          ok: false,
          reason: "version_conflict",
          version: t.version,
        });
        expect(
          (
            await store.task.claim(t.id, s.alice.id, 1000, clock.now(), {
              expectedVersion: t.version,
            })
          ).ok,
        ).toBe(true);
        expect((await store.task.claimedBy(s.alice.id)).map((x) => x.id)).toEqual([t.id]);
        await expectCode(store.task.claim("missing", s.alice.id, 1000), "not_found");
      });
    });

    describe("findings and reviews", () => {
      it("refuses to close a task with open findings until they are resolved", async () => {
        let t = await readyTask("reviewed");
        const c = await store.task.claim(t.id, s.alice.id, 60_000);
        if (!c.ok) throw new Error("claim failed");
        t = await store.task.transition(c.task.id, c.task.version, "in_progress", "go");
        t = await store.task.transition(t.id, t.version, "in_review", "pr");
        const review = await store.review.insert({
          task_id: t.id,
          session_id: s.session.id,
          critic_model: "critic-1",
          verdict: "revise",
          grade: 55,
        });
        const f = await store.finding.insert({
          review_id: review.id,
          task_id: t.id,
          severity: "high",
          description: "no tests",
          fingerprint: "no-tests",
        });
        const err = await expectCode(
          store.task.transition(t.id, t.version, "done", "ship"),
          "findings_open",
        );
        expect(err.details).toMatchObject({ taskId: t.id, findings: [f.id] });
        // The refusal a person may read (an Undo's "Not undone: …"): the title, not the id.
        expect(err.message).toBe(
          '"reviewed" still has 1 open finding from the critic, so it cannot be closed',
        );
        expect((await store.task.mustGet(t.id)).status).toBe("in_review");
        const run = await store.run.insert({
          session_id: s.session.id,
          task_id: t.id,
          specialist: "coder",
          model: "m",
        });
        const resolved = await store.finding.resolve(f.id, f.version, run.id);
        expect(resolved.status).toBe("resolved");
        expect(resolved.resolved_by_run).toBe(run.id);
        expect(await store.finding.openFor(t.id)).toEqual([]);
        t = await store.task.transition(t.id, t.version, "done", "ship");
        expect(t.status).toBe("done");
        expect((await store.review.latestForTask(t.id))?.id).toBe(review.id);
      });

      it("counts repeated findings across sessions by fingerprint", async () => {
        const session2 = await store.session.insert({
          agent_id: s.bob.id,
          project_id: s.project.id,
        });
        const t1 = await store.task.insert({ project_id: s.project.id, title: "t1" });
        const t2 = await store.task.insert({ project_id: s.project.id, title: "t2" });
        const r1 = await store.review.insert({
          task_id: t1.id,
          session_id: s.session.id,
          critic_model: "c",
          verdict: "revise",
        });
        const r2 = await store.review.insert({
          task_id: t2.id,
          session_id: session2.id,
          critic_model: "c",
          verdict: "revise",
        });
        const r3 = await store.review.insert({
          task_id: t2.id,
          session_id: session2.id,
          critic_model: "c",
          verdict: "accept",
        });
        for (const r of [r1, r2, r3]) {
          await store.finding.insert({
            review_id: r.id,
            task_id: r.task_id,
            severity: "medium",
            description: "missing docs",
            fingerprint: "docs-missing",
          });
        }
        await store.finding.insert({
          review_id: r1.id,
          task_id: t1.id,
          severity: "low",
          description: "once",
          fingerprint: "once",
        });
        expect(await store.finding.patterns("docs-missing")).toEqual({
          fingerprint: "docs-missing",
          total: 3,
          sessions: 2,
          tasks: 2,
        });
        expect(await store.finding.patterns("nothing")).toEqual({
          fingerprint: "nothing",
          total: 0,
          sessions: 0,
          tasks: 0,
        });
        expect((await store.finding.repeated(2)).map((p) => p.fingerprint)).toEqual([
          "docs-missing",
        ]);
      });
    });

    describe("dependencies", () => {
      it("readyTasks returns ready tasks whose depends_on are all done, highest priority first", async () => {
        const dep = await readyTask("dep");
        const blocked = await readyTask("blocked", { depends_on: [dep.id], priority: 10 });
        const free = await readyTask("free", { priority: 1 });
        const ghost = await readyTask("ghost", { depends_on: ["does-not-exist"] });
        const draft = await store.task.insert({ project_id: s.project.id, title: "draft" });
        expect((await store.task.readyTasks(s.project.id)).map((t) => t.title)).toEqual([
          "free",
          "dep",
        ]);
        const c = await store.task.claim(dep.id, s.alice.id, 60_000);
        if (!c.ok) throw new Error("claim failed");
        let d = await store.task.transition(c.task.id, c.task.version, "in_progress", "go");
        d = await store.task.transition(d.id, d.version, "in_review", "pr");
        await store.task.transition(d.id, d.version, "done", "ok");
        expect((await store.task.readyTasks(s.project.id)).map((t) => t.title)).toEqual([
          "blocked",
          "free",
        ]);
        expect((await store.task.readyTasks(s.project.id, { limit: 1 })).map((t) => t.id)).toEqual([
          blocked.id,
        ]);
        expect([free.id, ghost.id, draft.id].includes(blocked.id)).toBe(false);
      });

      it("waitingTasks names what each ready task waits on, a missing task as null (U-040)", async () => {
        const dep = await readyTask("dep");
        const blocked = await readyTask("blocked", { depends_on: [dep.id], priority: 10 });
        const ghost = await readyTask("ghost", { depends_on: ["does-not-exist"] });
        await readyTask("free");
        expect(
          (await store.task.waitingTasks(s.project.id)).map((w) => [w.task.id, w.waitsOn]),
        ).toEqual([
          [blocked.id, [{ id: dep.id, title: "dep", status: "ready" }]],
          [ghost.id, [{ id: "does-not-exist", title: null, status: null }]],
        ]);
      });

      it("checkDependencies refuses another project's task, a cancelled one, the task itself and a cycle through others (U-040)", async () => {
        const a = await readyTask("a");
        const b = await readyTask("b", { depends_on: [a.id] });
        const c = await readyTask("c", { depends_on: [b.id] });
        const gone = await store.task.insert({
          project_id: s.project.id,
          title: "gone",
          status: "cancelled",
        });
        const other = await store.project.insert({ name: "Other", goal: "elsewhere" });
        const foreign = await store.task.insert({ project_id: other.id, title: "foreign" });
        // Duplicates and blanks are dropped; known ids pass.
        expect(
          await store.task.checkDependencies(s.project.id, null, [a.id, ` ${a.id} `, ""]),
        ).toEqual([a.id]);
        const reasonOf = async (taskId: string | null, deps: string[]) => {
          try {
            await store.task.checkDependencies(s.project.id, taskId, deps);
            return "accepted";
          } catch (e) {
            return (e as { code: string; details?: { reason?: string } }).details?.reason;
          }
        };
        expect(await reasonOf(null, [foreign.id])).toBe("unknown_dependency");
        expect(await reasonOf(null, [gone.id])).toBe("cancelled_dependency");
        expect(await reasonOf(a.id, [a.id])).toBe("self_dependency");
        // a <- b <- c: a waiting on c closes the loop through b.
        expect(await reasonOf(a.id, [c.id])).toBe("dependency_cycle");
        expect(await reasonOf(c.id, [a.id, b.id])).toBe("accepted");
        // setDependencies writes the checked list with the version check and the actor.
        const set = await store.task.setDependencies(c.id, c.version, [a.id, a.id], "both", {
          humanId: s.human.id,
        });
        expect(set.depends_on).toEqual([a.id]);
        expect(set.reason).toBe("both");
        await expectCode(
          store.task.setDependencies(c.id, c.version, [], "stale"),
          "version_conflict",
        );
      });
    });

    describe("messages", () => {
      it("needs an addressee, fills inboxes for agents and humans, and filters unread", async () => {
        await expectCode(
          store.message.send({ from_agent_id: s.alice.id, type: "info", body: "nobody" }),
          "validation",
        );
        const m1 = await store.message.send({
          from_agent_id: s.alice.id,
          to_agent_id: s.bob.id,
          type: "info",
          body: "hi bob",
        });
        const m2 = await store.message.send({
          from_agent_id: s.alice.id,
          to_human_id: s.human.id,
          type: "question",
          body: "hi ada",
        });
        await store.message.markRead(m1.id);
        expect((await store.message.inbox({ agentId: s.bob.id })).map((m) => m.id)).toEqual([
          m1.id,
        ]);
        expect(await store.message.inbox({ agentId: s.bob.id }, { unreadOnly: true })).toEqual([]);
        expect(
          (await store.message.inbox({ humanId: s.human.id }, { unreadOnly: true })).map(
            (m) => m.id,
          ),
        ).toEqual([m2.id]);
        const reply = await store.message.send({
          from_agent_id: s.bob.id,
          to_agent_id: s.alice.id,
          type: "info",
          body: "re",
          reply_to: m1.id,
        });
        expect((await store.message.replies(m1.id)).map((m) => m.id)).toEqual([reply.id]);
      });

      it("receipts come from the clock, imply earlier receipts, and the first receipt wins", async () => {
        const m = await store.message.send({
          from_agent_id: s.alice.id,
          to_agent_id: s.bob.id,
          type: "request",
          body: "do",
          requires_ack: true,
        });
        expect(m.delivered_at).toBeNull();
        await clock.advance(1_000);
        const delivered = await store.message.markDelivered(m.id);
        expect(delivered.delivered_at).toBe("2026-03-01T09:00:01.000Z");
        await clock.advance(1_000);
        const read = await store.message.markRead(m.id);
        expect(read.read_at).toBe("2026-03-01T09:00:02.000Z");
        expect(read.delivered_at).toBe("2026-03-01T09:00:01.000Z");
        await clock.advance(1_000);
        const acted = await store.message.markActed(m.id);
        expect(acted.acted_at).toBe("2026-03-01T09:00:03.000Z");
        await clock.advance(1_000);
        const again = await store.message.markActed(m.id);
        expect(again.acted_at).toBe("2026-03-01T09:00:03.000Z");
        expect(again.version).toBe(acted.version);
        const direct = await store.message.send({
          from_agent_id: s.alice.id,
          to_agent_id: s.bob.id,
          type: "info",
          body: "x",
        });
        const actedDirect = await store.message.markActed(direct.id);
        expect(actedDirect.delivered_at).toBe(actedDirect.acted_at);
        expect(actedDirect.read_at).toBe(actedDirect.acted_at);
      });

      it("unacknowledged lists requires_ack messages until they are acted on", async () => {
        const a = await store.message.send({
          from_agent_id: s.alice.id,
          to_agent_id: s.bob.id,
          type: "request",
          body: "ack me",
          requires_ack: true,
        });
        await store.message.send({
          from_agent_id: s.alice.id,
          to_agent_id: s.bob.id,
          type: "info",
          body: "fyi",
        });
        const b = await store.message.send({
          from_agent_id: s.alice.id,
          to_human_id: s.human.id,
          type: "warning",
          body: "budget",
          requires_ack: true,
        });
        await store.message.markRead(a.id);
        expect((await store.message.unacknowledged(s.alice.id)).map((m) => m.id)).toEqual([
          a.id,
          b.id,
        ]);
        await store.message.markActed(a.id);
        expect((await store.message.unacknowledged(s.alice.id)).map((m) => m.id)).toEqual([b.id]);
        expect(await store.message.unacknowledged(s.bob.id)).toEqual([]);
      });
    });

    describe("events", () => {
      it("append assigns a per-session seq, list reads after a seq, payloads round-trip", async () => {
        const other = await store.session.insert({ agent_id: s.bob.id });
        const e1 = await store.event.append(s.session.id, "note", { a: 1 }, 5);
        const e2 = await store.event.append(s.session.id, "tool_call", ["x", null], 0, {
          redacted: true,
          authorAgent: s.alice.id,
        });
        const o1 = await store.event.append(other.id, "note", "plain string");
        expect([e1.seq, e2.seq, o1.seq]).toEqual([1, 2, 1]);
        expect(e2.payload).toEqual(["x", null]);
        expect(e2.redacted).toBe(true);
        expect(e2.author_agent).toBe(s.alice.id);
        expect(e1.cost_usd_micro).toBe(5);
        expect(o1.payload).toBe("plain string");
        expect((await store.event.list(s.session.id)).map((e) => e.seq)).toEqual([1, 2]);
        expect((await store.event.list(s.session.id, 1)).map((e) => e.id)).toEqual([e2.id]);
        expect(await store.event.latestSeq(other.id)).toBe(1);
        expect(await store.event.count(s.session.id)).toBe(2);
      });

      it("ofTypes reads only the asked types, newest first, before a seq, at most a limit (d1109-chat-recall)", async () => {
        const other = await store.session.insert({ agent_id: s.bob.id });
        for (let i = 1; i <= 6; i++) {
          await store.event.append(s.session.id, i % 2 ? "chat.human" : "chat.reply", { i });
          await store.event.append(s.session.id, "tool_call", { i });
        }
        await store.event.append(other.id, "chat.human", { i: 99 });
        const all = await store.event.ofTypes(s.session.id, ["chat.human", "chat.reply"], {
          limit: 100,
        });
        expect(all.map((e) => (e.payload as { i: number }).i)).toEqual([6, 5, 4, 3, 2, 1]);
        expect(all.every((e) => e.session_id === s.session.id)).toBe(true);
        const page = await store.event.ofTypes(s.session.id, ["chat.human", "chat.reply"], {
          limit: 2,
        });
        expect(page.map((e) => e.seq)).toEqual([11, 9]);
        const before = await store.event.ofTypes(s.session.id, ["chat.human", "chat.reply"], {
          beforeSeq: 9,
          limit: 2,
        });
        expect(before.map((e) => (e.payload as { i: number }).i)).toEqual([4, 3]);
        expect(await store.event.ofTypes(s.session.id, ["chat.reply"], { limit: 10 })).toHaveLength(
          3,
        );
        expect(await store.event.ofTypes(s.session.id, [], { limit: 10 })).toEqual([]);
      });

      it("concurrent appends never collide: seqs are unique and contiguous", async () => {
        await Promise.all(
          Array.from({ length: 12 }, (_, i) => store.event.append(s.session.id, "n", { i })),
        );
        const seqs = (await store.event.list(s.session.id)).map((e) => e.seq);
        expect(seqs).toEqual(Array.from({ length: 12 }, (_, i) => i + 1));
      });

      it("is append-only: the repo has no update or delete and the database refuses both", async () => {
        const e = await store.event.append(s.session.id, "note", {});
        expect("update" in store.event).toBe(false);
        expect("delete" in store.event).toBe(false);
        expect("patch" in store.event).toBe(false);
        await expect(
          store.db.query('UPDATE "event" SET "type" = ? WHERE "id" = ?', ["x", e.id]),
        ).rejects.toSatisfy(isAppendOnlyViolation);
        await expect(
          store.db.query('DELETE FROM "event" WHERE "id" = ?', [e.id]),
        ).rejects.toSatisfy(isAppendOnlyViolation);
        expect(await store.event.get(e.id)).toEqual(e);
      });
    });

    describe("cost ledger", () => {
      async function ledger() {
        const p2 = await store.project.insert({ name: "Other" });
        const task = await store.task.insert({ project_id: s.project.id, title: "t" });
        const run = await store.run.insert({
          session_id: s.session.id,
          task_id: task.id,
          specialist: "coder",
          model: "m-big",
        });
        const base = { human_id: s.human.id, agent_id: s.alice.id, kind: "api" as const };
        await store.costLedger.record({
          ...base,
          project_id: s.project.id,
          session_id: s.session.id,
          task_id: task.id,
          run_id: run.id,
          usd_micro: 1_000,
          chf_micro: 900,
          model: "m-big",
          specialist: "coder",
          tokens_in: 100,
          tokens_out: 10,
          occurred_at: "2026-03-01T09:00:00.000Z",
        });
        await store.costLedger.record({
          ...base,
          project_id: s.project.id,
          session_id: s.session.id,
          usd_micro: 2_000,
          chf_micro: 1_800,
          model: "m-small",
          specialist: "tester",
          tokens_in: 50,
          occurred_at: "2026-03-01T10:00:00.000Z",
          kind: "subscription",
          plan_usage_share: 0.42,
        });
        await store.costLedger.record({
          ...base,
          project_id: p2.id,
          usd_micro: 4_000,
          chf_micro: 3_600,
          model: "m-big",
          specialist: "coder",
          occurred_at: "2026-03-02T09:00:00.000Z",
          plan_usage_share: 0.2,
        });
        await store.costLedger.record({
          human_id: s.human2.id,
          kind: "api",
          project_id: p2.id,
          usd_micro: 8_000,
          chf_micro: 7_200,
          model: "m-big",
          occurred_at: "2026-03-02T09:00:00.000Z",
        });
        return { p2, task, run };
      }

      it("sums by human, project, session, task, run and time window; plan share is a max", async () => {
        const { p2, task, run } = await ledger();
        expect(await store.costLedger.sum()).toMatchObject({
          usd_micro: 15_000,
          chf_micro: 13_500,
          entries: 4,
          tokens_in: 150,
          tokens_out: 10,
          plan_usage_share: 0.42,
        });
        expect(await store.costLedger.sum({ humanId: s.human.id })).toMatchObject({
          usd_micro: 7_000,
          entries: 3,
        });
        expect(await store.costLedger.sum({ projectId: s.project.id })).toMatchObject({
          usd_micro: 3_000,
          entries: 2,
        });
        expect(await store.costLedger.sum({ projectId: p2.id })).toMatchObject({
          usd_micro: 12_000,
          plan_usage_share: 0.2,
        });
        expect(await store.costLedger.sum({ sessionId: s.session.id })).toMatchObject({
          usd_micro: 3_000,
        });
        expect(await store.costLedger.sum({ taskId: task.id })).toMatchObject({ usd_micro: 1_000 });
        expect(await store.costLedger.sum({ runId: run.id })).toMatchObject({ usd_micro: 1_000 });
        expect(
          await store.costLedger.sum({
            from: "2026-03-01T09:30:00.000Z",
            to: "2026-03-02T00:00:00.000Z",
          }),
        ).toMatchObject({ usd_micro: 2_000, entries: 1 });
        expect(await store.costLedger.sum({ kind: "subscription" })).toMatchObject({
          usd_micro: 2_000,
        });
        expect(await store.costLedger.sum({ projectId: "none" })).toEqual({
          usd_micro: 0,
          chf_micro: 0,
          plan_usage_share: null,
          entries: 0,
          tokens_in: 0,
          tokens_out: 0,
          cache_read_tokens: 0,
          cache_write_tokens: 0,
        });
      });

      it("breaks down by model, specialist and project, largest first", async () => {
        const { p2 } = await ledger();
        expect((await store.costLedger.byModel()).map((b) => [b.key, b.usd_micro])).toEqual([
          ["m-big", 13_000],
          ["m-small", 2_000],
        ]);
        expect(
          (await store.costLedger.bySpecialist({ humanId: s.human.id })).map((b) => [
            b.key,
            b.usd_micro,
          ]),
        ).toEqual([
          ["coder", 5_000],
          ["tester", 2_000],
        ]);
        expect(
          (await store.costLedger.byProject()).map((b) => [b.key, b.usd_micro, b.entries]),
        ).toEqual([
          [p2.id, 12_000, 2],
          [s.project.id, 3_000, 2],
        ]);
        expect(
          (await store.costLedger.bySpecialist({ humanId: s.human2.id })).map((b) => b.key),
        ).toEqual([null]);
      });

      it("byTaskOf: each task now in the project with every row booked to it, whatever project the row names (d1116-budget-all, BA-9)", async () => {
        const { p2, task } = await ledger();
        // The task's earlier rows stayed on the project it came from (Make one project moves
        // the task row, never the ledger's).
        await store.costLedger.record({
          human_id: s.human.id,
          kind: "api",
          project_id: p2.id,
          task_id: task.id,
          usd_micro: 500,
          chf_micro: 450,
          model: "m-big",
          occurred_at: "2026-02-20T09:00:00.000Z",
        });
        const other = await store.task.insert({ project_id: p2.id, title: "elsewhere" });
        await store.costLedger.record({
          human_id: s.human.id,
          kind: "api",
          project_id: s.project.id,
          task_id: other.id,
          usd_micro: 700,
          chf_micro: 630,
          model: "m-big",
          occurred_at: "2026-03-01T11:00:00.000Z",
        });
        expect(
          (await store.costLedger.byTaskOf(s.project.id)).map((b) => [
            b.key,
            b.usd_micro,
            b.entries,
          ]),
        ).toEqual([[task.id, 1_500, 2]]);
        // The rows of a task now in another project count there, never here.
        expect((await store.costLedger.byTaskOf(p2.id)).map((b) => [b.key, b.usd_micro])).toEqual([
          [other.id, 700],
        ]);
        // Bounded like the other sums: from inclusive, to exclusive.
        expect(
          (
            await store.costLedger.byTaskOf(s.project.id, {
              from: "2026-03-01T00:00:00.000Z",
              to: "2026-03-02T00:00:00.000Z",
            })
          ).map((b) => [b.key, b.usd_micro]),
        ).toEqual([[task.id, 1_000]]);
        expect(await store.costLedger.byTaskOf("none")).toEqual([]);
      });
    });

    describe("decisions", () => {
      it("finds an answered question regardless of case, whitespace and trailing punctuation", async () => {
        const d = await store.decision.record({
          project_id: s.project.id,
          question: "Should we use  Tabs or Spaces?",
          options: ["tabs", "spaces"],
          chosen: "spaces",
          decided_by: s.human.id,
          rationale: "team habit",
        });
        expect(d.question_normalised).toBe("should we use tabs or spaces");
        expect(
          (await store.decision.findAnswered(s.project.id, "  should we use tabs or spaces "))?.id,
        ).toBe(d.id);
        expect(
          (await store.decision.findAnswered(s.project.id, "SHOULD WE USE TABS OR SPACES?!"))?.id,
        ).toBe(d.id);
        expect(
          await store.decision.findAnswered(s.project.id, "should we use tabs"),
        ).toBeUndefined();
        const other = await store.project.insert({ name: "Other" });
        expect(
          await store.decision.findAnswered(other.id, "should we use tabs or spaces"),
        ).toBeUndefined();
      });

      it("supersede links old and new and hides the old answer", async () => {
        const d1 = await store.decision.record({
          project_id: s.project.id,
          question: "Which database?",
          chosen: "sqlite",
          decided_by: s.human.id,
        });
        const d2 = await store.decision.supersede(d1.id, {
          project_id: s.project.id,
          question: "Which database?",
          chosen: "postgres",
          decided_by: s.human.id,
        });
        expect(d2.supersedes).toBe(d1.id);
        expect((await store.decision.mustGet(d1.id)).superseded_by).toBe(d2.id);
        expect((await store.decision.findAnswered(s.project.id, "which database"))?.chosen).toBe(
          "postgres",
        );
        expect((await store.decision.current(s.project.id)).map((d) => d.id)).toEqual([d2.id]);
      });
    });

    describe("human requests", () => {
      it("lists open requests blocking first and records answers once", async () => {
        const info = await store.humanRequest.insert({
          kind: "info",
          why: "fyi",
          human_id: s.human.id,
          project_id: s.project.id,
        });
        await clock.advance(1_000);
        const cred = await store.humanRequest.insert({
          kind: "credential",
          why: "need token",
          blocking: true,
          human_id: s.human.id,
          risk: "high",
        });
        await clock.advance(1_000);
        const other = await store.humanRequest.insert({
          kind: "approval",
          why: "deploy",
          blocking: true,
          human_id: s.human2.id,
        });
        expect((await store.humanRequest.open({ humanId: s.human.id })).map((r) => r.id)).toEqual([
          cred.id,
          info.id,
        ]);
        expect((await store.humanRequest.open()).map((r) => r.id)).toEqual([
          cred.id,
          other.id,
          info.id,
        ]);
        expect(
          (await store.humanRequest.open({ projectId: s.project.id })).map((r) => r.id),
        ).toEqual([info.id]);
        const answered = await store.humanRequest.answer(
          cred.id,
          cred.version,
          { secret_ref: "github_pat" },
          s.human.id,
        );
        expect(answered).toMatchObject({
          status: "answered",
          answer: { secret_ref: "github_pat" },
          answered_by: s.human.id,
          answered_at: clock.nowIso(),
          author_human: s.human.id,
        });
        expect((await store.humanRequest.open({ humanId: s.human.id })).map((r) => r.id)).toEqual([
          info.id,
        ]);
        await expectCode(
          store.humanRequest.answer(cred.id, answered.version, "again", s.human.id),
          "validation",
        );
        await expectCode(
          store.humanRequest.answer(info.id, 99, "x", s.human.id),
          "version_conflict",
        );
        const withdrawn = await store.humanRequest.withdraw(info.id, info.version);
        expect(withdrawn.status).toBe("withdrawn");
        await expectCode(
          store.humanRequest
            .expire(other.id, other.version)
            .then((r) => store.humanRequest.withdraw(r.id, r.version)),
          "validation",
        );
      });

      // w8j-carried-rest (W8i-ma-syncpage): the pull-request answers sync's read.
      it("answeredDecisions: one human's answered decisions in write order, since a time, keyset paged", async () => {
        const card = (humanId: string, kind = "decision", status = "answered") =>
          store.humanRequest.insert({
            human_id: humanId,
            kind,
            why: "w",
            steps: [],
            options: ["A", "B"],
            blocking: false,
            risk: "low",
            status,
          });
        const first = await card(s.human.id);
        const second = await card(s.human.id);
        await card(s.human2.id);
        await card(s.human.id, "approval");
        await card(s.human.id, "decision", "open");
        await clock.advance(60_000);
        const third = await card(s.human.id);
        // Written again later: it moves to the end.
        await clock.advance(60_000);
        const rewritten = await store.humanRequest.patch(first.id, { why: "again" });
        const all = await store.humanRequest.answeredDecisions(s.human.id, { limit: 10 });
        expect(all.map((r) => r.id)).toEqual([second.id, third.id, first.id]);
        const since = await store.humanRequest.answeredDecisions(s.human.id, {
          since: third.updated_at,
          limit: 10,
        });
        expect(since.map((r) => r.id)).toEqual([third.id, first.id]);
        const page1 = await store.humanRequest.answeredDecisions(s.human.id, { limit: 2 });
        const last = page1.at(-1);
        if (!last) throw new Error("empty page");
        const page2 = await store.humanRequest.answeredDecisions(s.human.id, {
          after: { updatedAt: last.updated_at, id: last.id },
          limit: 2,
        });
        expect([...page1, ...page2].map((r) => r.id)).toEqual([second.id, third.id, first.id]);
        expect(page2[0]?.updated_at).toBe(rewritten.updated_at);
      });
    });

    describe("lessons", () => {
      it("keeps private lessons private: agent B cannot read agent A's through the repo API", async () => {
        // On Postgres the private scope never enters the shared store (ADR 0083, the case
        // below): the add is refused and Alice's private row simply does not exist here.
        const privateAdd = store.lesson.add({
          scope: "agent_private",
          owner_agent_id: s.alice.id,
          text: "Alice secret habit",
          tags: ["habit"],
        });
        if (store.dialect === "postgres") await expectCode(privateAdd, "MEMORY_SCOPE_VIOLATION");
        else await privateAdd;
        const shared = await store.lesson.add({
          scope: "shared",
          text: "Shared habit",
          tags: ["habit"],
        });
        const critic = await store.lesson.add({
          scope: "critic",
          text: "Critic habit",
          tags: ["habit"],
        });
        const asBob = await store.lesson.search({
          scope: "agent_private",
          ownerAgentId: s.bob.id,
          tags: ["habit"],
        });
        expect(asBob).toEqual([]);
        const asBobText = await store.lesson.search({
          scope: "agent_private",
          ownerAgentId: s.bob.id,
          text: "alice",
        });
        expect(asBobText).toEqual([]);
        await expectCode(store.lesson.search({ scope: "agent_private" }), "validation");
        expect(
          (await store.lesson.search({ scope: "agent_private", ownerAgentId: s.alice.id })).map(
            (l) => l.text,
          ),
        ).toEqual(store.dialect === "postgres" ? [] : ["Alice secret habit"]);
        expect(
          (await store.lesson.search({ scope: "shared", tags: ["habit"] })).map((l) => l.id),
        ).toEqual([shared.id]);
        expect((await store.lesson.search({ scope: "critic" })).map((l) => l.id)).toEqual([
          critic.id,
        ]);
        // The scope rule runs before the owner check, so the shared store refuses this add for
        // its scope; the local store refuses it for the missing owner.
        await expectCode(
          store.lesson.add({ scope: "agent_private", text: "no owner" }),
          store.dialect === "postgres" ? "MEMORY_SCOPE_VIOLATION" : "validation",
        );
      });

      it("keeps private rows out of the shared store: Postgres refuses an agent_private write, SQLite accepts it", async () => {
        // Spec "private memory ... never leave[s] that PC"; ADR 0002: private rows exist only in
        // the local SQLite, the Postgres adapter throws MEMORY_SCOPE_VIOLATION on a private write.
        const shared = await store.lesson.add({ scope: "shared", text: "Shared habit" });
        const privateWrite = () =>
          store.lesson.add({
            scope: "agent_private",
            owner_agent_id: s.alice.id,
            text: "Alice secret habit",
          });
        if (store.dialect === "postgres") {
          const err = await expectCode(privateWrite(), "MEMORY_SCOPE_VIOLATION");
          expect(err.details).toMatchObject({ scope: "agent_private", dialect: "postgres" });
          await expectCode(
            store.lesson.update(shared.id, shared.version, {
              scope: "agent_private",
              owner_agent_id: s.alice.id,
            }),
            "MEMORY_SCOPE_VIOLATION",
          );
          await expectCode(
            store.lesson.patch(shared.id, { scope: "agent_private", owner_agent_id: s.alice.id }),
            "MEMORY_SCOPE_VIOLATION",
          );
          await expectCode(
            store.lesson.supersede(shared.id, {
              text: "Shared habit, now private",
              scope: "agent_private",
              owner_agent_id: s.alice.id,
            }),
            "MEMORY_SCOPE_VIOLATION",
          );
          expect(await store.lesson.count({ scope: "agent_private" })).toBe(0);
          const untouched = await store.lesson.mustGet(shared.id);
          expect(untouched.scope).toBe("shared");
          expect(untouched.version).toBe(shared.version);
          expect(untouched.superseded_by).toBeNull();
        } else {
          const row = await privateWrite();
          expect(row.scope).toBe("agent_private");
          const next = await store.lesson.supersede(row.id, { text: "Alice newer habit" });
          expect(next.scope).toBe("agent_private");
          expect(await store.lesson.count({ scope: "agent_private" })).toBe(2);
        }
      });

      it("searches by tags, text and status; touch, retire and supersede behave", async () => {
        const a = await store.lesson.add({
          scope: "shared",
          text: "Run the linter before pushing",
          tags: ["ci", "lint"],
          confidence: 0.9,
        });
        const b = await store.lesson.add({
          scope: "shared",
          text: "Pin dependency versions",
          tags: ["ci"],
          confidence: 0.5,
          pinned: true,
        });
        const c = await store.lesson.add({
          scope: "shared",
          text: "Old advice",
          tags: ["ci"],
          status: "retired",
        });
        expect(
          (await store.lesson.search({ scope: "shared", tags: ["ci"] })).map((l) => l.id),
        ).toEqual([b.id, a.id]);
        expect(
          (await store.lesson.search({ scope: "shared", tags: ["ci", "lint"] })).map((l) => l.id),
        ).toEqual([a.id]);
        expect(
          (await store.lesson.search({ scope: "shared", text: "LINTER" })).map((l) => l.id),
        ).toEqual([a.id]);
        expect(
          (await store.lesson.search({ scope: "shared", text: "100%" })).map((l) => l.id),
        ).toEqual([]);
        expect(
          (await store.lesson.search({ scope: "shared", status: "retired" })).map((l) => l.id),
        ).toEqual([c.id]);
        expect((await store.lesson.search({ scope: "shared", limit: 1 })).map((l) => l.id)).toEqual(
          [b.id],
        );
        await clock.advance(10_000);
        const touched = await store.lesson.touch(a.id);
        expect(touched.hit_count).toBe(1);
        expect(touched.last_used).toBe(clock.nowIso());
        expect((await store.lesson.touch(a.id)).hit_count).toBe(2);
        const retired = await store.lesson.retire(b.id, b.version);
        expect(retired.status).toBe("retired");
        const next = await store.lesson.supersede(a.id, {
          text: "Run lint and tests before pushing",
        });
        expect(next.scope).toBe("shared");
        expect(next.tags).toEqual(["ci", "lint"]);
        const old = await store.lesson.mustGet(a.id);
        expect(old.superseded_by).toBe(next.id);
        expect(old.status).toBe("retired");
        expect((await store.lesson.search({ scope: "shared" })).map((l) => l.id)).toEqual([
          next.id,
        ]);
        await expectCode(store.lesson.touch("missing"), "not_found");
      });
    });

    describe("change log", () => {
      it("records changes, lists undoable ones until they expire, and marks undone", async () => {
        const perm = await store.changeLog.record({
          human_id: s.human.id,
          project_id: s.project.id,
          commands: [{ name: "project.switch" }],
          scope: "session",
          source: "voice",
          sentence: "Switched to Demo.",
        });
        await clock.advance(1_000);
        const temp = await store.changeLog.record({
          human_id: s.human.id,
          project_id: s.project.id,
          commands: [{ name: "budget.set", usd_micro: 20_000_000 }],
          before: { usd_micro: 5_000_000 },
          after: { usd_micro: 20_000_000 },
          scope: "project",
          source: "chat",
          sentence: "Raised tonight's budget.",
          expires_at: "2026-03-02T06:00:00.000Z",
        });
        const fixed = await store.changeLog.record({
          human_id: s.human2.id,
          commands: [],
          scope: "global",
          source: "ui",
          sentence: "Deleted a repo.",
          undo_state: "irreversible",
        });
        expect((await store.changeLog.undoable()).map((c) => c.id)).toEqual([temp.id, perm.id]);
        expect((await store.changeLog.undoable({ humanId: s.human2.id })).map((c) => c.id)).toEqual(
          [],
        );
        expect(
          (
            await store.changeLog.undoable({ projectId: s.project.id }, "2026-03-02T06:00:00.000Z")
          ).map((c) => c.id),
        ).toEqual([perm.id]);
        const undone = await store.changeLog.markUndone(perm.id, perm.version);
        expect(undone.undo_state).toBe("undone");
        expect(undone.undone_at).toBe(clock.nowIso());
        await clock.set("2026-03-02T06:00:00.000Z");
        expect((await store.changeLog.expireDue()).map((c) => c.id)).toEqual([temp.id]);
        expect((await store.changeLog.mustGet(temp.id)).undo_state).toBe("expired");
        expect(await store.changeLog.undoable()).toEqual([]);
        expect((await store.changeLog.mustGet(fixed.id)).undo_state).toBe("irreversible");
        expect((await store.changeLog.forProject(s.project.id)).map((c) => c.id)).toEqual([
          temp.id,
          perm.id,
        ]);
      });
    });

    describe("devices", () => {
      it("registers with paired_at, tracks last_seen, and revocation removes it from the active list", async () => {
        const key = ["ed25519:", "A".repeat(43), "="].join(""); // not-a-secret
        const d = await store.device.register({
          owner_human_id: s.human.id,
          name: "Pixel",
          platform: "android",
          public_key: key,
          kind: "phone",
        });
        expect(d.paired_at).toBe(START);
        expect(d.revoked).toBe(false);
        const other = await store.device.register({
          owner_human_id: s.human.id,
          name: "Desk",
          platform: "windows",
          public_key: `${key}2`,
          kind: "desktop",
        });
        expect((await store.device.active(s.human.id)).map((x) => x.id)).toEqual([d.id, other.id]);
        await clock.advance(2_000);
        expect((await store.device.seen(d.id)).last_seen).toBe(clock.nowIso());
        const revoked = await store.device.revoke(d.id, (await store.device.mustGet(d.id)).version);
        expect(revoked.revoked).toBe(true);
        expect(revoked.revoked_at).toBe(clock.nowIso());
        expect((await store.device.active(s.human.id)).map((x) => x.id)).toEqual([other.id]);
        expect((await store.device.byPublicKey(`${key}2`))?.id).toBe(other.id);
        await expect(
          store.device.register({
            owner_human_id: s.human.id,
            name: "Dup",
            platform: "linux",
            public_key: key,
            kind: "desktop",
          }),
        ).rejects.toThrow();
      });

      it("push targets are the human's active devices holding a token; a cleared token drops out", async () => {
        const key = ["ed25519:", "P".repeat(43), "="].join(""); // not-a-secret
        const phone = await store.device.register({
          owner_human_id: s.human.id,
          name: "Pixel",
          platform: "android",
          public_key: key,
          kind: "phone",
          push_token: "fcm-registration-1",
        });
        const bare = await store.device.register({
          owner_human_id: s.human.id,
          name: "Tablet",
          platform: "android",
          public_key: `${key}2`,
          kind: "phone",
        });
        expect((await store.device.pushTargets(s.human.id)).map((d) => d.id)).toEqual([phone.id]);
        const refreshed = await store.device.setPushToken(bare.id, "fcm-registration-2");
        expect(refreshed.push_token).toBe("fcm-registration-2");
        expect(refreshed.version).toBe(bare.version + 1);
        await store.device.setPushToken(phone.id, null);
        expect((await store.device.pushTargets(s.human.id)).map((d) => d.id)).toEqual([bare.id]);
        await store.device.revoke(bare.id, refreshed.version);
        expect(await store.device.pushTargets(s.human.id)).toEqual([]);
      });
    });

    describe("queue and remote commands", () => {
      it("queue items are consumed or dismissed once, highest priority first", async () => {
        const low = await store.queue.enqueue({
          project_id: s.project.id,
          human_id: s.human.id,
          kind: "note",
          text: "low",
          priority: 1,
        });
        const high = await store.queue.enqueue({
          project_id: s.project.id,
          human_id: s.human.id,
          kind: "idea",
          text: "high",
          priority: 5,
        });
        expect((await store.queue.pending(s.project.id)).map((q) => q.id)).toEqual([
          high.id,
          low.id,
        ]);
        const consumed = await store.queue.consume(high.id, high.version, s.session.id);
        expect(consumed).toMatchObject({ status: "consumed", consumed_by_session: s.session.id });
        await expectCode(
          store.queue.consume(high.id, consumed.version, s.session.id),
          "validation",
        );
        expect((await store.queue.dismiss(low.id, low.version)).status).toBe("dismissed");
        expect(await store.queue.pending(s.project.id)).toEqual([]);
      });

      it("consume checks the version it was given and never takes a dismissed item; inside a transaction a refused item rolls the batch back", async () => {
        const note = await store.queue.enqueue({
          project_id: s.project.id,
          human_id: s.human.id,
          kind: "note",
          text: "note",
          priority: 3,
        });
        const gone = await store.queue.enqueue({
          project_id: s.project.id,
          human_id: s.human.id,
          kind: "correction",
          text: "gone",
          priority: 2,
        });
        // A version the caller did not read (the item was edited since) is a conflict.
        await expectCode(
          store.queue.consume(note.id, note.version + 1, s.session.id),
          "version_conflict",
        );
        expect(await store.queue.mustGet(note.id)).toMatchObject({
          status: "queued",
          version: 1,
          consumed_by_session: null,
        });
        // Dismissed is final: the workflow graph refuses the consume before any write.
        const dismissed = await store.queue.dismiss(gone.id, gone.version);
        await expectCode(
          store.queue.consume(gone.id, dismissed.version, s.session.id),
          "validation",
        );
        expect(await store.queue.mustGet(gone.id)).toMatchObject({
          status: "dismissed",
          consumed_by_session: null,
        });
        // The runner consumes a brief's items in one transaction: a refused item the caller
        // does not catch rolls the already consumed ones back.
        await expectCode(
          store.transaction(async (tx) => {
            await tx.queue.consume(note.id, note.version, s.session.id);
            await tx.queue.consume(gone.id, dismissed.version, s.session.id);
          }),
          "validation",
        );
        expect(await store.queue.mustGet(note.id)).toMatchObject({ status: "queued", version: 1 });
        expect(await store.queue.pending(s.project.id)).toHaveLength(1);
        const consumed = await store.queue.consume(note.id, note.version, s.session.id);
        expect(consumed).toMatchObject({
          status: "consumed",
          consumed_by_session: s.session.id,
          version: 2,
        });
        expect(await store.queue.pending(s.project.id)).toEqual([]);
      });

      it("remote command pick-up is atomic: concurrent pickers get it exactly once", async () => {
        const key = ["pk-", "B".repeat(40)].join(""); // not-a-secret
        const phone = await store.device.register({
          owner_human_id: s.human.id,
          name: "Phone",
          platform: "android",
          public_key: key,
          kind: "phone",
        });
        const cmd = await store.remoteCommand.enqueue({
          device_id: phone.id,
          target: "pc",
          command: "session.start",
          params: { project: s.project.id },
        });
        const results = await Promise.all(
          Array.from({ length: 6 }, () => store.remoteCommand.pickUpById(cmd.id)),
        );
        expect(results.filter(Boolean)).toHaveLength(1);
        const picked = results.find(Boolean);
        expect(picked).toMatchObject({ status: "picked_up", picked_up_at: clock.nowIso() });
        expect(await store.remoteCommand.pending("pc")).toEqual([]);
        const done = await store.remoteCommand.complete(cmd.id, { ok: true });
        expect(done).toMatchObject({ status: "done", result: { ok: true } });
        await expectCode(store.remoteCommand.complete(cmd.id), "validation");
      });

      it("pickUp takes the oldest pending command for a target, honouring a specific target device", async () => {
        const key = ["pk-", "C".repeat(40)].join(""); // not-a-secret
        const phone = await store.device.register({
          owner_human_id: s.human.id,
          name: "Phone",
          platform: "android",
          public_key: key,
          kind: "phone",
        });
        const pc = await store.device.register({
          owner_human_id: s.human.id,
          name: "PC",
          platform: "linux",
          public_key: `${key}pc`,
          kind: "desktop",
        });
        const first = await store.remoteCommand.enqueue({
          device_id: phone.id,
          target: "pc",
          command: "session.start",
        });
        await clock.advance(1_000);
        const forOther = await store.remoteCommand.enqueue({
          device_id: phone.id,
          target: "pc",
          target_device_id: phone.id,
          command: "session.stop",
        });
        await clock.advance(1_000);
        const second = await store.remoteCommand.enqueue({
          device_id: phone.id,
          target: "pc",
          target_device_id: pc.id,
          command: "session.pause",
        });
        await store.remoteCommand.enqueue({
          device_id: phone.id,
          target: "cloud",
          command: "session.start",
        });
        const [a, b] = await Promise.all([
          store.remoteCommand.pickUp("pc", { deviceId: pc.id }),
          store.remoteCommand.pickUp("pc", { deviceId: pc.id }),
        ]);
        expect([a?.id, b?.id].sort()).toEqual([first.id, second.id].sort());
        expect(await store.remoteCommand.pickUp("pc", { deviceId: pc.id })).toBeUndefined();
        expect((await store.remoteCommand.pickUp("pc"))?.id).toBe(forOther.id);
        expect((await store.remoteCommand.fail(forOther.id, { error: "offline" })).status).toBe(
          "failed",
        );
        expect((await store.remoteCommand.pending("cloud")).map((c) => c.command)).toEqual([
          "session.start",
        ]);
      });

      it("pickUp with an owner filter takes only commands issued by the owner's devices (ADR 0033 8b)", async () => {
        const key = ["pk-", "D".repeat(40)].join(""); // not-a-secret
        const phoneA = await store.device.register({
          owner_human_id: s.human.id,
          name: "Ada's phone",
          platform: "android",
          public_key: `${key}a`,
          kind: "phone",
        });
        const phoneB = await store.device.register({
          owner_human_id: s.human2.id,
          name: "Bob's phone",
          platform: "android",
          public_key: `${key}b`,
          kind: "phone",
        });
        const revokedA = await store.device.register({
          owner_human_id: s.human.id,
          name: "Ada's old phone",
          platform: "android",
          public_key: `${key}r`,
          kind: "phone",
        });
        await store.device.revoke(revokedA.id, revokedA.version);
        // Bob's command is the oldest; without the filter it would be taken first.
        const fromB = await store.remoteCommand.enqueue({
          device_id: phoneB.id,
          target: "pc",
          command: "kill",
        });
        await clock.advance(1_000);
        const fromA = await store.remoteCommand.enqueue({
          device_id: phoneA.id,
          target: "pc",
          command: "start",
        });
        await clock.advance(1_000);
        const fromRevoked = await store.remoteCommand.enqueue({
          device_id: revokedA.id,
          target: "pc",
          command: "stop",
        });
        // By the owner: Ada's runner sees Ada's commands, Bob's stays pending for Bob's runner.
        expect((await store.remoteCommand.pickUp("pc", { ownerHumanId: s.human.id }))?.id).toBe(
          fromA.id,
        );
        // A revoked device of the owner is still handed over (the runner refuses it visibly).
        expect((await store.remoteCommand.pickUp("pc", { ownerHumanId: s.human.id }))?.id).toBe(
          fromRevoked.id,
        );
        expect(
          await store.remoteCommand.pickUp("pc", { ownerHumanId: s.human.id }),
        ).toBeUndefined();
        expect((await store.remoteCommand.mustGet(fromB.id)).status).toBe("pending");
        // By the agent: the owner is resolved through agent.owner_human_id in SQL.
        expect(await store.remoteCommand.pickUp("pc", { agentId: s.alice.id })).toBeUndefined();
        expect((await store.remoteCommand.pickUp("pc", { agentId: s.bob.id }))?.id).toBe(fromB.id);
        // An unknown agent matches nothing; a device filter combines with the owner filter.
        const later = await store.remoteCommand.enqueue({
          device_id: phoneA.id,
          target: "pc",
          target_device_id: phoneB.id,
          command: "pause",
        });
        expect(
          await store.remoteCommand.pickUp("pc", { agentId: "no-such-agent" }),
        ).toBeUndefined();
        expect(
          await store.remoteCommand.pickUp("pc", { ownerHumanId: s.human.id, deviceId: phoneA.id }),
        ).toBeUndefined();
        expect((await store.remoteCommand.pickUp("pc", { ownerHumanId: s.human.id }))?.id).toBe(
          later.id,
        );
      });
    });

    describe("sessions and runs", () => {
      it("follows the session graph, stamps start and end, and counts spend atomically", async () => {
        let session = await store.session.insert({
          agent_id: s.alice.id,
          project_id: s.project.id,
          budget_cap_usd_micro: 5_000_000,
          step_cap: 50,
        });
        expect(session.status).toBe("planned");
        await clock.advance(1_000);
        session = await store.session.start(session.id, session.version);
        expect(session).toMatchObject({ status: "running", started_at: clock.nowIso() });
        await Promise.all([
          store.session.recordSpend(session.id, 1_000),
          store.session.recordSpend(session.id, 2_000, 2),
          store.session.recordSpend(session.id, 500, 0),
        ]);
        session = await store.session.mustGet(session.id);
        expect(session.spent_usd_micro).toBe(3_500);
        expect(session.steps).toBe(3);
        // TR-13: a task's spent figure grows the same way, in one statement each.
        const costed = await store.task.insert({ project_id: s.project.id, title: "costed" });
        await Promise.all([
          store.task.addCost(costed.id, 1_000),
          store.task.addCost(costed.id, 2_500),
          store.task.addCost(costed.id, 0),
        ]);
        expect((await store.task.mustGet(costed.id)).actual_cost_usd_micro).toBe(3_500);
        expect((await store.session.active(s.alice.id)).map((x) => x.id)).toContain(session.id);
        await expectCode(
          store.session.setStatus(session.id, session.version, "planned"),
          "validation",
        );
        await clock.advance(1_000);
        const paused = await store.session.setStatus(session.id, session.version, "paused");
        expect(paused.ended_at).toBeNull();
        const ended = await store.session.setStatus(paused.id, paused.version, "stopped", {
          summary: "halted",
          handoff: { next: ["resume"] },
        });
        expect(ended).toMatchObject({
          status: "stopped",
          ended_at: clock.nowIso(),
          summary: "halted",
          handoff: { next: ["resume"] },
        });
        expect((await store.session.active(s.alice.id)).map((x) => x.id)).not.toContain(session.id);
        expect((await store.session.latestForAgent(s.alice.id))?.id).toBe(session.id);
        const run = await store.run.insert({
          session_id: session.id,
          specialist: "coder",
          model: "m",
          depth: 1,
        });
        const child = await store.run.insert({
          session_id: session.id,
          specialist: "tester",
          model: "m",
          parent_run_id: run.id,
          depth: 2,
        });
        const finished = await store.run.finish(run.id, run.version, {
          tokens_in: 10,
          tokens_out: 5,
          cost_usd_micro: 123,
          ttft_ms: 300,
          duration_ms: 2_000,
          outcome: "success",
          timed_out: false,
          artifacts: ["pr#1"],
        });
        expect(finished).toMatchObject({
          tokens_in: 10,
          ttft_ms: 300,
          outcome: "success",
          timed_out: false,
          artifacts: ["pr#1"],
          version: 2,
        });
        expect((await store.run.children(run.id)).map((r) => r.id)).toEqual([child.id]);
        expect((await store.run.forSession(session.id)).map((r) => r.id)).toEqual([
          run.id,
          child.id,
        ]);
      });

      it("latestForAgent picks the newest row, or with `ended` the row that ended last (the startup checklist's last session)", async () => {
        // The seed left Alice a planned session; the runner inserts the new row before the
        // checklist runs, so the newest row is never the session to diff against.
        const first = await store.session.insert({
          agent_id: s.alice.id,
          project_id: s.project.id,
        });
        await clock.advance(1_000);
        const started = await store.session.start(first.id, first.version);
        await clock.advance(1_000);
        const firstEnded = await store.session.setStatus(started.id, started.version, "completed", {
          summary: "first done",
        });
        await clock.advance(1_000);
        const later = await store.session.insert({
          agent_id: s.alice.id,
          project_id: s.project.id,
        });
        await clock.advance(1_000);
        const current = await store.session.insert({
          agent_id: s.alice.id,
          project_id: s.project.id,
        });
        const bobs = await store.session.insert({ agent_id: s.bob.id, project_id: s.project.id });
        expect((await store.session.latestForAgent(s.alice.id))?.id).toBe(current.id);
        expect((await store.session.latestForAgent(s.alice.id, { ended: true }))?.id).toBe(
          firstEnded.id,
        );
        // another agent's sessions never count, and no ended session is undefined
        expect(await store.session.latestForAgent(s.bob.id, { ended: true })).toBeUndefined();
        await clock.advance(1_000);
        await store.session.setStatus(bobs.id, bobs.version, "stopped");
        expect((await store.session.latestForAgent(s.bob.id, { ended: true }))?.id).toBe(bobs.id);
        // ordered by the end, not the start: the row that ended last wins
        await clock.advance(1_000);
        await store.session.setStatus(current.id, current.version, "stopped");
        await clock.advance(1_000);
        const laterEnded = await store.session.setStatus(later.id, later.version, "stopped", {
          summary: "later done",
        });
        expect((await store.session.latestForAgent(s.alice.id, { ended: true }))?.id).toBe(
          laterEnded.id,
        );
        expect((await store.session.latestForAgent(s.alice.id, { ended: false }))?.id).toBe(
          current.id,
        );
      });

      // d1109-sessions (ADR 0116): a project's Sessions list, a keyset page at a time, and its
      // one figure per session from the ledger, split by the credential that paid.
      describe("a project's sessions (d1109-sessions)", () => {
        async function listed() {
          const other = await store.project.insert({ name: "Other" });
          const key = await store.billingSource.insert({
            human_id: s.human.id,
            kind: "api_key",
            label: "API key",
          });
          const sub = await store.billingSource.insert({
            human_id: s.human.id,
            kind: "subscription",
            label: "Subscription",
          });
          const at = async (fields: Record<string, unknown>) => {
            await clock.advance(1_000);
            return store.session.insert({
              agent_id: s.alice.id,
              project_id: s.project.id,
              ...fields,
            });
          };
          // The seed's session (no run, no ledger row, planned) works now: listed.
          const ran = await at({ status: "planned" });
          await store.session.setStatus(ran.id, ran.version, "running");
          const ranRow = await store.session.mustGet(ran.id);
          await store.session.setStatus(ranRow.id, ranRow.version, "completed");
          await store.run.insert({ session_id: ran.id, specialist: "coder", model: "m" });
          const spent = await at({});
          const spentRow = await store.session.setStatus(spent.id, spent.version, "running");
          await store.session.setStatus(spentRow.id, spentRow.version, "stopped");
          const book = (sessionId: string, usd: number, source: string | null, project = true) =>
            store.costLedger.record({
              human_id: s.human.id,
              kind: "api",
              project_id: project ? s.project.id : null,
              session_id: sessionId,
              billing_source_id: source,
              usd_micro: usd,
              chf_micro: Math.round(usd * 0.9),
              model: "m",
            });
          await book(spent.id, 1_000, key.id);
          await book(spent.id, 3_000, sub.id);
          await book(spent.id, 500, key.id);
          await book(ran.id, 2_000, null);
          // Nothing ran and nothing was spent: not listed.
          const empty = await at({});
          const emptyRow = await store.session.setStatus(empty.id, empty.version, "running");
          await store.session.setStatus(emptyRow.id, emptyRow.version, "completed");
          // The planning call: listed by its plan alone.
          const planning = await at({
            plan: { intake: { project_id: s.project.id } },
            reason: "intake of Demo",
            author_agent: s.alice.id,
          });
          const planningRow = await store.session.setStatus(
            planning.id,
            planning.version,
            "running",
          );
          await store.session.setStatus(planningRow.id, planningRow.version, "failed");
          // The conversation's row and another project's session: never listed here.
          const chat = await at({ summary: "conversation", status: "planned" });
          await book(chat.id, 700, key.id);
          await store.costLedger.record({
            human_id: s.human.id,
            kind: "api",
            project_id: other.id,
            session_id: chat.id,
            usd_micro: 9_000,
            chf_micro: 8_100,
            model: "m",
          });
          const elsewhere = await store.session.insert({
            agent_id: s.alice.id,
            project_id: other.id,
          });
          await store.run.insert({ session_id: elsewhere.id, specialist: "coder", model: "m" });
          // A session working now.
          const working = await at({});
          await store.session.start(working.id, working.version);
          return { ran, spent, empty, planning, chat, working, key, sub, other };
        }

        it("pages newest first by start, keeps the listed rule, and a cursor continues without a row twice or missed", async () => {
          const l = await listed();
          const ids = (rows: { id: string }[]) => rows.map((r) => r.id);
          // The seed's session is planned (works now): listed too, oldest.
          const all = await store.session.pageForProject(s.project.id, { limit: 50 });
          expect(ids(all)).toEqual([
            l.working.id,
            l.planning.id,
            l.spent.id,
            l.ran.id,
            s.session.id,
          ]);
          expect(await store.session.listedCountForProject(s.project.id)).toBe(5);
          const ended = await store.session.pageForProject(s.project.id, {
            limit: 50,
            ended: true,
          });
          expect(ids(ended)).toEqual([l.planning.id, l.spent.id, l.ran.id]);
          // One at a time, with a session that starts between two pages.
          const seen: string[] = [];
          let before: { createdAt: string; id: string } | undefined;
          for (let i = 0; i < 10; i++) {
            const page = await store.session.pageForProject(s.project.id, {
              limit: 1,
              ended: true,
              ...(before ? { before } : {}),
            });
            if (!page.length) break;
            seen.push(...ids(page));
            const last = page[page.length - 1] as { created_at: string; id: string };
            before = { createdAt: last.created_at, id: last.id };
            if (i === 0) {
              await clock.advance(1_000);
              const late = await store.session.insert({
                agent_id: s.alice.id,
                project_id: s.project.id,
              });
              await store.run.insert({ session_id: late.id, specialist: "coder", model: "m" });
            }
          }
          expect(seen).toEqual([l.planning.id, l.spent.id, l.ran.id]);
          // Two rows that started in the same millisecond keep one order, by id.
          const t = clock.nowIso();
          const a = await store.session.insert({ agent_id: s.alice.id, project_id: l.other.id });
          const b = await store.session.insert({ agent_id: s.alice.id, project_id: l.other.id });
          expect([a.created_at, b.created_at]).toEqual([t, t]);
          await store.run.insert({ session_id: a.id, specialist: "coder", model: "m" });
          await store.run.insert({ session_id: b.id, specialist: "coder", model: "m" });
          const tied = (await store.session.pageForProject(l.other.id, { limit: 50 })).filter(
            (r) => r.created_at === t,
          );
          expect(ids(tied)).toEqual([a.id, b.id].sort().reverse());
          const second = await store.session.pageForProject(l.other.id, {
            limit: 50,
            before: { createdAt: t, id: [a.id, b.id].sort().reverse()[0] as string },
          });
          expect(ids(second)[0]).toBe([a.id, b.id].sort()[0]);
        });

        // l4-starts-sessions, run L4 (L4-money-201; ADR 0116 point 5, amended 2026-11-23): live
        // check 4's Start with only a refused key ended at once to wait (no run, no ledger row)
        // and the Sessions tab said "No sessions yet." while Last result pointed to it.
        it("lists a person's start and a session that ended to wait, with no run and no money, but not an automatic start that found nothing (l4-starts-sessions, run L4)", async () => {
          const ids = (rows: { id: string }[]) => rows.map((r) => r.id);
          const project = await store.project.insert({ name: "Waits" });
          const ended = async (
            fields: Record<string, unknown>,
            handoff: Record<string, unknown>,
          ) => {
            await clock.advance(1_000);
            const row = await store.session.insert({
              agent_id: s.alice.id,
              project_id: project.id,
              reason: "who asked for the session",
              author_agent: s.alice.id,
              ...fields,
            });
            const on = await store.session.setStatus(row.id, row.version, "running");
            await store.session.setStatus(on.id, on.version, "stopped", {
              handoff: handoff as never,
            });
            return row;
          };
          // The person's Start that met only a refused key: stopped at once to wait.
          const persons = await ended(
            { trigger: "manual", plan: { startedBy: { by: "person" } } },
            { stop_reason: "credential_wait" },
          );
          // The hands-off setting's start that found nothing: not news (design §4.8).
          await ended(
            { trigger: "message", plan: { startedBy: { by: "hands_off" } } },
            { stop_reason: "nothing_runnable" },
          );
          // A schedule's start that found nothing: not news either.
          await ended(
            { trigger: "schedule", plan: { startedBy: { by: "schedule" } } },
            { stop_reason: "nothing_runnable" },
          );
          // A hands-off start that ended to wait for Claude: it is waiting, so it is listed.
          const handsOffWaits = await ended(
            { trigger: "message", plan: { startedBy: { by: "hands_off" } } },
            { stop_reason: "credential_wait" },
          );
          // The continuation of the person's session (S-10), before it ran anything.
          const goesOn = await ended(
            {
              trigger: "manual",
              plan: { startedBy: { by: "continuation", continues: persons.id } },
            },
            { stop_reason: "credential_wait" },
          );
          const rows = await store.session.pageForProject(project.id, { limit: 50 });
          expect(ids(rows)).toEqual([goesOn.id, handsOffWaits.id, persons.id]);
          expect(await store.session.listedCountForProject(project.id)).toBe(3);
          expect(
            ids(await store.session.pageForProject(project.id, { limit: 50, ended: true })),
          ).toEqual([goesOn.id, handsOffWaits.id, persons.id]);
        });

        it("sums each session's ledger rows by the kind of credential that paid, as sum() does, and chat about the project apart", async () => {
          const l = await listed();
          const sums = await store.costLedger.sumsBySessionAndSource([
            l.spent.id,
            l.ran.id,
            l.empty.id,
          ]);
          const of = (id: string) =>
            sums
              .filter((x) => x.sessionId === id)
              .map((x) => [x.sourceKind, x.usd_micro, x.chf_micro, x.entries]);
          expect(of(l.spent.id)).toEqual([
            ["api_key", 1_500, 1_350, 2],
            ["subscription", 3_000, 2_700, 1],
          ]);
          expect(of(l.ran.id)).toEqual([[null, 2_000, 1_800, 1]]);
          expect(of(l.empty.id)).toEqual([]);
          for (const id of [l.spent.id, l.ran.id]) {
            const total = await store.costLedger.sum({ sessionId: id });
            const split = sums.filter((x) => x.sessionId === id);
            expect(split.reduce((n, x) => n + x.usd_micro, 0)).toBe(total.usd_micro);
            expect(split.reduce((n, x) => n + x.chf_micro, 0)).toBe(total.chf_micro);
          }
          expect(await store.costLedger.sumsBySessionAndSource([])).toEqual([]);
          // Chat about the project: the conversation's rows booked to it, nothing else.
          expect(await store.costLedger.chatSpendForProject(s.project.id)).toMatchObject({
            usd_micro: 700,
            chf_micro: 630,
            entries: 1,
          });
          expect(await store.costLedger.chatSpendForProject(l.other.id)).toMatchObject({
            usd_micro: 9_000,
            entries: 1,
          });
        });
      });
    });

    describe("reasons on milestone and plan changes (B.5)", () => {
      it("a milestone change carries the reason and the actor, bumps the version and refuses a stale one", async () => {
        const m = await store.milestone.insert({
          project_id: s.project.id,
          name: "M1",
          reason: "planned from the brief",
          author_agent: s.alice.id,
        });
        expect(m).toMatchObject({ reason: "planned from the brief", author_agent: s.alice.id });
        await clock.advance(1_000);
        const changed = await store.milestone.change(
          m.id,
          m.version,
          { status: "active", target_date: "2026-04-01" },
          "kickoff moved up",
          { humanId: s.human.id },
        );
        expect(changed).toMatchObject({
          status: "active",
          target_date: "2026-04-01",
          reason: "kickoff moved up",
          author_human: s.human.id,
          author_agent: null,
          version: 2,
          updated_at: clock.nowIso(),
        });
        expect(await store.milestone.mustGet(m.id)).toEqual(changed);
        const err = await expectCode(
          store.milestone.change(m.id, m.version, { name: "stale" }, "late edit", {
            agentId: s.alice.id,
          }),
          "version_conflict",
        );
        expect(err.details).toMatchObject({ expected: 1, actual: 2, table: "milestone" });
        expect((await store.milestone.mustGet(m.id)).name).toBe("M1");
        const again = await store.milestone.change(
          changed.id,
          changed.version,
          { name: "M1 renamed" },
          "renamed after the review",
          { agentId: s.alice.id },
        );
        expect(again).toMatchObject({
          name: "M1 renamed",
          reason: "renamed after the review",
          author_agent: s.alice.id,
          author_human: null,
          version: 3,
        });
      });

      it("a milestone change without a reason or an actor is a validation error on every write path", async () => {
        const m = await store.milestone.insert({
          project_id: s.project.id,
          name: "M2",
          reason: "planned",
          author_human: s.human.id,
        });
        for (const reason of ["", "   "]) {
          const err = await expectCode(
            store.milestone.change(m.id, m.version, { name: "x" }, reason, {
              humanId: s.human.id,
            }),
            "validation",
          );
          expect(err.details).toMatchObject({ table: "milestone", missing: "reason" });
        }
        const noActor = await expectCode(
          store.milestone.change(m.id, m.version, { name: "x" }, "why", {}),
          "validation",
        );
        expect(noActor.details).toMatchObject({ table: "milestone", missing: "actor" });
        // The generic update and patch are no back door: both go through the same check.
        await expectCode(store.milestone.update(m.id, m.version, { name: "x" }), "validation");
        await expectCode(store.milestone.patch(m.id, { status: "done" }), "validation");
        await expectCode(
          store.milestone.patch(m.id, { status: "done", reason: "closing" }),
          "validation",
        );
        const viaPatch = await store.milestone.patch(m.id, {
          status: "done",
          reason: "closing",
          author_human: s.human.id,
        });
        expect(viaPatch).toMatchObject({ status: "done", reason: "closing", version: 2 });
        expect((await store.milestone.mustGet(m.id)).name).toBe("M2");
      });

      it("a session plan change carries the reason and the actor; other session writes need none", async () => {
        const plan = { items: [{ taskId: "t1" }], summary: "one task" };
        await clock.advance(1_000);
        const planned = await store.session.setPlan(
          s.session.id,
          s.session.version,
          plan,
          "planned from the brief",
          { agentId: s.alice.id },
        );
        expect(planned).toMatchObject({
          plan,
          reason: "planned from the brief",
          author_agent: s.alice.id,
          author_human: null,
          version: 2,
          updated_at: clock.nowIso(),
        });
        await expectCode(
          store.session.setPlan(s.session.id, s.session.version, plan, "stale", {
            agentId: s.alice.id,
          }),
          "version_conflict",
        );
        const blank = await expectCode(
          store.session.setPlan(planned.id, planned.version, plan, " ", { agentId: s.alice.id }),
          "validation",
        );
        expect(blank.details).toMatchObject({ table: "session", missing: "reason" });
        await expectCode(
          store.session.setPlan(planned.id, planned.version, plan, "no actor", {}),
          "validation",
        );
        // A plan written through the generic update or patch needs the same reason and actor.
        await expectCode(store.session.patch(planned.id, { plan: { items: [] } }), "validation");
        await expectCode(
          store.session.update(planned.id, planned.version, { plan: { items: [] }, reason: "cut" }),
          "validation",
        );
        const cut = await store.session.update(planned.id, planned.version, {
          plan: { items: [] },
          reason: "cut to the budget",
          author_agent: s.alice.id,
        });
        expect(cut).toMatchObject({ plan: { items: [] }, reason: "cut to the budget", version: 3 });
        // Spend, status and summary writes are not plan changes and carry no reason.
        const spent = await store.session.recordSpend(cut.id, 10);
        expect(spent.reason).toBe("cut to the budget");
        const started = await store.session.start(spent.id, spent.version);
        const summarised = await store.session.patch(started.id, { summary: "halfway" });
        expect(summarised).toMatchObject({
          summary: "halfway",
          reason: "cut to the budget",
          plan: { items: [] },
        });
      });

      it("a milestone insert, and a session insert that carries a plan, need the reason and the actor too", async () => {
        // Inserts are a write path like any other (spec B.5 "every change"): a new milestone is
        // a change to the project's plan, and a session created with a plan already filled in
        // is a plan change. The error names what is missing, as on the update paths.
        const noReason = await expectCode(
          store.milestone.insert({ project_id: s.project.id, name: "M3" }),
          "validation",
        );
        expect(noReason.details).toMatchObject({ table: "milestone", missing: "reason" });
        const noActor = await expectCode(
          store.milestone.insert({ project_id: s.project.id, name: "M3", reason: "planned" }),
          "validation",
        );
        expect(noActor.details).toMatchObject({ table: "milestone", missing: "actor" });
        expect(await store.milestone.list({ name: "M3" })).toEqual([]);
        const m = await store.milestone.insert({
          project_id: s.project.id,
          name: "M3",
          reason: "planned from the brief",
          author_agent: s.alice.id,
        });
        expect(m).toMatchObject({
          reason: "planned from the brief",
          author_agent: s.alice.id,
          author_human: null,
          version: 1,
        });
        await expectCode(
          store.milestone.insertMany([
            { project_id: s.project.id, name: "M4", reason: "x", author_human: s.human.id },
            { project_id: s.project.id, name: "M5" },
          ]),
          "validation",
        );
        // The transaction of insertMany is one write: nothing of it stays.
        expect(await store.milestone.list({ name: ["M4", "M5"] })).toEqual([]);

        // A session without a plan (the runner plans it later, with its reason) needs none;
        // the empty placeholders `{}` and `[]` are no plan either.
        const bare = await store.session.insert({ agent_id: s.alice.id });
        expect(bare.reason).toBe("");
        expect((await store.session.insert({ agent_id: s.alice.id, plan: {} })).reason).toBe("");
        expect((await store.session.insert({ agent_id: s.alice.id, plan: [] })).reason).toBe("");
        const planned = await expectCode(
          store.session.insert({
            agent_id: s.alice.id,
            plan: { items: [{ taskId: "t1" }] },
            author_agent: s.alice.id,
          }),
          "validation",
        );
        expect(planned.details).toMatchObject({ table: "session", missing: "reason" });
        await expectCode(
          store.session.insert({ agent_id: s.alice.id, plan: [{ kind: "mirror" }], reason: "why" }),
          "validation",
        );
        const withPlan = await store.session.insert({
          agent_id: s.alice.id,
          plan: { items: [], summary: "nothing ready" },
          reason: "scheduled run with nothing ready",
          author_agent: s.alice.id,
        });
        expect(withPlan).toMatchObject({
          plan: { items: [], summary: "nothing ready" },
          reason: "scheduled run with nothing ready",
          author_agent: s.alice.id,
          version: 1,
        });
      });
    });

    describe("audit log", () => {
      it("is append-only with filters by actor, tool, allowed and time", async () => {
        expect("update" in store.auditLog).toBe(false);
        expect("delete" in store.auditLog).toBe(false);
        expect("patch" in store.auditLog).toBe(false);
        const a = await store.auditLog.append({
          session_id: s.session.id,
          agent_id: s.alice.id,
          tool: "bash",
          input_summary: "ls",
          result_summary: "ok",
          allowed: true,
          cost_usd_micro: 1,
        });
        await clock.advance(60_000);
        const b = await store.auditLog.append({
          session_id: s.session.id,
          agent_id: s.alice.id,
          tool: "web",
          input_summary: "fetch",
          result_summary: "",
          allowed: false,
          denied_reason: "domain_not_allowed",
        });
        expect(a.occurred_at).toBe(START);
        expect(b.occurred_at).toBe(clock.nowIso());
        expect((await store.auditLog.list({ sessionId: s.session.id })).map((x) => x.id)).toEqual([
          a.id,
          b.id,
        ]);
        expect((await store.auditLog.list({ allowed: false })).map((x) => x.id)).toEqual([b.id]);
        expect((await store.auditLog.list({ tool: "bash" })).map((x) => x.id)).toEqual([a.id]);
        expect(
          (await store.auditLog.list({ from: "2026-03-01T09:00:30.000Z" })).map((x) => x.id),
        ).toEqual([b.id]);
        expect(
          (await store.auditLog.list({ to: "2026-03-01T09:00:30.000Z" })).map((x) => x.id),
        ).toEqual([a.id]);
        expect((await store.auditLog.list({}, { limit: 1, offset: 1 })).map((x) => x.id)).toEqual([
          b.id,
        ]);
        expect(await store.auditLog.count({ agentId: s.alice.id })).toBe(2);
        await expect(
          store.db.query('UPDATE "audit_log" SET "allowed" = ? WHERE "id" = ?', [true, b.id]),
        ).rejects.toSatisfy(isAppendOnlyViolation);
        await expect(
          store.db.query('DELETE FROM "audit_log" WHERE "id" = ?', [a.id]),
        ).rejects.toSatisfy(isAppendOnlyViolation);
        expect((await store.auditLog.get(b.id))?.allowed).toBe(false);
      });
    });

    describe("supporting repositories", () => {
      it("secret references carry grants, never values", async () => {
        const cols = allColumns(ENTITIES.secret_ref as EntityDef).map((c) => c.name);
        expect(cols.some((c) => /value|secret$|password|token$/.test(c))).toBe(false);
        const ref = await store.secretRef.insert({
          name: "github_pat",
          scope: "human",
          owner_human_id: s.human.id,
          kind: "token",
          created_by: s.human.id,
        });
        expect(await store.secretRef.isGranted(ref.id, s.alice.id)).toBe(false);
        const granted = await store.secretRef.grant(ref.id, ref.version, s.alice.id);
        expect(granted.granted_to).toEqual([s.alice.id]);
        expect(await store.secretRef.grant(ref.id, granted.version, s.alice.id)).toEqual(granted);
        expect((await store.secretRef.forAgent(s.alice.id)).map((r) => r.name)).toEqual([
          "github_pat",
        ]);
        expect(await store.secretRef.forAgent(s.bob.id)).toEqual([]);
        expect((await store.secretRef.byName(s.human.id, "github_pat"))?.id).toBe(ref.id);
        const revoked = await store.secretRef.revokeGrant(ref.id, granted.version, s.alice.id);
        expect(revoked.granted_to).toEqual([]);
        expect((await store.secretRef.markUsed(ref.id)).last_used).toBe(clock.nowIso());
      });

      it("secret grants (spec S.13): pending until every named human approved, blobs only for the named agent's install, ended grants drop their blobs", async () => {
        const cols = allColumns(ENTITIES.secret_grant as EntityDef).map((c) => c.name);
        expect(cols.some((c) => /value|secret$|password|token$/.test(c))).toBe(false);
        const blob = {
          v: 1,
          ciphertext: "Y3Q=",
          tag: "dGFn",
          iv: "aXY=",
          salt: "cw==",
          ephemeralPublicKey: "ZQ==",
        };
        const grant = await store.secretGrant.propose({
          name: "org_deploy_token",
          owner_human_id: s.human.id,
          agent_ids: [s.bob.id],
          required_human_ids: [s.human2.id],
          blobs: [{ agent_id: s.bob.id, device_id: "bob-pc", blob }],
          author_human: s.human.id,
        });
        expect(grant.status).toBe("pending");
        expect(grant.activated_at).toBeNull();
        // Pending: nothing is served, to anyone.
        expect(
          await store.secretGrant.blobFor("org_deploy_token", s.bob.id, "bob-pc"),
        ).toBeUndefined();
        expect(await store.secretGrant.activeFor(s.bob.id)).toEqual([]);
        expect((await store.secretGrant.forHuman(s.human2.id)).map((g) => g.id)).toEqual([
          grant.id,
        ]);
        expect((await store.secretGrant.forHuman(s.human.id)).map((g) => g.id)).toEqual([grant.id]);
        expect(await store.secretGrant.forHuman("nobody")).toEqual([]);
        // Only a required human's approval counts; the owner is not in the list.
        await expectCode(
          store.secretGrant.approve(grant.id, grant.version, s.human.id, null),
          "validation",
        );
        const active = await store.secretGrant.approve(
          grant.id,
          grant.version,
          s.human2.id,
          "req-1",
        );
        expect(active.status).toBe("active");
        expect(active.activated_at).toBe(clock.nowIso());
        expect(active.approvals).toEqual({
          [s.human2.id]: { at: clock.nowIso(), request_id: "req-1" },
        });
        await expectCode(
          store.secretGrant.approve(grant.id, active.version, s.human2.id, "req-1"),
          "validation",
        );
        // Served only for the named agent on the install the blob was wrapped for.
        const served = await store.secretGrant.blobFor("org_deploy_token", s.bob.id, "bob-pc");
        expect(served?.blob.blob).toEqual(blob);
        expect(
          await store.secretGrant.blobFor("org_deploy_token", s.bob.id, "bob-phone"),
        ).toBeUndefined();
        expect(
          await store.secretGrant.blobFor("org_deploy_token", s.alice.id, "bob-pc"),
        ).toBeUndefined();
        expect(await store.secretGrant.blobFor("other", s.bob.id, "bob-pc")).toBeUndefined();
        expect(await store.secretGrant.activeNamesFor(s.bob.id)).toEqual(["org_deploy_token"]);
        expect(await store.secretGrant.activeNamesFor(s.alice.id)).toEqual([]);
        expect((await store.secretGrant.markServed(grant.id)).last_served).toBe(clock.nowIso());
        // Revoked: the blobs are gone with the status, and the grant is terminal.
        const revoked = await store.secretGrant.end(
          grant.id,
          active.version + 1,
          "revoked",
          "owner revoked",
          s.human.id,
        );
        expect(revoked).toMatchObject({
          status: "revoked",
          blobs: [],
          ended_reason: "owner revoked",
        });
        expect(
          await store.secretGrant.blobFor("org_deploy_token", s.bob.id, "bob-pc"),
        ).toBeUndefined();
        await expectCode(
          store.secretGrant.end(grant.id, revoked.version, "cancelled", "x"),
          "validation",
        );
        expect((await store.secretGrant.forOwner(s.human.id, "revoked")).map((g) => g.id)).toEqual([
          grant.id,
        ]);
        // A refusal cancels a pending grant; an active one can only be revoked.
        const second = await store.secretGrant.propose({
          name: "org_deploy_token",
          owner_human_id: s.human.id,
          agent_ids: [s.bob.id],
          required_human_ids: [s.human2.id],
          blobs: [{ agent_id: s.bob.id, device_id: "bob-pc", blob }],
        });
        const cancelled = await store.secretGrant.end(
          second.id,
          second.version,
          "cancelled",
          "refused",
        );
        expect(cancelled).toMatchObject({ status: "cancelled", blobs: [] });
        // Nobody to ask (only the owner's own agents): active at once.
        const own = await store.secretGrant.propose({
          name: "own_token",
          owner_human_id: s.human.id,
          agent_ids: [s.alice.id],
          blobs: [
            { agent_id: s.alice.id, device_id: "ada-pc", blob },
            { agent_id: s.alice.id, device_id: "ada-laptop", blob },
          ],
        });
        expect(own.status).toBe("active");
        expect((await store.secretGrant.blobFor("own_token", s.alice.id, "ada-pc"))?.grant.id).toBe(
          own.id,
        );
        // A revoked install's copies go (spec R.2 with S.13): every pending or active grant
        // drops the blobs made for that device and keeps the rest; ended grants hold none.
        const third = await store.secretGrant.propose({
          name: "org_deploy_token",
          owner_human_id: s.human.id,
          agent_ids: [s.bob.id],
          required_human_ids: [s.human2.id],
          blobs: [{ agent_id: s.bob.id, device_id: "ada-laptop", blob }],
        });
        const dropped = await store.secretGrant.dropBlobsForDevice("ada-laptop");
        expect(dropped.map((g) => g.id).sort()).toEqual([own.id, third.id].sort());
        expect((await store.secretGrant.mustGet(own.id)).blobs.map((b) => b.device_id)).toEqual([
          "ada-pc",
        ]);
        expect(await store.secretGrant.mustGet(third.id)).toMatchObject({
          status: "pending",
          blobs: [],
        });
        expect(
          await store.secretGrant.blobFor("own_token", s.alice.id, "ada-laptop"),
        ).toBeUndefined();
        expect((await store.secretGrant.blobFor("own_token", s.alice.id, "ada-pc"))?.grant.id).toBe(
          own.id,
        );
        expect(await store.secretGrant.dropBlobsForDevice("ada-laptop")).toEqual([]);
        expect(await store.secretGrant.dropBlobsForDevice("nobody")).toEqual([]);
      });

      it("budget windows move ok -> warn80 -> stopped and a zero cap never stops", async () => {
        const w = await store.budgetWindow.open({
          scope: "project",
          scope_id: s.project.id,
          period_start: "2026-03-01T00:00:00.000Z",
          period_end: "2026-04-01T00:00:00.000Z",
          cap_usd_micro: 10_000,
        });
        expect(
          (
            await store.budgetWindow.open({
              scope: "project",
              scope_id: s.project.id,
              period_start: "2026-03-01T00:00:00.000Z",
              period_end: "2026-04-01T00:00:00.000Z",
              cap_usd_micro: 99,
            })
          ).id,
        ).toBe(w.id);
        expect((await store.budgetWindow.current("project", s.project.id))?.id).toBe(w.id);
        expect(
          await store.budgetWindow.current("project", s.project.id, "2026-04-01T00:00:00.000Z"),
        ).toBeUndefined();
        expect((await store.budgetWindow.addSpent(w.id, 7_999)).state).toBe("ok");
        expect((await store.budgetWindow.addSpent(w.id, 1)).state).toBe("warn80");
        expect((await store.budgetWindow.addSpent(w.id, 1_999)).state).toBe("warn80");
        const stopped = await store.budgetWindow.addSpent(w.id, 1);
        expect(stopped).toMatchObject({ state: "stopped", spent_usd_micro: 10_000 });
        const raised = await store.budgetWindow.setCap(w.id, stopped.version, 100_000);
        expect(raised.state).toBe("ok");
        const noCap = await store.budgetWindow.open({
          scope: "task",
          scope_id: "t",
          period_start: "2026-03-01T00:00:00.000Z",
          period_end: "2026-04-01T00:00:00.000Z",
          cap_usd_micro: 0,
        });
        expect((await store.budgetWindow.addSpent(noCap.id, 1_000_000)).state).toBe("ok");
        await expectCode(store.budgetWindow.addSpent("missing", 1), "not_found");
      });

      it("billing sources, extensions, releases, commands, data assets, sources, milestones and people", async () => {
        const api = await store.billingSource.insert({
          human_id: s.human.id,
          kind: "api_key",
          label: "API",
          priority: 20,
        });
        const sub = await store.billingSource.insert({
          human_id: s.human.id,
          kind: "subscription",
          label: "Max",
          priority: 10,
        });
        const off = await store.billingSource.insert({
          human_id: s.human.id,
          kind: "fake",
          label: "Fake",
          enabled: false,
        });
        expect((await store.billingSource.enabledFor(s.human.id)).map((b) => b.id)).toEqual([
          sub.id,
          api.id,
        ]);
        expect((await store.billingSource.setEnabled(off.id, off.version, true)).enabled).toBe(
          true,
        );

        const ext = await store.extension.insert({
          kind: "mcp_server",
          name: "github",
          ext_version: "1.2.3",
          permissions: ["repo:read"],
        });
        expect(await store.extension.enabled()).toEqual([]);
        await store.extension.setEnabled(ext.id, ext.version, true);
        expect((await store.extension.enabled("mcp_server")).map((e) => e.name)).toEqual([
          "github",
        ]);
        expect((await store.extension.byName("mcp_server", "github"))?.ext_version).toBe("1.2.3");
        await expect(
          store.extension.insert({ kind: "mcp_server", name: "github" }),
        ).rejects.toThrow();

        const r1 = await store.release.insert({ release_version: "1.0.0", channel: "stable" });
        await clock.advance(1_000);
        const r2 = await store.release.insert({ release_version: "1.0.1", channel: "stable" });
        expect((await store.release.latest("stable"))?.id).toBe(r2.id);
        const published = await store.release.setStatus(r1.id, r1.version, "published");
        expect(published.published_at).toBe(clock.nowIso());
        expect((await store.release.latest("stable", "published"))?.id).toBe(r1.id);
        await expectCode(store.release.setStatus(r2.id, r2.version, "installed"), "validation");
        expect(
          (
            await store.release.setStatus(published.id, published.version, "rolled_back", {
              reason: "crash",
            })
          ).health,
        ).toEqual({ reason: "crash" });

        const c1 = await store.command.register({
          name: "budget.set",
          risk: "medium",
          undo_strategy: "restore previous",
          parameters_schema: { type: "object" },
        });
        const c2 = await store.command.register({
          name: "budget.set",
          risk: "high",
          description: "sets a budget",
        });
        expect(c2.id).toBe(c1.id);
        expect(c2).toMatchObject({ risk: "high", description: "sets a budget", version: 2 });
        expect(await store.command.count()).toBe(1);
        expect((await store.command.byName("budget.set"))?.undo_strategy).toBe("restore previous");

        const asset = await store.dataAsset.insert({
          project_ids: [s.project.id],
          locator: "s3://bucket/data.parquet",
          kind: "parquet",
          registered_by: s.human.id,
          size_bytes: 10 * 1024 ** 3,
        });
        expect((await store.dataAsset.forProject(s.project.id)).map((a) => a.id)).toEqual([
          asset.id,
        ]);
        expect(await store.dataAsset.forProject("none")).toEqual([]);
        expect((await store.dataAsset.byLocator("s3://bucket/data.parquet"))?.size_bytes).toBe(
          10 * 1024 ** 3,
        );

        const src = await store.source.insert({
          kind: "github_org",
          display_name: "Acme",
          locator: "acme",
        });
        expect((await store.source.byLocator("github_org", "acme"))?.id).toBe(src.id);
        const scanned = await store.source.markScanned(src.id, { repos: ["a", "b"] });
        expect(scanned).toMatchObject({
          last_scan: clock.nowIso(),
          scan_result: { repos: ["a", "b"] },
          status: "connected",
        });
        // Source discovery (spec A.4): a chosen repository is a source kind of its own, and
        // the candidates a scan finds are rows keyed by their normalised locator per source.
        const chosen = await store.source.insert({
          kind: "github_repo",
          display_name: "acme/alpha",
          locator: "acme/alpha",
          credential_ref: "secret:github_token",
        });
        expect((await store.source.byLocator("github_repo", "acme/alpha"))?.id).toBe(chosen.id);
        const cand = await store.sourceCandidate.insert({
          source_id: src.id,
          kind: "repo",
          name: "alpha",
          locator: "acme/alpha",
          key: "github:acme/alpha",
          proposed_name: "alpha",
          last_seen_at: clock.nowIso(),
        });
        expect(cand).toMatchObject({
          status: "proposed",
          existing_install: false,
          install_marker: null,
          project_id: null,
          is_git: true,
          details: {},
        });
        expect((await store.sourceCandidate.byKey(src.id, "github:acme/alpha"))?.id).toBe(cand.id);
        expect((await store.sourceCandidate.forSource(src.id)).map((c) => c.id)).toEqual([cand.id]);
        await expect(
          store.sourceCandidate.insert({
            source_id: src.id,
            kind: "repo",
            name: "alpha",
            locator: "acme/alpha",
            key: "github:acme/alpha",
            proposed_name: "alpha",
            last_seen_at: clock.nowIso(),
          }),
        ).rejects.toThrow();
        const accepted = await store.sourceCandidate.patch(cand.id, {
          status: "accepted",
          project_id: s.project.id,
        });
        expect(accepted.project_id).toBe(s.project.id);
        expect(await store.sourceCandidate.deleteForSource(src.id)).toBe(1);
        expect(await store.sourceCandidate.forSource(src.id)).toEqual([]);

        const m2 = await store.milestone.insert({
          project_id: s.project.id,
          name: "Second",
          order_index: 2,
          reason: "seed",
          author_human: s.human.id,
        });
        const m1 = await store.milestone.insert({
          project_id: s.project.id,
          name: "First",
          order_index: 1,
          success_criteria: ["ci green"],
          reason: "seed",
          author_human: s.human.id,
        });
        expect((await store.milestone.forProject(s.project.id)).map((m) => m.id)).toEqual([
          m1.id,
          m2.id,
        ]);

        const archived = await store.project.insert({
          name: "Archived",
          status: "archived",
          active: false,
        });
        expect((await store.project.active()).map((p) => p.name)).toEqual(["Demo"]);
        expect((await store.project.byName("Archived"))?.id).toBe(archived.id);
        await expect(store.project.insert({ name: "Demo" })).rejects.toThrow();

        expect((await store.human.byEmail("  ADA@example.test "))?.id).toBe(s.human.id);
        expect((await store.agent.forOwner(s.human.id)).map((a) => a.id)).toEqual([s.alice.id]);
        expect((await store.agent.byName(s.human.id, "Alice"))?.id).toBe(s.alice.id);
        expect((await store.agent.principals(s.human.id)).map((a) => a.id)).toEqual([s.alice.id]);
      });
    });

    describe("merge records (ADR 0111)", () => {
      const pinFor = (taskId: string, agentId: string, sha: string) =>
        store.mergeRecord.pin({
          task_id: taskId,
          project_id: s.project.id,
          agent_id: agentId,
          pr_number: 4,
          pr_url: "https://github.com/o/r/pull/4",
          reviewed_head_sha: sha,
          reviewed_base_sha: "b".repeat(40),
          own_change_id: "c".repeat(40),
        });

      it("pins the reviewed commit once per task; a new accept moves an unmerged record and queues it, a merged one stays", async () => {
        const t = await store.task.insert({ project_id: s.project.id, title: "Add the page" });
        const first = await pinFor(t.id, s.alice.id, "a".repeat(40));
        expect(first).toMatchObject({ state: "queued", approval: "none", attempts: 0 });
        const left = await store.mergeRecord.move(first.id, "left_to_you", {
          sentence: "#4 conflicts with main: merge it on GitHub.",
          last_outcome: "conflict",
        });
        expect(left.sentence).toContain("conflicts");
        const again = await pinFor(t.id, s.alice.id, "d".repeat(40));
        expect(again).toMatchObject({
          id: first.id,
          state: "queued",
          reviewed_head_sha: "d".repeat(40),
          sentence: "",
          last_outcome: null,
        });
        expect(await store.mergeRecord.count({ task_id: t.id })).toBe(1);
        await store.mergeRecord.move(first.id, "merged", { merge_sha: "e".repeat(40) });
        expect((await pinFor(t.id, s.alice.id, "f".repeat(40))).reviewed_head_sha).toBe(
          "d".repeat(40),
        );
      });

      it("a redo's new pull request moves a merged record back to queued through the graph; an open take-out stays on it (R-pin)", async () => {
        const t = await store.task.insert({ project_id: s.project.id, title: "Add the page" });
        const first = await pinFor(t.id, s.alice.id, "a".repeat(40));
        // The graph says it: a merged record goes back to queued only for a redo's new PR.
        expect(canTransition(MERGE_RECORD_TRANSITIONS, "merged", "queued")).toBe(true);
        expect(canTransition(MERGE_RECORD_TRANSITIONS, "merged", "merging")).toBe(false);
        await store.mergeRecord.move(first.id, "merged", {
          merge_sha: "e".repeat(40),
          method: "merge",
          take_out_pr_number: 9,
          take_out_pr_url: "https://github.com/o/r/pull/9",
          take_out_state: "open",
        });
        const redo = await store.mergeRecord.pin({
          task_id: t.id,
          project_id: s.project.id,
          agent_id: s.alice.id,
          pr_number: 12,
          pr_url: "https://github.com/o/r/pull/12",
          reviewed_head_sha: "f".repeat(40),
        });
        expect(redo).toMatchObject({
          id: first.id,
          state: "queued",
          pr_number: 12,
          merge_sha: null,
          method: null,
          attempts: 0,
          // The take-out of the old work is still open on GitHub: it stays listed and settled.
          take_out_pr_number: 9,
          take_out_pr_url: "https://github.com/o/r/pull/9",
          take_out_state: "open",
        });
        // A take-out already merged or closed belongs to the old work: the redo starts clean.
        await store.mergeRecord.move(first.id, "merged", {
          merge_sha: "1".repeat(40),
          take_out_state: "merged",
        });
        const again = await store.mergeRecord.pin({
          task_id: t.id,
          project_id: s.project.id,
          agent_id: s.alice.id,
          pr_number: 15,
          pr_url: "https://github.com/o/r/pull/15",
          reviewed_head_sha: "2".repeat(40),
        });
        expect(again).toMatchObject({
          state: "queued",
          take_out_pr_number: null,
          take_out_pr_url: null,
          take_out_state: null,
        });
      });

      it("a rebuild owed stays on the record until it ran, a second one keeps the first, an accept clears it (R-owed)", async () => {
        const t = await store.task.insert({ project_id: s.project.id, title: "Add the footer" });
        const other = await store.task.insert({ project_id: s.project.id, title: "Add the page" });
        expect(await store.mergeRecord.oweRebuild(t.id, other.id)).toBe(false);
        const first = await pinFor(t.id, s.alice.id, "a".repeat(40));
        expect(first.rebuild_owed_for).toBeNull();
        expect(await store.mergeRecord.owedRebuilds(s.project.id)).toEqual([]);
        expect(await store.mergeRecord.oweRebuild(t.id, other.id)).toBe(true);
        // A second dependency's rebuild keeps the first: any rebuild reads every one held.
        await store.mergeRecord.oweRebuild(t.id, "another-task");
        const owed = await store.mergeRecord.owedRebuilds(s.project.id);
        expect(owed.map((r) => [r.task_id, r.rebuild_owed_for])).toEqual([[t.id, other.id]]);
        // Kept as the record moves (the merge step reads it before it merges).
        await store.mergeRecord.move(first.id, "left_to_you", { sentence: "waits" });
        expect((await store.mergeRecord.forTask(t.id))?.rebuild_owed_for).toBe(other.id);
        await store.mergeRecord.oweRebuild(t.id, null);
        expect(await store.mergeRecord.owedRebuilds(s.project.id)).toEqual([]);
        // A new accept reads the branch as it is: what was owed before it is not.
        await store.mergeRecord.oweRebuild(t.id, other.id);
        expect((await pinFor(t.id, s.alice.id, "d".repeat(40))).rebuild_owed_for).toBeNull();
      });

      it("claim takes a record once; the retry lists only the owning agent's waiting records", async () => {
        const t1 = await store.task.insert({ project_id: s.project.id, title: "One" });
        const t2 = await store.task.insert({ project_id: s.project.id, title: "Two" });
        const mine = await pinFor(t1.id, s.alice.id, "a".repeat(40));
        const theirs = await pinFor(t2.id, s.bob.id, "a".repeat(40));
        const claimed = await store.mergeRecord.claim(mine);
        expect(claimed).toMatchObject({ state: "merging", attempts: 1, version: mine.version + 1 });
        expect(await store.mergeRecord.claim(mine)).toBeNull();
        await store.mergeRecord.move(mine.id, "waiting_checks");
        await store.mergeRecord.move(theirs.id, "waiting_checks");
        expect(
          (await store.mergeRecord.forAgent(s.alice.id, ["waiting_checks", "queued"])).map(
            (r) => r.task_id,
          ),
        ).toEqual([t1.id]);
        const merged = await store.mergeRecord.move(mine.id, "merged", {
          merge_sha: "e".repeat(40),
          method: "merge",
        });
        expect(merged).toMatchObject({ state: "merged", method: "merge" });
        await expectCode(store.mergeRecord.move(mine.id, "waiting_checks"), "validation");
      });
    });

    describe("transactions", () => {
      it("rolls back everything written through the transactional store when the callback throws", async () => {
        const before = await store.task.count();
        await expect(
          store.transaction(async (tx) => {
            await tx.task.insert({ project_id: s.project.id, title: "doomed" });
            await tx.event.append(s.session.id, "note", {});
            throw new Error("abort");
          }),
        ).rejects.toThrow("abort");
        expect(await store.task.count()).toBe(before);
        expect(await store.event.count(s.session.id)).toBe(0);
      });

      it("root-handle repositories join an open transaction, and nested transactions use savepoints", async () => {
        const result = await store.transaction(async (tx) => {
          const keep = await store.task.insert({ project_id: s.project.id, title: "kept" });
          await expect(
            tx.transaction(async (inner) => {
              await inner.task.insert({ project_id: s.project.id, title: "inner" });
              await store.task.insert({ project_id: s.project.id, title: "inner-via-root" });
              throw new Error("inner abort");
            }),
          ).rejects.toThrow("inner abort");
          expect(await tx.task.count({ title: "inner" })).toBe(0);
          expect(await tx.task.count({ title: "inner-via-root" })).toBe(0);
          return keep;
        });
        expect((await store.task.mustGet(result.id)).title).toBe("kept");
        expect(await store.task.count({ title: "inner" })).toBe(0);
        await expect(
          store.db.transaction(async () => {
            await store.task.insert({ project_id: s.project.id, title: "root-in-tx" });
            throw new Error("outer abort");
          }),
        ).rejects.toThrow("outer abort");
        expect(await store.task.count({ title: "root-in-tx" })).toBe(0);
      });
    });

    // w8f-own-devices-tail, wave 8 (W8e-left-40, W8b-left-30): the Sessions list's rule left out
    // two stopped sessions the person meets elsewhere: one that stopped to wait for the plan's
    // approval (the Inbox's plan card points to it) and one another session goes on with (the
    // continuation's first line names it, "Goes on with your session of 14:05."). Neither ran a
    // task or spent money; both are listed now, here and in the count.
    describe("w8f-own-devices-tail, wave 8: the Sessions list shows every stopped session the person meets (W8e-left-40)", () => {
      it("lists a session stopped for the plan's approval and one another session continues, with no run and no money", async () => {
        const ids = (rows: { id: string }[]) => rows.map((r) => r.id);
        const project = await store.project.insert({ name: "Approvals" });
        const ended = async (fields: Record<string, unknown>, handoff: Record<string, unknown>) => {
          await clock.advance(1_000);
          const row = await store.session.insert({
            agent_id: s.alice.id,
            project_id: project.id,
            reason: "who asked for the session",
            author_agent: s.alice.id,
            ...fields,
          });
          const on = await store.session.setStatus(row.id, row.version, "running");
          await store.session.setStatus(on.id, on.version, "stopped", {
            handoff: handoff as never,
          });
          return row;
        };
        // An automatic start that stopped to wait for the plan's approval (no startedBy).
        const awaits = await ended(
          { trigger: "schedule", plan: {} },
          { stop_reason: "plan_awaiting_approval" },
        );
        // An automatic start that stopped at a limit with nothing run, which a later session
        // goes on with: listed because the later one continues it.
        const continued = await ended(
          { trigger: "message", plan: {} },
          { stop_reason: "budget_exhausted" },
        );
        // An automatic start that found nothing and that nothing continues: still not listed.
        await ended({ trigger: "schedule", plan: {} }, { stop_reason: "nothing_runnable" });
        const goesOn = await ended(
          {
            trigger: "manual",
            plan: { startedBy: { by: "continuation", continues: continued.id } },
          },
          { stop_reason: "done" },
        );
        const rows = await store.session.pageForProject(project.id, { limit: 50 });
        expect(new Set(ids(rows))).toEqual(new Set([goesOn.id, continued.id, awaits.id]));
        expect(ids(rows)).toEqual([goesOn.id, continued.id, awaits.id]);
        expect(await store.session.listedCountForProject(project.id)).toBe(3);
        expect(
          ids(await store.session.pageForProject(project.id, { limit: 50, ended: true })),
        ).toEqual([goesOn.id, continued.id, awaits.id]);
      });
    });

    // w8g-own-devices, wave 8 (W8f-left-7): a task under review keeps its claim, and the runtime
    // that reviews it renews it for as long as the review lasts; before, renewing an in_review
    // claim was refused, so a long review lapsed and a start check put the task back to ready.
    describe("w8g-own-devices, wave 8: a claim is renewed while the critic reviews its task (W8f-left-7)", () => {
      it("renews an in_review claim of its holder on its device; another device's renewal is refused", async () => {
        const t = await store.task.insert({
          project_id: s.project.id,
          title: "reviewed for long",
          status: "ready",
        });
        const desk = "dev-desk";
        const c = await store.task.claim(t.id, s.alice.id, 60_000, clock.now(), {
          deviceId: desk,
        });
        if (!c.ok) throw new Error("claim failed");
        const working = await store.task.transition(c.task.id, c.task.version, "in_progress", "w");
        const review = await store.task.transition(
          working.id,
          working.version,
          "in_review",
          "under review",
        );
        expect(review.claimed_by).toBe(s.alice.id);
        await clock.advance(50_000);
        const renewed = await store.task.renewClaim(t.id, s.alice.id, 60_000, clock.now(), desk);
        expect(renewed.status).toBe("in_review");
        expect(Date.parse(String(renewed.claim_expires))).toBe(clock.now() + 60_000);
        await expectCode(
          store.task.renewClaim(t.id, s.alice.id, 60_000, clock.now(), "dev-other"),
          "claim_conflict",
        );
        // Past the first claim's end the renewed claim still holds.
        await clock.advance(30_000);
        expect(await store.task.expireClaims()).toHaveLength(0);
        expect((await store.task.mustGet(t.id)).status).toBe("in_review");
      });
    });

    // w8g-own-devices, wave 8 (W8f-left-12): an interrupted session's end line is written at the
    // restart but ended when the session last worked; the row keeps that time as its created_at
    // (a raw read of the log: an export, the state service), the seq still orders the log, and
    // updated_at stays the write's time.
    describe("w8g-own-devices, wave 8: an event appended with its own time keeps it (W8f-left-12)", () => {
      it("an event appended with its own time keeps it; the seq still orders the log", async () => {
        const first = await store.event.append(s.session.id, "session.progress", { n: 1 });
        await clock.advance(60_000);
        const earlier = "2026-03-01T08:00:00.000Z";
        const end = await store.event.append(
          s.session.id,
          "session.ended",
          { status: "stopped" },
          0,
          { createdAt: earlier },
        );
        expect(end.created_at).toBe(earlier);
        expect(end.updated_at).toBe(clock.nowIso());
        expect(end.seq).toBe(first.seq + 1);
        const log = await store.event.list(s.session.id);
        expect(log.at(-1)?.id).toBe(end.id);
        expect(log.at(-1)?.created_at).toBe(earlier);
      });
    });

    // w8i-carried-minor, wave 8 (W8e-left-79): the newest audit row the filter matches, read
    // directly (the agent's name record read up to 10,000 rows ascending and took the last).
    describe("w8i-carried-minor, wave 8: the newest audit row (W8e-left-79)", () => {
      it("latest() is the newest row of the filter, by time then id; undefined when none", async () => {
        const row = (tool: string, input: string) =>
          store.auditLog.append({
            agent_id: s.alice.id,
            tool,
            input_summary: input,
            result_summary: "",
            allowed: true,
          });
        expect(await store.auditLog.latest({ tool: "w8i.none" })).toBeUndefined();
        await row("w8i.rename", "first");
        await clock.advance(60_000);
        const second = await row("w8i.rename", "second");
        await row("w8i.other", "other");
        expect((await store.auditLog.latest({ tool: "w8i.rename" }))?.id).toBe(second.id);
        expect(
          (await store.auditLog.latest({ agentId: s.alice.id, tool: "w8i.rename" }))?.input_summary,
        ).toBe("second");
      });
    });

    // skills-agents, wave 44 (SK-27): the skills the project manager named for a task, kept as
    // written on both dialects: null (every skill on for its specialist), [] (none), a list.
    describe("skills-agents, wave 44: a task's skills as the plan named them (SK-27)", () => {
      it("keeps null, [] and a list as written; an Edit of another field keeps them", async () => {
        const task = (title: string, skills?: string[] | null) =>
          store.task.insert({
            project_id: s.project.id,
            title,
            specialist: "writer-marketing",
            ...(skills === undefined ? {} : { skills }),
          });
        const all = await task("Every skill on", null);
        const none = await task("No skill", []);
        const named = await task("Release notes", ["release-notes", "pdf"]);
        const unsaid = await task("Written by a person");
        expect(all.skills).toBeNull();
        expect(none.skills).toEqual([]);
        expect(named.skills).toEqual(["release-notes", "pdf"]);
        expect(unsaid.skills).toBeNull();
        await store.task.edit(named.id, named.version, { priority: 3 }, "sooner");
        expect((await store.task.mustGet(named.id)).skills).toEqual(["release-notes", "pdf"]);
        expect((await store.task.mustGet(none.id)).skills).toEqual([]);
        expect((await store.task.mustGet(all.id)).skills).toBeNull();
      });
    });

    // F20 (ADR 0124's amendment of 2026-12-10): what was on for the task's specialist when its
    // skills were named, kept as written on both dialects; null when nothing was kept.
    describe("F20: what was on when a task's skills were named (migration 0016)", () => {
      it("keeps the specialist and the names as written, null when absent; an Edit of another field keeps them", async () => {
        const seen = { specialist: "tester", on: ["kite-house-style", "kite-style-notes"] };
        const named = await store.task.insert({
          project_id: s.project.id,
          title: "Write the season page's tests",
          specialist: "tester",
          skills: ["kite-house-style"],
          skills_seen: seen,
        });
        const unsaid = await store.task.insert({ project_id: s.project.id, title: "By chat" });
        expect(named.skills_seen).toEqual(seen);
        expect(unsaid.skills_seen).toBeNull();
        await store.task.edit(named.id, named.version, { priority: 3 }, "sooner");
        expect((await store.task.mustGet(named.id)).skills_seen).toEqual(seen);
        expect((await store.task.mustGet(unsaid.id)).skills_seen).toBeNull();
      });
    });
  });
}
