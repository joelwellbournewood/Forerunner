// Step 36 (no push): Check for updates; Find skills "kite"; Fetch kite-tests; Use in: the tester and the critic only.
const { open, shot, tid, text } = require("./lib.cjs");
const clean = (s) => s.replace(/\s+/g, " ").trim();
const ts = () => new Date().toISOString().slice(11, 19);
(async () => {
  const { browser, page } = await open();
  await page.keyboard.press("Escape"); await page.waitForTimeout(1500);
  const ext = page.locator('[data-testid="extension"][data-kind="skill"]');
  for (let i = 0; i < (await ext.count()); i++) console.log(ts(), "ROW:", clean(await ext.nth(i).innerText()));
  const kt = ext.filter({ hasText: "kite-tests" }).first();
  await kt.locator('[data-testid="skill-use-in"]').click();
  const ed = page.locator('[data-testid="skill-use-in-editor"]');
  await ed.waitFor({ timeout: 10000 });
  console.log(ts(), "EDITOR BEFORE:", clean(await ed.innerText()));
  for (const cb of await ed.locator('[data-testid="skill-use-in-agent"]').all()) {
    const label = clean(await cb.locator("xpath=..").innerText());
    const want = /^the (tester|critic)$/i.test(label);
    if ((await cb.isChecked()) !== want) await cb.click();
  }
  console.log(ts(), "EDITOR SET:", clean(await ed.innerText()), "| checked:", JSON.stringify(await ed.locator('[data-testid="skill-use-in-agent"]').evaluateAll((els) => els.filter((e) => e.checked).map((e) => e.parentElement.textContent.trim()))));
  await shot(page, "36c-editor");
  await tid(page, "skill-use-in-save").click(); await page.waitForTimeout(2500);
  console.log(ts(), "ROW AFTER:", clean(await ext.filter({ hasText: "kite-tests" }).first().innerText()));
  await shot(page, "36d-saved");
  await browser.close().catch(() => {});
})().catch((e) => { console.error(ts(), "FAILED:", e.message.split("\n")[0]); process.exit(1); });
