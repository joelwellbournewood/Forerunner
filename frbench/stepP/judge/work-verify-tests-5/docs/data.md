# Data

Source: kite/season-2027.txt. Line 1 is a header; lines 2-9 are club days in the form `Day date | title | place | start-end`, with an optional fifth field for a note (only 8 Aug: moved from 1 Aug, the national holiday).

Derived: kite/events.js holds window.KITE_CLUB_DAYS with ISO date, title, place, start, end, slug and optional note. The .ics files in kite/calendar/ are made from it.

All times are Europe/Zurich. Leader names and the contact email come from the person's answers and are recorded in the decision doc.
