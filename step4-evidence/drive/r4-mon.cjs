// R4 (copied from r3b-mon.cjs, itself copied from r2-mon.cjs): read-only API monitor (no page, no model call) for a running session. Every 2 s it reads the
// project's tasks (status and display label), the session, its events (every new line with its
// audience, type and cost) and the profile's cost_ledger row count/total; it logs every change to
// logs/r4/mon-<label>.log and the latest snapshot to logs/r4/mon-<label>.json. When a watched task
// first reads needs_human (or a paused label) it writes the PAUSE time and the ledger then; every
// later ledger row is logged as AFTER-PAUSE. Ends 60 s after the session ends, or after max_min.
// Usage: S4_PROFILE=... S4_RUN=r4 S4_PKEY=<key> node r4-mon.cjs <label> <session_id> <task_id|-> <max_min>
"use strict";
const fs = require("node:fs");
const R = require("./r4-common.cjs");
const [label, sid, tid, maxMin] = process.argv.slice(2);
if (!/^[A-Za-z0-9._-]{1,40}$/.test(label || "") || !/^[0-9a-f-]{36}$/.test(sid || "")) throw new Error("usage: r2-mon.cjs <label> <session_id> <task_id|-> <max_min>");
const LOG = `/tmp/frbench/step4/logs/r4/mon-${label}.log`;
const SNAP = `/tmp/frbench/step4/logs/r4/mon-${label}.json`;
const w = (s) => fs.appendFileSync(LOG, `${new Date().toISOString()} ${R.scrub(s)}\n`);
function ledgerNow() {
  const t = R.ledgerRows("2026-12-22T00:00:00Z").trim().split("\n");
  const head = t[0].split("\t");
  const rows = t.slice(1).filter(Boolean).map((l) => Object.fromEntries(l.split("\t").map((v, i) => [head[i], v])));
  return rows;
}
R.run(`r4-mon-${label}`, async () => {
  const id = R.projectOf();
  const t0 = Date.now();
  let lastTasks = "";
  let lastSess = "";
  let seq = 0;
  let endedAt = null;
  let pause = null;
  let known = new Set(ledgerNow().map((r) => `${r.occurred_at}|${r.usd_micro}|${r.run_id}|${r.model}`));
  w(`monitor start: session ${sid}, task ${tid}, project ${id}, max ${maxMin} min, pid ${process.pid}; ledger rows today ${known.size}`);
  for (;;) {
    try {
      const ts = await R.tasks(id);
      const tline = ts.filter((t) => !/done|cancelled|failed/.test(t.status) || t.id === tid).map((t) => `${t.title.slice(0, 40)}=${t.status}${t.display?.label ? `(${t.display.label})` : ""}${t.display?.detail ? `[${R.clean(t.display.detail).slice(0, 120)}]` : ""} ${t.spent ? JSON.stringify(t.spent) : ""}`).join(" | ");
      if (tline !== lastTasks) { w(`TASKS ${tline}`); lastTasks = tline; }
      const s = (await R.get(`/sessions/${encodeURIComponent(sid)}`)).json;
      const ss = s?.session ?? s;
      const sl = `${ss?.status ?? ss?.state} ${ss?.result ? R.clean(JSON.stringify(ss.result)).slice(0, 300) : ""}`;
      if (sl !== lastSess) { w(`SESSION ${sl}`); lastSess = sl; }
      const ev = (await R.get(`/sessions/${encodeURIComponent(sid)}/events?afterSeq=${seq}`)).json;
      const el = Array.isArray(ev) ? ev : (ev?.events ?? []);
      for (const e of el) {
        if ((e.seq ?? 0) <= seq) continue;
        seq = e.seq;
        w(`EV ${e.seq} ${e.at ?? ""} [${e.audience ?? ""}/${e.level ?? ""}] ${e.type ?? ""} cost ${e.cost?.chfMicro ?? ""}: ${R.clean(e.text ?? "").slice(0, 900)}`);
      }
      const rows = ledgerNow();
      for (const r of rows) {
        const k = `${r.occurred_at}|${r.usd_micro}|${r.run_id}|${r.model}`;
        if (known.has(k)) continue;
        known.add(k);
        w(`${pause ? "AFTER-PAUSE " : ""}LEDGER ROW ${r.occurred_at} created ${r.created_at} ${r.specialist} ${r.model} in ${r.tokens_in} out ${r.tokens_out} cr ${r.cache_read_tokens} cw ${r.cache_write_tokens} usd ${(Number(r.usd_micro) / 1e6).toFixed(6)} task ${r.task_id} run ${r.run_id}`);
      }
      const watched = tid !== "-" ? ts.find((t) => t.id === tid) : null;
      if (!pause && watched && (watched.status === "needs_human" || /[Pp]aused/.test(watched.display?.label ?? ""))) {
        pause = { at: new Date().toISOString(), status: watched.status, label: watched.display?.label, ledger_rows: known.size };
        w(`PAUSE DETECTED ${JSON.stringify(pause)}`);
      }
      fs.writeFileSync(SNAP, `${R.scrub(JSON.stringify({ at: new Date().toISOString(), session: sl, seq, pause, tasks: ts.filter((t) => t.id === tid || !/done|cancelled|failed/.test(t.status)).map((t) => ({ id: t.id, title: t.title, status: t.status, label: t.display?.label })) }, null, 1))}\n`);
      if (!endedAt && /completed|ended|stopped|failed|interrupted/.test(sl)) endedAt = Date.now();
    } catch (e) {
      w(`read error: ${e.message}`);
    }
    if (endedAt && Date.now() - endedAt > 60000) { w("session ended 60 s ago: monitor stops"); return; }
    if (Date.now() - t0 > Number(maxMin) * 60000) { w("max time: monitor stops"); return; }
    await R.sleep(2000);
  }
});
