// w8j-quit-wait: screenshots of the Inbox (the two kept Updates) and the project's Overview after
// the walk, with the setup assistant passed ("Set up later"), as a person without keys would.
"use strict";
const REPO = "/home/user/Forerunner/.claude/worktrees/wf_203c4758-f16-3";
const R = require(`${REPO}/scripts/bench/recorder.cjs`);
const name = process.argv[2];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const projects = await R.api(name, "GET", "/projects");
  const project = projects.find((p) => /Notes site/.test(p.name)) || projects[0];
  const { context, page } = await R.openApp(name, { path: "/inbox" });
  try {
    await sleep(1500);
    await R.skipSetup(page);
    await page.goto(`${R.bench(name).uiUrl}/inbox`, { waitUntil: "domcontentloaded" });
    await sleep(2000);
    await R.skipSetup(page);
    await sleep(1000);
    await R.step(page, "after kept updates inbox", { waitMs: 500 });
    await page.goto(`${R.bench(name).uiUrl}/projects/${project.id}`, { waitUntil: "domcontentloaded" });
    await sleep(2000);
    await R.skipSetup(page);
    await sleep(1000);
    await R.step(page, "after project overview", { waitMs: 500 });
  } finally {
    await context.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
