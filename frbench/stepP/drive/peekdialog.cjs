const { open, shot } = require("./lib.cjs");
const clean = (s) => s.replace(/\s+/g, " ").trim();
(async () => {
  const { browser, page } = await open();
  console.log("URL:", page.url());
  const d = page.locator("dialog[open]");
  console.log("DIALOG:", (await d.count()) ? clean(await d.first().innerText()).slice(0, 1500) : "(none)");
  console.log("NOTICE:", clean(await page.locator('[data-testid="find-skills-notice"]').allInnerTexts().then((a) => a.join(" | "))));
  await shot(page, "36x-peek");
  await browser.close().catch(() => {});
})();
