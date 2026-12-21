import json, sys, glob, os
P = "/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/step4-plan"
p = json.load(open(os.path.join(P, "plan.v4.json")))
I = {i["id"]: i for i in p["items"]}
L = {}
for f in sorted(glob.glob(os.path.join(P, "owner", "items-*.json"))):
    for r in json.load(open(f)):
        L[r["id"]] = (os.path.basename(f), r)
fields = sys.argv[2].split(",") if len(sys.argv) > 2 and sys.argv[2] else None
for x in sys.argv[1].split(","):
    it = I[x]
    print("=" * 20, x)
    for k, v in it.items():
        if fields and k not in fields:
            continue
        print("--", k, ":", json.dumps(v, ensure_ascii=False) if not isinstance(v, str) else v)
    if x in L:
        print("-- OWNER", L[x][0], json.dumps(L[x][1], ensure_ascii=False))
