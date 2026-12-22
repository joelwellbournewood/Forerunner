// R5b-02 set-up (no model call): two tasks on Site, as the Tasks tab's Add task does.
const fs = require("node:fs");
const R = require("/tmp/frbench/audit-fix/scripts/bench/recorder.cjs");
const [bench, projectId, outFile] = process.argv.slice(2);
const enc = encodeURIComponent;
(async () => {
  const mk = (title, outcome) => R.api(bench, "POST", `/projects/${enc(projectId)}/tasks`, { title, outcome, specialist: "coder", riskTier: 1 });
  const a = await mk("Add a .gitignore for node_modules", ".gitignore lists node_modules/.");
  const b = await mk("Write the deploy notes", "docs/deploy.md says in five lines how the site is deployed.");
  const out = [a, b].map((t) => ({ id: (t.task ?? t).id, title: (t.task ?? t).title, status: (t.task ?? t).status }));
  fs.writeFileSync(outFile, JSON.stringify(out, null, 1));
  console.log(JSON.stringify(out));
})().catch((e) => { console.error(e); process.exit(1); });
