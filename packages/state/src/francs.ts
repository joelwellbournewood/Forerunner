import type { Database } from "./db/types.ts";

/**
 * The franc columns an install from before ADR 0128 still holds (migrations 0012 and 0013). This
 * version neither writes nor reads them, except here: once, to turn a limit set in Swiss francs
 * into dollars (`packages/runtime/src/setup/francs-to-dollars.ts`). A column at 0 has nothing to
 * convert, so a store is read once and never again finds an amount.
 */
export interface FrancBudget {
  id: string;
  name: string;
  francMicro: number;
  usdMicro: number;
}

/**
 * What a write of a limit in dollars stores: the franc figure beside it goes. An earlier version,
 * still running on another computer of the same store, may have written one again; left there, the
 * next start would convert it and undo what the person set.
 */
export function limitsInDollars(patch: Record<string, unknown>): Record<string, unknown> {
  const next = { ...patch };
  const without = (column: string, key: string) => {
    const { [key]: _francs, ...rest } = (next[column] ?? {}) as Record<string, unknown>;
    if (next[column]) next[column] = rest;
  };
  if ("budget_usd_micro" in patch) next.budget_chf_micro = 0;
  if ("monthly_cap_usd_micro" in patch) without("notify_prefs", "monthly_cap_chf_micro");
  const settings = patch.settings as Record<string, unknown> | null | undefined;
  if (settings && "session_cap_usd_micro" in settings) without("settings", "session_cap_chf_micro");
  return next;
}

const num = (v: unknown): number => {
  const n =
    typeof v === "number" ? v : typeof v === "bigint" || typeof v === "string" ? Number(v) : 0;
  return Number.isFinite(n) ? n : 0;
};

/** The budgets a person set in francs on `table`, oldest first. */
export async function francBudgets(
  db: Database,
  table: "project" | "task",
): Promise<FrancBudget[]> {
  const name = table === "project" ? "name" : "title";
  const rows = await db.query(
    `SELECT "id", "${name}" AS "name", "budget_chf_micro" AS "francs", "budget_usd_micro" AS "usd" FROM "${table}" WHERE "budget_chf_micro" > 0 ORDER BY "created_at", "id"`,
  );
  return rows.map((r) => ({
    id: String(r.id),
    name: String(r.name ?? ""),
    francMicro: num(r.francs),
    usdMicro: num(r.usd),
  }));
}

/** Stores a converted budget and takes its franc figure away. Neither counts as an edit of the row. */
export async function storeConvertedBudget(
  db: Database,
  table: "project" | "task",
  id: string,
  usdMicro: number,
): Promise<void> {
  await db.query(
    `UPDATE "${table}" SET "budget_usd_micro" = ?, "budget_chf_micro" = 0 WHERE "id" = ?`,
    [usdMicro, id],
  );
}

/** Whether a session here had its cap in francs: the store was written before ADR 0128. */
export async function hasFrancSessions(db: Database): Promise<boolean> {
  const rows = await db.query(
    `SELECT "id" FROM "session" WHERE "budget_cap_chf_micro" > 0 LIMIT 1`,
  );
  return rows.length > 0;
}

/**
 * Sessions keep the dollars they ran with (what was enforced, and what their spend is read
 * against); only a row that holds francs alone gets its dollars, at `francsPerUsd`.
 */
export async function convertSessionCaps(db: Database, francsPerUsd: number): Promise<void> {
  const rows = await db.query(
    `SELECT "id", "budget_cap_chf_micro" AS "francs" FROM "session" WHERE "budget_cap_chf_micro" > 0 AND "budget_cap_usd_micro" <= 0`,
  );
  for (const r of rows)
    await db.query(`UPDATE "session" SET "budget_cap_usd_micro" = ? WHERE "id" = ?`, [
      Math.round(num(r.francs) / francsPerUsd),
      String(r.id),
    ]);
  await db.query(
    `UPDATE "session" SET "budget_cap_chf_micro" = 0 WHERE "budget_cap_chf_micro" > 0`,
  );
}

/** The rate the spend was last booked at (francs for one dollar), or null when none is on record. */
export async function lastBookedFrancRate(db: Database): Promise<number | null> {
  const [row] = await db.query(
    `SELECT "rate_chf_per_usd" AS "rate" FROM "cost_ledger" WHERE "rate_chf_per_usd" > 0 ORDER BY "created_at" DESC LIMIT 1`,
  );
  const rate = num(row?.rate);
  return rate > 0 ? rate : null;
}

/** What an install in francs wrote down that a person can still act on, or reads beside dollars. */
export const FRANC_RECORDS = [
  {
    table: "change_log",
    where: `"undo_state" = 'undoable'`,
    json: ["commands", "before", "after"],
    text: ["sentence"],
  },
  {
    table: "human_request",
    where: `"status" = 'open'`,
    json: ["change_card", "options"],
    text: ["why"],
  },
  { table: "session", where: "1 = 1", json: ["handoff"], text: ["summary"] },
  { table: "project", where: "1 = 1", json: ["summary_cache"], text: [] },
] as const;

export type FrancRecord = Record<string, unknown> & { id: string };

/** The rows of one kind that name francs, their JSON columns parsed. */
export async function recordsInFrancs(
  db: Database,
  kind: (typeof FRANC_RECORDS)[number],
): Promise<FrancRecord[]> {
  const columns = [...kind.json, ...kind.text];
  const rows = await db.query(
    `SELECT "id", ${columns.map((c) => `"${c}"`).join(", ")} FROM "${kind.table}" WHERE ${kind.where} AND (${columns
      .map((c) => `LOWER(CAST("${c}" AS TEXT)) LIKE '%chf%'`)
      .join(" OR ")})`,
  );
  return rows.map((r) => {
    const row: FrancRecord = { ...r, id: String(r.id) };
    for (const c of kind.json) if (typeof row[c] === "string") row[c] = JSON.parse(row[c]);
    return row;
  });
}

/** Stores a record's columns in dollars. It does not count as an edit of the row. */
export async function storeRecordInDollars(
  db: Database,
  kind: (typeof FRANC_RECORDS)[number],
  row: FrancRecord,
): Promise<void> {
  const columns = [...kind.json, ...kind.text];
  const json: readonly string[] = kind.json;
  await db.query(
    `UPDATE "${kind.table}" SET ${columns.map((c) => `"${c}" = ?`).join(", ")} WHERE "id" = ?`,
    [
      ...columns.map((c) =>
        json.includes(c) && row[c] !== null ? JSON.stringify(row[c]) : (row[c] ?? null),
      ),
      row.id,
    ],
  );
}
