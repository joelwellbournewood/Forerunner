# Check Europe/Zurich 2027 clock changes (zoneinfo) and the sample VTIMEZONE in docs/calendar-research.md (icalendar).
import datetime as dt, re, sys
from zoneinfo import ZoneInfo
import icalendar

Z = ZoneInfo("Europe/Zurich"); U = dt.timezone.utc
for s in ["2027-03-07T09:00", "2027-03-28T00:59", "2027-03-28T01:00", "2027-04-04T09:00",
          "2027-10-03T12:00", "2027-10-31T00:59", "2027-10-31T01:00"]:
    t = dt.datetime.fromisoformat(s).replace(tzinfo=U)
    print(f"zoneinfo {s}Z -> Zurich {t.astimezone(Z):%Y-%m-%d %H:%M %z %Z}")

doc = open(sys.argv[1], encoding="utf-8").read()
m = re.search(r"```\n(BEGIN:VTIMEZONE.*?END:VTIMEZONE)\n```", doc, re.S)
vtz = m.group(1)
events = []
for d, hh in [("20270307", "100000"), ("20270328", "030000"), ("20270404", "110000"), ("20271003", "140000"), ("20271031", "030000")]:
    events.append(f"BEGIN:VEVENT\nUID:t-{d}@judge\nDTSTAMP:20261210T000000Z\nDTSTART;TZID=Europe/Zurich:{d}T{hh}\nSUMMARY:t\nEND:VEVENT")
cal_text = "BEGIN:VCALENDAR\nVERSION:2.0\nPRODID:-//judge//EN\n" + vtz + "\n" + "\n".join(events) + "\nEND:VCALENDAR\n"
cal_text = cal_text.replace("\n", "\r\n")
cal = icalendar.Calendar.from_ical(cal_text)
tzc = cal.walk("VTIMEZONE")[0]
custom = tzc.to_tz()  # use the doc's own rules, not the IANA database
print("doc VTIMEZONE converted to tzinfo:", custom)
for d, hh in [("20270307", "100000"), ("20270328", "030000"), ("20270404", "110000"), ("20271003", "140000"), ("20271031", "030000")]:
    local = dt.datetime.strptime(d + hh, "%Y%m%d%H%M%S")
    aware = local.replace(tzinfo=custom) if not hasattr(custom, "localize") else custom.localize(local)
    print(f"doc VTIMEZONE: {local:%Y-%m-%d %H:%M} local -> offset {aware.utcoffset()} -> {aware.astimezone(U):%Y-%m-%d %H:%M}Z")
