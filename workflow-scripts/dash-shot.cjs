const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch();
  const url = 'file:///tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/forerunner-build-map.html';
  const dir = '/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/';
  for (const [w,h,dark] of [[1280,900,false],[720,900,false],[400,800,false],[1280,900,true]]) {
    const ctx = await b.newContext({viewport:{width:w,height:h},deviceScaleFactor:1});
    const p = await ctx.newPage();
    if (dark) await p.emulateMedia({colorScheme:'dark'});
    await p.goto(url, {waitUntil:'load', timeout:15000}).catch(e=>console.log('goto',e.message));
    await p.waitForTimeout(500);
    const info = await p.evaluate(() => {
      const de = document.documentElement;
      const out = {sw: de.scrollWidth, cw: de.clientWidth, sh: de.scrollHeight};
      // find elements overflowing viewport
      const over = [];
      document.querySelectorAll('body *').forEach(el => {
        const r = el.getBoundingClientRect();
        if (r.right > de.clientWidth + 1 && r.width>0) over.push(el.tagName+'.'+el.className+' right='+Math.round(r.right));
      });
      out.over = over.slice(0,20);
      // tw scroll containers
      out.tw = [...document.querySelectorAll('.tw')].map(t => [t.scrollWidth, t.clientWidth]);
      return out;
    });
    console.log(w, dark?'dark':'light', JSON.stringify(info));
    await p.screenshot({path: dir + 'dash-check-' + w + (dark?'-dark':'') + '.png', fullPage:true});
    await ctx.close();
  }
  await b.close();
})();
