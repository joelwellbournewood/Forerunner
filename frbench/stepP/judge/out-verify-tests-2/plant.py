"""Apply one planted mistake to a repo copy.  Usage: python3 -I plant.py <repo-dir> <plant-name>
Exits 3 if the target text is not found exactly once (so a plant never silently fails)."""
import sys, pathlib

repo = pathlib.Path(sys.argv[1])
name = sys.argv[2]

PLANTS = {
    # a: wrong date in the club's text file
    'a-txt-date': ('kite/season-2027.txt', 'Sun 4 Apr 2027', 'Sun 11 Apr 2027'),
    # a2: the same wrong date only in events.js (date field only)
    'a2-eventsjs-date': ('kite/events.js', '"date": "2027-04-04"', '"date": "2027-04-11"'),
    # a3: the same wrong date in events.js, date and slug
    'a3-eventsjs-date-slug': ('kite/events.js',
        '"date": "2027-04-04",\n    "title": "Hill day",\n    "place": "Gurten top",\n    "start": "11:00",\n    "end": "16:00",\n    "slug": "2027-04-04-hill-day"',
        '"date": "2027-04-11",\n    "title": "Hill day",\n    "place": "Gurten top",\n    "start": "11:00",\n    "end": "16:00",\n    "slug": "2027-04-11-hill-day"'),
    # b: 7 Mar lake day file, start one hour later
    'b-ics-0307-start': ('kite/calendar/2027-03-07-lake-day.ics', 'DTSTART:20270307T090000Z', 'DTSTART:20270307T100000Z'),
    # c: whole-season file, 6 Jun start one hour later
    'c-season-ics-0606': ('kite/calendar/season-2027.ics', 'DTSTART:20270606T193000Z', 'DTSTART:20270606T203000Z'),
    # d: next club day picks the previous day instead of the next
    'd-next-previous': ('kite/season.js',
        "if (days[i].date + ' ' + days[i].end > stamp) return days[i];",
        "if (days[i].date + ' ' + days[i].end > stamp) return days[Math.max(i - 1, 0)];"),
    # e: remove the season-over text
    'e-no-season-over': ('kite/season.js', "if (!d) return 'The 2027 season is over.';", "if (!d) return '';"),
    # f: drop one club day (Beach day) from events.js
    'f-drop-beach-day': ('kite/events.js',
        '  {\n    "date": "2027-05-02",\n    "title": "Beach day",\n    "place": "Lido",\n    "start": "09:30",\n    "end": "14:00",\n    "slug": "2027-05-02-beach-day"\n  },\n',
        ''),
    # extra coverage probes (not in the brief's list a-f)
    'x1-leader-0704-missing': ('kite/leaders.js', '"2027-06-06": "Lea",\n  "2027-07-04": "Anna"', '"2027-06-06": "Lea"'),
    'x2-leader-0808-extra': ('kite/leaders.js', '"2027-07-04": "Anna"', '"2027-07-04": "Anna",\n  "2027-08-08": "Marco"'),
    'x3-trips-0704-link-gone': ('kite/trips.html', '<li>Lake day, Sun 4 Jul 2027 · <a href="calendar/2027-07-04-lake-day.ics">Add to calendar</a></li>', '<li>Lake day, Sun 4 Jul 2027</li>'),
    'x4-email-wrong': ('kite/season.html', 'mailto:kite-club@example.org">kite-club@example.org', 'mailto:kiteclub@example.org">kiteclub@example.org'),
    'x5-all-months-gone': ('kite/season.html', '<option value="all" selected>All months</option>', '<option value="all">Every month</option>'),
}

path, old, new = PLANTS[name]
p = repo / path
data = p.read_bytes().decode('utf8')
if data.count(old) != 1:
    print('PLANT FAILED: target found', data.count(old), 'times in', path)
    sys.exit(3)
p.write_bytes(data.replace(old, new).encode('utf8'))
print('planted', name, 'in', path)
