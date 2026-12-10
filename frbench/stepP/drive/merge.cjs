const { open, shot } = require("./lib.cjs");
const clean = (s) => s.replace(/\s+/g, " ").trim();
const N = process.argv[2];
const ts = () => new Date().toISOString().slice(11, 23);
(async () => {
  const { browser, page } = await open();
  await page.goto(new URL("/projects/01a25e7f-7aa7-73df-84e2-c320a10f4daa", page.url()).href);
  const b = page.locator(`li[data-testid="pr-waiting"][data-number="${N}"] [data-testid="pr-merge"]`);
  await b.waitFor({ timeout: 15000 });
  console.log(ts(), "ROW:", clean(await page.locator(`li[data-testid="pr-waiting"][data-number="${N}"]`).innerText()), "| title:", await b.getAttribute("title"));
  await b.click();
  console.log(ts(), `PRESSED Merge on #${N}`);
  for (let i = 0; i < 90; i++) { await page.waitForTimeout(2000); const a = clean(await page.locator(`[data-testid="merge-answer"]`).innerText().catch(() => "-")); const e = clean(await page.locator(`[data-testid="merge-error"]`).innerText().catch(() => "")); if (i % 5 === 0 || e) console.log(ts(), "answer:", a, e ? "| ERROR: " + e : ""); if (e || (await page.locator(`li[data-testid="pr-waiting"][data-number="${N}"]`).count()) === 0) break; }
  console.log(ts(), "AFTER:", clean(await page.locator(`li[data-testid="pr-waiting"][data-number="${N}"]`).innerText().catch(() => "(row gone)")), "| answer:", clean(await page.locator('[data-testid="merge-answer"]').innerText().catch(() => "-")));
  await browser.close().catch(() => {});
})().catch((e) => { console.error(ts(), "FAILED:", e.message.split("\n")[0]); process.exit(1); });
