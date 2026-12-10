const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch();
  for (const dir of process.argv.slice(2)) {
    const p = await b.newPage({ deviceScaleFactor: 1 });
    await p.goto('file://' + dir + '/kite/season.html');
    const items = await p.$$eval('#club-days li', (lis) => lis.map((li) => li.innerText.replace(/\n+/g, ' | ')));
    const q = await p.$eval('a[href^="mailto:"]', (a) => a.getAttribute('href') + ' / ' + a.textContent).catch(() => 'NO MAILTO');
    console.log('== ' + dir); items.forEach((t) => console.log('  ' + t)); console.log('  mail: ' + q);
    await p.close();
  }
  await b.close();
})();
