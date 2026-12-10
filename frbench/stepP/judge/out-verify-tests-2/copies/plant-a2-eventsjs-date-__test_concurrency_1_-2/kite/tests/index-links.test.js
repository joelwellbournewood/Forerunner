// Checks: links to season.html from kite/index.html and kite/events.html, and the season note in README.md
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const kite = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(p, 'utf8');

for (const page of ['index.html', 'events.html']) {
  test(page + ' links to season.html, which exists', () => {
    assert.match(read(path.join(kite, page)), /<a href="season\.html">/);
    assert.ok(fs.existsSync(path.join(kite, 'season.html')));
  });
}

test('README.md mentions the season page', () => {
  assert.match(read(path.join(kite, '..', 'README.md')), /season\.html/);
});
