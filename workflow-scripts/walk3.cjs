// Review walk, part 3: Bob reloads (Ada's pull request in Your files?), presses nothing on it;
// carol (read-only) writes a comment with a valid marker; Ada's session ends (Last session line);
// Bob's Overview and Inbox are watched without a reload.
const R = require("/home/user/Forerunner/.claude/worktrees/wf_028deb88-6e0-2/scripts/bench/recorder.cjs");
const fs = require("node:fs");
const { execFileSync } = require("node:child_process");
const N = "review-w8-github-feed";
const S = "/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad";
const state = JSON.parse(fs.readFileSync(`${S}/walk-state.json`, "utf8"));
const TSX = "/home/user/Forerunner/.claude/worktrees/wf_028deb88-6e0-2/node_modules/.bin/tsx";
const ada = (step) =>
  execFileSync(TSX, [`${S}/ada.ts`, step], {
    encoding: "utf8",
    cwd: "/home/user/Forerunner/.claude/worktrees/wf_028deb88-6e0-2",
  });

(async () => {
  const { browser, page } = await R.openApp(N);
  try {
    const ui = R.bench(N).uiUrl.replace(/\/$/, "");
    await page.goto(`${ui}/projects/${state.pid}`);
    await page.waitForTimeout(4000);
    const t = await R.step(page, "bob-overview-reloaded", { fullPage: true });
    fs.writeFileSync(`${S}/overview-reloaded.txt`, t ?? "");
    const other = await page.locator('[data-testid="pr-other"]').count();
    const otherButtons = await page.locator('[data-testid="pr-other"] button').count();
    console.log("pr-other rows", other, "buttons in them", otherButtons);
    const listing = await R.api(N, "GET", `/projects/${state.pid}/pull-requests`);
    console.log(
      "listing",
      JSON.stringify(listing.waiting.map((w) => [w.number, w.kind, w.by, w.merge?.canMerge, w.merge?.sentence])),
    );
    const refused = await R.apiRaw(N, "POST", `/projects/${state.pid}/pull-requests/${state.adaPr}/merge`, {});
    console.log("merge of ada's pr:", refused.status, JSON.stringify(refused.body).slice(0, 300));
    console.log(ada("carol"));
    console.log(ada("lastsession"));
    const t0 = Date.now();
    await page.waitForTimeout(35_000);
    await R.step(page, "bob-overview-after-ada-session-35s", { fullPage: true });
    await page.waitForTimeout(35_000);
    const t2 = await R.step(page, "bob-overview-after-ada-session-70s", { fullPage: true });
    fs.writeFileSync(`${S}/overview-70s.txt`, t2 ?? "");
    console.log("waited", Math.round((Date.now() - t0) / 1000), "s");
    await page.goto(`${ui}/inbox`);
    await page.waitForTimeout(3000);
    const ib = await R.step(page, "bob-inbox-after-ada-session", { fullPage: true });
    fs.writeFileSync(`${S}/inbox-2.txt`, ib ?? "");
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
