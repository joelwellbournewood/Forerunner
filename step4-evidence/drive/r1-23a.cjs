// R1 line 23: wait in the palette-started session until the critic starts reviewing a page with a
// list (the faq or donate task); then the Tasks rows (Chromium + real window) and at once
// r1-quit.sh (tray -> Quit Forerunner). If no review comes before the session ends, says so.
"use strict";
const { spawnSync } = require("node:child_process");
const R = require("./r1-common.cjs");
R.run("r1-23a", async () => {
  const st = R.readState();
  const enc = encodeURIComponent(st.project_id);
  const sid = st.partD_sessions?.l22c?.id;
  if (!sid) throw new Error("no l22c session");
  const ids = [st.partD_tasks["l22-t2"].id, st.partD_tasks["l22-t3"].id];
  const { page, close } = await R.open();
  await R.goto(page, `/projects/${enc}/tasks`);
  let seen = 0;
  let hit = null;
  const t0 = Date.now();
  for (;;) {
    const ev = (await R.get(`/sessions/${encodeURIComponent(sid)}/events?afterSeq=0`)).json;
    const el = Array.isArray(ev) ? ev : (ev?.events ?? []);
    for (const e of el.slice(seen)) R.log(`EV ${e.seq} ${e.at} ${e.type} ${R.clean(e.text).slice(0, 300)}`);
    seen = el.length;
    hit = el.find((e) => e.type === "critic.review_started" && ids.includes(e.payload?.taskId));
    if (hit) break;
    const ss = (await R.get(`/sessions/${encodeURIComponent(sid)}`)).json;
    if (/completed|ended|stopped|failed|killed|interrupted/.test(String((ss?.session ?? ss)?.status))) throw new Error("session ended before a review of faq/donate");
    if (Date.now() - t0 > 900000) throw new Error("no review within 15 min");
    await R.sleep(300);
  }
  R.log(`MOMENT: ${hit.type} for ${hit.payload.taskId} at ${hit.at} (seen ${new Date().toISOString()}): ${R.clean(hit.text)}`);
  await page.reload();
  await R.sleep(1200);
  R.log(`TASKS at the moment: ${await R.mainText(page, 3000)}`);
  const rows = await page.locator('[data-testid="task-row"]').evaluateAll((rs) => rs.map((r) => ({ id: r.getAttribute("data-task-id"), text: r.innerText.replace(/\s+/g, " ").trim() })));
  R.saveJson("l23-moment-rows", rows);
  await R.both(page, "l23-01-tasks-at-quit");
  const ld = R.ledgerShow();
  R.log(`QUIT starts at ${new Date().toISOString()} (${Date.now() - Date.parse(hit.at)} ms after review_started)`);
  const s2 = { ...(R.readState().partD_sessions ?? {}) };
  s2.l22c = { ...s2.l22c, quit_review_task: hit.payload.taskId, quit_review_started: hit.at, usd_at_quit: ld.usd };
  R.writeState({ partD_sessions: s2 });
  await close();
  const r = spawnSync("bash", ["/tmp/frbench/step4/drive/r1-quit.sh", "l23-quit"], { encoding: "utf8", timeout: 300000 });
  R.log(`r1-quit.sh exit ${r.status}: ${R.clean(r.stdout + r.stderr).slice(0, 6000)}`);
});
