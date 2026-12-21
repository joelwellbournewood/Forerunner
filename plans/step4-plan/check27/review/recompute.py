import json,math
from decimal import Decimal, ROUND_HALF_UP
d=json.load(open('plan.v4.json'))
items={i['id']:i for i in d['items']}
def r2(x): return float(Decimal(str(x)).quantize(Decimal('0.01'),rounding=ROUND_HALF_UP))
tot=dict(planned=0,cond=0,opt=0,optcond=0,retry=0,hours=0)
allids=[]
for r in d['runs']:
    ids=r['item_ids']; allids+=ids
    miss=[i for i in ids if i not in items]
    if miss: print('MISSING',r['id'],miss)
    wrongrun=[i for i in ids if items[i]['run']!=r['id']]
    if wrongrun: print('WRONGRUN',r['id'],wrongrun)
    nonopt=sum(items[i]['cost_usd'] for i in ids if not items[i]['optional'])
    opt=sum(items[i]['cost_usd'] for i in ids if items[i]['optional'])
    usd=r2(nonopt+r['retry_allowance_usd'])
    stop=10.0 if r['id']=='R6' else r2(1.5*usd)
    flag='' if (r2(nonopt)==r['items_planned_usd'] and r2(opt)==r['optional_usd'] and usd==r['usd'] and stop==r['stop_at_usd']) else ' <<< MISMATCH'
    print(r['id'], 'items',r2(nonopt),r['items_planned_usd'],'opt',r2(opt),r['optional_usd'],'usd',usd,r['usd'],'stop',stop,r['stop_at_usd'],'hours',r['hours'],flag)
    for i in ids:
        it=items[i]; c=it['cost_usd']; cond=bool(it.get('conditional'))
        if it['optional']:
            if cond: tot['optcond']+=c
            else: tot['opt']+=c
        else:
            if cond: tot['cond']+=c
            else: tot['planned']+=c
    tot['retry']+=r['retry_allowance_usd']; tot['hours']+=r['hours']
print('items not in runs', [i for i in items if i not in allids])
print('dupes', [i for i in set(allids) if allids.count(i)>1])
for k in tot: tot[k]=r2(tot[k])
ppr=r2(tot['planned']+tot['cond']+tot['retry']+15)
print(tot, 'ppr',ppr,'margin',r2(73-ppr),'outer',r2(94.80-ppr))
t=d['totals']
print('plan:',t['planned_usd'],t['conditional_usd'],t['optional_usd'],t['optional_conditional_usd'],t['retry_allowance_usd'],t['planned_plus_reserve_usd'],t['margin_usd'],t['margin_to_outer_bound_usd'],t['hours'])
nc=[i for i in items if items[i].get('never_cut')]
print('never_cut', len(nc), r2(sum(items[i]['cost_usd'] for i in nc)), 'plan', len(t['never_cut_ids']), t['never_cut_usd'], set(nc)^set(t['never_cut_ids']))
print('conditional ids', sorted(i for i in items if items[i].get('conditional') and not items[i]['optional']))
print('drafts', len(d['draft_items']), sorted(set(d['draft_items'])^set(i for i in items if items[i]['status']=='draft')))
