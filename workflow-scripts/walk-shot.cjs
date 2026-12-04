"use strict";
// node walk-shot.cjs <route> <step name>
const REPO = process.env.FR_REPO;
const R = require(`${REPO}/scripts/bench/recorder.cjs`);
const name = "review-w8j-carried-rest";
(async () => {
  const [route, label] = process.argv.slice(2);
  const { context, page } = await R.openApp(name, { path: route });
  try {
    await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => undefined);
    await new Promise((r) => setTimeout(r, 2000));
    await R.step(page, label, { waitMs: 400 });
    console.log(await page.locator("body").innerText());
  } finally {
    await context.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
