const { open, shot, tid, text } = require("./lib.cjs");
(async () => {
  const { browser, page } = await open();
  await tid(page, "sandbox-check").click();
  await page.waitForTimeout(4000);
  console.log("AFTER CHECK AGAIN:", (await text(page, "sandbox-settings")).replace(/\s+/g, " ").slice(0, 700));
  console.log(await shot(page, "09l-sandbox-ready"));
  await browser.close().catch(() => {});
})().catch((e) => { console.error("FAILED:", e.message.split("\n")[0]); process.exit(1); });
