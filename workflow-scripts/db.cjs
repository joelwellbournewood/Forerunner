const { DatabaseSync } = require("node:sqlite");
const db = new DatabaseSync("/tmp/frbench/review-helpers-core/home/data/state.sqlite", { readOnly: true });
const q = (s, ...a) => db.prepare(s).all(...a);
const ledgerCols = q("PRAGMA table_info(cost_ledger)").map((c) => c.name);
console.log("ledger cols", ledgerCols.join(","));
const sessions = process.argv.slice(2);
for (const sid of sessions) {
  const rows = q(
    "select id,specialist,model,outcome,cost_usd_micro c,depth,parent_run_id p,task_id,artifacts a from run where session_id=? order by created_at",
    sid,
  );
  let sum = 0;
  for (const r of rows) {
    sum += r.c;
    console.log(sid.slice(-6), r.specialist, r.model, r.outcome, r.c, r.depth, r.p ? r.p.slice(-6) : null, String(r.a || "").slice(0, 200));
  }
  const sCol = ledgerCols.includes("session_id") ? "session_id" : null;
  const led = sCol ? q(`select sum(usd_micro) s, count(*) n from cost_ledger where ${sCol}=?`, sid)[0] : null;
  console.log("  runs sum", sum, "ledger", JSON.stringify(led));
}
