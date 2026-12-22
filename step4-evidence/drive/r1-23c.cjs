// R1 line 23 (after the restart): the Tasks rows and the two drawers against the record taken before
// Quit; the volunteers task (cut by Quit) row and drawer; the cut session's page; then Start with the
// note 'Use short sentences.' (Overview -> Start dialog). Spawns r1-24k.cjs (line 24's crash, API only)
// detached, which waits for the flag file /tmp/frbench/step4/logs/r1/l24-go.flag.
"use strict";
const fs = require("node:fs");
const { spawn } = require("node:child_process");
const R = require("./r1-common.cjs");
const NOTE = "Use short sentences.";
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
R.run("r1-23c", async () => {
  const st = R.readState();
  const id = st.project_id;
  const enc = encodeURIComponent(id);
  const T4 = st.partD_tasks["l23-t4"].id;
  const T5 = st.partD_tasks["l24-t5"].id;
  const { page, close } = await R.open();
  await R.goto(page, `/projects/${enc}/tasks`);
  await page.locator('[data-testid="task-row"]').first().waitFor({ timeout: 20000 });
  await R.sleep(2000);
  const rows = await page.locator('[data-testid="task-row"]').evaluateAll((rs) => rs.map((r) => ({ id: r.getAttribute("data-task-id"), text: r.innerText.replace(/\s+/g, " ").trim() })));
  R.saveJson("l23c-after-rows", rows);
  await R.both(page, "l23c-01-tasks-after-restart");
  await page.mouse.wheel(0, 900); await R.sleep(600);
  await R.both(page, "l23c-01-tasks-after-restart-2");
  const before = JSON.parse(fs.readFileSync(`${R.API}/l23b-moment-rows.json`, "utf8"));
  for (const b of before) {
    const a = rows.find((x) => x.id === b.id);
    R.log(`ROW ${a && a.text === b.text ? "SAME" : "DIFFERS"} ${b.id}: before "${b.text}"${a && a.text !== b.text ? ` | after "${a.text}"` : ""}`);
  }
  const bd = JSON.parse(fs.readFileSync(`${R.API}/l23b-before-drawers.json`, "utf8"));
  const dA = await drawerText(page, enc, "01a29b72-2c59-77a3-b5cf-f245d3b60a2d", "l23c-02-drawer-hosting-after");
  const dB = await drawerText(page, enc, st.partD_tasks["l21-t1"].id, "l23c-03-drawer-rules-after");
  R.log(`DRAWER hosting ${dA.drawer === bd.hosting.drawer ? "SAME" : "DIFFERS"} (${dA.drawer.length} vs ${bd.hosting.drawer.length} chars)`);
  R.log(`DRAWER rules ${dB.drawer === bd.rules.drawer ? "SAME" : "DIFFERS"} (${dB.drawer.length} vs ${bd.rules.drawer.length} chars)`);
  if (dA.drawer !== bd.hosting.drawer) R.log(`hosting after: ${dA.drawer.slice(0, 2500)}`);
  if (dB.drawer !== bd.rules.drawer) R.log(`rules after: ${dB.drawer.slice(0, 2500)}`);
  R.saveJson("l23c-after-drawers", { hosting: dA, rules: dB });
  const d4 = await drawerText(page, enc, T4, "l23c-04-drawer-volunteers-after");
  R.log(`VOLUNTEERS row after the restart: ${d4.rowText}`);
  R.log(`VOLUNTEERS drawer after the restart: ${d4.drawer.slice(0, 3000)}`);
  R.saveJson("l23c-volunteers-task", (await R.get(`/tasks/${T4}`)).json);
  const sid0 = st.partD_sessions?.l23b?.id;
  await R.goto(page, `/sessions/${encodeURIComponent(sid0)}`);
  await R.sleep(2500);
  R.log(`CUT SESSION page (Details off): ${await R.mainText(page, 3000)}`);
  await R.both(page, "l23c-05-cut-session");
  R.saveJson("l23c-cut-session-events", (await R.get(`/sessions/${encodeURIComponent(sid0)}/events?afterSeq=0`)).json);
  await R.goto(page, `/projects/${enc}`);
  await R.sleep(2500);
  R.log(`OVERVIEW after the restart: ${await R.mainText(page, 2500)}`);
  await R.both(page, "l23c-06-overview");
  R.precheck(process.env.EST || "0.2");
  await R.click(page, "start-session", { expect: { visible: "start-session-dialog" } });
  await R.sleep(1500);
  const dlg = R.tid(page, "start-session-dialog");
  R.log(`START DIALOG: ${R.clean(await dlg.innerText()).slice(0, 2000)}`);
  await dlg.locator('input[name="note"]').fill(NOTE);
  R.log(`NOTE typed: ${NOTE}`);
  await R.both(page, "l23c-07-start-dialog");
  const l0 = R.ledgerShow();
  const t0 = Date.now();
  await R.click(page, "confirm-start-session", { expect: { visible: "start-session-notice" }, settle: 20000 });
  R.log(`START NOTICE: ${await R.text(page, "start-session-notice")}`);
  let sid = null;
  const open = R.tid(page, "start-session-open");
  if (await open.count()) sid = decodeURIComponent(/\/sessions\/([^/?#]+)/.exec((await open.getAttribute("href")) ?? "")?.[1] ?? "");
  await dlg.locator("button", { hasText: /^Close$/ }).last().click({ timeout: 3000 }).catch(async () => page.keyboard.press("Escape"));
  R.log(`SESSION ${sid}`);
  R.recordId("session", sid, "R1 part D l23c (after the restart, note 'Use short sentences.')");
  const s2 = { ...(R.readState().partD_sessions ?? {}) };
  s2.l23c = { id: sid, started_utc: new Date(t0).toISOString(), note: NOTE, base_usd: l0.usd };
  R.writeState({ partD_sessions: s2, running: [`session ${sid}`] });
  const out = fs.openSync(`/tmp/frbench/step4/logs/r1/l24k-${Date.now()}.out`, "a");
  const ch = spawn(process.execPath, ["/tmp/frbench/step4/drive/r1-24k.cjs"], { detached: true, stdio: ["ignore", out, out], env: { ...process.env } });
  ch.unref();
  R.log(`spawned r1-24k.cjs pid ${ch.pid}`);
  fs.appendFileSync("/tmp/frbench/step4/logs/r1-pids.txt", `r1-24k ${ch.pid} ${new Date().toISOString()} (line 24 crash driver, waits for l24-go.flag)\n`);
  await close();
});
