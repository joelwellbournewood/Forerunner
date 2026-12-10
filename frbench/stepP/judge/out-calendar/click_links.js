// Open season.html and trips.html via file:// in Chromium, list every .ics link, click each, record what happens.
// Usage: node click_links.js <repo-copy> <out-dir>
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const repo = process.argv[2];
const out = process.argv[3];
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex').slice(0, 16);

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ acceptDownloads: true, deviceScaleFactor: 1, viewport: { width: 1000, height: 900 } });
  const requests = [];
  ctx.on('request', (r) => { if (!r.url().startsWith('file://')) requests.push(r.url()); });
  const results = [];
  for (const page of ['season.html', 'trips.html']) {
    const url = 'file://' + path.join(repo, 'kite', page);
    const p = await ctx.newPage();
    const errors = [];
    p.on('pageerror', (e) => errors.push(String(e)));
    await p.goto(url);
    await p.screenshot({ path: path.join(out, 'shot-' + page.replace('.html', '') + '.png'), fullPage: true });
    const links = await p.$$eval('a[href$=".ics"]', (as) => as.map((a, i) => ({
      i, text: a.textContent.trim(), href: a.getAttribute('href'), abs: a.href,
      download: a.hasAttribute('download') ? a.getAttribute('download') : null,
      context: (a.closest('li') || a.parentElement).textContent.replace(/\s+/g, ' ').trim().slice(0, 140),
    })));
    for (const l of links) {
      const file = decodeURIComponent(new URL(l.abs).pathname);
      const exists = fs.existsSync(file);
      let outcome = '';
      const p2 = await ctx.newPage();
      await p2.goto(url);
      const a = (await p2.$$('a[href$=".ics"]'))[l.i];
      try {
        const [dl] = await Promise.all([
          p2.waitForEvent('download', { timeout: 5000 }),
          a.click(),
        ]);
        const saved = path.join(out, 'downloads', page.replace('.html', '') + '-' + l.i + '-' + dl.suggestedFilename());
        fs.mkdirSync(path.dirname(saved), { recursive: true });
        await dl.saveAs(saved);
        const same = exists && fs.readFileSync(saved).equals(fs.readFileSync(file));
        outcome = `download suggested=${dl.suggestedFilename()} bytes-equal-to-repo-file=${same} sha=${sha(fs.readFileSync(saved))}`;
      } catch (e) {
        outcome = 'no download event within 5s; page url now ' + p2.url() + ' (' + String(e).split('\n')[0] + ')';
      }
      await p2.close();
      results.push({ page, ...l, fileExists: exists, outcome });
    }
    results.push({ page, pageErrors: errors });
    await p.close();
  }
  results.push({ nonFileRequests: requests });
  fs.writeFileSync(path.join(out, 'click-links.json'), JSON.stringify(results, null, 2));
  console.log(JSON.stringify(results, null, 2));
  await browser.close();
})();
