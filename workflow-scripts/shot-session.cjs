"use strict";
const [repo, NAME, LABEL, PROJECT] = process.argv.slice(2);
const R = require(`${repo}/scripts/bench/recorder.cjs`);
(async () => {
  const p = (await R.api(NAME, "GET", "/projects")).find((x) => x.name === PROJECT);
  const s = (await R.api(NAME, "GET", `/sessions?projectId=${p.id}`)).filter(
    (x) => !("planning" in x),
  );
  const { browser, page } = await R.openApp(NAME);
  try {
    await page.waitForTimeout(1000);
    await page.goto(page.url().replace(/(:\d+)\/.*$/, `$1/sessions/${s[0].id}`));
    await page.waitForTimeout(2000);
    const details = page.getByRole("button", { name: /Details/ }).first();
    if (await details.count()) await details.click().catch(() => undefined);
    await page.waitForTimeout(1000);
    const text = await R.step(page, `${LABEL} work session page start line`);
    console.log((/It promised[^\n]*/.exec(text) ?? ["(no start line shown)"])[0]);
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
