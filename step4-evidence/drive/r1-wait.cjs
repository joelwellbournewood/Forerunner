// R1 part B: wait (read-only) until a task reaches a state or the second session ends; prints each change.
// Usage: node r1-wait.cjs task "<title part>" "<state regex>" <timeout_s>   |   node r1-wait.cjs session-end - - <timeout_s>
"use strict";
const R = require("./r1-common.cjs");
const [mode, part, stateRe, tmo] = process.argv.slice(2);
R.run("r1-wait", async () => {
  const st = R.readState();
  const enc = encodeURIComponent(st.project_id);
  const sid = st.session2?.id;
  const t0 = Date.now();
  let last = "";
  for (;;) {
    const ts = await R.tasks(st.project_id).catch(() => []);
    const s = (await R.get(`/sessions/${encodeURIComponent(sid)}`)).json;
    const ss = s?.session ?? s;
    const ev = (await R.get(`/sessions/${encodeURIComponent(sid)}/events?afterSeq=0`)).json;
    const el = Array.isArray(ev) ? ev : (ev?.events ?? []);
    const lastEv = el.at(-1);
    const now = `session ${ss?.status ?? ss?.state} | ${ts.map((t) => `${t.title.slice(0, 28)}: ${t.state}`).join("; ")}`;
    if (now !== last) { R.log(`+${((Date.now() - t0) / 1000).toFixed(0)} s ${now} | last event ${lastEv?.seq} ${R.clean(lastEv?.text ?? "").slice(0, 160)}`); last = now; }
    if (mode === "task") {
      const t = ts.find((x) => x.title.includes(part));
      if (t && new RegExp(stateRe).test(t.state)) { R.log(`REACHED: ${t.title} ${t.state}`); return; }
    }
    if (/completed|ended|stopped|failed/.test(String(ss?.status ?? ss?.state))) { R.log(`SESSION ENDED: ${ss?.status ?? ss?.state}`); return; }
    if (Date.now() - t0 > Number(tmo) * 1000) { R.log("TIMEOUT"); return; }
    await R.sleep(2000);
  }
});
