const R = require("/home/user/Forerunner/.claude/worktrees/wf_639b5613-dc5-5/scripts/bench/recorder.cjs");
const N = "review-w8f-start-money";
(async () => {
  const { browser, page } = await R.openApp(N);
  try {
    await page.goto(`${R.bench(N).uiUrl}/settings`);
    await page.waitForTimeout(1500);
    await page.locator("details summary").filter({ hasText: "Advanced" }).first().click();
    await page.waitForTimeout(800);
    const rows = page.locator('[data-testid="setting-row"][data-key="project.start_by_itself"]');
    const n = await rows.count();
    for (let i = 0; i < n; i++) console.log("ROW:", (await rows.nth(i).innerText()).replace(/\n/g, " | "));
    await rows.first().scrollIntoViewIfNeeded().catch(() => undefined);
    await R.step(page, "rv-09-settings-advanced-when-work-is-ready");
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
