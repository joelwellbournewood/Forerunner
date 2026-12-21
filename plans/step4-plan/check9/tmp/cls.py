import json, copy, re
p = json.load(open('/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/step4-plan/plan.v4.json'))
I = {i['id']: i for i in p['items']}
YES = re.compile(r"^only if (Q\d+) is yes$")
def classify(f, ignore_yes=False):
    f = copy.deepcopy(f)
    its = [I[x] for x in f["step4_items"]]
    old = f["category"]
    if not its:
        return f["category"], f.get("promise")
    statuses = {i["status"] for i in its}
    ranks = [i["cut_rank"] for i in its if i["cut_rank"] is not None]
    low = min(ranks) if ranks else None
    allc = all(i["cut_rank"] is not None or i["optional"] for i in its)
    q_cond = old.startswith("not tested unless")
    base = its
    if ignore_yes:
        noyes = [i for i in its if not YES.match(i["conditional"] or "")]
        if noyes: base = noyes
        statuses = {i["status"] for i in base}
        ranks = [i["cut_rank"] for i in base if i["cut_rank"] is not None]
        low = min(ranks) if ranks else None
        allc = all(i["cut_rank"] is not None or i["optional"] for i in base)
    if any(i["never_cut"] and not i["conditional"] and not i["optional"] for i in base):
        cat = "never-cut"
    elif all(i["optional"] for i in base):
        cat = "optional (first cut at rank %d)" % low if low else "optional"
    elif all(i["conditional"] for i in base):
        cat = "conditional"
    elif allc:
        cat = "cuttable only (first cut at rank %d)" % low if low else "cuttable only"
    elif statuses == {"draft"}:
        cat = "draft only"
    else:
        cat = "firm"
    if q_cond:
        cat = old.split("; ")[0] + "; " + cat
    return cat
for f in p['coverage']['features']:
    if not f['step4_items']: continue
    a = classify(f); b = classify(f, True)
    if a != f['category'] or b != f['category']:
        print(f['feature_id'], '| now:', f['category'], '| rule:', a, '| ignore-yes:', b, f['step4_items'])
