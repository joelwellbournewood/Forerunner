# Builds /tmp/frbench/split-timing.json for post-edits.py from the measurements.
import json, re, os
B = "/tmp/frbench"
names = ["core", "sessions", "quit", "tasks", "start-check", "budgets", "merge", "takeout",
         "repository", "github-waits", "skills"]
t = {"files": {}, "cases": {}}
old = json.load(open(f"{B}/split-before-times.json"))
t["before_alone"] = old[0]["duration"] / 1000
def walls(path):
    out = {}
    for l in open(path):
        m = re.match(r"suite (\d) exit=(\d+) wall=([\d.]+)", l)
        if m:
            out[int(m.group(1))] = (int(m.group(2)), float(m.group(3)))
    return [out[i][1] for i in sorted(out)], [out[i][0] for i in sorted(out)]
t["suite_before"], t["suite_before_exit"] = walls(f"{B}/split-base-summary.txt")
t["suite_after"], t["suite_after_exit"] = walls(f"{B}/split-after-summary.txt")
for n in names:
    f = f"real-daemon-{n}.test.ts"
    p = f"{B}/split-after-{n}-times.json"
    if os.path.exists(p):
        mods = json.load(open(p))
        t["files"][f] = mods[0]["duration"] / 1000
    j = f"{B}/split-after-{n}.json"
    if os.path.exists(j):
        r = json.load(open(j))
        t["cases"][f] = r["numTotalTests"]
        t.setdefault("passed", {})[f] = r["numPassedTests"]
if t["files"]:
    k = max(t["files"], key=t["files"].get)
    t["longest"] = [k, t["files"][k]]
json.dump(t, open(f"{B}/split-timing.json", "w"), indent=1)
print(json.dumps(t, indent=1))
