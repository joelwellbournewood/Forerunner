// Presses Reject on every Site plan card in the Inbox ("Nothing runs; the tasks stay ready"), as a person does.
// Usage: FRBENCH_ROOT=... node r5b-reject-plan.cjs <bench> <outDir> <label>
const fs = require("node:fs");
const path = require("node:path");
const R = require("/tmp/frbench/audit-fix/scripts/bench/recorder.cjs");
const [bench, outDir, label] = process.argv.slice(2);
(async () => {
  fs.mkdirSync(outDir, { recursive: true });
  const { browser, page } = await R.openApp(bench, { path: "/inbox" });
  await page.waitForTimeout(2500);
  let n = 0;
  for (let i = 0; i < 5; i++) {
    const btn = page.getByRole("button", { name: "Reject", exact: true }).first();
    if (!(await btn.count())) break;
    await btn.click();
    n++;
    await page.waitForTimeout(2000);
    const confirm = page.getByRole("button", { name: /^(Reject|Yes, reject)$/ }).first();
    if (await page.getByRole("dialog").count()) {
      await page.screenshot({ path: path.join(outDir, `${label}-reject-dialog-${i}.png`) });
      if (await confirm.count()) await confirm.click();
      await page.waitForTimeout(1500);
    }
  }
  await page.screenshot({ path: path.join(outDir, `${label}-after-reject.png`), fullPage: true });
  const text = await page.evaluate(() => document.querySelector("main")?.innerText ?? "");
  console.log(JSON.stringify({ rejected: n, needsYou: (text.match(/Needs you \((\d+)\)/) ?? [])[1] ?? null }));
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
