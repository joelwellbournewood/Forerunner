const path = require("node:path");
const R = require(path.join(process.argv[2], "scripts/bench/recorder.cjs"));
const NAME = "fixup-w8i-words-nc";
(async () => {
  for (const width of [1280, 375]) {
    const o = await R.openApp(NAME, { viewport: { width, height: 900 } });
    try {
      await o.page.goto(`${R.bench(NAME).uiUrl}/inbox`);
      await o.page.waitForTimeout(1500);
      await o.page.getByText(/^Answered \(\d+\)$/).first().click();
      await o.page.waitForTimeout(800);
      const text = await o.page.evaluate(() => document.body.innerText);
      console.log(
        width,
        JSON.stringify(text.split("\n").filter((l) => /applied|Who merges|Done:|You answered/.test(l))),
      );
      await R.step(o.page, `inbox answered chat yes refused ${width}`);
    } finally {
      await o.context.close();
      if (o.browser) await o.browser.close();
    }
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
