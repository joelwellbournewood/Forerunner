// Step 4 R0-07 part A (21 Dec, paid profile /home/frp/fr-4, run label r0), before any dockerd:
// from the setup assistant's GitHub step press Continue -> Done; read the Done words (the money
// line against the bar's sentence, the sandbox sentence with its one next step), take the Chromium
// and real-window shots; press 'Start using Forerunner', follow the daemon restart; then Settings ->
// 'Sandbox (Docker)' with no engine running: read the card, press Check again, read it again.
// No key or token is read or typed here; no box holds a secret.
"use strict";
const fs = require("node:fs");
const path = require("node:path");
for (const n of Object.keys(process.env)) if (/^(FORERUNNER_ANTHROPIC|FORERUNNER_TEST|ANTHROPIC|GH_TOKEN|GITHUB_TOKEN)/.test(n)) delete process.env[n];
const C = require("./r-common.cjs");
if (C.PROFILE !== "/home/frp/fr-4") { console.error("REFUSED: p0-07a runs on /home/frp/fr-4 only"); process.exit(2); }
const API = "/tmp/frbench/step4/api/r0";
fs.mkdirSync(API, { recursive: true });
const out = {};
function saveJson(name, obj) {
  const f = path.join(API, `${name}.json`);
  fs.writeFileSync(f, `${JSON.stringify(obj, null, 2)}\n`);
  C.log(`saved ${f}`);
}
const MONEY = /^Spending is capped by the program, not by the agent: CHF (\d+\.\d\d) a month, and CHF 5\.00 per session for each new project\. Change both in Settings: Monthly spending cap, and Budget per session for each project\.$/;
async function sandboxApi(what) {
  const g = await C.get("/sandbox");
  const j = g.json || {};
  const v = { status: g.status, state: j.state, ready: j.ready, engine: j.engine, engineVersion: j.engineVersion, reason: j.reason, headline: j.headline, steps: j.steps, image: j.image, pullable: j.pullable, downloadBytes: j.downloadBytes, platform: j.platform };
  C.log(`GET /sandbox ${what}: ${JSON.stringify(v)}`);
  return v;
}
async function readCard(page, what) {
  const r = {};
  for (const id of ["sandbox-state", "sandbox-why", "sandbox-headline", "sandbox-steps", "sandbox-image", "sandbox-engine"]) {
    r[id] = (await C.vis(page, id).count()) ? C.clean(await C.text(page, id)) : null;
  }
  r.download = (await C.vis(page, "sandbox-download").count()) ? C.clean(await C.tid(page, "sandbox-download").innerText()) : null;
  r.card = C.clean(await C.text(page, "sandbox-settings")).slice(0, 1500);
  r.notOnThisComputer = /not on this computer/i.test(r.card);
  C.log(`CARD ${what}: ${JSON.stringify(r)}`);
  return r;
}
C.run("p0-07a-done", async () => {
  const { page, close } = await C.open();
  await C.sleep(1000);
  const onSetup = (await C.vis(page, "setup-page").count()) > 0;
  const onGithub = (await C.vis(page, "setup-github-input").count()) > 0;
  C.log(`page ${page.url()}; setup page ${onSetup}; GitHub step ${onGithub}`);
  if (!onSetup || !onGithub) throw new Error("the Chromium page is not on the setup assistant's GitHub step: not pressing anything");
  const me = await C.get("/me");
  out.meBefore = { status: me.status, monthlyCap: me.json?.monthlyCap, sessionCapDefault: me.json?.sessionCapDefault };
  C.log(`GET /me: ${JSON.stringify(out.meBefore)}`);
  out.sandboxAtDone = await sandboxApi("at Done");
  const next = C.vis(page, "setup-next");
  C.log(`GitHub step next button: "${C.clean(await next.innerText())}"`);
  await next.click();
  await C.waitVisible(page, "setup-done", { timeout: 20000 });
  await C.sleep(1500);
  const done = {};
  done.text = C.clean(await C.text(page, "setup-done"));
  done.missing = (await C.vis(page, "setup-done-missing").count()) ? C.clean(await C.text(page, "setup-done-missing")) : null;
  done.sandbox = (await C.vis(page, "setup-done-sandbox").count()) ? C.clean(await C.text(page, "setup-done-sandbox")) : null;
  done.spending = C.clean(await C.text(page, "setup-done-spending"));
  const m = MONEY.exec(done.spending);
  done.spendingMatchesBar = !!m;
  done.spendingCap = m ? m[1] : null;
  done.capMatchesMe = m && out.meBefore.monthlyCap != null ? Math.abs(Number(m[1]) - Number(out.meBefore.monthlyCap)) < 0.005 : null;
  done.nextSteps = done.sandbox ? (done.sandbox.match(/Next: /g) || []).length : 0;
  out.done = done;
  C.log(`DONE text: "${done.text}"`);
  C.log(`DONE missing: ${JSON.stringify(done.missing)}`);
  C.log(`DONE sandbox: ${JSON.stringify(done.sandbox)}`);
  C.log(`DONE spending: "${done.spending}" (matches the bar's sentence: ${done.spendingMatchesBar}; cap ${done.spendingCap}; equals GET /me monthlyCap: ${done.capMatchesMe}; 'Next:' count ${done.nextSteps})`);
  await C.both(page, "done-01-done-step");
  await C.tid(page, "setup-finish").click();
  C.log("pressed Start using Forerunner");
  await C.sleep(1500);
  await C.both(page, "done-02-restarting");
  await C.afterRestart(page);
  await C.sleep(4000);
  out.afterFinish = { url: page.url(), main: (await C.mainText(page, 800)) };
  C.log(`after finish: ${page.url()} | ${C.clean(out.afterFinish.main).slice(0, 400)}`);
  const s = await C.get("/setup");
  out.setupAfter = { status: s.status, credentials: s.json?.credentials, restartNeeded: s.json?.restartNeeded, showAssistant: s.json?.showAssistant, complete: s.json?.complete, name: s.json?.name, agentName: s.json?.agentName, timezone: s.json?.timezone };
  C.log(`GET /setup after finish: ${JSON.stringify(out.setupAfter)}`);
  await C.sleep(6000);
  await C.both(page, "done-03-home-after-finish");
  await C.goto(page, "/settings#sandbox");
  await C.waitVisible(page, "sandbox-settings", { timeout: 20000 });
  await C.tid(page, "sandbox-settings").scrollIntoViewIfNeeded();
  await C.sleep(2000);
  out.cardBefore = await readCard(page, "no engine");
  await C.both(page, "sandbox-before");
  await C.tid(page, "sandbox-check").click();
  C.log("pressed Check again");
  await C.sleep(4000);
  out.cardBeforeAfterCheck = await readCard(page, "no engine, after Check again");
  out.sandboxBefore = await sandboxApi("no engine");
  await C.both(page, "sandbox-before-after-check");
  out.ledger = C.ledger();
  saveJson("done-r0-07", out);
  await close();
});
