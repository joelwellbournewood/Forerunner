# dev only: exec'd by edits1.py (same globals: s, r, part) after p_section.py is inserted
# ---- the replayed rounds: what no longer holds, by name (each is explained by a change of check 20, see the record)
r('print("DEVSTART", chk_gone)\nchk_gone.clear()\n', '''# check 21: fix20's start-state checks (fix19's output), run on fix20's output: only R2-05's bar changed (O5 (b))
GONE_START21 = ['fix20 start: NO_80 in I["R2-05"]["bar"]']
assert chk_gone == GONE_START21, chk_gone
chk_gone.clear()
''')
r('print("DEV18", chk_gone)\n', '''# check 21: on fix20's output, besides check 19's replacements, check 20 replaced these check 18 texts (O1, O5 (b))
GONE18_BY_20 = ["fix18 assert: '(R2-04 judges those words)' in I[x_]['bar']",
                "fix18 assert: '(R2-04 judges those words)' in I[x_]['bar']", 'owner R6-W16b.pass',
                "fix18 assert: 'Windows: no new task starts' in ROW80['how']"]
assert [x_ for x_ in chk_gone if x_ in SUPERSEDED_BY_19] == SUPERSEDED_BY_19, chk_gone
assert [x_ for x_ in chk_gone if x_ not in SUPERSEDED_BY_19] == GONE18_BY_20, chk_gone
''')
r('print("DEV19", chk_gone)\nchk_gone.clear()\n', '''# check 21: the check 19 texts that check 20 replaced (O1-O5), each named in v4_fix20.applied (checked below)
GONE19_BY_20 = [
    'pre_step4_fixes[R0-10].status',
    'fix19 assert: {f_["id"]: f_["status"] for f_ in p["pre_step4_fixes"]} == FIX_STATUS19',
    'pre_step4_fixes[R0-10].why', 'owner plain-fixes[R0-10].why', 'fix19 assert: s_ in PF[x_]["why"]', 'owner R0-10.how',
    'items[R0-10].method', 'totals.calendar', 'totals.calendar', 'totals.calendar', 'questions[Q10].question',
    'owner Q10.question', 'totals.hours_note', 'overview.when', 'plan.pre_step4_fixes_note',
    'owner/revise-summary.json pre_step4_fixes[R0-10].why', 'owner/revise-summary.raw.json pre_step4_fixes[R0-10].why',
    'items[R2-04].evidence', 'owner R2-04.how', 'items[R6-W16b].method', 'items[R6-W16b].bar',
    'items[R6-W16b].evidence', 'owner R6-W16b.how', 'items[R2-05].method', 'runs[R2].setup', 'runs[R2].stops[2]',
    'totals.fallback_if_asked.trigger[0]', 'gen_page.py (N3 route)', 'items[R3a-02].method', 'items[R3a-06].method',
    'runs[R3a].setup', 'owner coverage.rows[80%].how']
assert chk_gone == GONE19_BY_20, chk_gone
chk_gone.clear()
''')
r('print("DEV20", chk_gone)\nchk_gone.clear()\n', '''# check 21: fix20's own code on fix20's output: every change holds but one, which O3 rewrote later in the same round
# (O2's 'Before the session-budget part,' became O3's 'Before the session-budget part (check 20), cancel ...')
GONE20_IN_20 = ['items[R2-04].method']
assert chk_gone == GONE20_IN_20, chk_gone
assert R204_SESS_NEW in I["R2-04"]["method"] and R204_ROUTE_ADD + " " + R204_SESS_NEW in I["R2-04"]["method"]
chk_gone.clear()
''')
# ---- the recompute: check 21 changes no cost; the done-hours words
r('''# recompute runs and totals (make_v4 formulas) and the texts that quote them: check 20 changes no cost. O1's cap reset
# (a lowering or a small raise, then a second Start that runs nothing) and O3's cancels make no model call (the wake
# loop, budget-card.ts:636-662 and compose.ts:5564-5590, wakes nothing; a cancel is a state change, server.ts:1953-1954);
# O2, O4 and O5 change words only''', '''# recompute runs and totals (make_v4 formulas) and the texts that quote them: check 21 changes no cost. P3's restart
# (Stop now, Cancel task, a raise of the month's cap, a new task) makes no model call (server.ts:3125-3150,
# :1942-1982, :1794-1822; budget.ts:277-284); P1, P2, P4, P5 and P6 change words only''')
r('assert changed_runs == {}, changed_runs  # check 20: no run\'s money changes',
  'assert changed_runs == {}, changed_runs  # check 21: no run\'s money changes')
r('''assert t["hours_note"] == HOURS_NOTE0.replace("(R0-10 2, R0-15 4, R0-16 6, R0-17 2.5; " + DONE_PHRASE + ")",
                                              "(R0-10 2, R0-15 4, R0-16 6, R0-17 2.5; " + DONE_PHRASE20 + ")")  # O4
assert HOURS_NOTE0.count(DONE_PHRASE) == 1 and t["hours_note"].count(DONE_PHRASE20) == 1''',
  '''assert t["hours_note"] == HOURS_NOTE0.replace("(R0-10 2, R0-15 4, R0-16 6, R0-17 2.5; " + DONE_PHRASE20 + ")",
                                              "(R0-10 2, R0-15 4, R0-16 6, R0-17 2.5; " + DONE_PHRASE21 + ")")  # P5
assert HOURS_NOTE0.count(DONE_PHRASE20) == 1 and t["hours_note"].count(DONE_PHRASE21) == 1
assert DONE_PHRASE20 not in t["hours_note"] and DONE_PHRASE not in t["hours_note"]''')
r('''EXPECT20 = {"planned": 44.06, "conditional": 1.55, "optional": 3.35, "optional_conditional": 0.0, "retry": 5.0,
            "ppr": 65.61, "margin": 7.39, "outer": 29.19}
assert got == EXPECT20 == EXPECT_BEFORE,''', '''EXPECT21 = {"planned": 44.06, "conditional": 1.55, "optional": 3.35, "optional_conditional": 0.0, "retry": 5.0,
            "ppr": 65.61, "margin": 7.39, "outer": 29.19}
assert got == EXPECT21 == EXPECT_BEFORE,''')
r('assert money_old == money_new and p["overview"]["money"].endswith(money_new)  # check 20: unchanged, no rewrite',
  'assert money_old == money_new and p["overview"]["money"].endswith(money_new)  # check 21: unchanged, no rewrite')
r('''log("owner coverage.counts, coverage.by_area", "recomputed by the status rule: unchanged (only the 80% row's how "
    "changes)")''', '''log("owner coverage.counts, coverage.by_area", "recomputed by the status rule: unchanged (only the 80% row's and "
    "the install row's how change)")''')
r('''log(tag_ + " totals", "refreshed from plan.v4.json (check 20: the same figures as before); before: "''',
  '''log(tag_ + " totals", "refreshed from plan.v4.json (check 21: the same figures as before); before: "''')
# ---- the verification record: v4_fix20 stays as check 20 wrote it; v4_fix21 is added
i0 = s.index('p["verification"]["v4_fix20"] = {\n')
i1 = s.index('assert list(p["verification"])[-3:] == ["v4_fix18", "v4_fix19", "v4_fix20"]\n', i0)
i1e = i1 + len('assert list(p["verification"])[-3:] == ["v4_fix18", "v4_fix19", "v4_fix20"]\n')
s = s[:i0] + part("v_section.py") + s[i1e:]
r('''assert LISTS19 == V_B["v4_fix19"]["lists"], "check 19's lists no longer hold"
assert list(p["verification"])[-2:] == ["v4_fix18", "v4_fix19"]''', '''assert LISTS19 == V_B["v4_fix19"]["lists"], "check 19's lists no longer hold"
assert list(p["verification"])[-3:-1] == ["v4_fix18", "v4_fix19"]  # check 21: v4_fix20 follows (fix20's output)''')
r('''        assert re.search(r"(answered yes on |Yes \\(|message of |done on |installed here on Linux on )21 Dec",''',
  '''        assert re.search(r"(answered yes on |Yes \\(|message of |done on |installed here on Linux on "
                         r"|fast-forwarded locally on )21 Dec",  # check 21: R0-10's main checkout''')
r('assert list(p["verification"].keys())[-5:] == ["v4_fix16", "v4_fix17", "v4_fix18", "v4_fix19", "v4_fix20"]',
  'assert list(p["verification"].keys())[-6:] == ["v4_fix16", "v4_fix17", "v4_fix18", "v4_fix19", "v4_fix20", "v4_fix21"]')
r('assert list(p["verification"])[-4] == "v4_fix17" and', 'assert list(p["verification"])[-5] == "v4_fix17" and')
r('assert list(p["verification"])[-3] == "v4_fix18" and list(v18_["decisions"])',
  'assert list(p["verification"])[-4] == "v4_fix18" and list(v18_["decisions"])')
r('assert list(p["verification"])[-2] == "v4_fix19" and list(v19_["decisions"])',
  'assert list(p["verification"])[-3] == "v4_fix19" and list(v19_["decisions"])')
r('''# check 20: the record of this round
v20_ = p["verification"]["v4_fix20"]
assert list(p["verification"])[-1] == "v4_fix20" and''', '''# check 20: its record (check 21: kept as check 20 wrote it)
v20_ = p["verification"]["v4_fix20"]
assert v20_ == V_B["v4_fix20"]
assert list(p["verification"])[-2] == "v4_fix20" and''')
r('assert I["R0-01"]["method"].startswith(R001_STATUS20) and WORK20 in I["R0-01"]["method"]',
  'assert I["R0-01"]["method"].startswith(R001_STATUS21) and WORK20 in I["R0-01"]["method"]  # check 21: P2')
r('assert R017_STEP4_NEW in I["R0-17"]["method"] and R017_FAIL_NEW in I["R0-17"]["method"]',
  'assert R017_STEP4_21 in I["R0-17"]["method"] and R017_FAIL_NEW in I["R0-17"]["method"]  # check 21: P4')
r('assert DONE_PHRASE20 in t["hours_note"] and DONE_PHRASE20 in Q["Q10"]["question"] and DONE_PHRASE20 in PQ["Q10"]["question"]',
  'assert DONE_PHRASE21 in t["hours_note"] and DONE_PHRASE21 in Q["Q10"]["question"] and DONE_PHRASE21 in PQ["Q10"]["question"]')
r('''assert R204_JUDGE19 not in LIVE20 and LIVE20.count(R204_JUDGE20) == 3
assert OWN20.count("the month's words show only on your PC, unless money runs short") == 1''',
  '''assert R204_JUDGE19 not in LIVE20 and LIVE20.count(R204_JUDGE20) == 1  # check 21: R6-W16b only (P4: R2-05, R2-06)
assert LIVE20.count(R2X_80_NEW21) == 2 and R2X_80_NEW21 in I["R2-05"]["bar"] and R2X_80_NEW21 in I["R2-06"]["bar"]
assert OWN20.count("the month's words show only on your PC, and not at all if money runs short") == 1  # check 21: P5''')
i_w = s.index('''# =====================================================================================================================
# write the live files''')
s = s[:i_w] + part("s_section.py") + "\n\n" + s[i_w:]
r('''    assert NO_80.count(R204_JUDGE19) == 1 and NO_80.replace(R204_JUDGE19, R204_JUDGE20) in I[x]["bar"], x  # O5 (b)''',
  '''    assert NO_80.count(R204_JUDGE19) == 1 and NO_80.replace(R204_JUDGE19, R204_JUDGE20).replace(
        R2X_80_OLD21, R2X_80_NEW21) in I[x]["bar"], x  # O5 (b); check 21, P4''')
r('''    assert "record 'no task waiting, no 80% words' " + R204_JUDGE20 in I[x]["bar"], x  # check 20, O5 (b)''',
  '''    assert R2X_80_NEW21 in I[x]["bar"], x  # check 20, O5 (b); check 21, P4''')
r('''assert ROW80["how"] == ROW80_HOW20 and words(ROW80["how"]) <= 30  # check 20, O5 (b)
assert "the month's words show only on your PC, unless money runs short" in ROW80["how"]''',
  '''assert ROW80["how"] == ROW80_HOW21 and words(ROW80["how"]) <= 30  # check 20, O5 (b); check 21, P5
assert "the month's words show only on your PC, and not at all if money runs short" in ROW80["how"]''')
r('''assert I["R0-10"]["method"].startswith(R010_STATUS20) and I["R3a-02"]["method"].startswith(R3A_GATE20)  # check 20, O4''',
  '''assert I["R0-10"]["method"].startswith(R010_STATUS21) and I["R3a-02"]["method"].startswith(R3A_GATE20)  # check 21, P1''')
r('''assert (L["R2-04"]["how"], L["R2-04"]["pass"]) == (R204_HOW20, R204_PASS) and words(R204_HOW20) <= 35 and words(R204_PASS) <= 35
assert "one more Start runs nothing and shows the 80% words" in R204_PASS''',
  '''assert (L["R2-04"]["how"], L["R2-04"]["pass"]) == (R204_HOW20, R204_PASS21) and words(R204_HOW20) <= 35 and \\
    words(R204_PASS21) <= 35  # check 21, P5
assert "if the spending allows it (at least CHF 0.04), another Start runs nothing, showing the 80% words" in R204_PASS21''')
r('''assert ROW80["how"] == ROW80_HOW20 and ROW80["items"] == ["R0-16", "R2-04", "R6-W16b"]''',
  '''assert ROW80["how"] == ROW80_HOW21 and ROW80["items"] == ["R0-16", "R2-04", "R6-W16b"]''')
r('''assert "14.5 hours of fixes, " + DONE_PHRASE20 + ", plus" in PQ["Q10"]["question"]  # check 20, O4
assert "14.5 h of fixes, " + DONE_PHRASE20 + ": " in Q["Q10"]["question"] and "{fix_done_txt}" in page_src''',
  '''assert "14.5 hours of fixes, " + DONE_PHRASE21 + ", plus" in PQ["Q10"]["question"]  # check 21, P5
assert "14.5 h of fixes, " + DONE_PHRASE21 + ": " in Q["Q10"]["question"] and "{fix_done_txt}" in page_src''')
r('''for x in ("R2-05", "R2-06", "R6-W16b"):
    assert R204_JUDGE20 in I[x]["bar"] and R204_JUDGE19 not in I[x]["bar"], x  # check 20, O5 (b)''',
  '''for x in ("R2-05", "R2-06", "R6-W16b"):
    assert (R204_JUDGE20 if x == "R6-W16b" else R2X_80_NEW21) in I[x]["bar"] and R204_JUDGE19 not in I[x]["bar"], x
    # check 20, O5 (b); check 21, P4: R2-05 and R2-06 say 'the month's form is judged in R6-W16b' ''')
j0 = s.index('#!/usr/bin/env python3\n"""Check 20 fix round:')
j1 = s.index('python3 -I check20/page_selfcheck.py <page.html>\n"""\n') + len('python3 -I check20/page_selfcheck.py <page.html>\n"""\n')
assert j0 == 0
s = part("doc21.txt") + s[j1:]
r("# @@O_END@@\n", "# ---- end of fix20's code (check-only on fix20's output) ----\n")
r("# @@P_START@@\n", "")
r("# @@P_END@@\n", "# ---- end of check 21's P1-P6 ----\n")
r("""    # check 20, O5 (b); check 21, P4: R2-05 and R2-06 say 'the month's form is judged in R6-W16b' \n""",
  """    # check 20, O5 (b); check 21, P4: R2-05 and R2-06 say 'the month's form is judged in R6-W16b'\n""")
