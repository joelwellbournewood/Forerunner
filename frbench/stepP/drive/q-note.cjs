const { open, shot, tid, text } = require("./lib.cjs");
const clean = (s) => s.replace(/\s+/g, " ").trim();
const NOTE = "Do not read whole specifications such as the RFC text file again. You have already read enough. Write docs/calendar-research.md now from what you know, with a link for each point, then finish. Read at most two short pages more, and only to check one point.";
(async () => {
  const { browser, page } = await open();
  await page.goto(new URL("/inbox", page.url()).href);
  await tid(page, "choice-note").first().waitFor({ timeout: 15000 });
  await tid(page, "choice-note").first().fill(NOTE);
  const btn = page.locator('[data-testid="option"]', { hasText: /^Continue \(CHF/ }).first();
  console.log("BUTTON:", clean(await btn.innerText()));
  await shot(page, "23b-q-note");
  await btn.click();
  await page.waitForTimeout(1500);
  if (await tid(page, "choice-confirm-yes").count()) { console.log("CONFIRM:", clean(await text(page, "choice-confirm"))); await tid(page, "choice-confirm-yes").click(); }
  await page.waitForTimeout(4000);
  console.log("INBOX AFTER:", clean(await page.locator("main").first().innerText()).slice(0, 400));
  await browser.close().catch(() => {});
})().catch((e) => { console.error("FAILED:", e.message.split("\n")[0]); process.exit(1); });
