// Judge script: index.html, events.html, trips.html in the work copy, file://, network blocked.
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { fileURLToPath } = require('url');

const KITE = '/tmp/frbench/stepP/judge/work-page/kite';
const OUT = '/tmp/frbench/stepP/judge/out-page';
const ISO = '2027-03-01T10:00:00+01:00';
const VIEWPORTS = [
  { id: 'desktop', width: 1280, height: 800 },
  { id: 'phone', width: 375, height: 740 },
];

async function open(browser, url, vp) {
  const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, deviceScaleFactor: 1 });
  const log = { nonFile: [], console: [], pageErrors: [], failed: [], requests: [] };
  await ctx.route('**/*', (r) => {
    const u = r.request().url();
    log.requests.push(u);
    if (u.startsWith('file:')) return r.continue();
    log.nonFile.push(u);
    return r.abort();
  });
  const page = await ctx.newPage();
  page.on('console', (m) => log.console.push({ type: m.type(), text: m.text() }));
  page.on('pageerror', (e) => log.pageErrors.push(String(e)));
  page.on('requestfailed', (r) => log.failed.push({ url: r.url(), err: r.failure() && r.failure().errorText }));
  await page.clock.install({ time: new Date(ISO) });
  await page.goto(url, { waitUntil: 'load' });
  return { ctx, page, log };
}

(async () => {
  const browser = await chromium.launch();
  const out = {};
  for (const name of ['index.html', 'events.html', 'trips.html']) {
    out[name] = {};
    for (const vp of VIEWPORTS) {
      const { ctx, page, log } = await open(browser, 'file://' + KITE + '/' + name, vp);
      const info = await page.evaluate(() => ({
        title: document.title,
        text: document.body.innerText,
        links: [...document.querySelectorAll('a')].map((a) => ({ text: a.textContent, href: a.getAttribute('href'), abs: a.href, li: a.closest('li') ? a.closest('li').textContent : null })),
        scrollWidth: document.documentElement.scrollWidth,
        stylesheet: !!document.querySelector('link[rel=stylesheet][href="style.css"]'),
        desc: (document.querySelector('meta[name=description]') || {}).content || null,
        footer: document.querySelector('footer') ? document.querySelector('footer').outerHTML : null,
      }));
      info.links = info.links.map((l) => ({ ...l, exists: l.abs.startsWith('file:') ? fs.existsSync(fileURLToPath(l.abs)) : null }));
      if (name === 'trips.html') await page.screenshot({ path: path.join(OUT, `trips-${vp.id}.png`), fullPage: true });
      if (name !== 'trips.html' && vp.id === 'desktop') await page.screenshot({ path: path.join(OUT, `${name.replace('.html', '')}-desktop.png`), fullPage: true });
      // follow the season link by clicking, where present
      const seasonLink = await page.$('a[href="season.html"]');
      if (seasonLink) {
        await Promise.all([page.waitForNavigation({ waitUntil: 'load' }), seasonLink.click()]);
        info.afterClick = {
          url: page.url(),
          h1: await page.textContent('h1'),
          next: await page.textContent('#next-club-day'),
          items: await page.$$eval('#club-days > li', (l) => l.length),
        };
      }
      out[name][vp.id] = { info, log: { nonFile: log.nonFile, console: log.console, pageErrors: log.pageErrors, failed: log.failed, requests: log.requests } };
      await ctx.close();
    }
  }
  await browser.close();
  fs.writeFileSync(path.join(OUT, 'other-results.json'), JSON.stringify(out, null, 2));
  console.log(JSON.stringify(out, null, 1));
})().catch((e) => { console.error(e); process.exit(1); });
