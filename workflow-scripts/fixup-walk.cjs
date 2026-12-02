"use strict";
// Fixup walk (w8f-words-fake fixup): a session page and the Overview left open while the other
// computer goes quiet; Settings' "N active" for the other computer's session.
const REPO = "/home/user/Forerunner/.claude/worktrees/wf_d7627aa5-b94-18";
const R = `${REPO}/scripts/bench/recorder.cjs`;
const { openApp, api, until, skipSetup, bench } = require(R);
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const NAME = "fixup-w8f-words-fake";
const HELPER = "/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/other-computer-18.ts";
const S = "/tmp/frbench/fixup-w8f-words-fake-evidence";
fs.mkdirSync(S, { recursive: true });
const out = {};
const log = (k, v) => {
  out[k] = v;
  console.log(k, JSON.stringify(v));
};
const text = (p) => p.evaluate(() => document.body.innerText);
const barText = async (p) =>
  p
    .locator('[data-testid^="run-indicator-"] [data-testid="run-text"]')
    .first()
    .innerText()
    .catch(() => "(none)");

(async () => {
  const b = bench(NAME);
  const { browser, page } = await openApp(NAME);
  try {
    await skipSetup(page);
    const me = await api(NAME, "GET", "/me");
    const project = await api(NAME, "POST", "/projects", { name: "Bakery site", goal: "A page" });
    const pid = project.id;
    const made = await api(NAME, "POST", `/projects/${pid}/tasks`, {
      title: "Write the bread list",
      outcome: "bread.md lists the breads",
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
      })
        .trim()
        .split("\n")
        .pop(),
    );
    const sid = setup.sessionId;
    log("health_seen", (await api(NAME, "GET", "/health")).activeSessions);
    // Page 1: the session page; page 2: the Overview; page 3: Settings.
    await page.goto(`${b.uiUrl}/sessions/${sid}`, { waitUntil: "domcontentloaded" });
    const overview = await page.context().newPage();
    await overview.setViewportSize({ width: 375, height: 800 });
    await overview.goto(`${b.uiUrl}/projects/${pid}`, { waitUntil: "domcontentloaded" });
    const settings = await page.context().newPage();
    await settings.goto(`${b.uiUrl}/settings`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(4000);
    log("seen_tasks_section", await page.getByTestId("session-tasks").innerText().catch(() => "(none)"));
    log("seen_bar", await barText(page));
    log("seen_overview_next", await overview.getByTestId("next").innerText().catch(() => "(none)"));
    log("seen_overview_bar", await barText(overview));
    log(
      "settings_sessions_line",
      (await text(settings)).split("\n").filter((l) => /active/.test(l)),
    );
    await page.screenshot({ path: `${S}/40-seen-session-page.png`, fullPage: true });
    await overview.screenshot({ path: `${S}/41-seen-overview-375.png`, fullPage: true });
    await settings.screenshot({ path: `${S}/42-settings-0-active.png`, fullPage: true });

    execFileSync(process.execPath, ["--import", "tsx", HELPER, "gone", b.home], { cwd: REPO, encoding: "utf8" });
    const t0 = Date.now();
    await until(async () => /last seen at/.test(await text(page)), 20_000, 250, "header gone");
    log("header_changed_after_ms", Date.now() - t0);
    await until(
      async () => /last seen at/.test(await page.getByTestId("session-tasks").innerText().catch(() => "")),
      10_000,
      250,
      "tasks section gone",
    );
    log("tasks_section_changed_after_ms", Date.now() - t0);
    await until(async () => /last seen at/.test(await barText(page)), 30_000, 250, "session page bar gone");
    log("session_page_bar_changed_after_ms", Date.now() - t0);
    await until(
      async () => /last seen at/.test(await overview.getByTestId("next").innerText().catch(() => "")),
      30_000,
      250,
      "overview next gone",
    );
    log("overview_next_changed_after_ms", Date.now() - t0);
    await until(async () => /last seen at/.test(await barText(overview)), 30_000, 250, "overview bar gone");
    log("overview_bar_changed_after_ms", Date.now() - t0);
    log("gone_tasks_section", await page.getByTestId("session-tasks").innerText());
    log("gone_bar", await barText(page));
    log("gone_overview_next", await overview.getByTestId("next").innerText());
    log("gone_overview_bar", await barText(overview));
    await page.screenshot({ path: `${S}/43-gone-session-page-left-open.png`, fullPage: true });
    await overview.screenshot({ path: `${S}/44-gone-overview-375-left-open.png`, fullPage: true });
    fs.writeFileSync(`${S}/43-gone-session-page-left-open.txt`, await text(page));
    fs.writeFileSync(`${S}/44-gone-overview-375-left-open.txt`, await text(overview));
    log("health_gone", (await api(NAME, "GET", "/health")).activeSessions);
    fs.writeFileSync(`${S}/walk.json`, JSON.stringify(out, null, 1));
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error("WALK FAILED", e);
  fs.writeFileSync(`${S}/walk.json`, JSON.stringify(out, null, 1));
  process.exit(1);
});
