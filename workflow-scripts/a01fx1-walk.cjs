// A01 fix-up 1 walk on bench a01-fixup1: a CHF typed with three decimals in the places the review
// found taking it: a monthly job's "Budget for the run (CHF)" (calibration and the handover test)
// and the Claude subscription allowance (the page and its route, then 160.01 kept across a daemon
// restart). The phone has no state service on the bench: its fields are covered by the component
// tests (mobile-remote.test.tsx, mobile-intent.test.ts).
// Usage: node a01fx1-walk.cjs <repo> <bench> <label>
const path = require("node:path");
const fs = require("node:fs");
const { execFileSync } = require("node:child_process");
const [repo, NAME, LABEL] = process.argv.slice(2);
const R = require(path.join(repo, "scripts/bench/recorder.cjs"));
const SENTENCE = "A CHF amount has at most two decimals, like 0.01 or 0.02.";
const results = [];
const check = (name, ok, detail) => {
  results.push({ name, ok: !!ok, detail });
  console.log(`[a01fx1 ${LABEL}] ${ok ? "ok  " : "FAIL"} ${name}: ${String(detail).slice(0, 400)}`);
};

(async () => {
  const b = R.bench(NAME);
  // A project, so its monthly handover test is listed in Settings.
  await R.api(NAME, "POST", "/projects", { name: `Fix-up walk ${LABEL}`, goal: "A page of prices" });
  let { browser, page } = await R.openApp(NAME);
  try {
    await R.skipSetup(page).catch(() => undefined);
    const settings = async () => {
      await page.goto(`${b.uiUrl}/settings#other-settings`, { waitUntil: "domcontentloaded" });
      await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => undefined);
      await page.waitForTimeout(800);
    };

    // 1-2. The monthly jobs' run budget: 0.015 says the sentence under the field, Apply stays off.
    for (const [key, label] of [
      ["human.calibration", "calibration"],
      ["project.handover", "handover"],
    ]) {
      await settings();
      const row = page.locator(`[data-testid="setting-row"][data-key="${key}"]`).first();
      if ((await row.count()) === 0) {
        check(`${label}: row listed`, false, "no row");
        continue;
      }
      await row.scrollIntoViewIfNeeded();
      await row.getByTestId("setting-change").click();
      const dialog = page.getByTestId("setting-dialog");
      const enabled = dialog.getByTestId("setting-field-enabled");
      if ((await enabled.count()) > 0 && !(await enabled.isChecked())) await enabled.check();
      const run = dialog.getByTestId("setting-field-budget_chf");
      await run.fill("0.015");
      await page.waitForTimeout(300);
      await R.step(page, `${LABEL}-${label}-run-budget-0.015`);
      const problem = dialog.getByTestId("setting-field-budget_chf-problem");
      const said = (await problem.count()) > 0 ? await problem.textContent() : "(nothing said)";
      check(`${label}: 0.015 says the sentence under the field`, said === SENTENCE, said);
      check(
        `${label}: Apply stays off`,
        await dialog.getByTestId("setting-apply").isDisabled(),
        "disabled",
      );
      await run.fill("8,50");
      await page.waitForTimeout(300);
      check(
        `${label}: 8,50 is taken (no sentence, Apply on)`,
        (await problem.count()) === 0 && (await dialog.getByTestId("setting-apply").isEnabled()),
        "8,50",
      );
      await R.step(page, `${LABEL}-${label}-run-budget-8,50`);
      await page.keyboard.press("Escape");
    }

    // 3. The subscription allowance on the page: 160.005 says the sentence, Save stays off.
    await page.goto(`${b.uiUrl}/settings#plan-allowance`, { waitUntil: "domcontentloaded" });
    await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => undefined);
    await page.waitForTimeout(800);
    const section = page.getByTestId("plan-allowance-section");
    if ((await section.count()) === 0) {
      const adv = page.locator("details").filter({ hasText: "Advanced" }).first();
      if ((await adv.count()) > 0) await adv.locator("summary").first().click();
    }
    await section.scrollIntoViewIfNeeded();
    const before = await R.api(NAME, "GET", "/settings/plan-allowance");
    await section.getByTestId("plan-allowance-input").fill("160.005");
    await page.waitForTimeout(300);
    await R.step(page, `${LABEL}-allowance-160.005`);
    const aProblem = section.getByTestId("plan-allowance-problem");
    const aSaid = (await aProblem.count()) > 0 ? await aProblem.textContent() : "(nothing said)";
    check("allowance: 160.005 says the sentence", aSaid === SENTENCE, aSaid);
    check(
      "allowance: Save stays off",
      await section.getByTestId("plan-allowance-save").isDisabled(),
      "disabled",
    );

    // 4. Its route: 400 validation chf_decimals, nothing kept.
    const raw = await R.apiRaw(NAME, "POST", "/settings/plan-allowance", { chfMonthly: 160.005 });
    const body = typeof raw.body === "string" ? raw.body : JSON.stringify(raw.body ?? raw.json ?? raw);
    check(
      "allowance route: 160.005 is 400 validation chf_decimals",
      raw.status === 400 && body.includes("chf_decimals") && body.includes(SENTENCE),
      `${raw.status} ${body}`,
    );
    const after = await R.api(NAME, "GET", "/settings/plan-allowance");
    check(
      "allowance route: nothing kept",
      JSON.stringify(after.chfMonthly) === JSON.stringify(before.chfMonthly),
      `before ${JSON.stringify(before.chfMonthly)} after ${JSON.stringify(after.chfMonthly)}`,
    );

    // 5. 160,01 on the page is saved as CHF 160.01 and read back after a daemon restart.
    await section.getByTestId("plan-allowance-input").fill("160,01");
    await page.waitForTimeout(300);
    await section.getByTestId("plan-allowance-save").click();
    await page.getByTestId("plan-allowance-saved").waitFor({ timeout: 15_000 });
    const saved = await page.getByTestId("plan-allowance-saved").textContent();
    check("allowance: 160,01 saved", /CHF 160\.01/.test(saved ?? ""), saved);
    await R.step(page, `${LABEL}-allowance-160,01-saved`);
    await browser.close();
    execFileSync("node", [path.join(repo, "scripts/bench/restart-daemon.mjs"), "--name", NAME], {
      stdio: "inherit",
    });
    const reread = await R.api(NAME, "GET", "/settings/plan-allowance");
    check(
      "allowance: CHF 160.01 after a restart",
      reread.chfMonthly === 160.01,
      JSON.stringify(reread.chfMonthly),
    );
    ({ browser, page } = await R.openApp(NAME));
    await page.goto(`${b.uiUrl}/settings#plan-allowance`, { waitUntil: "domcontentloaded" });
    await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => undefined);
    await page.waitForTimeout(800);
    const current = await page.getByTestId("plan-allowance-current").textContent().catch(() => "");
    check("allowance page after the restart says CHF 160.01", /CHF 160\.01/.test(current ?? ""), current);
    await R.step(page, `${LABEL}-allowance-after-restart`);
  } catch (e) {
    check("walk ran to the end", false, e && e.stack ? e.stack : String(e));
  } finally {
    await browser.close().catch(() => undefined);
    const out = path.join(R.bench(NAME).dir ?? `/tmp/frbench/${NAME}`, `a01fx1-${LABEL}-result.json`);
    fs.writeFileSync(out, JSON.stringify(results, null, 1));
    console.log(`[a01fx1 ${LABEL}] ${results.filter((r) => r.ok).length}/${results.length} ok; ${out}`);
    process.exit(results.every((r) => r.ok) ? 0 : 1);
  }
})();
