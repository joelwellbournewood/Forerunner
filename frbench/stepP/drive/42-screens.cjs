// Step 42: every place a cost shows, its CHF figures; compare with the ledger total.
const { open, shot } = require("./lib.cjs");
const clean = (s) => s.replace(/\s+/g, " ").trim();
const P = "/projects/01a25e7f-7aa7-73df-84e2-c320a10f4daa";
const pages = [["home", "/"], ["overview", P], ["tasks", P + "/tasks"], ["costs", P + "/costs"], ["performance", "/performance"], ["settings", "/settings"]];
(async () => {
  const { browser, page } = await open();
  for (const [name, path] of pages) {
    await page.goto(new URL(path, page.url()).href);
    await page.waitForTimeout(2500);
    const body = clean(await page.locator("main").first().innerText().catch(() => page.locator("body").innerText()));
    const hits = [];
    const re = /[^.|]{0,90}CHF\s?[0-9][0-9.,']*[^.|]{0,60}/g;
    let m; while ((m = re.exec(body)) && hits.length < 40) hits.push(m[0].trim());
    console.log(`== ${name} (${path}) ${hits.length} figures`);
    for (const h of hits) console.log("   ", h);
    await shot(page, `42-${name}`);
  }
  await browser.close().catch(() => {});
})().catch((e) => { console.error("FAILED:", e.message.split("\n")[0]); process.exit(1); });
