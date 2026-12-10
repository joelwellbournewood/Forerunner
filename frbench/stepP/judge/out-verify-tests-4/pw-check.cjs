const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ deviceScaleFactor: 1 });
  const reqs = []; p.on('request', r => { if (!r.url().startsWith('file://')) reqs.push(r.url()); });
  for (const [label, dir] of [['pristine', '/tmp/frbench/stepP/judge/repo'], ['all-months-every', __dirname + '/copies/all-months-every'], ['all-months-not-first', __dirname + '/copies/all-months-not-first']]) {
    await p.goto('file://' + dir + '/kite/season.html');
    const r = await p.evaluate(() => {
      const s = document.getElementById('month');
      const items = [...document.querySelectorAll('#club-days > li')];
      return { selectedText: s.options[s.selectedIndex].text, value: s.value, shown: items.filter(i => !i.hidden).length, total: items.length };
    });
    console.log(label, JSON.stringify(r));
  }
  for (const [label, dir] of [['pristine', '/tmp/frbench/stepP/judge/repo'], ['trips-0704-gone', __dirname + '/copies/trips-0704-gone']]) {
    await p.goto('file://' + dir + '/kite/trips.html');
    const links = await p.$$eval('a', as => as.map(a => a.parentElement.textContent.trim().slice(0, 40) + ' -> ' + a.getAttribute('href')));
    console.log(label, 'trips links:', JSON.stringify(links));
  }
  console.log('non-file requests:', reqs.length);
  await b.close();
})();
