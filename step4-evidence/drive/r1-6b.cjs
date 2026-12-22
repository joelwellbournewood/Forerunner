// R1 line 6, follow-up read (no call): the home page task's brief in the session page's Details
// (session 2, which ran "Write index.html with the opening times"): does it hold the answer?
// Also the brief of the other tasks for line 4's note (repeated in the Start dialog).
"use strict";
const R = require("./r1-common.cjs");
R.run("r1-6b", async () => {
  const st = R.readState();
  const sid = st.session2.id;
  const { page, close } = await R.open();
  await R.goto(page, `/sessions/${encodeURIComponent(sid)}`);
  await R.sleep(2500);
  const off = await R.mainText(page, 8000);
  R.log(`SESSION PAGE (Details off): ${off}`);
  await R.both(page, "l6b-01-session2-details-off");
  await page.locator('[data-testid="details-toggle"]').check();
  await R.sleep(2500);
  const on = R.clean(await page.locator("main").first().innerText());
  R.log(`SESSION PAGE (Details on) length ${on.length}`);
  for (const re of [/Tuesday[^]{0,200}/g, /Take one, leave one[^]{0,160}/g, /[Bb]rief[^]{0,300}/g, /[Nn]ote[^]{0,200}/g]) {
    const m = on.match(re) || [];
    R.log(`MATCH ${re}: ${m.length} | ${JSON.stringify(m.slice(0, 6))}`);
  }
  await R.both(page, "l6b-02-session2-details-on");
  // Open the brief of the index task if it is a collapsed block.
  const briefBtn = page.getByText(/brief/i);
  const n = await briefBtn.count();
  R.log(`elements with 'brief': ${n}`);
  for (let i = 0; i < Math.min(n, 8); i++) {
    const el = briefBtn.nth(i);
    const tag = await el.evaluate((e) => e.tagName).catch(() => "?");
    R.log(`brief element ${i} <${tag}>: ${R.clean(await el.innerText().catch(() => "")).slice(0, 300)}`);
    if (/SUMMARY|BUTTON/.test(tag)) await el.click().catch(() => {});
  }
  await R.sleep(1500);
  const on2 = R.clean(await page.locator("main").first().innerText());
  const m2 = on2.match(/Tuesday[^]{0,300}/g) || [];
  R.log(`after opening: 'Tuesday' ${m2.length} | ${JSON.stringify(m2.slice(0, 4))}`);
  const i = on2.indexOf("Write index.html");
  R.log(`TEXT around the index task (Details on): ${on2.slice(Math.max(0, i - 200), i + 3500)}`);
  await R.both(page, "l6b-03-session2-details-briefs");
  await close();
});
