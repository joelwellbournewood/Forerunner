import json,decimal,sys
from decimal import Decimal as D, ROUND_HALF_UP
p=json.load(open(sys.argv[1]))
items={i['id']:i for i in p['items']}
print('item keys sample', sorted(set(k for i in p['items'] for k in i.keys())))
tot=dict(planned=D(0),conditional=D(0),optional=D(0),optional_conditional=D(0),retry=D(0))
for r in p['runs']:
    ids=r['item_ids']
    non_opt=sum(D(str(items[i].get('cost_usd',0))) for i in ids if not items[i].get('optional'))
    opt=sum(D(str(items[i].get('cost_usd',0))) for i in ids if items[i].get('optional'))
    usd=non_opt+D(str(r['retry_allowance_usd']))
    stop=(D('1.5')*usd).quantize(D('0.01'),ROUND_HALF_UP) if r['id']!='R6' else D('10.0')
    flag=''
    if abs(non_opt-D(str(r['items_planned_usd'])))>D('0.001') or abs(opt-D(str(r['optional_usd'])))>D('0.001') or abs(usd-D(str(r['usd'])))>D('0.001') or abs(stop-D(str(r['stop_at_usd'])))>D('0.001'): flag='MISMATCH'
    print(r['id'],'items_planned',non_opt,r['items_planned_usd'],'opt',opt,r['optional_usd'],'usd',usd,r['usd'],'stop',stop,r['stop_at_usd'],'hours',r['hours'],flag)
    tot['retry']+=D(str(r['retry_allowance_usd']))
    for i in ids:
        it=items[i]; c=D(str(it.get('cost_usd',0)))
        o=bool(it.get('optional')); cd=bool(it.get('conditional'))
        if not o and not cd: tot['planned']+=c
        elif not o and cd: tot['conditional']+=c
        elif o and not cd: tot['optional']+=c
        else: tot['optional_conditional']+=c
ppr=tot['planned']+tot['conditional']+tot['retry']+15
print(tot, 'ppr',ppr,'margin',73-ppr,'outer',D('94.80')-ppr)
T=p['totals']
for k in ['planned_usd','conditional_usd','optional_usd','optional_conditional_usd','retry_allowance_usd','reserve_usd','planned_plus_reserve_usd','margin_usd','outer_bound_usd','margin_to_outer_bound_usd','cap_usd','owner_total_usd','spent_before_usd','hours']:
    print(k, json.dumps(T.get(k))[:300])
allids=[i for r in p['runs'] for i in r['item_ids']]
print('items in runs',len(allids),'unique',len(set(allids)),'items',len(items), set(items)-set(allids), [x for x in allids if allids.count(x)>1])
print('hours sum', sum(D(str(r['hours'])) for r in p['runs']))
