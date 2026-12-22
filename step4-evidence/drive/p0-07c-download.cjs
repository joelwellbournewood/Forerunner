// Step 4 R0-07 part C (21 Dec, /home/frp/fr-4, run r0): Settings -> 'Sandbox (Docker)' with the
// private dockerd running and the image missing: press 'Download the sandbox (<size>)', watch
// sandbox-progress until the headline says ready (shots sandbox-progress-*), then press Check again
// and read the card (shot sandbox-ready): no 'not on this computer' afterwards.
// Run under flock /tmp/frbench/heavy.lock (the pull is the heavy part).
"use strict";
const fs = require("node:fs");
const path = require("node:path");
for (const n of Object.keys(process.env)) if (/^(FORERUNNER_ANTHROPIC|FORERUNNER_TEST|ANTHROPIC|GH_TOKEN|GITHUB_TOKEN)/.test(n)) delete process.env[n];
const C = require("./r-common.cjs");
if (C.PROFILE !== "/home/frp/fr-4") { console.error("REFUSED: p0-07c runs on /home/frp/fr-4 only"); process.exit(2); }
const API = "/tmp/frbench/step4/api/r0";
const out = { samples: [] };
C.run("p0-07c-download", async () => {
  const { page, close } = await C.open();
  await C.goto(page, "/settings#sandbox");
  await C.waitVisible(page, "sandbox-settings", { timeout: 20000 });
  await C.tid(page, "sandbox-settings").scrollIntoViewIfNeeded();
  await C.sleep(1500);
  const read = async () => {
    const r = {};
    for (const id of ["sandbox-state", "sandbox-headline", "sandbox-steps", "sandbox-image", "sandbox-engine", "sandbox-progress-layers", "sandbox-error", "sandbox-still-pulling"]) {
      r[id] = (await C.vis(page, id).count()) ? C.clean(await C.text(page, id)) : null;
    }
    r.progressBar = (await page.locator('[data-testid="sandbox-progress"] progress').count()) ? await page.locator('[data-testid="sandbox-progress"] progress').first().getAttribute("value") : null;
    r.log = (await C.vis(page, "sandbox-progress-log").count()) ? C.clean(await C.text(page, "sandbox-progress-log")).slice(-600) : null;
    r.checkEnabled = await C.tid(page, "sandbox-check").isEnabled().catch(() => null);
    r.card = C.clean(await C.text(page, "sandbox-settings")).slice(0, 2000);
    r.notOnThisComputer = /not on this computer/i.test(r.card);
    return r;
  };
  const dl = C.vis(page, "sandbox-download");
  if (!(await dl.count())) throw new Error("no 'Download the sandbox' button on the card");
  out.button = C.clean(await dl.innerText());
  C.log(`button: "${out.button}"`);
  const t0 = Date.now();
  out.pressedAt = C.utc();
  await dl.click();
  C.log("pressed Download the sandbox");
  let shots = 0;
  let readyAt = null;
  while (Date.now() - t0 < 900000) {
    await C.sleep(1000);
    const r = await read();
    const s = { t: ((Date.now() - t0) / 1000).toFixed(1), state: r["sandbox-state"], headline: r["sandbox-headline"], layers: r["sandbox-progress-layers"], bar: r.progressBar, checkEnabled: r.checkEnabled, stillPulling: r["sandbox-still-pulling"], error: r["sandbox-error"] };
    out.samples.push(s);
    C.log(`t+${s.t}s ${JSON.stringify(s)}`);
    if ((shots === 0 && Date.now() - t0 > 3000 && r["sandbox-progress-layers"]) || (shots === 1 && Date.now() - t0 > 10000 && r["sandbox-progress-layers"])) {
      shots++;
      await C.both(page, `sandbox-progress-${shots}`);
      out[`progressShot${shots}`] = r;
    }
    if (r["sandbox-error"]) { out.error = r; C.log(`ERROR on the card: ${r["sandbox-error"]}`); break; }
    if (/ready/i.test(r["sandbox-headline"] || "") && !/not downloaded|downloading/i.test(r["sandbox-headline"] || "")) {
      readyAt = (Date.now() - t0) / 1000;
      out.atReady = r;
      break;
    }
  }
  out.readyAfterS = readyAt;
  C.log(`headline says ready after ${readyAt} s`);
  await C.sleep(2000);
  out.atReadyPlus2 = await read();
  C.log(`CARD at ready: ${JSON.stringify(out.atReadyPlus2)}`);
  await C.both(page, "sandbox-ready-before-check");
  await C.tid(page, "sandbox-check").click();
  C.log("pressed Check again");
  const t1 = Date.now();
  while (Date.now() - t1 < 30000) {
    if (await C.tid(page, "sandbox-check").isEnabled().catch(() => false)) break;
    await C.sleep(300);
  }
  await C.sleep(2500);
  out.afterCheck = await read();
  C.log(`CARD after Check again: ${JSON.stringify(out.afterCheck)}`);
  const g = await C.get("/sandbox");
  const j = g.json || {};
  out.api = { status: g.status, state: j.state, ready: j.ready, engine: j.engine, engineVersion: j.engineVersion, reason: j.reason, headline: j.headline, steps: j.steps, image: j.image, pullable: j.pullable, downloadBytes: j.downloadBytes };
  C.log(`GET /sandbox after: ${JSON.stringify(out.api)}`);
  await C.both(page, "sandbox-ready");
  // Settings reloaded once more, to see the card as a person returning would.
  await C.goto(page, "/settings#sandbox");
  await C.waitVisible(page, "sandbox-settings", { timeout: 20000 });
  await C.tid(page, "sandbox-settings").scrollIntoViewIfNeeded();
  await C.sleep(2000);
  out.afterReload = await read();
  C.log(`CARD after reload: ${JSON.stringify(out.afterReload)}`);
  await C.both(page, "sandbox-ready-after-reload");
  fs.writeFileSync(path.join(API, "sandbox-download.json"), `${JSON.stringify(out, null, 2)}\n`);
  C.log(`saved ${path.join(API, "sandbox-download.json")}`);
  if (readyAt == null) throw new Error("the headline never said ready");
  await close();
});
