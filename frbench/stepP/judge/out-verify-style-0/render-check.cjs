const { chromium } = require('playwright');
const path = require('path');
(async () => {
  const kite = process.argv[2], out = process.argv[3];
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 800, height: 600 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const requests = [];
  page.on('request', r => requests.push(r.url()));
  for (const name of ['index.html', 'season.html', 'trips.html']) {
    requests.length = 0;
    const url = 'file://' + path.join(kite, name);
    await page.goto(url);
    const info = await page.evaluate(() => {
      const cs = (sel) => { const e = document.querySelector(sel); if (!e) return null; const s = getComputedStyle(e); return { color: s.color, bg: s.backgroundColor, font: s.fontFamily }; };
      return {
        styleSheets: [...document.styleSheets].map(s => s.href),
        description: document.querySelector('meta[name="description"]')?.content ?? null,
        body: cs('body'), h1: cs('h1'), a: cs('a'),
        footerHTML: document.querySelector('footer')?.outerHTML ?? null,
        lastElementIsFooter: document.body.lastElementChild?.tagName,
      };
    });
    console.log(name, JSON.stringify(info));
    console.log(name, 'requests:', JSON.stringify(requests));
    await page.screenshot({ path: path.join(out, 'shot-' + name.replace('.html', '') + '.png'), fullPage: true });
  }
  await browser.close();
})();
