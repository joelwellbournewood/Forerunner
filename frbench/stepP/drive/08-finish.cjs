const fs = require("node:fs");
const { open, shot, tid } = require("./lib.cjs");
(async () => {
  const before = JSON.parse(fs.readFileSync("/home/frp/fr-p/runtime/daemon.json", "utf8")).pid;
  let { browser, page } = await open();
  console.log("spending line:", (await tid(page, "setup-done-spending").innerText().catch(() => "(none)")).replace(/\s+/g, " "));
  await tid(page, "setup-finish").click();
  const t0 = Date.now();
  let after = before;
  for (let i = 0; i < 120; i++) {
    await new Promise((r) => setTimeout(r, 1000));
    try { after = JSON.parse(fs.readFileSync("/home/frp/fr-p/runtime/daemon.json", "utf8")).pid; } catch {}
    if (after !== before) break;
  }
  console.log(`daemon pid ${before} -> ${after} after ${Math.round((Date.now() - t0) / 1000)} s`);
  console.log("screen right after Finish:", (await page.locator("main, body").first().innerText()).replace(/\s+/g, " ").slice(0, 300));
  await shot(page, "08a-after-finish");
  await browser.close().catch(() => {});
  await new Promise((r) => setTimeout(r, 3000));
  ({ browser, page } = await open({ reload: true }));
  await page.waitForTimeout(3000);
  console.log("after reload:", (await page.locator("body").innerText()).replace(/\s+/g, " ").slice(0, 500));
  await shot(page, "08b-home");
  await browser.close().catch(() => {});
})().catch((e) => { console.error("FAILED:", e.message.split("\n")[0]); process.exit(1); });
