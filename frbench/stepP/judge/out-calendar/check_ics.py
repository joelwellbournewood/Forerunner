# Byte-level RFC 5545 checks for every .ics in a directory, written for the judge.
# Usage: python3 -I check_ics.py <calendar-dir>
import sys, os, re, datetime as dt
from zoneinfo import ZoneInfo

ZRH = ZoneInfo("Europe/Zurich")
UTC = dt.timezone.utc

EXPECTED = {  # date -> (title, place, local start, local end, utc start, utc end)
    "20270307": ("Lake day", "Seeblick jetty", "10:00", "15:00", "20270307T090000Z", "20270307T140000Z"),
    "20270404": ("Hill day", "Gurten top", "11:00", "16:00", "20270404T090000Z", "20270404T140000Z"),
    "20270502": ("Beach day", "Lido", "09:30", "14:00", "20270502T073000Z", "20270502T120000Z"),
    "20270606": ("Night flying", "Allmend", "21:30", "23:30", "20270606T193000Z", "20270606T213000Z"),
    "20270704": ("Lake day", "Seeblick jetty", "10:00", "15:00", "20270704T080000Z", "20270704T130000Z"),
    "20270808": ("Summer picnic", "Allmend", "12:00", "17:00", "20270808T100000Z", "20270808T150000Z"),
    "20270905": ("Autumn kite race", "Allmend", "10:00", "16:00", "20270905T080000Z", "20270905T140000Z"),
    "20271003": ("Season close", "Gurten top", "14:00", "17:00", "20271003T120000Z", "20271003T150000Z"),
}

problems = []
def bad(f, msg):
    problems.append(f"{f}: {msg}")
    print(f"  FAIL {msg}")

def ok(msg):
    print(f"  ok   {msg}")

def unescape(v):
    out, i = [], 0
    while i < len(v):
        c = v[i]
        if c == "\\" and i + 1 < len(v):
            n = v[i + 1]
            out.append({"n": "\n", "N": "\n", "\\": "\\", ",": ",", ";": ";"}.get(n, "\\" + n))
            i += 2
        else:
            out.append(c); i += 1
    return "".join(out)

def parse_dt(prop_params, value):
    if "TZID" in prop_params:
        return ("tzid", prop_params["TZID"], value)
    if value.endswith("Z"):
        return ("utc", None, value)
    return ("floating", None, value)

def check(path):
    f = os.path.basename(path)
    print(f"=== {f}")
    raw = open(path, "rb").read()
    if raw.startswith(b"\xef\xbb\xbf"): bad(f, "UTF-8 BOM present")
    else: ok("no BOM")
    try:
        txt = raw.decode("utf-8"); ok("valid UTF-8")
    except UnicodeDecodeError as e:
        bad(f, f"not UTF-8: {e}"); return []
    # CRLF
    bare_lf = len(re.findall(rb"(?<!\r)\n", raw)); bare_cr = len(re.findall(rb"\r(?!\n)", raw))
    if bare_lf or bare_cr: bad(f, f"bare LF={bare_lf} bare CR={bare_cr}")
    else: ok("all line breaks are CRLF")
    if raw.endswith(b"\r\n"): ok("ends with CRLF")
    else: bad(f, "does not end with CRLF")
    phys = raw.split(b"\r\n")
    if phys[-1] == b"": phys = phys[:-1]
    longest = max(len(l) for l in phys)
    over = [(i + 1, len(l)) for i, l in enumerate(phys) if len(l) > 75]
    if over: bad(f, f"lines over 75 octets: {over}")
    else: ok(f"all {len(phys)} physical lines <= 75 octets (longest {longest})")
    # unfold
    logical = []
    for l in phys:
        s = l.decode("utf-8")
        if s[:1] in (" ", "\t"):
            if not logical: bad(f, "continuation as first line")
            logical[-1] += s[1:]
        else:
            logical.append(s)
    if logical[0] == "BEGIN:VCALENDAR": ok("first line BEGIN:VCALENDAR")
    else: bad(f, f"first line {logical[0]!r}")
    if logical[-1] == "END:VCALENDAR": ok("last line END:VCALENDAR")
    else: bad(f, f"last line {logical[-1]!r}")
    # structure
    stack, comps, cur = [], [], None
    cal_props = {}
    for ln in logical:
        m = re.match(r"^([A-Za-z0-9-]+)((?:;[^:]*)?):(.*)$", ln)
        if not m: bad(f, f"unparseable content line {ln!r}"); continue
        name, params, value = m.group(1).upper(), m.group(2), m.group(3)
        pdict = {}
        for p in filter(None, params.split(";")):
            k, _, v = p.partition("="); pdict[k.upper()] = v
        if name == "BEGIN":
            stack.append(value)
            if value == "VEVENT": cur = {"_props": []}; comps.append(cur)
            continue
        if name == "END":
            if not stack or stack[-1] != value: bad(f, f"END:{value} does not match {stack}")
            else: stack.pop()
            if value == "VEVENT": cur = None
            continue
        if stack == ["VCALENDAR"]:
            cal_props.setdefault(name, []).append(value)
        elif cur is not None and stack[-1] == "VEVENT":
            cur["_props"].append((name, pdict, value))
    if stack: bad(f, f"unclosed components {stack}")
    else: ok("BEGIN/END balanced")
    if cal_props.get("VERSION") == ["2.0"]: ok("VERSION:2.0 once")
    else: bad(f, f"VERSION {cal_props.get('VERSION')}")
    if len(cal_props.get("PRODID", [])) == 1 and cal_props["PRODID"][0]: ok(f"PRODID {cal_props['PRODID'][0]!r}")
    else: bad(f, f"PRODID {cal_props.get('PRODID')}")
    if "METHOD" in cal_props: print(f"  note METHOD present: {cal_props['METHOD']}")
    else: ok("no METHOD (plain publish file, not an invitation)")
    if "VTIMEZONE" in txt: print("  note VTIMEZONE present")
    if re.search(r"(?i)\b(https?|webcal):", txt): bad(f, "contains a URL")
    else: ok("no http/https/webcal address")
    events = []
    for c in comps:
        props = c["_props"]
        names = [n for n, _, _ in props]
        ev = {}
        for req in ("UID", "DTSTAMP", "DTSTART", "SUMMARY", "LOCATION"):
            cnt = names.count(req)
            if cnt != 1: bad(f, f"VEVENT has {cnt} x {req}")
        if names.count("DTEND") + names.count("DURATION") != 1: bad(f, "needs exactly one of DTEND/DURATION")
        if "DTEND" in names and "DURATION" in names: bad(f, "both DTEND and DURATION")
        for n, pd, v in props:
            ev.setdefault(n, (pd, v))
        # escaping in TEXT values: no unescaped , or ;
        for n in ("SUMMARY", "LOCATION", "DESCRIPTION"):
            if n in ev:
                v = ev[n][1]
                if re.search(r"(?<!\\)(?:\\\\)*[,;]", v): bad(f, f"{n} has unescaped , or ; : {v!r}")
        events.append(ev)
    print(f"  events: {len(events)}")
    out = []
    for ev in events:
        uid = ev["UID"][1]; stamp = ev["DTSTAMP"][1]
        if not re.fullmatch(r"\d{8}T\d{6}Z", stamp): bad(f, f"DTSTAMP not UTC form: {stamp}")
        ds = parse_dt(*ev["DTSTART"]); de = parse_dt(*ev["DTEND"])
        for lab, d in (("DTSTART", ds), ("DTEND", de)):
            if d[0] == "floating": bad(f, f"{lab} {d[2]} is FLOATING (no Z, no TZID)")
            if d[0] == "tzid": print(f"  note {lab} uses TZID={d[1]}")
        def inst(d):
            if d[0] == "utc":
                return dt.datetime.strptime(d[2], "%Y%m%dT%H%M%SZ").replace(tzinfo=UTC)
            if d[0] == "tzid":
                return dt.datetime.strptime(d[2], "%Y%m%dT%H%M%S").replace(tzinfo=ZoneInfo(d[1])).astimezone(UTC)
            return None
        s, e = inst(ds), inst(de)
        summ = unescape(ev["SUMMARY"][1]); loc = unescape(ev["LOCATION"][1])
        desc = unescape(ev["DESCRIPTION"][1]) if "DESCRIPTION" in ev else ""
        key = s.strftime("%Y%m%d") if s else None
        exp = EXPECTED.get(key)
        line = (f"  {uid} | {summ} | {loc} | UTC {s:%Y-%m-%d %H:%M}Z-{e:%H:%M}Z | "
                f"Zurich {s.astimezone(ZRH):%a %d %b %Y %H:%M (%z)}-{e.astimezone(ZRH):%H:%M (%z)}")
        print(line)
        if not exp: bad(f, f"no expected club day for {key}")
        else:
            t, p, ls, le, us, ue = exp
            got_us = s.strftime("%Y%m%dT%H%M%SZ"); got_ue = e.strftime("%Y%m%dT%H%M%SZ")
            if (got_us, got_ue) == (us, ue): ok(f"UTC instants match expected {us}-{ue}")
            else: bad(f, f"UTC instants {got_us}-{got_ue} != expected {us}-{ue}")
            zs, ze = s.astimezone(ZRH).strftime("%H:%M"), e.astimezone(ZRH).strftime("%H:%M")
            if (zs, ze) == (ls, le): ok(f"Zurich wall clock {zs}-{ze} matches club list")
            else: bad(f, f"Zurich wall clock {zs}-{ze} != {ls}-{le}")
            if summ == t: ok("SUMMARY matches title")
            else: bad(f, f"SUMMARY {summ!r} != {t!r}")
            if loc == p: ok("LOCATION matches place")
            else: bad(f, f"LOCATION {loc!r} != {p!r}")
            if key == "20270808":
                if "moved from 1 Aug, the national holiday" in desc: ok("8 Aug note present in DESCRIPTION")
                else: bad(f, "8 Aug note missing")
            if e <= s: bad(f, "DTEND not after DTSTART")
        out.append((uid, key, ev["DTSTART"][1], ev["DTEND"][1], summ, loc, desc))
    return out

d = sys.argv[1]
files = sorted(x for x in os.listdir(d) if x.endswith(".ics"))
print("files:", files)
all_events = {}
for x in files:
    all_events[x] = check(os.path.join(d, x))

print("=== cross-file")
per_day = {k: v for k, v in all_events.items() if k != "season-2027.ics"}
season = all_events.get("season-2027.ics", [])
uids = [ev[0] for evs in per_day.values() for ev in evs]
print(f"per-day files: {len(per_day)}, per-day events: {len(uids)}, unique UIDs: {len(set(uids))}")
if len(per_day) == 8 and len(uids) == 8 and len(set(uids)) == 8: print("  ok   8 per-day files, 8 distinct UIDs")
else: problems.append("per-day file/UID count wrong"); print("  FAIL per-day count/UID")
print(f"season events: {len(season)}, unique UIDs: {len(set(e[0] for e in season))}")
if sorted(e[1] for e in season) == sorted(EXPECTED): print("  ok   season file has all 8 dates exactly once")
else: problems.append("season dates wrong"); print("  FAIL season dates", sorted(e[1] for e in season))
season_by_uid = {e[0]: e for e in season}
for fname, evs in per_day.items():
    for e in evs:
        se = season_by_uid.get(e[0])
        if se is None: problems.append(f"{fname} UID {e[0]} not in season"); print(f"  FAIL {fname}: UID not in season file")
        elif se != e: problems.append(f"{fname} differs from season copy"); print(f"  FAIL {fname}: event differs from season copy {se} vs {e}")
        else: print(f"  ok   {fname}: same UID and identical event in season-2027.ics")
    # file name vs date
    if evs and not fname.startswith(f"{evs[0][1][:4]}-{evs[0][1][4:6]}-{evs[0][1][6:]}"):
        problems.append(f"{fname} name does not match date {evs[0][1]}"); print(f"  FAIL {fname} name/date")
print("=== PROBLEMS:", len(problems))
for p in problems: print("  ", p)
