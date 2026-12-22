// R2-07 (no model call): the money figures one profile shows, against its ledger. Reads the
// profile's cost_ledger (r2-ledger.sh, read only), GET /costs (all and per project), GET /me (the
// monthly cap), each project's start-check monthLeft, each project's Costs tab ('Total spend', the
// period) and its Start dialog's 'Left this month' (opened and closed with Cancel), each paused
// task's row and drawer figure, the Inbox, and /notifications/recent, and scans every text for
// 'stopped at its budget' and 'the budget is used'. Saves api/r2/r207-<profile>.json.
// Usage: S4_PROFILE=/home/frp/fr-4|fr-4b S4_RUN=r2 node r2-07-read.cjs
"use strict";
const { spawnSync } = require("node:child_process");
const R = require("./r2-common.cjs");
const BAD = [/stopped at its budget/i, /the budget is used/i];
const RATE = 0.8;
function badIn(where, text, hits) {
  for (const b of BAD) {
    const m = String(text ?? "").match(new RegExp(`.{0,80}${b.source}.{0,80}`, "i"));
    if (m) hits.push({ where, phrase: b.source, context: m[0] });
  }
}
function monthLedger(prof) {
  const r = spawnSync("runuser", ["-u", "frp", "--", "env", "-i", "PATH=/usr/bin:/bin", "python3", "-I", "-c",
    `import sqlite3,json\nc=sqlite3.connect('file:/home/frp/${prof}/data/state.sqlite?mode=ro',uri=True)\n` +
    `t=c.execute("select count(*),coalesce(sum(usd_micro),0),coalesce(sum(chf_micro),0),min(occurred_at),max(occurred_at) from cost_ledger").fetchone()\n` +
    `m=c.execute("select count(*),coalesce(sum(usd_micro),0),coalesce(sum(chf_micro),0) from cost_ledger where occurred_at>='2026-12-01'").fetchone()\n` +
    `p=c.execute("select project_id,count(*),sum(usd_micro),sum(chf_micro) from cost_ledger group by project_id").fetchall()\n` +
    `print(json.dumps({'all':t,'month':m,'by_project':p}))`], { encoding: "utf8" });
  if (r.status !== 0) throw new Error(`ledger read failed: ${r.stderr}`);
  return JSON.parse(r.stdout);
}
R.run(`r2-07-read-${R.PROF}`, async () => {
  const out = { profile: R.PROF, at: new Date().toISOString(), hits: [] };
  out.ledger = monthLedger(R.PROF);
  out.ledger_rows_before = out.ledger.all[0];
  R.log(`LEDGER (cost_ledger, ro): all ${JSON.stringify(out.ledger.all)} month ${JSON.stringify(out.ledger.month)} by project ${JSON.stringify(out.ledger.by_project)}`);
  const me = (await R.get("/me")).json;
  out.cap = me?.monthlyCap;
  const costsAll = (await R.get("/costs")).json;
  out.costs_all = { totals: costsAll?.totals, from: costsAll?.from, to: costsAll?.to, byCredential: costsAll?.byCredential };
  R.log(`GET /me monthlyCap ${JSON.stringify(out.cap)}; GET /costs totals ${JSON.stringify(costsAll?.totals)} period ${costsAll?.from} .. ${costsAll?.to}`);
  const pj = (await R.get("/projects")).json;
  const projects = (Array.isArray(pj) ? pj : (pj?.projects ?? [])).map((p) => ({ id: p.id, name: p.name }));
  out.projects = [];
  const { page, close } = await R.open();
  for (const p of projects) {
    const enc = encodeURIComponent(p.id);
    const o = { ...p };
    o.costs_api = (await R.get(`/costs?projectId=${enc}`)).json?.totals;
    o.start_check = (await R.get(`/projects/${enc}/start-check`)).json;
    o.monthLeft = o.start_check?.monthLeft;
    await R.goto(page, `/projects/${enc}/costs`);
    await R.sleep(2500);
    o.costs_tab_total = await R.text(page, "cost-total").catch(() => "(no cost-total)");
    o.costs_tab_period = await R.text(page, "cost-period").catch(() => "");
    o.costs_tab = R.clean(await R.text(page, "costs").catch(() => "")).slice(0, 2500);
    badIn(`${p.name} Costs tab`, o.costs_tab, out.hits);
    await R.both(page, `r207-${R.PROF}-${p.name.replace(/[^A-Za-z0-9-]/g, "_")}-costs`);
    // Start dialog: opened and closed with Cancel (no Start).
    await R.goto(page, `/projects/${enc}`);
    await R.sleep(2000);
    if (await R.vis(page, "start-session").count()) {
      await R.click(page, "start-session", { expect: { visible: "start-session-dialog" } });
      await R.sleep(1800);
      const dlg = R.tid(page, "start-session-dialog");
      o.start_dialog = R.clean(await dlg.innerText()).slice(0, 2000);
      o.left_this_month = (o.start_dialog.match(/Left this month: CHF [0-9.,']+/) ?? [null])[0];
      await R.both(page, `r207-${R.PROF}-${p.name.replace(/[^A-Za-z0-9-]/g, "_")}-start-dialog`);
      await dlg.getByRole("button", { name: "Cancel" }).click().catch(async () => page.keyboard.press("Escape"));
      await R.sleep(800);
    } else o.start_dialog = "(no Start session button)";
    // Paused tasks: row and drawer figures.
    const tl0 = (await R.get(`/projects/${enc}/tasks`)).json;
    const tl = Array.isArray(tl0) ? tl0 : (tl0?.tasks ?? []);
    o.tasks = tl.map((t) => ({ id: t.id, title: t.title, status: t.status, label: t.display?.label, spent: t.spent }));
    o.paused = tl.filter((t) => t.status === "needs_human" && /budget|cap/i.test(`${t.display?.label}`)).map((t) => ({ id: t.id, title: t.title, label: t.display?.label, detail: t.display?.detail, spent: t.spent }));
    await R.goto(page, `/projects/${enc}/tasks`);
    await R.sleep(2000);
    const rows = await page.locator('[data-testid="task-row"]').allInnerTexts().catch(() => []);
    o.rows = rows.map((x) => R.clean(x)).slice(0, 60);
    for (const r of o.rows) badIn(`${p.name} task row`, r, out.hits);
    R.log(`PROJECT ${p.name}: costs API ${JSON.stringify(o.costs_api)} | Costs tab '${o.costs_tab_total}' (${o.costs_tab_period}) | start-check monthLeft ${JSON.stringify(o.monthLeft)} | dialog '${o.left_this_month}' | paused ${JSON.stringify(o.paused)}`);
    out.projects.push(o);
  }
  await R.goto(page, "/inbox");
  await R.sleep(2500);
  out.inbox = R.clean(await page.locator("main").innerText().catch(() => "")).slice(0, 6000);
  badIn("Inbox", out.inbox, out.hits);
  await R.both(page, `r207-${R.PROF}-inbox`);
  await R.goto(page, "/");
  await R.sleep(2000);
  out.home = R.clean(await page.locator("main").innerText().catch(() => "")).slice(0, 3000);
  badIn("Home", out.home, out.hits);
  const n = (await R.get("/notifications/recent?limit=200")).json?.notifications ?? [];
  out.notifications = n.map((x) => ({ at: x.createdAt, kind: x.kind, title: x.title, body: x.body }));
  for (const x of out.notifications) badIn(`notification ${x.at} ${x.kind}`, `${x.title} | ${x.body}`, out.hits);
  await close();
  // The figures, compared.
  const chf = (m) => (m == null ? null : Number(m) / 1e6);
  out.compare = {
    ledger_chf_all: chf(out.ledger.all[2]),
    ledger_usd_all: chf(out.ledger.all[1]),
    ledger_usd_x_rate: Number((chf(out.ledger.all[1]) * RATE).toFixed(6)),
    costs_api_chf: chf(out.costs_all.totals?.chfMicro),
    cap_chf: chf(out.cap?.chfMicro),
    cap_less_month_ledger: Number((chf(out.cap?.chfMicro) - chf(out.ledger.month[2])).toFixed(6)),
    projects: out.projects.map((p) => ({ name: p.name, costs_tab_total: p.costs_tab_total, costs_api_chf: chf(p.costs_api?.chfMicro), ledger_chf: chf((out.ledger.by_project.find((b) => b[0] === p.id) ?? [])[3]), left_this_month: p.left_this_month, monthLeft_api: chf(p.monthLeft?.chfMicro) })),
  };
  R.log(`COMPARE ${JSON.stringify(out.compare)}`);
  R.log(`FORBIDDEN-WORD HITS: ${out.hits.length ? JSON.stringify(out.hits) : "none"}`);
  const l2 = monthLedger(R.PROF);
  out.ledger_rows_after = l2.all[0];
  R.log(`ledger rows ${out.ledger_rows_before} -> ${out.ledger_rows_after}`);
  R.saveJson(`r207-${R.PROF}`, out);
});
