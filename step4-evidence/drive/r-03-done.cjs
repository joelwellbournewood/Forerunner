// R0-04 step 3 (R0-07's first part): read the Done step's words (the money line and the
// sandbox line, with no Docker engine running), then press "Start using Forerunner" and follow
// the daemon restart the new credential asks for (lib4 afterRestart, as the real window does).
const C = require("./r-common.cjs");
const WANT_MONEY = /^Spending is capped by the program, not by the agent: CHF \d+\.\d\d a month, and CHF 5\.00 per session for each new project\. Change both in Settings: Monthly spending cap, and Budget per session for each project\.$/;
C.run("r-03-done", async () => {
  const { page, close } = await C.open();
  if (!(await C.vis(page, "setup-done").count())) {
    await C.goto(page, "/setup");
    await C.waitVisible(page, "setup-page", { timeout: 30000 });
    // The assistant reopens on the first step not done; walk to Done with Skip/Continue.
    for (let i = 0; i < 4 && !(await C.vis(page, "setup-done").count()); i++) {
      if (await C.vis(page, "setup-name").count()) await C.click(page, "setup-next", { expect: (p) => p.getByRole("radiogroup", { name: "How you pay for Claude" }).isVisible() });
      else await C.click(page, "setup-next", { settle: 3000, retry: false });
      await C.sleep(500);
    }
  }
  await C.waitVisible(page, "setup-done", { timeout: 15000 });
  // U-106: the sandbox line comes from POST /sandbox/check when Done shows; give it time.
  const sawSandbox = await C.waitFor(page, { visible: "setup-done-sandbox" }, 30000);
  const g = await C.get("/sandbox");
  C.log(`GET /sandbox -> ${g.status} ${C.clean(JSON.stringify(g.json)).slice(0, 700)}`);
  const doneText = C.clean(await C.text(page, "setup-done"));
  const money = C.clean(await C.text(page, "setup-done-spending"));
  const sandbox = sawSandbox ? C.clean(await C.text(page, "setup-done-sandbox")) : null;
  C.log(`DONE STEP (whole): ${doneText}`);
  C.log(`DONE money line: "${money}"`);
  C.log(`DONE money line matches R0-07's bar form: ${WANT_MONEY.test(money)}`);
  C.log(`DONE sandbox line: ${sandbox === null ? "(none shown within 30 s)" : `"${sandbox}"`}`);
  C.log(`DONE missing line: "${C.clean(await C.text(page, "setup-done-missing"))}"`);
  await C.both(page, "r03a-done-words");
  await C.stepApi("03-done-before-finish");
  // Finish: the daemon restarts with the new credential.
  const before = C.readDaemonFile();
  const t0 = Date.now();
  await C.tid(page, "setup-finish").click();
  C.log(`pressed Start using Forerunner (daemon pid ${before?.pid})`);
  await C.afterRestart(page, { timeout: 180000 });
  const after = C.readDaemonFile();
  C.log(`TIMING Finish -> new daemon answering: ${((Date.now() - t0) / 1000).toFixed(1)} s (pid ${before?.pid} -> ${after?.pid})`);
  await C.sleep(2000);
  C.log(`url after finish: ${page.url()}`);
  C.log(`HOME: ${await C.mainText(page, 900)}`);
  const st = await C.get("/setup");
  C.log(`GET /setup: showAssistant ${st.json?.showAssistant} restartNeeded ${st.json?.restartNeeded} credentials ${JSON.stringify(st.json?.credentials)}`);
  await C.both(page, "r03b-home-after-finish");
  await C.stepApi("03-done");
  C.ledger();
  await close();
});
