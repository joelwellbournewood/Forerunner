const R = require("/home/user/Forerunner/.claude/worktrees/wf_e0037385-0a0-3/scripts/bench/recorder.cjs");
const NAME = "fixup-helpers-visible";
(async () => {
  const b = R.bench(NAME);
  const { browser, page } = await R.openApp(NAME);
  const out = {};
  try {
    await page.goto(`${b.uiUrl}/settings`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(1500);
    const adv = page.getByTestId("settings-advanced-summary");
    if (await adv.count()) await adv.click();
    await page.waitForTimeout(800);
    const row = page.getByTestId("model-settings-row").filter({ hasText: /coder/i }).first();
    const cell = row.getByTestId("model-setting-helpers");
    await cell.scrollIntoViewIfNeeded();
    out.before = await cell.innerText();
    await cell.getByTestId("model-setting-helpers-change").click();
    await page.waitForTimeout(800);
    const dialog = page.getByRole("dialog");
    await dialog.locator("select").first().selectOption("off");
    await dialog.getByTestId("setting-apply").click();
    const done = dialog.getByTestId("command-done");
    await done.waitFor({ timeout: 15000 });
    out.setSentence = await done.getByTestId("command-sentence").innerText();
    await R.step(page, "fx2 settings helpers done");
    await done.getByTestId("command-close").click();
    await page.waitForTimeout(1000);
    out.after = await cell.innerText();
    // Undo from Changes.
    await page.goto(`${b.uiUrl}/changes`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(1500);
    await R.step(page, "fx2 changes before undo");
    const undo = page.getByRole("button", { name: /^Undo/ }).first();
    await undo.click();
    await page.waitForTimeout(800);
    const confirm = page.getByRole("button", { name: /^(Undo|Yes)/ });
    if ((await confirm.count()) > 1) await confirm.last().click().catch(() => undefined);
    await page.waitForTimeout(1500);
    const text = (await R.step(page, "fx2 changes after undo")) ?? "";
    out.undone = text.match(/Undone:[^\n]*/g) ?? [];
  } catch (e) {
    out.error = String(e?.stack ?? e);
  } finally {
    console.log(JSON.stringify(out, null, 2));
    await browser.close();
  }
})();
