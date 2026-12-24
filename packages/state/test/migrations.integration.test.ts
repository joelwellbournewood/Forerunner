import { randomBytes } from "node:crypto";
import { SimulatedClock } from "@forerunner/platform";
import { describe, expect, it } from "vitest";
import { openPostgres } from "../src/db/postgres.ts";
import { MIGRATION_0001 } from "../src/migrations/0001-initial.ts";
import { appliedVersions, MIGRATIONS, migrate } from "../src/migrations/index.ts";
import { createRepos } from "../src/repos/index.ts";

/**
 * Forward migration on Postgres: a database left at v1 (with rows) is migrated to the current
 * version and the old rows read back with the v2 defaults. Needs FORERUNNER_TEST_PG; skipped
 * visibly otherwise. One throw-away schema per run.
 */
const PG = process.env.FORERUNNER_TEST_PG;

describe.skipIf(!PG)(
  PG
    ? "postgres forward migration"
    : "postgres forward migration (skipped: FORERUNNER_TEST_PG not set)",
  () => {
    it("migrates a v1 database to the current version and keeps old rows readable", async () => {
      const schema = `fr_migrate_test_${randomBytes(4).toString("hex")}`;
      const db = await openPostgres(PG as string, { schema });
      try {
        const clock = new SimulatedClock("2026-10-20T10:00:00.000Z");
        const at = clock.nowIso();
        expect(await migrate(db, { clock, migrations: [MIGRATION_0001] })).toEqual({
          applied: [1],
          version: 1,
        });
        await db.query(
          `INSERT INTO "human" ("id", "created_at", "updated_at", "name", "email") VALUES (?, ?, ?, ?, ?)`,
          ["h1", at, at, "Ada", "ada@example.test"],
        );
        await db.query(
          `INSERT INTO "agent" ("id", "created_at", "updated_at", "name", "owner_human_id") VALUES (?, ?, ?, ?, ?)`,
          ["a1", at, at, "Alice", "h1"],
        );
        await db.query(
          `INSERT INTO "session" ("id", "created_at", "updated_at", "agent_id") VALUES (?, ?, ?, ?)`,
          ["s1", at, at, "a1"],
        );
        await db.query(
          `INSERT INTO "run" ("id", "created_at", "updated_at", "session_id", "specialist", "model", "tokens_before_compression", "tokens_after_compression") VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          ["r1", at, at, "s1", "coder", "claude-sonnet-4-5", 5000, 2000],
        );

        const forward = await migrate(db, { clock });
        // Every shipped migration applies on a v1 database: 0002 (headroom), 0003 (sources),
        // 0004 (shared secrets), 0005 (change reasons), 0006 (merge records), 0007 (take out),
        // 0008 (rebuild owed), 0009 (the change log's 'session' source), 0010 (each task's figure
        // counts its reviews, data only).
        expect(forward.applied).toEqual([
          2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21,
        ]);
        expect(await appliedVersions(db)).toEqual([
          1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21,
        ]);
        // Idempotent: ADD COLUMN IF NOT EXISTS makes a re-run of the statements harmless too.
        expect(await migrate(db, { clock })).toEqual({ applied: [], version: 21 });

        const repos = createRepos(db, clock);
        const run = await repos.run.mustGet("r1");
        expect(run.tokens_before_compression).toBe(5000);
        expect(run.context_transforms).toEqual([]);
        expect(run.headroom_used).toBe(false);
        expect((await repos.session.mustGet("s1")).headroom_saved_tokens).toBe(0);
        // The v5 column reads back empty on a row from before it.
        expect((await repos.session.mustGet("s1")).reason).toBe("");
        const patched = await repos.run.patch("r1", {
          context_transforms: ["logs", "dedup-cross"],
          headroom_used: true,
        });
        expect(patched.context_transforms).toEqual(["logs", "dedup-cross"]);
        expect(patched.headroom_used).toBe(true);
        expect(
          (await repos.session.patch("s1", { headroom_saved_tokens: 42 })).headroom_saved_tokens,
        ).toBe(42);
      } finally {
        await db.exec(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
        await db.close();
      }
    });

    // d1109-selftasks-run, run C (ST-5, ADR 0119): v9 drops and re-adds the change log's source
    // constraint with 'session'; every row of every source written before stays.
    it("d1109-selftasks-run, run C: migrates a v8 change_log with a row of every source and accepts 'session' (ST-5)", async () => {
      const schema = `fr_migrate_test_${randomBytes(4).toString("hex")}`;
      const db = await openPostgres(PG as string, { schema });
      try {
        const clock = new SimulatedClock("2026-11-16T10:00:00.000Z");
        const at = clock.nowIso();
        const v8 = MIGRATIONS.filter((m) => m.version <= 8);
        expect((await migrate(db, { clock, migrations: v8 })).version).toBe(8);
        await expect(
          db.query(
            `INSERT INTO "change_log" ("id", "created_at", "updated_at", "source") VALUES (?, ?, ?, ?)`,
            ["x0", at, at, "session"],
          ),
        ).rejects.toThrow();
        const sources = ["ui", "chat", "voice", "email", "api", "palette"];
        for (const [i, source] of sources.entries())
          await db.query(
            `INSERT INTO "change_log" ("id", "created_at", "updated_at", "human_id", "words_used", "commands", "undo_state", "source", "sentence") VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              `c${i}`,
              at,
              at,
              "h1",
              `words ${source}`,
              `[{"name":"task.update"}]`,
              i % 2 ? "undone" : "undoable",
              source,
              `Renamed task ${i}.`,
            ],
          );
        expect(await migrate(db, { clock })).toEqual({
          applied: [9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21],
          version: 21,
        });
        const repos = createRepos(db, clock);
        for (const [i, source] of sources.entries())
          expect(await repos.changeLog.mustGet(`c${i}`)).toMatchObject({
            source,
            words_used: `words ${source}`,
            commands: [{ name: "task.update" }],
            undo_state: i % 2 ? "undone" : "undoable",
            sentence: `Renamed task ${i}.`,
          });
        const made = await repos.changeLog.record({
          human_id: "h1",
          agent_id: "a1",
          words_used: "",
          commands: [{ name: "task.split", params: {} }],
          before: {},
          after: {},
          scope: "project",
          project_id: null,
          expires_at: null,
          undo_state: "undoable",
          source: "session",
          sentence: 'Split "Style the page" into "Style the layout" and "Style the colours".',
          author_human: null,
          author_agent: "a1",
        });
        expect((await repos.changeLog.mustGet(made.id)).source).toBe("session");
        await expect(
          db.query(
            `INSERT INTO "change_log" ("id", "created_at", "updated_at", "source") VALUES (?, ?, ?, ?)`,
            ["x1", at, at, "model"],
          ),
        ).rejects.toThrow();
      } finally {
        await db.exec(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
        await db.close();
      }
    });

    // w8-own-devices (W8-own-4, ADR 0123): v11 adds task.claimed_device; a claim held when it
    // is applied keeps its holder and reads no device.
    it("w8-own-devices, wave 8: migrates a v10 database to v11 keeping every claim (W8-own-4)", async () => {
      const schema = `fr_migrate_test_${randomBytes(4).toString("hex")}`;
      const db = await openPostgres(PG as string, { schema });
      try {
        const clock = new SimulatedClock("2026-11-30T09:00:00.000Z");
        const at = clock.nowIso();
        const v10 = MIGRATIONS.filter((m) => m.version <= 10);
        expect((await migrate(db, { clock, migrations: v10 })).version).toBe(10);
        await db.query(
          `INSERT INTO "human" ("id", "created_at", "updated_at", "name", "email") VALUES (?, ?, ?, ?, ?)`,
          ["h1", at, at, "Ada", "ada@example.test"],
        );
        await db.query(
          `INSERT INTO "agent" ("id", "created_at", "updated_at", "name", "owner_human_id") VALUES (?, ?, ?, ?, ?)`,
          ["a1", at, at, "Ada's agent", "h1"],
        );
        await db.query(
          `INSERT INTO "project" ("id", "created_at", "updated_at", "name") VALUES (?, ?, ?, ?)`,
          ["p1", at, at, "Club site"],
        );
        await db.query(
          `INSERT INTO "task" ("id", "created_at", "updated_at", "version", "project_id", "title", "status", "claimed_by", "claim_expires") VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          ["t1", at, at, 3, "p1", "Fix the menu", "in_progress", "a1", "2026-11-30T09:30:00.000Z"],
        );
        expect(await migrate(db, { clock })).toEqual({
          applied: [11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21],
          version: 21,
        });
        const repos = createRepos(db, clock);
        expect(await repos.task.mustGet("t1")).toMatchObject({
          status: "in_progress",
          claimed_by: "a1",
          claim_expires: "2026-11-30T09:30:00.000Z",
          claimed_device: null,
          version: 3,
        });
        const runner = await repos.task.claim("t1", "a1", 60_000, clock.now(), {
          deviceId: "d-run",
        });
        expect(runner).toMatchObject({ ok: false, reason: "held_by", holderDevice: null });
        for (const sql of MIGRATIONS[10]?.up.postgres ?? []) await db.exec(sql);
        expect((await repos.task.mustGet("t1")).claimed_by).toBe("a1");
      } finally {
        await db.exec(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
        await db.close();
      }
    });

    // d1116-budget-all, run C (BA-2): v10 sets each task's figure to the larger of itself and the
    // ledger's sum for its task id (GREATEST on Postgres), data only and idempotent.
    it("d1116-budget-all, run C: migrates a v9 database so each task's figure counts its reviews (BA-2)", async () => {
      const schema = `fr_migrate_test_${randomBytes(4).toString("hex")}`;
      const db = await openPostgres(PG as string, { schema });
      try {
        const clock = new SimulatedClock("2026-11-16T10:00:00.000Z");
        const at = clock.nowIso();
        const v9 = MIGRATIONS.filter((m) => m.version <= 9);
        expect((await migrate(db, { clock, migrations: v9 })).version).toBe(9);
        await db.query(
          `INSERT INTO "project" ("id", "created_at", "updated_at", "name") VALUES (?, ?, ?, ?)`,
          ["p1", at, at, "Club site"],
        );
        const task = (id: string, actual: number, version: number) =>
          db.query(
            `INSERT INTO "task" ("id", "created_at", "updated_at", "version", "project_id", "title", "status", "actual_cost_usd_micro") VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            [id, at, "2026-11-10T08:00:00.000Z", version, "p1", `Task ${id}`, "done", actual],
          );
        const ledger = (id: string, taskId: string, usd: number) =>
          db.query(
            `INSERT INTO "cost_ledger" ("id", "created_at", "updated_at", "human_id", "task_id", "kind", "usd_micro", "model", "occurred_at") VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [id, at, at, "h1", taskId, "api", usd, "claude-sonnet-5-5", at],
          );
        await task("tA", 300_000, 4);
        await ledger("l1", "tA", 300_000);
        await ledger("l2", "tA", 150_000);
        await task("tB", 120_000, 2);
        await ledger("l3", "tB", 120_000);
        await task("tC", 70_000, 3);
        expect(await migrate(db, { clock })).toEqual({
          applied: [10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21],
          version: 21,
        });
        const repos = createRepos(db, clock);
        const read = async () =>
          Promise.all(
            ["tA", "tB", "tC"].map(async (id) => {
              const t = await repos.task.mustGet(id);
              return [t.actual_cost_usd_micro, t.version, t.updated_at];
            }),
          );
        const after = await read();
        expect(after).toEqual([
          [450_000, 4, "2026-11-10T08:00:00.000Z"],
          [120_000, 2, "2026-11-10T08:00:00.000Z"],
          [70_000, 3, "2026-11-10T08:00:00.000Z"],
        ]);
        for (const sql of MIGRATIONS[9]?.up.postgres ?? []) await db.exec(sql);
        expect(await read()).toEqual(after);
      } finally {
        await db.exec(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
        await db.close();
      }
    });

    // w8j-carried-rest, wave 8 (W8j-rvchf-pgfill, never cut: money). Migration 0012's data fill
    // ran on Postgres only as statements that parse (the v1 case above has no budget): its jsonb
    // paths, numeric casts and ROUND were never run on rows. Each fill path, on Postgres, with
    // the same figures as the SQLite case in old-install-budgets.test.ts, plus the rounding edges: the CHF
    // pair, else the row's stored rate, else 0.80; no budget stays none; version and updated_at
    // stay; a second run changes nothing.
    it("w8j-carried-rest, wave 8: migrates a v11 database's budgets to the CHF set: the CHF pair, else the stored rate, else 0.80 (W8j-rvchf-pgfill)", async () => {
      const schema = `fr_migrate_test_${randomBytes(4).toString("hex")}`;
      const db = await openPostgres(PG as string, { schema });
      try {
        const clock = new SimulatedClock("2026-12-04T09:00:00.000Z");
        const at = "2026-12-01T08:00:00.000Z";
        const v11 = MIGRATIONS.filter((m) => m.version <= 11);
        expect((await migrate(db, { clock, migrations: v11 })).version).toBe(11);
        const project = (id: string, usd: number, settings: object) =>
          db.query(
            `INSERT INTO "project" ("id", "created_at", "updated_at", "version", "name", "budget_usd_micro", "settings") VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [id, at, at, 2, `Project ${id}`, usd, JSON.stringify(settings)],
          );
        // A: set through budget.set since W8i: the CHF pair (CHF 3.00 set at 0.80) is the figure.
        await project("pA", 3_750_000, { budget_chf_micro: 3_000_000 });
        // B: USD only (CHF 20.00 set at 0.80 before W8i).
        await project("pB", 25_000_000, {});
        // C: USD only, and a session window set at 1.25 keeps the rate this install ran at.
        await project("pC", 4_000_000, {
          session_budget_override: { usd_micro: 1, chf_micro: 1, rate_chf_per_usd: 1.25 },
        });
        // D: no budget.
        await project("pD", 0, { budget_chf_micro: 0 });
        // E: the stored rate on 2 micro-USD is 2.5: half away from zero, as roundHalfUp.
        await project("pE", 2, { session_budget_override: { rate_chf_per_usd: 1.25 } });
        // F: a CHF pair with a fraction (a hand-edited store) rounds to whole micro-CHF.
        await project("pF", 1_000_000, { budget_chf_micro: 800_000.5 });
        // G: a CHF pair that is not a number falls through to the stored rate, then 0.80.
        await project("pG", 10_000_000, { budget_chf_micro: "8000000" });
        const task = (id: string, usd: number) =>
          db.query(
            `INSERT INTO "task" ("id", "created_at", "updated_at", "version", "project_id", "title", "budget_usd_micro") VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [id, at, at, 3, "pB", `Task ${id}`, usd],
          );
        await task("t1", 2_500_000);
        await task("t2", 0);
        await task("t3", 1_875_001);

        expect(await migrate(db, { clock })).toEqual({
          applied: [12, 13, 14, 15, 16, 17, 18, 19, 20, 21],
          version: 21,
        });
        const read = async () => ({
          projects: (
            await db.query(
              `SELECT "id", "budget_usd_micro", "budget_chf_micro", "version", "updated_at" FROM "project" ORDER BY "id"`,
            )
          ).map((r) => [r.id, r.budget_usd_micro, r.budget_chf_micro, r.version, r.updated_at]),
          tasks: (
            await db.query(
              `SELECT "id", "budget_usd_micro", "budget_chf_micro", "version", "updated_at" FROM "task" ORDER BY "id"`,
            )
          ).map((r) => [r.id, r.budget_usd_micro, r.budget_chf_micro, r.version, r.updated_at]),
        });
        const after = await read();
        expect(after.projects).toEqual([
          ["pA", 3_750_000, 3_000_000, 2, at],
          ["pB", 25_000_000, 20_000_000, 2, at],
          ["pC", 4_000_000, 5_000_000, 2, at],
          ["pD", 0, 0, 2, at],
          ["pE", 2, 3, 2, at],
          ["pF", 1_000_000, 800_001, 2, at],
          ["pG", 10_000_000, 8_000_000, 2, at],
        ]);
        expect(after.tasks).toEqual([
          ["t1", 2_500_000, 2_000_000, 3, at],
          ["t2", 0, 0, 3, at],
          // 1_875_001 x 0.80 = 1_500_000.8: rounded half away from zero, as roundHalfUp.
          ["t3", 1_875_001, 1_500_001, 3, at],
        ]);
        // Idempotent: the fill statements run again change nothing.
        for (const sql of MIGRATIONS[11]?.up.postgres.slice(2) ?? []) await db.exec(sql);
        expect(await read()).toEqual(after);
        // The store itself reads the dollars stored beside each figure, and nothing else.
        const repos = createRepos(db, clock);
        expect((await repos.project.mustGet("pB")).budget_usd_micro).toBe(25_000_000);
        expect((await repos.task.mustGet("t1")).budget_usd_micro).toBe(2_500_000);
      } finally {
        await db.exec(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
        await db.close();
      }
    });

    it("skills-agents, wave 44: migrates a v13 database to v14; an old task reads null and a task keeps null, [] and a list (SK-27)", async () => {
      const schema = `fr_migrate_test_${randomBytes(4).toString("hex")}`;
      const db = await openPostgres(PG as string, { schema });
      try {
        const clock = new SimulatedClock("2026-12-05T09:00:00.000Z");
        const at = clock.nowIso();
        const v13 = MIGRATIONS.filter((m) => m.version <= 13);
        expect((await migrate(db, { clock, migrations: v13 })).version).toBe(13);
        await db.query(
          `INSERT INTO "project" ("id", "created_at", "updated_at", "name") VALUES (?, ?, ?, ?)`,
          ["p1", at, at, "Club site"],
        );
        await db.query(
          `INSERT INTO "task" ("id", "created_at", "updated_at", "version", "project_id", "title", "specialist") VALUES (?, ?, ?, ?, ?, ?, ?)`,
          ["t1", at, at, 4, "p1", "Write the release notes", "writer-marketing"],
        );
        expect(await migrate(db, { clock })).toEqual({
          applied: [14, 15, 16, 17, 18, 19, 20, 21],
          version: 21,
        });
        // Idempotent: ADD COLUMN IF NOT EXISTS run again changes nothing.
        for (const sql of MIGRATIONS[13]?.up.postgres ?? []) await db.exec(sql);
        const repos = createRepos(db, clock);
        expect(await repos.task.mustGet("t1")).toMatchObject({
          skills: null,
          version: 4,
          updated_at: at,
        });
        const none = await repos.task.insert({ project_id: "p1", title: "No skill", skills: [] });
        const named = await repos.task.insert({
          project_id: "p1",
          title: "Release notes",
          skills: ["release-notes"],
        });
        expect((await repos.task.mustGet(none.id)).skills).toEqual([]);
        expect((await repos.task.mustGet(named.id)).skills).toEqual(["release-notes"]);
      } finally {
        await db.exec(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
        await db.close();
      }
    });

    it("F20: migrates a v15 database to v16; an old task keeps its list and reads no skills_seen, a new one keeps what was on (ADR 0124, 2026-12-10)", async () => {
      const schema = `fr_migrate_test_${randomBytes(4).toString("hex")}`;
      const db = await openPostgres(PG as string, { schema });
      try {
        const clock = new SimulatedClock("2026-12-10T09:00:00.000Z");
        const at = clock.nowIso();
        const v15 = MIGRATIONS.filter((m) => m.version <= 15);
        expect((await migrate(db, { clock, migrations: v15 })).version).toBe(15);
        await db.query(
          `INSERT INTO "project" ("id", "created_at", "updated_at", "name") VALUES (?, ?, ?, ?)`,
          ["p1", at, at, "Kite club season"],
        );
        await db.query(
          `INSERT INTO "task" ("id", "created_at", "updated_at", "version", "project_id", "title", "specialist", "skills") VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            "t1",
            at,
            at,
            3,
            "p1",
            "Write the season page's tests",
            "tester",
            '["kite-house-style"]',
          ],
        );
        expect(await migrate(db, { clock })).toEqual({
          applied: [16, 17, 18, 19, 20, 21],
          version: 21,
        });
        // Idempotent: ADD COLUMN IF NOT EXISTS run again changes nothing.
        for (const sql of MIGRATIONS[15]?.up.postgres ?? []) await db.exec(sql);
        const repos = createRepos(db, clock);
        expect(await repos.task.mustGet("t1")).toMatchObject({
          skills: ["kite-house-style"],
          skills_seen: null,
          version: 3,
          updated_at: at,
        });
        const seen = { specialist: "tester", on: ["kite-house-style"] };
        const named = await repos.task.insert({
          project_id: "p1",
          title: "Write the trips page's tests",
          skills: ["kite-house-style"],
          skills_seen: seen,
        });
        expect((await repos.task.mustGet(named.id)).skills_seen).toEqual(seen);
      } finally {
        await db.exec(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
        await db.close();
      }
    });
  },
);
