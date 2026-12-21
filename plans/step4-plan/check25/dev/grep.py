"""dev only: grep a regex in every string of the backup plan (or owner files), printing path and a window."""
import json, sys, os, re
B = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "backup")
which = sys.argv[1]
pat = re.compile(sys.argv[2])
W = int(sys.argv[3]) if len(sys.argv) > 3 else 120
if which == "plan":
    objs = {"plan": json.load(open(os.path.join(B, "plan.v4.json")))}
else:
    objs = {f: json.load(open(os.path.join(B, "owner", f))) for f in sorted(os.listdir(os.path.join(B, "owner")))}
def walk(o, path):
    if isinstance(o, dict):
        for k, v in o.items():
            yield from walk(v, path + [str(k) if not (isinstance(o.get("id"), str)) or k != "id" else k])
    elif isinstance(o, list):
        for k, v in enumerate(o):
            tag = v.get("id") if isinstance(v, dict) and "id" in v else (v.get("feature") if isinstance(v, dict) and "feature" in v else k)
            yield from walk(v, path + [str(tag)])
    elif isinstance(o, str):
        yield path, o
for name, o in objs.items():
    for path, s in walk(o, [name]):
        if "verification" in path or "changes_after_review" in path:
            continue
        for m in pat.finditer(s):
            a, b = max(0, m.start() - W), min(len(s), m.end() + W)
            print("/".join(path), "::", s[a:b].replace("\n", " | "))
