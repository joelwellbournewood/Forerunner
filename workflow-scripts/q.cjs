const { DatabaseSync } = require("node:sqlite");
const db = new DatabaseSync(process.argv[2], { readOnly: true });
const q = (s, ...a) => db.prepare(s).all(...a);
const tables = q("select name from sqlite_master where type='table'").map(r => r.name);
console.log("tables with notif/audit/ledger:", tables.filter(t => /notif|audit|ledger|run$/.test(t)));
const sess = process.argv[3];
console.log("runs:", JSON.stringify(q("select id, parent_run_id, depth, specialist, cost_usd_micro, outcome from run where session_id = ?", sess)));
const led = tables.find(t => /cost_ledger/.test(t));
if (led) { const cols = q(`pragma table_info(${led})`).map(c=>c.name); console.log("ledger cols", cols.join(",")); console.log("ledger:", JSON.stringify(q(`select * from ${led} where session_id = ?`, sess))); }
const aud = tables.find(t => /audit/.test(t));
if (aud) console.log("audit injection rows:", JSON.stringify(q(`select tool, input_summary, result_summary, run_id from ${aud} where tool like '%injection%'`)));
const nt = tables.find(t => /notif/.test(t));
if (nt) console.log("notifications:", JSON.stringify(q(`select * from ${nt}`)).slice(0, 1500));
const sessRow = q("select spent_usd_micro from session where id = ?", sess);
console.log("session row:", JSON.stringify(sessRow));
