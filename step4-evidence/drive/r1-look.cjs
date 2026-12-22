// R1 part D: free look at one page as a person sees it (no model call): goto <path>, wait,
// log the main text, screenshots (Chromium + real window). Usage:
//   S4_PROFILE=/home/frp/fr-4 S4_RUN=r1 node r1-look.cjs <label> <path> [chars] [scrolls]
// <path> may use {P} for the project id.
"use strict";
const R = require("./r1-common.cjs");
const [label, p0, n, scrolls] = process.argv.slice(2);
if (!/^[A-Za-z0-9._-]{1,60}$/.test(label || "")) throw new Error("usage: r1-look.cjs <label> <path>");
R.run(`r1-look-${label}`, async () => {
  const id = R.readState().project_id;
  const p = String(p0).replace("{P}", encodeURIComponent(id));
  if (!/^\/[A-Za-z0-9/_.?=&%{}-]*$/.test(p)) throw new Error(`bad path ${p}`);
  const { page, close } = await R.open();
  await R.goto(page, p);
  await R.sleep(3000);
  R.log(`PAGE ${p} HEADER: ${R.clean(await page.locator('[data-testid="header"]').first().innerText().catch(() => "")).slice(0, 400)}`);
  R.log(`PAGE ${p} MAIN: ${await R.mainText(page, Number(n || 4000))}`);
  await R.both(page, `${label}`);
  for (let i = 1; i <= Number(scrolls || 0); i++) {
    await page.locator("main").first().evaluate((m) => m.scrollBy(0, 800)).catch(() => {});
    await page.mouse.wheel(0, 800);
    await R.sleep(700);
    await R.both(page, `${label}-s${i}`);
  }
  await close();
});
