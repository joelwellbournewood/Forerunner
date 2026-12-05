#!/usr/bin/env python3
"""Extract vitest per-file durations per CI step from decoloured GitHub job logs.

Usage: extract.py <label> <log> <outdir>
Writes <outdir>/<label>.<step>.tsv (file, tests, ms) sorted by ms desc, and prints a summary.
"""
import re
import sys
import os

label, log, outdir = sys.argv[1], sys.argv[2], sys.argv[3]
step_re = re.compile(r"^\S+Z ##\[group\]Run (.*)$")
# Vitest file line: " ✓ |proj| path (N tests | M skipped) 1234ms" (status may be ✓ ❯ × ↓)
file_re = re.compile(
    r"^\S+Z\s{1,2}(✓|❯|×|↓)\s+(?:\|([\w-]+)\|\s+|(?:(unit|integration|e2e)\s+))?(\S+\.test\.tsx?)\s+\((\d+) tests?([^)]*)\)\s*(?:(\d+)ms|([\d.]+)s)?"
)
dur_re = re.compile(r"^\S+Z\s+Duration\s+(.*)$")
summ_re = re.compile(r"^\S+Z\s+(Test Files|Tests)\s+(.*)$")

steps = []  # list of (name, files dict, durations list)
cur = None
with open(log, encoding="utf-8", errors="replace") as fh:
    for line in fh:
        line = line.rstrip("\n")
        m = step_re.match(line)
        if m:
            cur = {"cmd": m.group(1), "files": {}, "dur": [], "summ": [], "start": line[:28]}
            steps.append(cur)
            continue
        if cur is None:
            continue
        m = file_re.match(line)
        if m:
            status, proj, proj2, path, n, extra, ms, s = m.groups()
            proj = proj or proj2
            t = int(ms) if ms else (int(float(s) * 1000) if s else 0)
            key = (proj or "") + ":" + path
            # keep the first occurrence (a file prints once in non-TTY mode)
            if key not in cur["files"]:
                cur["files"][key] = (status, int(n), extra.strip(), t)
            continue
        m = dur_re.match(line)
        if m:
            cur["dur"].append(m.group(1))
            continue
        m = summ_re.match(line)
        if m:
            cur["summ"].append(m.group(1) + ": " + m.group(2))

os.makedirs(outdir, exist_ok=True)
slug = {
    "pnpm test:unit": "unit",
    "pnpm --filter @forerunner/ui test && pnpm --filter @forerunner/approvals-web test": "apps",
    "pnpm test:integration": "integration",
    "pnpm exec vitest run --project e2e tests/e2e/scenarios": "e2e",
    "pnpm --filter @forerunner/live test": "live",
    "pnpm test:injection": "injection",
}
for st in steps:
    if not st["files"]:
        continue
    name = slug.get(st["cmd"], re.sub(r"\W+", "_", st["cmd"])[:30])
    rows = sorted(st["files"].items(), key=lambda kv: -kv[1][3])
    total = sum(v[3] for _, v in rows)
    path = os.path.join(outdir, f"{label}.{name}.tsv")
    with open(path, "w") as out:
        out.write("rank\tstatus\tfile\ttests\tms\tshare_of_sum\n")
        for i, (k, v) in enumerate(rows, 1):
            out.write(f"{i}\t{v[0]}\t{k}\t{v[1]}{(' ' + v[2]) if v[2] else ''}\t{v[3]}\t{v[3]/total:.3f}\n")
    print(f"== {label} {name}: {len(rows)} files, sum of file times {total/1000:.0f}s; step started {st['start']}")
    for d in st["dur"]:
        print(f"   Duration {d}")
    for s in st["summ"]:
        print(f"   {s}")
    for i, (k, v) in enumerate(rows[:12], 1):
        print(f"   {i:2d}. {k}  {v[3]/1000:.1f}s ({v[1]} tests)")
