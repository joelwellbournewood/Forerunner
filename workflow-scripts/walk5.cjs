// Review walk, part 5: after a daemon restart, Bob opens his Overview again and waits; the feed
// must tell nothing again (one first-writer line, one session line).
const R = require("/home/user/Forerunner/.claude/worktrees/wf_028deb88-6e0-2/scripts/bench/recorder.cjs");
const fs = require("node:fs");
const N = "review-w8-github-feed";
const S = "/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad";
const state = JSON.parse(fs.readFileSync(`${S}/walk-state.json`, "utf8"));

(async () => {
  const { browser, page } = await R.openApp(N);
  try {
    const ui = R.bench(N).uiUrl.replace(/\/$/, "");
    await page.goto(`${ui}/projects/${state.pid}`);
    await page.waitForTimeout(40_000);
    const ov = await R.step(page, "bob-overview-after-restart", { fullPage: true });
    fs.writeFileSync(`${S}/overview-restart.txt`, ov ?? "");
    const inbox = await R.api(N, "GET", "/inbox");
    const msgs = (inbox.messages ?? []).map((m) => m.body);
    console.log(JSON.stringify(msgs.filter((b) => /Forerunner/.test(b)), null, 1));
    // The header after a restart, before and after the Overview listed the pull requests.
    const card = await R.api(N, "GET", `/projects/${state.pid}`);
    console.log("header:", card.statusLine?.text);
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
