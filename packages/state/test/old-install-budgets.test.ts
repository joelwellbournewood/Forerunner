import { SimulatedClock } from "@forerunner/platform";
import { describe, expect, it } from "vitest";
import { openSqlite } from "../src/db/sqlite.ts";
import { MIGRATION_0012 } from "../src/migrations/0012-budget-chf.ts";
import { MIGRATION_0013 } from "../src/migrations/0013-session-cap-chf.ts";
import { MIGRATIONS, migrate } from "../src/migrations/index.ts";

/**
 * An install from before ADR 0128 (never cut: money). Migrations 0012 and 0013 still run on a store
 * older than they are, and what they fill is what the one conversion to dollars then reads
 * (packages/runtime/src/setup/francs-to-dollars.ts), so their fills stay as they were.
 */
describe("w8j-chf-budgets and w8j-start-truth, wave 8: an old install's budgets go through migrations 0012 and 0013", () => {
  it("migrates a v11 store: the CHF pair, else the row's stored rate, else 0.80; no budget stays none; version and updated_at stay; a second run changes nothing", async () => {
    const db = await openSqlite(":memory:");
    try {
      const clock = new SimulatedClock("2026-12-03T11:00:00.000Z");
      const at = "2026-12-01T08:00:00.000Z";
      const v11 = MIGRATIONS.filter((m) => m.version <= 11);
      expect((await migrate(db, { clock, migrations: v11 })).version).toBe(11);
      const project = (id: string, usd: number, settings: object, version = 2) =>
        db.query(
          `INSERT INTO "project" ("id", "created_at", "updated_at", "version", "name", "budget_usd_micro", "settings") VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [id, at, at, version, `Project ${id}`, usd, JSON.stringify(settings)],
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
        projects: await db.query(
          `SELECT "id", "budget_usd_micro", "budget_chf_micro", "version", "updated_at" FROM "project" ORDER BY "id"`,
        ),
        tasks: await db.query(
          `SELECT "id", "budget_usd_micro", "budget_chf_micro", "version", "updated_at" FROM "task" ORDER BY "id"`,
        ),
      });
      const after = await read();
      expect(after.projects).toEqual([
        {
          id: "pA",
          budget_usd_micro: 3_750_000,
          budget_chf_micro: 3_000_000,
          version: 2,
          updated_at: at,
        },
        {
          id: "pB",
          budget_usd_micro: 25_000_000,
          budget_chf_micro: 20_000_000,
          version: 2,
          updated_at: at,
        },
        {
          id: "pC",
          budget_usd_micro: 4_000_000,
          budget_chf_micro: 5_000_000,
          version: 2,
          updated_at: at,
        },
        { id: "pD", budget_usd_micro: 0, budget_chf_micro: 0, version: 2, updated_at: at },
      ]);
      expect(after.tasks).toEqual([
        {
          id: "t1",
          budget_usd_micro: 2_500_000,
          budget_chf_micro: 2_000_000,
          version: 3,
          updated_at: at,
        },
        { id: "t2", budget_usd_micro: 0, budget_chf_micro: 0, version: 3, updated_at: at },
        // 1_875_001 x 0.80 = 1_500_000.8: rounded half away from zero, as roundHalfUp.
        {
          id: "t3",
          budget_usd_micro: 1_875_001,
          budget_chf_micro: 1_500_001,
          version: 3,
          updated_at: at,
        },
      ]);
      for (const sql of MIGRATION_0012.up.sqlite.slice(2)) await db.exec(sql);
      expect(await read()).toEqual(after);
    } finally {
      await db.close();
    }
  });

  it("migrates a v12 store: each session's cap gets its CHF at 0.80; no cap stays none; version and updated_at stay; a second run changes nothing", async () => {
    const db = await openSqlite(":memory:");
    try {
      const clock = new SimulatedClock("2026-12-04T09:00:00.000Z");
      const at = "2026-12-01T08:00:00.000Z";
      const v12 = MIGRATIONS.filter((m) => m.version <= 12);
      expect((await migrate(db, { clock, migrations: v12 })).version).toBe(12);
      await db.query(
        `INSERT INTO "human" ("id", "created_at", "updated_at", "name", "email") VALUES (?, ?, ?, ?, ?)`,
        ["h1", at, at, "Ada", "ada@example.test"],
      );
      await db.query(
        `INSERT INTO "agent" ("id", "created_at", "updated_at", "name", "owner_human_id") VALUES (?, ?, ?, ?, ?)`,
        ["a1", at, at, "Ada's agent", "h1"],
      );
      const session = (id: string, usd: number) =>
        db.query(
          `INSERT INTO "session" ("id", "created_at", "updated_at", "version", "agent_id", "budget_cap_usd_micro") VALUES (?, ?, ?, ?, ?, ?)`,
          [id, at, at, 4, "a1", usd],
        );
      // s1: CHF 8.00 typed at 0.80, stored as USD 10.00 before 0013.
      await session("s1", 10_000_000);
      // s2: a conversation's session, no cap.
      await session("s2", 0);
      await session("s3", 1_875_001);
      expect(await migrate(db, { clock })).toEqual({
        applied: [13, 14, 15, 16, 17, 18, 19, 20, 21],
        version: 21,
      });
      const read = () =>
        db.query(
          `SELECT "id", "budget_cap_usd_micro", "budget_cap_chf_micro", "version", "updated_at" FROM "session" ORDER BY "id"`,
        );
      const after = await read();
      expect(after).toEqual([
        {
          id: "s1",
          budget_cap_usd_micro: 10_000_000,
          budget_cap_chf_micro: 8_000_000,
          version: 4,
          updated_at: at,
        },
        { id: "s2", budget_cap_usd_micro: 0, budget_cap_chf_micro: 0, version: 4, updated_at: at },
        // 1_875_001 x 0.80 = 1_500_000.8: rounded half away from zero, as roundHalfUp.
        {
          id: "s3",
          budget_cap_usd_micro: 1_875_001,
          budget_cap_chf_micro: 1_500_001,
          version: 4,
          updated_at: at,
        },
      ]);
      for (const sql of MIGRATION_0013.up.sqlite.slice(1)) await db.exec(sql);
      expect(await read()).toEqual(after);
    } finally {
      await db.close();
    }
  });
});
