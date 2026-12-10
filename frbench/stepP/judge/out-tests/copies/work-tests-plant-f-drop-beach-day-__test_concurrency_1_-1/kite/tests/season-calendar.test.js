// Checks: the nine .ics files in kite/calendar/ against docs/calendar-research.md (checklist) and kite/events.js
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
const calDir = path.join(kite, 'calendar');

const window = {};
vm.runInNewContext(readEventsSrc(path.join(kite, 'events.js')), { window });
const days = window.KITE_CLUB_DAYS;

const NAMES = [
  '2027-03-07-lake-day.ics',
  '2027-04-04-hill-day.ics',
  '2027-05-02-beach-day.ics',
  '2027-06-06-night-flying.ics',
  '2027-07-04-lake-day.ics',
  '2027-08-08-summer-picnic.ics',
  '2027-09-05-autumn-kite-race.ics',
  '2027-10-03-season-close.ics',
  'season-2027.ics',
];

// Hours to subtract from Swiss time to get UTC: winter time on 7 Mar, summer time on the rest.
// kite/build-calendar.test.mjs rewrites these files while node --test runs files in parallel,
// so wait until a read returns a complete file (ends with END:VCALENDAR + CRLF).
function readCal(file) {
  let buf;
  for (let i = 0; i < 200; i++) {
    buf = fs.readFileSync(file);
    if (buf.toString('utf8').endsWith('END:VCALENDAR\r\n')) return buf;
  }
  return buf;
}

function offsetFor(date) { return date === '2027-03-07' ? 1 : 2; }

function utc(date, hhmm) {
  const [h, m] = hhmm.split(':').map(Number);
  const d = new Date(Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10), h - offsetFor(date), m));
  const p = (n) => String(n).padStart(2, '0');
  return '' + d.getUTCFullYear() + p(d.getUTCMonth() + 1) + p(d.getUTCDate()) + 'T' + p(d.getUTCHours()) + p(d.getUTCMinutes()) + '00Z';
}

function unfold(raw) {
  return raw.replace(/\r\n[ \t]/g, '').split('\r\n').slice(0, -1);
}

function props(lines) {
  const out = [];
  for (const l of lines) {
    const i = l.indexOf(':');
    out.push([l.slice(0, i), l.slice(i + 1)]);
  }
  return out;
}

function veventsOf(lines) {
  const events = [];
  let cur = null;
  for (const l of lines) {
    if (l === 'BEGIN:VEVENT') cur = [];
    else if (l === 'END:VEVENT') { events.push(cur); cur = null; }
    else if (cur) cur.push(l);
  }
  return events;
}

function get(ev, name) {
  const f = props(ev).filter((p) => p[0] === name);
  assert.strictEqual(f.length, 1, name + ' appears once');
  return f[0][1];
}

test('the calendar folder holds exactly the nine expected .ics files', () => {
  assert.deepStrictEqual(fs.readdirSync(calDir).sort(), NAMES.slice().sort());
  assert.strictEqual(days.length, 8);
  days.forEach((d, i) => assert.strictEqual(d.slug + '.ics', NAMES[i]));
});

for (const name of NAMES) {
  test('checklist for ' + name, () => {
    const buf = readCal(path.join(calDir, name));
    const raw = buf.toString('utf8');
    // 14: no BOM, UTF-8, no loadable addresses
    assert.notStrictEqual(buf[0], 0xef, 'no BOM');
    assert.ok(!/https?:|webcal:/i.test(raw), 'no http/https/webcal');
    // 5: CRLF everywhere, ends with CRLF
    assert.ok(raw.endsWith('\r\n'), 'ends with CRLF');
    assert.ok(!/(^|[^\r])\n/.test(raw), 'no bare LF');
    const physical = raw.split('\r\n').slice(0, -1);
    // 6: 75 octets, folds start with space
    for (const l of physical) assert.ok(Buffer.byteLength(l, 'utf8') <= 75, 'line too long: ' + l);
    assert.ok(!physical[0].startsWith(' '));
    const lines = unfold(raw);
    // 2, 3
    assert.strictEqual(lines[0], 'BEGIN:VCALENDAR');
    assert.strictEqual(lines[lines.length - 1], 'END:VCALENDAR');
    const firstEv = lines.indexOf('BEGIN:VEVENT');
    assert.ok(firstEv > 0);
    const header = lines.slice(1, firstEv);
    assert.ok(header.includes('VERSION:2.0'));
    assert.ok(header.some((l) => /^PRODID:.+/.test(l)));
    // 13
    assert.ok(!lines.some((l) => /^METHOD/.test(l)), 'no METHOD');
    // 4
    const evs = veventsOf(lines);
    const wanted = name === 'season-2027.ics' ? days : days.filter((d) => d.slug + '.ics' === name);
    assert.strictEqual(lines.filter((l) => l === 'BEGIN:VEVENT').length, wanted.length);
    assert.strictEqual(lines.filter((l) => l === 'END:VEVENT').length, wanted.length);
    assert.strictEqual(evs.length, wanted.length);
    evs.forEach((ev, i) => {
      const d = wanted[i];
      // 7, 8
      assert.strictEqual(get(ev, 'UID'), 'kite-' + d.slug + '@kite-club.example');
      assert.match(get(ev, 'DTSTAMP'), /^\d{8}T\d{6}Z$/);
      // 9, 10
      assert.ok(!ev.some((l) => /^DURATION/.test(l)));
      const s = get(ev, 'DTSTART');
      const e = get(ev, 'DTEND');
      assert.strictEqual(s, utc(d.date, d.start));
      assert.strictEqual(e, utc(d.date, d.end));
      assert.ok(e > s);
      // 11
      assert.strictEqual(get(ev, 'SUMMARY'), d.title);
      assert.strictEqual(get(ev, 'LOCATION'), d.place.replace(/[,;\\]/g, '\\$&'));
      const desc = get(ev, 'DESCRIPTION');
      if (d.note) assert.ok(desc.includes('moved from 1 Aug\\, the national holiday'), 'note in DESCRIPTION');
      // 12: no unescaped , ; and no stray backslashes
      for (const key of ['SUMMARY', 'LOCATION', 'DESCRIPTION']) {
        const v = get(ev, key);
        assert.ok(!/(^|[^\\])(\\\\)*[,;]/.test(v), 'unescaped , or ; in ' + key);
        assert.ok(!/\\(?![\\;,nN])/.test(v), 'bad backslash in ' + key);
      }
    });
  });
}

test('season file has eight VEVENTs and UIDs are unique across all files', () => {
  const season = unfold(readCal(path.join(calDir, 'season-2027.ics')).toString('utf8'));
  assert.strictEqual(season.filter((l) => l === 'BEGIN:VEVENT').length, 8);
  const seasonUids = season.filter((l) => l.startsWith('UID:'));
  assert.strictEqual(new Set(seasonUids).size, 8);
  const single = NAMES.slice(0, 8).map((n) => {
    const l = unfold(readCal(path.join(calDir, n)).toString('utf8'));
    return l.find((x) => x.startsWith('UID:'));
  });
  assert.strictEqual(new Set(single).size, 8, 'per-day UIDs differ');
  assert.deepStrictEqual(single, seasonUids, 'per-day UIDs equal the season UIDs');
});
