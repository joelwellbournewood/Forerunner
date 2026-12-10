// Step 10: New project with the no-push brief on forerunner-sandbox; read the offer; Take it over.
const fs = require("node:fs");
const { open, shot, tid, text } = require("./lib.cjs");
const clean = (s) => s.replace(/\s+/g, " ").trim();
const BRIEF = fs.readFileSync("/tmp/frbench/stepP/drive/brief-nopush.txt", "utf8");
(async () => {
  const { browser, page } = await open();
  await page.goto(new URL("/", page.url()).href);
  await tid(page, "new-project").first().click();
  const dlg = page.locator("dialog[open]").first();
  await dlg.locator('input[name="name"]').waitFor({ timeout: 10000 });
  await dlg.locator('input[name="name"]').fill("Kite club season");
  await dlg.locator('[name="goal"]').fill("A 2027 season page for the kite club, with calendar files and tests, that opens straight from the folder.");
  await dlg.locator('textarea[name="brief"]').fill(BRIEF);
  await dlg.locator('[name="repo"]').fill("https://github.com/joelwellbournewood/forerunner-sandbox");
  const back = await dlg.locator('textarea[name="brief"]').inputValue();
  console.log("BRIEF in box equals file:", back === BRIEF, back.length);
  if (back !== BRIEF) process.exit(3);
  await shot(page, "10c-new-filled");
  const t0 = Date.now();
  await tid(page, "create-project").click();
  await Promise.race([tid(page, "link-offer").waitFor({ timeout: 120000 }), page.waitForURL(/\/projects\//, { timeout: 120000 })]).catch(() => {});
  console.log(`after Create (${Math.round((Date.now() - t0) / 1000)} s) url:`, page.url());
  if (await tid(page, "link-offer").count()) {
    console.log("OFFER SENTENCE:", clean(await text(page, "link-offer-sentence")));
    const det = tid(page, "link-offer").locator("details");
    if (await det.count()) await det.locator("summary").click();
    console.log("OFFER BOX:", clean(await tid(page, "link-offer").innerText()));
    await shot(page, "10d-offer");
    if (!(await tid(page, "offer-take-over").count())) { console.log("NO TAKE-OVER BUTTON"); process.exit(4); }
    const t1 = Date.now();
    await tid(page, "offer-take-over").click();
    await page.waitForURL(/\/projects\//, { timeout: 120000 }).catch(() => {});
    console.log(`after Take it over (${Math.round((Date.now() - t1) / 1000)} s) url:`, page.url());
  }
  await page.waitForTimeout(3000);
  console.log("PROJECT PAGE:", clean(await page.locator("main").first().innerText()).slice(0, 1500));
  await shot(page, "10e-project");
  await browser.close().catch(() => {});
})().catch((e) => { console.error("FAILED:", e.message.split("\n")[0]); process.exit(1); });
