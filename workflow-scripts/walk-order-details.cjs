// W8f-left-48: the session page's Details, with the task check's left-out line.
"use strict";
const path = require("node:path");
const REPO = "/home/user/Forerunner/.claude/worktrees/wf_a3771eea-0b7-11";
const R = require(path.join(REPO, "scripts/bench/recorder.cjs"));
const NAME = process.argv[2];
(async () => {
  const b = R.bench(NAME);
  const projects = await R.api(NAME, "GET", "/projects");
  const id = projects.find((p) => p.name === "Page").id;
  const sessions = await R.api(NAME, "GET", `/sessions?projectId=${encodeURIComponent(id)}`);
  const sid = (sessions.sessions ?? sessions)[0]?.id;
  const { browser, page } = await R.openApp(NAME, { path: `/sessions/${encodeURIComponent(sid)}` });
  try {
    await page.waitForTimeout(2000);
    await page.getByRole("checkbox", { name: "Details" }).first().check();
    await page.waitForTimeout(1500);
    const text = await R.step(page, "order-left-out-details");
    const line = text.split("\n").find((l) => l.includes("Left out")) ?? "(none)";
    console.log(`[walk] left-out line: ${line}`);
    await page.goto(`${b.uiUrl}/inbox`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(2000);
    const inbox = await R.step(page, "order-left-out-card");
    console.log(`[walk] card: ${inbox.split("\n").filter((l) => /Check the finished|Left out/.test(l)).join(" | ")}`);
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
