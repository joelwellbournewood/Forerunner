# dev only: exec'd by edits25_1.py (same globals: s, r, part) after u_section.py is inserted
# ---- the replayed rounds on fix24's output: what no longer holds, by name (each is a change of check 24, see below)
r('print("DEVSTART", chk_gone)\n', '''# check 25: fix20's start-state checks, run on fix24's output: the same two as on fix22's and fix23's output
GONE_START24 = list(GONE_START23)
assert chk_gone == GONE_START24, chk_gone
''')
r('print("DEV18", chk_gone)\n', '''# check 25: on fix24's output, check 24 replaced the page's Windows never-cut line (T8)
GONE18_BY_24 = ['gen_page.py (M7 win_nc_line)']
assert sorted(chk_gone) == sorted(SUPERSEDED_BY_19 + GONE18_BY_20 + GONE18_BY_21 + GONE18_BY_22 + GONE18_BY_23
                                  + GONE18_BY_24), chk_gone
''')
r('print("DEV19", chk_gone)\n', '''# check 25: check 24 replaced no further check 19 text
GONE19_BY_24 = []
assert sorted(chk_gone) == sorted(GONE19_BY_20 + GONE19_BY_21 + GONE19_BY_22 + GONE19_BY_23 + GONE19_BY_24), chk_gone
''')
r('print("DEV20", chk_gone)\n', '''# check 25: check 24 replaced no further check 20 text
GONE20_BY_24 = []
assert sorted(chk_gone) == sorted(GONE20_IN_20 + GONE20_BY_21 + GONE20_BY_22 + GONE20_BY_23 + GONE20_BY_24), chk_gone
''')
r('print("DEV21", chk_gone)\n', '''# check 25: fix21's code on fix24's output: plus R0-03's and R0-11's owner how and R0-17's bar (T9)
GONE21_BY_24 = ['owner R0-03.how', 'owner R0-11.how', 'items[R0-17].bar']
assert sorted(chk_gone) == sorted(GONE21_IN_21 + GONE21_BY_22 + GONE21_BY_23 + GONE21_BY_24), chk_gone
''')
r('print("DEV22", chk_gone)\n', '''# check 25: fix22's code on fix24's output: plus R6-W16b's and R0-17's owner pass (T9)
GONE22_BY_24 = ['owner R6-W16b.pass', 'owner R0-17.pass']
assert sorted(chk_gone) == sorted(GONE22_IN_22 + GONE22_BY_23 + GONE22_BY_24), chk_gone
''')
r('print("DEV23", chk_gone)\n', '''# check 25: fix23's code on fix24's output: the texts check 24 replaced (T1-T3: R6-W17, R6-W20, R6's setup, R7-03,
# questions 4 and 9; T4: R3b-08; T5: R6-19's unsure; T8: R6-W07; T9: R0-04's owner lines and R5c-23's citation)
GONE23_BY_24 = ['owner R0-04.how', 'owner R0-04.pass', 'questions[Q9].question', 'fix23 insert: owner Q9.list[5]',
                'items[R6-W17].method', 'items[R6-W17].evidence', 'fix23 suffix: runs[R6].setup',
                'items[R6-W20].method', 'items[R6-W20].method', 'items[R6-W20].evidence', 'items[R7-03].method',
                'items[R7-03].bar', 'questions[Q4].why', 'owner Q4.why', 'items[R5c-23].method',
                'items[R6-W07].method', 'items[R3b-08].method', 'items[R3b-08].conditional', 'items[R6-19].unsure']
assert sorted(chk_gone) == sorted(GONE23_IN_23 + GONE23_BY_24), chk_gone
''')
r('print("DEV24", chk_gone)\n', '''# check 25: fix24's own code on fix24's output: every change holds
GONE24_IN_24 = []
assert chk_gone == GONE24_IN_24, chk_gone
''')
# ---- KEEP: the fields this round changes leave the kept list (each change is asserted where it is made)
r('''"revise changes other": json.dumps([c for k, c in enumerate(rev["changes"]) if k not in (4, 9)]),  # check 24: 9 (T4)''',
  '''"revise changes other": json.dumps([c for k, c in enumerate(rev["changes"]) if k not in (4, 9, 13, 23)]),  # check 24: 9 (T4); check 25: 13, 23 (U4)''')
r('''                                        [x_ for j_, x_ in enumerate(v) if j_ not in (2, 4)] if (k == "stops" and r_["id"] == "R6")''',
  '''                                        [x_ for j_, x_ in enumerate(v) if j_ not in (2, 4, 5)] if (k == "stops" and r_["id"] == "R6")''')
r('''        # check 24: R6's stop 2 (T8) and its money (T5)
''', '''        # check 24: R6's stop 2 (T8) and its money (T5); check 25: R6's new stop 5 (U1 c)
''')
r('''        "items_by_option": json.dumps([{k: (None if (k == "title" and x_["item"] == "R6-W07") else v) for k, v in x_.items()}
                                   for x_ in p["windows"]["items_by_option"]]),  # check 24: R6-W07's title (T9)''',
  '''        "items_by_option": json.dumps([{k: (None if ((k == "title" and x_["item"] == "R6-W07")
                                                  or (k == "C" and x_["item"] == "R6-W17")) else v) for k, v in x_.items()}
                                   for x_ in p["windows"]["items_by_option"]]),  # check 24: R6-W07's title (T9);
        # check 25: R6-W17's route C cell (U4)''')
# ---- the recompute: check 25 changes no cost
r('''# recompute runs and totals (make_v4 formulas) and the texts that quote them. Check 24: T4 moves R3b-08's USD 0.35
# from conditional to planned (no new call); T5 adds one first run (about USD 0.12, a one-line coder task with a Light
# review, priced as R3b-08's per project) to R6-19 and to R6-W09, the only model calls this round adds; T1, T2 and T6
# add records and scans (Test-Path, Get-ChildItem, Get-FileHash, findstr /m: no model); T3, T7, T8, T9 change words''',
  '''# recompute runs and totals (make_v4 formulas) and the texts that quote them. Check 25 changes no cost and adds no
# model call: U1's switch-back (a Settings choice, cmdkey, a restart, screen read-backs, one daemon log line), U2's end
# record (Get-ChildItem, Get-FileHash) and U3's pattern file and owner-run search (findstr, Select-String) call no
# model; R6-W17's one small task was priced before; U4 and U5 change words''')
r('assert changed_runs == {"R6": ((6.91, 0.5, 6.91, 10.0), (7.15, 0.5, 7.15, 10.0))}, changed_runs  # check 24, T5',
  'assert changed_runs == {}, changed_runs  # check 25: no run\'s money changes (check 24 set R6 to 7.15)')
r('''assert EXPECT_BEFORE == EXPECT22 and round(EXPECT22["planned"] + 0.35 + 2 * 0.12, 2) == EXPECT24["planned"]
assert round(EXPECT22["conditional"] - 0.35, 2) == EXPECT24["conditional"]
assert got == EXPECT24, ("the recomputed totals differ from the expected figures: stop and report", got)''',
  '''assert round(EXPECT22["planned"] + 0.35 + 2 * 0.12, 2) == EXPECT24["planned"]  # check 24's step, kept
assert round(EXPECT22["conditional"] - 0.35, 2) == EXPECT24["conditional"]
assert EXPECT_BEFORE == EXPECT24  # check 25: the round starts from check 24's figures
assert got == EXPECT24, ("the recomputed totals differ from the expected figures: stop and report", got)  # unchanged''')
r('''assert regen == ["totals_note"], regen  # check 24, T4: the needed group and the never-cut conditional ones lose R3b-08''',
  '''assert regen == [], regen  # check 25: no group, figure or hour changes (check 24 regenerated totals_note)''')
r('''assert money_old != money_new and p["overview"]["money"].endswith(money_old)  # check 24: T4 and T5 change the figures
rep(p["overview"], "money", money_old, money_new, "overview")''',
  '''assert money_old == money_new and p["overview"]["money"].endswith(money_new)  # check 25: unchanged, no rewrite''')
r("""log("owner coverage.counts, coverage.by_area", "recomputed by the status rule: unchanged (check 24: R3b-08 planned, "
    "R6-19's and R6-W09's costs and the R0-04, R0-03, R0-11, R0-17, R6-W07 and R6-W16b owner lines change no row's "
    "status)")""",
  """log("owner coverage.counts, coverage.by_area", "recomputed by the status rule: unchanged (check 25: the R6-W17, "
    "R7-03, R1-17 and R0-04 owner lines change no row's status)")""")
r('log(tag_ + " totals", "refreshed from plan.v4.json (check 24: planned 44.65, conditional 1.20, R6 7.15); before: "',
  'log(tag_ + " totals", "refreshed from plan.v4.json (check 25: the same figures as before); before: "')
# ---- the verification record: v4_fix24 stays as check 24 wrote it; v4_fix25 is added
r('assert list(p["verification"])[-6:-4] == ["v4_fix18", "v4_fix19"]  # check 23; check 24: v4_fix20 to v4_fix23 follow',
  'assert list(p["verification"])[-7:-5] == ["v4_fix18", "v4_fix19"]  # check 23; check 24; check 25: v4_fix20 to v4_fix24 follow')
r('assert list(p["verification"])[-6:-3] == ["v4_fix18", "v4_fix19", "v4_fix20"]  # check 24: v4_fix21 to v4_fix23 follow',
  'assert list(p["verification"])[-7:-4] == ["v4_fix18", "v4_fix19", "v4_fix20"]  # check 25: v4_fix21 to v4_fix24 follow')
r('assert list(p["verification"])[-6:-2] == ["v4_fix18", "v4_fix19", "v4_fix20", "v4_fix21"]  # check 24: v4_fix22, v4_fix23 follow',
  'assert list(p["verification"])[-7:-3] == ["v4_fix18", "v4_fix19", "v4_fix20", "v4_fix21"]  # check 25: v4_fix22 to v4_fix24 follow')
r('assert list(p["verification"])[-6:-1] == ["v4_fix18", "v4_fix19", "v4_fix20", "v4_fix21", "v4_fix22"]  # check 24',
  'assert list(p["verification"])[-7:-2] == ["v4_fix18", "v4_fix19", "v4_fix20", "v4_fix21", "v4_fix22"]  # check 24; check 25')
r('''assert p["verification"]["v4_fix23"] == V_B["v4_fix23"]  # check 24: fix23's record stays as fix23 wrote it
assert list(p["verification"])[-6:] == ["v4_fix18", "v4_fix19", "v4_fix20", "v4_fix21", "v4_fix22", "v4_fix23"]''',
  '''assert p["verification"]["v4_fix23"] == V_B["v4_fix23"]  # check 24: fix23's record stays as fix23 wrote it
assert list(p["verification"])[-7:-1] == ["v4_fix18", "v4_fix19", "v4_fix20", "v4_fix21", "v4_fix22", "v4_fix23"]  # check 25''')
r('p["verification"]["v4_fix24"] = {\n', 'V24_NOW = {  # check 25: fix24\'s record, rebuilt from the same constants\n')
END24 = '''assert list(p["verification"])[-7:] == ["v4_fix18", "v4_fix19", "v4_fix20", "v4_fix21", "v4_fix22", "v4_fix23",
                                        "v4_fix24"]
'''
i0 = s.index('V24_NOW = {')
i1 = s.index(END24, i0)
s = s[:i1] + part("v_section25.py") + s[i1 + len(END24):]
# ---- the earlier rounds' final checks: v4_fix25 is now the last record, so each earlier record sits one place back
r('''assert list(p["verification"].keys())[-9:] == ["v4_fix16", "v4_fix17", "v4_fix18", "v4_fix19", "v4_fix20", "v4_fix21",
                                               "v4_fix22", "v4_fix23", "v4_fix24"]  # check 22; check 23; check 24''',
  '''assert list(p["verification"].keys())[-10:] == ["v4_fix16", "v4_fix17", "v4_fix18", "v4_fix19", "v4_fix20", "v4_fix21",
                                                "v4_fix22", "v4_fix23", "v4_fix24", "v4_fix25"]  # check 22-25''')
for k_, n_ in ((8, 17), (7, 18), (6, 19), (5, 20), (4, 21), (3, 22), (2, 23)):
    r('assert list(p["verification"])[-%d] == "v4_fix%d" and' % (k_, n_),
      'assert list(p["verification"])[-%d] == "v4_fix%d" and' % (k_ + 1, n_))
r('''assert list(p["verification"])[-1] == "v4_fix24" and list(v24_["decisions"]) == ["T%d" % k for k in range(1, 10)]''',
  '''assert v24_ == V_B["v4_fix24"]  # check 25: kept as check 24 wrote it
assert list(p["verification"])[-2] == "v4_fix24" and list(v24_["decisions"]) == ["T%d" % k for k in range(1, 10)]''')
r('''assert v24_["totals"].startswith("planned 44.65 (44.06 + 0.35 + 2 x 0.12), conditional 1.20") and \\
    v24_["applied"] == applied and len(applied) > 60
assert v24_["lists"]["drafts"] == 54 and v24_["lists"]["earlier self-checks changed"] == EARLIER_CHANGED24
''', '''assert v24_["totals"].startswith("planned 44.65 (44.06 + 0.35 + 2 x 0.12), conditional 1.20") and \\
    v24_["applied"] == V_B["v4_fix24"]["applied"] and len(v24_["applied"]) > 60  # check 25: fix24's own list
assert v24_["lists"]["drafts"] == 54 and v24_["lists"]["earlier self-checks changed"] == EARLIER_CHANGED24
''' + part("u25_final.py"))
exec(open(os.path.join(D, "final25_edits.py")).read())
