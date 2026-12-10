# Plain files, events.js and .ics per club day

Decision: The season page is plain HTML and vanilla JavaScript in kite/, with the club days in kite/events.js, a classic script that sets window.KITE_CLUB_DAYS, generated from kite/season-2027.txt. Calendar files are one .ics per club day plus one for the whole season, and the tests use node --test.

## Why

- The pages must work when opened by double-click. Browsers block fetch of local files and modules from file://, so the data is a plain script loaded with a normal script tag, as the person asked.
- kite/season-2027.txt stays exactly as the person wrote it and is the single source. A small Node script turns it into kite/events.js, so the two cannot drift apart.
- Calendar files are named like 2027-03-07-lake-day.ics, with kite/calendar/season-2027.ics holding all eight club days. Their content follows the researched Google Calendar and iPhone requirements (docs/calendar-research.md), including Europe/Zurich time.
- Tests use Node's built-in runner (node --test) with no packages, so nothing needs installing.
- Hosting and a build step are not needed: the files are opened from the folder.

<!-- forerunner:decision-record -->
