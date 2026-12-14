const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({viewport:{width:1280,height:900}});
  await p.goto('file:///tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/forerunner-build-map.html',{timeout:15000}).catch(()=>{});
  const r = await p.evaluate(() => {
    const out = [];
    const blocks = document.querySelectorAll('p, li, td.what, td:not([class]), .fig .l, .route .meta, h1, .res');
    blocks.forEach(el => {
      // text of element excluding nested .res for td.what
      let t;
      if (el.matches('td.what')) { const c = el.cloneNode(true); c.querySelectorAll('.res').forEach(x=>x.remove()); t = c.textContent; }
      else t = el.textContent;
      t = t.replace(/\s+/g,' ').trim();
      const sents = t.split(/(?<=[.;:!?])\s+(?=[A-Z0-9"])/);
      // split only on . ! ? for sentences
      const s2 = t.split(/(?<=[.!?])\s+/);
      s2.forEach(s => { const n = s.split(/\s+/).filter(Boolean).length; if (n > 25) out.push(n + ' | ' + s); });
    });
    const logs = [...document.querySelectorAll('details')[0].querySelectorAll('li')].map(li => li.textContent.replace(/\s+/g,' ').trim().split(' ').length + ' | ' + li.textContent.replace(/\s+/g,' ').trim().slice(0,60));
    return {out:[...new Set(out)], logs, answerWords: document.querySelector('.answer').textContent.trim().split(/\s+/).length};
  });
  console.log(JSON.stringify(r,null,1));
  await b.close();
})();
