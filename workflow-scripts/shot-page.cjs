const { chromium } = require('playwright');
const fs = require('fs');
(async () => {
  const src = fs.readFileSync(process.argv[2], 'utf8');
  const doc = '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0">' + src + '</body></html>';
  const b = await chromium.launch();
  for (const [w, name] of [[1280, 'wide'], [400, 'phone']]) {
    const p = await b.newPage({ viewport: { width: w, height: 900 }, deviceScaleFactor: 1 });
    await p.setContent(doc, { waitUntil: 'load' }).catch(() => {});
    await p.waitForTimeout(500);
    const sw = await p.evaluate(() => document.documentElement.scrollWidth);
    console.log(name, 'scrollWidth', sw);
    await p.screenshot({ path: process.argv[3] + '-' + name + '.png', fullPage: false });
  }
  await b.close();
})();
