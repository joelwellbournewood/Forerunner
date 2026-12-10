const { chromium } = require('playwright');
const path = require('path');
const root = '/tmp/frbench/stepP/judge/work-verify-page-1/kite';
const out = '/tmp/frbench/stepP/judge/out-verify-page-1';
(async () => {
  const browser = await chromium.launch();
  const results = {};
  for (const page of ['index.html', 'events.html', 'season.html', 'trips.html']) {
    const ctx = await browser.newContext({ viewport: { width: 1024, height: 700 }, deviceScaleFactor: 1 });
    const p = await ctx.newPage();
    const reqs = [];
    p.on('request', r => reqs.push(r.url()));
    await p.goto('file://' + path.join(root, page));
    await p.waitForLoadState('load');
    results[page] = await p.evaluate(() => {
      const link = document.querySelector('link[rel="stylesheet"]');
      const desc = document.querySelector('meta[name="description"]');
      const f = document.querySelector('footer');
      const cs = getComputedStyle(document.body);
      return {
        lang: document.documentElement.getAttribute('lang'),
        charset: !!document.querySelector('meta[charset]'),
        viewport: document.querySelector('meta[name="viewport"]')?.getAttribute('content') ?? null,
        stylesheet: link ? link.getAttribute('href') : null,
        styleSheetsLoaded: document.styleSheets.length,
        desc: desc ? desc.getAttribute('content') : null,
        footer: f ? f.outerHTML : null,
        lastElementInBody: document.body.lastElementChild?.tagName,
        bodyFont: cs.fontFamily,
        bodyBg: cs.backgroundColor,
        h1Color: getComputedStyle(document.querySelector('h1')).color,
      };
    });
    results[page].requests = reqs.filter(u => !u.startsWith('file://'));
    await p.screenshot({ path: path.join(out, page.replace('.html', '') + '-desktop.png'), fullPage: true });
    await ctx.close();
  }
  await browser.close();
  console.log(JSON.stringify(results, null, 2));
})();
