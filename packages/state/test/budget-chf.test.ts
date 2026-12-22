import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, SimulatedClock } from "@forerunner/platform";
import { afterEach, describe, expect, it } from "vitest";
import { BUDGET_FILL_CHF_PER_USD, budgetAt, budgetWrite } from "../src/budget-chf.ts";
import { openSqlite } from "../src/db/sqlite.ts";
import { MIGRATION_0012 } from "../src/migrations/0012-budget-chf.ts";
import { MIGRATION_0013 } from "../src/migrations/0013-session-cap-chf.ts";
import { MIGRATIONS, migrate } from "../src/migrations/index.ts";
import { openStore } from "../src/store.ts";

const dirs: string[] = [];
const tempDb = () => {
  const dir = mkdtempSync(join(tmpdir(), "fr-budget-chf-"));
  dirs.push(dir);
  return join(dir, "state.sqlite");
};
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe("w8j-chf-budgets, wave 8", () => {
  it("is the twelfth migration: a CHF figure beside each project and task budget", () => {
    expect(MIGRATIONS[11]).toBe(MIGRATION_0012);
    expect(MIGRATION_0012.name).toBe("budget-chf");
    expect(BUDGET_FILL_CHF_PER_USD).toBe(0.8);
  });

  it("budgetAt: CHF 20.00 is CHF 20.00 at 0.70, 0.80 and 1.25, and the USD it allows follows the rate", () => {
    const set = { budget_usd_micro: 25_000_000, budget_chf_micro: 20_000_000 };
    expect(budgetAt(set, 0.7)).toEqual({ usdMicro: 28_571_429, chfMicro: 20_000_000 });
    expect(budgetAt(set, 0.8)).toEqual({ usdMicro: 25_000_000, chfMicro: 20_000_000 });
    expect(budgetAt(set, 1.25)).toEqual({ usdMicro: 16_000_000, chfMicro: 20_000_000 });
    // No budget stays none; no CHF figure: the stored USD stands, its CHF at the rate.
    expect(budgetAt({ budget_usd_micro: 0, budget_chf_micro: 0 }, 1.25)).toEqual({
      usdMicro: 0,
      chfMicro: 0,
    });
    expect(budgetAt({ budget_usd_micro: 4_000_000, budget_chf_micro: 0 }, 1.25)).toEqual({
      usdMicro: 4_000_000,
      chfMicro: 5_000_000,
    });
    // A USD written at this rate keeps its exact figure (2 micro-USD is 2 micro-CHF at 0.80, and
    // 2 micro-CHF would be 3 micro-USD built back).
    expect(budgetAt({ budget_usd_micro: 2, budget_chf_micro: 2 }, 0.8)).toEqual({
      usdMicro: 2,
      chfMicro: 2,
    });
    // Without a rate the pair reads as stored.
    expect(budgetAt(set, null)).toEqual({ usdMicro: 25_000_000, chfMicro: 20_000_000 });
  });

  it("budgetWrite: one figure written stores the other; both stand; neither is no budget write", () => {
    expect(budgetWrite({ budget_chf_micro: 20_000_000 }, 1.25)).toEqual({
      budget_chf_micro: 20_000_000,
      budget_usd_micro: 16_000_000,
    });
    expect(budgetWrite({ budget_usd_micro: 2_500_000 }, 0.8)).toEqual({
      budget_usd_micro: 2_500_000,
      budget_chf_micro: 2_000_000,
    });
    // No rate known: filled at 0.80.
    expect(budgetWrite({ budget_usd_micro: 2_500_000 }, null)).toEqual({
      budget_usd_micro: 2_500_000,
      budget_chf_micro: 2_000_000,
    });
    expect(budgetWrite({ budget_chf_micro: 0 }, 0.7)).toEqual({
      budget_chf_micro: 0,
      budget_usd_micro: 0,
    });
    const both = { budget_usd_micro: 1, budget_chf_micro: 9 };
    expect(budgetWrite(both, 0.8)).toBe(both);
    const neither = { title: "x" } as Record<string, unknown>;
    expect(budgetWrite(neither, 0.8)).toBe(neither);
  });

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
        applied: [12, 13, 14, 15, 16, 17],
        version: 17,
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

  it("an old store upgrades and still shows what it showed; then the CHF set holds at 0.70, 0.80 and 1.25 after each restart", async () => {
    const url = `sqlite:${tempDb()}`;
    const clock = new SimulatedClock("2026-12-03T11:00:00.000Z");
    // The old store: v11, a project budget of CHF 20.00 and a task budget of CHF 2.00 set at
    // 0.80, stored in USD as 1.0.x stored them.
    {
      const db = await openSqlite(url.slice("sqlite:".length));
      await migrate(db, { clock, migrations: MIGRATIONS.filter((m) => m.version <= 11) });
      const at = clock.nowIso();
      await db.query(
        `INSERT INTO "project" ("id", "created_at", "updated_at", "name", "budget_usd_micro") VALUES (?, ?, ?, ?, ?)`,
        ["p1", at, at, "Budgets", 25_000_000],
      );
      await db.query(
        `INSERT INTO "task" ("id", "created_at", "updated_at", "project_id", "title", "budget_usd_micro") VALUES (?, ?, ?, ?, ?, ?)`,
        ["t1", at, at, "p1", "Write the note", 2_500_000],
      );
      await db.close();
    }
    const at = async (rate: number) => {
      const store = await openStore({ url, clock, chfPerUsd: () => rate });
      try {
        const p = await store.project.mustGet("p1");
        const t = await store.task.mustGet("t1");
        return {
          project: [p.budget_chf_micro, p.budget_usd_micro],
          task: [t.budget_chf_micro, t.budget_usd_micro],
        };
      } finally {
        await store.close();
      }
    };
    // Upgraded at the usual rate: what it showed (CHF 20.00 for USD 25.00).
    expect(await at(0.8)).toEqual({
      project: [20_000_000, 25_000_000],
      task: [2_000_000, 2_500_000],
    });
    expect(await at(1.25)).toEqual({
      project: [20_000_000, 16_000_000],
      task: [2_000_000, 1_600_000],
    });
    expect(await at(0.7)).toEqual({
      project: [20_000_000, 28_571_429],
      task: [2_000_000, 2_857_143],
    });
    expect(await at(0.8)).toEqual({
      project: [20_000_000, 25_000_000],
      task: [2_000_000, 2_500_000],
    });
  });

  it("writes through the store: a CHF budget set at 1.25 is the CHF read at 0.70; a USD-only write stores its CHF at the day's rate; a transaction and a rebound store read at the same rate", async () => {
    const url = `sqlite:${tempDb()}`;
    const clock = new SimulatedClock("2026-12-03T11:00:00.000Z");
    let rate = 1.25;
    const store = await openStore({ url, clock, chfPerUsd: () => rate });
    try {
      const p = await store.project.insert({ name: "Club site", budget_chf_micro: 20_000_000 });
      expect([p.budget_chf_micro, p.budget_usd_micro]).toEqual([20_000_000, 16_000_000]);
      const t = await store.task.insert({
        project_id: p.id,
        title: "Menu",
        budget_usd_micro: 2_500_000,
      });
      // USD alone at 1.25: its CHF is 3.125, stored as the figure.
      expect([t.budget_chf_micro, t.budget_usd_micro]).toEqual([3_125_000, 2_500_000]);
      const edited = await store.task.update(t.id, t.version, { budget_chf_micro: 2_000_000 });
      expect([edited.budget_chf_micro, edited.budget_usd_micro]).toEqual([2_000_000, 1_600_000]);
      rate = 0.7;
      const read = await store.project.mustGet(p.id);
      expect([read.budget_chf_micro, read.budget_usd_micro]).toEqual([20_000_000, 28_571_429]);
      const inTx = await store.transaction((tx) => tx.task.mustGet(t.id));
      expect([inTx.budget_chf_micro, inTx.budget_usd_micro]).toEqual([2_000_000, 2_857_143]);
      const { rebindStore } = await import("../src/store.ts");
      const rebound = rebindStore(store, new SimulatedClock("2026-12-04T00:00:00.000Z"));
      expect((await rebound.task.mustGet(t.id)).budget_usd_micro).toBe(2_857_143);
      const atOne = rebindStore(store, clock, () => 1);
      expect((await atOne.task.mustGet(t.id)).budget_usd_micro).toBe(2_000_000);
    } finally {
      await store.close();
    }
  });
});

describe("w8j-chf-budgets, wave 8: billing limits set in CHF", () => {
  it("a key's monthly cap and the subscription's allowance set in CHF read as that CHF's USD at 0.70, 0.80 and 1.25", async () => {
    const url = `sqlite:${tempDb()}`;
    const clock = new SimulatedClock("2026-12-03T11:00:00.000Z");
    let rate = 0.8;
    const store = await openStore({ url, clock, chfPerUsd: () => rate });
    try {
      const ada = await store.human.insert({ name: "Ada", email: "ada@example.test" });
      // CHF 4.00 a month on the key and CHF 160 a month of plan, both set at 0.80.
      const key = await store.billingSource.insert({
        human_id: ada.id,
        kind: "api_key",
        label: "Anthropic API key",
        limits: { monthlyUsdMicro: 5_000_000, monthlyChfMicro: 4_000_000 },
      });
      const sub = await store.billingSource.insert({
        human_id: ada.id,
        kind: "subscription",
        label: "Claude subscription",
        limits: { planShareCap: 0.95, planUsdMicro: 200_000_000, planChfMicro: 160_000_000 },
      });
      const read = async () => {
        const k = await store.billingSource.mustGet(key.id);
        const s = await store.billingSource.mustGet(sub.id);
        return [
          k.limits.monthlyUsdMicro,
          k.limits.monthlyChfMicro,
          s.limits.planUsdMicro,
          s.limits.planChfMicro,
        ];
      };
      expect(await read()).toEqual([5_000_000, 4_000_000, 200_000_000, 160_000_000]);
      rate = 1.25;
      expect(await read()).toEqual([3_200_000, 4_000_000, 128_000_000, 160_000_000]);
      rate = 0.7;
      expect(await read()).toEqual([5_714_286, 4_000_000, 228_571_429, 160_000_000]);
      // The router's list reads the same (enabledFor), and the other limits stay as stored.
      const listed = await store.billingSource.enabledFor(ada.id);
      expect(listed.find((r) => r.id === key.id)?.limits).toMatchObject({
        monthlyUsdMicro: 5_714_286,
      });
      expect((await store.billingSource.mustGet(sub.id)).limits.planShareCap).toBe(0.95);
      // A limit given in USD alone (an earlier version, `--plan-usd-monthly`) reads as stored.
      const usdOnly = await store.billingSource.insert({
        human_id: ada.id,
        kind: "api_key",
        label: "Second key",
        limits: { monthlyUsdMicro: 7_000_000 },
      });
      expect((await store.billingSource.mustGet(usdOnly.id)).limits.monthlyUsdMicro).toBe(
        7_000_000,
      );
    } finally {
      await store.close();
    }
    // After a restart at 1.25 the CHF set is still the value.
    rate = 1.25;
    const again = await openStore({ url, clock, chfPerUsd: () => rate });
    try {
      const rows = await again.billingSource.list({}, { limit: 10 });
      const sub = rows.find((r) => r.kind === "subscription");
      expect(sub?.limits).toMatchObject({ planUsdMicro: 128_000_000, planChfMicro: 160_000_000 });
    } finally {
      await again.close();
    }
  });
});

describe("w8j-start-truth, wave 8: a session's cap is the CHF set (migration 0013, W8j-rvchf-sessioncap)", () => {
  it("is the thirteenth migration: a CHF figure beside each session's cap", () => {
    expect(MIGRATIONS[12]).toBe(MIGRATION_0013);
    expect(MIGRATION_0013.name).toBe("session-cap-chf");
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
      expect(await migrate(db, { clock })).toEqual({ applied: [13, 14, 15, 16, 17], version: 17 });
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

  it("a session set to CHF 8.00 at 0.80 is CHF 8.00 after a restart at 1.25 and at 0.70; the USD it allows follows the rate", async () => {
    const url = `sqlite:${tempDb()}`;
    const clock = new SimulatedClock("2026-12-04T09:00:00.000Z");
    let rate = 0.8;
    const ids = { typed: "", usdOnly: "" };
    {
      const store = await openStore({ url, clock, chfPerUsd: () => rate });
      try {
        const ada = await store.human.insert({ name: "Ada", email: "ada@example.test" });
        const agent = await store.agent.insert({ name: "Alice", owner_human_id: ada.id });
        const typed = await store.session.insert({
          agent_id: agent.id,
          budget_cap_chf_micro: 8_000_000,
        });
        expect([typed.budget_cap_chf_micro, typed.budget_cap_usd_micro]).toEqual([
          8_000_000, 10_000_000,
        ]);
        // A cap written in USD alone (an earlier caller) gets its CHF at the day's rate.
        const usdOnly = await store.session.insert({
          agent_id: agent.id,
          budget_cap_usd_micro: 4_000_000,
        });
        expect([usdOnly.budget_cap_chf_micro, usdOnly.budget_cap_usd_micro]).toEqual([
          3_200_000, 4_000_000,
        ]);
        ids.typed = typed.id;
        ids.usdOnly = usdOnly.id;
      } finally {
        await store.close();
      }
    }
    for (const [r, typedUsd, usdOnlyUsd] of [
      [1.25, 6_400_000, 2_560_000],
      [0.7, 11_428_571, 4_571_429],
      [0.8, 10_000_000, 4_000_000],
    ] as const) {
      rate = r;
      const store = await openStore({ url, clock, chfPerUsd: () => rate });
      try {
        const typed = await store.session.mustGet(ids.typed);
        expect([typed.budget_cap_chf_micro, typed.budget_cap_usd_micro]).toEqual([
          8_000_000,
          typedUsd,
        ]);
        const usdOnly = await store.session.mustGet(ids.usdOnly);
        expect([usdOnly.budget_cap_chf_micro, usdOnly.budget_cap_usd_micro]).toEqual([
          3_200_000,
          usdOnlyUsd,
        ]);
      } finally {
        await store.close();
      }
    }
  });
});
