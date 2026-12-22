// R1 line 28: every session page of the project with Details off: each event row (seq, level,
// audience, text) saved, with the session's shown spend and the ledger's; the sums are made in
// r1-28s-sum.py (the session's own result line, "Session over ... CHF x", is the total, not a line).
"use strict";
const { spawnSync } = require("node:child_process");
const R = require("./r1-common.cjs");
function sql(q, args = []) {
  const r = spawnSync("runuser", ["-u", "frp", "--", "python3", "-I", "-c",
    "import sqlite3,sys,json; c=sqlite3.connect('file:/home/frp/fr-4/data/state.sqlite?mode=ro',uri=True); print(json.dumps(c.execute(sys.argv[1], json.loads(sys.argv[2])).fetchall()))", q, JSON.stringify(args)],
    { encoding: "utf8", cwd: "/tmp", timeout: 30000 });
  return JSON.parse(r.stdout);
}
R.run("r1-28s", async () => {
  const st = R.readState();
  const enc = encodeURIComponent(st.project_id);
  const sl0 = (await R.get(`/sessions?projectId=${enc}`)).json;
  const sessions = Array.isArray(sl0) ? sl0 : (sl0?.sessions ?? sl0?.items ?? []);
  const { page, close } = await R.open();
  const out = [];
  for (const s of sessions) {
    const sid = s.id;
    const [[sc, sn]] = sql("select coalesce(sum(chf_micro),0), count(*) from cost_ledger where session_id=?", [sid]);
    await R.goto(page, `/sessions/${encodeURIComponent(sid)}`);
    await page.locator('[data-testid="session-header"]').waitFor({ timeout: 20000 }).catch(() => {});
    for (let i = 0; i < 20 && !(await page.locator('[data-testid="event-row"]').count()); i++) await R.sleep(500);
    await R.sleep(800);
    const rows = await page.locator('[data-testid="event-row"]').evaluateAll((ls) => ls.map((l) => ({ seq: Number(l.getAttribute("data-seq")), level: l.getAttribute("data-level"), audience: l.getAttribute("data-audience"), text: l.innerText.replace(/\s+/g, " ").trim() })));
    const main = await R.mainText(page, 1200);
    const spent = /Spent of this session's budget CHF (\d+\.\d\d)/.exec(main)?.[1] ?? null;
    const det = await page.locator('[data-testid="details-toggle"]').evaluate((b) => b.getAttribute("aria-pressed") ?? b.getAttribute("aria-checked") ?? b.textContent).catch(() => null);
    out.push({ id: sid, status: s.status, ledgerChfMicro: sc, ledgerRows: sn, spentShown: spent, details: det, summary: main.slice(0, 600), rows });
    R.log(`SESSION ${sid} ${s.status}: ${rows.length} rows, shown ${spent}, ledger micro ${sc}`);
  }
  R.saveJson("l28-sessions-details-off", out);
  await R.both(page, "l28-07-last-session");
  await close();
});
