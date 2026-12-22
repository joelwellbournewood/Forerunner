// R5a-02 evidence: the project's budget as the app shows it (Settings, and GET /projects/:id).
// Usage: FRBENCH_ROOT=... node r5-budget-shot.cjs <bench> <projectId> <outDir>
const fs = require("node:fs");
const path = require("node:path");
const R = require("/tmp/frbench/audit-fix/scripts/bench/recorder.cjs");
const [bench, projectId, outDir] = process.argv.slice(2);
(async () => {
  fs.mkdirSync(outDir, { recursive: true });
  const proj = await R.api(bench, "GET", `/projects/${encodeURIComponent(projectId)}`);
  const body = proj.body && typeof proj.body === "object" ? proj.body : {};
  const p = body.project ?? body;
  const { browser, page } = await R.openApp(bench, { path: "/settings" });
  await page.waitForTimeout(2500);
  const lab = page.getByText("Project budget", { exact: false }).first();
  if (await lab.count()) await lab.scrollIntoViewIfNeeded();
  await page.screenshot({ path: path.join(outDir, "settings-project-budget.png"), fullPage: true });
  const text = await page.evaluate(() => document.querySelector("main")?.innerText ?? document.body.innerText);
  const lines = text.split("\n").filter((l) => /budget/i.test(l));
  const out = { status: proj.status, name: p.name, budget_usd_micro: p.budget_usd_micro ?? p.budgetUsdMicro ?? null, budgetKeys: Object.keys(p).filter((k) => /budget/i.test(k)), settingsBudgetLines: lines };
  fs.writeFileSync(path.join(outDir, "project-budget.json"), JSON.stringify(out, null, 1));
  console.log(JSON.stringify(out));
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
