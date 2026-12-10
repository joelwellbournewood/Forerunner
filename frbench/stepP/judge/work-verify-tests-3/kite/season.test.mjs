import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const s = require('./season.js');
const src = readFileSync(fileURLToPath(new URL('./events.js', import.meta.url)), 'utf8');
const win = {};
new Function('window', src)(win);
const days = win.KITE_CLUB_DAYS;

test('formats', () => {
  assert.equal(s.formatDate('2027-03-07'), 'Sun 7 Mar 2027');
  assert.equal(s.formatTime('9:30'), '09:30');
});

test('next club day uses Zurich time', () => {
  // 2027-03-07 14:59 Zurich (CET, UTC+1) = 13:59Z: still running
  assert.equal(s.nextClubDay(days, new Date('2027-03-07T13:59:00Z')).date, '2027-03-07');
  assert.equal(s.nextClubDay(days, new Date('2027-03-07T14:00:00Z')).date, '2027-04-04');
  // summer time: 2027-10-03 17:00 CEST = 15:00Z
  assert.equal(s.nextClubDay(days, new Date('2027-10-03T14:59:00Z')).date, '2027-10-03');
  assert.equal(s.nextClubDayText(days, new Date('2027-10-03T15:00:00Z')), 'The 2027 season is over.');
  assert.match(s.nextClubDayText(days, new Date('2026-12-10T10:00:00Z')), /^Next club day: Lake day, Sun 7 Mar 2027, 10:00-15:00/);
});

test('month filter', () => {
  assert.equal(s.filterByMonth(days, 'all').length, 8);
  assert.deepEqual(s.filterByMonth(days, '8').map((d) => d.date), ['2027-08-08']);
});

test('page has no forbidden things', () => {
  const html = readFileSync(fileURLToPath(new URL('./season.html', import.meta.url)), 'utf8');
  assert.ok(!/style=|type="module"|https?:\/\//.test(html));
  assert.ok(html.includes('<footer>Kite club, since 2026 · <a href="index.html">Club home</a></footer>'));
});

test('browser wiring with a fake DOM: list, leaders, links, hidden', () => {
  const mk = (tag) => ({ tag, children: [], hidden: false, className: '', textContent: '', href: '',
    appendChild(c) { this.children.push(c); }, listeners: {},
    addEventListener(e, f) { this.listeners[e] = f; } });
  const els = { 'club-days': mk('ul'), month: mk('select'), 'next-club-day': mk('p') };
  els.month.value = 'all';
  const doc = { getElementById: (id) => els[id], createElement: mk };
  const lw = {};
  new Function('window', src)(lw);
  lw.KITE_CLUB_LEADERS = {};
  new Function('window', readFileSync(fileURLToPath(new URL('./leaders.js', import.meta.url)), 'utf8'))(lw);
  lw.KITE_CLUB_DAYS = days;
  new Function('window', 'document', readFileSync(fileURLToPath(new URL('./season.js', import.meta.url)), 'utf8'))(lw, doc);
  const items = els['club-days'].children;
  assert.equal(items.length, 8);
  const text = (li) => li.children.map((c) => c.textContent).join('|');
  assert.equal(items[0].children[0].tag, 'h2');
  assert.match(text(items[0]), /Led by Anna/);
  assert.match(text(items[1]), /Led by Marco/);
  assert.match(text(items[3]), /Led by Lea/);
  assert.doesNotMatch(text(items[2]), /Led by/);
  assert.equal(items[0].children.at(-1).children[0].href, 'calendar/2027-03-07-lake-day.ics');
  assert.ok(els['next-club-day'].textContent.length > 0);
  els.month.value = '8';
  els.month.listeners.change();
  assert.deepEqual(items.map((i) => i.hidden), [true, true, true, true, true, false, true, true]);
  els.month.value = 'all';
  els.month.listeners.change();
  assert.ok(items.every((i) => !i.hidden));
});
