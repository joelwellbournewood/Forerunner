// Sets a project's autonomy as the Settings screen does (autonomy.set, source ui, the tap given).
// Usage: FRBENCH_ROOT=... node r5b-autonomy.cjs <bench> <projectId> <level 0-4>
const R = require("/tmp/frbench/audit-fix/scripts/bench/recorder.cjs");
const [bench, projectId, level] = process.argv.slice(2);
(async () => {
  const r = await R.api(bench, "POST", "/commands/execute", {
    commands: [{ name: "autonomy.set", params: { level: Number(level), project: projectId } }],
    source: "ui",
    projectId,
    confirm: "tap",
  });
  console.log(JSON.stringify(r).slice(0, 600));
  const p = await R.api(bench, "GET", `/projects/${encodeURIComponent(projectId)}`);
  const q = p.project ?? p;
  console.log("autonomy now", q.autonomy_level ?? q.autonomyLevel);
})().catch((e) => { console.error(e); process.exit(1); });
