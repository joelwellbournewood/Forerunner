// Step 9: lower the monthly cap to CHF 16 in Settings, Basics; read Advanced and Models.
const { open, shot, tid, text } = require("./lib.cjs");
const clean = (s) => s.replace(/\s+/g, " ").trim();
(async () => {
  const { browser, page } = await open();
  await page.goto(new URL("/settings", page.url()).href);
  await tid(page, "settings-basics").waitFor({ timeout: 15000 });
  const row = page.locator('[data-testid="setting-row"]', { hasText: "Monthly spending cap" }).first();
  console.log("ROW before:", clean(await row.innerText()));
  await shot(page, "09b-basics-before");
  await row.locator('[data-testid="setting-change"]').click();
  const input = tid(page, "setting-value");
  await input.waitFor({ timeout: 10000 });
  console.log("DIALOG:", clean(await page.locator('dialog[open]').first().innerText()).slice(0, 600));
  await input.fill("16");
  await shot(page, "09c-cap-typed");
  await tid(page, "setting-apply").click();
  await tid(page, "command-readback").waitFor({ timeout: 15000 });
  console.log("READBACK:", clean(await text(page, "command-readback")));
  console.log("DIALOG2:", clean(await page.locator('dialog[open]').first().innerText()).slice(0, 800));
  await shot(page, "09d-cap-readback");
  await tid(page, "command-yes").click();
  await page.waitForTimeout(2500);
  console.log("AFTER YES:", clean(await page.locator('dialog[open]').first().innerText()).slice(0, 800));
  await shot(page, "09e-cap-done");
  await page.keyboard.press("Escape");
  await page.waitForTimeout(1000);
  await page.reload();
  await tid(page, "settings-basics").waitFor({ timeout: 15000 });
  console.log("ROW after:", clean(await page.locator('[data-testid="setting-row"]', { hasText: "Monthly spending cap" }).first().innerText()));
  console.log("BASICS:", clean(await text(page, "settings-basics")).slice(0, 1500));
  await shot(page, "09f-basics-after");
  await tid(page, "settings-advanced-summary").click();
  await page.waitForTimeout(800);
  for (const label of ["Which Claude does the work", "When work is ready"]) {
    const r = page.locator('[data-testid="setting-row"]', { hasText: label }).first();
    console.log(`ADV ${label}:`, (await r.count()) ? clean(await r.innerText()) : "(no row)");
  }
  console.log("HELPERS:", clean(await text(page, "model-setting-helpers")).slice(0, 1200));
  await shot(page, "09g-advanced");
  await browser.close().catch(() => {});
})().catch((e) => { console.error("FAILED:", e.message.split("\n")[0]); process.exit(1); });
