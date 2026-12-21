import json,difflib,sys
old=json.load(open('check16/backup/plan.v4.json'))
new=json.load(open('plan.v4.json'))
def flat(o,path,out):
    if isinstance(o,dict):
        for k,v in o.items():
            if path=='' and k in ('verification','changes_after_review'): continue
            flat(v,path+'.'+k if path else k,out)
    elif isinstance(o,list):
        for i,v in enumerate(o):
            flat(v,path+'['+(v.get('id') if isinstance(v,dict) and 'id' in v else str(i))+']',out)
    else:
        out[path]=o
a={};b={}
flat(old,'',a);flat(new,'',b)
for k in sorted(set(a)|set(b)):
    if a.get(k)!=b.get(k):
        print('########',k)
        if k not in a: print('  NEW:',str(b[k])[:3000]); continue
        if k not in b: print('  REMOVED:',str(a[k])[:3000]); continue
        if isinstance(a[k],str) and isinstance(b[k],str):
            sm=difflib.SequenceMatcher(None,a[k],b[k])
            for op,i1,i2,j1,j2 in sm.get_opcodes():
                if op!='equal':
                    print('  ',op,'OLD:',repr(a[k][max(0,i1-60):i2+60])[:1500])
                    print('  ',op,'NEW:',repr(b[k][max(0,j1-60):j2+60])[:1500])
        else:
            print('  OLD:',a[k],'NEW:',b[k])
