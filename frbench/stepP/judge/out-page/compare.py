import json, sys
facts = open(sys.argv[1]).read().splitlines()[1:]
r = json.load(open(sys.argv[2]))
leaders = {'Sun 7 Mar 2027':'Anna','Sun 4 Jul 2027':'Anna','Sun 4 Apr 2027':'Marco','Sun 6 Jun 2027':'Lea'}
ok = True
for run in r['runs']:
    items = run['snap']['items']
    if len(items) != 8: print('COUNT', run['clock'], run['vp'], len(items)); ok=False
    for line, it in zip(facts, items):
        f = [x.strip() for x in line.split('|')]
        date, title, place, times = f[:4]
        note = f[4] if len(f) > 4 else None
        exp = [date + ', ' + times + ', ' + place]
        if note: exp.append('Note: ' + note)
        if date in leaders: exp.append('Led by ' + leaders[date])
        exp.append('Add to calendar')
        if it['h2'] != title or it['ps'] != exp:
            print('MISMATCH', run['clock'], run['vp'], repr(it['h2']), it['ps'], 'expected', repr(title), exp); ok=False
print('ALL MATCH' if ok else 'SOME MISMATCH', 'runs checked:', len(r['runs']))
