// R1 part D (lines 21, 22): Start a session from the Overview (START=yes, with NOTE typed in the
// Start dialog's 'Note for this session'), or use the running one (START=no); wait until the task
// TASK_LABEL (state partD_tasks) reaches WHEN (review: the critic's review_started event for it;
// run: its task.started event plus RUN_DELAY_S seconds); then press the run bar 'Stop ▾' and KIND:
//   now   -> 'Stop now' -> confirm 'Stop now'      (POST /sessions/:id/stop)
//   after -> 'Stop after this task'                 (POST /sessions/:id/pause)
//   all   -> 'Stop all' -> confirm 'Stop all'       (POST /kill)
// Records: the press time, the stop request's network times, the session events from the press on
// (the daemon's stop line and the run's end), the session's end, the session page with Details off,
// the task row, and the ledger rows of the task by specialist. Usage:
//   EST=<usd> START=yes|no NOTE="..." node r1-stop.cjs <label> <now|after|all> <review|run> <task_label>
"use strict";
const { spawnSync } = require("node:child_process");
const R = require("./r1-common.cjs");
const [label, KIND, WHEN, TL] = process.argv.slice(2);
if (!/^[A-Za-z0-9._-]{1,40}$/.test(label || "") || !["now", "after", "all"].includes(KIND) || !["review", "run"].includes(WHEN)) throw new Error("usage");
const START = process.env.START || "yes";
const NOTE = process.env.NOTE ?? "Every list on a page ends with the line 'Take one, leave one.'";
const EST = process.env.EST || "0.3";
const RUN_DELAY_S = Number(process.env.RUN_DELAY_S || 8);
const WAIT_S = Number(process.env.WAIT_S || 900);
function ledgerByTask(taskId) {
  const r = spawnSync("runuser", ["-u", "frp", "--", "env", "-i", "PATH=/usr/bin:/bin", "python3", "-I", "-c",
    "import sqlite3,sys,json; c=sqlite3.connect('file:/home/frp/fr-4/data/state.sqlite?mode=ro',uri=True); rows=c.execute(\"select l.occurred_at, coalesce(r.specialist,l.specialist,'?'), l.model, l.usd_micro, l.chf_micro, l.tokens_in, l.tokens_out, l.run_id, l.session_id from cost_ledger l left join run r on r.id = substr(l.run_id,1,36) where l.task_id=? or r.task_id=? order by l.occurred_at\", (sys.argv[1], sys.argv[1])).fetchall(); print(json.dumps(rows))", taskId], { encoding: "utf8", cwd: "/tmp", timeout: 20000 });
  try { return JSON.parse(r.stdout); } catch { return { err: R.clean(r.stderr).slice(0, 300) }; }
}
R.run(`r1-stop-${label}`, async () => {
  const st = R.readState();
  const id = st.project_id;
  const enc = encodeURIComponent(id);
  const T = st.partD_tasks?.[TL];
  if (!T) throw new Error(`no task ${TL} in state partD_tasks`);
  R.precheck(EST);
  const { page, close } = await R.open();
  const net = [];
  const stopReq = (rq) => rq.method() === "POST" && /\/(sessions\/[^/]+\/(pause|stop)|kill|resume)$/.test(new URL(rq.url()).pathname);
  page.on("request", (rq) => { if (stopReq(rq)) { const l = `net sent POST ${new URL(rq.url()).pathname} at ${new Date().toISOString()}`; net.push(l); R.log(l); } });
  page.on("requestfinished", async (rq) => {
    if (!stopReq(rq)) return;
    const r = await rq.response().catch(() => null);
    const body = await r?.text().catch(() => "");
    const l = `net done POST ${new URL(rq.url()).pathname} -> ${r?.status()} at ${new Date().toISOString()} body ${R.clean(body).slice(0, 300)}`;
    net.push(l); R.log(l);
  });
  let sid = null;
  let l0 = R.ledgerShow();
  if (START === "yes") {
    const sc = await R.getSave(`${label}-start-check`, `/projects/${enc}/start-check`);
    R.log(`START-CHECK runnable ${JSON.stringify((sc.json?.runnable ?? []).map((x) => x.title ?? x))} later ${JSON.stringify((sc.json?.later ?? []).map((x) => x.title))} sessionBudget ${JSON.stringify(sc.json?.sessionBudget)}`);
    await R.goto(page, `/projects/${enc}`);
    await R.sleep(2500);
    await R.click(page, "start-session", { expect: { visible: "start-session-dialog" } });
    await R.sleep(1500);
    const dlg = R.tid(page, "start-session-dialog");
    R.log(`START DIALOG: ${R.clean(await dlg.innerText()).slice(0, 2500)}`);
    await R.both(page, `${label}-01-start-dialog`);
    if (NOTE) { await dlg.locator('input[name="note"]').fill(NOTE); R.log(`NOTE typed: ${NOTE}`); }
    l0 = R.ledgerShow();
    const t0 = Date.now();
    await R.click(page, "confirm-start-session", { expect: { visible: "start-session-notice" }, settle: 20000 });
    R.log(`START NOTICE (${((Date.now() - t0) / 1000).toFixed(1)} s): ${await R.text(page, "start-session-notice")}`);
    const open = R.tid(page, "start-session-open");
    if (await open.count()) sid = decodeURIComponent(/\/sessions\/([^/?#]+)/.exec((await open.getAttribute("href")) ?? "")?.[1] ?? "");
    await dlg.locator("button", { hasText: /^Close$/ }).last().click({ timeout: 3000 }).catch(async () => page.keyboard.press("Escape"));
    R.log(`start dialog closed ${Date.now() - t0} ms after Start`);
  }
  if (!sid) {
    const s = (await R.get(`/sessions?projectId=${enc}`)).json;
    const sl = Array.isArray(s) ? s : (s?.sessions ?? []);
    sid = sl.find((x) => /running|starting/.test(String(x.status ?? x.state)))?.id;
  }
  if (!sid) throw new Error("no running session");
  R.log(`SESSION ${sid}`);
  R.recordId("session", sid, `R1 part D ${label}`);
  const sessions = { ...(R.readState().partD_sessions ?? {}) };
  sessions[label] = { id: sid, started_by_driver: START === "yes", note: START === "yes" ? NOTE : null, base_usd: l0.usd, at: new Date().toISOString() };
  R.writeState({ partD_sessions: sessions, running: [`session ${sid}`] });
  // wait for the moment
  const tw = Date.now();
  let hit = null;
  let seen = 0;
  for (;;) {
    const ev = (await R.get(`/sessions/${encodeURIComponent(sid)}/events?afterSeq=0`)).json;
    const el = Array.isArray(ev) ? ev : (ev?.events ?? []);
    for (const e of el.slice(seen)) R.log(`EV ${e.seq} ${e.at} ${e.type} ${R.clean(e.text).slice(0, 300)}`);
    seen = el.length;
    if (WHEN === "review") hit = el.find((e) => e.type === "critic.review_started" && (e.payload?.taskId === T.id || e.taskId === T.id));
    else {
      const s0 = el.find((e) => e.type === "task.started" && (e.payload?.taskId === T.id || e.taskId === T.id));
      if (s0 && Date.now() - Date.parse(s0.at) >= RUN_DELAY_S * 1000) hit = s0;
    }
    if (hit) break;
    const ss = (await R.get(`/sessions/${encodeURIComponent(sid)}`)).json;
    if (/completed|ended|stopped|failed|interrupted/.test(String((ss?.session ?? ss)?.status))) throw new Error(`session ended before ${WHEN} of ${TL}`);
    if (Date.now() - tw > WAIT_S * 1000) throw new Error(`${WHEN} of ${TL} not seen within ${WAIT_S} s`);
    await R.sleep(300);
  }
  R.log(`MOMENT: ${hit.type} at ${hit.at} (seen by the driver at ${new Date().toISOString()}): ${R.clean(hit.text)}`);
  // the run bar: Stop ▾
  let pressedAt = null;
  const menu = page.locator('[data-testid="run-stop-menu"]:visible');
  for (let tries = 0; tries < 40 && !pressedAt; tries++) {
    const b = page.locator('[data-testid="run-stop"]:visible:not([disabled])');
    if (!(await b.count())) { await R.sleep(200); continue; }
    try {
      const h = await b.first().elementHandle({ timeout: 500 });
      const box = await h.boundingBox();
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      await menu.waitFor({ timeout: 1500 });
    } catch (e) {
      R.log(`Stop ▾ did not open (${String(e.message ?? e).split("\n")[0]}); again`);
      continue;
    }
    R.log(`RUN BAR: ${R.clean(await page.locator('[data-testid="run-entry"]').first().innerText().catch(() => ""))}`);
    R.log(`MENU: ${R.clean(await menu.innerText())}`);
    await R.both(page, `${label}-02-menu`);
    if (KIND === "after") {
      await menu.locator('[data-testid="run-stop-after"]').click({ timeout: 3000, force: true });
    } else if (KIND === "now") {
      await menu.locator('[data-testid="run-stop-now"]').click({ timeout: 3000, force: true });
      const yes = menu.locator('[data-testid="run-stop-now-confirm"]');
      await yes.waitFor({ timeout: 3000 });
      R.log(`CONFIRM: ${R.clean(await menu.innerText())}`);
      await yes.click({ timeout: 3000, force: true });
    } else {
      await menu.locator('[data-testid="kill-switch"]').click({ timeout: 3000, force: true });
      const yes = menu.locator('[data-testid="kill-confirm-stop"]');
      await yes.waitFor({ timeout: 3000 });
      R.log(`CONFIRM: ${R.clean(await menu.innerText())}`);
      await yes.click({ timeout: 3000 });
    }
    pressedAt = Date.now();
    R.log(`PRESSED ${KIND} at ${new Date(pressedAt).toISOString()} (${pressedAt - Date.parse(hit.at)} ms after the moment's event)`);
  }
  if (!pressedAt) throw new Error("could not press Stop");
  await R.both(page, `${label}-03-pressed`);
  // wait for the session to end (after: up to WAIT_S; now/all: up to 120 s)
  let end = null;
  const e0 = Date.now();
  const lim = KIND === "after" ? WAIT_S * 1000 : 120000;
  while (Date.now() - e0 < lim) {
    const s = (await R.get(`/sessions/${encodeURIComponent(sid)}`)).json;
    const ss = s?.session ?? s;
    if (/completed|ended|stopped|failed|killed|interrupted/.test(String(ss?.status))) { end = ss; break; }
    await R.sleep(300);
  }
  R.log(`SESSION END: ${end ? `${end.status} at ${end.endedAt ?? end.ended_at} stopReason ${end.stopReason ?? end.stop_reason ?? "-"} (${end.endedAt ? Date.parse(end.endedAt) - pressedAt : "?"} ms after the press)` : "not ended"}`);
  await R.sleep(2500);
  const ev = (await R.get(`/sessions/${encodeURIComponent(sid)}/events?afterSeq=0`)).json;
  const el = Array.isArray(ev) ? ev : (ev?.events ?? []);
  R.saveJson(`${label}-events`, ev);
  for (const e of el.filter((x) => Date.parse(x.at) >= pressedAt - 3000)) R.log(`EV-after ${e.seq} ${e.at} (+${Date.parse(e.at) - pressedAt} ms) ${e.type} ${R.clean(e.text).slice(0, 500)}`);
  R.log(`NET: ${JSON.stringify(net)}`);
  await R.goto(page, `/sessions/${encodeURIComponent(sid)}`);
  await R.sleep(2500);
  R.log(`SESSION PAGE (Details off): ${await R.mainText(page, 5000)}`);
  await R.both(page, `${label}-04-session-page`);
  await R.goto(page, `/projects/${enc}/tasks`);
  await R.sleep(2500);
  const row = page.locator(`[data-testid="task-row"][data-task-id="${T.id}"]`);
  R.log(`ROW ${TL}: ${R.clean(await row.innerText().catch(() => "?"))}`);
  R.log(`TASKS: ${await R.mainText(page, 3000)}`);
  await R.both(page, `${label}-05-tasks`);
  const h = (await R.get("/health")).json ?? {};
  R.log(`HEALTH killActive ${h.killActive}`);
  R.saveJson(`${label}-task`, (await R.get(`/tasks/${T.id}`)).json);
  R.log(`LEDGER ROWS of ${TL}: ${JSON.stringify(ledgerByTask(T.id))}`);
  const s2 = { ...(R.readState().partD_sessions ?? {}) };
  s2[label] = { ...s2[label], hit: { type: hit.type, at: hit.at }, pressed_utc: new Date(pressedAt).toISOString(), kind: KIND, end_status: end?.status ?? null, ended_utc: end?.endedAt ?? null, stopReason: end?.stopReason ?? null };
  R.writeState({ partD_sessions: s2, running: end ? [] : [`session ${sid}`] });
  await close();
});
