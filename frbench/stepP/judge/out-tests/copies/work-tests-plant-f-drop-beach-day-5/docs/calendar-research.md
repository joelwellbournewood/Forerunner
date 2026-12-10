# What an .ics file needs for Google Calendar and the iPhone Calendar app

Written 2026-12-10 for the kite club season files in `kite/calendar/`.

**How to read this.** Every requirement has a source and one of three statuses:

- **Confirmed (opened)**: the page was opened with a fetch on 2026-12-10 and says it. This includes the pages opened in this run (Apple Mac page, MDN page) and the pages opened earlier the same day in this task (Google help page; the RFC 5545 pages 3.1, 3.3.5, 3.3.11, 3.6.1, 3.6.5, read 2026-12-10 05:57 according to the review notes of this task).
- **Confirmed by RFC, not re-fetched this run**: stated by RFC 5545 in the sections named. Per the person's note for this run, the RFC was not read again, so the exact wording was not re-checked now. The section numbers are given so a reader can check them.
- **Unverified**: no page opened in this task says it (general knowledge, or a judgement). It is not presented as fact. Test it on real devices.

## Sources (full URL, date read)

| Short name | URL | Date read | What it covers |
|---|---|---|---|
| RFC 5545 "Internet Calendaring and Scheduling Core Object Specification (iCalendar)", September 2009 (primary) | https://www.rfc-editor.org/rfc/rfc5545.txt | 2026-12-10 (header fetched in the previous run; sections 3.1, 3.3.5, 3.3.11, 3.6.1, 3.6.5 read at 05:57; not re-fetched in this run) | The file format: line endings and folding (3.1), time values and TZID (3.3.5), text escaping (3.3.11), VEVENT (3.6.1), VTIMEZONE (3.6.5), property sections 3.7 and 3.8. |
| Google Calendar Help, "Import events to Google Calendar" (primary) | https://support.google.com/calendar/answer/37118?hl=en | 2026-12-10 | Import steps and the section "Format iCalendar files". |
| Apple Support, Calendar User Guide, "Import or export calendars on Mac" (primary, Apple) | https://support.apple.com/guide/calendar/import-or-export-calendars-icl1023/mac | 2026-12-10 (06:01 UTC, opened in this run) | Apple names the calendar file format as "calendar (.ics) file" and describes importing events from it on a Mac. It is the Mac app, not the iPhone. |
| Apple iPhone User Guide, "Use multiple calendars" | https://support.apple.com/guide/iphone/use-multiple-calendars-iph3d1110d4/ios | 2026-12-10 (previous run) | Opened; it has nothing about .ics files. Not used for any requirement. |
| MDN, `<a>` element, `download` attribute | https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/a | 2026-12-10 (06:01 UTC, opened in this run; page last modified 28 Oct 2026) | How the `download` attribute behaves. |

Third-party blogs seen in search results were not opened and are not used.

## What Google Calendar says (Confirmed, opened: https://support.google.com/calendar/answer/37118?hl=en, 2026-12-10)

- The first line must be `BEGIN:VCALENDAR`, followed by header lines such as `VERSION:2.0` and `PRODID:`. The last line must be `END:VCALENDAR`. Each event sits between `BEGIN:VEVENT` and `END:VEVENT`.
- The page's example of the required parts lists only VCALENDAR with VERSION and PRODID, then VEVENT blocks. It names **no VEVENT property** as required, and it says nothing about time zones, UID or line folding.
- The file must end in ".ics" (or ".csv") to be selected for import.
- Import is done on a computer: Settings, Import & export, Select file from your computer, choose the calendar, Import. The page does not describe importing on a phone.
- Guests and conference data are not imported.
- Google suggests exporting an .ics from Google Calendar as an example. The troubleshooting page it links (https://support.google.com/calendar/answer/45654) was not opened: unverified.

## What Apple says

- **Confirmed (opened, Mac page, 2026-12-10):** Apple calls the calendar file format a "calendar (.ics) file", and the Calendar app on a Mac can import events from one (https://support.apple.com/guide/calendar/import-or-export-calendars-icl1023/mac). The page lists no property requirements.
- **Unverified:** how an iPhone opens an .ics (tap in Safari, Mail attachment, Files app) and what it does with it. No Apple iPhone page about this was found. Test on a real iPhone.

## Properties

### VCALENDAR

| Property | Level | Status and source |
|---|---|---|
| `BEGIN:VCALENDAR` first line, `END:VCALENDAR` last line | Required | Confirmed (opened): Google page. |
| `VERSION:2.0` | Required | Confirmed (opened): Google page. RFC 5545 also requires it (§3.6, not re-fetched). |
| `PRODID:` | Required | Confirmed (opened): Google page. Also required by RFC 5545 §3.6 (not re-fetched). Any text works; the value `-//Kite club//Season 2027//EN` is my suggestion, not from a source. |
| `CALSCALE:GREGORIAN` | Optional | RFC 5545 §3.7.1 (not re-fetched). Gregorian is the default. Leave it out or include it. |
| `METHOD` | Optional; recommendation: leave out | RFC 5545 §3.7.2. Why to omit it (apps may treat the file as an invitation) is **unverified**. |

### VEVENT

| Property | Level | Status and source |
|---|---|---|
| `UID` | Required | RFC 5545 §3.6.1 (confirmed, read 05:57): a VEVENT needs `DTSTAMP` and `UID`. It must be globally unique; keep it the same on every rebuild so a re-import can match the event (the reason is the RFC's purpose for UID; whether Google or Apple replace or duplicate on re-import is **unverified**). The Google page does not mention UID. Suggestion: `kite-2027-03-07-lake-day@kite-club.example`. |
| `DTSTAMP` | Required | RFC 5545 §3.6.1 (confirmed, read 05:57). Value is a UTC date-time such as `20261210T060000Z`. Use a fixed value so files do not change at each build (my suggestion). |
| `DTSTART` | Required in a file without `METHOD` | RFC 5545 §3.6.1 (confirmed, read 05:57). |
| `DTEND` | Optional, recommended here (each club day has an end time) | RFC 5545 §3.6.1 (confirmed, read 05:57): it is optional, `DTEND` and `DURATION` must not both appear, and it must be later than `DTSTART`. |
| `SUMMARY` | Optional in the RFC, recommended | Title of the event. RFC 5545 §3.8.1.12 (not re-fetched). That an app shows "untitled" without it is **unverified**. |
| `LOCATION` | Optional, recommended | RFC 5545 §3.8.1.7 (not re-fetched). |
| `DESCRIPTION` | Optional, recommended | RFC 5545 §3.8.1.5 (not re-fetched). Text; a line break is written `\n`. |

Not needed, so left out: `GEO`, `URL`, `STATUS`, `TRANSP`, `VALARM`, `SEQUENCE`. Whether Google or Apple need any of them is **unverified**.

## Europe/Zurich times

RFC 5545 §3.3.5 and §3.6.5 (confirmed, read 05:57) allow a date-time as UTC (ending in `Z`), as floating time, or as local time with a `TZID` parameter; a `TZID` that is not a globally registered ID must be defined by a VTIMEZONE in the same file. Neither the Google page nor the Apple Mac page mentions time zones, so **whether Google Calendar and the iPhone accept each form is unverified**. Both forms are standard iCalendar.

1. **UTC (recommended: no VTIMEZONE to get wrong).** `DTSTART:20270307T090000Z`. Cost: the converter must apply the right offset for each date, so the test checks every offset.
2. **`TZID=Europe/Zurich` plus a VTIMEZONE in the same file.** `DTSTART;TZID=Europe/Zurich:20270307T100000`, no `Z`. Never write `TZID` without the VTIMEZONE.

Use one form in all files. Test both on a device before choosing, if time allows.

### DST rule for the VTIMEZONE (unverified: no Swiss, EU or IANA page was opened)

Switzerland follows the EU rule: clocks go forward on the last Sunday in March and back on the last Sunday in October, both at 01:00 UTC. This comes from general knowledge and is **unverified**. The recurrence syntax (`RRULE` inside DAYLIGHT and STANDARD) is VTIMEZONE syntax from RFC 5545 §3.6.5.

```
BEGIN:VTIMEZONE
TZID:Europe/Zurich
BEGIN:DAYLIGHT
TZOFFSETFROM:+0100
TZOFFSETTO:+0200
TZNAME:CEST
DTSTART:19700329T020000
RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU
END:DAYLIGHT
BEGIN:STANDARD
TZOFFSETFROM:+0200
TZOFFSETTO:+0100
TZNAME:CET
DTSTART:19701025T030000
RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU
END:STANDARD
END:VTIMEZONE
```

The 02:00 and 03:00 local times are 01:00 UTC. The 1970 start dates are a common convention (both are Sundays); 1970 rules are not needed for 2027.

Dates for 2027 (worked out from the calendar, by me): the club's 7 Mar 2027 is a Sunday, so the last Sunday of March is 28 Mar 2027; the club's 3 Oct 2027 is a Sunday, so the last Sunday of October is 31 Oct 2027. Hence:

- 7 Mar 2027 is before the change: CET, UTC+01:00. 10:00 local is 09:00Z.
- 4 Apr, 2 May, 6 Jun, 4 Jul, 8 Aug, 5 Sep and 3 Oct 2027 are CEST, UTC+02:00. 10:00 local is 08:00Z.
- No club day falls on a change day.

## File format

- **Line endings (Confirmed by RFC §3.1, read 05:57):** each content line ends with CRLF (`\r\n`). In Node build the text with `\r\n`, including the last line. That Google and Apple also accept LF-only files is **unverified**.
- **Line folding (Confirmed by RFC §3.1, read 05:57):** a line should not exceed 75 octets, not counting the CRLF. A longer line is folded by inserting CRLF followed by one space or tab. Count octets, not characters: ä, ö, ü, é take 2 octets in UTF-8. Do not split a multi-byte character across a fold (the "do not split" rule is the RFC's intent; the exact rule was not re-checked).
- **Text escaping (Confirmed by RFC §3.3.11, read 05:57):** in TEXT values (SUMMARY, LOCATION, DESCRIPTION) write `\\` for a backslash, `\;` for a semicolon, `\,` for a comma, `\n` for a newline. Do not escape the colon, and do not escape the structural `;` in `DTSTART;TZID=...`.
- **Encoding:** UTF-8 (RFC 5545 §8.1, not re-fetched). No byte order mark (my recommendation, unverified).
- **File type:** extension `.ics` (Confirmed: Google page, Apple Mac page). Media type `text/calendar` (RFC 5545 §8.1, not re-fetched).
- **Link from a page opened by double-click (`file://`, no server):** use a relative link with the `download` attribute, `<a href="calendar/2027-03-07-lake-day.ics" download="2027-03-07-lake-day.ics">Add to calendar</a>`.
  - Confirmed (MDN, opened 2026-12-10): `download` makes the browser treat the linked URL as a download, and a value suggests the file name. It only works for same-origin URLs, `blob:` and `data:`; for other URLs it is ignored and a normal navigation happens. "How browsers treat downloads varies by browser, user settings, and other factors": the file may be saved, or opened in an external app.
  - **Unverified:** whether a `file://` link counts as same-origin in Chrome, Firefox and Safari; whether Safari on iPhone honours it; what the iPhone does with the file. On an iPhone the page would normally be reached through Files or Mail, not by double-click. Test on a Mac and an iPhone.
  - Fallback: the same relative link without `download`; the browser then handles `.ics` by itself (unverified).
  - Load nothing from the internet: no external script, font or `webcal://` address (the project's brief).

## Not covered, left for a real-device test

- Opening each file on an iPhone (Safari, Mail, Files) and in Google Calendar on a computer: no source confirmed the result.
- Whether both apps read the `TZID=Europe/Zurich` form, or only UTC.
- Whether the `download` attribute works from a double-clicked `file://` page.
- The Swiss DST rule: no official page opened.

## Numbered checklist a Node test can check

Read each file in `kite/calendar/` as bytes with `node:fs`, then split into lines. Items marked (U) rest on an unverified point; the test still checks them, but a real-device check is needed.

1. `kite/calendar/` holds one `.ics` file for each of the eight club days in `kite/season-2027.txt`, and every file name ends in `.ics`.
2. The first line is exactly `BEGIN:VCALENDAR` and the last content line is exactly `END:VCALENDAR` (Google page).
3. The header contains `VERSION:2.0` and a non-empty `PRODID:` before the first `BEGIN:VEVENT` (Google page).
4. `BEGIN:VEVENT` and `END:VEVENT` each appear exactly once, in order, between the VCALENDAR lines (Google page; one event per file is a project choice).
5. Every line ends with CRLF, there is no bare LF, and the file ends with CRLF (RFC §3.1).
6. No line is longer than 75 octets (`Buffer.byteLength(line, "utf8")`, CRLF excluded). Every line that starts with a space or tab continues the line before it, and unfolding gives back the original text (RFC §3.1).
7. The VEVENT has a non-empty `UID`, different in every file, and identical when the files are built twice (RFC §3.6.1; rebuild stability is my rule).
8. The VEVENT has `DTSTAMP` matching `^\d{8}T\d{6}Z$` (RFC §3.6.1).
9. The VEVENT has `DTSTART` and `DTEND`, no `DURATION`, and DTEND is later than DTSTART (RFC §3.6.1). Date and times match the club day line (for example Lake day 7 Mar 2027, 10:00 to 15:00 Swiss time).
10. UTC form (recommended): values end in `Z` with offset +01:00 for 7 Mar 2027 and +02:00 for the other seven days (offsets are unverified, see DST section). Example: 10:00 on 7 Mar 2027 is `20270307T090000Z`; 11:00 on 4 Apr 2027 is `20270404T090000Z`. If the TZID form is used instead: no `Z`, `TZID=Europe/Zurich` on DTSTART and DTEND, and the same file has a VTIMEZONE with that `TZID`, a DAYLIGHT rule (`BYMONTH=3;BYDAY=-1SU`, +0100 to +0200) and a STANDARD rule (`BYMONTH=10;BYDAY=-1SU`, +0200 to +0100) (RFC §3.3.5, §3.6.5; rule values unverified). All files use the same form.
11. `SUMMARY` is non-empty and holds the club day title; `LOCATION` holds the place from the list; for 8 Aug 2027 the note "moved from 1 Aug, the national holiday" appears in `DESCRIPTION`.
12. After unfolding, TEXT values contain no unescaped `,` or `;`, no raw line break, and any backslash is written `\\` (RFC §3.3.11).
13. (U) The file has no `METHOD` line.
14. (U) The file is UTF-8 without a byte order mark, and contains no `http:`, `https:` or `webcal:` address that has to be loaded.
15. Every "Add to calendar" link in `kite/season.html` has a relative `href` (no `http:`, `https:`, `webcal:`) to a file that exists in `kite/calendar/`, and has the `download` attribute (MDN). (U) That the link works when double-clicked is a manual device check.
