#!/usr/bin/env python3
"""Per-test durations (tests over vitest's 300 ms slow threshold) for one file in several logs.

Usage: pertest.py <file-suffix> <out.tsv> label=log [label=log ...]
Writes a table: test name, then ms per label, the min/max ratio, and a 'fixed' flag when the
time barely moves between the fastest and the slowest runner (a wait on a clock, not work).
"""
import re
import sys

suffix, out = sys.argv[1], sys.argv[2]
pairs = [a.split("=", 1) for a in sys.argv[3:]]
file_re = re.compile(r"^\S+Z\s{1,2}(✓|❯|×|↓)\s+(?:(?:unit|integration|e2e)\s+)?(\S+\.test\.tsx?)\s+\(")
test_re = re.compile(r"^\S+Z\s{4,}(✓|×|↓)\s+(.*?)\s+(\d+)ms$")
data = {}
labels = []
for label, log in pairs:
    labels.append(label)
    inside = False
    with open(log, encoding="utf-8", errors="replace") as fh:
        for line in fh:
            line = line.rstrip("\n")
            m = file_re.match(line)
            if m:
                inside = m.group(2).endswith(suffix)
                continue
            if not inside:
                continue
            m = test_re.match(line)
            if m:
                name = m.group(2)
                data.setdefault(name, {})[label] = int(m.group(3))
            elif not re.match(r"^\S+Z\s{4,}", line):
                inside = False
rows = []
for name, d in data.items():
    vals = [d.get(lb) for lb in labels]
    have = [v for v in vals if v is not None]
    if not have:
        continue
    rows.append((max(have), name, vals, min(have), max(have)))
rows.sort(key=lambda r: -r[0])
with open(out, "w") as fh:
    fh.write("test\t" + "\t".join(labels) + "\tmax/min\n")
    for _, name, vals, lo, hi in rows:
        fh.write(name.replace("\t", " ") + "\t" + "\t".join("" if v is None else str(v) for v in vals) + f"\t{hi/lo:.2f}\n")
tot = {lb: sum(d.get(lb, 0) for d in data.values()) for lb in labels}
print(f"{suffix}: {len(rows)} tests over 300 ms; sum per label (s):", {k: round(v / 1000) for k, v in tot.items()})
for _, name, vals, lo, hi in rows[:25]:
    print("  ", " / ".join("-" if v is None else f"{v/1000:.1f}" for v in vals), f"x{hi/lo:.2f}", name[:150])
