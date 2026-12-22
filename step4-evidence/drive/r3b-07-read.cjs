// R3b-07 (free, no model call): where the person sees the calibration: the session page of the
// calibration run (Details off and on: the notification event), Home (the month's spend) and
// Settings (the cap line), plus GET /costs. Screenshots and the text are saved.
// Usage: S4_RUN=r3b node r3b-07-read.cjs <label> <session id>
"use strict";
const R = require("./r3b-common.cjs");
const [label, sid] = process.argv.slice(2);
if (!/^[A-Za-z0-9._-]{1,40}$/.test(label || "") || !sid) throw new Error("usage: r3b-07-read.cjs <label> <sid>");
R.run(`r3b-07-read-${label}`, async () => {
  const out = { at: new Date().toISOString(), sid };
  out.costs_api = (await R.get("/costs")).json;
  R.log(`GET /costs: ${JSON.stringify(out.costs_api).slice(0, 800)}`);
  const { page, close } = await R.open();
  await R.goto(page, `/sessions/${encodeURIComponent(sid)}`);
  await R.sleep(3000);
  const toggle = page.locator('[data-testid="details-toggle"]').first();
  if ((await toggle.count()) && (await toggle.isChecked())) await toggle.uncheck();
  await R.sleep(1000);
  out.session_off = R.clean(await page.locator("main").first().innerText()).slice(0, 6000);
  R.log(`SESSION PAGE (Details off): ${out.session_off.slice(0, 2500)}`);
  await R.both(page, `${label}-01-session-off`);
  if (await toggle.count()) {
    await toggle.check();
    await R.sleep(1500);
    out.session_on = R.clean(await page.locator("main").first().innerText()).slice(0, 12000);
    R.log(`SESSION PAGE (Details on): ${out.session_on.slice(0, 5000)}`);
    await R.both(page, `${label}-02-session-on`);
    await toggle.uncheck();
  }
  await R.goto(page, "/");
  await R.sleep(3000);
  out.home = R.clean(await page.locator("main").first().innerText()).slice(0, 4000);
  R.log(`HOME: ${out.home.slice(0, 1500)}`);
  await R.both(page, `${label}-03-home`);
  await R.goto(page, "/inbox");
  await R.sleep(2500);
  const inbox = R.clean(await page.locator("main").first().innerText());
  out.inbox_mentions_calibration = /calibration/i.test(inbox);
  out.inbox_head = inbox.slice(0, 600);
  R.log(`INBOX mentions calibration: ${out.inbox_mentions_calibration}`);
  await R.both(page, `${label}-04-inbox`);
  await close();
  R.saveJson(`${label}-read`, out);
});
