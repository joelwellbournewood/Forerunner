// Verify: choose August, leave via footer "Club home", press Back; does filter match list?
const { chromium } = require('playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');
const OUT = '/tmp/frbench/stepP/judge/out-verify-page-0';
const ROOT = '/tmp/frbench/stepP/judge/work-verify-page-0/kite';
const FILEURL = 'file://' + ROOT + '/season.html';

async function state(page) {
  return page.evaluate(() => {
    const s = document.getElementById('month');
    const lis = [...document.querySelectorAll('#club-days > li')];
    const vis = lis.filter((li) => li.getClientRects().length).map((li) => li.querySelector('h2').textContent + ' | ' + li.querySelector('p').textContent.split(',')[0]);
    const nav = performance.getEntriesByType('navigation')[0];
    return { selectValue: s.value, selectText: s.options[s.selectedIndex].text, liCount: lis.length, visibleCount: vis.length, visible: vis,
      navType: nav && nav.type, persisted: window.__persisted, notRestoredReasons: nav && nav.notRestoredReasons ? JSON.stringify(nav.notRestoredReasons) : null };
  });
}

function server() {
  return new Promise((res) => {
    const s = http.createServer((req, resp) => {
      const p = path.join(ROOT, decodeURIComponent(req.url.split('?')[0]));
      if (!p.startsWith(ROOT) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { resp.writeHead(404); return resp.end(); }
      const ext = path.extname(p);
      resp.writeHead(200, { 'content-type': { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' }[ext] || 'application/octet-stream' });
      fs.createReadStream(p).pipe(resp);
    }).listen(0, '127.0.0.1', () => res(s));
  });
}

async function run(browser, label, url, vp) {
  const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, deviceScaleFactor: 1 });
  const reqs = [];
  const page = await ctx.newPage();
  page.on('request', (r) => reqs.push(r.url()));
  await page.addInitScript(() => { window.addEventListener('pageshow', (e) => { window.__persisted = e.persisted; }); });
  await page.goto(url);
  const initial = await state(page);
  await page.selectOption('#month', '8');
  const before = await state(page);
  await Promise.all([page.waitForNavigation(), page.click('footer a')]);
  const away = page.url();
  await page.goBack({ waitUntil: 'load' });
  await page.waitForTimeout(500);
  const afterBack = await state(page);
  await page.screenshot({ path: path.join(OUT, `after-back-${label}-${vp.id}.png`), fullPage: true });
  // Now try re-choosing August via keyboard on the native control: focus, open, Enter.
  const changes = await page.evaluate(() => { window.__chg = 0; document.getElementById('month').addEventListener('change', () => window.__chg++); return 0; });
  await page.focus('#month');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(200);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(300);
  const afterReEnter = Object.assign(await state(page), { changeEvents: await page.evaluate(() => window.__chg) });
  const nonLocal = reqs.filter((u) => !u.startsWith('file:') && !u.startsWith('http://127.0.0.1'));
  await ctx.close();
  return { initial, before, away, afterBack, afterReEnter, nonLocal };
}

(async () => {
  const srv = await server();
  const HTTPURL = `http://127.0.0.1:${srv.address().port}/season.html`;
  const out = {};
  const vps = [{ id: 'desktop', width: 1280, height: 800 }, { id: 'phone', width: 375, height: 740 }];
  const b1 = await chromium.launch();
  out.playwrightDefault = { browserVersion: b1.version() };
  for (const vp of vps) out.playwrightDefault['file-' + vp.id] = await run(b1, 'file-pwdefault', FILEURL, vp);
  await b1.close();
  // bfcache enabled (as in a normal Chrome), to rule out the Playwright flag as cause
  const b2 = await chromium.launch({ ignoreDefaultArgs: ['--disable-back-forward-cache'] });
  out.bfcacheOn = {};
  for (const vp of vps) out.bfcacheOn['file-' + vp.id] = await run(b2, 'file-bfcache', FILEURL, vp);
  out.bfcacheOn['http-desktop'] = await run(b2, 'http-bfcache', HTTPURL, vps[0]);
  await b2.close();
  srv.close();
  fs.writeFileSync(path.join(OUT, 'back-results.json'), JSON.stringify(out, null, 1));
  console.log(JSON.stringify(out, null, 1));
})().catch((e) => { console.error(e); process.exit(1); });
