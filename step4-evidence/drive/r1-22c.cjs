// R1 line 22 (end) and line 23 (before): after Stop all: the kill banner; Start (refused?);
// 'Allow sessions again'; the "Before" record of line 23 (Tasks rows, two task drawers: the hosting
// task and the rules task, both 'Accepted, with N points'); then Ctrl+K, type 'start', the palette's
// "Start session: Book swap shelf" -> the Start dialog with line 4's note -> Start. Leaves the
// session running (line 23 quits during its review).
"use strict";
const R = require("./r1-common.cjs");
const NOTE = "Every list on a page ends with the line 'Take one, leave one.'";
const EST = process.env.EST || "0.3";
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
R.run("r1-22c", async () => {
  const st = R.readState();
  const id = st.project_id;
  const enc = encodeURIComponent(id);
  const { page, close } = await R.open();
  await R.goto(page, `/projects/${enc}`);
  await R.sleep(2500);
  const h0 = (await R.get("/health")).json ?? {};
  R.log(`HEALTH killActive ${h0.killActive}`);
  R.log(`HEADER: ${R.clean(await page.locator('[data-testid="header"]').innerText().catch(() => ""))}`);
  R.log(`BANNER: ${R.clean(await page.locator('[data-testid="kill-banner"]:visible').innerText().catch(() => "(none)"))}`);
  await R.both(page, "l22c-01-banner");
  // Start while sessions are stopped
  const sb = page.locator('[data-testid="start-session"]:visible').first();
  R.log(`Start button: count ${await sb.count()}, disabled ${await sb.isDisabled().catch(() => "?")}, title "${await sb.getAttribute("title").catch(() => "")}"`);
  let refused = "";
  if (await sb.count()) {
    await sb.click({ timeout: 5000 }).catch((e) => R.log(`Start click: ${e.message.split("\n")[0]}`));
    await R.sleep(1500);
    const dlg = R.tid(page, "start-session-dialog");
    if (await dlg.count()) {
      R.log(`START DIALOG while stopped: ${R.clean(await dlg.innerText()).slice(0, 2000)}`);
      await R.both(page, "l22c-02-start-dialog-stopped");
      const conf = dlg.locator('[data-testid="confirm-start-session"]');
      R.log(`confirm Start: disabled ${await conf.isDisabled().catch(() => "?")}`);
      if ((await conf.count()) && !(await conf.isDisabled().catch(() => true))) {
        await conf.click();
        await R.sleep(2500);
        refused = R.clean(await dlg.innerText().catch(() => ""));
        R.log(`AFTER pressing Start while stopped: ${refused.slice(0, 1500)}`);
        await R.both(page, "l22c-03-start-refused");
      }
      const h1 = (await R.get("/health")).json ?? {};
      const ss = (await R.get(`/sessions?projectId=${enc}`)).json;
      const sl = Array.isArray(ss) ? ss : (ss?.sessions ?? []);
      R.log(`after the Start press: killActive ${h1.killActive}; running sessions ${sl.filter((x) => /running|starting/.test(String(x.status))).length}`);
      await dlg.locator("button", { hasText: /^(Close|Cancel)$/ }).last().click({ timeout: 3000 }).catch(async () => page.keyboard.press("Escape"));
      await R.sleep(800);
    } else {
      R.log(`no Start dialog opened; page says: ${await R.mainText(page, 800)}`);
      await R.both(page, "l22c-02-start-pressed");
    }
  }
  // Allow sessions again
  const banner = page.locator('[data-testid="kill-banner"]:visible');
  await banner.locator('[data-testid="kill-resume"]').click();
  const r0 = Date.now();
  R.log(`pressed 'Allow sessions again' at ${new Date(r0).toISOString()}`);
  let off = false;
  while (Date.now() - r0 < 60000) { if (!(await R.get("/health")).json?.killActive) { off = true; break; } await R.sleep(250); }
  R.log(`kill switch ${off ? `off ${Date.now() - r0} ms after the press` : "still on after 60 s"}`);
  await R.sleep(1500);
  R.log(`BANNER after Allow: ${await page.locator('[data-testid="kill-banner"]:visible').count()} shown; HEADER ${R.clean(await page.locator('[data-testid="header"]').innerText().catch(() => ""))}`);
  await R.both(page, "l22c-04-allowed");
  // line 23 'Before': Tasks rows and two drawers
  await R.goto(page, `/projects/${enc}/tasks`);
  await page.locator('[data-testid="task-row"]').first().waitFor({ timeout: 15000 });
  await R.sleep(1500);
  const rows = await page.locator('[data-testid="task-row"]').evaluateAll((rs) => rs.map((r) => ({ id: r.getAttribute("data-task-id"), text: r.innerText.replace(/\s+/g, " ").trim() })));
  R.saveJson("l23-before-rows", rows);
  await R.both(page, "l23-00-tasks-before");
  await page.mouse.wheel(0, 900); await R.sleep(600);
  await R.both(page, "l23-00-tasks-before-2");
  const dA = await drawerText(page, enc, "01a29b72-2c59-77a3-b5cf-f245d3b60a2d", "l23-00-drawer-hosting-before");
  const dB = await drawerText(page, enc, st.partD_tasks["l21-t1"].id, "l23-00-drawer-rules-before");
  R.saveJson("l23-before-drawers", { hosting: dA, rules: dB, at: new Date().toISOString() });
  R.log(`BEFORE drawer hosting: ${dA.drawer.slice(0, 1200)}`);
  R.log(`BEFORE drawer rules: ${dB.drawer.slice(0, 1200)}`);
  // Ctrl+K -> 'start'
  R.precheck(EST);
  await R.goto(page, `/projects/${enc}`);
  await R.sleep(2000);
  await page.keyboard.press("Control+k");
  const pal = page.locator('[data-testid="command-palette"]');
  await pal.waitFor({ timeout: 5000 });
  await pal.locator('[data-testid="command-input"]').fill("start");
  await R.sleep(600);
  const items = (await pal.locator('[data-testid="command-item"]').allInnerTexts()).map(R.clean);
  R.log(`PALETTE items for 'start': ${JSON.stringify(items)}`);
  await R.both(page, "l22c-05-palette");
  const it = pal.locator('[data-testid="command-item"]').filter({ hasText: /Start session: Book swap shelf/ }).first();
  if (!(await it.count())) throw new Error("no 'Start session: Book swap shelf' in the palette");
  await it.click();
  const dlg = R.tid(page, "start-session-dialog");
  await dlg.waitFor({ timeout: 10000 });
  await R.sleep(1500);
  R.log(`START DIALOG (from the palette): ${R.clean(await dlg.innerText()).slice(0, 2000)}`);
  await dlg.locator('input[name="note"]').fill(NOTE);
  R.log(`NOTE typed: ${NOTE}`);
  await R.both(page, "l22c-06-start-dialog-palette");
  const l0 = R.ledgerShow();
  const t0 = Date.now();
  await R.click(page, "confirm-start-session", { expect: { visible: "start-session-notice" }, settle: 20000 });
  R.log(`START NOTICE (${((Date.now() - t0) / 1000).toFixed(1)} s): ${await R.text(page, "start-session-notice")}`);
  let sid = null;
  const open = R.tid(page, "start-session-open");
  if (await open.count()) sid = decodeURIComponent(/\/sessions\/([^/?#]+)/.exec((await open.getAttribute("href")) ?? "")?.[1] ?? "");
  await R.both(page, "l22c-07-started");
  await dlg.locator("button", { hasText: /^Close$/ }).last().click({ timeout: 3000 }).catch(async () => page.keyboard.press("Escape"));
  R.log(`SESSION (palette) ${sid}`);
  R.recordId("session", sid, "R1 part D l22c: started from Ctrl+K");
  const s2 = { ...(R.readState().partD_sessions ?? {}) };
  s2.l22c = { id: sid, started_utc: new Date(t0).toISOString(), via: "Ctrl+K palette", note: NOTE, base_usd: l0.usd, allow_pressed: new Date(r0).toISOString(), refused_words: refused.slice(0, 600) };
  R.writeState({ partD_sessions: s2, running: [`session ${sid}`] });
  await close();
});
