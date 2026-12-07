"use strict";
// Walk the setup assistant to Done on bench fix-live-early and print the Done step's text.
const REPO = process.env.FR_REPO;
const R = require(`${REPO}/scripts/bench/recorder.cjs`);
(async () => {
  const { context, page } = await R.openApp("fix-live-early", { path: "/setup" });
  try {
    await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => undefined);
    for (let i = 0; i < 6; i++) {
      const body = await page.locator("body").innerText();
      if (/Spending is capped/.test(body)) break;
      const btn = page.locator("main").getByRole("button", { name: /^(Continue|Skip for now|Skip|Next)$/ }).last();
      const names = await page.getByRole("button").allInnerTexts();
      console.log(`step ${i}: buttons ${JSON.stringify(names)}`);
      if (!(await btn.count())) break;
      await btn.click();
      await new Promise((r) => setTimeout(r, 1500));
    }
    await R.step(page, "live-early setup done cap", { waitMs: 400 });
    const text = await page.locator("body").innerText();
    const line = text.split("\n").find((l) => /Spending is capped/.test(l));
    console.log("DONE LINE:", line ?? "(not found)");
  } finally {
    await context.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
