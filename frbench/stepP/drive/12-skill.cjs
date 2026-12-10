// Adapted step 12 (before step 10): add /home/frp/kite-skills as a skill source, search "kite", Fetch kite-house-style.
const { open, shot, tid, text } = require("./lib.cjs");
const clean = (s) => s.replace(/\s+/g, " ").trim();
(async () => {
  const { browser, page } = await open();
  await page.goto(new URL("/extensions", page.url()).href);
  await tid(page, "find-skills").click();
  await tid(page, "find-skills-dialog").waitFor({ timeout: 10000 });
  await tid(page, "skill-source-address").fill("/home/frp/kite-skills");
  await tid(page, "skill-source-add").click();
  await tid(page, "find-skills-notice").waitFor({ timeout: 180000 });
  console.log("ADD NOTICE:", clean(await text(page, "find-skills-notice")));
  console.log("SOURCES:", clean(await text(page, "skill-source")));
  console.log("USE IN:", clean(await text(page, "find-use-in")));
  await shot(page, "12a-source-added");
  await tid(page, "skill-search").fill("kite");
  const t0 = Date.now();
  await tid(page, "skill-search-submit").click();
  const row = page.locator('[data-testid="skill-result"][data-name="kite-house-style"]');
  await Promise.race([
    row.waitFor({ timeout: 420000 }),
    page.getByText("No skill in your sources matches").waitFor({ timeout: 420000 }),
  ]).catch(() => {});
  console.log(`SEARCH took ${Math.round((Date.now() - t0) / 1000)} s`);
  console.log("SOURCES after search:", clean(await text(page, "skill-source")));
  if (!(await row.count())) { console.log("NO RESULT:", clean(await page.locator("dialog[open]").innerText()).slice(0, 1200)); await shot(page, "12b-no-result"); process.exit(2); }
  console.log("RESULT:", clean(await row.innerText()));
  await shot(page, "12b-search");
  await row.locator('[data-testid="skill-fetch"]').click();
  await page.waitForTimeout(500);
  await page.waitForFunction(() => /fetched|could not|refused/i.test(document.querySelector('[data-testid="find-skills-notice"]')?.textContent ?? ""), null, { timeout: 120000 });
  console.log("FETCH NOTICE:", clean(await text(page, "find-skills-notice")));
  console.log("RESULT after:", clean(await row.innerText()));
  await shot(page, "12c-fetched");
  await page.keyboard.press("Escape");
  await page.waitForTimeout(1500);
  console.log("ADDED HEADING:", clean(await text(page, "skills-added-heading")));
  const ext = page.locator('[data-testid="extension"][data-kind="skill"]');
  console.log("SKILL ROWS:", await ext.count());
  for (let i = 0; i < (await ext.count()); i++) console.log(" ROW:", clean(await ext.nth(i).innerText()));
  await shot(page, "12d-extensions");
  await browser.close().catch(() => {});
})().catch((e) => { console.error("FAILED:", e.message.split("\n")[0]); process.exit(1); });
