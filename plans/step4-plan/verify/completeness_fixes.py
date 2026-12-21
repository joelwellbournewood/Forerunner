import json, sys
path = sys.argv[1]
p = json.load(open(path))
it = {i['id']: i for i in p['items']}
q = {x['id']: x for x in p['questions']}
applied = []

# 1. never_cut for zero-cost prerequisites of never-cut items and for hard-rule guards
nc_add = {
    'R0-04': 'prerequisite (cost 0): its part (b) is the only walked route for R3b-05, R3b-06 and R4-02 when Q2 is no, and part (a) feeds Q14',
    'R0-13': 'prerequisite (cost 0): R6-W01, and so the never-cut R6-W16, depends on the pre-seeded profile it checks',
    'R0-14': "hard-rule guard (cost 0): never create a repository",
    'R6-W20': "hard-rule guard (cost 0): every change to the owner's PC needs his yes first; precedes the never-cut R6-W08 and R6-W16",
    'R6-W01': 'prerequisite (cost 0) of the never-cut R6-W16, once the PC is connected',
    'R6-W02': 'prerequisite (USD 0.01) of the never-cut R6-W16, once the PC is connected',
}
for k, why in nc_add.items():
    x = it[k]
    assert not x['optional'] and not x['cut_rank'], k
    x['never_cut'] = True
    x['never_cut_reason'] = why
t = p['totals']
for k in nc_add:
    if k not in t['never_cut_ids']:
        t['never_cut_ids'].append(k)
bullet = 'zero-cost prerequisites and hard-rule guards: R0-04, R0-13, R0-14; once the PC is connected: R6-W20, R6-W01, R6-W02'
if bullet not in t['never_cut']:
    t['never_cut'].append(bullet)
nc_usd = round(sum((i.get('cost_usd') or 0) for i in p['items'] if i.get('never_cut')), 2)
nc_n = sum(1 for i in p['items'] if i.get('never_cut'))
t['never_cut_usd'] = nc_usd
applied.append(f'never_cut true (with reason) on R0-04, R0-13, R0-14, R6-W01, R6-W02, R6-W20; totals.never_cut_ids and never_cut text updated; never_cut_usd recomputed to {nc_usd} over {nc_n} items')

# 2. Q1 route C minutes agree with windows.options C and totals.owner_minutes
old = 'route C about 60-90 minutes.'
assert old in q['Q1']['why']
q['Q1']['why'] = q['Q1']['why'].replace(old, 'route C about 150-200 minutes for the must-have set (about 5-7 hours for all of it).')
applied.append("Q1.why: route C '60-90 minutes' -> '150-200 minutes for the must-have set (5-7 hours for all)', as windows.options[C].owner_minutes and totals.owner_minutes say")

# 3. R6-21: pin the API host as totals.ledger_rule requires for every tests/live command
m = it['R6-21']['method']
add = ' Pin the API host as every tests/live command does: the launcher sets FORERUNNER_ANTHROPIC_API=https://api.anthropic.com and clears ANTHROPIC_BASE_URL (tests/live/src/harness.ts:264 passes baseURL only when FORERUNNER_ANTHROPIC_API is set).'
if add.strip() not in m:
    marker = 'With a run cap of 1.5 the subset runs'
    assert marker in m
    it['R6-21']['method'] = m.replace(marker, add.strip() + ' ' + marker)
applied.append('R6-21.method: API host pin added (the only tests/live command in the plan without it; rule in totals.ledger_rule)')

# 4. R0-10: no longer claims to be the only code change before the runs (contradicted Q14's default)
old = 'It is the only code change step 4 makes before the runs.'
m = it['R0-10']['method']
assert old in m
it['R0-10']['method'] = m.replace(old, "It is the only code change step 4 makes before R0 and R3a; a product fix the owner approves under Q14 comes before the runs that meet it, each with its own failing test, review and every suite, and the Linux app and the Windows MSI are then installed from that commit's Desktop app run.")
applied.append("R0-10.method: 'the only code change step 4 makes before the runs' corrected (Q14's default puts product fixes before R1-00/R2-04/R2-05)")

# 5. Q14 default: the linked-folder items on fr-4 also include R2-04 and R4-04
old = 'R1-00, R3b-01, R3b-04 for (b)'
d = q['Q14']['default']
assert old in d
q['Q14']['default'] = d.replace(old, 'R1-00, R2-04, R3b-01, R3b-04 and R4-04 (every linked-folder project on a profile with the test token) for (b)')
applied.append('Q14.default: (b) list extended with R2-04 and R4-04, the other linked-folder projects on fr-4')

p.setdefault('verification', {})['completeness_fixes'] = {'date': '2026-12-20', 'applied': applied}
json.dump(p, open(path, 'w'), indent=1, ensure_ascii=False)
print('\n'.join(applied))
