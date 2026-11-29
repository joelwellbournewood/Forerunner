// Review walk, part 2: Bob's Overview open; Ada (on GitHub) opens her pull request and writes her
// status comment; Bob's Overview is watched without a reload at 0 s, ~30 s, ~60 s, ~90 s.
const R = require("/home/user/Forerunner/.claude/worktrees/wf_028deb88-6e0-2/scripts/bench/recorder.cjs");
const fs = require("node:fs");
const { execFileSync } = require("node:child_process");
const N = "review-w8-github-feed";
const S = "/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad";
const state = JSON.parse(fs.readFileSync(`${S}/walk-state.json`, "utf8"));
const TSX = "/home/user/Forerunner/.claude/worktrees/wf_028deb88-6e0-2/node_modules/.bin/tsx";
const ada = (step) =>
  execFileSync(TSX, [`${S}/ada.ts`, step], { encoding: "utf8", cwd: "/home/user/Forerunner/.claude/worktrees/wf_028deb88-6e0-2" });

(async () => {
  const { browser, page } = await R.openApp(N, { freshProfile: true });
  try {
    await R.skipSetup(page).catch(() => undefined);
    const url = `${R.bench(N).uiUrl.replace(/\/$/, "")}/projects/${state.pid}`;
    await page.goto(url);
    await page.waitForTimeout(3000);
    await R.step(page, "bob-overview-before-ada");
    console.log(ada("open"));
    console.log(ada("comment"));
    const t0 = Date.now();
    const snap = async (label) => {
      const txt = await R.step(page, label, { fullPage: true });
      const block = await page.locator('[data-testid="on-github"]').count();
      console.log(`${label} at ${Math.round((Date.now() - t0) / 1000)} s: block=${block}`);
      return txt;
    };
    await snap("bob-overview-0s");
    await page.waitForTimeout(30_000);
    await snap("bob-overview-30s");
    await page.waitForTimeout(32_000);
    await snap("bob-overview-62s");
    await page.waitForTimeout(30_000);
    const txt = await snap("bob-overview-92s");
    fs.writeFileSync(`${S}/overview-92s.txt`, txt ?? "");
    // The Inbox (Updates).
    await page.goto(`${R.bench(N).uiUrl.replace(/\/$/, "")}/inbox`);
    await page.waitForTimeout(3000);
    await R.step(page, "bob-inbox-after-ada", { fullPage: true });
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
