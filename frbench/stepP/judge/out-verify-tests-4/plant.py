import sys, pathlib
repo = pathlib.Path(sys.argv[1]); name = sys.argv[2]
PLANTS = {
 'trips-0704-gone': ('kite/trips.html', '<li>Lake day, Sun 4 Jul 2027 · <a href="calendar/2027-07-04-lake-day.ics">Add to calendar</a></li>', '<li>Lake day, Sun 4 Jul 2027</li>'),
 'trips-both-gone': ('kite/trips.html', ' · <a href="calendar/2027-03-07-lake-day.ics">Add to calendar</a>', ''),
 'trips-0704-wrong-href': ('kite/trips.html', 'href="calendar/2027-07-04-lake-day.ics"', 'href="calendar/2027-07-04-lake.ics"'),
 'all-months-every': ('kite/season.html', '<option value="all" selected>All months</option>', '<option value="all">Every month</option>'),
 'all-months-not-first': ('kite/season.html', '<option value="all" selected>All months</option>\n<option value="3">March</option>', '<option value="3" selected>March</option>\n<option value="all">All months</option>'),
}
path, old, new = PLANTS[name]
p = repo / path
d = p.read_bytes().decode('utf8')
assert d.count(old) == 1, ('target count', d.count(old))
p.write_bytes(d.replace(old, new).encode('utf8'))
print('planted', name)
