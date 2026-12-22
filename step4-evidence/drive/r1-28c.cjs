// R1 line 28 (R7-02 counts): the person-facing text of the Reviews tab (all reviews, details shown)
// and every task drawer is saved, then 'Doc drift:' lines and sentences about the app or the model
// are counted with the session pages (Details off), Home and Overview read before.
"use strict";
const fs = require("node:fs");
const R = require("./r1-common.cjs");
R.run("r1-28c", async () => {
  const st = R.readState();
  const enc = encodeURIComponent(st.project_id);
  const { page, close } = await R.open();
  await R.goto(page, `/projects/${enc}/reviews`);
  for (let i = 0; i < 60 && /Loading Forerunner/.test(await R.mainText(page, 200)); i++) await R.sleep(500);
  await R.sleep(2500);
  const toggles = page.locator('[data-testid="review-details-toggle"]');
  for (let i = 0; i < (await toggles.count()); i++) await toggles.nth(i).click().catch(() => {});
  await R.sleep(1500);
  const reviews = await R.mainText(page, 200000);
  const tasks = await R.tasks(st.project_id);
  await R.goto(page, `/projects/${enc}/tasks`);
  await page.locator('[data-testid="task-row"]').first().waitFor({ timeout: 20000 });
  await R.sleep(1500);
  const drawers = [];
  for (const t of tasks) {
    const row = page.locator(`[data-testid="task-row"][data-task-id="${t.id}"]`);
    if (!(await row.count())) continue;
    await row.locator('[data-testid="task-title"]').click();
    const d = page.locator('[data-testid="task-drawer"]');
    await d.waitFor({ timeout: 10000 }).catch(() => {});
    await R.sleep(900);
    drawers.push({ id: t.id, title: t.title, text: R.clean(await d.innerText().catch(() => "")) });
    await page.keyboard.press("Escape");
    await R.sleep(300);
  }
  const prev = JSON.parse(fs.readFileSync(`${R.API}/l28-readings.json`, "utf8"));
  const sess = JSON.parse(fs.readFileSync(`${R.API}/l28-sessions-details-off.json`, "utf8"));
  const corpus = { reviews, drawers: drawers.map((x) => x.text).join("\n"), sessions: sess.flatMap((s) => s.rows.map((r) => r.text)).join("\n"), home: prev.home, overview: prev.overview };
  R.saveJson("l28-person-text", { reviews, drawers, at: new Date().toISOString() });
  const APPMODEL = /[^.]*\b(the app|this app|Forerunner's app|the model|the stronger model|a stronger model|the runtime)\b[^.]*\./gi;
  const out = {};
  for (const [k, v] of Object.entries(corpus)) {
    const drift = (v.match(/Doc drift:/g) || []).length;
    const am = [...new Set((v.match(APPMODEL) || []).map((s) => s.trim()))];
    out[k] = { docDrift: drift, appModel: am.length, examples: am.slice(0, 8) };
    R.log(`COUNT ${k}: 'Doc drift:' ${drift}; sentences about the app/model/runtime ${am.length}: ${am.slice(0, 6).map((s) => `"${s.slice(0, 160)}"`).join(" | ")}`);
  }
  R.saveJson("l28-r702-counts", out);
  await close();
});
