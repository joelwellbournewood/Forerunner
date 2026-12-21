import json, sys, glob, os
d = sys.argv[1]
L = {}
for k in (0, 1, 2):
    for ln in json.load(open(os.path.join(d, f"items-{k}.json"))):
        L[ln["id"]] = ln
if sys.argv[2] == "keys":
    print(list(L.values())[0].keys()); sys.exit()
for x in sys.argv[2:]:
    print(json.dumps(L[x], ensure_ascii=False, indent=1))
