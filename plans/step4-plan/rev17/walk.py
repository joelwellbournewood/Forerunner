import json,re,sys
d=json.load(open('plan.v4.json'))
pat=re.compile(sys.argv[1], re.I)
width=int(sys.argv[2]) if len(sys.argv)>2 else 200
def walk(o,path):
    if isinstance(o,dict):
        for k,v in o.items():
            if path=='' and k in ('verification','changes_after_review'): continue
            walk(v,path+'.'+k if path else k)
    elif isinstance(o,list):
        for i,v in enumerate(o):
            p=path+'['+(v.get('id') if isinstance(v,dict) and 'id' in v else str(i))+']'
            walk(v,p)
    elif isinstance(o,str):
        for m in pat.finditer(o):
            s=max(0,m.start()-width); e=min(len(o),m.end()+width)
            print('##',path,':',o[s:e].replace('\n',' '))
walk(d,'')
