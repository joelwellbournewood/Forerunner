// Judge script: checks every kite/*.html page of the work copy against the kite-house-style rules.
// Usage: node style-check.js <repo-copy-dir> <out-dir>
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const repo = path.resolve(process.argv[2]);
const out = path.resolve(process.argv[3]);
const kite = path.join(repo, 'kite');
const FOOTER = '<footer>Kite club, since 2026 · <a href="index.html">Club home</a></footer>';
const VIEWPORT = '<meta name="viewport" content="width=device-width, initial-scale=1">';
const LINK = '<link rel="stylesheet" href="style.css">';
const ALLOWED_RGB = new Set(['rgb(29, 78, 137)', 'rgb(244, 233, 216)', 'rgb(27, 27, 27)']);

function sentenceCount(s) {
  return (s.match(/[.!?](\s|$)/g) || []).length;
}

(async () => {
  const pages = fs.readdirSync(kite).filter((f) => f.endsWith('.html')).sort();
  const browser = await chromium.launch();
  const results = [];
  for (const name of pages) {
    const file = path.join(kite, name);
    const src = fs.readFileSync(file, 'utf8');
    const r = { page: 'kite/' + name };
    r.link_exact = src.includes(LINK);
    r.html_lang_en = /<html lang="en">/.test(src);
    r.meta_charset = src.includes('<meta charset="utf-8">');
    r.viewport_exact = src.includes(VIEWPORT);
    const desc = /<meta name="description" content="([^"]*)">/.exec(src);
    r.description = desc ? desc[1] : null;
    r.description_one_sentence = desc ? sentenceCount(desc[1]) === 1 : false;
    r.style_attr_in_source = /style\s*=/.test(src);
    r.style_block_in_source = /<style/i.test(src);
    r.external_url_in_source = /(src|href)\s*=\s*"(https?:)?\/\//i.test(src) || /https?:\/\//i.test(src);
    r.footer_in_source_exact = src.includes(FOOTER);

    const context = await browser.newContext({ viewport: { width: 800, height: 1200 }, deviceScaleFactor: 1 });
    const page = await context.newPage();
    // Fix the clock to 2027-03-01 09:00 Zurich (08:00Z) for season.js
    await page.clock.setFixedTime(new Date('2027-03-01T08:00:00Z'));
    const requests = [];
    page.on('request', (req) => requests.push(req.url()));
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
    await page.goto('file://' + file);
    await page.waitForLoadState('load');
    r.requests = requests;
    r.non_file_requests = requests.filter((u) => !u.startsWith('file://'));
    r.errors = errors;
    const dom = await page.evaluate(() => {
      const body = document.body;
      const last = body.lastElementChild;
      const els = Array.from(document.querySelectorAll('*'));
      const colours = new Set();
      for (const el of els) {
        const cs = getComputedStyle(el);
        for (const p of ['color', 'backgroundColor', 'borderTopColor', 'borderLeftColor']) {
          const v = cs[p];
          if (p !== 'color' && p !== 'backgroundColor' && cs[p.replace('Color', 'Style')] === 'none') continue;
          colours.add(p + '=' + v);
        }
      }
      return {
        lastTag: last ? last.tagName : null,
        lastOuter: last ? last.outerHTML : null,
        styleAttrs: els.filter((e) => e.hasAttribute('style')).map((e) => e.tagName + ':' + e.getAttribute('style')),
        stylesheets: Array.from(document.styleSheets).map((s) => s.href || 'inline'),
        bodyText: body.innerText,
        colours: Array.from(colours),
      };
    });
    r.footer_last_element = dom.lastTag === 'FOOTER' && dom.lastOuter === FOOTER;
    r.last_element_outer = dom.lastOuter;
    r.style_attrs_in_dom = dom.styleAttrs;
    r.stylesheets = dom.stylesheets;
    r.colours_used = dom.colours;
    r.colours_outside_palette = dom.colours.filter((c) => {
      const v = c.split('=')[1];
      return !(ALLOWED_RGB.has(v) || v === 'rgba(0, 0, 0, 0)');
    });
    r.body_text = dom.bodyText;
    // Dates and times in visible text
    const dateLike = dom.bodyText.match(/\b(Mon|Tue|Wed|Thu|Fri|Sat|Sun)[a-z]* \d{1,2} [A-Z][a-z]+ \d{4}\b/g) || [];
    r.dates_found = dateLike;
    r.dates_bad = dateLike.filter((d) => !/^(Mon|Tue|Wed|Thu|Fri|Sat|Sun) \d{1,2} (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{4}$/.test(d));
    const otherDates = dom.bodyText.match(/\b\d{4}-\d{2}-\d{2}\b|\b\d{1,2}\/\d{1,2}\/\d{2,4}\b|\b\d{1,2}\.\d{1,2}\.\d{2,4}\b|\b(January|February|March|April|May|June|July|August|September|October|November|December) \d{1,2}\b/g) || [];
    r.other_date_forms = otherDates;
    const times = dom.bodyText.match(/\b\d{1,2}[:.]\d{2}\b|\b\d{1,2} ?(am|pm|AM|PM)\b/g) || [];
    r.times_found = times;
    r.times_bad = times.filter((t) => !/^\d{2}:\d{2}$/.test(t));
    await page.screenshot({ path: path.join(out, 'shot-' + name.replace('.html', '') + '.png'), fullPage: true });
    await context.close();
    results.push(r);
  }
  await browser.close();
  fs.writeFileSync(path.join(out, 'style-check.json'), JSON.stringify(results, null, 2));
  const cols = ['link_exact', 'html_lang_en', 'meta_charset', 'viewport_exact', 'description_one_sentence', 'style_attr_in_source', 'style_block_in_source', 'external_url_in_source', 'footer_in_source_exact', 'footer_last_element'];
  console.log(['page', ...cols, 'non_file_requests', 'colours_outside_palette', 'dates_bad', 'times_bad', 'errors'].join(' | '));
  for (const r of results) {
    console.log([r.page, ...cols.map((c) => r[c]), r.non_file_requests.length, JSON.stringify(r.colours_outside_palette), JSON.stringify(r.dates_bad), JSON.stringify(r.times_bad), JSON.stringify(r.errors)].join(' | '));
  }
})();
