const { open, shot, tid, text } = require("./lib.cjs");
const clean = (s) => s.replace(/\s+/g, " ").trim();
(async () => {
  const { browser, page } = await open();
  await page.goto(new URL("/inbox", page.url()).href);
  const btn = page.locator('[data-testid="option"]', { hasText: /^Continue \(CHF/ }).first();
  await btn.waitFor({ timeout: 15000 });
  console.log("BUTTON:", clean(await btn.innerText()));
  await btn.click();
  await page.waitForTimeout(1500);
  if (await tid(page, "choice-confirm-yes").count()) { console.log("CONFIRM:", clean(await text(page, "choice-confirm"))); await shot(page, "q-continue-confirm"); await tid(page, "choice-confirm-yes").click(); }
  await page.waitForTimeout(5000);
  console.log("INBOX AFTER:", clean(await page.locator("main").first().innerText()).slice(0, 600));
  await shot(page, "q-continue-done");
  await browser.close().catch(() => {});
})().catch((e) => { console.error("FAILED:", e.message.split("\n")[0]); process.exit(1); });
