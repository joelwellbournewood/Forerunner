import json,collections,re
d=json.load(open('plan.v4.json'))
I={i['id']:i for i in d['items']}
c=json.load(open('owner/coverage.json'))
def needs_q(i):
    return bool(re.match(r'only if Q\d+ is yes',I[i]['conditional'] or ''))
bad=[]
counts=collections.Counter(); byarea=collections.defaultdict(collections.Counter)
for r in c['rows']:
    ids=r['items']
    for x in ids:
        if x not in I: bad.append(('missing id',r['feature'],x))
    if not ids: st='not tested in step 4'
    else:
        st=None
        # (a)
        if all(needs_q(x) for x in ids) or r.get('question'):
            st='only with your yes'
        elif r.get('cut_part') or (len(ids)==1 and I[ids[0]].get('cut_part') and r.get('covers_cut_part')):
            st='planned, cut first if money runs short'
        else:
            elig=[x for x in ids if not I[x]['optional'] and not I[x]['cut_rank'] and not needs_q(x)]
            if elig:
                st='tested' if any(I[x]['status']=='firm' for x in elig) else 'tested (draft method)'
            elif all((not I[x]['optional']) and I[x]['cut_rank'] for x in ids if not I[x]['optional']) and any(not I[x]['optional'] for x in ids):
                st='planned, cut first if money runs short'
            elif all(I[x]['optional'] for x in ids):
                st='optional, only if money allows'
            else: st='??'
    if st!=r['status']: bad.append((r['feature'],r['status'],st,ids,[ (x,I[x]['optional'],I[x]['cut_rank'],I[x]['conditional'],I[x]['status']) for x in ids if x in I]))
    must=any(I[x]['never_cut'] for x in ids if x in I)
    if must!=r['must_run']: bad.append(('must_run',r['feature'],r['must_run'],must))
    counts[r['status']]+=1; byarea[r['area']][r['status']]+=1
    if r['how'] and len(r['how'].split())>30: bad.append(('how>30',r['feature'],len(r['how'].split())))
    if r['why_not'] and len(r['why_not'].split())>30: bad.append(('why>30',r['feature']))
for b in bad: print(b)
print(dict(counts), sum(counts.values()), sum(1 for r in c['rows'] if r['must_run']))
print(c['counts'])
for a,v in byarea.items():
    cv={k:x for k,x in c['by_area'][a].items() if x}
    if dict(v)!=cv: print('AREA MISMATCH',a,dict(v),cv)
print(len(byarea), c['counts']['areas'])
print([k for k in c['rows'][0].keys()])
