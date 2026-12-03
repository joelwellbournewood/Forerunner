const R = require("/home/user/Forerunner/.claude/worktrees/wf_79365c51-005-14/scripts/bench/recorder.cjs");
const NAME = "review-w8i-redo-minor-a";
(async () => {
  const { browser, page } = await R.openApp(NAME, { path: "/settings" });
  try {
    await page.waitForTimeout(1500);
    await page.getByTestId("settings-advanced-summary").click();
    await page.waitForTimeout(800);
    console.log(await page.locator("[data-testid=setting-row]").evaluateAll((els) => els.map((e) => e.getAttribute("data-key"))));
    console.log((await page.evaluate(() => document.body.innerText)).match(/.{0,80}[Tt]ime zone.{0,80}/g));
    const rows = page.locator('[data-testid="setting-row"][data-key="human.timezone"]');
    console.log("rows", await rows.count());
    for (let i = 0; i < (await rows.count()); i++) {
      const r = rows.nth(i);
      console.log(
        i,
        await r.isVisible(),
        (await r.innerText()).replace(/\n/g, " | "),
        await r.getByTestId("setting-change").count(),
      );
    }
  } finally {
    await browser.close();
  }
})();
