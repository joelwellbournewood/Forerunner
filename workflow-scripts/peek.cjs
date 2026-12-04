const R = require(process.argv[2] + "/scripts/bench/recorder.cjs");
(async () => {
  const n = process.argv[3];
  const ps = await R.api(n, "GET", "/projects");
  for (const p of ps) {
    const ts = await R.api(n, "GET", `/projects/${p.id}/tasks`);
    console.log(p.name, ts.map((t) => `${t.title}: ${t.status} ${t.display?.label ?? ""}`));
    const ss = await R.api(n, "GET", `/sessions?projectId=${p.id}`);
    console.log(JSON.stringify(ss.map((s) => ({ s: s.status, r: s.result ?? s.endReason ?? null }))).slice(0, 800));
  }
})();
