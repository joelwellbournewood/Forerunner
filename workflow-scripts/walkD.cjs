"use strict";
const R = "/home/user/Forerunner/.claude/worktrees/wf_d7627aa5-b94-17/scripts/bench/recorder.cjs";
const { openApp, step, api, skipSetup, bench } = require(R);
const fs = require("node:fs");
const NAME = "review-w8f-words-fake";
(async () => {
  const b = bench(NAME);
  const res = JSON.parse(fs.readFileSync("/tmp/frbench/review-w8f-words-fake/walkB-result.json", "utf8"));
  const { browser, page } = await openApp(NAME);
  try {
    await skipSetup(page);
    await page.goto(`${b.uiUrl}/projects/${res.pid}/tasks`);
    await page.waitForTimeout(2000);
    const row = page.locator(`[data-testid="task-row"][data-task-id="${res.tid}"]`);
    console.log("cancel title:", await row.getByTestId("action-cancel").getAttribute("title"));
    await row.getByTestId("action-cancel").click();
    await page.waitForTimeout(800);
    const t = await step(page, "gone task cancel confirm");
    console.log("dialog:", JSON.stringify(t.split("\n").filter((l) => /Cancel|Drops|stop|run/i.test(l)).slice(0, 10)));
    const yes = page.getByRole("button", { name: /^(Yes|Cancel task|Cancel it)/ });
    console.log("buttons:", await page.getByRole("button").allInnerTexts());
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error("WALK FAILED", e);
  process.exit(1);
});
