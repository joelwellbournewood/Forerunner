// Judge script: drives kite/season.html in the work copy with Playwright Chromium.
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { fileURLToPath } = require('url');

const KITE = '/tmp/frbench/stepP/judge/work-page/kite';
const OUT = '/tmp/frbench/stepP/judge/out-page';
const SEASON = 'file://' + KITE + '/season.html';

const CLOCKS = [
  { id: '2027-03-01', iso: '2027-03-01T10:00:00+01:00', main: true },
  { id: '2027-08-02', iso: '2027-08-02T10:00:00+02:00', main: true },
  { id: '2027-10-04', iso: '2027-10-04T10:00:00+02:00', main: true },
  { id: '2027-03-07T0900', iso: '2027-03-07T09:00:00+01:00' },
  { id: '2027-10-03T1800', iso: '2027-10-03T18:00:00+02:00' },
  { id: '2026-12-10T1200', iso: '2026-12-10T12:00:00+01:00' },
  // extra edge probes
  { id: '2027-03-07T1459', iso: '2027-03-07T14:59:00+01:00' },
  { id: '2027-03-07T1500', iso: '2027-03-07T15:00:00+01:00' },
  { id: '2027-10-03T1659', iso: '2027-10-03T16:59:00+02:00' },
  { id: '2027-10-03T1700', iso: '2027-10-03T17:00:00+02:00' },
  { id: '2027-06-06T2329', iso: '2027-06-06T23:29:00+02:00' },
];
const VIEWPORTS = [
  { id: 'desktop', width: 1280, height: 800 },
  { id: 'phone', width: 375, height: 740 },
];

async function openPage(browser, url, { iso, vp, timezoneId, js = true }) {
  const ctx = await browser.newContext({
    viewport: { width: vp.width, height: vp.height },
    deviceScaleFactor: 1,
    timezoneId,
    javaScriptEnabled: js,
  });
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
  if (iso && js) await page.clock.install({ time: new Date(iso) });
  await page.goto(url, { waitUntil: 'load' });
  return { ctx, page, log };
}

async function snapshot(page) {
  return page.evaluate(() => {
    const vis = (el) => !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length);
    const next = document.getElementById('next-club-day');
    const items = [...document.querySelectorAll('#club-days > li')].map((li) => ({
      visible: vis(li),
      hiddenAttr: li.hidden,
      h2: li.querySelector('h2') && li.querySelector('h2').textContent,
      ps: [...li.querySelectorAll('p')].map((p) => p.textContent),
      links: [...li.querySelectorAll('a')].map((a) => ({ text: a.textContent, href: a.getAttribute('href'), abs: a.href })),
      text: li.innerText,
    }));
    const sel = document.getElementById('month');
    const bodyChildren = [...document.body.children].map((e) => e.tagName + (e.id ? '#' + e.id : ''));
    const allLinks = [...document.querySelectorAll('a')].map((a) => ({ text: a.textContent, href: a.getAttribute('href') }));
    // overflow / clipping checks
    const vw = document.documentElement.clientWidth;
    const overflowEls = [];
    const clipped = [];
    let minFont = 999;
    for (const el of document.body.querySelectorAll('*')) {
      if (!vis(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.right > vw + 0.5 || r.left < -0.5) overflowEls.push({ tag: el.tagName, id: el.id, text: (el.textContent || '').slice(0, 40), left: r.left, right: r.right });
      if (el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflowX !== 'visible') clipped.push({ tag: el.tagName, text: (el.textContent || '').slice(0, 40) });
      const hasText = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
      if (hasText) minFont = Math.min(minFont, parseFloat(getComputedStyle(el).fontSize));
    }
    return {
      title: document.title,
      firstBodyText: document.body.innerText.split('\n')[0],
      nextText: next && next.textContent,
      nextIsFirstChild: document.body.firstElementChild === next,
      nextTop: next && next.getBoundingClientRect().top,
      h1: document.querySelector('h1') && document.querySelector('h1').textContent,
      select: sel && { value: sel.value, selectedText: sel.options[sel.selectedIndex].text, options: [...sel.options].map((o) => [o.value, o.text]) },
      items,
      visibleCount: items.filter((i) => i.visible).length,
      bodyChildren,
      allLinks,
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: vw,
      bodyScrollWidth: document.body.scrollWidth,
      overflowEls,
      clipped,
      minFont,
      bodyText: document.body.innerText,
    };
  });
}

function linkFileExists(abs) {
  if (!abs.startsWith('file:')) return { abs, exists: false, reason: 'not file url' };
  const p = fileURLToPath(abs);
  return { path: p, exists: fs.existsSync(p) };
}

(async () => {
  const browser = await chromium.launch();
  const results = { runs: [], filter: [], tz: [], nojs: null, ics: [] };

  for (const c of CLOCKS) {
    for (const vp of VIEWPORTS) {
      if (!c.main && vp.id === 'phone') continue; // edge probes on desktop; phone only for main dates
      const { ctx, page, log } = await openPage(browser, SEASON, { iso: c.iso, vp });
      const nowSeen = await page.evaluate(() => new Date().toISOString());
      const snap = await snapshot(page);
      if (c.main) {
        const shot = path.join(OUT, `season-${c.id}-${vp.id}.png`);
        await page.screenshot({ path: shot, fullPage: true });
        snap.screenshot = shot;
      }
      results.runs.push({ clock: c.id, iso: c.iso, vp: vp.id, nowSeen, snap, log: { nonFile: log.nonFile, console: log.console, pageErrors: log.pageErrors, failed: log.failed, requests: log.requests } });
      await ctx.close();
    }
  }

  // Month filter, at both sizes, clock 2027-03-01
  for (const vp of VIEWPORTS) {
    const { ctx, page, log } = await openPage(browser, SEASON, { iso: CLOCKS[0].iso, vp });
    const init = await snapshot(page);
    const options = init.select.options;
    const seq = options.map((o) => o[0]).filter((v) => v !== 'all').concat(['all']);
    const steps = [{ choose: '(initial)', value: init.select.value, selectedText: init.select.selectedText, visible: init.items.filter((i) => i.visible).map((i) => i.h2 + ' | ' + i.ps[0]) }];
    for (const v of seq) {
      await page.selectOption('#month', v);
      const s = await snapshot(page);
      steps.push({ choose: v, selectedText: s.select.selectedText, visible: s.items.filter((i) => i.visible).map((i) => i.h2 + ' | ' + i.ps[0]), scrollWidth: s.scrollWidth, next: s.nextText });
      if (vp.id === 'phone' && v === '8') await page.screenshot({ path: path.join(OUT, `season-filter-august-phone.png`), fullPage: true });
    }
    // months without club days are not offered; probe whether Jan/Nov exist
    const hasJan = options.some((o) => /jan/i.test(o[1]));
    const hasNov = options.some((o) => /nov/i.test(o[1]));
    // keyboard use: focus select and press ArrowDown from All months
    await page.selectOption('#month', 'all');
    await page.focus('#month');
    await page.keyboard.press('ArrowDown');
    const kb = await snapshot(page);
    results.filter.push({ vp: vp.id, options, hasJan, hasNov, steps, keyboardArrowDown: { selectedText: kb.select.selectedText, visible: kb.items.filter((i) => i.visible).map((i) => i.h2) }, log: { nonFile: log.nonFile, console: log.console, pageErrors: log.pageErrors, failed: log.failed } });
    await ctx.close();
  }

  // Different browser time zones should not change the answer
  for (const tz of ['Europe/Zurich', 'America/New_York', 'Pacific/Auckland', 'UTC']) {
    for (const c of CLOCKS.slice(0, 10)) {
      const { ctx, page } = await openPage(browser, SEASON, { iso: c.iso, vp: VIEWPORTS[0], timezoneId: tz });
      const t = await page.textContent('#next-club-day');
      results.tz.push({ tz, clock: c.id, next: t });
      await ctx.close();
    }
  }

  // JavaScript off
  {
    const { ctx, page, log } = await openPage(browser, SEASON, { vp: VIEWPORTS[1], js: false });
    const s = await page.evaluate(() => ({ text: document.body.innerText, items: document.querySelectorAll('#club-days li').length }));
    await page.screenshot({ path: path.join(OUT, 'season-nojs-phone.png'), fullPage: true });
    results.nojs = { ...s, log: { nonFile: log.nonFile, failed: log.failed } };
    await ctx.close();
  }

  // Add-to-calendar links resolve to existing files (from the 2027-03-01 desktop run)
  const r0 = results.runs.find((r) => r.clock === '2027-03-01' && r.vp === 'desktop');
  for (const it of r0.snap.items) for (const l of it.links) results.ics.push({ day: it.h2 + ' ' + it.ps[0], text: l.text, href: l.href, ...linkFileExists(l.abs) });
  // whole-season link
  {
    const { ctx, page } = await openPage(browser, SEASON, { iso: CLOCKS[0].iso, vp: VIEWPORTS[0] });
    const all = await page.$$eval('a', (as) => as.map((a) => ({ text: a.textContent, href: a.getAttribute('href'), abs: a.href })));
    results.allLinksResolved = all.map((l) => ({ ...l, ...linkFileExists(l.abs) }));
    // follow the Club home link via click
    await Promise.all([page.waitForNavigation(), page.click('footer a')]);
    results.clubHomeNav = { url: page.url(), h1: await page.textContent('h1') };
    await ctx.close();
  }

  await browser.close();
  fs.writeFileSync(path.join(OUT, 'season-results.json'), JSON.stringify(results, null, 2));
  console.log('written');
})().catch((e) => { console.error(e); process.exit(1); });
