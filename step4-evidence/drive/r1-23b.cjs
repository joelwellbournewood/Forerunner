// R1 line 23, attempt 2 (after attempt 1 stopped at the shell's Quit confirm): Before: the Tasks rows
// and two drawers (hosting, rules); Start from the Overview with line 4's note; wait until the critic
// starts reviewing the volunteers page (a list: line 4's note applies); the Tasks rows at that
// moment; then r1-quit.sh (tray -> Quit Forerunner -> 'Quit and stop').
"use strict";
const { spawnSync } = require("node:child_process");
const R = require("./r1-common.cjs");
const NOTE = "Every list on a page ends with the line 'Take one, leave one.'";
async function drawerText(page, enc, taskId, label) {
  await R.goto(page, `/projects/${enc}/tasks`);
  const row = page.locator(`[data-testid="task-row"][data-task-id="${taskId}"]`);
  await row.waitFor({ timeout: 15000 });
  await R.sleep(1000);
  const rowText = R.clean(await row.innerText());
  await row.locator('[data-testid="task-title"]').click();
  const drawer = page.locator('[data-testid="task-drawer"]');
  await drawer.waitFor({ timeout: 15000 });
  await drawer.locator('[data-testid="task-drawer-body"]').waitFor({ timeout: 30000 }).catch(() => {});
  await R.sleep(1500);
  const txt = R.clean(await drawer.innerText());
  await R.both(page, label);
  await page.keyboard.press("Escape");
  await R.sleep(500);
  return { rowText, drawer: txt };
}
R.run("r1-23b", async () => {
  const st = R.readState();
  const id = st.project_id;
  const enc = encodeURIComponent(id);
  const T4 = st.partD_tasks["l23-t4"].id;
  R.precheck(process.env.EST || "0.2");
  const { page, close } = await R.open();
  const dA = await drawerText(page, enc, "01a29b72-2c59-77a3-b5cf-f245d3b60a2d", "l23b-00-drawer-hosting-before");
  const dB = await drawerText(page, enc, st.partD_tasks["l21-t1"].id, "l23b-00-drawer-rules-before");
  R.saveJson("l23b-before-drawers", { hosting: dA, rules: dB, at: new Date().toISOString() });
  await R.goto(page, `/projects/${enc}`);
  await R.sleep(2500);
  await R.click(page, "start-session", { expect: { visible: "start-session-dialog" } });
  await R.sleep(1500);
  const dlg = R.tid(page, "start-session-dialog");
  R.log(`START DIALOG: ${R.clean(await dlg.innerText()).slice(0, 2000)}`);
  await dlg.locator('input[name="note"]').fill(NOTE);
  const l0 = R.ledgerShow();
  const t0 = Date.now();
  await R.click(page, "confirm-start-session", { expect: { visible: "start-session-notice" }, settle: 20000 });
  R.log(`START NOTICE: ${await R.text(page, "start-session-notice")}`);
  let sid = null;
  const open = R.tid(page, "start-session-open");
  if (await open.count()) sid = decodeURIComponent(/\/sessions\/([^/?#]+)/.exec((await open.getAttribute("href")) ?? "")?.[1] ?? "");
  await dlg.locator("button", { hasText: /^Close$/ }).last().click({ timeout: 3000 }).catch(async () => page.keyboard.press("Escape"));
  R.log(`SESSION ${sid}`);
  R.recordId("session", sid, "R1 part D l23b (quit during the volunteers review)");
  let s2 = { ...(R.readState().partD_sessions ?? {}) };
  s2.l23b = { id: sid, started_utc: new Date(t0).toISOString(), note: NOTE, base_usd: l0.usd };
  R.writeState({ partD_sessions: s2, running: [`session ${sid}`] });
  await R.goto(page, `/projects/${enc}/tasks`);
  let seen = 0;
  let hit = null;
  for (;;) {
    const ev = (await R.get(`/sessions/${encodeURIComponent(sid)}/events?afterSeq=0`)).json;
    const el = Array.isArray(ev) ? ev : (ev?.events ?? []);
    for (const e of el.slice(seen)) R.log(`EV ${e.seq} ${e.at} ${e.type} ${R.clean(e.text).slice(0, 300)}`);
    seen = el.length;
    hit = el.find((e) => e.type === "critic.review_started" && e.payload?.taskId === T4);
    if (hit) break;
    const ss = (await R.get(`/sessions/${encodeURIComponent(sid)}`)).json;
    if (/completed|ended|stopped|failed|killed|interrupted/.test(String((ss?.session ?? ss)?.status))) throw new Error("session ended before the volunteers review");
    if (Date.now() - t0 > 900000) throw new Error("no review within 15 min");
    await R.sleep(300);
  }
  R.log(`MOMENT: review_started at ${hit.at} (seen ${new Date().toISOString()})`);
  const rows = await page.locator('[data-testid="task-row"]').evaluateAll((rs) => rs.map((r) => ({ id: r.getAttribute("data-task-id"), text: r.innerText.replace(/\s+/g, " ").trim() }))).catch(() => []);
  R.saveJson("l23b-moment-rows", rows);
  await R.shot(page, "l23b-01-tasks-at-quit").catch(() => {});
  R.log(`QUIT starts ${new Date().toISOString()} (${Date.now() - Date.parse(hit.at)} ms after review_started)`);
  const r = spawnSync("bash", ["/tmp/frbench/step4/drive/r1-quit.sh", "l23b-quit"], { encoding: "utf8", timeout: 300000 });
  R.log(`r1-quit.sh exit ${r.status}: ${R.clean(r.stdout + r.stderr).replace(/\d\d:\d\d:\d\d\.\d{3} window [^']*'[^']*' [0-9,]+ [0-9x]+ ?/g, "").slice(0, 5000)}`);
  // the rows were read by the page before the quit as well
  const ld = R.ledgerShow();
  s2 = { ...(R.readState().partD_sessions ?? {}) };
  s2.l23b = { ...s2.l23b, review_started: hit.at, quit_exit: r.status, usd_after_quit: ld.usd };
  R.writeState({ partD_sessions: s2, running: [] });
  await close().catch(() => {});
});
