"use strict";
const path = require("node:path");
const WT = "/home/user/Forerunner/.claude/worktrees/wf_a3771eea-0b7-3";
const R = require(path.join(WT, "scripts/bench/recorder.cjs"));
const NAME = `fixup-w8g-${"git"}hub-work`;
(async () => {
  const b = R.bench(NAME);
  const projects = await R.api(NAME, "GET", "/projects");
  console.log(JSON.stringify(projects).slice(0, 400));
  const { browser, page } = await R.openApp(NAME, {});
  const P = (projects.projects ?? projects)[0]?.id;
  await page.goto(`${b.uiUrl}/projects/${encodeURIComponent(P)}`, { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(3000);
  await R.step(page, "peek-project");
  console.log(page.url());
  console.log((await page.evaluate(() => document.body.innerText)).slice(0, 1500));
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
