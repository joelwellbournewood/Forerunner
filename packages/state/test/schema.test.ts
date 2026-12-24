import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join, normalizeNewlines, SimulatedClock } from "@forerunner/platform";
import { describe, expect, it } from "vitest";
import {
  jsonArrayContains,
  sqlLiteral,
  sqlType,
  toPositional,
  upsertSql,
} from "../src/db/dialect.ts";
import { openSqlite, type SqliteDatabase } from "../src/db/sqlite.ts";
import { renderDataModelDoc, schemaSummary } from "../src/docs.ts";
import { monotonicId } from "../src/ids.ts";
import { MIGRATION_0001 } from "../src/migrations/0001-initial.ts";
import { MIGRATION_0002 } from "../src/migrations/0002-headroom-savings.ts";
import { MIGRATION_0003 } from "../src/migrations/0003-sources.ts";
import { MIGRATION_0004 } from "../src/migrations/0004-shared-secrets.ts";
import { MIGRATION_0005 } from "../src/migrations/0005-change-reasons.ts";
import { MIGRATION_0006 } from "../src/migrations/0006-merge-records.ts";
import { MIGRATION_0007 } from "../src/migrations/0007-take-out.ts";
import { MIGRATION_0008 } from "../src/migrations/0008-rebuild-owed.ts";
import { MIGRATION_0009 } from "../src/migrations/0009-change-source-session.ts";
import { MIGRATION_0010 } from "../src/migrations/0010-task-spent-all.ts";
import { MIGRATION_0011 } from "../src/migrations/0011-task-claim-device.ts";
import { MIGRATION_0012 } from "../src/migrations/0012-budget-chf.ts";
import { MIGRATION_0013 } from "../src/migrations/0013-session-cap-chf.ts";
import { MIGRATION_0014 } from "../src/migrations/0014-task-skills.ts";
import { MIGRATION_0015 } from "../src/migrations/0015-merge-merged-at.ts";
import { MIGRATION_0016 } from "../src/migrations/0016-task-skills-seen.ts";
import { MIGRATION_0017 } from "../src/migrations/0017-task-folder-work.ts";
import { MIGRATION_0018 } from "../src/migrations/0018-queue-item-message.ts";
import { MIGRATION_0019 } from "../src/migrations/0019-task-builds-on.ts";
import { MIGRATION_0020 } from "../src/migrations/0020-take-out-whole.ts";
import { MIGRATION_0021 } from "../src/migrations/0021-task-files.ts";
import {
  createTableSql,
  generateInitialMigration,
  generateSchemaSql,
  renderMigrationModule,
} from "../src/migrations/generate.ts";
import {
  appliedVersions,
  MIGRATIONS,
  migrate,
  pendingMigrations,
} from "../src/migrations/index.ts";
import { decodeRow, encodePatch } from "../src/repos/codec.ts";
import { createRepos } from "../src/repos/index.ts";
import { allColumns, COMMON_COLUMNS, ENTITIES, type EntityDef, tableOrder } from "../src/schema.ts";
import { parseStoreUrl } from "../src/store.ts";
import {
  assertTransition,
  canTransition,
  STATUS_GRAPHS,
  TASK_TRANSITIONS,
} from "../src/workflow.ts";

const here = dirname(fileURLToPath(import.meta.url));

describe("schema", () => {
  it("has the fourteen core entities, the supporting tables and the migrations table", () => {
    const core = [
      "human",
      "agent",
      "project",
      "milestone",
      "task",
      "run",
      "session",
      "event",
      "message",
      "decision",
      "human_request",
      "review",
      "finding",
      "lesson",
    ];
    const supporting = [
      "command",
      "change_log",
      "device",
      "source",
      "source_candidate",
      "cost_ledger",
      "secret_ref",
      "secret_grant",
      "extension",
      "data_asset",
      "release",
      "audit_log",
      "queue_item",
      "remote_command",
      "billing_source",
      "budget_window",
      "merge_record",
      "schema_migrations",
    ];
    for (const t of [...core, ...supporting]) expect(ENTITIES[t]?.table, t).toBe(t);
    expect(Object.keys(ENTITIES)).toHaveLength(core.length + supporting.length);
  });

  it("gives every entity the common envelope and every column a description", () => {
    expect(COMMON_COLUMNS.map((c) => c.name)).toEqual([
      "id",
      "created_at",
      "updated_at",
      "author_agent",
      "author_human",
      "version",
    ]);
    for (const e of Object.values(ENTITIES)) {
      expect(e.description.length, e.table).toBeGreaterThan(10);
      const names = allColumns(e).map((c) => c.name);
      expect(new Set(names).size, `${e.table} duplicate columns`).toBe(names.length);
      if (e.envelope) expect(names.slice(0, 6)).toEqual(COMMON_COLUMNS.map((c) => c.name));
      for (const c of allColumns(e)) {
        expect(c.description.trim().length, `${e.table}.${c.name}`).toBeGreaterThan(3);
        if (c.references)
          expect(
            ENTITIES[c.references.table],
            `${e.table}.${c.name} -> ${c.references.table}`,
          ).toBeDefined();
        if (c.enum && c.default !== undefined) expect(c.enum).toContain(c.default);
      }
      for (const idx of e.indexes)
        for (const col of idx.columns) expect(names, `${e.table} index ${col}`).toContain(col);
    }
  });

  it("orders tables so every referenced table comes first", () => {
    const order = tableOrder();
    expect(order).toHaveLength(Object.keys(ENTITIES).length);
    for (const [i, table] of order.entries()) {
      for (const c of (ENTITIES[table] as EntityDef).columns) {
        if (c.references && c.references.table !== table)
          expect(order.indexOf(c.references.table), `${table}.${c.name}`).toBeLessThan(i);
      }
    }
    const broken: Record<string, EntityDef> = {
      a: {
        table: "a",
        description: "a",
        envelope: true,
        indexes: [],
        columns: [
          {
            name: "b_id",
            type: "text",
            nullable: false,
            description: "x",
            references: { table: "b", column: "id" },
          },
        ],
      },
      b: {
        table: "b",
        description: "b",
        envelope: true,
        indexes: [],
        columns: [
          {
            name: "a_id",
            type: "text",
            nullable: false,
            description: "x",
            references: { table: "a", column: "id" },
          },
        ],
      },
    };
    expect(() => tableOrder(broken)).toThrow(/cycle/);
    expect(() => tableOrder({ a: broken.a as EntityDef })).toThrow(/unknown table/);
  });
});

/** SHA-256 of JSON.stringify(MIGRATION_0001.up) when v1 was frozen. A shipped migration never changes. */
const V1_FROZEN_SHA256 = "37a1b172413c2fce67967faacaf4626c24186deddde44deafbc69467872ff5d2";

interface SqliteColumn {
  name: string;
  type: string;
  notnull: number;
  dflt_value: string | null;
  pk: number;
}

/** Column and index shape of every schema table, for comparing two SQLite databases. */
async function sqliteShape(db: SqliteDatabase): Promise<Record<string, unknown>> {
  const shape: Record<string, unknown> = {};
  for (const table of [...tableOrder(), "schema_migrations"]) {
    const columns = await db.query<SqliteColumn>(`PRAGMA table_info("${table}")`);
    const indexes = await db.query<{ name: string; unique: number }>(
      `PRAGMA index_list("${table}")`,
    );
    shape[table] = {
      columns: columns.map((c) => ({
        name: c.name,
        type: c.type,
        notnull: c.notnull,
        dflt: c.dflt_value,
        pk: c.pk,
      })),
      indexes: indexes
        .filter((i) => !i.name.startsWith("sqlite_autoindex"))
        .map((i) => ({ name: i.name, unique: i.unique }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    };
  }
  return shape;
}

describe("migrations", () => {
  it("keeps v1 frozen and contiguous: a schema change needs a new migration file", () => {
    expect(MIGRATION_0001.version).toBe(1);
    expect(
      createHash("sha256").update(JSON.stringify(MIGRATION_0001.up)).digest("hex"),
      "0001-initial.ts changed; shipped migrations are frozen, add a new one instead",
    ).toBe(V1_FROZEN_SHA256);
    expect(MIGRATIONS[0]).toBe(MIGRATION_0001);
    expect(MIGRATIONS[1]).toBe(MIGRATION_0002);
    expect(MIGRATIONS[2]).toBe(MIGRATION_0003);
    expect(MIGRATIONS[3]).toBe(MIGRATION_0004);
    expect(MIGRATIONS[4]).toBe(MIGRATION_0005);
    expect(MIGRATIONS[5]).toBe(MIGRATION_0006);
    expect(MIGRATIONS[6]).toBe(MIGRATION_0007);
    expect(MIGRATIONS[7]).toBe(MIGRATION_0008);
    expect(MIGRATIONS[8]).toBe(MIGRATION_0009);
    expect(MIGRATIONS[9]).toBe(MIGRATION_0010);
    expect(MIGRATIONS[10]).toBe(MIGRATION_0011);
    expect(MIGRATIONS[11]).toBe(MIGRATION_0012);
    expect(MIGRATIONS[12]).toBe(MIGRATION_0013);
    expect(MIGRATIONS[13]).toBe(MIGRATION_0014);
    expect(MIGRATIONS[14]).toBe(MIGRATION_0015);
    expect(MIGRATIONS[15]).toBe(MIGRATION_0016);
    expect(MIGRATIONS[16]).toBe(MIGRATION_0017);
    expect(MIGRATIONS[17]).toBe(MIGRATION_0018);
    expect(MIGRATIONS[18]).toBe(MIGRATION_0019);
    expect(MIGRATIONS[19]).toBe(MIGRATION_0020);
    expect(MIGRATIONS[20]).toBe(MIGRATION_0021);
    expect(MIGRATIONS.map((m) => m.version)).toEqual(MIGRATIONS.map((_, i) => i + 1));
    // v1 is the generator's output for the v1 subset: the v2 columns, the v3 table
    // (source_candidate with its indexes) and the v3 enum value, the v4 column
    // (device.wrap_public_key), the v4 table (secret_grant with its indexes), the v5
    // columns (milestone.reason, session.reason; task.reason, which v1 had, stays) and the
    // v6 table (merge_record with its indexes, whose v7 take-out and v8 rebuild-owed columns go
    // with it), the v9 source value (change_log's 'session'), the v11 claim device, the v12
    // budget CHF figures (project.budget_chf_micro, task.budget_chf_micro), the v13 session cap
    // CHF figure (session.budget_cap_chf_micro), the v14 task skills (task.skills), the v16
    // skills on when they were named (task.skills_seen), the v17 folder state (task.folder_work),
    // the v18 message to a task's agent (queue_item's last four), the v19 work a branch started
    // from (task.builds_on), the v20 take-out made whole (task.folder_left, task.taken_out_by;
    // merge_record's three go with it) and the v21 expected files (task.files) are the only
    // differences.
    const addedLater: Record<string, RegExp> = {
      milestone: /"reason"/,
      session: /"reason"/,
      queue_item: /"task_id"|"read_at"|"answer"|"answered_at"/,
    };
    const generated = generateInitialMigration();
    const strip = (stmts: string[]) =>
      stmts
        .filter((s) => !/"source_candidate"|"secret_grant"|"merge_record"/.test(s))
        .map((s) => {
          const table = /^CREATE TABLE IF NOT EXISTS "([a-z_]+)"/.exec(s)?.[1];
          const later = table === undefined ? undefined : addedLater[table];
          return s
            .split("\n")
            .filter(
              (line) =>
                !/"context_transforms"|"headroom_used"|"headroom_saved_tokens"|"wrap_public_key"|"claimed_device"|"budget_chf_micro"|"budget_cap_chf_micro"|"skills"|"skills_seen"|"folder_work"|"builds_on"|"folder_left"|"taken_out_by"|^\s*"files"/.test(
                  line,
                ) && !later?.test(line),
            )
            .join("\n")
            .replace(/,\n {2}PRIMARY KEY/g, ",\n  PRIMARY KEY")
            .replace("'github_user', 'github_repo', 'gitlab'", "'github_user', 'gitlab'")
            .replace("'api', 'palette', 'session'", "'api', 'palette'");
        });
    expect(strip(generated.sqlite)).toEqual(MIGRATION_0001.up.sqlite);
    expect(strip(generated.postgres)).toEqual(MIGRATION_0001.up.postgres);
  });

  it("every migration applied in order equals the generator's schema for the current declaration (SQLite)", async () => {
    const migrated = await openSqlite(":memory:");
    const generated = await openSqlite(":memory:");
    try {
      await migrate(migrated, { clock: new SimulatedClock() });
      for (const stmt of generateSchemaSql("sqlite")) await generated.exec(stmt);
      await generated.exec(createTableSql(ENTITIES.schema_migrations as EntityDef, "sqlite"));
      expect(await sqliteShape(migrated)).toEqual(await sqliteShape(generated));
    } finally {
      await migrated.close();
      await generated.close();
    }
  });

  it("w8-own-devices, wave 8: migrates a v10 store to v11 keeping every claim; the claim then names its device (W8-own-4)", async () => {
    const db = await openSqlite(":memory:");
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
      const kept = await repos.task.mustGet("t1");
      expect(kept).toMatchObject({
        status: "in_progress",
        claimed_by: "a1",
        claim_expires: "2026-11-30T09:30:00.000Z",
        claimed_device: null,
        version: 3,
      });
      // The same agent from a device while the old claim is live: refused; the old holder,
      // which named no device, renews as before.
      const runner = await repos.task.claim("t1", "a1", 60_000, clock.now(), { deviceId: "d-run" });
      expect(runner).toMatchObject({
        ok: false,
        reason: "held_by",
        holder: "a1",
        holderDevice: null,
      });
      expect(
        (await repos.task.renewClaim("t1", "a1", 60_000, clock.now(), null)).claimed_device,
      ).toBeNull();
      await clock.advance(31 * 60_000);
      const taken = await repos.task.claim("t1", "a1", 60_000, clock.now(), { deviceId: "d-run" });
      expect(taken.ok && taken.task.claimed_device).toBe("d-run");
    } finally {
      await db.close();
    }
  });

  it("migrates a v1 database forward: old rows read back with the v2 defaults and accept the new fields", async () => {
    const db = await openSqlite(":memory:");
    try {
      const clock = new SimulatedClock("2026-10-20T10:00:00.000Z");
      const at = clock.nowIso();
      expect(await migrate(db, { clock, migrations: [MIGRATION_0001] })).toEqual({
        applied: [1],
        version: 1,
      });
      // Rows written by the v1 schema, by hand: the repositories would fill in v2 columns.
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
      const v1Columns = (await db.query<SqliteColumn>(`PRAGMA table_info("run")`)).map(
        (c) => c.name,
      );
      expect(v1Columns).not.toContain("context_transforms");

      expect(await migrate(db, { clock })).toEqual({
        applied: [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21],
        version: 21,
      });
      expect(await appliedVersions(db)).toEqual([
        1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21,
      ]);

      const repos = createRepos(db, clock);
      const run = await repos.run.mustGet("r1");
      expect(run.tokens_before_compression).toBe(5000);
      expect(run.tokens_after_compression).toBe(2000);
      expect(run.context_transforms).toEqual([]);
      expect(run.headroom_used).toBe(false);
      const session = await repos.session.mustGet("s1");
      expect(session.headroom_saved_tokens).toBe(0);

      const patched = await repos.run.patch("r1", {
        context_transforms: ["logs", "truncate"],
        headroom_used: true,
      });
      expect(patched.context_transforms).toEqual(["logs", "truncate"]);
      expect(patched.headroom_used).toBe(true);
      expect(
        (await repos.session.patch("s1", { headroom_saved_tokens: 1234 })).headroom_saved_tokens,
      ).toBe(1234);
      // A fresh insert through the repository fills the v2 defaults.
      const fresh = await repos.run.insert({ session_id: "s1", specialist: "x", model: "m" });
      expect(fresh.context_transforms).toEqual([]);
      expect(fresh.headroom_used).toBe(false);
    } finally {
      await db.close();
    }
  });

  it("migrates a v2 database forward: source rows survive the rebuild, github_repo is accepted and candidates round-trip", async () => {
    const db = await openSqlite(":memory:");
    try {
      const clock = new SimulatedClock("2026-10-23T10:00:00.000Z");
      const at = clock.nowIso();
      expect(await migrate(db, { clock, migrations: [MIGRATION_0001, MIGRATION_0002] })).toEqual({
        applied: [1, 2],
        version: 2,
      });
      await db.query(
        `INSERT INTO "source" ("id", "created_at", "updated_at", "kind", "display_name", "locator", "credential_ref", "scan_result") VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        ["src1", at, at, "github_org", "Acme", "acme", "secret:github_token", '{"repos":[]}'],
      );
      // The v2 CHECK refuses the new kind.
      await expect(
        db.query(
          `INSERT INTO "source" ("id", "created_at", "updated_at", "kind", "display_name", "locator") VALUES (?, ?, ?, ?, ?, ?)`,
          ["src2", at, at, "github_repo", "acme/alpha", "acme/alpha"],
        ),
      ).rejects.toThrow();
      expect(await migrate(db, { clock })).toEqual({
        applied: [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21],
        version: 21,
      });

      const repos = createRepos(db, clock);
      const kept = await repos.source.mustGet("src1");
      expect(kept).toMatchObject({
        kind: "github_org",
        display_name: "Acme",
        locator: "acme",
        credential_ref: "secret:github_token",
        scan_result: { repos: [] },
        status: "connected",
        version: 1,
      });
      expect((await repos.source.byLocator("github_org", "acme"))?.id).toBe("src1");
      // The unique (kind, locator) index came back with the rebuilt table.
      await expect(
        repos.source.insert({ kind: "github_org", display_name: "Acme again", locator: "acme" }),
      ).rejects.toThrow();
      const chosen = await repos.source.insert({
        kind: "github_repo",
        display_name: "acme/alpha",
        locator: "acme/alpha",
      });
      expect(chosen.kind).toBe("github_repo");
      const cand = await repos.sourceCandidate.insert({
        source_id: "src1",
        kind: "repo",
        name: "alpha",
        locator: "acme/alpha",
        key: "github:acme/alpha",
        proposed_name: "alpha",
        last_seen_at: at,
      });
      expect(cand.status).toBe("proposed");
      expect((await repos.sourceCandidate.forSource("src1")).map((c) => c.id)).toEqual([cand.id]);
      // A candidate references its source: an unknown source is refused.
      await expect(
        repos.sourceCandidate.insert({
          source_id: "nope",
          kind: "repo",
          name: "x",
          locator: "x/y",
          key: "github:x/y",
          proposed_name: "y",
          last_seen_at: at,
        }),
      ).rejects.toThrow();
    } finally {
      await db.close();
    }
  });

  it("migrates a v2 database forward to v4: devices read back without a wrapping key and secret grants can be filed", async () => {
    const db = await openSqlite(":memory:");
    try {
      const clock = new SimulatedClock("2026-10-23T10:00:00.000Z");
      const at = clock.nowIso();
      expect(await migrate(db, { clock, migrations: [MIGRATION_0001, MIGRATION_0002] })).toEqual({
        applied: [1, 2],
        version: 2,
      });
      await db.query(
        `INSERT INTO "human" ("id", "created_at", "updated_at", "name", "email") VALUES (?, ?, ?, ?, ?)`,
        ["h1", at, at, "Ada", "ada@example.test"],
      );
      await db.query(
        `INSERT INTO "device" ("id", "created_at", "updated_at", "owner_human_id", "name", "platform", "public_key", "kind", "paired_at") VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ["d1", at, at, "h1", "Ada's PC", "linux", "pk-1", "desktop", at],
      );
      const v2Columns = (await db.query<SqliteColumn>(`PRAGMA table_info("device")`)).map(
        (c) => c.name,
      );
      expect(v2Columns).not.toContain("wrap_public_key");
      expect(
        (await db.query(`SELECT name FROM sqlite_master WHERE name = 'secret_grant'`)).length,
      ).toBe(0);

      expect(await migrate(db, { clock })).toEqual({
        applied: [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21],
        version: 21,
      });
      expect(await appliedVersions(db)).toEqual([
        1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21,
      ]);

      const repos = createRepos(db, clock);
      const device = await repos.device.mustGet("d1");
      expect(device.wrap_public_key).toBeNull();
      const keyed = await repos.device.patch("d1", { wrap_public_key: "wrap-pk" });
      expect(keyed.wrap_public_key).toBe("wrap-pk");
      const grant = await repos.secretGrant.propose({
        name: "org_deploy_token",
        owner_human_id: "h1",
        required_human_ids: ["h2"],
      });
      expect(grant).toMatchObject({ status: "pending", blobs: [], approvals: {}, kind: "token" });
      // A fresh device insert through the repository fills the v4 default.
      const fresh = await repos.device.register({
        owner_human_id: "h1",
        name: "phone",
        platform: "android",
        public_key: "pk-2",
        kind: "phone",
      });
      expect(fresh.wrap_public_key).toBeNull();
    } finally {
      await db.close();
    }
  });

  it("migrates a v2 database forward: milestone and session rows read back with an empty reason and take one through the repositories (B.5)", async () => {
    const db = await openSqlite(":memory:");
    try {
      const clock = new SimulatedClock("2026-10-23T10:00:00.000Z");
      const at = clock.nowIso();
      expect(await migrate(db, { clock, migrations: [MIGRATION_0001, MIGRATION_0002] })).toEqual({
        applied: [1, 2],
        version: 2,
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
        `INSERT INTO "project" ("id", "created_at", "updated_at", "name") VALUES (?, ?, ?, ?)`,
        ["p1", at, at, "Demo"],
      );
      await db.query(
        `INSERT INTO "milestone" ("id", "created_at", "updated_at", "project_id", "name") VALUES (?, ?, ?, ?, ?)`,
        ["m1", at, at, "p1", "Release 0.1"],
      );
      await db.query(
        `INSERT INTO "session" ("id", "created_at", "updated_at", "agent_id") VALUES (?, ?, ?, ?)`,
        ["s1", at, at, "a1"],
      );
      for (const table of ["milestone", "session"]) {
        const v2Columns = (await db.query<SqliteColumn>(`PRAGMA table_info("${table}")`)).map(
          (c) => c.name,
        );
        expect(v2Columns).not.toContain("reason");
      }

      expect(await migrate(db, { clock })).toEqual({
        applied: [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21],
        version: 21,
      });
      expect(await appliedVersions(db)).toEqual([
        1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21,
      ]);

      const repos = createRepos(db, clock);
      const milestone = await repos.milestone.mustGet("m1");
      expect(milestone.reason).toBe("");
      expect((await repos.session.mustGet("s1")).reason).toBe("");
      const changed = await repos.milestone.change(
        "m1",
        milestone.version,
        { status: "active" },
        "started after the kickoff",
        { humanId: "h1" },
      );
      expect(changed).toMatchObject({
        status: "active",
        reason: "started after the kickoff",
        author_human: "h1",
        version: 2,
      });
      const planned = await repos.session.setPlan("s1", 1, { items: [] }, "nothing ready", {
        agentId: "a1",
      });
      expect(planned).toMatchObject({
        plan: { items: [] },
        reason: "nothing ready",
        author_agent: "a1",
        version: 2,
      });
      // A fresh session without a plan fills the v5 default through the repository; a fresh
      // milestone is a plan change and must name its reason and author (B.5, the insert guard).
      expect((await repos.session.insert({ agent_id: "a1" })).reason).toBe("");
      await expect(
        repos.milestone.insert({ project_id: "p1", name: "Release 0.2" }),
      ).rejects.toMatchObject({ code: "validation", details: { missing: "reason" } });
      const fresh = await repos.milestone.insert({
        project_id: "p1",
        name: "Release 0.2",
        reason: "the second cut",
        author_human: "h1",
      });
      expect(fresh).toMatchObject({ reason: "the second cut", author_human: "h1", version: 1 });
    } finally {
      await db.close();
    }
  });

  it("migrates a v5 database forward: a task from before reads back, its merge record is pinned, moved by the graph and taken once (ADR 0111)", async () => {
    const db = await openSqlite(":memory:");
    try {
      const clock = new SimulatedClock("2026-11-02T10:00:00.000Z");
      const at = clock.nowIso();
      const v5 = [MIGRATION_0001, MIGRATION_0002, MIGRATION_0003, MIGRATION_0004, MIGRATION_0005];
      expect(await migrate(db, { clock, migrations: v5 })).toEqual({
        applied: [1, 2, 3, 4, 5],
        version: 5,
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
        `INSERT INTO "project" ("id", "created_at", "updated_at", "name") VALUES (?, ?, ?, ?)`,
        ["p1", at, at, "Demo"],
      );
      await db.query(
        `INSERT INTO "task" ("id", "created_at", "updated_at", "project_id", "title", "status", "pr_url") VALUES (?, ?, ?, ?, ?, ?, ?)`,
        ["t1", at, at, "p1", "Add the page", "done", "https://github.com/o/r/pull/4"],
      );
      expect(
        (await db.query(`SELECT name FROM sqlite_master WHERE name = 'merge_record'`)).length,
      ).toBe(0);

      expect(await migrate(db, { clock })).toEqual({
        applied: [6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21],
        version: 21,
      });
      expect(await appliedVersions(db)).toEqual([
        1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21,
      ]);

      const repos = createRepos(db, clock);
      expect((await repos.task.mustGet("t1")).pr_url).toBe("https://github.com/o/r/pull/4");
      // A task accepted before this version has no record: nothing is merged unattended for it.
      expect(await repos.mergeRecord.forTask("t1")).toBeUndefined();
      const pinned = await repos.mergeRecord.pin({
        task_id: "t1",
        project_id: "p1",
        agent_id: "a1",
        pr_number: 4,
        pr_url: "https://github.com/o/r/pull/4",
        reviewed_head_sha: "a".repeat(40),
        own_change_id: "c".repeat(40),
      });
      expect(pinned).toMatchObject({
        state: "queued",
        approval: "none",
        attempts: 0,
        sentence: "",
        merge_sha: null,
        method: null,
        // v7 (merged-actions): nothing taken out yet.
        take_out_pr_number: null,
        take_out_pr_url: null,
        take_out_state: null,
        // v8 (leftovers7-merge2, R-owed): no rebuild owed.
        rebuild_owed_for: null,
      });
      // One record per task.
      await expect(
        repos.mergeRecord.insert({
          task_id: "t1",
          agent_id: "a1",
          pr_number: 4,
          pr_url: "https://github.com/o/r/pull/4",
          reviewed_head_sha: "b".repeat(40),
        }),
      ).rejects.toThrow();
      // Two takers of one read: only the first gets it.
      const taken = await repos.mergeRecord.claim(pinned);
      expect(taken).toMatchObject({ state: "merging", attempts: 1 });
      expect(await repos.mergeRecord.claim(pinned)).toBeNull();
      const waiting = await repos.mergeRecord.move(pinned.id, "waiting_checks", {
        sentence: "#4 merges once GitHub's checks pass.",
      });
      expect((await repos.mergeRecord.forAgent("a1", ["waiting_checks"])).map((r) => r.id)).toEqual(
        [waiting.id],
      );
      expect(await repos.mergeRecord.forAgent("a2", ["waiting_checks"])).toEqual([]);
      const merged = await repos.mergeRecord.move(pinned.id, "merged", {
        merge_sha: "d".repeat(40),
        method: "merge",
        approval: "mode",
        approved_by: "autonomy level 3",
      });
      expect(merged).toMatchObject({ state: "merged", method: "merge", approval: "mode" });
      // Merged is final: a later accept keeps it, and no move leaves it.
      expect(
        (
          await repos.mergeRecord.pin({
            task_id: "t1",
            agent_id: "a1",
            pr_number: 4,
            pr_url: "https://github.com/o/r/pull/4",
            reviewed_head_sha: "e".repeat(40),
          })
        ).reviewed_head_sha,
      ).toBe("a".repeat(40));
      // Merged moves on only to queued, for a redo's new pull request (R-pin, leftovers7-merge;
      // that move is the graph's now, and `pin` makes it): never back to merging or waiting.
      await expect(repos.mergeRecord.move(pinned.id, "merging")).rejects.toMatchObject({
        code: "validation",
      });
      await expect(repos.mergeRecord.move(pinned.id, "waiting_checks")).rejects.toMatchObject({
        code: "validation",
      });
      // The CHECK refuses a state outside the graph's names.
      await expect(
        db.query(`UPDATE "merge_record" SET "state" = 'lost' WHERE "id" = ?`, [pinned.id]),
      ).rejects.toThrow();
      // v7 (merged-actions): a merged record keeps the pull request that takes its work out.
      const takenOut = await repos.mergeRecord.patch(pinned.id, {
        take_out_pr_number: 9,
        take_out_pr_url: "https://github.com/o/r/pull/9",
        take_out_state: "open",
      });
      expect(takenOut).toMatchObject({
        state: "merged",
        take_out_pr_number: 9,
        take_out_pr_url: "https://github.com/o/r/pull/9",
        take_out_state: "open",
      });
    } finally {
      await db.close();
    }
  });

  it("renders a module that round-trips through the generator text", () => {
    const text = renderMigrationModule({
      version: 1,
      name: "initial",
      up: generateInitialMigration(),
    });
    expect(text.startsWith("// GENERATED")).toBe(true);
    expect(text).toContain("export const MIGRATION_0001");
    expect(text.endsWith("\n")).toBe(true);
    expect(text).not.toMatch(/\r/);
  });

  it("emits dialect-specific types, enum checks, foreign keys, indexes and append-only triggers", () => {
    const sqlite = generateSchemaSql("sqlite").join("\n");
    const pg = generateSchemaSql("postgres").join("\n");
    expect(sqlite).toContain('"small_project_mode" INTEGER NOT NULL DEFAULT 0');
    expect(pg).toContain('"small_project_mode" BOOLEAN NOT NULL DEFAULT FALSE');
    expect(sqlite).toContain("\"settings\" TEXT NOT NULL DEFAULT '{}'");
    expect(pg).toContain("\"settings\" JSONB NOT NULL DEFAULT '{}'");
    expect(pg).toContain('"budget_usd_micro" BIGINT');
    expect(sqlite).toContain('"budget_usd_micro" INTEGER');
    expect(sqlite).toContain(`CHECK ("status" IN ('draft', 'ready', 'claimed'`);
    expect(pg).toContain('REFERENCES "project" ("id")');
    expect(pg).toContain('CREATE UNIQUE INDEX IF NOT EXISTS "event_session_id_seq_idx"');
    expect(sqlite).toContain("RAISE(ABORT, 'append_only: audit_log')");
    expect(pg).toContain("CREATE OR REPLACE FUNCTION forerunner_append_only()");
    expect(pg).toContain('"audit_log_append_only" BEFORE UPDATE OR DELETE ON "audit_log"');
  });

  it("applies pending migrations once and records them, in order, with the clock's time", async () => {
    const db = await openSqlite(":memory:");
    try {
      const clock = new SimulatedClock("2026-05-05T05:05:05.000Z");
      const probe = MIGRATIONS.length + 1;
      const extra = [
        ...MIGRATIONS,
        {
          version: probe,
          name: "probe",
          up: {
            sqlite: ['CREATE TABLE "probe" ("id" TEXT PRIMARY KEY)'],
            postgres: ['CREATE TABLE "probe" ("id" TEXT PRIMARY KEY)'],
          },
        },
      ];
      const versions = extra.map((m) => m.version);
      expect(await pendingMigrations(db, extra)).toHaveLength(extra.length);
      const first = await migrate(db, { clock, migrations: extra });
      expect(first).toEqual({ applied: versions, version: probe });
      const rows = await db.query<{ version: number; applied_at: string }>(
        'SELECT * FROM "schema_migrations" ORDER BY "version"',
      );
      expect(rows.map((r) => r.applied_at)).toEqual(versions.map(() => "2026-05-05T05:05:05.000Z"));
      expect(await migrate(db, { clock, migrations: extra })).toEqual({
        applied: [],
        version: probe,
      });
      expect(await appliedVersions(db)).toEqual(versions);
      await expect(
        migrate(db, {
          migrations: [{ version: probe + 1, name: "gap", up: { sqlite: [], postgres: [] } }],
        }),
      ).rejects.toThrow(/contiguous/);
      await expect(
        migrate(db, {
          migrations: [
            ...extra,
            {
              version: probe + 1,
              name: "bad",
              up: { sqlite: ["THIS IS NOT SQL"], postgres: [] },
            },
          ],
        }),
      ).rejects.toThrow();
      expect(await appliedVersions(db)).toEqual(versions);
    } finally {
      await db.close();
    }
  });
});

describe("generated data-model doc", () => {
  it("is current: docs/maintainers/data-model.md equals the renderer output", () => {
    const target = join(here, "..", "..", "..", "docs", "maintainers", "data-model.md");
    const onDisk = normalizeNewlines(readFileSync(target, "utf8"));
    expect(onDisk).toBe(renderDataModelDoc());
  });

  it("is deterministic, LF-only, sorted, and documents every table, column and status graph", () => {
    const a = renderDataModelDoc();
    const b = renderDataModelDoc();
    expect(a).toBe(b);
    expect(a).not.toMatch(/\r/);
    expect(a.endsWith("\n")).toBe(true);
    expect(a.endsWith("\n\n")).toBe(false);
    expect(a.startsWith("# Data model\n\n> Generated by `pnpm docs:schema`")).toBe(true);
    const headings = [...a.matchAll(/^### ([a-z_]+)$/gm)]
      .map((m) => m[1])
      .filter((h) => ENTITIES[h as string]);
    expect(headings).toEqual([...headings].sort());
    expect(headings).toHaveLength(Object.keys(ENTITIES).length);
    for (const e of Object.values(ENTITIES))
      for (const c of e.columns) expect(a, `${e.table}.${c.name}`).toContain(`| \`${c.name}\` |`);
    for (const key of Object.keys(STATUS_GRAPHS)) expect(a).toContain(`\`${key}\`:`);
    expect(a).toContain("### Claims");
    expect(a).toContain("### Append-only tables");
    expect(schemaSummary().find((s) => s.table === "task")?.columns).toBe(
      allColumns(ENTITIES.task as EntityDef).length,
    );
  });
});

describe("dialect helpers", () => {
  it("rewrites ? to $n outside quotes and dollar-quoted bodies", () => {
    expect(toPositional("SELECT ? , ?")).toBe("SELECT $1 , $2");
    expect(toPositional(`SELECT '?' AS q, "a?b", ? FROM t WHERE x = ?`)).toBe(
      `SELECT '?' AS q, "a?b", $1 FROM t WHERE x = $2`,
    );
    expect(toPositional("SELECT 'it''s ?', ?")).toBe("SELECT 'it''s ?', $1");
    expect(toPositional("CREATE FUNCTION f() AS $$ SELECT '?' ? $$ LANGUAGE sql; SELECT ?")).toBe(
      "CREATE FUNCTION f() AS $$ SELECT '?' ? $$ LANGUAGE sql; SELECT $1",
    );
  });

  it("maps column types and literals per dialect", () => {
    expect(sqlType("json", "sqlite")).toBe("TEXT");
    expect(sqlType("json", "postgres")).toBe("JSONB");
    expect(sqlType("money", "postgres")).toBe("BIGINT");
    expect(sqlType("real", "postgres")).toBe("DOUBLE PRECISION");
    expect(sqlLiteral(true, "bool", "sqlite")).toBe("1");
    expect(sqlLiteral(false, "bool", "postgres")).toBe("FALSE");
    expect(sqlLiteral("it's", "text", "sqlite")).toBe("'it''s'");
    expect(sqlLiteral({ a: [1] }, "json", "postgres")).toBe(`'{"a":[1]}'`);
    expect(jsonArrayContains('"tags"', "sqlite")).toContain("json_each");
    expect(jsonArrayContains('"tags"', "postgres")).toContain("@>");
    expect(upsertSql("t", ["id", "n"], ["id"], ["n"])).toBe(
      `INSERT INTO "t" ("id", "n") VALUES (?, ?) ON CONFLICT ("id") DO UPDATE SET "n" = excluded."n" RETURNING *`,
    );
  });
});

describe("codec", () => {
  const task = ENTITIES.task as EntityDef;

  it("decodes SQLite and Postgres raw rows to the same JS shape", () => {
    const fromSqlite = decodeRow<Record<string, unknown>>(
      task,
      {
        small: 1,
        depends_on: '["a"]',
        budget_usd_micro: 5,
        risk_tier: "2",
        status: "ready",
      },
      "sqlite",
    );
    const fromPg = decodeRow<Record<string, unknown>>(
      task,
      {
        depends_on: ["a"],
        budget_usd_micro: 5,
        risk_tier: 2,
        status: "ready",
      },
      "postgres",
    );
    expect(fromSqlite.depends_on).toEqual(["a"]);
    expect(fromPg.depends_on).toEqual(["a"]);
    expect(fromSqlite.risk_tier).toBe(2);
    expect(
      decodeRow<Record<string, unknown>>(ENTITIES.project as EntityDef, { active: 0 }, "sqlite")
        .active,
    ).toBe(false);
    expect(
      decodeRow<Record<string, unknown>>(
        ENTITIES.project as EntityDef,
        { active: true },
        "postgres",
      ).active,
    ).toBe(true);
  });

  it("encodes booleans and JSON per dialect and rejects bad input", () => {
    expect(
      encodePatch(ENTITIES.project as EntityDef, { active: true, repos: ["r"] }, "sqlite"),
    ).toEqual({ columns: ["active", "repos"], values: [1, '["r"]'] });
    expect(
      encodePatch(ENTITIES.project as EntityDef, { active: true, repos: ["r"] }, "postgres"),
    ).toEqual({ columns: ["active", "repos"], values: [true, '["r"]'] });
    expect(() => encodePatch(task, { nope: 1 }, "sqlite")).toThrow(/unknown column/);
    expect(() => encodePatch(task, { title: null }, "sqlite")).toThrow(/cannot be null/);
    expect(() => encodePatch(task, { status: "flying" }, "sqlite")).toThrow(/invalid value/);
    expect(() => encodePatch(task, { priority: 1.5 }, "sqlite")).toThrow(/integer/);
    expect(() => encodePatch(task, { budget_usd_micro: 2 ** 53 + 2 }, "sqlite")).toThrow(/2\^53/);
    expect(() => encodePatch(task, { claim_expires: 12 }, "sqlite")).toThrow(/ISO-8601/);
    expect(
      encodePatch(task, { claim_expires: new Date("2026-01-01T00:00:00Z") }, "sqlite").values,
    ).toEqual(["2026-01-01T00:00:00.000Z"]);
  });
});

describe("workflow graphs", () => {
  it("encodes the task graph from the spec", () => {
    expect(canTransition(TASK_TRANSITIONS, "draft", "ready")).toBe(true);
    expect(canTransition(TASK_TRANSITIONS, "in_review", "done")).toBe(true);
    expect(canTransition(TASK_TRANSITIONS, "done", "ready")).toBe(false);
    for (const active of ["ready", "claimed", "in_progress", "in_review"] as const) {
      for (const exit of ["needs_human", "failed", "cancelled"] as const)
        expect(canTransition(TASK_TRANSITIONS, active, exit), `${active}->${exit}`).toBe(true);
    }
    expect(canTransition(TASK_TRANSITIONS, "needs_human", "ready")).toBe(true);
    expect(canTransition(TASK_TRANSITIONS, "failed", "ready")).toBe(true);
    expect(() => assertTransition(TASK_TRANSITIONS, "task", "draft", "done")).toThrow(
      /illegal transition/,
    );
    for (const graph of Object.values(STATUS_GRAPHS)) {
      for (const [from, targets] of Object.entries(graph))
        for (const to of targets) expect(graph[to], `${from}->${to}`).toBeDefined();
    }
  });
});

describe("store urls", () => {
  it("parses sqlite and postgres urls and rejects others without leaking credentials", () => {
    expect(parseStoreUrl("sqlite::memory:")).toEqual({ dialect: "sqlite", location: ":memory:" });
    expect(parseStoreUrl("sqlite:/tmp/x.db")).toEqual({ dialect: "sqlite", location: "/tmp/x.db" });
    expect(parseStoreUrl("sqlite:C:\\data\\x.db")).toEqual({
      dialect: "sqlite",
      location: "C:\\data\\x.db",
    });
    expect(parseStoreUrl("postgresql://u:p@h/d")).toEqual({
      dialect: "postgres",
      url: "postgresql://u:p@h/d",
    });
    expect(() => parseStoreUrl("sqlite:")).toThrow(/path/);
    let caught: unknown;
    try {
      parseStoreUrl("mysql://user:hunter2@host/db");
    } catch (e) {
      caught = e;
    }
    expect(String((caught as { details: { url: string } }).details.url)).not.toContain("hunter2");
  });
});

describe("monotonic ids", () => {
  it("are valid UUIDv7, unique and sorted in creation order within one millisecond", () => {
    const ids = Array.from({ length: 3000 }, () => monotonicId(1_700_000_000_000));
    expect(new Set(ids).size).toBe(ids.length);
    expect([...ids].sort()).toEqual(ids);
    for (const id of ids.slice(0, 50))
      expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    const later = monotonicId(1_700_000_000_000 + 60_000);
    expect(later > (ids[ids.length - 1] as string)).toBe(true);
    expect(monotonicId(1)).toMatch(/^[0-9a-f]{8}-/); // time never runs backwards: reuses the last ms
  });
});

/**
 * d1109-selftasks-run, run C (ST-5, ADR 0119): the change log gains the source 'session' (a change
 * the project's agent made during a session: the owner's "each change shown with one Undo").
 * SQLite cannot alter a CHECK constraint, so v9 rebuilds `change_log` as v3 rebuilt `source`;
 * every row of every source written before survives with its id, its words and its undo state.
 */
describe("d1109-selftasks-run, run C: the change log's 'session' source (ST-5)", () => {
  const SOURCES_BEFORE = ["ui", "chat", "voice", "email", "api", "palette"] as const;

  it("is the ninth migration and the schema declares the source", () => {
    expect(MIGRATIONS[8]).toBe(MIGRATION_0009);
    expect(MIGRATION_0009.version).toBe(9);
    const sql = generateSchemaSql("sqlite").find((s) => s.includes('"change_log" ('));
    expect(sql).toContain(`'palette', 'session'`);
  });

  it("migrates a v8 database forward on SQLite: every change_log row of every source survives the rebuild and 'session' is accepted", async () => {
    const db = await openSqlite(":memory:");
    try {
      const clock = new SimulatedClock("2026-11-16T10:00:00.000Z");
      const at = clock.nowIso();
      const v8 = MIGRATIONS.filter((m) => m.version <= 8);
      expect((await migrate(db, { clock, migrations: v8 })).version).toBe(8);
      // Before: the v8 constraint refuses the new source.
      await expect(
        db.query(
          `INSERT INTO "change_log" ("id", "created_at", "updated_at", "source") VALUES (?, ?, ?, ?)`,
          ["x0", at, at, "session"],
        ),
      ).rejects.toThrow();
      for (const [i, source] of SOURCES_BEFORE.entries())
        await db.query(
          `INSERT INTO "change_log" ("id", "created_at", "updated_at", "author_human", "version", "human_id", "words_used", "commands", "before", "after", "scope", "project_id", "undo_state", "source", "sentence") VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            `c${i}`,
            at,
            at,
            "h1",
            i + 1,
            "h1",
            `words ${source}`,
            `[{"name":"task.update","params":{"task":"t${i}"}}]`,
            `{"title":"old ${i}"}`,
            `{"title":"new ${i}"}`,
            "project",
            "p1",
            i % 2 ? "undone" : "undoable",
            source,
            `Renamed task ${i}.`,
          ],
        );

      expect(await migrate(db, { clock })).toEqual({
        applied: [9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21],
        version: 21,
      });
      expect(await appliedVersions(db)).toEqual([
        1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21,
      ]);

      const repos = createRepos(db, clock);
      for (const [i, source] of SOURCES_BEFORE.entries()) {
        const row = await repos.changeLog.mustGet(`c${i}`);
        expect(row).toMatchObject({
          source,
          version: i + 1,
          human_id: "h1",
          words_used: `words ${source}`,
          commands: [{ name: "task.update", params: { task: `t${i}` } }],
          before: { title: `old ${i}` },
          after: { title: `new ${i}` },
          undo_state: i % 2 ? "undone" : "undoable",
          sentence: `Renamed task ${i}.`,
          project_id: "p1",
        });
      }
      const made = await repos.changeLog.record({
        human_id: "h1",
        agent_id: "a1",
        words_used: "",
        commands: [{ name: "task.split", params: { task: "t9" } }],
        before: {},
        after: {},
        scope: "project",
        project_id: "p1",
        expires_at: null,
        undo_state: "undoable",
        source: "session",
        sentence: 'Split "Style the page" into "Style the layout" and "Style the colours".',
        author_human: null,
        author_agent: "a1",
      });
      expect((await repos.changeLog.mustGet(made.id)).source).toBe("session");
      // The indexes are back on the rebuilt table.
      const indexes = (await db.query<{ name: string }>(`PRAGMA index_list("change_log")`)).map(
        (r) => r.name,
      );
      expect(indexes).toEqual(
        expect.arrayContaining([
          "change_log_undo_state_expires_at_idx",
          "change_log_project_id_idx",
        ]),
      );
      // A source outside the list is still refused.
      await expect(
        db.query(
          `INSERT INTO "change_log" ("id", "created_at", "updated_at", "source") VALUES (?, ?, ?, ?)`,
          ["x1", at, at, "model"],
        ),
      ).rejects.toThrow();
    } finally {
      await db.close();
    }
  });
});

/**
 * d1116-budget-all, run C (BA-2; the owner's answer of 2026-11-16: "yes it should count critics
 * reviews, and fixes."): v10 sets each task's figure to the larger of itself and the cost ledger's
 * sum for its task id, so a task written before, whose figure held its work only, counts its
 * reviews too. Data only: the schema, `version` and `updated_at` are unchanged, and a second run
 * changes nothing.
 */
describe("d1116-budget-all, run C: each task's figure counts its reviews (BA-2)", () => {
  const ledgerRow = (db: SqliteDatabase, id: string, taskId: string, usd: number, at: string) =>
    db.query(
      `INSERT INTO "cost_ledger" ("id", "created_at", "updated_at", "human_id", "task_id", "kind", "usd_micro", "model", "occurred_at") VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, at, at, "h1", taskId, "api", usd, "claude-sonnet-5-5", at],
    );

  it("is the tenth migration, data only", () => {
    expect(MIGRATIONS[9]).toBe(MIGRATION_0010);
    expect(MIGRATION_0010.version).toBe(10);
    expect(MIGRATION_0010.name).toBe("task-spent-all");
    for (const sql of [...MIGRATION_0010.up.sqlite, ...MIGRATION_0010.up.postgres])
      expect(sql).toMatch(/^UPDATE "task" SET "actual_cost_usd_micro" = /);
  });

  it("migrates a v9 database: a task's figure takes its reviews from the ledger; one that has them, and one with no rows, stay; version and updated_at do not move; a second run changes nothing", async () => {
    const db = await openSqlite(":memory:");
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
      // A: its work (300_000) on the task, its work and its review (150_000) on the ledger.
      await task("tA", 300_000, 4);
      await ledgerRow(db, "l1", "tA", 300_000, at);
      await ledgerRow(db, "l2", "tA", 150_000, at);
      // B: its figure already the ledger's. C: no ledger rows (a subscription's runs).
      await task("tB", 120_000, 2);
      await ledgerRow(db, "l3", "tB", 120_000, at);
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
      // Idempotent: the statements run again change nothing.
      for (const sql of MIGRATION_0010.up.sqlite) await db.exec(sql);
      expect(await read()).toEqual(after);
    } finally {
      await db.close();
    }
  });
});
