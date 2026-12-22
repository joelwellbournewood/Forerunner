// R1 part C: wait (read-only, no page) until a condition holds; prints each change of task statuses.
// The task field is `status` (part B's r1-wait.cjs read `state`, which the API does not have).
// Usage: node r1-wait3.cjs task "<title part>" "<status regex>" <timeout_s>

//        node r1-wait3.cjs session-end - - <timeout_s>
//        node r1-wait3.cjs any "<title part>|<title part>" "<status regex>" <timeout_s>
//        node r1-wait3.cjs card "<title part>" "<cardKind regex>" <timeout_s>  (the task's display.blocker.cardKind)
"use strict";
const R = require("./r1-common.cjs");
const [mode, part, re, tmo] = process.argv.slice(2);
R.run("r1-wait3", async () => {
  const st = R.readState();
  const sid = st.session5?.id ?? st.session4?.id ?? st.session3?.id;
  const t0 = Date.now();
  let last = "";
  for (;;) {
    const ts = await R.tasks(st.project_id).catch(() => []);
    const s = sid ? (await R.get(`/sessions/${encodeURIComponent(sid)}`)).json : null;
    const ss = s?.session ?? s;
    const now = `session ${ss?.status ?? ss?.state} | ${ts.map((t) => `${t.title.slice(0, 30)}: ${t.status}`).join("; ")}`;
    if (now !== last) { R.log(`+${((Date.now() - t0) / 1000).toFixed(0)} s ${now}`); last = now; }
    if (mode === "task") {
      const t = ts.find((x) => x.title.includes(part));
      if (t && new RegExp(re).test(t.status)) { R.log(`REACHED: ${t.title} ${t.status} at ${new Date().toISOString()}`); return; }
    }
    if (mode === "any") {
      const hit = ts.find((x) => part.split("|").some((pp) => x.title.includes(pp)) && new RegExp(re).test(x.status));
      if (hit) { R.log(`REACHED (any): ${hit.title} ${hit.status} (${hit.display?.label}) at ${new Date().toISOString()}`); return; }
    }
    if (mode === "card") {
      const t = ts.find((x) => x.title.includes(part));
      const k = t?.display?.blocker?.cardKind;
      if (k && new RegExp(re).test(k)) { R.log(`CARD: ${t.title} ${t.status} cardKind ${k} display ${R.clean(JSON.stringify(t.display)).slice(0, 500)}`); return; }
    }
    if (/completed|ended|stopped|failed|interrupted/.test(String(ss?.status ?? ss?.state))) { R.log(`SESSION ENDED: ${ss?.status ?? ss?.state} at ${new Date().toISOString()}`); return; }
    if (Date.now() - t0 > Number(tmo) * 1000) { R.log("TIMEOUT"); return; }
    await R.sleep(1500);
  }
});
