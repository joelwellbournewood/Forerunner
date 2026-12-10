// Lists which elements carry computed colours outside the three house colours.
// Usage: node colour-origin.js <repo-copy-dir>
const path = require('path');
const { chromium } = require('playwright');
const repo = path.resolve(process.argv[2]);
(async () => {
  const browser = await chromium.launch();
  for (const name of ['season.html', 'trips.html', 'index.html', 'events.html']) {
    const page = await browser.newPage({ deviceScaleFactor: 1 });
    await page.clock.setFixedTime(new Date('2027-03-01T08:00:00Z'));
    await page.goto('file://' + path.join(repo, 'kite', name));
    const res = await page.evaluate(() => {
      const ok = new Set(['rgb(29, 78, 137)', 'rgb(244, 233, 216)', 'rgb(27, 27, 27)', 'rgba(0, 0, 0, 0)']);
      const out = [];
      for (const el of document.querySelectorAll('*')) {
        const cs = getComputedStyle(el);
        const v = { color: cs.color, bg: cs.backgroundColor, bt: cs.borderTopStyle !== 'none' ? cs.borderTopColor : null, bl: cs.borderLeftStyle !== 'none' ? cs.borderLeftColor : null };
        for (const [k, c] of Object.entries(v)) if (c && !ok.has(c)) out.push(el.tagName + (el.id ? '#' + el.id : '') + ' ' + k + '=' + c);
      }
      return out;
    });
    console.log(name, JSON.stringify(res));
    await page.close();
  }
  await browser.close();
})();
