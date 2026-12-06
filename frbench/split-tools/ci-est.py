# Rough per-top-level-describe time on a CI log: the span from the first stdout line of a top
# describe to the first stdout line of the next one (the real-daemon file runs its describes in
# order). Usage: python3 ci-est.py <log> -> JSON {title: seconds} on stdout.
import re, sys, json, datetime
ansi = re.compile(r"\x1b\[[0-9;]*m")
firsts = []  # (time, top)
seen = set()
for line in open(sys.argv[1], encoding="utf-8", errors="replace"):
    if "real-daemon.test.ts" not in line or "stdout" not in line and "stderr" not in line:
        continue
    l = ansi.sub("", line.rstrip("\n"))
    m = re.match(r"(\S+)Z (?:stdout|stderr) \| test/real-daemon\.test\.ts > (.*)$", l)
    if not m:
        continue
    t = datetime.datetime.fromisoformat(m.group(1)[:26])
    top = m.group(2).split(" > ")[0]
    if top not in seen:
        seen.add(top)
        firsts.append((t, top))
out = {}
for (t, top), nxt in zip(firsts, firsts[1:] + [(None, None)]):
    out[top] = (nxt[0] - t).total_seconds() if nxt[0] else None
json.dump(out, sys.stdout, indent=0, ensure_ascii=False)
