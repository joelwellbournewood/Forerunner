const R = require("/home/user/Forerunner/.claude/worktrees/wf_d7627aa5-b94-2/scripts/bench/recorder.cjs");
(async () => {
  const N = "review-w8h-github-work-rest";
  const ps = await R.api(N, "GET", "/projects");
  for (const p of ps) {
    const ts = await R.api(N, "GET", `/projects/${p.id}/tasks`);
    for (const t of ts)
      console.log(t.title, "|", t.status, "|", t.display?.label, "|", t.branch, "|", t.reason);
    const ss = await R.api(N, "GET", `/sessions?projectId=${p.id}`);
    for (const s of ss) console.log("session", s.id, s.status, s.createdAt ?? s.created_at);
    for (const s of ss.slice(0, Number(process.argv[2] ?? 1))) {
      const ev = await R.api(N, "GET", `/sessions/${s.id}/events`);
      console.log(`--- ${s.id}`);
      console.log(ev.filter((e) => e.audience === "person").map((e) => e.text).join("\n"));
    }
  }
})();
