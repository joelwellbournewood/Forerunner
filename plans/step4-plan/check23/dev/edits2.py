# dev only: exec'd by edits1.py (same globals: s, r, part) after s_section.py is inserted
# ---- the replayed rounds on fix22's output: what no longer holds, by name (each is a change of check 22, see below)
r('print("DEVSTART", chk_gone)\n', '''# check 23: fix20's start-state checks, run on fix22's output: check 21's one, plus the one check 22 changed (Q4:
# R2-05's raise sentence gained the one rule)
GONE_START22 = GONE_START21 + ['fix20 start: YES_FIRST in FB["if_yes"]["rule"] and R205_HAND_NEW in m205_["method"] and R205_RAISE_NEW ']
assert chk_gone == GONE_START22, chk_gone
''')
r('print("DEV18", chk_gone)\n', '''# check 23: on fix22's output, besides the replacements of checks 19 to 21, check 22 replaced these check 18 texts
# (Q4: R6's stop on a refused raise, the Windows fact and the page's money rule)
GONE18_BY_22 = ['runs[R6].stops[4]', "fix18 assert: len(p['windows']['facts']) == 8 and p['windows']['facts'][7] == FACT7",
                'gen_page.py (M5 M6 win_line)']
assert sorted(chk_gone) == sorted(SUPERSEDED_BY_19 + GONE18_BY_20 + GONE18_BY_21 + GONE18_BY_22), chk_gone
''')
r('print("DEV19", chk_gone)\n', '''# check 23: the check 19 texts that check 22 replaced (Q8: the R3a bases name the commit; Q1: R3a's set-up)
GONE19_BY_22 = ['items[R3a-02].cost_basis', 'items[R3a-03].cost_basis', 'items[R3a-03].method', 'items[R3a-06].cost_basis',
                'runs[R3a].setup']
assert sorted(chk_gone) == sorted(GONE19_BY_20 + GONE19_BY_21 + GONE19_BY_22), chk_gone
''')
r('print("DEV20", chk_gone)\n', '''# check 23: fix20's code on fix22's output: check 21's list plus the texts check 22 replaced (Q3, Q4: R6-W16b; Q8: R0-10)
GONE20_BY_22 = ['items[R6-W16b].method', 'items[R6-W16b].bar', 'items[R6-W16b].bar', 'fix20 assert: NO_80_W16B20 in W16B["bar"]',
                'owner R6-W16b.how', 'owner R6-W16b.pass', 'pre_step4_fixes[R0-10].why']
assert sorted(chk_gone) == sorted(GONE20_IN_20 + GONE20_BY_21 + GONE20_BY_22), chk_gone
''')
r('print("DEV21", chk_gone)\n', '''# check 23: fix21's code on fix22's output: the texts check 22 replaced (Q1: R3a-01 and R3a's set-up; Q3, Q4: R6-W16b;
# Q8: R0-17's pass and R0-10's branch words)
GONE21_BY_22 = ['items[R3a-01].method', 'fix21 assert: I["R3a-01"]["method"].startswith(R3A01_START21)', 'runs[R3a].setup',
                'items[R6-W16b].method', 'items[R6-W16b].bar', 'fix21 assert: W16B["bar"].endswith(W16B_BAR_ADD21)',
                'fix21 assert: W16B["method"].index(W16B_RESTART21) < W16B["method"].index(W16B_EXTRA20)',
                'owner R0-17.pass', 'fix21 assert: "(branch fix/s4-live8)" in FIX010["why"]']
assert sorted(chk_gone) == sorted(GONE21_IN_21 + GONE21_BY_22), chk_gone
''')
r('print("DEV22", chk_gone)\n', '''# check 23: fix22's own code on fix22's output: every change holds
GONE22_IN_22 = []
assert chk_gone == GONE22_IN_22, chk_gone
''')
# ---- the recompute: check 23 changes no cost; S4-75 loses R0-09 (S8), so its derived fields change
r('''# recompute runs and totals (make_v4 formulas) and the texts that quote them: check 22 changes no cost. Q2's and
# Q3's restarts (Stop now, Cancel task, a raise of the month's cap, a new task) make no model call (server.ts:3125-3150,
# :1942-1982, :1794-1822; budget.ts:277-284); Q4's one rule and Q7's rehearsal rules change words only (a refused
# raise and a cancel are state changes; the rehearsal is on the free stand-in); Q1, Q5, Q6 and Q8 change words only''',
  '''# recompute runs and totals (make_v4 formulas) and the texts that quote them: check 23 changes no cost and adds no
# model call. S5's restart (Stop now, Cancel task, a raise of the month's cap, a new task) makes none (server.ts:3125-3150,
# :1942-1982, :1794-1822; budget.ts:277-284); S2-S4 and S7(a) add records (hashes, listings, scans, times) that call no
# model; S7(b)'s first runs are R3b-08's, priced before; S1, S6 and S8 change words only''')
r('assert changed_runs == {}, changed_runs  # check 22: no run\'s money changes',
  'assert changed_runs == {}, changed_runs  # check 23: no run\'s money changes')
r('''assert feat_changes == [], feat_changes  # no status, rank, condition or never-cut flag changed this round''',
  '''assert feat_changes == [("S4-75", ("mixed", None, False, "firm", "planned (not never-cut)"),
                         ("firm", None, False, "firm", "planned (not never-cut)"))], feat_changes  # check 23, S8: R0-09 left S4-75''')
# ---- the verification record: v4_fix22 stays as check 22 wrote it; v4_fix23 is added
r('assert list(p["verification"])[-4:-2] == ["v4_fix18", "v4_fix19"]  # check 22: v4_fix20 and v4_fix21 follow',
  'assert list(p["verification"])[-5:-3] == ["v4_fix18", "v4_fix19"]  # check 23: v4_fix20 to v4_fix22 follow')
r('assert list(p["verification"])[-4:-1] == ["v4_fix18", "v4_fix19", "v4_fix20"]  # check 22: v4_fix21 follows',
  'assert list(p["verification"])[-5:-2] == ["v4_fix18", "v4_fix19", "v4_fix20"]  # check 23: v4_fix21 and v4_fix22 follow')
r('''assert p["verification"]["v4_fix21"] == V_B["v4_fix21"]  # check 22: fix21's record stays as fix21 wrote it
assert list(p["verification"])[-4:] == ["v4_fix18", "v4_fix19", "v4_fix20", "v4_fix21"]''',
  '''assert p["verification"]["v4_fix21"] == V_B["v4_fix21"]  # check 22: fix21's record stays as fix21 wrote it
assert list(p["verification"])[-5:-1] == ["v4_fix18", "v4_fix19", "v4_fix20", "v4_fix21"]  # check 23: v4_fix22 follows''')
r('''    "drafts": len(p["draft_items"]),
    "replayed checks that no longer hold": {"fix20 start": GONE_START21, "fix18": GONE18_BY_21,''',
  '''    "drafts": 55,  # check 23: as check 22 counted them (R0-04 is now done too)
    "replayed checks that no longer hold": {"fix20 start": GONE_START21, "fix18": GONE18_BY_21,''')
r('''assert LISTS22["drafts"] == 55 and "R0-13" not in p["draft_items"]
p["verification"]["v4_fix22"] = {
''', '''assert LISTS22["drafts"] == 55 and "R0-13" not in p["draft_items"]
V22_NOW = {  # check 23: fix22's record, rebuilt from the same constants
''')
END22 = 'assert list(p["verification"])[-5:] == ["v4_fix18", "v4_fix19", "v4_fix20", "v4_fix21", "v4_fix22"]\n'
i0 = s.index('V22_NOW = {')
i1 = s.index(END22, i0)
s = s[:i1] + part("v_section.py") + s[i1 + len(END22):]
# ---- the earlier rounds' final checks: v4_fix23 is now the last record, so each earlier record sits one place back
r('''assert list(p["verification"].keys())[-7:] == ["v4_fix16", "v4_fix17", "v4_fix18", "v4_fix19", "v4_fix20", "v4_fix21",
                                               "v4_fix22"]  # check 22''',
  '''assert list(p["verification"].keys())[-8:] == ["v4_fix16", "v4_fix17", "v4_fix18", "v4_fix19", "v4_fix20", "v4_fix21",
                                               "v4_fix22", "v4_fix23"]  # check 22; check 23''')
r('assert list(p["verification"])[-6] == "v4_fix17" and', 'assert list(p["verification"])[-7] == "v4_fix17" and')
r('assert list(p["verification"])[-5] == "v4_fix18" and', 'assert list(p["verification"])[-6] == "v4_fix18" and')
r('assert list(p["verification"])[-4] == "v4_fix19" and', 'assert list(p["verification"])[-5] == "v4_fix19" and')
r('assert list(p["verification"])[-3] == "v4_fix20" and', 'assert list(p["verification"])[-4] == "v4_fix20" and')
r('assert list(p["verification"])[-2] == "v4_fix21" and', 'assert list(p["verification"])[-3] == "v4_fix21" and')
r('assert list(p["verification"])[-1] == "v4_fix22" and', '''assert v22_ == V_B["v4_fix22"]  # check 23: kept as check 22 wrote it
assert list(p["verification"])[-2] == "v4_fix22" and''')
# ---- the earlier rounds' final checks that this round's changes touch (each adaptation marked 'check 23')
r('assert "Anthropic key" not in LIVE_JSON and "own safe" not in LIVE_JSON and "Claude key" not in LIVE_JSON\n',
  '''NOKEY_JSON23 = json.dumps(NOKEY_QUOTE23, ensure_ascii=False)[1:-1]
assert LIVE_JSON.count(NOKEY_JSON23) == 1  # check 23, S8: R0-09 quotes the no-key answer word for word, once
LIVE_JSON_Q23 = LIVE_JSON.replace(NOKEY_JSON23, "")
assert "Anthropic key" not in LIVE_JSON and "own safe" not in LIVE_JSON and "Claude key" not in LIVE_JSON_Q23
''')
# KEEP: the fields this round changes leave the kept list (each change is asserted where it is made)
r('''"other runs": json.dumps([{k: (None if (k == "setup" and r_["id"] in ("R3b", "R4", "R5c")) else''',
  '''"other runs": json.dumps([{k: (None if (k == "setup" and r_["id"] in ("R3b", "R4", "R5c", "R6")) else''')
r('''for r_ in p["runs"] if r_["id"] not in ("R0", "R1", "R2", "R3a")]),  # check 22''',
  '''for r_ in p["runs"] if r_["id"] not in ("R0", "R1", "R2", "R3a")]),  # check 22; check 23: R6's setup (S2)''')
r('''"plain-questions other": json.dumps([q_ for q_ in pq if q_["id"] not in ("Q1", "Q4", "Q9", "Q10", "Q13")],''',
  '''"plain-questions other": json.dumps([q_ for q_ in pq if q_["id"] not in ("Q1", "Q4", "Q9", "Q10", "Q12", "Q13")],''')
r('''"questions other": json.dumps([q_ for q_ in p["questions"] if q_["id"] not in ("Q1", "Q9", "Q10")]),''',
  '''"questions other": json.dumps([q_ for q_ in p["questions"] if q_["id"] not in ("Q1", "Q2", "Q4", "Q9", "Q10")]),
        # check 23: Q2's default (S7 b), Q4's why (S2) and owner Q12 (S8) change''')
r('''                                                + " 3. Run the final secret scan", 1)  # check 17, L1; check 22, Q7''',
  '''                                                + " 3. Run the final secret scan", 1).replace(
    "5) Undo every PC change in the R6-W20 list (each with its undo).", "5) Undo every PC change in the R6-W20 list (each "
    "with its undo)." + R703_PC_ADD23, 1)  # check 17, L1; check 22, Q7; check 23, S2 (step 5b)''')
r('assert "R5c-11" in p["draft_items"] and len(p["draft_items"]) == 55  # check 22: R0-13 is done (firm)',
  'assert "R5c-11" in p["draft_items"] and len(p["draft_items"]) == 54  # check 22: R0-13 is done (firm); check 23: R0-04 too')
r('assert all(i_["status"] in ("firm", "draft") for i_ in p["items"]) and len(p["draft_items"]) == 55  # check 22',
  'assert all(i_["status"] in ("firm", "draft") for i_ in p["items"]) and len(p["draft_items"]) == 54  # check 22; check 23')
# S8 page[5]: R6-W16b's How line is the lead's (one meaning of 'start again' on the page)
r('''assert L["R6-W16b"]["how"] == W16B_HOW22 and L["R6-W16b"]["how"].startswith("First paid Windows check: new project") and words(L["R6-W16b"]["how"]) <= 35''',
  '''assert L["R6-W16b"]["how"] == W16B_HOW23 and L["R6-W16b"]["how"].startswith("Cap CHF 0.30: ") and words(L["R6-W16b"]["how"]) <= 35  # check 23, S8''')
r('''assert (L["R6-W16b"]["how"], L["R6-W16b"]["pass"]) == (W16B_HOW22, W16B_PASS22)  # check 22
assert words(W16B_HOW22) <= 35 and words(W16B_PASS22) <= 35
assert "reset the cap" in W16B_HOW22 and "raise to CHF 12" in W16B_HOW22 and "the 80% words" in W16B_PASS22
assert "Start again only at 80–99%" in W16B_HOW22 and "any second Start runs nothing" in W16B_PASS22''',
  '''assert (L["R6-W16b"]["how"], L["R6-W16b"]["pass"]) == (W16B_HOW23, W16B_PASS22)  # check 22; check 23, S8 page[5]
assert words(W16B_HOW23) <= 35 and words(W16B_PASS22) <= 35
assert "the cap is raised a little first" in W16B_HOW23 and "raise to CHF 12" in W16B_HOW23 and "the 80% words" in \\
    W16B_PASS22
assert "Start the second task only at 80–99%" in W16B_HOW23 and "any second Start runs nothing" in W16B_PASS22
assert "Start again" not in W16B_HOW23 and "if the check must be started again" in W16B_HOW23  # check 23''')
r('''assert W16B["method"].count(W16B_EXTRA22) == 1 and "or the spend plus CHF 0.40 after a restart" in W16B["method"]
assert (L["R6-W16b"]["how"], L["R6-W16b"]["pass"]) == (W16B_HOW22, W16B_PASS22)  # check 22''',
  '''assert W16B["method"].count(W16B_EXTRA22) == 1 and "or the spend plus CHF 0.40 after a restart" in W16B["method"]
assert (L["R6-W16b"]["how"], L["R6-W16b"]["pass"]) == (W16B_HOW23, W16B_PASS22)  # check 22; check 23''')
r('''assert row(INSTALL_ROW)["how"].startswith("Check the installed build on Linux") and words(row(INSTALL_ROW)["how"]) <= 30''',
  '''assert row(INSTALL_ROW)["how"] == INSTALL_HOW23 and words(row(INSTALL_ROW)["how"]) <= 30  # check 23, S8 page[9]: 'Done:'
''')
r('assert w16b_m22.count(W16B_RULE22) == 1 and w16b_m22.count(ONE_RULE_PC22) == 2',
  'assert w16b_m22.count(W16B_RULE22) == 1 and w16b_m22.count(ONE_RULE_PC22) == 3  # check 23, S5: the task-budget restart')
r('''assert I["R0-09"]["method"].startswith(R009_STATUS22) and "(1) Done (see the status)" in I["R0-09"]["method"] and \\''',
  '''assert I["R0-09"]["method"].startswith(R009_STATUS23) and "(1) Done (see the status)" in I["R0-09"]["method"] and \\''')
# fix22's final checks on the texts S1, S4 and S8 rewrote
r('''assert row(APPIMAGE_ROW)["how"] == APPIMAGE_HOW22 and "run the health check" not in OWN22F  # (another item's server''',
  '''assert row(APPIMAGE_ROW)["how"] == APPIMAGE_HOW23 and "run the health check" not in OWN22F  # check 23, S8 (another item's server''')
r('''assert m004_.startswith(R004_STATUS22) and m004_.count(R004_NOCRED22) == 1''',
  '''assert m004_.startswith(R004_STATUS23) and m004_.count(R004_NOCRED22) == 1  # check 23, S1: the status of both passes''')
r('''assert I["R0-04"]["bar"] == R004_BAR22 and "Every walk that pressed Start ran on a profile with no credential saved" in \\
    R004_BAR22 and "no row with a real model name" in R004_BAR22 and "The rehearsal ledger is 0" not in LIVE22F
assert "desktop-shell.log or daemon-shell.log" in R004_BAR22
assert LIVE22F.count(FREE2_22) == 3 and FREE2_22 in m004_ and FREE2_22 in I["R0-04"]["unsure"]''',
  '''assert I["R0-04"]["bar"] == R004_BAR23 and F2_23 in R004_BAR23 and "no row with a real model name" in R004_BAR23 and \\
    "The rehearsal ledger is 0" not in LIVE22F  # check 23, S1: the bar is scoped to the second pass on
assert "desktop-shell.log or daemon-shell.log" in R004_BAR23
assert LIVE22F.count(FREE2_22) == 0 and "second free pass running" not in LIVE22F  # check 23, S1: the results are in''')
r('''    assert have_ in R004_STATUS22, have_
assert L["R0-04"]["how"] == L004_HOW22 and "no key or sign-in saved" in L004_HOW22 and L["R0-04"]["pass"] == L004_PASS22''',
  '''    assert have_ in R004_STATUS23, have_  # check 23
assert L["R0-04"]["how"] == L004_HOW23 and "no key or sign-in was saved" in L004_HOW23 and \\
    L["R0-04"]["pass"] == L004_PASS23  # check 23, S1''')
r('''    I["R0-07"]["method"].endswith(R007_MISSING22)
assert "'missing' on the owner's PC only if Docker is absent there, else recorded as not tested" in I["R0-07"]["bar"]
assert "For R0-07 (check 22)" in I["R6-W07"]["method"] and "missing" not in I["R0-07"]["evidence"].split("(")[0]
assert L["R0-07"]["how"] == L007_HOW22 and row(SANDBOX_ROW)["how"] == SANDBOX_HOW22''',
  '''    I["R0-07"]["method"].endswith(R007_MISSING23)  # check 23, S4
assert "'missing' is recorded as not tested on both machines, with the reason: check 23" in I["R0-07"]["bar"]
assert "For R0-07 (check 23)" in I["R6-W07"]["method"] and "missing" not in I["R0-07"]["evidence"].split("(")[0]
assert L["R0-07"]["how"] == L007_HOW23 and row(SANDBOX_ROW)["how"] == SANDBOX_HOW23  # check 23, S4''')
r('''for x_ in ("R1", "R2", "R3b", "R4", "R5c"):
    assert RUNS[x_]["setup"] == SETUP_BEFORE22[x_] + " " + SHARED22 + (COLD22 if x_ == "R1" else ""), x_''',
  '''for x_ in ("R1", "R2", "R3b", "R4", "R5c"):
    assert RUNS[x_]["setup"] == (SETUP_BEFORE22[x_] + " " + SHARED22 + (COLD22 if x_ == "R1" else "")).replace(
        R3B_SEED_OLD23, R3B_SEED_NEW23), x_  # check 23, S7 (b): R3b's seeding words''')
r('''assert n_frp_ == 4 and LIVE22F.count(FRP_MD5_22) == 4  # R0-02 and R7-03, method and bar''',
  '''assert n_frp_ == 4 and LIVE22F.count(FRP_MD5_22) == 5  # R0-02 and R7-03, method and bar; check 23: R0-04's status
assert R004_STATUS23.count(FRP_MD5_22) == 1 and "md5sum" not in R004_STATUS23''')
r('assert v22_["lists"]["drafts"] == 55 and v22_["applied"] == applied',
  'assert v22_["lists"]["drafts"] == 55 and v22_["applied"] == V_B["v4_fix22"]["applied"]  # check 23: fix22\'s own list')
# ---- check 23's own checks on the final state, before the files are written
r("""# =====================================================================================================================
# write the live files""", part("s23_section.py") + """

# =====================================================================================================================
# write the live files""")
# ---- check 23: the recompute's log lines name this round
r("""log("owner coverage.counts, coverage.by_area", "recomputed by the status rule: unchanged (the AppImage, update and "
    "sandbox rows' words change; the update row's items become R6-W13 alone, still 'tested'; R0-13 firm changes no "
    "row's status)")""", """log("owner coverage.counts, coverage.by_area", "recomputed by the status rule: unchanged (check 23: the install, "
    "AppImage, 'Set up later' and sandbox rows' words change; R0-04 firm changes no row's status)")""")
r('log(tag_ + " totals", "refreshed from plan.v4.json (check 22: the same figures as before); before: "',
  'log(tag_ + " totals", "refreshed from plan.v4.json (check 23: the same figures as before); before: "')
# ---- the docstring: check 23's
D0 = s.index('"""Check 22 fix round:')
D1 = s.index('python3 -I check22/page_selfcheck.py <page.html>\n"""\n') + len('python3 -I check22/page_selfcheck.py <page.html>\n"""\n')
s = s[:D0] + open(os.path.join(D, "doc23.txt")).read() + s[D1:]
assert s.startswith('#!/usr/bin/env python3\n"""Check 23 fix round:')
r("# @@S_START@@\n", "")
