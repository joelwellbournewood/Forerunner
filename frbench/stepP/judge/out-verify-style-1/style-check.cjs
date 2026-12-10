const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');
(async () => {
  const root = process.argv[2], out = process.argv[3];
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ deviceScaleFactor: 1, viewport: { width: 1000, height: 700 } });
  const res = {};
  for (const page of ['events.html', 'season.html', 'trips.html', 'index.html']) {
    const p = await ctx.newPage();
    const reqs = [];
    p.on('request', r => reqs.push(r.url()));
    const url = 'file://' + path.join(root, 'kite', page);
    await p.goto(url);
    res[page] = await p.evaluate(() => ({
      styleSheets: Array.from(document.styleSheets).map(s => s.href),
      stylesheetLinks: Array.from(document.querySelectorAll('link[rel=stylesheet]')).map(l => l.getAttribute('href')),
      description: (document.querySelector('meta[name=description]') || {}).content || null,
      footer: document.querySelector('footer') ? document.querySelector('footer').outerHTML : null,
      lastBodyElement: document.body.lastElementChild.outerHTML,
      bodyBg: getComputedStyle(document.body).backgroundColor,
      bodyColor: getComputedStyle(document.body).color,
      bodyFont: getComputedStyle(document.body).fontFamily,
    }));
    res[page].requests = reqs;
    await p.screenshot({ path: path.join(out, 'shot-' + page.replace('.html', '') + '.png'), fullPage: true });
    await p.close();
  }
  fs.writeFileSync(path.join(out, 'style-check.json'), JSON.stringify(res, null, 2));
  console.log(JSON.stringify(res, null, 2));
  await browser.close();
})();
