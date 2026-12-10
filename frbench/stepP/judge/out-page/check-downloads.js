// Judge script: click every Add to calendar link on season.html and trips.html under file:// and
// record what the browser does (download or navigation) and whether the bytes equal the file.
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const KITE = '/tmp/frbench/stepP/judge/work-page/kite';
const OUT = '/tmp/frbench/stepP/judge/out-page';

(async () => {
  const browser = await chromium.launch();
  const res = { season: [], trips: [], sizes: null };
  for (const [name, key] of [['season.html', 'season'], ['trips.html', 'trips']]) {
    const ctx = await browser.newContext({ viewport: { width: 375, height: 740 }, deviceScaleFactor: 1, acceptDownloads: true });
    const nonFile = [];
    await ctx.route('**/*', (r) => (r.request().url().startsWith('file:') ? r.continue() : (nonFile.push(r.request().url()), r.abort())));
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await page.clock.install({ time: new Date('2027-03-01T10:00:00+01:00') });
    await page.goto('file://' + KITE + '/' + name);
    const hrefs = await page.$$eval('a[href$=".ics"]', (as) => as.map((a) => a.getAttribute('href')));
    for (const href of hrefs) {
      await page.goto('file://' + KITE + '/' + name);
      const loc = page.locator(`a[href="${href}"]`);
      let outcome;
      try {
        const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 5000 }), loc.click()]);
        const p = await dl.path();
        const same = Buffer.compare(fs.readFileSync(p), fs.readFileSync(path.join(KITE, href))) === 0;
        outcome = { kind: 'download', suggested: dl.suggestedFilename(), sameBytesAsFile: same };
      } catch (e) {
        outcome = { kind: 'no-download', url: page.url(), err: String(e).slice(0, 200) };
      }
      res[key].push({ href, ...outcome });
    }
    if (key === 'season') {
      res.sizes = await page.evaluate(() => {
        const s = document.getElementById('month');
        const r = s.getBoundingClientRect();
        const links = [...document.querySelectorAll('a')].map((a) => { const b = a.getBoundingClientRect(); return { text: a.textContent, h: Math.round(b.height), w: Math.round(b.width) }; });
        return { select: { fontSize: getComputedStyle(s).fontSize, w: Math.round(r.width), h: Math.round(r.height) }, links,
          label: document.querySelector('label[for=month]') && document.querySelector('label[for=month]').textContent,
          styleAttrs: document.querySelectorAll('[style]').length,
          ids: [...document.querySelectorAll('[id]')].map((e) => e.id) };
      });
    }
    res[key + 'NonFile'] = nonFile;
    res[key + 'Errors'] = errors;
    await ctx.close();
  }
  await browser.close();
  fs.writeFileSync(path.join(OUT, 'download-results.json'), JSON.stringify(res, null, 2));
  console.log(JSON.stringify(res, null, 1));
})().catch((e) => { console.error(e); process.exit(1); });
