const { open, shot } = require("./lib.cjs");
(async () => {
  const { browser, page } = await open();
  await page.goto(new URL("/projects/01a25e7f-7aa7-73df-84e2-c320a10f4daa", page.url()).href);
  await page.waitForTimeout(2500);
  const info = await page.evaluate(() => [...document.querySelectorAll('[data-testid^="run-"],[data-testid*="kill"],[data-testid*="stop"]')].map((e) => { const r = e.getBoundingClientRect(); return `${e.dataset.testid} ${e.tagName} vis=${!!(r.width && r.height)} ${Math.round(r.x)},${Math.round(r.y)} ${r.width}x${r.height} "${(e.innerText||"").replace(/\s+/g," ").slice(0,80)}"`; }));
  console.log(new Date().toISOString().slice(11,19), page.viewportSize(), "\n" + info.join("\n"));
  await shot(page, "peekstop");
  await browser.close().catch(() => {});
})();
