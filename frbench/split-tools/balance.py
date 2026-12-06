# Per-describe Linux seconds from a suite-times JSON (the old file alone), summed per file of a
# plan. Usage: python3 balance.py <times.json> <plan.json> [--list]
import json, sys
sys.path.insert(0, "/tmp/frbench/split-tools")
from desc import describes
D = describes()
times = json.load(open(sys.argv[1]))
mods = [m for m in times if m["file"].endswith("real-daemon.test.ts")]
assert len(mods) == 1, [m["file"] for m in times]
sec = {}
suites = mods[0]["suites"]
assert len(suites) == len(D), len(suites)
for i, s in enumerate(suites):
    # Describes run in file order; split-describes.txt cuts long titles.
    assert s["name"].startswith(D[i][0].rstrip()), (i, s["name"], D[i][0])
    sec[i] = (s["duration"] or 0) / 1000
missing = sorted(set(D) - set(sec))
plan = json.load(open(sys.argv[2]))
tot = 0
for f in plan["files"]:
    s = sum(sec.get(i, 0) for i in f["describes"])
    tot += s
    print(f"{f['name']:40s} {len(f['describes']):3d} describes {s:8.1f} s")
    if "--list" in sys.argv:
        for i in sorted(f["describes"], key=lambda i: -sec.get(i, 0)):
            print(f"    {i:3d} {sec.get(i, 0):7.1f} {D[i][0][:110]}")
print(f"total {tot:.1f} s, file {mods[0]['duration']/1000:.1f} s, missing {missing}")
