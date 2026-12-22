// R1 part C: read-only API monitor (no page, no model call) for a running session. Every 2 s it
// reads GET tasks (field status), the session, its events and the pull requests; it logs every
// change and every new event line to logs/r1/mon-<label>.log, and writes the latest snapshot to
// logs/r1/mon-<label>.json. Ends 60 s after the session ends, or after max_min minutes.
// Usage: S4_PROFILE=/home/frp/fr-4 S4_RUN=r1 node r1-mon.cjs <label> <session_id> <max_min>
"use strict";
const fs = require("node:fs");
const R = require("./r1-common.cjs");
const [label, sid, maxMin] = process.argv.slice(2);
if (!/^[A-Za-z0-9._-]{1,40}$/.test(label || "") || !/^[0-9a-f-]{36}$/.test(sid || "")) throw new Error("usage: r1-mon.cjs <label> <session_id> <max_min>");
const LOG = `/tmp/frbench/step4/logs/r1/mon-${label}.log`;
const SNAP = `/tmp/frbench/step4/logs/r1/mon-${label}.json`;
const w = (s) => fs.appendFileSync(LOG, `${new Date().toISOString()} ${R.scrub(s)}\n`);
R.run(`r1-mon-${label}`, async () => {
  const id = R.readState().project_id;
  const enc = encodeURIComponent(id);
  const t0 = Date.now();
  let lastTasks = "";
  let lastPrs = "";
  let lastSess = "";
  let seq = 0;
  let endedAt = null;
  w(`monitor start: session ${sid}, project ${id}, max ${maxMin} min, pid ${process.pid}`);
  for (;;) {
    try {
      const ts = await R.tasks(id);
      const tline = ts.map((t) => `${t.title.slice(0, 34)}=${t.status}${t.display?.label ? `(${t.display.label})` : ""}`).join(" | ");
      if (tline !== lastTasks) { w(`TASKS ${tline}`); lastTasks = tline; }
      const s = (await R.get(`/sessions/${encodeURIComponent(sid)}`)).json;
      const ss = s?.session ?? s;
      const sl = `${ss?.status ?? ss?.state}`;
      if (sl !== lastSess) { w(`SESSION ${sl}`); lastSess = sl; }
      const ev = (await R.get(`/sessions/${encodeURIComponent(sid)}/events?afterSeq=${seq}`)).json;
      const el = Array.isArray(ev) ? ev : (ev?.events ?? []);
      for (const e of el) {
        if ((e.seq ?? 0) <= seq) continue;
        seq = e.seq;
        w(`EV ${e.seq} ${e.at ?? e.createdAt ?? ""} ${e.kind ?? e.type ?? ""} ${R.clean(e.text ?? e.message ?? "").slice(0, 700)}`);
      }
      const p = (await R.get(`/projects/${enc}/pull-requests`)).json;
      const pl = (p?.waiting ?? []).map((x) => `#${x.number}:${x.merge?.state}`).join(" ");
      if (pl !== lastPrs) { w(`PRS waiting ${pl}`); lastPrs = pl; }
      fs.writeFileSync(SNAP, `${R.scrub(JSON.stringify({ at: new Date().toISOString(), session: sl, seq, tasks: ts.map((t) => ({ id: t.id, title: t.title, status: t.status, label: t.display?.label })) }, null, 1))}\n`);
      if (!endedAt && /completed|ended|stopped|failed|interrupted/.test(sl)) endedAt = Date.now();
    } catch (e) {
      w(`read error: ${e.message}`);
    }
    if (endedAt && Date.now() - endedAt > 60000) { w("session ended 60 s ago: monitor stops"); return; }
    if (Date.now() - t0 > Number(maxMin) * 60000) { w("max time: monitor stops"); return; }
    await R.sleep(2000);
  }
});
