const R = require("/home/user/Forerunner/.claude/worktrees/wf_318427d6-af4-14/scripts/bench/recorder.cjs");
const name = process.argv[2];
(async () => {
  const b = R.bench(name);
  const { page, close } = await R.openApp(name, { profile: false });
  const out = (s) => console.log(`[tz] ${s}`);
  try {
    await page.goto(`${b.uiUrl}/settings`, { waitUntil: "domcontentloaded" });
    await page.waitForLoadState("networkidle", { timeout: 10000 }).catch(() => {});
    await R.skipSetup(page).catch(() => {});
    await page.waitForTimeout(1500);
    await R.step(page, "tz-01-settings", { settleMs: 1500 });
    out(`Settings texts 'Time zone': ${await page.getByText("Time zone", { exact: true }).count()}`);
    const rows = page.locator('[data-testid="setting-row"][data-key="project.status_issue"]');
    out(`status issue rows: ${await rows.count()}`);
    if (await rows.count()) {
      await page.locator("summary", { hasText: "Advanced" }).first().click();
      await page.waitForTimeout(800);
      await rows.first().scrollIntoViewIfNeeded();
      await rows.first().getByTestId("setting-change").click();
      const dlg = page.getByTestId("setting-dialog");
      await dlg.waitFor();
      out(`dialog heading: ${await dlg.getByRole("heading").first().innerText()}`);
      await R.step(page, "tz-02-status-dialog", { settleMs: 800 });
      await page.keyboard.press("Escape");
      await page.waitForTimeout(500);
    }
    out(`'Accounts and keys' headings: ${await page.locator("h3", { hasText: "Accounts and keys" }).count()}`);
    const open = page.getByText("Open the setup assistant", { exact: true });
    out(`Open the setup assistant buttons: ${await open.count()}`);
    await open.first().click();
    await page.waitForTimeout(1500);
    await R.step(page, "tz-03-assistant-opened", { settleMs: 500 });
    let tries = 0;
    while (!(await page.getByTestId("setup-timezone").count()) && tries < 5) {
      const back = page.getByRole("button", { name: "Back", exact: true });
      if (!(await back.count())) break;
      await back.first().click();
      await page.waitForTimeout(800);
      tries++;
    }
    out(`Back presses to reach the Time zone field: ${tries}`);
    const tz = page.getByTestId("setup-timezone");
    out(`time zone field present: ${await tz.count()}, value: ${await tz.inputValue().catch(() => "?")}`);
    await R.step(page, "tz-04-first-step", { settleMs: 500 });
    await tz.fill("Asia/Tokyo");
    await page.getByTestId("setup-next").click();
    await page.waitForTimeout(1500);
    const me = await R.api(name, "GET", "/me");
    out(`me.timezone after Continue: ${me.timezone}`);
    await R.step(page, "tz-05-after-continue", { settleMs: 500 });
  } catch (e) {
    out(`error: ${e.stack || e.message}`);
  } finally {
    await close();
  }
})();
