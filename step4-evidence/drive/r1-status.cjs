// R1 part B: free status read (no model call): tasks, sessions, pull requests of the project.
// Usage: S4_PROFILE=/home/frp/fr-4 S4_RUN=r1 node r1-status.cjs [save-label]
"use strict";
const R = require("./r1-common.cjs");
R.run("r1-status", async () => {
  const id = R.readState().project_id;
  const enc = encodeURIComponent(id);
  const label = process.argv[2];
  const t = await R.get(`/projects/${enc}/tasks`);
  const list = Array.isArray(t.json) ? t.json : (t.json?.tasks ?? t.json?.items ?? []);
  for (const x of list) {
    R.log(`TASK ${x.id} | ${x.title} | state ${x.state ?? x.status} | attempts ${x.attempts ?? x.attempt ?? "?"} | pr ${JSON.stringify(x.pr ?? x.pullRequest ?? x.pr_number ?? null)} | review ${x.reviewLevel ?? x.review_level ?? ""}`);
  }
  const s = await R.get(`/sessions?projectId=${enc}`);
  const sl = Array.isArray(s.json) ? s.json : (s.json?.sessions ?? s.json?.items ?? []);
  for (const x of sl.slice(0, 6)) R.log(`SESSION ${x.id} | state ${x.state ?? x.status} | started ${x.startedAt ?? x.started_at ?? ""} | ended ${x.endedAt ?? x.ended_at ?? ""}`);
  const p = await R.get(`/projects/${enc}/pull-requests`);
  const pl = Array.isArray(p.json) ? p.json : (p.json?.pullRequests ?? p.json?.items ?? p.json?.prs ?? []);
  for (const x of pl) R.log(`PR #${x.number ?? x.prNumber} | ${x.state ?? x.status} | ${x.title ?? ""} | task ${x.taskId ?? x.task_id ?? ""}`);
  const pj = p.json ?? {};
  for (const k of Object.keys(pj)) if (Array.isArray(pj[k])) for (const x of pj[k]) R.log(`PR[${k}] #${x.number} | ${x.kind} | ${x.title} | task ${x.taskId} | review ${JSON.stringify(x.review)?.slice(0, 200)} | merge ${JSON.stringify(x.merge)?.slice(0, 300)}`);
  const sid = (sl.find((x) => /running|active/.test(String(x.state ?? x.status))) ?? sl[0])?.id;
  if (sid) {
    const ev = await R.get(`/sessions/${encodeURIComponent(sid)}/events?afterSeq=0`);
    const el = Array.isArray(ev.json) ? ev.json : (ev.json?.events ?? ev.json?.items ?? []);
    R.log(`EVENTS of ${sid}: ${el.length}`);
    const n = Number(process.env.EV_TAIL || 25);
    for (const e of el.slice(-n)) R.log(`EV ${e.seq ?? ""} ${e.at ?? e.createdAt ?? e.ts ?? ""} ${e.kind ?? e.type ?? ""} ${R.clean(e.text ?? e.message ?? e.line ?? JSON.stringify(e.payload ?? e.data ?? "")).slice(0, 400)}`);
    if (label) R.saveJson(`${label}-events`, ev.json ?? { status: ev.status });
  }
  if (label) {
    R.saveJson(`${label}-tasks`, t.json ?? { status: t.status });
    R.saveJson(`${label}-sessions`, s.json ?? { status: s.status });
    R.saveJson(`${label}-prs`, p.json ?? { status: p.status });
  }
});
