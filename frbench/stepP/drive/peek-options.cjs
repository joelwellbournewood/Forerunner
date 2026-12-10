const { open, tid } = require("./lib.cjs");
(async () => {
  const { browser, page } = await open();
  console.log("url", page.url());
  console.log("options:", (await tid(page, "option").allInnerTexts()).join(" | "));
  console.log("in card:", await tid(page, "intake-card").first().locator('[data-testid="option"]').count());
  await browser.close().catch(() => {});
})();
