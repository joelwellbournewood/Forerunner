// Control: after Back, does the keyboard path on the native select fire change at all when the value DOES change?
const { chromium } = require('playwright');
const URL = 'file:///tmp/frbench/stepP/judge/work-verify-page-0/kite/season.html';
(async () => {
  const b = await chromium.launch();
  const page = await (await b.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 })).newPage();
  await page.goto(URL);
  await page.selectOption('#month', '8');
  await Promise.all([page.waitForNavigation(), page.click('footer a')]);
  await page.goBack({ waitUntil: 'load' });
  await page.waitForTimeout(300);
  const st = () => page.evaluate(() => ({ v: document.getElementById('month').value, vis: [...document.querySelectorAll('#club-days > li')].filter((li) => !li.hidden).length, chg: window.__chg }));
  await page.evaluate(() => { window.__chg = 0; document.getElementById('month').addEventListener('change', () => window.__chg++); });
  const s0 = await st();
  await page.focus('#month');
  await page.keyboard.press('Enter'); await page.waitForTimeout(200);
  await page.keyboard.press('Enter'); await page.waitForTimeout(300);
  const sameValue = await st();
  await page.focus('#month');
  await page.keyboard.press('Enter'); await page.waitForTimeout(200);
  await page.keyboard.press('ArrowDown'); await page.waitForTimeout(100);
  await page.keyboard.press('Enter'); await page.waitForTimeout(300);
  const nextValue = await st();
  await page.focus('#month');
  await page.keyboard.press('ArrowUp'); await page.waitForTimeout(300);
  const backToAug = await st();
  console.log(JSON.stringify({ s0, sameValue, nextValue, backToAug }));
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
