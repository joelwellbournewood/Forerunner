import json, sys
p = json.load(open(sys.argv[1]))
I = {i["id"]: i for i in p["items"]}
for x in sys.argv[2:]:
    if x in I:
        print("=====", x)
        for k, v in I[x].items():
            print("--", k, ":", json.dumps(v, ensure_ascii=False) if not isinstance(v, str) else v)
    else:
        R = {r["id"]: r for r in p["runs"]}
        Q = {q["id"]: q for q in p["questions"]}
        o = R.get(x) or Q.get(x)
        print("=====", x)
        for k, v in o.items():
            print("--", k, ":", json.dumps(v, ensure_ascii=False) if not isinstance(v, str) else v)
