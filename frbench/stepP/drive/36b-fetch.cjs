const { open, shot } = require("./lib.cjs");
const clean = (s) => s.replace(/\s+/g, " ").trim();
const ts = () => new Date().toISOString().slice(11, 19);
(async () => {
  const { browser, page } = await open();
  const row = page.locator('[data-testid="skill-result"][data-name="kite-tests"]');
  const btn = row.locator('[data-testid="skill-fetch"]');
  console.log(ts(), "BUTTON:", await btn.count(), await btn.first().isEnabled().catch(() => "?"), clean(await btn.first().innerText().catch(() => "-")));
  await btn.first().click();
  console.log(ts(), "clicked");
  for (let i = 0; i < 30; i++) {
    await page.waitForTimeout(2000);
    const n = clean(await page.locator('[data-testid="find-skills-notice"]').allInnerTexts().then((a) => a.join(" | ")));
    const r = clean(await row.innerText().catch(() => "-"));
    if (i % 3 === 0 || n) console.log(ts(), "notice:", n || "(none)", "| row:", r.slice(-60));
    if (n) break;
  }
  const errs = await page.locator('[role="alert"]').allInnerTexts();
  console.log(ts(), "ALERTS:", JSON.stringify(errs).slice(0, 600));
  await shot(page, "36e-fetch");
  await browser.close().catch(() => {});
})();
