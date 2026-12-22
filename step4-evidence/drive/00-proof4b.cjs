// Step 4 (R0-03) proof, no app started: lib4.click() by data-testid with an expected change
// (Settings link -> /settings), and the 'nothing happened' path (Retry now, expecting a testid that
// never comes; retried once; lines go to logs/nothing-happened.log labelled run R0-03-proof).
const lib = require("./lib4.cjs");
(async () => {
  const { page, close } = await lib.open({ requireDaemon: false });
  await lib.waitVisible(page, "settings-link");
  const ok = await lib.click(page, "settings-link", { expect: { url: /\/settings/ }, settle: 5000 });
  lib.log("settings click changed the page:", ok, page.url());
  await lib.shot(page, "ui-settings-no-daemon");
  await page.goto(lib.UI);
  await lib.waitVisible(page, "not-connected-retry");
  const nothing = await lib.click(page, "not-connected-retry", { expect: { visible: "proof-never-appears" }, settle: 1500 });
  lib.log("retry click with an impossible expectation returned:", nothing, "(false expected)");
  await close();
  process.exit(ok && !nothing ? 0 : 1);
})().catch((e) => { console.error("FAILED:", e.message.split("\n")[0]); process.exit(1); });
