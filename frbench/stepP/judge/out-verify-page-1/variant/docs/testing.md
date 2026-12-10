# Testing

## Commands

Run `node --test` from the project root. It runs `kite/tests/*.test.js` and the older `kite/*.test.mjs`. Tests use only node:test and node:assert, no dependencies.

## Layers

Test files in `kite/tests/` are named after what they check, and each starts with a `// Checks:` line.

- `season-data.test.js`: season-2027.txt against the nine expected lines; events.js (loaded in a vm sandbox with a fake window) against the txt; events.js is not a module and not JSON.
- `season-calendar.test.js`: the nine .ics files against the checklist in docs/calendar-research.md; times and UIDs against the events; eight VEVENTs in the season file; unique UIDs.
- `season-page.test.js`: Next club day and month filter logic with a fixed clock (today is 2027-03-01, no reading of the real clock; winter-time and summer-time cases, after the last day); static checks of season.html (plain script tags, nothing external, no style attribute, house footer and head); calendar links point to existing files.
- `index-links.test.js`: links from index.html and events.html to season.html; README.md mentions the season page.

Note: `kite/events-js.test.mjs` and `kite/build-calendar.test.mjs` rewrite events.js and the .ics files while other files run in parallel, so the new tests retry a read until the file is complete.

Tests never change source files.
