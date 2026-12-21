import json,sys
p=json.load(open('check10/backup/plan.v4.json'))
I={i['id']:i for i in p['items']}
for iid in sys.argv[1:]:
    if iid in I:
        print('=====',iid)
        for k,v in I[iid].items():
            print(f'  [{k}]', v if not isinstance(v,str) else v)
