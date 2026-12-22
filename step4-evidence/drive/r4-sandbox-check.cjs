// R4: Settings -> Sandbox (Docker) -> Check again (free), pressed once whatever the card reads, then
// GET /sandbox until a newer check is recorded. Used after the restart (brief) and in R4-06.
// Usage: S4_PROFILE=/home/frp/fr-4 S4_RUN=r4 node r4-sandbox-check.cjs <label>
"use strict";
const R = require("./r4-common.cjs");
const [label] = process.argv.slice(2);
if (!/^[A-Za-z0-9._-]{1,40}$/.test(label || "")) throw new Error("usage: r4-sandbox-check.cjs <label>");
R.run(`r4-sandbox-check-${label}`, async () => {
  let sb = (await R.getSave(`${label}-sandbox-before`, "/sandbox")).json;
  R.log(`GET /sandbox before: state ${sb?.state} ready ${sb?.ready} engine ${sb?.engine} checkedAt ${sb?.checkedAt} reason ${sb?.reason}`);
  const { page, close } = await R.open();
  await R.goto(page, "/settings");
  await R.sleep(2500);
  const card = () => page.locator("body").innerText().then((b) => R.clean(b).match(/Sandbox \(Docker\).{0,500}/)?.[0] ?? "(not found)");
  R.log(`SETTINGS sandbox card before: ${await card()}`);
  const btn = page.locator('[data-testid="sandbox-check"]:visible').first();
  await btn.waitFor({ timeout: 15000 });
  await btn.scrollIntoViewIfNeeded();
  await R.both(page, `${label}-01-before`);
  const words = R.clean(await btn.innerText());
  R.log(`button reads "${words}"`);
  if (words !== "Check again") throw new Error(`sandbox button reads "${words}", not Check again`);
  const tp = new Date().toISOString();
  await btn.click();
  R.log(`pressed Check again at ${tp}`);
  const t0 = Date.now();
  for (;;) {
    await R.sleep(1500);
    sb = (await R.get("/sandbox")).json;
    if (sb?.checkedAt && sb.checkedAt > tp && sb.state !== "checking") break;
    if (Date.now() - t0 > 120000) break;
  }
  R.saveJson(`${label}-sandbox-after`, sb);
  R.log(`GET /sandbox after Check again: state ${sb?.state} ready ${sb?.ready} engine ${sb?.engine} checkedAt ${sb?.checkedAt} reason ${sb?.reason}`);
  await R.sleep(1500);
  R.log(`SETTINGS sandbox card after: ${await card()}`);
  await R.both(page, `${label}-02-after`);
  await close();
});
