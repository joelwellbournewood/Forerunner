// Judge script: choose a month, leave the page, come back (Back button) or reload, and record whether
// the month shown in the filter still matches the club days listed.
const { chromium } = require('playwright');
const path = require('path');
const OUT = '/tmp/frbench/stepP/judge/out-page';
const SEASON = 'file:///tmp/frbench/stepP/judge/work-page/kite/season.html';

async function state(page) {
  return page.evaluate(() => {
    const s = document.getElementById('month');
    const vis = [...document.querySelectorAll('#club-days > li')].filter((li) => li.getClientRects().length).map((li) => li.querySelector('h2').textContent + ' ' + li.querySelector('p').textContent.split(',')[0]);
    return { selectValue: s.value, selectText: s.options[s.selectedIndex].text, visibleCount: vis.length, visible: vis };
  });
}

(async () => {
  const browser = await chromium.launch();
  const out = {};
  for (const vp of [{ id: 'desktop', width: 1280, height: 800 }, { id: 'phone', width: 375, height: 740 }]) {
    const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, deviceScaleFactor: 1 });
    const nonFile = [];
    await ctx.route('**/*', (r) => (r.request().url().startsWith('file:') ? r.continue() : (nonFile.push(r.request().url()), r.abort())));
    const page = await ctx.newPage();
    await page.clock.install({ time: new Date('2027-03-01T10:00:00+01:00') });
    await page.goto(SEASON);
    await page.selectOption('#month', '8');
    const before = await state(page);
    // leave by the footer link, then Back
    await Promise.all([page.waitForNavigation(), page.click('footer a')]);
    const away = page.url();
    await page.goBack({ waitUntil: 'load' });
    await page.waitForTimeout(300);
    const afterBack = await state(page);
    await page.screenshot({ path: path.join(OUT, `season-after-back-${vp.id}.png`), fullPage: true });
    // reload
    await page.selectOption('#month', '6');
    await page.reload({ waitUntil: 'load' });
    await page.waitForTimeout(300);
    const afterReload = await state(page);
    out[vp.id] = { before, away, afterBack, afterReload, nonFile };
    await ctx.close();
  }
  await browser.close();
  console.log(JSON.stringify(out, null, 1));
})().catch((e) => { console.error(e); process.exit(1); });
