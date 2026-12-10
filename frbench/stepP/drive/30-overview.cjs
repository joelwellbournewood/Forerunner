const { open, shot } = require("./lib.cjs");
const clean = (s) => s.replace(/\s+/g, " ").trim();
(async () => {
  const { browser, page } = await open();
  await page.goto(new URL("/projects/01a25e7f-7aa7-73df-84e2-c320a10f4daa", page.url()).href);
  await page.waitForTimeout(3000);
  const t = clean(await page.locator("main").first().innerText());
  console.log(t.slice(0, 5000));
  const rows = await page.locator('[data-testid="pr-merge-first"]').allInnerTexts().catch(() => []);
  console.log("MERGE-FIRST LINES:", JSON.stringify(rows));
  await page.screenshot({ path: "/tmp/frbench/stepP/shots/30-overview-full.png", fullPage: true });
  await browser.close().catch(() => {});
})().catch((e) => { console.error("FAILED:", e.message.split("\n")[0]); process.exit(1); });
