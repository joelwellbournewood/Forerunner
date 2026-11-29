// Review walk for w8-status-read (W8-read-5): Bob's GitHub cut; he presses Start in his app; the
// session page says GitHub's status was not read, with the last good read's age, and goes on.
"use strict";
const fs = require("fs");
const { execFileSync } = require("child_process");
const R = require("/home/user/Forerunner/.claude/worktrees/wf_d8d47626-344-2/scripts/bench/recorder.cjs");
const B = "review-w8-status-read-bob";
const repo = "/home/user/Forerunner/.claude/worktrees/wf_d8d47626-344-2";
const project = JSON.parse(fs.readFileSync("/tmp/frbench/review-w8-status-read/walk1-project.json", "utf8"));

(async () => {
  console.log(execFileSync("node", [`${repo}/scripts/bench/cut.mjs`, B, "github", "off"], { encoding: "utf8" }));
  const { browser, page } = await R.openApp(B);
  try {
    await page.goto(`${R.bench(B).uiUrl}/projects/${project.id}/tasks`);
    await page.waitForTimeout(2000);
    await page.getByTestId("start-session").first().click();
    await page.getByTestId("start-session-dialog").waitFor();
    await R.step(page, "r10-bob-start-github-cut");
    await page.getByTestId("confirm-start-session").click();
    await page.waitForTimeout(2000);
    const sessions = await R.api(B, "GET", `/sessions?projectId=${project.id}`);
    const list = Array.isArray(sessions) ? sessions : sessions.sessions ?? [];
    const latest = list.sort((a, b) => String(b.startedAt ?? b.started_at).localeCompare(String(a.startedAt ?? a.started_at)))[0];
    await R.waitForSession(B, latest.id, 600_000);
    await page.goto(`${R.bench(B).uiUrl}/sessions/${latest.id}`);
    await page.waitForTimeout(3000);
    const text = await R.step(page, "r11-bob-session-github-cut");
    console.log("=== session page ===\n" + text.split("\n").slice(14).join("\n"));
  } finally {
    await browser.close();
    console.log(execFileSync("node", [`${repo}/scripts/bench/cut.mjs`, B, "github", "on"], { encoding: "utf8" }));
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
