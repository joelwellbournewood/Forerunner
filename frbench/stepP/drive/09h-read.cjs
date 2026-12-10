const { open, shot, tid, text } = require("./lib.cjs");
const clean = (s) => s.replace(/\s+/g, " ").trim();
(async () => {
  const { browser, page } = await open();
  await page.goto(new URL("/settings", page.url()).href);
  await tid(page, "settings-basics").waitFor({ timeout: 15000 });
  const b = clean(await text(page, "settings-basics"));
  console.log("BASICS-TAIL:", b.slice(b.indexOf("Sandbox")));
  await tid(page, "settings-advanced-summary").click();
  await page.waitForTimeout(800);
  const a = clean(await text(page, "settings-advanced"));
  const i = a.indexOf("When work"); console.log("ADV-WHEN:", i >= 0 ? a.slice(i, i + 400) : "(none)");
  const helpers = await page.locator('[data-testid="model-setting-helpers"]').evaluateAll((els) => els.map((e) => {
    let n = e; for (let k = 0; k < 6 && n; k++) { n = n.parentElement; if (n && n.innerText.length > 40) break; }
    return (n ? n.innerText : e.innerText).replace(/\s+/g, " ").slice(0, 160);
  }));
  helpers.forEach((h) => console.log("HELPER-ROW:", h));
  await shot(page, "09h-advanced");
  await browser.close().catch(() => {});
})().catch((e) => { console.error("FAILED:", e.message.split("\n")[0]); process.exit(1); });
