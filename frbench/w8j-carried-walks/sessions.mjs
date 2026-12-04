// node sessions.mjs <state.sqlite>: every session row (not conversations) with its project, status,
// stop reason, times and summary, and the last person-facing events of the newest two.
import { DatabaseSync } from "node:sqlite";

const db = new DatabaseSync(process.argv[2], { readOnly: true });
const rows = db
  .prepare(
    `SELECT s.id, p.name AS project, s.status, s.created_at, s.ended_at, s.summary
     FROM session s LEFT JOIN project p ON p.id = s.project_id
     WHERE COALESCE(s.summary, '') != 'conversation' ORDER BY s.created_at`,
  )
  .all();
for (const r of rows) console.log(JSON.stringify(r));
