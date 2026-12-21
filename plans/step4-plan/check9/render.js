// Render the step 4 page offline (every non-file request aborted) at 1280 and 400 px; report scroll widths,
// label fits in the runs chart, and save screenshots in this folder.
// Run: node check9/render.js <page.html>
const path = require('path');
const fs = require('fs');
const { chromium } = require('playwright');

const page_in = process.argv[2];
const here = __dirname;
const probe = path.join(here, 'probe', 'render-page.html');
fs.mkdirSync(path.dirname(probe), { recursive: true });
// the publish step wraps the page in a document skeleton; do the same for the probe copy
fs.writeFileSync(probe, '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head><body style="margin:0">'
  + fs.readFileSync(page_in, 'utf8') + '</body></html>');

(async () => {
  const browser = await chromium.launch();
  const out = {};
  for (const [w, scheme] of [[1280, 'light'], [400, 'light'], [1280, 'dark']]) {
    const ctx = await browser.newContext({ viewport: { width: w, height: 900 }, colorScheme: scheme });
    const page = await ctx.newPage();
    let blocked = 0;
    await page.route('**/*', (route) => {
      if (route.request().url().startsWith('file:')) return route.continue();
      blocked += 1;
      return route.abort();
    });
    await page.goto('file://' + probe, { waitUntil: 'load' });
    const info = await page.evaluate(() => {
      const r = {};
      r.scrollWidth = document.documentElement.scrollWidth;
      r.clientWidth = document.documentElement.clientWidth;
      const svg = document.querySelector('svg.runs');
      // runs chart: every name line ends before the bar column (x = 280 in chart units)
      r.labelRight = Math.max(...[...svg.querySelectorAll('text.rn tspan')].map((t) => t.getBBox().x + t.getBBox().width));
      r.extrasRight = Math.max(...[...svg.querySelectorAll('text.ex')].map((t) => t.getBBox().x + t.getBBox().width));
      r.valRight = Math.max(...[...svg.querySelectorAll('text.val')].map((t) => t.getBBox().x + t.getBBox().width));
      r.cntLeft = Math.min(...[...svg.querySelectorAll('text.cnt')].map((t) => t.getBBox().x));
      r.headRight = Math.max(...[...svg.querySelectorAll('text.colh')].filter((t) => t.getAttribute('text-anchor') !== 'end').map((t) => t.getBBox().x + t.getBBox().width));
      r.hoursLeft = [...svg.querySelectorAll('text.colh')].filter((t) => t.getAttribute('text-anchor') === 'end').map((t) => t.getBBox().x)[0];
      const money = document.querySelector('svg.money');
      const marks = [...money.querySelectorAll('text.mark')].map((t) => t.getBBox());
      r.marks = marks.map((b) => [Math.round(b.x), Math.round(b.x + b.width)]);
      // boxes wider than the screen scroll inside their own box
      r.wideBoxes = [...document.querySelectorAll('.svgw,.tw')].filter((e) => e.scrollWidth > e.clientWidth + 1).length;
      r.font = getComputedStyle(document.body).fontFamily;
      return r;
    });
    info.blocked = blocked;
    const name = `page-${w}${scheme === 'dark' ? '-dark' : ''}.png`;
    const top = await page.evaluate(() => document.querySelector('#need').getBoundingClientRect().top + window.scrollY);
    await page.screenshot({ path: path.join(here, name), fullPage: true, clip: { x: 0, y: 0, width: w, height: Math.ceil(top) + 40 } });
    if (scheme === 'light') {
      // open run 10 (Windows) and the cut list, and photograph them too
      await page.evaluate(() => { document.querySelector('#run-R6').open = true; });
      const box = await page.evaluate(() => { const b = document.querySelector('#run-R6').getBoundingClientRect(); return { y: b.top + window.scrollY, h: b.height }; });
      await page.screenshot({ path: path.join(here, `run10-${w}.png`), fullPage: true, clip: { x: 0, y: Math.floor(box.y), width: w, height: Math.min(1400, Math.ceil(box.h)) } });
      const cutb = await page.evaluate(() => { const a = document.querySelector('#short').getBoundingClientRect(); const b = document.querySelector('#money').getBoundingClientRect(); const c = document.querySelector('#windows').getBoundingClientRect(); return { y: a.top + window.scrollY, h: c.top - a.top + 260 }; });
      await page.screenshot({ path: path.join(here, `cut-money-${w}.png`), fullPage: true, clip: { x: 0, y: Math.floor(cutb.y), width: w, height: Math.ceil(cutb.h) } });
      info.fullHeight = await page.evaluate(() => document.documentElement.scrollHeight);
    }
    out[`${w}-${scheme}`] = info;
    await ctx.close();
  }
  await browser.close();
  console.log(JSON.stringify(out, null, 1));
})();
