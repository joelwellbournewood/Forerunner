const { chromium } = require('playwright');
const fs = require('fs');
(async () => {
  const src = fs.readFileSync(process.argv[2], 'utf8');
  const doc = '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0">' + src + '</body></html>';
  const b = await chromium.launch();
  const w = +process.argv[4] || 1280;
  const p = await b.newPage({ viewport: { width: w, height: 900 }, deviceScaleFactor: 1 });
  await p.setContent(doc, { waitUntil: 'load' }).catch(() => {});
  await p.waitForTimeout(400);
  const y = +process.argv[5] || 0;
  await p.evaluate((yy) => window.scrollTo(0, yy), y);
  await p.screenshot({ path: process.argv[3], clip: { x: 0, y: y, width: w, height: 900 } , fullPage: true});
  console.log('height', await p.evaluate(() => document.documentElement.scrollHeight));
  await b.close();
})();
