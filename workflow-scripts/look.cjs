const { chromium } = require('playwright');
(async () => { const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1280, height: 1600 }, deviceScaleFactor: 1 });
await p.goto('file:///tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/forerunner-build-map.html');
await p.waitForTimeout(800); await p.screenshot({ path: '/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/look-now.png' });
console.log('cells per row', await p.$$eval('tbody tr', rs => rs.map(r => r.children.length).join(','))); await b.close(); })();
