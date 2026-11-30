// One screenshot of Ada's Inbox (step 15's Updates line) on the running bench.
const path = require("node:path");
const rec = require(path.resolve(process.argv[2], "scripts/bench/recorder.cjs"));
(async () => {
  const app = await rec.openApp(process.argv[3]);
  const page = app.page ?? app;
  await page.goto(`${rec.bench(process.argv[3]).uiUrl}/inbox`, { waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => undefined);
  await rec.skipSetup(page).catch(() => undefined);
  await rec.step(page, "15-ada-told-inbox-ada", { settleMs: 4000 });
  console.log(await page.evaluate(() => document.body.innerText.slice(0, 1500)));
  await (app.close ? app.close() : page.context().browser().close());
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
