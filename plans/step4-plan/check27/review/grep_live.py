import json,re,sys,glob
d=json.load(open('plan.v4.json'))
live={k:v for k,v in d.items() if k not in ('verification','changes_after_review')}
def walk(o,path):
    if isinstance(o,dict):
        for k,v in o.items(): yield from walk(v,f'{path}.{k}')
    elif isinstance(o,list):
        for i,v in enumerate(o):
            idn = v.get('id') if isinstance(v,dict) and 'id' in v else i
            yield from walk(v,f'{path}[{idn}]')
    elif isinstance(o,str):
        yield path,o
srcs=[('plan',live)]
for f in sorted(glob.glob('owner/*.json')):
    if 'raw' in f: continue
    srcs.append((f,json.load(open(f))))
pats=sys.argv[1:]
for name,o in srcs:
    for p,s in walk(o,name):
        for pat in pats:
            for m in re.finditer(pat,s,flags=re.I):
                print(f'{p} :: [{pat}] ...{s[max(0,m.start()-200):m.end()+200]}...'.replace('\n',' '))
                print()
