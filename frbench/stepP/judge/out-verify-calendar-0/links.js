// Usage: node links.js <repo-copy> <out-dir> <tag>
// Opens kite/season.html and kite/trips.html via file:// in Chromium, lists every <a> whose href ends in .ics,
// records the download attribute, clicks each and records download/navigation outcome.
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const [repo, out, tag] = process.argv.slice(2);
(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ acceptDownloads: true, deviceScaleFactor: 1 });
  const ext = [];
  ctx.on('request', (r) => { if (!r.url().startsWith('file://')) ext.push(r.url()); });
  const res = [];
  for (const page of ['season.html', 'trips.html']) {
    const url = 'file://' + path.join(repo, 'kite', page);
    const p = await ctx.newPage();
    await p.goto(url);
    const links = await p.$$eval('a[href$=".ics"]', (as) => as.map((a, i) => ({ i, text: a.textContent.trim(), href: a.getAttribute('href'), download: a.hasAttribute('download') ? a.getAttribute('download') : null })));
    for (const l of links) {
      const p2 = await ctx.newPage();
      await p2.goto(url);
      const a = (await p2.$$('a[href$=".ics"]'))[l.i];
      let outcome;
      try {
        const [dl] = await Promise.all([p2.waitForEvent('download', { timeout: 5000 }), a.click()]);
        const f = path.join(out, 'dl-' + tag, page + '-' + l.i + '-' + dl.suggestedFilename());
        fs.mkdirSync(path.dirname(f), { recursive: true });
        await dl.saveAs(f);
        const src = path.join(repo, 'kite', l.href);
        outcome = 'download ' + dl.suggestedFilename() + ' equal=' + fs.readFileSync(f).equals(fs.readFileSync(src));
      } catch (e) { outcome = 'no download; url=' + p2.url(); }
      await p2.close();
      res.push({ page, ...l, outcome });
    }
    await p.close();
  }
  res.push({ externalRequests: ext });
  fs.writeFileSync(path.join(out, 'links-' + tag + '.json'), JSON.stringify(res, null, 2));
  console.log(JSON.stringify(res, null, 1));
  await browser.close();
})();
