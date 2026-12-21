import json, sys, re
p = json.load(open(sys.argv[1]))
pat = re.compile(sys.argv[2])
ctx = int(sys.argv[3]) if len(sys.argv) > 3 else 120
def walk(o, path):
    if isinstance(o, str):
        for m in pat.finditer(o):
            print(path, "::", o[max(0, m.start()-ctx):m.end()+ctx].replace("\n", " "))
    elif isinstance(o, dict):
        for k, v in o.items():
            if path == "" and k in ("verification", "changes_after_review"):
                continue
            walk(v, (path + "." if path else "") + str(k) + (("[" + o["id"] + "]") if k in ("method","bar","unsure","evidence","feature","why_at_risk","setup","stops","plain","question","why","cost_basis","never_cut_reason","answer","default","title","how","pass","list") and "id" in o else ""))
    elif isinstance(o, list):
        for i, v in enumerate(o):
            walk(v, f"{path}[{i}]")
walk(p, "")
