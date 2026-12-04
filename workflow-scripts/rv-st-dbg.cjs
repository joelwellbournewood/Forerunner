"use strict";
const R = require("/home/user/Forerunner/.claude/worktrees/wf_203c4758-f16-7/scripts/bench/recorder.cjs");
const [name, projectId] = process.argv.slice(2);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const { context, page } = await R.openApp(name, { path: `/projects/${projectId}` });
  await sleep(3000);
  await page.locator("body").click({ position: { x: 5, y: 5 } }).catch(() => undefined);
  await page.keyboard.press("Control+k");
  await sleep(1000);
  const t = await R.step(page, "dbg palette", { settleMs: 1 });
  console.log(t.split("\n").filter((l) => /Start|palette|Search/i.test(l)).slice(0, 20).join("\n"));
  await context.close();
})();
