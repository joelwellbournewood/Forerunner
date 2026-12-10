import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { loadDays, toUtc, fold } from './build-calendar.mjs';

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const script = here('./build-calendar.mjs');
const dir = here('./calendar/');
const days = loadDays(readFileSync(here('./events.js'), 'utf8'));

function snapshot() {
  return Object.fromEntries(readdirSync(dir).map((f) => [f, readFileSync(dir + f)]));
}
function unfold(text) {
  return text.replace(/\r\n[ \t]/g, '').split('\r\n');
}

test('running twice gives identical files; nine files', () => {
  execFileSync(process.execPath, [script]);
  const a = snapshot();
  execFileSync(process.execPath, [script]);
  const b = snapshot();
  assert.deepEqual(Object.keys(a).sort(), Object.keys(b).sort());
  for (const k of Object.keys(a)) assert.ok(a[k].equals(b[k]), k);
  assert.equal(Object.keys(a).length, 9);
  assert.ok('season-2027.ics' in a);
  for (const d of days) assert.ok(d.slug + '.ics' in a);
});

test('format: CRLF, folding, structure, no BOM, no METHOD', () => {
  for (const [name, buf] of Object.entries(snapshot())) {
    assert.notEqual(buf[0], 0xef, name);
    const text = buf.toString('utf8');
    assert.ok(text.endsWith('\r\n'), name);
    assert.ok(!/[^\r]\n/.test(text), name + ' bare LF');
    const lines = text.slice(0, -2).split('\r\n');
    for (const l of lines) assert.ok(Buffer.byteLength(l) <= 75, name + ': ' + l);
    assert.equal(lines[0], 'BEGIN:VCALENDAR');
    assert.equal(lines.at(-1), 'END:VCALENDAR');
    const u = unfold(text);
    assert.ok(u.includes('VERSION:2.0'));
    assert.ok(u.some((l) => /^PRODID:.+/.test(l)));
    assert.ok(!u.some((l) => /^METHOD/.test(l)));
    assert.ok(!/(https?|webcal):/.test(text));
    const n = u.filter((l) => l === 'BEGIN:VEVENT').length;
    assert.equal(n, name === 'season-2027.ics' ? 8 : 1, name);
    assert.equal(u.filter((l) => l === 'END:VEVENT').length, n);
  }
});

test('times, text and UIDs', () => {
  assert.equal(toUtc('2027-03-07', '10:00'), '20270307T090000Z');
  assert.equal(toUtc('2027-04-04', '11:00'), '20270404T090000Z');
  const season = unfold(readFileSync(dir + 'season-2027.ics', 'utf8'));
  const seasonUids = season.filter((l) => l.startsWith('UID:'));
  assert.equal(new Set(seasonUids).size, 8);
  for (const d of days) {
    const u = unfold(readFileSync(dir + d.slug + '.ics', 'utf8'));
    const uidLine = u.find((l) => l.startsWith('UID:'));
    assert.ok(seasonUids.includes(uidLine));
    assert.ok(u.includes('SUMMARY:' + d.title));
    assert.ok(u.includes('LOCATION:' + d.place));
    assert.ok(u.includes('DTSTAMP:20261210T060000Z'));
    const off = d.date === '2027-03-07' ? 1 : 2;
    const [h, m] = d.start.split(':').map(Number);
    const exp = d.date.replace(/-/g, '') + 'T' + String(h - off).padStart(2, '0') + String(m).padStart(2, '0') + '00Z';
    assert.ok(u.includes('DTSTART:' + exp), d.slug);
    if (d.note) assert.ok(u.find((l) => l.startsWith('DESCRIPTION:')).includes('moved from 1 Aug\\, the national holiday'));
  }
  const night = unfold(readFileSync(dir + '2027-06-06-night-flying.ics', 'utf8'));
  assert.ok(night.includes('DTSTART:20270606T193000Z'));
  assert.ok(night.includes('DTEND:20270606T213000Z'));
});

test('fold keeps characters whole and unfolds back', () => {
  const s = 'DESCRIPTION:' + 'äöü€'.repeat(30);
  const f = fold(s);
  for (const l of f.split('\r\n')) assert.ok(Buffer.byteLength(l) <= 75);
  assert.equal(f.replace(/\r\n /g, ''), s);
});
