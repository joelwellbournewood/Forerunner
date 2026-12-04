"use strict";
const R = require(`${process.env.FR_REPO}/scripts/bench/recorder.cjs`);
const [name, label, projectId] = process.argv.slice(2);
(async () => {
  const before = await R.api(name, "GET", `/projects/${projectId}`);
  console.log("before the Overview:", before.statusLine?.text);
  const { context, page } = await R.openApp(name, { path: `/projects/${projectId}` });
  page.setDefaultNavigationTimeout(120_000);
  await R.skipSetup(page).catch(() => undefined);
  await page.goto(`${R.bench(name).uiUrl}/projects/${projectId}`, { waitUntil: "domcontentloaded" });
  await new Promise((r) => setTimeout(r, 4000));
  await R.step(page, `${label} overview done line`, { waitMs: 500 });
  const after = await R.api(name, "GET", `/projects/${projectId}`);
  console.log("after the Overview:", after.statusLine?.text);
  await page.goto(`${R.bench(name).uiUrl}/inbox`, { waitUntil: "domcontentloaded" });
  await new Promise((r) => setTimeout(r, 2000));
  await R.step(page, `${label} inbox`, { waitMs: 500 });
  await context.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
