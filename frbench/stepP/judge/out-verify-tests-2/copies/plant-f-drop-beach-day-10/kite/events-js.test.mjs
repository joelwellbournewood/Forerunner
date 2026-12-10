import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('./build-events.mjs', import.meta.url));
const file = new URL('./events.js', import.meta.url);

test('events.js loads as a classic script with eight days', () => {
  execFileSync(process.execPath, [script]);
  const first = readFileSync(file, 'utf8');
  execFileSync(process.execPath, [script]);
  assert.equal(readFileSync(file, 'utf8'), first);
  assert.match(first, /^\/\/ Generated/);
  assert.doesNotMatch(first, /\b(import|export|fetch|require)\b|https?:/);
  const ctx = { window: {} };
  vm.runInNewContext(first, ctx);
  const days = ctx.window.KITE_CLUB_DAYS;
  assert.equal(days.length, 8);
  assert.equal(days[0].slug, '2027-03-07-lake-day');
  assert.equal(days[5].slug, '2027-08-08-summer-picnic');
  assert.equal(days[5].note, 'moved from 1 Aug, the national holiday');
  assert.equal(days.filter((d) => d.note).length, 1);
});
