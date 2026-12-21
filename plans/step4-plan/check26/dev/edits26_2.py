# dev only: exec'd by edits26_1.py (same globals: s, r, part) after v_section26.py is inserted
# ---- the replayed rounds on fix25's output: what no longer holds, by name (each is a change of check 25, see below)
r('print("DEVSTART", chk_gone)\n', '''# check 26: fix20's start-state checks, run on fix25's output: the same two as on fix22's to fix24's output
GONE_START25 = list(GONE_START24)
assert chk_gone == GONE_START25, chk_gone
''')
r('print("DEV18", chk_gone)\n', '''# check 26: on fix25's output, check 25 replaced R6-W02's two findstr commands (U3: the pattern file)
GONE18_BY_25 = ['items[R6-W02].method']
assert sorted(chk_gone) == sorted(SUPERSEDED_BY_19 + GONE18_BY_20 + GONE18_BY_21 + GONE18_BY_22 + GONE18_BY_23
                                  + GONE18_BY_24 + GONE18_BY_25), chk_gone
''')
r('print("DEV19", chk_gone)\n', '''# check 26: check 25 replaced no further check 19 text
GONE19_BY_25 = []
assert sorted(chk_gone) == sorted(GONE19_BY_20 + GONE19_BY_21 + GONE19_BY_22 + GONE19_BY_23 + GONE19_BY_24
                                  + GONE19_BY_25), chk_gone
''')
r('print("DEV20", chk_gone)\n', '''# check 26: check 25 replaced no further check 20 text
GONE20_BY_25 = []
assert sorted(chk_gone) == sorted(GONE20_IN_20 + GONE20_BY_21 + GONE20_BY_22 + GONE20_BY_23 + GONE20_BY_24
                                  + GONE20_BY_25), chk_gone
''')
r('print("DEV21", chk_gone)\n', '''# check 26: check 25 replaced no further check 21 text
GONE21_BY_25 = []
assert sorted(chk_gone) == sorted(GONE21_IN_21 + GONE21_BY_22 + GONE21_BY_23 + GONE21_BY_24 + GONE21_BY_25), chk_gone
''')
r('print("DEV22", chk_gone)\n', '''# check 26: check 25 replaced no further check 22 text
GONE22_BY_25 = []
assert sorted(chk_gone) == sorted(GONE22_IN_22 + GONE22_BY_23 + GONE22_BY_24 + GONE22_BY_25), chk_gone
''')
r('print("DEV23", chk_gone)\n', '''# check 26: fix23's code on fix25's output: plus R6-W17's unsure note (U1 added the fr status sentence after it)
GONE23_BY_25 = ['items[R6-W17].unsure']
assert sorted(chk_gone) == sorted(GONE23_IN_23 + GONE23_BY_24 + GONE23_BY_25), chk_gone
''')
r('print("DEV24", chk_gone)\n', '''# check 26: fix24's code on fix25's output: the texts check 25 replaced (U1: R6-W17's method, bar, evidence and owner
# pass, R6-W20's item and record, R6's setup, question 4 (plan and owner); U2: R7-03's step 5b and bar, question 9's
# question and owner entry, the page's Windows intro; U4: R0-04's owner title and R6-W07's Docker sentence)
GONE24_BY_25 = ['items[R6-W17].method', 'items[R6-W17].bar', 'items[R6-W17].evidence', 'owner R6-W17.pass',
                'items[R6-W20].method', 'items[R6-W20].method', 'runs[R6].setup', 'items[R7-03].method',
                'items[R7-03].bar', 'questions[Q4].why', 'owner Q4.why', 'questions[Q9].question', 'owner Q9.list[5]',
                'gen_page.py (T3 Windows intro)', 'owner R0-04.title', 'items[R6-W07].method']
assert sorted(chk_gone) == sorted(GONE24_IN_24 + GONE24_BY_25), chk_gone
''')
r('print("DEV25", chk_gone)\n', '''# check 26: fix25's own code on fix25's output: every change holds
GONE25_IN_25 = []
assert chk_gone == GONE25_IN_25, chk_gone
''')
# ---- KEEP: the fields this round changes leave the kept list (each change is asserted where it is made)
r('''        "items_by_option": json.dumps([{k: (None if ((k == "title" and x_["item"] == "R6-W07")
                                                  or (k == "C" and x_["item"] == "R6-W17")) else v) for k, v in x_.items()}
                                   for x_ in p["windows"]["items_by_option"]]),  # check 24: R6-W07's title (T9);
        # check 25: R6-W17's route C cell (U4)''',
  '''        "items_by_option": json.dumps([{k: (None if ((k == "title" and x_["item"] == "R6-W07")
                                                  or (k == "C" and x_["item"] in ("R6-W17", "R7-03"))) else v)
                                         for k, v in x_.items()}
                                   for x_ in p["windows"]["items_by_option"]]),  # check 24: R6-W07's title (T9);
        # check 25: R6-W17's route C cell (U4); check 26: R7-03's route C cell (V5)''')
r('''        "plain-runs other": json.dumps({k: v for k, v in pr.items() if k not in ("before_check", "plain", "calendar",
                                                                              "windows")},  # check 24: windows (T8)''',
  '''        "plain-runs other": json.dumps({k: v for k, v in pr.items() if k not in ("before_check", "plain", "calendar",
                                                                              "windows", "card_note")},
                                       # check 24: windows (T8); check 26: card_note (V6, new)''')
# ---- the recompute: check 26 changes no cost
r('''# model; R6-W17's one small task was priced before; U4 and U5 change words
''', '''# model; R6-W17's one small task was priced before; U4 and U5 change words. Check 26 likewise: V1-V6 change words, add
# a launcher that reads one log line (check-route.cmd), a time mark and the owner's second paste into the search he
# already runs; no model call, no cost
''')
r('assert changed_runs == {}, changed_runs  # check 25: no run\'s money changes (check 24 set R6 to 7.15)',
  'assert changed_runs == {}, changed_runs  # check 25: no run\'s money changes (check 24 set R6 to 7.15); check 26: none')
r('assert EXPECT_BEFORE == EXPECT24  # check 25: the round starts from check 24\'s figures',
  'assert EXPECT_BEFORE == EXPECT24  # check 25: the round starts from check 24\'s figures; check 26: they still hold')
r('assert regen == [], regen  # check 25: no group, figure or hour changes (check 24 regenerated totals_note)',
  'assert regen == [], regen  # check 25, check 26: no group, figure or hour changes (check 24 regenerated totals_note)')
r('assert money_old == money_new and p["overview"]["money"].endswith(money_new)  # check 25: unchanged, no rewrite',
  'assert money_old == money_new and p["overview"]["money"].endswith(money_new)  # check 25, check 26: unchanged')
r('''log("owner coverage.counts, coverage.by_area", "recomputed by the status rule: unchanged (check 25: the R6-W17, "
    "R7-03, R1-17 and R0-04 owner lines change no row's status)")''',
  '''log("owner coverage.counts, coverage.by_area", "recomputed by the status rule: unchanged (check 26: the R6-W17 and "
    "R7-03 owner lines and the question 9 entry change no row's status)")''')
r('log(tag_ + " totals", "refreshed from plan.v4.json (check 25: the same figures as before); before: "',
  'log(tag_ + " totals", "refreshed from plan.v4.json (check 26: the same figures as before); before: "')
# ---- the verification record: v4_fix25 stays as check 25 wrote it; v4_fix26 is added
r('assert list(p["verification"])[-7:-5] == ["v4_fix18", "v4_fix19"]  # check 23; check 24; check 25: v4_fix20 to v4_fix24 follow',
  'assert list(p["verification"])[-8:-6] == ["v4_fix18", "v4_fix19"]  # check 23-26: v4_fix20 to v4_fix25 follow')
r('assert list(p["verification"])[-7:-4] == ["v4_fix18", "v4_fix19", "v4_fix20"]  # check 25: v4_fix21 to v4_fix24 follow',
  'assert list(p["verification"])[-8:-5] == ["v4_fix18", "v4_fix19", "v4_fix20"]  # check 26: v4_fix21 to v4_fix25 follow')
r('assert list(p["verification"])[-7:-3] == ["v4_fix18", "v4_fix19", "v4_fix20", "v4_fix21"]  # check 25: v4_fix22 to v4_fix24 follow',
  'assert list(p["verification"])[-8:-4] == ["v4_fix18", "v4_fix19", "v4_fix20", "v4_fix21"]  # check 26: v4_fix22 to v4_fix25 follow')
r('assert list(p["verification"])[-7:-2] == ["v4_fix18", "v4_fix19", "v4_fix20", "v4_fix21", "v4_fix22"]  # check 24; check 25',
  'assert list(p["verification"])[-8:-3] == ["v4_fix18", "v4_fix19", "v4_fix20", "v4_fix21", "v4_fix22"]  # check 24-26')
r('assert list(p["verification"])[-7:-1] == ["v4_fix18", "v4_fix19", "v4_fix20", "v4_fix21", "v4_fix22", "v4_fix23"]  # check 25',
  'assert list(p["verification"])[-8:-2] == ["v4_fix18", "v4_fix19", "v4_fix20", "v4_fix21", "v4_fix22", "v4_fix23"]  # check 25, 26')
r('''assert p["verification"]["v4_fix24"] == V_B["v4_fix24"]  # check 25: fix24's record stays as fix24 wrote it
assert list(p["verification"])[-7:] == ["v4_fix18", "v4_fix19", "v4_fix20", "v4_fix21", "v4_fix22", "v4_fix23",
                                        "v4_fix24"]''',
  '''assert p["verification"]["v4_fix24"] == V_B["v4_fix24"]  # check 25: fix24's record stays as fix24 wrote it
assert list(p["verification"])[-8:-1] == ["v4_fix18", "v4_fix19", "v4_fix20", "v4_fix21", "v4_fix22", "v4_fix23",
                                          "v4_fix24"]  # check 26: v4_fix25 follows''')
r('p["verification"]["v4_fix25"] = {\n', 'V25_NOW = {  # check 26: fix25\'s record, rebuilt from the same constants\n')
END25 = '''assert list(p["verification"])[-8:] == ["v4_fix18", "v4_fix19", "v4_fix20", "v4_fix21", "v4_fix22", "v4_fix23",
                                        "v4_fix24", "v4_fix25"]
'''
i0 = s.index('V25_NOW = {')
i1 = s.index(END25, i0)
s = s[:i1] + part("vrec26.py") + s[i1 + len(END25):]
# ---- the earlier rounds' final checks: v4_fix26 is now the last record, so each earlier record sits one place back
r('''assert list(p["verification"].keys())[-10:] == ["v4_fix16", "v4_fix17", "v4_fix18", "v4_fix19", "v4_fix20", "v4_fix21",
                                                "v4_fix22", "v4_fix23", "v4_fix24", "v4_fix25"]  # check 22-25''',
  '''assert list(p["verification"].keys())[-11:] == ["v4_fix16", "v4_fix17", "v4_fix18", "v4_fix19", "v4_fix20", "v4_fix21",
                                                "v4_fix22", "v4_fix23", "v4_fix24", "v4_fix25", "v4_fix26"]  # check 22-26''')
for k_, n_ in ((9, 17), (8, 18), (7, 19), (6, 20), (5, 21), (4, 22), (3, 23), (2, 24)):
    r('assert list(p["verification"])[-%d] == "v4_fix%d" and' % (k_, n_),
      'assert list(p["verification"])[-%d] == "v4_fix%d" and' % (k_ + 1, n_))
r('''assert list(p["verification"])[-1] == "v4_fix25" and list(v25_["decisions"]) == ["U1", "U2", "U3", "U4", "U5"]
assert v25_["applied"] == applied and len(applied) > 40 and v25_["lists"]["earlier self-checks changed"] == \\
    EARLIER_CHANGED25''',
  '''assert v25_ == V_B["v4_fix25"]  # check 26: kept as check 25 wrote it
assert list(p["verification"])[-2] == "v4_fix25" and list(v25_["decisions"]) == ["U1", "U2", "U3", "U4", "U5"]
assert v25_["applied"] == V_B["v4_fix25"]["applied"] and len(v25_["applied"]) > 40 and \\
    v25_["lists"]["earlier self-checks changed"] == EARLIER_CHANGED25  # check 26: fix25's own list''')
r('''# =====================================================================================================================
# write the live files (each in its source file's own format and ending), then reload and compare''',
  part("v26_final.py") + '''# =====================================================================================================================
# write the live files (each in its source file's own format and ending), then reload and compare''')
exec(open(os.path.join(D, "final26_edits.py")).read())
