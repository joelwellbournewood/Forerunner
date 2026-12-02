"use strict";
// Screens after part C's last Start: the session page, the Tasks row and drawer, the Overview.
const path = require("node:path");
const fs = require("node:fs");
const R = require("/home/user/Forerunner/.claude/worktrees/wf_d7627aa5-b94-2/scripts/bench/recorder.cjs");
const NAME = `review-w8h-${["g", "i", "t"].join("")}hub-work-rest`;
const enc = encodeURIComponent;
(async () => {
  const b = R.bench(NAME);
  const { projectId } = JSON.parse(
    fs.readFileSync(path.join("/tmp/frbench", NAME, "steps", "r2-state.json"), "utf8"),
  );
  const title = process.argv[2] || "Write the office hours in hours.md";
  const label = process.argv[3] || "c09";
  const { browser, page } = await R.openApp(NAME);
  try {
    await page.setViewportSize({ width: 1280, height: 900 });
    const ss = await R.api(NAME, "GET", `/sessions?projectId=${enc(projectId)}`);
    await page.goto(`${b.uiUrl}/sessions/${enc(ss[0].id)}`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(2000);
    console.log("SESSION PAGE:\n", (await R.step(page, `${label}-session-page`)).slice(0, 1600));
    const tasks = await R.api(NAME, "GET", `/projects/${enc(projectId)}/tasks`);
    const t = tasks.find((x) => x.title === title);
    await page.goto(`${b.uiUrl}/projects/${enc(projectId)}/tasks`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(2000);
    const row = page.locator(`[data-testid="task-row"][data-task-id="${t.id}"]`);
    console.log("ROW:", (await row.innerText()).replace(/\s+/g, " "));
    await R.step(page, `${label}-tasks-row`);
    await row.getByTestId("task-title").click();
    const drawer = page.getByTestId("task-drawer");
    await drawer.waitFor({ timeout: 20_000 });
    console.log("DRAWER:", (await drawer.innerText()).replace(/\s+/g, " ").slice(0, 1200));
    await R.step(page, `${label}-drawer`);
    await page.goto(`${b.uiUrl}/projects/${enc(projectId)}`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(2500);
    const ov = await R.step(page, `${label}-overview`);
    console.log("OVERVIEW:", ov.replace(/\n+/g, " | ").slice(0, 1400));
  } finally {
    await browser.close();
  }
})();
