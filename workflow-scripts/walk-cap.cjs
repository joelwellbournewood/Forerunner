// Review walk for w8i-fake-drift (W8i-chf-anchor): the monthly cap and the session budget set in
// Settings as a person does, then the daemon restarted at 1.25 and at 0.70.
//   node walk-cap.cjs <bench> <phase>   phase: setup | read-<label>
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const R = require(path.join(process.env.REPO, "scripts/bench/recorder.cjs"));

const NAME = process.argv[2];
const PHASE = process.argv[3];
const out = path.join(R.bench(NAME).home, "..", "steps", "review-walk.json");
const result = fs.existsSync(out) ? JSON.parse(fs.readFileSync(out, "utf8")) : {};

async function changeSetting(page, key, value, label) {
  await page.goto(`${R.bench(NAME).uiUrl}/settings`, { waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => undefined);
  const row = page.locator(`[data-testid="setting-row"][data-key="${key}"]`).first();
  await row.waitFor({ timeout: 15_000 });
  await row.getByTestId("setting-change").click();
  const dialog = page.getByTestId("setting-dialog");
  await dialog.getByTestId("setting-value").fill(value);
  await R.step(page, `${label} typed`);
  await dialog.getByTestId("setting-apply").click();
  await page.waitForTimeout(800);
  const pending = dialog.getByTestId("command-pending");
  let readback = null;
  if (await pending.count()) {
    readback = await dialog.getByTestId("command-readback").innerText().catch(() => null);
    await R.step(page, `${label} card`);
    await dialog.getByTestId("command-yes").click();
    await page.waitForTimeout(800);
  }
  const sentence = await dialog
    .getByTestId("command-sentence")
    .innerText({ timeout: 10_000 })
    .catch(() => null);
  await R.step(page, `${label} done`);
  const close = dialog.getByTestId("command-close");
  if (await close.count()) await close.first().click();
  return { readback, sentence };
}

async function settingsRows(page) {
  await page.goto(`${R.bench(NAME).uiUrl}/settings`, { waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => undefined);
  await page.locator('[data-testid="setting-row"]').first().waitFor({ timeout: 15_000 });
  const rows = await page.locator('[data-testid="settings-basics"] [data-testid="setting-row"]').all();
  const said = [];
  for (const r of rows) said.push((await r.innerText()).replace(/\s+/g, " ").trim());
  return said;
}

async function startDialog(page, projectId, label, budget) {
  await page.goto(`${R.bench(NAME).uiUrl}/projects/${projectId}`, { waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => undefined);
  await page.getByTestId("start-session").first().click();
  const dialog = page.getByTestId("start-session-dialog");
  await dialog.waitFor({ timeout: 10_000 });
  await page.waitForTimeout(1200);
  const field = dialog.getByLabel("Session budget (CHF)");
  const prefilled = await field.inputValue().catch(() => null);
  const text = await R.step(page, `${label} start dialog`);
  let refusal = null;
  if (budget) {
    await field.fill(budget);
    await page.waitForTimeout(400);
    const err = dialog.getByTestId("start-session-budget-error");
    const errText = (await err.count()) ? await err.innerText() : null;
    // Press Start as the person would.
    const start = dialog.getByRole("button", { name: "Start", exact: true });
    const enabled = (await start.count()) ? await start.isEnabled() : false;
    if (enabled) {
      await start.click();
      await page.waitForTimeout(1500);
    }
    const after = await R.step(page, `${label} start dialog over budget`);
    refusal = { typed: budget, fieldError: errText, startEnabled: enabled, after };
    const cancel = dialog.getByRole("button", { name: "Cancel", exact: true });
    if (await cancel.count()) await cancel.first().click().catch(() => undefined);
  } else {
    const cancel = dialog.getByRole("button", { name: "Cancel", exact: true });
    if (await cancel.count()) await cancel.first().click().catch(() => undefined);
  }
  return { prefilled, text, refusal };
}

(async () => {
  const { browser, page } = await R.openApp(NAME, { viewport: { width: 1300, height: 900 } });
  try {
    await R.skipSetup(page);
    if (PHASE === "setup") {
      const p = await R.api(NAME, "POST", "/projects", { name: "Cap", goal: "A page" });
      await R.api(NAME, "POST", `/projects/${p.id}/tasks`, {
        title: "Write the note",
        outcome: "the note is written",
        acceptanceCriteria: [],
        riskTier: 0,
        priority: "medium",
        status: "ready",
        budgetUsdMicro: 0,
      });
      result.projectId = p.id;
      result.before = { rows: await settingsRows(page) };
      await R.step(page, "settings before");
      result.setMonth = await changeSetting(page, "human.monthly_cap", "100", "monthly cap 100");
      const rows = await settingsRows(page);
      const sessionRow = rows.find((r) => /Budget per session/.test(r));
      result.sessionRowBefore = sessionRow;
      result.setSession = await changeSetting(page, "project.session_cap", "8", "session budget 8");
      result.at080 = { rows: await settingsRows(page) };
      await R.step(page, "settings at 0.80");
      result.at080.dialog = await startDialog(page, p.id, "at 0.80");
      result.at080.me = (await R.api(NAME, "GET", "/me")).monthlyCap;
    } else {
      const label = PHASE.replace(/^read-/, "");
      const r = { rows: await settingsRows(page) };
      await R.step(page, `settings at ${label}`);
      r.dialog = await startDialog(page, result.projectId, `at ${label}`, "100.50");
      r.me = (await R.api(NAME, "GET", "/me")).monthlyCap;
      r.check = await R.api(NAME, "GET", `/projects/${result.projectId}/start-check`);
      r.sessions = (await R.api(NAME, "GET", `/sessions?projectId=${result.projectId}`)).length;
      result[`at${label}`] = { ...r, check: { monthLeft: r.check.monthLeft, sessionBudget: r.check.sessionBudget } };
    }
  } finally {
    fs.writeFileSync(out, JSON.stringify(result, null, 2));
    await browser.close();
  }
  console.log(JSON.stringify(result, null, 2).slice(0, 6000));
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
