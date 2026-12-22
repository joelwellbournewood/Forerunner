// Gaps pass (21 Dec), profile fr-4-rehearsal2: the setup assistant's "Set up later", so NO
// credential is ever saved (rule 3). Before and after: GET /setup credentials must all be false,
// else this stops. Also checks the stand-in line in the daemon log, that no billing source but
// the stand-in ("fake") was picked, and that the SDK's files are absent.
const fs = require("node:fs");
const path = require("node:path");
const C = require("./r-common.cjs");
C.run("g-01-later", async () => {
  if (C.PROFILE !== "/home/frp/fr-4-rehearsal2") throw new Error(`wrong profile ${C.PROFILE}`);
  await C.credentialsGuard("Set up later");
  const s0 = (await C.get("/setup")).json;
  C.log(`GET /setup before: showAssistant ${s0?.showAssistant} keys ${Object.keys(s0 ?? {}).join(",")}`);
  const h = (await C.get("/health")).json;
  C.log(`GET /health: ${C.clean(JSON.stringify(h)).slice(0, 400)}`);
  const want = 'the daemon runs on the stand-in model "fake"';
  for (const f of ["daemon.log", "daemon-shell.log", "desktop-shell.log"]) {
    let t = "";
    try { t = fs.readFileSync(path.join(C.PROFILE, "logs", f), "utf8"); } catch { C.log(`logs/${f}: not there`); continue; }
    C.log(`logs/${f}: ${t.split("\n").filter((l) => l.includes(want)).length} stand-in line(s)`);
  }
  const { page, close } = await C.open();
  await C.goto(page, "/");
  await C.waitVisible(page, "setup-page", { timeout: 60000 });
  C.log(`SETUP PAGE: ${C.clean(await C.text(page, "setup-page")).slice(0, 700)}`);
  await C.both(page, "g01a-setup");
  const later = C.vis(page, "setup-later");
  C.log(`"Set up later" button words: "${C.clean(await later.first().innerText())}"`);
  await C.click(page, "setup-later", { expect: { hidden: "setup-page" }, settle: 20000 });
  await C.sleep(2000);
  C.log(`url after Set up later: ${page.url()}`);
  C.log(`AFTER SET UP LATER: ${(await C.mainText(page)).slice(0, 1200)}`);
  await C.both(page, "g01b-after-setup-later");
  const cred = await C.credentialsGuard("anything after Set up later");
  const s1 = (await C.get("/setup")).json;
  C.log(`GET /setup after: credentials ${JSON.stringify(cred)} showAssistant ${s1?.showAssistant}`);
  C.sdkLeftovers();
  if (C.realProviderLines().length) throw new Error("STOP: a billing source other than the stand-in, or a real provider, is named in daemon-shell.log");
  await C.stepApi("g01-later");
  C.ledger();
  await close();
});
