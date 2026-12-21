import json, re, sys
P = "/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/step4-plan/"
files = sys.argv[1].split(",")
pat = re.compile(sys.argv[2], re.I if len(sys.argv) > 3 and sys.argv[3] == "i" else 0)
width = int(sys.argv[4]) if len(sys.argv) > 4 else 160
def walk(o, path):
    if isinstance(o, dict):
        for k, v in o.items():
            yield from walk(v, path + "." + str(k))
    elif isinstance(o, list):
        for n, v in enumerate(o):
            tag = v.get("id") if isinstance(v, dict) and "id" in v else (v.get("item") if isinstance(v, dict) and "item" in v else n)
            yield from walk(v, "%s[%s]" % (path, tag))
    elif isinstance(o, str):
        yield path, o
for f in files:
    d = json.load(open(P + f))
    for path, s in walk(d, f):
        for m in pat.finditer(s):
            a = max(0, m.start() - width); b = min(len(s), m.end() + width)
            print(path, "::", s[a:b].replace("\n", " / "))
