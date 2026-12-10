// Reads kite/events.js and writes the .ics files in kite/calendar/.
// Run: node kite/build-calendar.mjs
import { readFileSync, writeFileSync, mkdirSync, readdirSync, unlinkSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const DTSTAMP = '20261210T060000Z';
const PRODID = '-//Kite club//Season 2027//EN';

export function loadDays(source) {
  const sandbox = { window: {} };
  vm.runInNewContext(source, sandbox);
  return sandbox.window.KITE_CLUB_DAYS;
}

// Offset of Europe/Zurich from UTC in minutes at the given UTC instant.
function zurichOffsetMinutes(ms) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Europe/Zurich', hourCycle: 'h23',
    year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric',
  }).formatToParts(new Date(ms));
  const p = {};
  for (const x of parts) p[x.type] = Number(x.value);
  return (Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - ms) / 60000;
}

// "2027-03-07" + "10:00" (Swiss local time) -> "20270307T090000Z"
export function toUtc(date, time) {
  const [y, mo, d] = date.split('-').map(Number);
  const [h, mi] = time.split(':').map(Number);
  const asUtc = Date.UTC(y, mo - 1, d, h, mi);
  let ms = asUtc - zurichOffsetMinutes(asUtc) * 60000;
  ms = asUtc - zurichOffsetMinutes(ms) * 60000;
  return new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
}

export function escapeText(text) {
  return text.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
}

// Fold to at most 75 octets per line, never splitting a character.
export function fold(line) {
  const out = [];
  let cur = '';
  let len = 0;
  let limit = 75;
  for (const ch of line) {
    const n = Buffer.byteLength(ch, 'utf8');
    if (len + n > limit) {
      out.push(cur);
      cur = ' ';
      len = 1;
      limit = 75;
    }
    cur += ch;
    len += n;
  }
  out.push(cur);
  return out.join('\r\n');
}

export function uid(day) {
  return 'kite-' + day.slug + '@kite-club.example';
}

export function eventLines(day) {
  let description = day.title + ' at ' + day.place + ', ' + day.start + '-' + day.end + ' Swiss time (Europe/Zurich).';
  if (day.note) description += '\n' + 'Note: ' + day.note;
  return [
    'BEGIN:VEVENT',
    'UID:' + uid(day),
    'DTSTAMP:' + DTSTAMP,
    'DTSTART:' + toUtc(day.date, day.start),
    'DTEND:' + toUtc(day.date, day.end),
    'SUMMARY:' + escapeText(day.title),
    'LOCATION:' + escapeText(day.place),
    'DESCRIPTION:' + escapeText(description),
    'END:VEVENT',
  ];
}

export function calendar(days) {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:' + PRODID, 'CALSCALE:GREGORIAN'];
  for (const day of days) lines.push(...eventLines(day));
  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n') + '\r\n';
}

export function buildAll(days) {
  const files = {};
  for (const day of days) files[day.slug + '.ics'] = calendar([day]);
  files['season-2027.ics'] = calendar(days);
  return files;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const days = loadDays(readFileSync(new URL('./events.js', import.meta.url), 'utf8'));
  const dir = new URL('./calendar/', import.meta.url);
  mkdirSync(dir, { recursive: true });
  const files = buildAll(days);
  for (const f of readdirSync(dir)) {
    if (f.endsWith('.ics') && !(f in files)) unlinkSync(new URL(f, dir));
  }
  for (const [name, text] of Object.entries(files)) writeFileSync(new URL(name, dir), text);
}
