"use strict";
// Fixup walk 2: no session page open; the Overview (1280 px) and Home left open while the other
// computer goes quiet: the /events heartbeat's poke turns the bar, Home and Next.
const REPO = "/home/user/Forerunner/.claude/worktrees/wf_d7627aa5-b94-18";
const R = `${REPO}/scripts/bench/recorder.cjs`;
const { openApp, api, until, skipSetup, bench } = require(R);
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const NAME = "fixup-w8f-words-fake";
const HELPER = "/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/other-computer-18.ts";
const S = "/tmp/frbench/fixup-w8f-words-fake-evidence";
const out = {};
const log = (k, v) => {
  out[k] = v;
  console.log(k, JSON.stringify(v));
};
const barText = async (p) =>
  p.locator('[data-testid^="run-indicator-"] [data-testid="run-text"]').allInnerTexts().catch(() => []);
(async () => {
  const b = bench(NAME);
  const { browser, page } = await openApp(NAME);
  try {
    await skipSetup(page);
    const me = await api(NAME, "GET", "/me");
    const project = await api(NAME, "POST", "/projects", { name: "Garden site", goal: "A page" });
    const pid = project.id;
    const made = await api(NAME, "POST", `/projects/${pid}/tasks`, {
      title: "Write the plant list",
      outcome: "plants.md lists the plants",
      acceptanceCriteria: ["it lists"],
      riskTier: 1,
      specialist: "writer",
      status: "ready",
      priority: "high",
    });
    const tid = made.task?.id ?? made.id;
    const setup = JSON.parse(
      execFileSync(process.execPath, ["--import", "tsx", HELPER, "setup", b.home, pid, tid, me.agent.id], {
        cwd: REPO,
        encoding: "utf8",
      }).trim().split("\n").pop(),
    );
    log("setup", setup);
    await page.goto(`${b.uiUrl}/projects/${pid}`, { waitUntil: "domcontentloaded" });
    const home = await page.context().newPage();
    await home.goto(`${b.uiUrl}/`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(4000);
    log("seen_next", await page.getByTestId("next").innerText().catch(() => "(none)"));
    log("seen_bar", await barText(page));
    log("seen_home_bar", await barText(home));
    await page.screenshot({ path: `${S}/50-seen-overview-1280.png`, fullPage: true });
    execFileSync(process.execPath, ["--import", "tsx", HELPER, "gone", b.home], { cwd: REPO, encoding: "utf8" });
    const t0 = Date.now();
    const gardenGone = async (p) => (await barText(p)).some((t) => /Garden site .*last seen at/.test(t));
    await until(async () => gardenGone(page), 40_000, 250, "overview bar gone");
    log("overview_bar_changed_after_ms", Date.now() - t0);
    await until(
      async () => /last seen at/.test(await page.getByTestId("next").innerText().catch(() => "")),
      20_000,
      250,
      "overview next gone",
    );
    log("overview_next_changed_after_ms", Date.now() - t0);
    await until(async () => gardenGone(home), 20_000, 250, "home bar gone");
    log("home_bar_changed_after_ms", Date.now() - t0);
    log("gone_next", await page.getByTestId("next").innerText());
    log("gone_bar", await barText(page));
    log("gone_home_bar", await barText(home));
    await page.screenshot({ path: `${S}/51-gone-overview-1280-left-open.png`, fullPage: true });
    await home.screenshot({ path: `${S}/52-gone-home-left-open.png`, fullPage: true });
    fs.writeFileSync(`${S}/walk2.json`, JSON.stringify(out, null, 1));
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error("WALK FAILED", e);
  fs.writeFileSync(`${S}/walk2.json`, JSON.stringify(out, null, 1));
  process.exit(1);
});
