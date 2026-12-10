const { open, shot } = require("./lib.cjs");
(async () => {
  const { browser, page } = await open();
  console.log("url:", page.url());
  if (process.argv[2]) { await page.goto(new URL(process.argv[2], page.url()).href); await page.waitForTimeout(2500); console.log("now url:", page.url()); }
  console.log("text:", (await page.locator("body").innerText()).replace(/\s+/g, " ").slice(0, 1200));
  if (process.argv[3]) console.log("shot:", await shot(page, process.argv[3]));
  await browser.close().catch(() => {});
})().catch((e) => { console.error("FAILED:", e.message.split("\n")[0]); process.exit(1); });
