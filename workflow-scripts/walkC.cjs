"use strict";
const R = "/home/user/Forerunner/.claude/worktrees/wf_d7627aa5-b94-17/scripts/bench/recorder.cjs";
const { openApp, api, until, skipSetup, bench } = require(R);
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const NAME = "review-w8f-words-fake";
const REPO = "/home/user/Forerunner/.claude/worktrees/wf_d7627aa5-b94-17";
const HELPER = "/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/other-computer.ts";
const S = "/tmp/frbench/review-w8f-words-fake/steps";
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
    await page.goto(`${b.uiUrl}/sessions/${sid}`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(4000);
    const seen = await page.evaluate(() => document.body.innerText);
    fs.writeFileSync(`${S}/30-seen-left-open.txt`, seen);
    await page.screenshot({ path: `${S}/30-seen-left-open.png`, fullPage: true });
    console.log("seen tasks section:", JSON.stringify(await page.getByTestId("session-tasks").innerText().catch(() => "(none)")));
    execFileSync(process.execPath, ["--import", "tsx", HELPER, "gone", b.home], { cwd: REPO, encoding: "utf8" });
    const t0 = Date.now();
    await until(
      async () => /last seen at/.test(await page.evaluate(() => document.body.innerText)),
      20_000,
      500,
      "header gone",
    );
    console.log("header changed after ms", Date.now() - t0);
    await page.waitForTimeout(30_000);
    const after = await page.evaluate(() => document.body.innerText);
    fs.writeFileSync(`${S}/31-gone-left-open-30s-later.txt`, after);
    await page.screenshot({ path: `${S}/31-gone-left-open-30s-later.png`, fullPage: true });
    const sec = await page.getByTestId("session-tasks").innerText().catch(() => "(none)");
    console.log("tasks section after 30s:", JSON.stringify(sec));
    console.log("run bar:", JSON.stringify(after.split("\n").slice(10, 13)));
    console.log(
      "api session tasks:",
      JSON.stringify((await api(NAME, "GET", `/sessions/${sid}/tasks`)).tasks.map((t) => t.here)),
    );
    await page.reload();
    await page.waitForTimeout(3000);
    console.log(
      "tasks section after reload:",
      JSON.stringify(await page.getByTestId("session-tasks").innerText().catch(() => "(none)")),
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error("WALK FAILED", e);
  process.exit(1);
});
