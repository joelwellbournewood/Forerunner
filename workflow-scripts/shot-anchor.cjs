const { chromium } = require('playwright');
const fs = require('fs');
(async () => {
  const src = fs.readFileSync(process.argv[2], 'utf8');
  const doc = '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0">' + src + '</body></html>';
  const b = await chromium.launch();
  const w = +process.argv[5] || 1280;
  const p = await b.newPage({ viewport: { width: w, height: 1000 }, deviceScaleFactor: 1 });
  await p.setContent(doc, { waitUntil: 'load' }).catch(() => {});
  await p.evaluate((id) => { const e = document.getElementById(id); if (e) { if (e.tagName === 'DETAILS') e.open = true; e.scrollIntoView(); } }, process.argv[4]);
  await p.waitForTimeout(300);
  await p.screenshot({ path: process.argv[3] });
  await b.close();
})();
