// Step 11: project budget CHF 12 and session budget CHF 3 by chat, each confirmed with Yes.
const { open, shot, tid, text } = require("./lib.cjs");
const clean = (s) => s.replace(/\s+/g, " ").trim();
const LINES = ["set the project budget for Kite club season to 12 francs", "set the session budget for Kite club season to 3 francs"];
(async () => {
  const { browser, page } = await open();
  if (!/\/projects\//.test(page.url())) throw new Error("not on the project page: " + page.url());
  await page.getByRole("link", { name: "Chat", exact: true }).or(page.getByRole("tab", { name: "Chat", exact: true })).first().click();
  const input = page.locator('input[aria-label="Chat message"]').first();
  await input.waitFor({ timeout: 15000 });
  for (const [i, line] of LINES.entries()) {
    const yesBefore = await tid(page, "confirm-yes").count();
    await input.fill(line);
    await input.press("Enter");
    await page.waitForFunction((n) => document.querySelectorAll('[data-testid="confirm-yes"]').length > n, yesBefore, { timeout: 60000 });
    const pend = page.locator('[data-testid="pending-confirmation"]').last();
    console.log(`READBACK ${i + 1}:`, clean(await pend.innerText()));
    await shot(page, `11${"ab"[i]}-readback`);
    await tid(page, "confirm-yes").last().click();
    await page.waitForTimeout(4000);
    const log = clean(await page.locator("main").first().innerText());
    console.log(`AFTER YES ${i + 1}:`, log.slice(Math.max(0, log.lastIndexOf(line.slice(0, 20)) - 10)).slice(0, 700));
    await shot(page, `11${"ab"[i]}-done`);
  }
  await browser.close().catch(() => {});
})().catch((e) => { console.error("FAILED:", e.message.split("\n")[0]); process.exit(1); });
