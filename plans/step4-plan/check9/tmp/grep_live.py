import json,re,sys
p=json.load(open(sys.argv[1]))
pats=sys.argv[2:]
def walk(o,path):
    if isinstance(o,dict):
        for k,v in o.items(): yield from walk(v,path+"."+str(k))
    elif isinstance(o,list):
        for k,v in enumerate(o):
            yield from walk(v,path+"[%s]"%(v.get("id") or v.get("feature_id") or v.get("source_id") or v.get("item") or v.get("rank") or k if isinstance(v,dict) else k))
    elif isinstance(o,str): yield path,o
for k,v in p.items():
    if k in("verification","changes_after_review"): continue
    for path,s in walk(v,k):
        for pt in pats:
            for m in re.finditer(pt,s):
                print(path,"|",pt,"|",s[max(0,m.start()-80):m.end()+80].replace("\n"," "))
