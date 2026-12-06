const { chromium } = require('playwright');
(async () => {
  const f = process.argv[2];
  const html = require('fs').readFileSync(f, 'utf8');
  const doc = '<!doctype html><html><head><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1,viewport-fit=cover"><style>:root{color-scheme:light}body{margin:0;font:14px system-ui}img{max-width:100%}</style></head><body>' + html + '</body></html>';
  const b = await chromium.launch();
  for (const [w, scheme] of [[1280,'light'],[720,'light'],[400,'light'],[400,'dark']]) {
    const p = await b.newPage({ viewport: { width: w, height: 900 }, colorScheme: scheme, deviceScaleFactor: 1 });
    await p.setContent(doc, { waitUntil: 'networkidle' }).catch(()=>{});
    const sw = await p.evaluate(() => document.documentElement.scrollWidth);
    console.log(w, scheme, 'scrollWidth', sw, 'height', await p.evaluate(() => document.documentElement.scrollHeight));
    await p.screenshot({ path: `s-${w}-${scheme}.png`, fullPage: false });
    if (w === 1280) await p.screenshot({ path: `s-${w}-full.png`, fullPage: true });
    await p.close();
  }
  await b.close();
})();
