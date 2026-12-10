const { open, shot, tid, text } = require("./lib.cjs");
const clean = (s) => s.replace(/\s+/g, " ").trim();
(async () => {
  const { browser, page } = await open();
  await page.goto(new URL("/extensions", page.url()).href);
  const row = page.locator('[data-testid="extension"][data-kind="skill"]').filter({ hasText: "kite-house-style" }).first();
  await row.waitFor({ timeout: 15000 });
  const sw = row.locator('[data-testid="extension-toggle"]');
  for (const n of [1, 2]) {
    await sw.click();
    await page.waitForTimeout(2000);
    console.log(`PRESS ${n}: switch "${clean(await sw.innerText())}" aria-checked=${await sw.getAttribute("aria-checked")} | row: ${clean(await row.innerText()).slice(0, 200)}`);
    const live = await page.locator('[role="status"], output, [data-testid$="-notice"]').allInnerTexts();
    console.log("  notices:", live.map(clean).filter(Boolean).join(" | ").slice(0, 300) || "(none)");
    console.log("  header count:", clean(await page.locator("main h1, main h2").first().innerText()).slice(0, 80), "|", clean(await page.locator("main").first().innerText()).match(/\d+ of \d+ enabled/)?.[0]);
    await shot(page, `12e-toggle-${n}`);
  }
  await browser.close().catch(() => {});
})().catch((e) => { console.error("FAILED:", e.message.split("\n")[0]); process.exit(1); });
