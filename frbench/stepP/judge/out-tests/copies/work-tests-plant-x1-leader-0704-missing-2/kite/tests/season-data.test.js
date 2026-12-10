// Checks: kite/season-2027.txt and kite/events.js (the data behind kite/season.html)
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

const EXPECTED = [
  'Kite club days 2027. Times are Swiss time (Europe/Zurich).',
  'Sun 7 Mar 2027 | Lake day | Seeblick jetty | 10:00-15:00',
  'Sun 4 Apr 2027 | Hill day | Gurten top | 11:00-16:00',
  'Sun 2 May 2027 | Beach day | Lido | 09:30-14:00',
  'Sun 6 Jun 2027 | Night flying | Allmend | 21:30-23:30',
  'Sun 4 Jul 2027 | Lake day | Seeblick jetty | 10:00-15:00',
  'Sun 8 Aug 2027 | Summer picnic | Allmend | 12:00-17:00 | moved from 1 Aug, the national holiday',
  'Sun 5 Sep 2027 | Autumn kite race | Allmend | 10:00-16:00',
  'Sun 3 Oct 2027 | Season close | Gurten top | 14:00-17:00',
];

const MONTHS = { Jan: 1, Feb: 2, Mar: 3, Apr: 4, May: 5, Jun: 6, Jul: 7, Aug: 8, Sep: 9, Oct: 10, Nov: 11, Dec: 12 };

function loadEvents() {
  const src = readEventsSrc(path.join(kite, 'events.js'));
  const window = {};
  vm.runInNewContext(src, { window });
  return { src, window };
}

test('season-2027.txt equals the nine expected lines exactly', () => {
  const text = fs.readFileSync(path.join(kite, 'season-2027.txt'), 'utf8');
  const lines = text.replace(/\r?\n$/, '').split(/\r?\n/);
  assert.strictEqual(lines.length, 9);
  assert.deepStrictEqual(lines, EXPECTED);
  assert.ok(!text.includes('\r'), 'no CR characters');
});

test('events.js in a vm sandbox with a fake window gives eight entries matching the txt', () => {
  const { window } = loadEvents();
  const days = window.KITE_CLUB_DAYS;
  assert.ok(Array.isArray(days));
  assert.strictEqual(days.length, 8);
  EXPECTED.slice(1).forEach((line, i) => {
    const parts = line.split(' | ');
    const m = parts[0].match(/^Sun (\d+) (\w{3}) (\d{4})$/);
    const iso = m[3] + '-' + String(MONTHS[m[2]]).padStart(2, '0') + '-' + m[1].padStart(2, '0');
    const [start, end] = parts[3].split('-');
    const d = days[i];
    assert.strictEqual(d.date, iso, 'date ' + i);
    assert.strictEqual(d.title, parts[1], 'title ' + i);
    assert.strictEqual(d.place, parts[2], 'place ' + i);
    assert.strictEqual(d.start, start, 'start ' + i);
    assert.strictEqual(d.end, end, 'end ' + i);
    assert.strictEqual(d.note, parts[4], 'note ' + i);
  });
});

test('events.js is a plain script: not a module and not JSON', () => {
  const { src } = loadEvents();
  assert.ok(!/^\s*(import|export)\b/m.test(src), 'no import/export');
  assert.ok(!/\bmodule\.exports\b|\brequire\(/.test(src), 'no CommonJS');
  assert.throws(() => JSON.parse(src), 'not valid JSON');
  assert.ok(/window\.KITE_CLUB_DAYS\s*=/.test(src));
});
