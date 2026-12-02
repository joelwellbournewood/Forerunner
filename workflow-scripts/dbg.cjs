const path = require("node:path");
const R = require(path.join(process.argv[2], "scripts/bench/recorder.cjs"));
(async () => {
  const { browser, page } = await R.openApp("fix-w8h-own-devices-rest-c", { path: "/settings" });
  const seen = [];
  page.on("request", (r) => {
    if (r.url().includes(":49544")) seen.push(["req", new URL(r.url()).pathname, Date.now() % 100000]);
  });
  page.on("response", (r) => {
    if (r.url().includes(":49544"))
      seen.push(["res", new URL(r.url()).pathname, r.status(), Date.now() % 100000]);
  });
  await page.goto(`${R.bench("fix-w8h-own-devices-rest-c").uiUrl}/settings`);
  await page.waitForTimeout(2500);
  console.log(JSON.stringify(seen.slice(0, 30)));
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
