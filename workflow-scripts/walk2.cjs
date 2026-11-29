const R = require(process.argv[2]);
const name = "fixup-w8-l4-leftovers-chat";
const projectId = process.argv[3];
(async () => {
  const { browser, page } = await R.openApp(name);
  try {
    await page.goto(`${R.bench(name).uiUrl}/projects/${projectId}`);
    await page.waitForTimeout(2000);
    const link = page.getByRole("link", { name: /Project decisions/ }).first();
    const btn = page.getByRole("button", { name: /Project decisions/ }).first();
    console.log("links", await link.count(), "buttons", await btn.count());
    if (await link.count()) {
      console.log("href", await link.getAttribute("href"));
      await link.click();
    } else if (await btn.count()) await btn.click();
    await page.waitForTimeout(3000);
    console.log("url", page.url());
    const text = await R.step(page, "w1-record-opened-from-overview");
    const i = text.indexOf("Answer 1");
    console.log(i >= 0 ? text.slice(Math.max(0, i - 400), i + 200) : text.slice(-800));
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
