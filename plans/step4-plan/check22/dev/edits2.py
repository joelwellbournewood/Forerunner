# dev only: exec'd by edits1.py (same globals: s, r, part) after q_section.py is inserted
# ---- the replayed rounds: what no longer holds, by name (each is a change of check 20 or check 21, see the records)
r('print("DEVSTART", chk_gone)\n', '''# check 22: fix20's start-state checks, run on fix21's output: the same one as on fix20's output (O5 (b))
assert chk_gone == GONE_START21, chk_gone
''')
r('print("DEV18", chk_gone)\n', '''# check 22: on fix21's output, besides check 19's and check 20's replacements, check 21 replaced these check 18 texts
# (P5: R2-04's owner pass and the 80% row)
GONE18_BY_21 = ['owner R2-04.pass', "fix18 assert: 'the words say why' in ROW80['how']"]
assert sorted(chk_gone) == sorted(SUPERSEDED_BY_19 + GONE18_BY_20 + GONE18_BY_21), chk_gone
''')
r('print("DEV19", chk_gone)\n', '''# check 22: the check 19 texts that check 20 replaced, plus the one check 21 replaced (P5: the done words)
GONE19_BY_21 = ['gen_page.py (N7 fix_done_txt)']
assert sorted(chk_gone) == sorted(GONE19_BY_20 + GONE19_BY_21), chk_gone
''')
r('print("DEV20", chk_gone)\n', '''# check 22: fix20's own code on fix21's output: the one O3 rewrote in the same round, plus the texts check 21 replaced
# (P1-P6), each named in v4_fix21.applied (checked below)
GONE20_BY_21 = ['items[R6-W16b].evidence', 'items[R2-05].bar', 'items[R2-06].bar', 'owner coverage.rows[80%].how',
                'plan.desktop_run_note', 'items[R0-01].method', 'owner R0-01.how', 'fix20 append: items[R0-01].sources',
                'overview.when', 'items[R0-17].method', 'items[R0-10].method', 'runs[R3a].setup',
                'questions[Q10].question', 'owner Q10.question', 'totals.hours_note', 'totals.calendar',
                'totals.calendar']
assert sorted(chk_gone) == sorted(GONE20_IN_20 + GONE20_BY_21), chk_gone
''')
r('print("DEV21", chk_gone)\n', '''# check 22: fix21's own code on fix21's output: every change holds
GONE21_IN_21 = []
assert chk_gone == GONE21_IN_21, chk_gone
''')
# ---- KEEP: the runs whose set-up or stop this round changes are checked apart (s22 section)
r('''        "other runs": json.dumps([r_ for r_ in p["runs"] if r_["id"] not in ("R0", "R1", "R2", "R3a")]),''',
  '''        "other runs": json.dumps([{k: (None if (k == "setup" and r_["id"] in ("R3b", "R4", "R5c")) else
                                        [x_ for j_, x_ in enumerate(v) if j_ != 4] if (k == "stops" and r_["id"] == "R6")
                                        else v) for k, v in r_.items()}
                                   for r_ in p["runs"] if r_["id"] not in ("R0", "R1", "R2", "R3a")]),  # check 22''')
# ---- the recompute: check 22 changes no cost
r('''# recompute runs and totals (make_v4 formulas) and the texts that quote them: check 21 changes no cost. P3's restart
# (Stop now, Cancel task, a raise of the month's cap, a new task) makes no model call (server.ts:3125-3150,
# :1942-1982, :1794-1822; budget.ts:277-284); P1, P2, P4, P5 and P6 change words only''',
  '''# recompute runs and totals (make_v4 formulas) and the texts that quote them: check 22 changes no cost. Q2's and
# Q3's restarts (Stop now, Cancel task, a raise of the month's cap, a new task) make no model call (server.ts:3125-3150,
# :1942-1982, :1794-1822; budget.ts:277-284); Q4's one rule and Q7's rehearsal rules change words only (a refused
# raise and a cancel are state changes; the rehearsal is on the free stand-in); Q1, Q5, Q6 and Q8 change words only''')
r('assert changed_runs == {}, changed_runs  # check 21: no run\'s money changes',
  'assert changed_runs == {}, changed_runs  # check 22: no run\'s money changes')
r('''assert t["hours_note"] == HOURS_NOTE0.replace("(R0-10 2, R0-15 4, R0-16 6, R0-17 2.5; " + DONE_PHRASE20 + ")",
                                              "(R0-10 2, R0-15 4, R0-16 6, R0-17 2.5; " + DONE_PHRASE21 + ")")  # P5
assert HOURS_NOTE0.count(DONE_PHRASE20) == 1 and t["hours_note"].count(DONE_PHRASE21) == 1''',
  '''assert t["hours_note"] == HOURS_NOTE0  # check 22: the hours do not change
assert t["hours_note"].count(DONE_PHRASE21) == 1''')
r('''EXPECT21 = {"planned": 44.06, "conditional": 1.55, "optional": 3.35, "optional_conditional": 0.0, "retry": 5.0,
            "ppr": 65.61, "margin": 7.39, "outer": 29.19}
assert got == EXPECT21 == EXPECT_BEFORE,''', '''EXPECT22 = {"planned": 44.06, "conditional": 1.55, "optional": 3.35, "optional_conditional": 0.0, "retry": 5.0,
            "ppr": 65.61, "margin": 7.39, "outer": 29.19}
assert got == EXPECT22 == EXPECT_BEFORE,''')
r('assert money_old == money_new and p["overview"]["money"].endswith(money_new)  # check 21: unchanged, no rewrite',
  'assert money_old == money_new and p["overview"]["money"].endswith(money_new)  # check 22: unchanged, no rewrite')
r('''log("owner coverage.counts, coverage.by_area", "recomputed by the status rule: unchanged (only the 80% row's and "
    "the install row's how change)")''', '''log("owner coverage.counts, coverage.by_area", "recomputed by the status rule: unchanged (the AppImage, update and "
    "sandbox rows' words change; the update row's items become R6-W13 alone, still 'tested'; R0-13 firm changes no "
    "row's status)")''')
r('''log(tag_ + " totals", "refreshed from plan.v4.json (check 21: the same figures as before); before: "''',
  '''log(tag_ + " totals", "refreshed from plan.v4.json (check 22: the same figures as before); before: "''')
# ---- the verification record: v4_fix21 stays as check 21 wrote it; v4_fix22 is added
r('assert list(p["verification"])[-3:-1] == ["v4_fix18", "v4_fix19"]  # check 21: v4_fix20 follows (fix20\'s output)',
  'assert list(p["verification"])[-4:-2] == ["v4_fix18", "v4_fix19"]  # check 22: v4_fix20 and v4_fix21 follow')
r('''assert p["verification"]["v4_fix20"] == V20_B
assert list(p["verification"])[-3:] == ["v4_fix18", "v4_fix19", "v4_fix20"]''',
  '''assert p["verification"]["v4_fix20"] == V20_B
assert list(p["verification"])[-4:-1] == ["v4_fix18", "v4_fix19", "v4_fix20"]  # check 22: v4_fix21 follows''')
r('p["verification"]["v4_fix21"] = {\n', 'V21_NOW = {  # check 22: fix21\'s record, rebuilt from the same constants\n')
i0 = s.index('V21_NOW = {')
i1 = s.index('assert list(p["verification"])[-4:] == ["v4_fix18", "v4_fix19", "v4_fix20", "v4_fix21"]\n', i0)
i1e = i1 + len('assert list(p["verification"])[-4:] == ["v4_fix18", "v4_fix19", "v4_fix20", "v4_fix21"]\n')
s = s[:i1] + part("v_section.py") + s[i1e:]
# ---- the earlier rounds' final checks: v4_fix22 is now the last record, so each earlier record sits one place back
r('''assert list(p["verification"].keys())[-6:] == ["v4_fix16", "v4_fix17", "v4_fix18", "v4_fix19", "v4_fix20", "v4_fix21"]''',
  '''assert list(p["verification"].keys())[-7:] == ["v4_fix16", "v4_fix17", "v4_fix18", "v4_fix19", "v4_fix20", "v4_fix21",
                                               "v4_fix22"]  # check 22''')
r('assert list(p["verification"])[-5] == "v4_fix17" and', 'assert list(p["verification"])[-6] == "v4_fix17" and')
r('assert list(p["verification"])[-4] == "v4_fix18" and', 'assert list(p["verification"])[-5] == "v4_fix18" and')
r('assert list(p["verification"])[-3] == "v4_fix19" and', 'assert list(p["verification"])[-4] == "v4_fix19" and')
r('assert list(p["verification"])[-2] == "v4_fix20" and', 'assert list(p["verification"])[-3] == "v4_fix20" and')
r('''v21_ = p["verification"]["v4_fix21"]
assert list(p["verification"])[-1] == "v4_fix21" and''', '''v21_ = p["verification"]["v4_fix21"]
assert v21_ == V_B["v4_fix21"]  # check 22: kept as check 21 wrote it
assert list(p["verification"])[-2] == "v4_fix21" and''')
r('assert I["R7-03"]["method"] == R703_NEW  # check 17, L1: only step 2 changed (the second Windows profile)',
  '''assert I["R7-03"]["method"] == R703_NEW.replace("without that yes it stays as it is. 3. Run the final secret scan",
                                                "without that yes it stays as it is." + R703_STEP2_ADD22
                                                + " 3. Run the final secret scan", 1)  # check 17, L1; check 22, Q7''')
r('assert "R5c-11" in p["draft_items"] and len(p["draft_items"]) == 56',
  'assert "R5c-11" in p["draft_items"] and len(p["draft_items"]) == 55  # check 22: R0-13 is done (firm)')
r('assert all(i_["status"] in ("firm", "draft") for i_ in p["items"]) and len(p["draft_items"]) == 56',
  'assert all(i_["status"] in ("firm", "draft") for i_ in p["items"]) and len(p["draft_items"]) == 55  # check 22')
r('''              "If the raise to CHF 12 cannot be confirmed on the PC (check 17)", "C:\\\\FrTest\\\\home2", "forerunner-step4b"):
    assert have_ in w16b_, have_
assert "If the raise to CHF 12 cannot be confirmed on the PC, this check fails and the method's stop-and-ask applies." \\
    in I["R6-W16b"]["bar"]
assert RUNS["R6"]["stops"][4] == R6_STOP18 and len(RUNS["R6"]["stops"]) == 5  # check 18, M6''',
  '''              W16B_RULE22, "C:\\\\FrTest\\\\home2", "forerunner-step4b"):  # check 22: Q4's one rule
    assert have_ in w16b_, have_
assert I["R6-W16b"]["bar"].count(W16B_BAR_RULE22) == 1 and I["R6-W16b"]["bar"].endswith(W16B_BAR_RULE22)  # check 22
R6_STOP22 = R6_STOP18.replace("R6-W16b's raise to CHF 12 cannot be confirmed on the PC: a failed check;",
                              "R6-W16b's raise to CHF 12 (or, by the same rule, its restart's or its reset's raise; "
                              "check 22) cannot be confirmed on the PC: a failed check;", 1)
assert R6_STOP22 != R6_STOP18
assert RUNS["R6"]["stops"][4] == R6_STOP22 and len(RUNS["R6"]["stops"]) == 5  # check 18, M6; check 22, Q4''')
r('''assert L["R6-W16b"]["how"] == W16B_HOW20 and L["R6-W16b"]["how"].startswith("First paid Windows check: new project")''',
  '''assert L["R6-W16b"]["how"] == W16B_HOW22 and L["R6-W16b"]["how"].startswith("First paid Windows check: new project")''')
r('assert W16B_PASS18 == W16B_PASS19 and L["R6-W16b"]["pass"] == W16B_PASS20 and',
  'assert W16B_PASS18 == W16B_PASS19 and L["R6-W16b"]["pass"] == W16B_PASS22 and')
r('assert "1eb7b36c" in FIX010["why"] and "fix/s4-live8" in FIX010["why"] and WORK20 in RUNS["R3a"]["setup"]',
  '''assert "1eb7b36c" in FIX010["why"] and "fix/s4-live8" not in FIX010["why"] and WORK20 in RUNS["R3a"]["setup"]  # Q8
assert "and joined on the work branch at " + WORK20_SHORT in FIX010["why"]''')
r('''assert (L["R6-W16b"]["how"], L["R6-W16b"]["pass"]) == (W16B_HOW20, W16B_PASS20)
assert words(W16B_HOW20) <= 35 and words(W16B_PASS20) <= 35
assert "reset the cap" in W16B_HOW20 and "raise to CHF 12" in W16B_HOW20 and "the 80% words" in W16B_PASS20
assert "Start again only if the spend is 80–99% of it" in W16B_HOW20 and "a second Start, if made" in W16B_PASS20''',
  '''assert (L["R6-W16b"]["how"], L["R6-W16b"]["pass"]) == (W16B_HOW22, W16B_PASS22)  # check 22
assert words(W16B_HOW22) <= 35 and words(W16B_PASS22) <= 35
assert "reset the cap" in W16B_HOW22 and "raise to CHF 12" in W16B_HOW22 and "the 80% words" in W16B_PASS22
assert "Start again only at 80–99%" in W16B_HOW22 and "any second Start runs nothing" in W16B_PASS22''')
r('''    assert "cd /home/user/Forerunner" in I[x_]["method"], x_
assert I["R3a-01"]["method"].startswith("Start condition (check 21): before any call of R3a")''',
  '''    assert "cd /home/user/Forerunner" in I[x_]["method"], x_
assert I["R3a-01"]["method"].startswith(R3A01_START22)  # check 22: Q1's start condition replaces check 21's''')
r('''assert RUNS["R3a"]["setup"].startswith(R3A_SETUP_NEW21) and HEAD_CHECK21 in RUNS["R3a"]["setup"]''',
  '''assert RUNS["R3a"]["setup"].startswith(R3A_SETUP_NEW21.replace(R3A_SETUP_OLD22, R3A_SETUP_NEW22, 1)) and \\
    R3A_SETUP_OLD22 in R3A_SETUP_NEW21 and HEAD_CHECK21 in RUNS["R3a"]["setup"]  # check 22, Q1''')
r('''for have_ in ("Setting CHF 0.40 is a raise and asks 'Confirm on this device'",
              "If it cannot be confirmed, stop and ask, as for the raise to CHF 12; that variant counts as not run, not "
              "failed.", "make a new task with the same text; the cancelled one stays cancelled", "press Stop now",''',
  '''for have_ in ("Setting the spend plus CHF 0.40 is a raise and asks 'Confirm on this device'",  # check 22, Q4
              "If it cannot be confirmed, " + ONE_RULE_PC22 + " applies.",
              "make a new task with the same text; the cancelled one stays cancelled", "press Stop now",''')
r('assert W16B["bar"].endswith(W16B_BAR_ADD21) and NO_80_W16B20 in W16B["bar"]',
  'assert W16B["bar"].endswith(W16B_BAR_RULE22) and NO_80_W16B22 in W16B["bar"]  # check 22, Q4')
r('''assert W16B["method"].count(W16B_EXTRA20) == 1 and "or the spend plus CHF 0.40 after a restart" in W16B["method"]
assert (L["R6-W16b"]["how"], L["R6-W16b"]["pass"]) == (W16B_HOW20, W16B_PASS20)''',
  '''assert W16B["method"].count(W16B_EXTRA20) == 1 and "or the spend plus CHF 0.40 after a restart" in W16B["method"]
assert (L["R6-W16b"]["how"], L["R6-W16b"]["pass"]) == (W16B_HOW22, W16B_PASS22)  # check 22''')
# the cost checks: check 22 changes no cost or range; only three R3a bases name the commit for the branch (Q8)
BASIS22_FN = '''

def basis_now22(x_):  # check 22, Q8: R3a-02, R3a-03 and R3a-06 name the commit, not the branch
    b_ = I0[x_]["cost_basis"]
    return b_.replace(" on merge/s4-live8", " at " + WORK20_SHORT) if x_ in ("R3a-02", "R3a-03", "R3a-06") else b_


'''
OLD_COST = '''assert all([I[x][k] for k in ("cost_usd", "cost_range", "cost_basis")] == [I0[x][k] for k in ("cost_usd", "cost_range",
                                                                                              "cost_basis")] for x in I)'''
NEW_COST = '''assert all([I[x][k] for k in ("cost_usd", "cost_range")] == [I0[x][k] for k in ("cost_usd", "cost_range")] for x in I)
assert all(I[x]["cost_basis"] == basis_now22(x) for x in I)  # check 22, Q8'''
assert s.count(OLD_COST) == 2
s = s.replace(OLD_COST, NEW_COST)
r('''# =====================================================================================================================
# self-check on the new state (fix15 checks, adapted, plus this round's)''', BASIS22_FN.lstrip("\n") + '''# =====================================================================================================================
# self-check on the new state (fix15 checks, adapted, plus this round's)''')
r('assert NO_80_W16B20 in I["R6-W16b"]["bar"] and NO_80_W16B19 not in I["R6-W16b"]["bar"]  # check 20, O1',
  'assert NO_80_W16B22 in I["R6-W16b"]["bar"] and NO_80_W16B19 not in I["R6-W16b"]["bar"]  # check 20, O1; check 22, Q4')
r('assert NO_80_W16B20 in I["R6-W16b"]["bar"] and NO_80 not in I["R6-W16b"]["bar"]',
  'assert NO_80_W16B22 in I["R6-W16b"]["bar"] and NO_80 not in I["R6-W16b"]["bar"]  # check 22, Q4')
r('''assert R205_RAISE_NEW in m205 and R205_RAISE_OLD not in m205''',
  '''assert R205_RAISE_NEW.replace("without a stop-and-ask (R2-06 says so).", "without a stop-and-ask (R2-06 says so)."
                              + R205_RULE22, 1) in m205 and R205_RAISE_OLD not in m205  # check 22, Q4: the one rule''')
# W16B_EXTRA20 holds the reset's old words; the final checks read W16B_EXTRA22 (Q4's one rule)
HDR22 = "# self-check on the new state (fix15 checks, adapted, plus this round's)"
i_hdr = s.index(HDR22)
assert s[i_hdr:].count("W16B_EXTRA20") == 4
s = s[:i_hdr] + s[i_hdr:].replace("W16B_EXTRA20", "W16B_EXTRA22")
r('''# M6
assert RUNS["R6"]["stops"][4] == R6_STOP18 and len(RUNS["R6"]["stops"]) == 5
for s_ in (R6_STOP18, I["R6-W16b"]["method"], p["windows"]["facts"][7]):''',
  '''# M6
assert RUNS["R6"]["stops"][4] == R6_STOP22 and len(RUNS["R6"]["stops"]) == 5  # check 22, Q4
for s_ in (R6_STOP22, I["R6-W16b"]["method"], p["windows"]["facts"][7]):''')
r('''assert RUNS["R2"]["stops"][2].startswith("The cap raise cannot be confirmed (R2-05's raise back to CHF 40 on fr-4, on "
                                         "route (ii) only, which applies " + REH20 + ";")''',
  '''assert RUNS["R2"]["stops"][2].startswith("The cap raise cannot be confirmed (R2-05's raise back to CHF 40 on fr-4, or "
                                         "its restart's raise to the spend plus CHF 0.40 there (check 22), on "
                                         "route (ii) only, which applies " + REH20 + ";")  # check 22, Q2''')
r('''              "0 ledger rows after the pause and before the raise to CHF 12, in every branch of the cap's reset;",
              "the second Start is not pressed and 'Windows 80% words not seen' is recorded"):''',
  '''              "0 ledger rows " + JUDGED22 + " and before the raise to CHF 12, in every branch of the cap's reset;",
              "the second Start is not pressed and 'Windows 80% words not seen' is recorded"):  # check 22: JUDGED22''')
# ---- check 22's own checks on the final state, before the files are written
r("""# =====================================================================================================================
# write the live files""", part("s22_section.py") + """

# =====================================================================================================================
# write the live files""")
# ---- the docstring: check 22's
D0 = s.index('"""Check 21 fix round:')
D1 = s.index('python3 -I check21/page_selfcheck.py <page.html>\n"""\n') + len('python3 -I check21/page_selfcheck.py <page.html>\n"""\n')
s = s[:D0] + open(os.path.join(D, "doc22.txt")).read() + s[D1:]
assert s.startswith('#!/usr/bin/env python3\n"""Check 22 fix round:')
r("# @@Q_START@@\n", "")
