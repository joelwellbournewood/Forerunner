// R1 line 28 (free, reading only; the one press is Inbox 'Mark all read (N)'): Costs, Home, Overview,
// Tasks (rows and drawers), every session page of the project with Details off, Reviews -> Session
// checks, Memory, Inbox; every CHF figure is compared with fr-4's cost_ledger (read-only, as frp).
"use strict";
const fs = require("node:fs");
const { spawnSync } = require("node:child_process");
const R = require("./r1-common.cjs");
const RATE = 0.8;
function sql(q, args = []) {
  const r = spawnSync("runuser", ["-u", "frp", "--", "python3", "-I", "-c",
    "import sqlite3,sys,json; c=sqlite3.connect('file:/home/frp/fr-4/data/state.sqlite?mode=ro',uri=True); print(json.dumps(c.execute(sys.argv[1], json.loads(sys.argv[2])).fetchall()))", q, JSON.stringify(args)],
    { encoding: "utf8", cwd: "/tmp", timeout: 30000 });
  if (r.status !== 0) throw new Error(`sql: ${r.stderr}`);
  return JSON.parse(r.stdout);
}
const down = (micro) => Math.floor(micro / 10000) / 100; // CHF micro -> CHF rounded down to the centime
const chfIn = (s) => [...String(s).matchAll(/(less than )?CHF (\d+\.\d\d)/g)].map((m) => ({ lt: !!m[1], v: Number(m[2]) }));
R.run("r1-28a", async () => {
  const st = R.readState();
  const P = st.project_id;
  const enc = encodeURIComponent(P);
  const out = { at: new Date().toISOString() };
  const [[usdAll, chfAll, rows]] = sql("select sum(usd_micro), sum(chf_micro), count(*) from cost_ledger");
  out.ledger = { usdAll, chfAll, rows, chfAllDown: down(chfAll), usdTimesRate: Math.floor(usdAll * RATE / 10000) / 100 };
  R.log(`LEDGER fr-4: USD ${(usdAll / 1e6).toFixed(6)}, CHF ${(chfAll / 1e6).toFixed(6)} (down ${down(chfAll)}; USD x 0.8 = ${(usdAll * RATE / 1e6).toFixed(6)}), ${rows} rows`);
  const costs = await R.getSave("l28-costs", "/costs");
  const costsP = await R.getSave("l28-costs-project", `/costs?projectId=${enc}`);
  R.log(`GET /costs totals ${JSON.stringify(costs.json?.totals)} from ${costs.json?.from} to ${costs.json?.to}`);
  R.log(`GET /costs?projectId totals ${JSON.stringify(costsP.json?.totals)} from ${costsP.json?.from} to ${costsP.json?.to}`);
  for (const k of ["byCredential", "byModel", "bySpecialist", "byTask", "byProject"]) {
    const l = costsP.json?.[k] ?? [];
    const sum = l.reduce((a, x) => a + (x.cost?.chfMicro ?? 0), 0);
    R.log(`breakdown ${k}: ${l.length} lines, sum CHF micro ${sum} vs total ${costsP.json?.totals?.chfMicro}${sum === costsP.json?.totals?.chfMicro ? " (equal)" : " (DIFFERS)"}`);
  }
  const { page, close } = await R.open();
  // Costs tab
  await R.goto(page, `/projects/${enc}/costs`);
  await R.tid(page, "cost-total").waitFor({ timeout: 20000 }).catch(() => {});
  await R.sleep(2500);
  out.costsPage = { total: R.clean(await R.tid(page, "cost-total").innerText().catch(() => "")), period: R.clean(await R.tid(page, "cost-period").innerText().catch(() => "")) };
  for (const t of ["cost-by-task", "cost-by-specialist", "cost-by-model", "cost-by-credential", "cost-per-accepted", "cost-savings"]) out.costsPage[t] = R.clean(await R.tid(page, t).innerText().catch(() => ""));
  R.log(`COSTS PAGE total: ${out.costsPage.total} | period: ${out.costsPage.period}`);
  for (const t of ["cost-by-task", "cost-by-specialist", "cost-by-model", "cost-by-credential"]) R.log(`COSTS ${t}: ${out.costsPage[t].slice(0, 1800)}`);
  await R.both(page, "l28-01-costs");
  await page.mouse.wheel(0, 900); await R.sleep(500); await R.both(page, "l28-01-costs-2");
  // Home
  await R.goto(page, "/");
  await R.sleep(3000);
  out.home = await R.mainText(page, 4000);
  R.log(`HOME: ${out.home}`);
  await R.both(page, "l28-02-home");
  // Overview
  await R.goto(page, `/projects/${enc}`);
  await R.sleep(3000);
  out.overview = await R.mainText(page, 6000);
  R.log(`OVERVIEW: ${out.overview}`);
  await R.both(page, "l28-03-overview");
  // Tasks: rows, API figures, drawers
  const tasks = await R.tasks(P);
  await R.goto(page, `/projects/${enc}/tasks`);
  await page.locator('[data-testid="task-row"]').first().waitFor({ timeout: 20000 });
  await R.sleep(2000);
  await R.both(page, "l28-04-tasks");
  out.tasks = [];
  for (const t of tasks) {
    const [[tc]] = sql("select coalesce(sum(l.chf_micro),0) from cost_ledger l left join run r on r.id = substr(l.run_id,1,36) where l.task_id=? or (l.task_id is null and r.task_id=?)", [t.id, t.id]);
    const row = page.locator(`[data-testid="task-row"][data-task-id="${t.id}"]`);
    const rowText = (await row.count()) ? R.clean(await row.innerText()) : "(no row)";
    let drawer = "";
    if (await row.count()) {
      await row.locator('[data-testid="task-title"]').click();
      const d = page.locator('[data-testid="task-drawer"]');
      await d.waitFor({ timeout: 10000 }).catch(() => {});
      await R.sleep(900);
      drawer = R.clean(await d.innerText().catch(() => ""));
      await page.keyboard.press("Escape");
      await R.sleep(300);
    }
    const spentApi = t.spent?.chfMicro ?? null;
    const rowChf = chfIn(rowText.replace(/each run stops at CHF \d+\.\d\d/g, "")).map((x) => x.v);
    const drawerSpent = /spent CHF (\d+\.\d\d)/.exec(drawer)?.[1] ?? null;
    const e = { id: t.id, title: t.title, status: t.status, ledgerChfMicro: tc, ledgerDown: down(tc), apiSpentMicro: spentApi, apiDown: spentApi === null ? null : down(spentApi), rowChf, drawerSpent: drawerSpent && Number(drawerSpent) };
    const costLine = (costsP.json?.byTask ?? []).find((x) => x.key === t.id);
    e.costsByTask = costLine ? down(costLine.cost?.chfMicro ?? 0) : null;
    out.tasks.push(e);
    R.log(`TASK "${t.title.slice(0, 50)}" ${t.status}: ledger ${e.ledgerDown} | api ${e.apiDown} | row ${JSON.stringify(rowChf)} | drawer ${e.drawerSpent} | costs-by-task ${e.costsByTask}`);
  }
  // Sessions, Details off
  const sl0 = (await R.get(`/sessions?projectId=${enc}`)).json;
  const sessions = (Array.isArray(sl0) ? sl0 : (sl0?.sessions ?? sl0?.items ?? [])).filter((s) => !/intake/i.test(String(s.kind ?? "")));
  out.sessions = [];
  for (const s of sessions) {
    const sid = s.id;
    const [[sc, sn]] = sql("select coalesce(sum(chf_micro),0), count(*) from cost_ledger where session_id=?", [sid]);
    await R.goto(page, `/sessions/${encodeURIComponent(sid)}`);
    await page.locator('[data-testid="session-header"]').waitFor({ timeout: 15000 }).catch(() => {});
    await R.sleep(1800);
    const det = page.locator('[data-testid="details-toggle"]');
    const detState = (await det.count()) ? await det.getAttribute("aria-pressed").catch(() => null) : null;
    const lines = await page.locator('[data-testid="event-row"]').allInnerTexts().catch(() => []);
    const header = R.clean(await page.locator('[data-testid="session-header"]').innerText().catch(() => ""));
    const spentShown = /Spent of this session's budget CHF (\d+\.\d\d)/.exec(await R.mainText(page, 800))?.[1];
    let sum = 0, n = 0, lt = 0;
    for (const l of lines) {
      const m = chfIn(R.clean(l).replace(/budget of CHF \d+\.\d\d/g, "").replace(/\(about CHF \d+\.\d\d\)/g, ""));
      const last = m[m.length - 1];
      if (!last) continue;
      n++; if (last.lt) lt++; else sum += last.v;
    }
    const e = { id: sid, status: s.status, started: s.startedAt ?? s.created_at, ledgerChfMicro: sc, ledgerRows: sn, ledgerDown: down(sc), spentShown: spentShown ? Number(spentShown) : null, lineSum: Math.round(sum * 100) / 100, linesWithMoney: n, lessThan: lt, detailsToggle: detState };
    e.ok = e.spentShown === null ? null : Math.abs(e.lineSum - e.spentShown) <= 0.01 * Math.max(1, n) + 0.01 * lt;
    out.sessions.push(e);
    R.log(`SESSION ${sid} ${s.status}: shown ${e.spentShown} | ledger ${e.ledgerDown} (${sn} rows) | person lines ${n} sum ${e.lineSum} (+${lt} 'less than') | ${e.ok === null ? "?" : e.ok ? "adds up" : "DOES NOT ADD UP"} | details ${detState}`);
  }
  // Reviews -> Session checks
  await R.goto(page, `/projects/${enc}/reviews`);
  await R.sleep(3000);
  const sc = R.tid(page, "session-checks");
  if (await sc.count()) { await sc.scrollIntoViewIfNeeded(); const tg = sc.locator("summary, button").first(); if (await tg.count()) await tg.click().catch(() => {}); await R.sleep(800); }
  out.sessionChecks = R.clean(await sc.innerText().catch(() => "(no session-checks)"));
  R.log(`SESSION CHECKS: ${out.sessionChecks.slice(0, 3500)}`);
  out.reviewsTop = await R.mainText(page, 1500);
  await R.both(page, "l28-05-reviews");
  // Memory (R1-19)
  await R.goto(page, "/memory");
  await R.sleep(3000);
  out.memory = await R.mainText(page, 6000);
  R.log(`MEMORY: ${out.memory}`);
  await R.both(page, "l28-06-memory");
  R.saveJson("l28-readings", out);
  await close();
});
