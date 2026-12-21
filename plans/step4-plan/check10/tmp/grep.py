import json,re,sys,glob,os
B='check10/backup'
files={'plan':json.load(open(B+'/plan.v4.json'))}
for f in sorted(glob.glob(B+'/owner/*.json')):
    if 'revise-summary' in f: continue
    files[os.path.basename(f)]=json.load(open(f))
def walk(o,path=''):
    if isinstance(o,dict):
        for k,v in o.items(): yield from walk(v,path+'.'+str(k))
    elif isinstance(o,list):
        for i,v in enumerate(o): yield from walk(v,path+'[%d]'%i)
    elif isinstance(o,str): yield path,o
ctx=int(os.environ.get('CTX','120'))
for pat in sys.argv[1:]:
    print('#####',pat)
    rx=re.compile(pat, re.I)
    for name,obj in files.items():
        if name=='plan': obj={k:v for k,v in obj.items() if k not in ('verification','changes_after_review')}
        for path,s in walk(obj):
            for m in rx.finditer(s):
                print(' ',name+path,'|',s[max(0,m.start()-ctx):m.end()+ctx].replace('\n',' '))
