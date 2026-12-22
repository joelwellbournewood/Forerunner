// R3b: the spend watcher's way out (free): press the run bar 'Stop ▾' -> 'Stop now' -> confirm, as
// in r1-stop.cjs, and record the press and the run bar. Used only when an item's spend watcher
// (1.5 x the item's own cost_usd) has triggered. Usage: S4_RUN=r3b node r3b-stopnow.cjs <label>
"use strict";
const R = require("./r3b-common.cjs");
const [label] = process.argv.slice(2);
if (!/^[A-Za-z0-9._-]{1,40}$/.test(label || "")) throw new Error("usage: r3b-stopnow.cjs <label>");
R.run(`r3b-stopnow-${label}`, async () => {
  const { page, close } = await R.open();
  await R.goto(page, "/");
  await R.sleep(1500);
  const menu = page.locator('[data-testid="run-stop-menu"]:visible');
  let pressed = null;
  for (let tries = 0; tries < 40 && !pressed; tries++) {
    const b = page.locator('[data-testid="run-stop"]:visible:not([disabled])');
    if (!(await b.count())) { await R.sleep(300); continue; }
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
    await menu.locator('[data-testid="run-stop-now"]').click({ timeout: 3000, force: true });
    const yes = menu.locator('[data-testid="run-stop-now-confirm"]');
    await yes.waitFor({ timeout: 3000 });
    await yes.click({ timeout: 3000, force: true });
    pressed = new Date().toISOString();
    R.log(`PRESSED Stop now at ${pressed}`);
  }
  if (!pressed) throw new Error("could not press Stop now (no run bar Stop)");
  await R.sleep(4000);
  await R.both(page, `${label}-after-stop`);
  await close();
});
