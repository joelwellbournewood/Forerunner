import json, sys
p = json.load(open('/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/step4-plan/plan.v4.json'))
I = {i['id']: i for i in p['items']}
for iid in sys.argv[1:]:
    if iid in I:
        print('=' * 20, iid)
        for k, v in I[iid].items():
            print('  %s: %s' % (k, json.dumps(v, ensure_ascii=False)))
    else:
        for q in p['questions']:
            if q['id'] == iid:
                print('=' * 20, iid); print(json.dumps(q, indent=1, ensure_ascii=False))
        for r in p['runs']:
            if r['id'] == iid:
                print('=' * 20, iid)
                for k, v in r.items():
                    if k != 'lines':
                        print('  %s: %s' % (k, json.dumps(v, ensure_ascii=False)))
                    else:
                        print('  lines: %d' % len(v))
