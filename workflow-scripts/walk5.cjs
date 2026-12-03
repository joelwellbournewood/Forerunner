// Review walk, stage 5: the app opened while the background service has not answered yet
// (/health held): what the person sees instead of a blank window; then the answer arrives.
const R = require("/home/user/Forerunner/.claude/worktrees/wf_79365c51-005-14/scripts/bench/recorder.cjs");
const fs = require("node:fs");
const NAME = "review-w8i-redo-minor-a";
const OUT = "/tmp/frbench/review-w8i-redo-minor-a/walk5.json";
(async () => {
  const out = {};
  const { browser, context, page } = await R.openApp(NAME, { path: "/settings" });
  const held = [];
  try {
    await context.route(/\/health(\?|$)/, (route) => {
      held.push(route);
    });
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForTimeout(2500);
    out.heldCount = held.length;
    out.loading = await page.getByTestId("shell-loading").count();
    out.bodyText = (await page.evaluate(() => document.body.innerText)).slice(0, 400);
    out.step = await R.step(page, "app-opening-service-not-answered");
    await context.unroute(/\/health(\?|$)/);
    for (const r of held) await r.continue().catch(() => undefined);
    await page.waitForTimeout(3000);
    out.after = (await page.evaluate(() => document.body.innerText)).slice(0, 300);
    out.afterStep = await R.step(page, "app-after-service-answers");
  } finally {
    fs.writeFileSync(OUT, JSON.stringify(out, null, 2));
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
