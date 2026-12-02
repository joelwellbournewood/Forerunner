"use strict";
const WT = "/home/user/Forerunner/.claude/worktrees/wf_d7627aa5-b94-12";
const { openApp, step, api } = require(`${WT}/scripts/bench/recorder.cjs`);
const NAME = process.argv[2] ?? "fixup-w8g-start-tail";
(async () => {
  const { browser, page } = await openApp(NAME);
  const base = new URL(page.url()).origin;
  const projects = await api(NAME, "GET", "/projects");
  const list = Array.isArray(projects) ? projects : (projects.projects ?? []);
  const p = list[0];
  console.log(JSON.stringify({ id: p?.id, name: p?.name, n: list.length }));
  await page.goto(`${base}/projects/${p.id}`);
  await page.waitForTimeout(4000);
  const t = await step(page, "debug project page");
  console.log(t.slice(0, 1500));
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
