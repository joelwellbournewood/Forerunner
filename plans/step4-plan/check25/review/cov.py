import json,re,collections
p=json.load(open('plan.v4.json'))
I={i['id']:i for i in p['items']}
oc=json.load(open('owner/coverage.json'))
cutranked=set()
for c in p['totals']['cut_order']:
    for x in re.findall(r'R[0-9a-z]+-[A-Z]?\d+[a-z]?',c['items']): cutranked.add(x)
def q_needed(it):
    c=it.get('conditional') or ''
    return bool(re.search(r'only if Q\d+',c))
bad=[]
for r in oc['rows']:
    ids=r['items']
    for i in ids:
        if i not in I: bad.append(('missing id',r['feature'],i))
    its=[I[i] for i in ids if i in I]
    must=any(it.get('never_cut') for it in its)
    if must!=bool(r.get('must_run')): bad.append(('must_run',r['feature'],must,r.get('must_run')))
    if not its:
        st='not tested in step 4'
    else:
        # (a)
        if all(q_needed(it) for it in its) or r.get('question'):
            st='only with your yes'
        else:
            cp=[it for it in its if it.get('cut_part')]
            elig=[it for it in its if not it.get('optional') and it['id'] not in cutranked and not q_needed(it)]
            if len(its)==1 and its[0].get('cut_part') and r.get('cut_part_row'):
                st='planned, cut first if money runs short'
            elif elig:
                st='tested' if any(it['status']=='firm' for it in elig) else 'tested (draft method)'
            elif [it for it in its if not it.get('optional')] and all((it['id'] in cutranked) for it in its if not it.get('optional')):
                st='planned, cut first if money runs short'
            elif all(it.get('optional') for it in its):
                st='optional, only if money allows'
            else: st='?'
    if st!=r['status']: bad.append(('status',r['feature'][:70],ids,st,r['status'],r.get('question')))
for b in bad: print(b)
print(len(bad))
