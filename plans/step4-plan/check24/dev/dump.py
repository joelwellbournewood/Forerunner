"""dev only: print items' fields from the check24 backup plan and owner files."""
import json, sys, os
B = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "backup")
p = json.load(open(os.path.join(B, "plan.v4.json")))
I = {i["id"]: i for i in p["items"]}
L = {}
for k in (0, 1, 2):
    for ln in json.load(open(os.path.join(B, "owner", f"items-{k}.json"))):
        L[ln["id"]] = ln
for x in sys.argv[1:]:
    print("=" * 30, x)
    for k, v in I[x].items():
        print(f"--- {k}: {json.dumps(v, ensure_ascii=False) if not isinstance(v, str) else v}")
    print("--- OWNER:", json.dumps(L.get(x), ensure_ascii=False, indent=0))
