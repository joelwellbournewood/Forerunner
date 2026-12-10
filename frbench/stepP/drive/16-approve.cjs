const { open, shot, tid, text } = require("./lib.cjs");
const clean = (s) => s.replace(/\s+/g, " ").trim();
(async () => {
  const { browser, page } = await open();
  await page.goto(new URL("/inbox", page.url()).href);
  await tid(page, "intake-card").first().waitFor({ timeout: 15000 });
  await page.locator('[data-testid="option"]', { hasText: "Approve and start" }).first().click();
  await page.waitForTimeout(1500);
  if (await tid(page, "choice-confirm-yes").count()) {
    console.log("CONFIRM:", clean(await text(page, "choice-confirm")));
    await shot(page, "16a-confirm");
    await tid(page, "choice-confirm-yes").click();
  }
  await page.waitForTimeout(6000);
  console.log("INBOX AFTER:", clean(await page.locator("main").first().innerText()).slice(0, 900));
  await shot(page, "16b-after-approve");
  await page.goto(new URL("/projects/01a25e7f-7aa7-73df-84e2-c320a10f4daa", page.url()).href);
  await page.waitForTimeout(4000);
  console.log("HEADER:", clean(await page.locator("header").first().innerText()).slice(0, 300));
  console.log("PROJECT:", clean(await page.locator("main").first().innerText()).slice(0, 1600));
  await shot(page, "16c-project");
  await browser.close().catch(() => {});
})().catch((e) => { console.error("FAILED:", e.message.split("\n")[0]); process.exit(1); });
