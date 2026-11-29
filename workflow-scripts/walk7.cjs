// Review walk, part 7: Bob's Overview at 375 px (the 'On GitHub' block and Ada's row).
const R = require("/home/user/Forerunner/.claude/worktrees/wf_028deb88-6e0-2/scripts/bench/recorder.cjs");
const fs = require("node:fs");
const N = "review-w8-github-feed";
const S = "/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad";
const state = JSON.parse(fs.readFileSync(`${S}/walk-state.json`, "utf8"));
(async () => {
  const { browser, page } = await R.openApp(N);
  try {
    await page.setViewportSize({ width: 375, height: 900 });
    const ui = R.bench(N).uiUrl.replace(/\/$/, "");
    await page.goto(`${ui}/projects/${state.pid}`);
    await page.waitForTimeout(4000);
    await page.locator('[data-testid="on-github"]').scrollIntoViewIfNeeded().catch(() => undefined);
    await R.step(page, "bob-overview-375-on-github");
    await page.locator('[data-testid="prs-other"]').scrollIntoViewIfNeeded().catch(() => undefined);
    await R.step(page, "bob-overview-375-ada-row");
    const sw = await page.evaluate(() => document.documentElement.scrollWidth);
    console.log("scrollWidth", sw);
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
