// R1 part E step 0b (free): the sandbox card read 'Docker not running' (checked 04:01:32Z, before the
// lead restarted the private dockerd at 04:52:44Z): the card's documented way round once: Check again.
// Never presses 'Download the sandbox' (no pull).
"use strict";
const E = require("./r1e-common.cjs");
E.run("r1e-0b-sandbox", async () => {
  const { page, close } = await E.open();
  await E.goto(page, "/settings");
  await E.sleep(2500);
  const btn = page.locator('[data-testid="sandbox-check"]:visible').first();
  await btn.waitFor({ timeout: 15000 });
  if (E.clean(await btn.innerText()) !== "Check again") throw new Error("button text is not Check again");
  await btn.scrollIntoViewIfNeeded();
  await btn.click();
  E.log(`pressed Check again at ${new Date().toISOString()}`);
  const t0 = Date.now();
  let sb = null;
  for (;;) {
    await E.sleep(2000);
    sb = (await E.get("/sandbox")).json;
    if (sb?.checkedAt && sb.checkedAt > "2026-12-22T04:53:00Z" && sb.state !== "checking") break;
    if (Date.now() - t0 > 90000) break;
  }
  E.saveJson("e0b-sandbox-after-check", sb);
  E.log(`GET /sandbox after Check again: state ${sb?.state} ready ${sb?.ready} engine ${sb?.engine} ${sb?.engineVersion} checkedAt ${sb?.checkedAt} reason ${sb?.reason}`);
  await E.sleep(1500);
  const body = E.clean(await page.locator("body").innerText());
  E.log(`SETTINGS sandbox card now: ${body.match(/Sandbox \(Docker\).{0,400}/)?.[0] ?? "(not found)"}`);
  await E.both(page, "e0b-01-sandbox-after-check");
  const h = (await E.get("/health")).json;
  E.log(`GET /health sandbox: ${JSON.stringify(h?.sandbox)}`);
  await close();
});
