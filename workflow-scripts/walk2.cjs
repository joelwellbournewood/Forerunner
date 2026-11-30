const R = require("/home/user/Forerunner/.claude/worktrees/wf_639b5613-dc5-7/scripts/bench/recorder.cjs");
const fs = require("fs");
const [, , bench, label] = process.argv;
(async () => {
  const b = JSON.parse(fs.readFileSync(`/tmp/frbench/${bench}/bench.json`, "utf8"));
  const out = {};
  out.health = await (await fetch(`${b.daemonUrl}/health`)).json();
  const { browser, page } = await R.openApp(bench, { freshProfile: true });
  await page.waitForTimeout(3000);
  try {
    await R.skipSetup(page);
  } catch (e) {
    out.skipErr = String(e).slice(0, 200);
  }
  await page.goto(`${b.uiUrl}/settings`).catch(() => {});
  await page.waitForTimeout(2500);
  const input = page.locator('[data-testid="your-name-input"]');
  out.nameBefore = await input.inputValue();
  await input.fill("Ada Lovelace");
  await page.locator('[data-testid="your-name-save"]').click();
  await page.waitForTimeout(1500);
  out.error = await page
    .locator('[data-testid="your-name-error"]')
    .innerText()
    .catch(() => null);
  out.step = (await R.step(page, `${label}-your-name`)).slice(0, 600);
  const h = { Authorization: `Bearer ${b.token}` };
  out.me = await (await fetch(`${b.daemonUrl}/me`, { headers: h })).json().then((m) => m.name);
  await browser.close();
  console.log(JSON.stringify({ ...out, health: { stateUrl: out.health.stateUrl } }, null, 1));
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
