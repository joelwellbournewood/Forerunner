// R5b set-up (no model call): project Site on bench/seeded with 3 tasks, and project Notes.
// Usage: FRBENCH_ROOT=... node r5b-setup.cjs <bench> <out.json>
const fs = require("node:fs");
const R = require("/tmp/frbench/audit-fix/scripts/bench/recorder.cjs");
const [bench, outFile] = process.argv.slice(2);
const enc = encodeURIComponent;
(async () => {
  const site = await R.api(bench, "POST", "/projects", { name: "Site", goal: "A small site in bench/seeded", repos: ["bench/seeded"] });
  const mk = (title, outcome) => R.api(bench, "POST", `/projects/${enc(site.id)}/tasks`, { title, outcome, specialist: "coder", riskTier: 1 });
  const t1 = await mk("Add the hello line to the README", "README.md has a line that says: Hello from Site.");
  const t2 = await mk("Start the CHANGELOG", "CHANGELOG.md exists with a first entry for this change.");
  const t3 = await mk("Add CONTRIBUTING.md", "CONTRIBUTING.md says in three short lines how to propose a change.");
  const notes = await R.api(bench, "POST", "/projects", { name: "Notes", goal: "Notes for the team" });
  const out = { site: site.id, notes: notes.id, tasks: [t1, t2, t3].map((t) => ({ id: (t.task ?? t).id, title: (t.task ?? t).title, status: (t.task ?? t).status })) };
  fs.writeFileSync(outFile, JSON.stringify(out, null, 1));
  console.log(JSON.stringify(out));
})().catch((e) => { console.error(e); process.exit(1); });
