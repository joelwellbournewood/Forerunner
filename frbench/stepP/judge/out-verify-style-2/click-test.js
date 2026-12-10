// Opens season.html and trips.html via file:// in Chromium, clicks "Add to calendar" links,
// and records whether a download or navigation happens. Also compares with a variant that has download attribute.
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');
const root = process.argv[2];
const out = process.argv[3];
(async () => {
  const browser = await chromium.launch();
  const results = [];
  async function tryClick(pageFile, selector, label, mutate) {
    const ctx = await browser.newContext({ acceptDownloads: true, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    const url = 'file://' + path.join(root, 'kite', pageFile);
    await page.goto(url);
    if (mutate) await page.evaluate(mutate);
    const loc = page.locator(selector).first();
    const attrs = await loc.evaluate((a) => ({ href: a.getAttribute('href'), download: a.getAttribute('download'), text: a.textContent }));
    let res = { label, pageFile, attrs };
    const dlP = page.waitForEvent('download', { timeout: 4000 }).then((d) => ({ dl: d })).catch(() => null);
    const navP = page.waitForEvent('framenavigated', { timeout: 4000 }).then((f) => ({ nav: f.url() })).catch(() => null);
    await loc.click();
    const r = await Promise.race([dlP, navP, new Promise((r) => setTimeout(() => r({ none: true }), 4500))]);
    if (r && r.dl) {
      const p = path.join(out, 'dl-' + label + '-' + r.dl.suggestedFilename());
      await r.dl.saveAs(p);
      const body = fs.readFileSync(p, 'utf8');
      res.download = { suggested: r.dl.suggestedFilename(), url: r.dl.url(), bytes: body.length, firstLine: body.split('\r\n')[0] };
    } else if (r && r.nav) {
      res.navigated = r.nav;
      res.pageUrlAfter = page.url();
      res.bodyStart = (await page.content()).slice(0, 200);
    } else res.nothing = true;
    results.push(res);
    await ctx.close();
  }
  await tryClick('season.html', 'a:text-is("Add to calendar")', 'season-day-plain');
  await tryClick('season.html', 'a[href="calendar/season-2027.ics"]', 'season-whole-plain');
  await tryClick('trips.html', 'a[href="calendar/2027-03-07-lake-day.ics"]', 'trips-mar-plain');
  await tryClick('trips.html', 'a[href="calendar/2027-07-04-lake-day.ics"]', 'trips-jul-plain');
  await tryClick('season.html', 'a:text-is("Add to calendar")', 'season-day-withdownload',
    () => { const a = [...document.querySelectorAll('a')].find((x) => x.textContent === 'Add to calendar'); a.setAttribute('download', '2027-03-07-lake-day.ics'); });
  console.log(JSON.stringify(results, null, 2));
  fs.writeFileSync(path.join(out, 'click-results.json'), JSON.stringify(results, null, 2));
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
