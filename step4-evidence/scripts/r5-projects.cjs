// Lists the bench's projects (name, id, repos, status) and the active project, as JSON.
const R = require("/tmp/frbench/audit-fix/scripts/bench/recorder.cjs");
(async () => {
  const r = await R.api(process.argv[2], "GET", "/projects");
  const list = Array.isArray(r) ? r : (r.projects ?? []);
  console.log(JSON.stringify(list.map((p) => ({ name: p.name, id: p.id, repos: p.repos ?? null, status: p.status ?? null }))));
})().catch((e) => { console.error(e); process.exit(1); });
