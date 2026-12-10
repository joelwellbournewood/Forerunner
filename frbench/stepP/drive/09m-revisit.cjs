const { open, shot, tid, text } = require("./lib.cjs");
(async () => {
  const { browser, page } = await open();
  await page.locator('a', { hasText: "Home" }).first().click();
  await page.waitForTimeout(1500);
  await page.locator('a[href="/settings"]').first().click();
  await tid(page, "sandbox-settings").waitFor({ timeout: 15000 });
  await page.waitForTimeout(2000);
  console.log("REVISIT:", (await text(page, "sandbox-settings")).replace(/\s+/g, " ").slice(0, 500));
  await tid(page, "sandbox-settings").scrollIntoViewIfNeeded();
  console.log(await shot(page, "09m-sandbox-ready"));
  await browser.close().catch(() => {});
})().catch((e) => { console.error("FAILED:", e.message.split("\n")[0]); process.exit(1); });
