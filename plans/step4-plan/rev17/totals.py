import json,decimal
from decimal import Decimal as D, ROUND_HALF_UP
d=json.load(open('plan.v4.json'))
items={i['id']:i for i in d['items']}
def r2(x): return D(str(x)).quantize(D('0.01'),rounding=ROUND_HALF_UP)
tp=tc=to=toc=tr=D(0)
for r in d['runs']:
    ids=r['item_ids']
    nonopt=sum(D(str(items[i]['cost_usd'])) for i in ids if not items[i]['optional'])
    opt=sum(D(str(items[i]['cost_usd'])) for i in ids if items[i]['optional'])
    retry=D(str(r.get('retry_allowance_usd',0)))
    usd=nonopt+retry
    stop=D('10.0') if r['id']=='R6' else r2(D('1.5')*usd)
    bad=[]
    if D(str(r['items_planned_usd']))!=nonopt: bad.append(('items_planned',r['items_planned_usd'],nonopt))
    if D(str(r['optional_usd']))!=opt: bad.append(('optional',r['optional_usd'],opt))
    if D(str(r['usd']))!=usd: bad.append(('usd',r['usd'],usd))
    if D(str(r['stop_at_usd']))!=stop: bad.append(('stop',r['stop_at_usd'],stop))
    print(r['id'], r['usd'], r['stop_at_usd'], r['hours'], r.get('usd_range'), bad)
    for i in ids:
        it=items[i]; c=D(str(it['cost_usd']))
        if it['run']!=r['id'] and not (i=='R6-22'): print('  run mismatch',i,it['run'])
        cond=bool(it['conditional'])
        if it['optional']:
            if cond: toc+=c
            else: to+=c
        else:
            if cond: tc+=c
            else: tp+=c
    tr+=retry
# items not in runs
allids=set(x for r in d['runs'] for x in r['item_ids'])
print('items not in any run', set(items)-allids)
ppr=tp+tc+tr+15
print('planned',tp,'conditional',tc,'optional',to,'opt_cond',toc,'retry',tr,'ppr',ppr,'margin',73-ppr,'outer',D('94.80')-ppr)
t=d['totals']
for k,v in t.items():
    if not isinstance(v,(dict,list)): print(k,'=',v)
    else: print(k, type(v).__name__)
