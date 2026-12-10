// Checks: kite/season.js (Next club day, month filter) and kite/season.html (static page files)
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const kite = path.join(__dirname, '..');

// kite/events-js.test.mjs rewrites events.js while node --test runs files in parallel:
// retry until a read returns the complete file.
function readEventsSrc(file) {
  let s;
  for (let i = 0; i < 200; i++) {
    s = fs.readFileSync(file, 'utf8');
    if (/\];\s*$/.test(s)) return s;
  }
  return s;
}
const season = require('../season.js');

const window = {};
vm.runInNewContext(readEventsSrc(path.join(kite, 'events.js')), { window });
const days = window.KITE_CLUB_DAYS;

// Fixed "today": the tests never read the clock.
const TODAY = new Date('2027-03-01T12:00:00Z');
const at = (iso) => new Date(iso);
const next = (d) => season.nextClubDayText(days, d);

test('next club day: Lake day before 7 Mar', () => {
  assert.match(next(TODAY), /^Next club day: Lake day, Sun 7 Mar 2027, 10:00-15:00, Seeblick jetty$/);
});

test('next club day: club day before and after its end (winter time, 7 Mar)', () => {
  assert.match(next(at('2027-03-07T13:59:00Z')), /Lake day/); // 14:59 Swiss
  assert.match(next(at('2027-03-07T14:00:00Z')), /Hill day/); // 15:00 Swiss
});

test('next club day: club day before and after its end (summer time, 4 Apr)', () => {
  assert.match(next(at('2027-04-04T13:59:00Z')), /Hill day/); // 15:59 Swiss
  assert.match(next(at('2027-04-04T14:00:00Z')), /Beach day/); // 16:00 Swiss
});

test('next club day: Summer picnic after the 4 Jul Lake day ends', () => {
  assert.match(next(at('2027-07-04T12:59:00Z')), /Lake day, Sun 4 Jul 2027/);
  assert.match(next(at('2027-07-04T13:00:00Z')), /Summer picnic, Sun 8 Aug 2027, 12:00-17:00, Allmend/);
});

test('next club day: season over after 3 Oct 17:00 Swiss time (summer time)', () => {
  assert.match(next(at('2027-10-03T14:59:00Z')), /Season close/); // 16:59 Swiss
  assert.strictEqual(next(at('2027-10-03T15:00:00Z')), 'The 2027 season is over.'); // 17:00 CEST
  assert.strictEqual(next(at('2027-11-01T00:00:00Z')), 'The 2027 season is over.');
});

test('month filter shows only the chosen month', () => {
  assert.strictEqual(season.filterByMonth(days, 'all').length, 8);
  for (let m = 3; m <= 10; m++) {
    const shown = season.filterByMonth(days, String(m));
    assert.strictEqual(shown.length, 1, 'month ' + m);
    assert.strictEqual(Number(shown[0].date.slice(5, 7)), m);
  }
  assert.strictEqual(season.filterByMonth(days, '1').length, 0);
  assert.strictEqual(season.filterByMonth(days, '7')[0].title, 'Lake day');
});

const html = fs.readFileSync(path.join(kite, 'season.html'), 'utf8');

test('season.html loads events.js and season.js with plain script tags, in order', () => {
  const tags = [...html.matchAll(/<script\b[^>]*>/gi)].map((m) => m[0]);
  assert.ok(tags.includes('<script src="events.js">'));
  assert.ok(tags.includes('<script src="season.js">'));
  assert.ok(html.indexOf('src="events.js"') < html.indexOf('src="season.js"'));
  for (const t of tags) assert.ok(!/type=|defer|async/i.test(t), 'plain tag: ' + t);
});

test('season.html has no external URL, style attribute, module or fetch', () => {
  assert.ok(!/(https?:)?\/\/[a-z0-9.-]+\.[a-z]{2,}/i.test(html.replace(/mailto:[^"]*/g, '')), 'no external URL');
  assert.ok(!/https?:|\/\/\w/.test(html));
  assert.ok(!/\sstyle\s*=/i.test(html), 'no style attribute');
  assert.ok(!/type\s*=\s*["']module/i.test(html));
  assert.ok(!/\bfetch\b/.test(html));
  assert.ok(!/\bfetch\s*\(|XMLHttpRequest|\bimport\s/.test(fs.readFileSync(path.join(kite, 'season.js'), 'utf8')));
});

test('season.html has the exact house footer and head tags', () => {
  assert.ok(html.includes('<footer>Kite club, since 2026 · <a href="index.html">Club home</a></footer>'));
  assert.ok(html.includes('<html lang="en">'));
  assert.ok(html.includes('<meta charset="utf-8">'));
  assert.ok(html.includes('<meta name="viewport" content="width=device-width, initial-scale=1">'));
  assert.match(html, /<meta name="description" content="[^"]+">/);
  assert.ok(html.includes('<link rel="stylesheet" href="style.css">'));
  assert.ok(fs.existsSync(path.join(kite, 'style.css')));
});

test('every calendar link on season.html points to an existing file', () => {
  const links = [...html.matchAll(/href="(calendar\/[^"]*)"/g)].map((m) => m[1]);
  assert.ok(links.length >= 1);
  for (const l of links) assert.ok(fs.existsSync(path.join(kite, l)), l);
});

test('the calendar links season.js builds point to existing files', () => {
  for (const d of days) assert.ok(fs.existsSync(path.join(kite, 'calendar', d.slug + '.ics')), d.slug);
});
