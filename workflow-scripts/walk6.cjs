// Review walk, part 6 (L4i-left-9, -10): Bob cancels his done task "Add the menu to index.html"
// (its pull request stays open), sees Close with its consequence as text, presses Close, then
// reads the Overview's Last result.
const R = require("/home/user/Forerunner/.claude/worktrees/wf_028deb88-6e0-2/scripts/bench/recorder.cjs");
const fs = require("node:fs");
const N = "review-w8-github-feed";
const S = "/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad";
const state = JSON.parse(fs.readFileSync(`${S}/walk-state.json`, "utf8"));

(async () => {
  const tasks = await R.api(N, "GET", `/projects/${state.pid}/tasks`);
  const t = tasks.find((x) => x.title === "Add the menu to index.html");
  const r = await R.apiRaw(N, "POST", `/tasks/${t.id}/transition`, { version: t.version, to: "cancelled" });
  console.log("cancel:", r.status, JSON.stringify(r.body).slice(0, 300));
  const { browser, page } = await R.openApp(N);
  try {
    const ui = R.bench(N).uiUrl.replace(/\/$/, "");
    await page.goto(`${ui}/projects/${state.pid}`);
    await page.waitForTimeout(4000);
    const before = await R.step(page, "bob-overview-cancelled-row", { fullPage: true });
    fs.writeFileSync(`${S}/overview-cancelled.txt`, before ?? "");
    const explain = page.locator('[data-testid="pr-cancelled-close-explain"]');
    console.log("explain count", await explain.count(), (await explain.count()) ? await explain.first().textContent() : "");
    const close = page.locator('[data-testid="pr-cancelled-close"]');
    if (await close.count()) {
      await close.first().click();
      await page.waitForTimeout(5000);
    }
    await page.reload();
    await page.waitForTimeout(4000);
    const after = await R.step(page, "bob-overview-after-close", { fullPage: true });
    fs.writeFileSync(`${S}/overview-closed.txt`, after ?? "");
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
