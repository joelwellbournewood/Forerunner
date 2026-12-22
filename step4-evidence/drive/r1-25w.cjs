// r1-25w.cjs: r1-24c.cjs with SKEY (session key in partD_sessions) and TKEY (task key) from the environment.
// R1 line 24 (after the crash): the plan's 'Continue' on the interrupted session is not on the page
// (the app's way: the page says the task "is ready again"; Start runs it). Usage:
//   node r1-24c.cjs start            Overview -> Start session (no typing) -> record partD_sessions.l24c
//   node r1-24c.cjs started <s>      wait until the contact task's task.started (timeout s)
//   node r1-24c.cjs end <s>          wait until the session ends; log its events and the session page
"use strict";
const R = require("./r1-common.cjs");
const [mode, tmo] = process.argv.slice(2);
async function events(sid) {
  const ev = (await R.get(`/sessions/${encodeURIComponent(sid)}/events?afterSeq=0`)).json;
  return Array.isArray(ev) ? ev : (ev?.events ?? []);
}
R.run(`r1-24c-${mode}`, async () => {
  const st = R.readState();
  const enc = encodeURIComponent(st.project_id);
  const T5 = st.partD_tasks[process.env.TKEY || "l24-t5"].id;
  if (mode === "start") {
    const { page, close } = await R.open();
    await R.goto(page, `/sessions/${encodeURIComponent(st.partD_sessions.l23c.id)}`);
    await R.sleep(2500);
    const btns = await page.locator("main button, main a").evaluateAll((bs) => bs.map((b) => b.innerText.trim()).filter(Boolean));
    R.log(`INTERRUPTED SESSION page buttons and links: ${JSON.stringify(btns)}`);
    R.log(`has Continue: ${btns.some((b) => /^Continue/.test(b))}; session-wait block: ${await R.tid(page, "session-wait").count()}`);
    await R.both(page, "l24c-01-interrupted-session");
    await R.goto(page, `/projects/${enc}`);
    await R.sleep(2000);
    R.precheck(process.env.EST || "0.1");
    await R.click(page, "start-session", { expect: { visible: "start-session-dialog" } });
    await R.sleep(1500);
    const dlg = R.tid(page, "start-session-dialog");
    R.log(`START DIALOG: ${R.clean(await dlg.innerText()).slice(0, 1500)}`);
    await R.both(page, "l24c-02-start-dialog");
    const l0 = R.ledgerShow();
    const t0 = Date.now();
    await R.click(page, "confirm-start-session", { expect: { visible: "start-session-notice" }, settle: 20000 });
    R.log(`START NOTICE: ${await R.text(page, "start-session-notice")}`);
    let sid = null;
    const open = R.tid(page, "start-session-open");
    if (await open.count()) sid = decodeURIComponent(/\/sessions\/([^/?#]+)/.exec((await open.getAttribute("href")) ?? "")?.[1] ?? "");
    await dlg.locator("button", { hasText: /^Close$/ }).last().click({ timeout: 3000 }).catch(async () => page.keyboard.press("Escape"));
    R.log(`SESSION ${sid}`);
    R.recordId("session", sid, "R1 part D l24c (Start after the crash, no note)");
    const s2 = { ...(R.readState().partD_sessions ?? {}) };
    s2.l24c = { id: sid, started_utc: new Date(t0).toISOString(), note: null, base_usd: l0.usd };
    R.writeState({ partD_sessions: s2, running: [`session ${sid}`] });
    await close();
    return;
  }
  const sid = st.partD_sessions[process.env.SKEY || "l24c"].id;
  const t0 = Date.now();
  let lastSeq = 0;
  for (;;) {
    const el = await events(sid);
    for (const e of el.filter((x) => x.seq > lastSeq)) R.log(`EV ${e.seq} ${e.at} ${e.type} ${R.clean(e.text).slice(0, 260)}`);
    lastSeq = Math.max(lastSeq, ...el.map((e) => e.seq));
    if (mode === "started" && el.some((e) => e.type === "task.started" && e.payload?.taskId === T5)) break;
    if (el.some((e) => /^session\.(ended|stopped)$/.test(e.type))) break;
    if (Date.now() - t0 > Number(tmo) * 1000) throw new Error(`timeout ${tmo} s`);
    await R.sleep(1000);
  }
  if (mode === "end") {
    R.saveJson(`${process.env.SKEY || "l24c"}-session-events`, await events(sid));
    R.saveJson(`${process.env.SKEY || "l24c"}-task`, (await R.get(`/tasks/${T5}`)).json);
    const { page, close } = await R.open();
    await R.goto(page, `/sessions/${encodeURIComponent(sid)}`);
    await R.sleep(2500);
    R.log(`SESSION page (Details off): ${await R.mainText(page, 2500)}`);
    await R.both(page, `${process.env.SKEY || "l24c"}-03-session-end`);
    await close();
  }
});
