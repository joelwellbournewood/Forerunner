const R = require("/home/user/Forerunner/.claude/worktrees/wf_639b5613-dc5-7/scripts/bench/recorder.cjs");
const fs = require("fs");
const [, , bench, label, mode] = process.argv;
(async () => {
  const b = JSON.parse(fs.readFileSync(`/tmp/frbench/${bench}/bench.json`, "utf8"));
  const h = { Authorization: `Bearer ${b.token}`, "Content-Type": "application/json" };
  const out = {};
  out.health = await (await fetch(`${b.daemonUrl}/health`)).json();
  if (mode === "setname") {
    const r = await fetch(`${b.daemonUrl}/setup/profile`, {
      method: "POST",
      headers: h,
      body: JSON.stringify({ name: "Ada" }),
    });
    out.profile = { status: r.status, body: (await r.text()).slice(0, 300) };
  }
  const { browser, page } = await R.openApp(bench, { freshProfile: true });
  await page.waitForTimeout(4000);
  out.first = (await R.step(page, `${label}-first`)).slice(0, 800);
  if (mode === "refused") {
    // Ctrl+K and the navigation: nothing opens, nothing to click.
    await page.keyboard.press("Control+k");
    await page.waitForTimeout(800);
    out.afterCtrlK = (await R.step(page, `${label}-after-ctrl-k`)).slice(0, 800);
    out.paletteOpen = await page.locator('[data-testid="command-palette"]').count();
    out.header = await page.locator('[data-testid="header"]').innerText();
  } else {
    try {
      await R.skipSetup(page);
    } catch (e) {
      out.skipErr = String(e).slice(0, 200);
    }
    await page.goto(`${b.uiUrl}/settings`).catch(() => {});
    await page.waitForTimeout(3000);
    out.settings = (await R.step(page, `${label}-settings`)).slice(0, 1500);
  }
  await browser.close();
  console.log(JSON.stringify(out, null, 1));
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
