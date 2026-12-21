# dev only: exec'd by edits27_1.py (same globals: s, r, part, D) after w_section27.py is inserted
import re as _re


def rline(prefix, new):
    """Replace the one line of s that starts with prefix by new (new ends with a newline)."""
    global s
    hits = [m for m in _re.finditer(r"(?m)^" + _re.escape(prefix) + r".*\n", s)]
    assert len(hits) == 1, (prefix, len(hits))
    s = s[:hits[0].start()] + new + s[hits[0].end():]


# ---- the replayed rounds on fix26's output: what no longer holds, by name (each is a change of check 26, see below)
rline('from collections import Counter as _C; print("DEVSTART+"', '''# check 27: fix20's start-state checks, run on fix26's output: the same two as on fix22's to fix25's output
GONE_START26 = list(GONE_START25)
assert chk_gone == GONE_START26, chk_gone
''')
rline('from collections import Counter as _C; print("DEV18+"', '''# check 27: check 26 replaced no further check 18 text
GONE18_BY_26 = []
assert sorted(chk_gone) == sorted(SUPERSEDED_BY_19 + GONE18_BY_20 + GONE18_BY_21 + GONE18_BY_22 + GONE18_BY_23
                                  + GONE18_BY_24 + GONE18_BY_25 + GONE18_BY_26), chk_gone
''')
rline('from collections import Counter as _C; print("DEV19+"', '''# check 27: check 26 replaced no further check 19 text
GONE19_BY_26 = []
assert sorted(chk_gone) == sorted(GONE19_BY_20 + GONE19_BY_21 + GONE19_BY_22 + GONE19_BY_23 + GONE19_BY_24
                                  + GONE19_BY_25 + GONE19_BY_26), chk_gone
''')
rline('from collections import Counter as _C; print("DEV20+"', '''# check 27: check 26 replaced no further check 20 text
GONE20_BY_26 = []
assert sorted(chk_gone) == sorted(GONE20_IN_20 + GONE20_BY_21 + GONE20_BY_22 + GONE20_BY_23 + GONE20_BY_24
                                  + GONE20_BY_25 + GONE20_BY_26), chk_gone
''')
rline('from collections import Counter as _C; print("DEV21+"', '''# check 27: check 26 replaced no further check 21 text
GONE21_BY_26 = []
assert sorted(chk_gone) == sorted(GONE21_IN_21 + GONE21_BY_22 + GONE21_BY_23 + GONE21_BY_24 + GONE21_BY_25
                                  + GONE21_BY_26), chk_gone
''')
rline('from collections import Counter as _C; print("DEV22+"', '''# check 27: check 26 replaced no further check 22 text
GONE22_BY_26 = []
assert sorted(chk_gone) == sorted(GONE22_IN_22 + GONE22_BY_23 + GONE22_BY_24 + GONE22_BY_25 + GONE22_BY_26), chk_gone
''')
rline('from collections import Counter as _C; print("DEV23+"', '''# check 27: check 26 replaced no further check 23 text
GONE23_BY_26 = []
assert sorted(chk_gone) == sorted(GONE23_IN_23 + GONE23_BY_24 + GONE23_BY_25 + GONE23_BY_26), chk_gone
''')
rline('from collections import Counter as _C; print("DEV24+"', '''# check 27: fix24's code on fix26's output: the known limits (V6 added a sixth; fix24 counted four before its own)
GONE24_BY_26 = ['fix24 assert: len(KL_OLD24) == 4', 'totals.known_limits']
assert sorted(chk_gone) == sorted(GONE24_IN_24 + GONE24_BY_25 + GONE24_BY_26), chk_gone
''')
rline('from collections import Counter as _C; print("DEV25+"', '''# check 27: fix25's code on fix26's output: the texts check 26 replaced (V1: R6-W17's method, bar and evidence, the
# owner card, R6-W20's token entry, R6's setup and the new sixth stop, question 4's why (plan and owner); V2: route C's
# click 6; V4, V5: route A's click 11; V5: R7-03's card pass, R6-W02's two scans and its pattern paragraph)
GONE25_BY_26 = ['windows.options[A].owner_clicks[10]', 'items[R6-W17].method', 'items[R6-W17].method',
                'items[R6-W17].bar', 'items[R6-W17].evidence', 'owner R6-W17.how', 'owner R6-W17.pass',
                'items[R6-W20].method', 'runs[R6].setup', 'runs[R6].stops', 'questions[Q4].why', 'owner Q4.why',
                'owner R7-03.pass', 'items[R6-W02].method', 'items[R6-W02].method', 'items[R6-W02].method',
                'fix25 assert: I["R6-W02"]["method"].endswith(W02_TAIL25)', 'windows.options[C].owner_clicks']
assert sorted(chk_gone) == sorted(GONE25_IN_25 + GONE25_BY_26), chk_gone
''')
# ---- fix26's own V1-V6 on fix26's output: the start-state reads are rebuilt so that every check holds
r("chk_try(lambda: (w17_v_.count(W17_CC25) == 1 and w17_v_.count(W17_P2_25) == 1), 'fix26 assert: w17_v_.count(W17_CC25) "
  "== 1 and w17_v_.count(W17_P2_25) == 1')  # check 25's texts are the start\n",
  "chk_try(lambda: (w17_v_.count(W17_CC25) == 0 and w17_v_.count(W17_P2_25) == 0), 'fix26 assert: w17_v_.count(W17_CC25) "
  "== 1 and w17_v_.count(W17_P2_25) == 1')  # check 27: on fix26's output check 25's texts are replaced\n")
r('Q9_LIST_OLD26 = list(PQ["Q9"]["list"])\n',
  'Q9_LIST_OLD26 = PQ["Q9"]["list"][:6] + PQ["Q9"]["list"][7:]  # check 27: the list before V5 put the entry at 6\n')
r('PQ["Q9"]["list"].insert(6, Q9_TOKEN26)\n',
  'chk_try(lambda: (PQ["Q9"]["list"][6] == Q9_TOKEN26 and len(PQ["Q9"]["list"]) == 19), '
  '\'fix26 insert: owner Q9.list[6]\')  # check 27: check-only\n')
r('KL_OLD26 = list(t["known_limits"])\n',
  'KL_OLD26 = list(t["known_limits"])[:-1]  # check 27: the limits before V6 added the sixth\n')
r('''chk_try(lambda: ("card_note" not in pr and list(pr) == ["names", "calendar", "plain", "windows", "number", "before_check"]), ''',
  '''chk_try(lambda: (list(pr) == ["names", "calendar", "plain", "windows", "number", "before_check", "card_note"]), ''')
r('pr["card_note"] = {"R6-W17": CARD_NOTE26}\n',
  'chk_try(lambda: (pr["card_note"] == {"R6-W17": CARD_NOTE26}), \'fix26 set: owner plain-runs.card_note\')  '
  '# check 27: check-only\n')
r('print("DEV26", chk_gone)\n', '''# check 27: fix26's own code on fix26's output: every change holds
GONE26_IN_26 = []
assert chk_gone == GONE26_IN_26, chk_gone
# check 27: the replays re-add each owner text still in place with the limit its round used; an owner card line
# whose limit check 26 raised (R7-03's, V5 page[6]) is held to that limit (lim26), as fix26's own V5 set it
def lim_fix27(w_, l_):
    m_ = re.match(r"owner (\\S+)\\.(how|pass)$", w_)
    return max(l_, lim26(m_.group(1), m_.group(2))) if (l_ and m_ and m_.group(1) in L) else l_


RAISED27 = sorted({w_ for w_, s_, l_ in written if lim_fix27(w_, l_) != l_})
assert RAISED27 == ["owner R7-03.how", "owner R7-03.pass"], RAISED27
written[:] = [(w_, s_, lim_fix27(w_, l_)) for w_, s_, l_ in written]
''')
# ---- the recompute: check 27 changes no cost
r('''# a launcher that reads one log line (check-route.cmd), a time mark and the owner's second paste into the search he
# already runs; no model call, no cost
''', '''# a launcher that reads one log line (check-route.cmd), a time mark and the owner's second paste into the search he
# already runs; no model call, no cost. Check 27 likewise: W1-W4 change words and name a launcher (nogit-inuse.cmd) for
# the second run R6-W17 already had; no model call, no cost
''')
r('assert changed_runs == {}, changed_runs  # check 25: no run\'s money changes (check 24 set R6 to 7.15); check 26: none',
  'assert changed_runs == {}, changed_runs  # check 25: no run\'s money changes (check 24 set R6 to 7.15); check 26, 27: none')
r('assert EXPECT_BEFORE == EXPECT24  # check 25: the round starts from check 24\'s figures; check 26: they still hold',
  'assert EXPECT_BEFORE == EXPECT24  # check 25: the round starts from check 24\'s figures; check 26, 27: they still hold')
r('assert regen == [], regen  # check 25, check 26: no group, figure or hour changes (check 24 regenerated totals_note)',
  'assert regen == [], regen  # checks 25 to 27: no group, figure or hour changes (check 24 regenerated totals_note)')
r('assert money_old == money_new and p["overview"]["money"].endswith(money_new)  # check 25, check 26: unchanged',
  'assert money_old == money_new and p["overview"]["money"].endswith(money_new)  # checks 25 to 27: unchanged')
r('''log("owner coverage.counts, coverage.by_area", "recomputed by the status rule: unchanged (check 26: the R6-W17 and "
    "R7-03 owner lines and the question 9 entry change no row's status)")''',
  '''log("owner coverage.counts, coverage.by_area", "recomputed by the status rule: unchanged (check 27: the subscription "
    "row's how and the owner lines W2-W4 change no row's status)")''')
r('log(tag_ + " totals", "refreshed from plan.v4.json (check 26: the same figures as before); before: "',
  'log(tag_ + " totals", "refreshed from plan.v4.json (check 27: the same figures as before); before: "')
# ---- the verification record: v4_fix26 stays as check 26 wrote it; v4_fix27 is added
r('assert list(p["verification"])[-8:-6] == ["v4_fix18", "v4_fix19"]  # check 23-26: v4_fix20 to v4_fix25 follow',
  'assert list(p["verification"])[-9:-7] == ["v4_fix18", "v4_fix19"]  # check 23-27: v4_fix20 to v4_fix26 follow')
r('assert list(p["verification"])[-8:-5] == ["v4_fix18", "v4_fix19", "v4_fix20"]  # check 26: v4_fix21 to v4_fix25 follow',
  'assert list(p["verification"])[-9:-6] == ["v4_fix18", "v4_fix19", "v4_fix20"]  # check 27: v4_fix21 to v4_fix26 follow')
r('assert list(p["verification"])[-8:-4] == ["v4_fix18", "v4_fix19", "v4_fix20", "v4_fix21"]  # check 26: v4_fix22 to v4_fix25 follow',
  'assert list(p["verification"])[-9:-5] == ["v4_fix18", "v4_fix19", "v4_fix20", "v4_fix21"]  # check 27: v4_fix22 to v4_fix26 follow')
r('assert list(p["verification"])[-8:-3] == ["v4_fix18", "v4_fix19", "v4_fix20", "v4_fix21", "v4_fix22"]  # check 24-26',
  'assert list(p["verification"])[-9:-4] == ["v4_fix18", "v4_fix19", "v4_fix20", "v4_fix21", "v4_fix22"]  # check 24-27')
r('assert list(p["verification"])[-8:-2] == ["v4_fix18", "v4_fix19", "v4_fix20", "v4_fix21", "v4_fix22", "v4_fix23"]  # check 25, 26',
  'assert list(p["verification"])[-9:-3] == ["v4_fix18", "v4_fix19", "v4_fix20", "v4_fix21", "v4_fix22", "v4_fix23"]  # check 25-27')
r('''assert list(p["verification"])[-8:-1] == ["v4_fix18", "v4_fix19", "v4_fix20", "v4_fix21", "v4_fix22", "v4_fix23",
                                          "v4_fix24"]  # check 26: v4_fix25 follows''',
  '''assert list(p["verification"])[-9:-2] == ["v4_fix18", "v4_fix19", "v4_fix20", "v4_fix21", "v4_fix22", "v4_fix23",
                                          "v4_fix24"]  # check 26: v4_fix25 follows; check 27: and v4_fix26''')
r('''assert list(p["verification"])[-8:] == ["v4_fix18", "v4_fix19", "v4_fix20", "v4_fix21", "v4_fix22", "v4_fix23",
                                        "v4_fix24", "v4_fix25"]
''', '''assert list(p["verification"])[-9:-1] == ["v4_fix18", "v4_fix19", "v4_fix20", "v4_fix21", "v4_fix22", "v4_fix23",
                                          "v4_fix24", "v4_fix25"]  # check 27: v4_fix26 follows
''')
r('p["verification"]["v4_fix26"] = {\n', 'V26_NOW = {  # check 27: fix26\'s record, rebuilt from the same constants\n')
END26 = '''assert list(p["verification"])[-9:] == ["v4_fix18", "v4_fix19", "v4_fix20", "v4_fix21", "v4_fix22", "v4_fix23",
                                        "v4_fix24", "v4_fix25", "v4_fix26"]
'''
i0 = s.index('V26_NOW = {')
i1 = s.index(END26, i0)
s = s[:i1] + part("wrec27.py") + s[i1 + len(END26):]
# ---- the earlier rounds' final checks: v4_fix27 is now the last record, so each earlier record sits one place back
r('''assert list(p["verification"].keys())[-11:] == ["v4_fix16", "v4_fix17", "v4_fix18", "v4_fix19", "v4_fix20", "v4_fix21",
                                                "v4_fix22", "v4_fix23", "v4_fix24", "v4_fix25", "v4_fix26"]  # check 22-26''',
  '''assert list(p["verification"].keys())[-12:] == ["v4_fix16", "v4_fix17", "v4_fix18", "v4_fix19", "v4_fix20", "v4_fix21",
                                                "v4_fix22", "v4_fix23", "v4_fix24", "v4_fix25", "v4_fix26",
                                                "v4_fix27"]  # check 22-27''')
r('assert list(p["verification"])[-10] == "v4_fix17" and', 'assert list(p["verification"])[-11] == "v4_fix17" and')
for k_, n_ in ((9, 18), (8, 19), (7, 20), (6, 21), (5, 22), (4, 23), (3, 24), (2, 25)):
    r('assert list(p["verification"])[-%d] == "v4_fix%d" and' % (k_, n_),
      'assert list(p["verification"])[-%d] == "v4_fix%d" and' % (k_ + 1, n_))
r('''assert list(p["verification"])[-1] == "v4_fix26" and list(v26_["decisions"]) == ["V1", "V2", "V3", "V4", "V5", "V6"]
assert v26_["applied"] == applied and len(applied) > 30 and v26_["lists"]["earlier self-checks changed"] == \\
    EARLIER_CHANGED26 and v26_["totals"].startswith("unchanged: planned 44.65")''',
  '''assert v26_ == V_B["v4_fix26"]  # check 27: kept as check 26 wrote it
assert list(p["verification"])[-2] == "v4_fix26" and list(v26_["decisions"]) == ["V1", "V2", "V3", "V4", "V5", "V6"]
assert v26_["applied"] == V_B["v4_fix26"]["applied"] and len(v26_["applied"]) > 30 and \\
    v26_["lists"]["earlier self-checks changed"] == EARLIER_CHANGED26 and \\
    v26_["totals"].startswith("unchanged: planned 44.65")  # check 27: fix26's own list''')
r('''# =====================================================================================================================
# write the live files (each in its source file's own format and ending), then reload and compare''',
  (part("w27_final.py") if os.path.exists(os.path.join(D, "w27_final.py")) else "")
  + '''# =====================================================================================================================
# write the live files (each in its source file's own format and ending), then reload and compare''')
if os.path.exists(os.path.join(D, "final27_edits.py")):
    exec(open(os.path.join(D, "final27_edits.py")).read())
