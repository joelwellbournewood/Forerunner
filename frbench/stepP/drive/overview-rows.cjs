const { open } = require("./lib.cjs");
const clean = (s) => s.replace(/\s+/g, " ").trim();
(async () => {
  const { browser, page } = await open();
  await page.goto(new URL("/projects/01a25e7f-7aa7-73df-84e2-c320a10f4daa", page.url()).href);
  await page.waitForTimeout(3000);
  for (const li of await page.locator('li[data-testid="pr-waiting"]').all()) {
    const b = li.locator('[data-testid="pr-merge"]');
    console.log(await li.getAttribute("data-number"), await li.getAttribute("data-merge-state"), "|", clean(await li.innerText()), "| title:", (await b.count()) ? await b.getAttribute("title") : "(no Merge button)");
  }
  await page.goto(new URL("/inbox", page.url()).href); await page.waitForTimeout(2000);
  console.log("INBOX:", clean(await page.locator("main").first().innerText()).slice(0, 500));
  await browser.close().catch(() => {});
})();
