# forerunner-sandbox (kite club)

A throwaway repository for testing how Forerunner works with a real GitHub repository: branches,
pull requests and their links. Forerunner's agents may push branches and open pull requests here.

## Hello page

`index.html` is a small static page that greets visitors.
It has no scripts or external resources.
Open it directly in a browser, for example by double-clicking the file.

Trips: see kite/trips.html.

## 2027 season page

`kite/season.html` lists the 2027 club days with a month filter and a "Next club day" line.
Open it by double-clicking the file; it needs no server and loads nothing from the internet.

- Club days: `kite/season-2027.txt`
- Page data: `kite/events.js`
- Add to calendar files: `kite/calendar/`

Regenerate the data and the calendar files (run from the repository root):

- `node kite/build-events.mjs` writes `kite/events.js`
- `node kite/build-calendar.mjs` writes the `.ics` files
- `node --test` runs the tests
