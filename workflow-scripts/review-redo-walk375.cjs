// 375 px look at the Overview, the Start dialog and the session page of the review bench.
"use strict";
const path = require("node:path");
const R = require(path.join(process.env.REPO, "scripts/bench/recorder.cjs"));
const NAME = process.argv[2];
const PROJECT = process.argv[3];
const SESSION = process.argv[4];
(async () => {
  const b = R.bench(NAME);
  const { browser, page } = await R.openApp(NAME, { viewport: { width: 375, height: 812 } });
  try {
    await page.goto(`${b.uiUrl}/projects/${encodeURIComponent(PROJECT)}`, { waitUntil: "domcontentloaded" });
    await page.getByTestId("summary").waitFor({ timeout: 20_000 });
    await page.waitForTimeout(2000);
    await R.step(page, "g 375 overview kept work gone");
    await page.getByTestId("start-session").first().click();
    await page.getByTestId("start-session-dialog").waitFor({ timeout: 10_000 });
    await page.waitForTimeout(1500);
    await R.step(page, "g 375 start dialog kept work gone");
    await page.keyboard.press("Escape");
    await page.goto(`${b.uiUrl}/sessions/${encodeURIComponent(SESSION)}`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(3000);
    const meter = page.getByTestId("session-spend").first();
    console.log("meter title:", await meter.getAttribute("title"));
    const titles = await page
      .locator("[title]")
      .evaluateAll((els) => els.map((e) => e.getAttribute("title") ?? "").filter((t) => /USD|CHF/.test(t)));
    console.log("money titles:", JSON.stringify(titles));
    await R.step(page, "g 375 session page");
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
