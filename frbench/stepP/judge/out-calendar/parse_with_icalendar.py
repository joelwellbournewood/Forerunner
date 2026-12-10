# Cross-check with the icalendar library: parse each file, print start/end in UTC and Europe/Zurich.
# Usage: venv/bin/python -I parse_with_icalendar.py <calendar-dir>
import sys, os, datetime as dt
from zoneinfo import ZoneInfo
import icalendar
from dateutil import tz as dtz

ZRH = ZoneInfo("Europe/Zurich")
d = sys.argv[1]
print("icalendar", icalendar.__version__)
uid_files = {}
for name in sorted(os.listdir(d)):
    if not name.endswith(".ics"):
        continue
    raw = open(os.path.join(d, name), "rb").read()
    cal = icalendar.Calendar.from_ical(raw)
    print(f"=== {name}: VERSION={cal.get('VERSION')} PRODID={cal.get('PRODID')} METHOD={cal.get('METHOD')} "
          f"VTIMEZONEs={len(cal.walk('VTIMEZONE'))} errors={getattr(cal, 'errors', [])}")
    for ev in cal.walk("VEVENT"):
        s = ev.decoded("DTSTART"); e = ev.decoded("DTEND")
        assert isinstance(s, dt.datetime) and s.tzinfo is not None, f"naive/floating DTSTART {s!r}"
        assert e.tzinfo is not None, f"naive/floating DTEND {e!r}"
        su, eu = s.astimezone(dt.timezone.utc), e.astimezone(dt.timezone.utc)
        sz, ez = s.astimezone(ZRH), e.astimezone(ZRH)
        # also via dateutil's tz database as an independent zone source
        dz = dtz.gettz("Europe/Zurich")
        sd = s.astimezone(dz)
        uid = str(ev.get("UID"))
        uid_files.setdefault(uid, []).append(name)
        print(f"  UID={uid}")
        print(f"    SUMMARY={str(ev.get('SUMMARY'))!r} LOCATION={str(ev.get('LOCATION'))!r}")
        print(f"    DESCRIPTION={str(ev.get('DESCRIPTION'))!r}")
        print(f"    DTSTAMP={ev.decoded('DTSTAMP').isoformat()}  tzinfo of DTSTART={s.tzinfo!r}")
        print(f"    UTC    : {su:%Y-%m-%d %H:%M} -> {eu:%Y-%m-%d %H:%M} Z")
        print(f"    Zurich : {sz:%a %Y-%m-%d %H:%M %z} -> {ez:%H:%M %z}  (dateutil: {sd:%H:%M %z})")
print("=== UID -> files")
for u, fs in uid_files.items():
    print(f"  {u}: {fs}")
