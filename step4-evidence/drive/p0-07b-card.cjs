// Step 4 R0-07 part B (21 Dec, /home/frp/fr-4, run r0): Settings -> 'Sandbox (Docker)', press
// Check again, read the card and GET /sandbox, take the Chromium and real-window shots
// sandbox-<label>. Usage: node p0-07b-card.cjs <label> (e.g. running-1, stopped, running).
// The dockerd is started and stopped outside this driver (dockerd4.sh), by its pid.
"use strict";
const fs = require("node:fs");
const path = require("node:path");
for (const n of Object.keys(process.env)) if (/^(FORERUNNER_ANTHROPIC|FORERUNNER_TEST|ANTHROPIC|GH_TOKEN|GITHUB_TOKEN)/.test(n)) delete process.env[n];
const label = process.argv[2] || "";
if (!/^[a-z0-9-]{1,30}$/.test(label)) { console.error("usage: p0-07b-card.cjs <label>"); process.exit(2); }
const C = require("./r-common.cjs");
if (C.PROFILE !== "/home/frp/fr-4") { console.error("REFUSED: p0-07b runs on /home/frp/fr-4 only"); process.exit(2); }
const API = "/tmp/frbench/step4/api/r0";
C.run(`p0-07b-card-${label}`, async () => {
  const { page, close } = await C.open();
  await C.goto(page, "/settings#sandbox");
  await C.waitVisible(page, "sandbox-settings", { timeout: 20000 });
  await C.tid(page, "sandbox-settings").scrollIntoViewIfNeeded();
  await C.sleep(1500);
  const read = async () => {
    const r = {};
    for (const id of ["sandbox-state", "sandbox-headline", "sandbox-steps", "sandbox-image", "sandbox-engine", "sandbox-waiting", "sandbox-error", "sandbox-still-pulling"]) {
      r[id] = (await C.vis(page, id).count()) ? C.clean(await C.text(page, id)) : null;
    }
    r.download = (await C.vis(page, "sandbox-download").count()) ? C.clean(await C.tid(page, "sandbox-download").innerText()) : null;
    r.card = C.clean(await C.text(page, "sandbox-settings")).slice(0, 1500);
    r.notOnThisComputer = /not on this computer/i.test(r.card);
    return r;
  };
  const before = await read();
  C.log(`CARD on open: ${JSON.stringify(before)}`);
  await C.tid(page, "sandbox-check").click();
  C.log("pressed Check again");
  // Wait until the button is enabled again (the check finished).
  const t0 = Date.now();
  while (Date.now() - t0 < 30000) {
    if (await C.tid(page, "sandbox-check").isEnabled().catch(() => false)) break;
    await C.sleep(300);
  }
  await C.sleep(2500);
  const after = await read();
  C.log(`CARD after Check again: ${JSON.stringify(after)}`);
  const g = await C.get("/sandbox");
  const j = g.json || {};
  const api = { status: g.status, state: j.state, ready: j.ready, engine: j.engine, engineVersion: j.engineVersion, reason: j.reason, headline: j.headline, steps: j.steps, image: j.image, pullable: j.pullable, downloadBytes: j.downloadBytes, platform: j.platform, waiting: j.waiting };
  C.log(`GET /sandbox: ${JSON.stringify(api)}`);
  await C.both(page, `sandbox-${label}`);
  fs.writeFileSync(path.join(API, `sandbox-${label}.json`), `${JSON.stringify({ at: C.utc(), label, before, after, api }, null, 2)}\n`);
  C.log(`saved ${path.join(API, `sandbox-${label}.json`)}`);
  await close();
});
