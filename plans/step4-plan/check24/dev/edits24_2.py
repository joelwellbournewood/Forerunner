# dev only: exec'd by edits24_1.py (same globals: s, r, part) after t_section.py is inserted
# ---- the replayed rounds on fix23's output: what no longer holds, by name (each is a change of check 23, see below)
r('print("DEVSTART", chk_gone)\n', '''# check 24: fix20's start-state checks, run on fix23's output: the same two as on fix22's output
GONE_START23 = list(GONE_START22)
assert chk_gone == GONE_START23, chk_gone
''')
r('print("DEV18", chk_gone)\n', '''# check 24: on fix23's output, check 23 replaced no further check 18 text
GONE18_BY_23 = []
assert sorted(chk_gone) == sorted(SUPERSEDED_BY_19 + GONE18_BY_20 + GONE18_BY_21 + GONE18_BY_22 + GONE18_BY_23), chk_gone
''')
r('print("DEV19", chk_gone)\n', '''# check 24: check 23 replaced no further check 19 text
GONE19_BY_23 = []
assert sorted(chk_gone) == sorted(GONE19_BY_20 + GONE19_BY_21 + GONE19_BY_22 + GONE19_BY_23), chk_gone
''')
r('print("DEV20", chk_gone)\n', '''# check 24: fix20's code on fix23's output: check 23's list plus the page's route (i) paragraph (S8 page[6])
GONE20_BY_23 = ['gen_page.py (O2 route)']
assert sorted(chk_gone) == sorted(GONE20_IN_20 + GONE20_BY_21 + GONE20_BY_22 + GONE20_BY_23), chk_gone
''')
r('print("DEV21", chk_gone)\n', '''# check 24: fix21's code on fix23's output: plus R6-W16b's method (S5, S7 a) and the install row's how (S8 page[9])
GONE21_BY_23 = ['items[R6-W16b].method', 'owner coverage.rows[install].how']
assert sorted(chk_gone) == sorted(GONE21_IN_21 + GONE21_BY_22 + GONE21_BY_23), chk_gone
''')
r('print("DEV22", chk_gone)\n', '''# check 24: fix22's code on fix23's output: the texts check 23 replaced (S1: R0-04; S4: R0-07, R6-W07 and the sandbox
# row; S8: R0-09's no-key quote, R6-W16b's How line, the AppImage row and the page's CHF 12 rule)
GONE22_BY_23 = ['owner R6-W16b.how', 'gen_page.py (Q4 one rule)', 'fix22 prefix: items[R0-09].method',
                'owner coverage.rows[appimage].how', 'fix22 prefix: items[R0-04].method', 'items[R0-04].bar',
                'items[R0-04].unsure', 'items[R0-04].evidence', 'owner R0-04.how', 'owner R0-04.pass',
                'fix22 suffix: items[R0-07].method', 'items[R0-07].bar', 'items[R0-07].evidence', 'items[R6-W07].method',
                'owner R0-07.how', 'owner coverage.rows[sandbox].how', 'fix22: plan.draft_items']
assert sorted(chk_gone) == sorted(GONE22_IN_22 + GONE22_BY_23), chk_gone
''')
r('print("DEV23", chk_gone)\n', '''# check 24: fix23's own code on fix23's output: every change holds
GONE23_IN_23 = []
assert chk_gone == GONE23_IN_23, chk_gone
''')
# ---- the recompute: T4 moves R3b-08 to planned; T5 adds two first runs (USD 0.12 each) to R6-19 and R6-W09
r('''# recompute runs and totals (make_v4 formulas) and the texts that quote them: check 23 changes no cost and adds no
# model call. S5's restart (Stop now, Cancel task, a raise of the month's cap, a new task) makes none (server.ts:3125-3150,
# :1942-1982, :1794-1822; budget.ts:277-284); S2-S4 and S7(a) add records (hashes, listings, scans, times) that call no
# model; S7(b)'s first runs are R3b-08's, priced before; S1, S6 and S8 change words only''',
  '''# recompute runs and totals (make_v4 formulas) and the texts that quote them. Check 24: T4 moves R3b-08's USD 0.35
# from conditional to planned (no new call); T5 adds one first run (about USD 0.12, a one-line coder task with a Light
# review, priced as R3b-08's per project) to R6-19 and to R6-W09, the only model calls this round adds; T1, T2 and T6
# add records and scans (Test-Path, Get-ChildItem, Get-FileHash, findstr /m: no model); T3, T7, T8, T9 change words''')
r('assert changed_runs == {}, changed_runs  # check 23: no run\'s money changes',
  'assert changed_runs == {"R6": ((6.91, 0.5, 6.91, 10.0), (7.15, 0.5, 7.15, 10.0))}, changed_runs  # check 24, T5')
r('assert (RUNS["R6"]["usd"], RUNS["R6"]["optional_usd"], RUNS["R6"]["stop_at_usd"]) == (6.91, 0.5, 10.0)\n'
  'assert set(RUNS["R6"]["item_ids"])',
  'assert (RUNS["R6"]["usd"], RUNS["R6"]["optional_usd"], RUNS["R6"]["stop_at_usd"]) == (7.15, 0.5, 10.0)  # check 24\n'
  'assert RUNS["R6"]["usd"] + RUNS["R6"]["optional_usd"] <= 8.0 and RUNS["R6"]["usd_range"] == "4.8-8"  # check 24: under '
  'its range top and its USD 10 stop\n'
  'assert set(RUNS["R6"]["item_ids"])')
r('''assert got == EXPECT22 == EXPECT_BEFORE, ("the recomputed totals differ from the expected figures: stop and report", got)''',
  '''EXPECT24 = {"planned": 44.65, "conditional": 1.2, "optional": 3.35, "optional_conditional": 0.0, "retry": 5.0,
            "ppr": 65.85, "margin": 7.15, "outer": 28.95}  # check 24: 44.06 + 0.35 (T4) + 2 x 0.12 (T5)
assert EXPECT_BEFORE == EXPECT22 and round(EXPECT22["planned"] + 0.35 + 2 * 0.12, 2) == EXPECT24["planned"]
assert round(EXPECT22["conditional"] - 0.35, 2) == EXPECT24["conditional"]
assert got == EXPECT24, ("the recomputed totals differ from the expected figures: stop and report", got)''')
r('assert (needed_usd, yes_usd) == (1.0, 0.55), (needed_usd, yes_usd)',
  'assert (needed_usd, yes_usd) == (0.65, 0.55), (needed_usd, yes_usd)  # check 24, T4: R3b-08 left the needed group\n'
  'assert [i["id"] for i in cond_needed] == ["R5b-05", "R5c-12"], [i["id"] for i in cond_needed]')
r('assert regen == [], regen  # no group, optional figure or hour changed',
  'assert regen == ["totals_note"], regen  # check 24, T4: the needed group and the never-cut conditional ones lose R3b-08\n'
  'assert "(R5b-05, R5c-12, about USD 0.65)" in t["totals_note"] and "conditional ones (R5b-05) included" in t["totals_note"]')
r('assert money_old == money_new and p["overview"]["money"].endswith(money_new)  # check 22: unchanged, no rewrite',
  'assert money_old != money_new and p["overview"]["money"].endswith(money_old)  # check 24: T4 and T5 change the figures\n'
  'rep(p["overview"], "money", money_old, money_new, "overview")')
r('''assert feat_changes == [("S4-75", ("mixed", None, False, "firm", "planned (not never-cut)"),
                         ("firm", None, False, "firm", "planned (not never-cut)"))], feat_changes  # check 23, S8: R0-09 left S4-75''',
  '''assert feat_changes == [], feat_changes  # check 24: no feature's derived fields change''')
r("""log("owner coverage.counts, coverage.by_area", "recomputed by the status rule: unchanged (check 23: the install, "
    "AppImage, 'Set up later' and sandbox rows' words change; R0-04 firm changes no row's status)")""",
  """log("owner coverage.counts, coverage.by_area", "recomputed by the status rule: unchanged (check 24: R3b-08 planned, "
    "R6-19's and R6-W09's costs and the R0-04, R0-03, R0-11, R0-17, R6-W07 and R6-W16b owner lines change no row's "
    "status)")""")
r('assert round(sum(I[x]["cost_usd"] for x in REV_COND_IDS), 2) == t["conditional_usd"] == 1.55',
  'assert round(sum(I[x]["cost_usd"] for x in REV_COND_IDS), 2) == t["conditional_usd"] == 1.2  # check 24\n'
  'assert "R3b-08" not in REV_COND_IDS')
r('log(tag_ + " totals", "refreshed from plan.v4.json (check 23: the same figures as before); before: "',
  'log(tag_ + " totals", "refreshed from plan.v4.json (check 24: planned 44.65, conditional 1.20, R6 7.15); before: "')
r('assert rev["totals"]["planned_usd"] == 44.06 and rev["totals"]["never_cut_usd"] == 24.55',
  'assert rev["totals"]["planned_usd"] == 44.65 and rev["totals"]["never_cut_usd"] == 24.55')
# ---- the verification record: v4_fix23 stays as check 23 wrote it; v4_fix24 is added
r('assert list(p["verification"])[-5:-3] == ["v4_fix18", "v4_fix19"]  # check 23: v4_fix20 to v4_fix22 follow',
  'assert list(p["verification"])[-6:-4] == ["v4_fix18", "v4_fix19"]  # check 23; check 24: v4_fix20 to v4_fix23 follow')
r('assert list(p["verification"])[-5:-2] == ["v4_fix18", "v4_fix19", "v4_fix20"]  # check 23: v4_fix21 and v4_fix22 follow',
  'assert list(p["verification"])[-6:-3] == ["v4_fix18", "v4_fix19", "v4_fix20"]  # check 24: v4_fix21 to v4_fix23 follow')
r('assert list(p["verification"])[-5:-1] == ["v4_fix18", "v4_fix19", "v4_fix20", "v4_fix21"]  # check 23: v4_fix22 follows',
  'assert list(p["verification"])[-6:-2] == ["v4_fix18", "v4_fix19", "v4_fix20", "v4_fix21"]  # check 24: v4_fix22, v4_fix23 follow')
r('''assert p["verification"]["v4_fix22"] == V_B["v4_fix22"]  # check 23: fix22's record stays as fix22 wrote it
assert list(p["verification"])[-5:] == ["v4_fix18", "v4_fix19", "v4_fix20", "v4_fix21", "v4_fix22"]''',
  '''assert p["verification"]["v4_fix22"] == V_B["v4_fix22"]  # check 23: fix22's record stays as fix22 wrote it
assert list(p["verification"])[-6:-1] == ["v4_fix18", "v4_fix19", "v4_fix20", "v4_fix21", "v4_fix22"]  # check 24''')
r('p["verification"]["v4_fix23"] = {\n', 'V23_NOW = {  # check 24: fix23\'s record, rebuilt from the same constants\n')
END23 = 'assert list(p["verification"])[-6:] == ["v4_fix18", "v4_fix19", "v4_fix20", "v4_fix21", "v4_fix22", "v4_fix23"]\n'
i0 = s.index('V23_NOW = {')
i1 = s.index(END23, i0)
s = s[:i1] + part("v_section24.py") + s[i1 + len(END23):]
# ---- the earlier rounds' final checks: v4_fix24 is now the last record, so each earlier record sits one place back
r('''assert list(p["verification"].keys())[-8:] == ["v4_fix16", "v4_fix17", "v4_fix18", "v4_fix19", "v4_fix20", "v4_fix21",
                                               "v4_fix22", "v4_fix23"]  # check 22; check 23''',
  '''assert list(p["verification"].keys())[-9:] == ["v4_fix16", "v4_fix17", "v4_fix18", "v4_fix19", "v4_fix20", "v4_fix21",
                                               "v4_fix22", "v4_fix23", "v4_fix24"]  # check 22; check 23; check 24''')
r('assert list(p["verification"])[-7] == "v4_fix17" and', 'assert list(p["verification"])[-8] == "v4_fix17" and')
r('assert list(p["verification"])[-6] == "v4_fix18" and', 'assert list(p["verification"])[-7] == "v4_fix18" and')
r('assert list(p["verification"])[-5] == "v4_fix19" and', 'assert list(p["verification"])[-6] == "v4_fix19" and')
r('assert list(p["verification"])[-4] == "v4_fix20" and', 'assert list(p["verification"])[-5] == "v4_fix20" and')
r('assert list(p["verification"])[-3] == "v4_fix21" and', 'assert list(p["verification"])[-4] == "v4_fix21" and')
r('assert list(p["verification"])[-2] == "v4_fix22" and', 'assert list(p["verification"])[-3] == "v4_fix22" and')
r('assert list(p["verification"])[-1] == "v4_fix23" and', '''assert v23_ == V_B["v4_fix23"]  # check 24: kept as check 23 wrote it
assert list(p["verification"])[-2] == "v4_fix23" and''')
r('''assert v23_["totals"].startswith("unchanged: planned 44.06, conditional 1.55") and v23_["applied"] == applied
assert v23_["lists"]["drafts"] == 54 and len(applied) > 60
''', '''assert v23_["totals"].startswith("unchanged: planned 44.06, conditional 1.55")
assert v23_["applied"] == V_B["v4_fix23"]["applied"]  # check 24: fix23's own list (this round's is v4_fix24's)
assert v23_["lists"]["drafts"] == 54 and len(v23_["applied"]) > 60  # check 24
''' + part("t24_final.py"))
# ---- earlier final checks that pin wording T1-T9 replace (each named in EARLIER_CHANGED24)
r('''    "5) Undo every PC change in the R6-W20 list (each with its undo).", "5) Undo every PC change in the R6-W20 list (each "
    "with its undo)." + R703_PC_ADD23, 1)  # check 17, L1; check 22, Q7; check 23, S2 (step 5b)''',
  '''    "5) Undo every PC change in the R6-W20 list (each with its undo).", "5) Undo every PC change in the R6-W20 list (each "
    "with its undo)." + R703_PC_ADD24, 1).replace(R703_STEP2_OLD24, R703_STEP2_24, 1)
# check 17, L1; check 22, Q7; check 23, S2 (step 5b); check 24, T1/T9: R703_NEW is now check 23's text, so its step 5b
# is taken out first and check 24's put in its place; step 2 names the six throwaway profiles''')
r('''assert I["R7-03"]["method"] == R703_NEW.replace("without that yes it stays as it is. 3. Run the final secret scan",''',
  '''assert R703_NEW.count(R703_PC_ADD23) == 1  # check 24
assert I["R7-03"]["method"] == R703_NEW.replace(R703_PC_ADD23, "", 1).replace(
    "without that yes it stays as it is. 3. Run the final secret scan",''')
r('''assert W16B_PASS18 == W16B_PASS19 and L["R6-W16b"]["pass"] == W16B_PASS22 and''',
  '''assert W16B_PASS18 == W16B_PASS19 and L["R6-W16b"]["pass"] == L16B_PASS24 and''')  # check 24, T9: the new task's
r('''assert (L["R6-W16b"]["how"], L["R6-W16b"]["pass"]) == (W16B_HOW23, W16B_PASS22)  # check 22; check 23, S8 page[5]
assert words(W16B_HOW23) <= 35 and words(W16B_PASS22) <= 35
assert "the cap is raised a little first" in W16B_HOW23 and "raise to CHF 12" in W16B_HOW23 and "the 80% words" in \\
    W16B_PASS22
assert "Start the second task only at 80–99%" in W16B_HOW23 and "any second Start runs nothing" in W16B_PASS22''',
  '''assert (L["R6-W16b"]["how"], L["R6-W16b"]["pass"]) == (W16B_HOW23, L16B_PASS24)  # check 22; check 23, S8; check 24
assert words(W16B_HOW23) <= 35 and words(L16B_PASS24) <= 35  # check 24: the pass is check 24's (T9)
assert "the cap is raised a little first" in W16B_HOW23 and "raise to CHF 12" in W16B_HOW23 and "the 80% words" in \\
    L16B_PASS24
assert "Start the second task only at 80–99%" in W16B_HOW23 and "any second Start runs nothing" in L16B_PASS24''')
r('''assert (L["R6-W16b"]["how"], L["R6-W16b"]["pass"]) == (W16B_HOW23, W16B_PASS22)  # check 22; check 23
''', '''assert (L["R6-W16b"]["how"], L["R6-W16b"]["pass"]) == (W16B_HOW23, L16B_PASS24)  # check 22; check 23; check 24 (T9)
''')
r('''assert json.loads(KEEP["plain-runs other"]) == {k: v for k, v in pr.items()
                                                if k not in ("before_check", "plain", "calendar")}
''', '''assert json.loads(KEEP["plain-runs other"]) == {k: v for k, v in pr.items()
                                                if k not in ("before_check", "plain", "calendar", "windows")}
# check 24, T8: of the route texts only route A's and route C's go/no-go changed
PRW_B24 = load(os.path.join(B, "owner", "plain-runs.json"))["windows"]
assert {k: ({kk: vv for kk, vv in v.items() if kk != "go"} if k in ("A", "C") else v) for k, v in pr["windows"].items()} \\
    == {k: ({kk: vv for kk, vv in v.items() if kk != "go"} if k in ("A", "C") else v) for k, v in PRW_B24.items()}
assert (pr["windows"]["A"]["go"], pr["windows"]["C"]["go"]) == (PRA_GO24, PRC_GO24)
''')
r('''assert {x for x in I if I[x]["cost_usd"] != I0[x]["cost_usd"]} == set()
assert all([I[x][k] for k in ("cost_usd", "cost_range")] == [I0[x][k] for k in ("cost_usd", "cost_range")] for x in I)
assert all(I[x]["cost_basis"] == basis_now22(x) for x in I)  # check 22, Q8
''', '''# check 24, T5: the only cost change since is the two first runs (R6-19, R6-W09), each about USD 0.12 more
T5_COST24 = {"R6-19": R619_BASIS24, "R6-W09": R6W09_BASIS24}


def cost_now24(x_):  # check 24: cost, range and basis each item should have now
    if x_ not in T5_COST24:
        return [I0[x_]["cost_usd"], I0[x_]["cost_range"], basis_now22(x_)]
    lo_, hi_ = (float(v_) for v_ in I0[x_]["cost_range"].split("-"))
    return [round(I0[x_]["cost_usd"] + FIRST_RUN24, 2), "%g-%g" % (round(lo_ + FIRST_RUN24, 2), round(hi_ + FIRST_RUN24, 2)),
            T5_COST24[x_]]


assert {x for x in I if I[x]["cost_usd"] != I0[x]["cost_usd"]} == set(T5_COST24)  # check 24, T5
assert all([I[x][k] for k in ("cost_usd", "cost_range", "cost_basis")] == cost_now24(x) for x in I)  # check 22; check 24
''')
r('''# no cost, range or basis change this round (P3's restart makes no model call)
assert all([I[x][k] for k in ("cost_usd", "cost_range")] == [I0[x][k] for k in ("cost_usd", "cost_range")] for x in I)
assert all(I[x]["cost_basis"] == basis_now22(x) for x in I)  # check 22, Q8
''', '''# no cost, range or basis change this round (P3's restart makes no model call); check 24: apart from T5's first runs
assert all([I[x][k] for k in ("cost_usd", "cost_range", "cost_basis")] == cost_now24(x) for x in I)  # check 22; check 24
''')
r('''    assert L[x_]["how"].startswith("Done"), x_
assert I["R0-01"]["method"].startswith(''', '''    assert L[x_]["how"].startswith("Part done: " if x_ in ("R0-03", "R0-11") else "Done"), x_  # check 24, T9
assert I["R0-01"]["method"].startswith(''')
# check 23's S-checks on the final state
r('''# totals, hours and counts: unchanged
assert {k_: t[k_] for k_ in ("planned_usd", "conditional_usd", "retry_allowance_usd", "planned_plus_reserve_usd",
                             "optional_usd", "optional_conditional_usd", "margin_usd",
                             "margin_to_outer_bound_usd")} == {
    "planned_usd": 44.06, "conditional_usd": 1.55, "retry_allowance_usd": 5.0, "planned_plus_reserve_usd": 65.61,
    "optional_usd": 3.35, "optional_conditional_usd": 0.0, "margin_usd": 7.39,
    "margin_to_outer_bound_usd": 29.19}''', '''# totals, hours and counts: unchanged by check 23; check 24 (T4, T5): R3b-08's 0.35 is planned, plus two first runs
assert {k_: t[k_] for k_ in ("planned_usd", "conditional_usd", "retry_allowance_usd", "planned_plus_reserve_usd",
                             "optional_usd", "optional_conditional_usd", "margin_usd",
                             "margin_to_outer_bound_usd")} == {
    "planned_usd": 44.65, "conditional_usd": 1.2, "retry_allowance_usd": 5.0, "planned_plus_reserve_usd": 65.85,
    "optional_usd": 3.35, "optional_conditional_usd": 0.0, "margin_usd": 7.15,
    "margin_to_outer_bound_usd": 28.95}''')
r('''assert I["R3b-08"]["cost_usd"] == 0.35 and I["R3b-08"]["conditional"] == R3B08_COND23 and not I["R3b-08"]["optional"]''',
  '''assert I["R3b-08"]["cost_usd"] == 0.35 and I["R3b-08"]["conditional"] == "" and not I["R3b-08"]["optional"]  # check 24''')
r('''assert L["R0-04"]["how"].startswith("Done: ") and "from the second pass on, no key or sign-in was saved" in \\
    L["R0-04"]["how"] and "planning, approving and merging are first seen in the paid runs" in L["R0-04"]["pass"]''',
  '''assert L["R0-04"]["how"].startswith("Done: ") and "pass two saved no key or sign-in" in \\
    L["R0-04"]["pass"] and "planning, approving and merging are first seen in the paid runs" in L["R0-04"]["pass"]
assert (L["R0-04"]["how"], L["R0-04"]["pass"]) == (L004_HOW24, L004_PASS24)  # check 24, T9: the first pass's fault''')
r('''assert w17_.count(W17_CC23) == 1 and "%USERPROFILE%\\\\.claude and %USERPROFILE%\\\\.claude.json" in w17_ and \\
    w17_.index(W17_CC23) < w17_.index("Source steps (map-windows.json W-17):")
assert "R7-03 removes only what this check added." in w17_ and "claude-after.txt" in w17_''',
  '''assert w17_.count(W17_CC24) == 1 and "%USERPROFILE%\\\\.claude and %USERPROFILE%\\\\.claude.json" in w17_ and \\
    w17_.index(W17_CC24) < w17_.index("Source steps (map-windows.json W-17):")  # check 24, T1
assert "R7-03 shows the owner every new entry and removes only those he agrees to." in w17_ and \\
    "claude-after.txt" in w17_  # check 24, T1''')
r('''assert RUNS["R6"]["setup"].endswith(R6_SETUP_ADD23)''', '''assert RUNS["R6"]["setup"].endswith(R6_SETUP_ADD24)  # check 24, T1/T2''')
r('''assert w20_.count(W20_ITEM23) == 1 and w20_.endswith(W20_RECORD23)
for have_ in ("(Test-Path)", "the sha256 of .claude.json (Get-FileHash)", "projects and sessions folders (names only)",
              "keep a copy of .claude.json in C:\\\\FrTest\\\\backup\\\\claude.json.before"):
    assert have_ in W20_RECORD23, have_''',
  '''assert w20_.count(W20_ITEM24) == 1 and w20_.endswith(W20_RECORD24)  # check 24, T1/T2
# check 24, T1/T2: the record moved to R6-W17 and keeps no copy in C:\\FrTest
for have_ in ("(Test-Path)", "sha256", "Get-FileHash", "names, sizes and hashes only", "No copy of .claude.json is kept "
              "in C:\\\\FrTest", CLAUDE_COPY24):
    assert have_ in W17_CC24, have_
assert "R6-W20 only names this step" in W20_RECORD24 and "C:\\\\FrTest\\\\backup" not in W20_RECORD24''')
r('''assert r703_.count(R703_PC_ADD23) == 1 and I["R7-03"]["bar"].count(R703_BAR_ADD23) == 1
assert "remove only the files and folders the subscription check added" in R703_PC_ADD23 and \\
    "never put .claude.json back wholesale" in R703_PC_ADD23 and "show the owner the kept copy" in R703_PC_ADD23
assert Q["Q4"]["why"].count("R6-W20 records them first and R7-03 removes only what the check added (check 23).") == 1
assert PQ["Q4"]["why"].endswith(PQ4_WHY_ADD23)''',
  '''assert r703_.count(R703_PC_ADD24) == 1 and I["R7-03"]["bar"].count(R703_BAR_ADD24) == 1  # check 24, T1/T2
assert "remove those only with his yes in that same list, and nothing else" in R703_PC_ADD24 and \\
    "never put .claude.json back" in R703_PC_ADD24 and "where the copy is" in R703_PC_ADD24  # check 24, T1/T2
assert Q["Q4"]["why"].count(Q4_NEW24 + ".") == 1  # check 24, T1/T3
assert PQ["Q4"]["why"].endswith(PQ4_WHY_ADD23.replace(PQ4_OLD24, PQ4_NEW24))  # check 24, T1/T3''')
r('''assert I["R6-W07"]["method"].count(W07_NEW23) == 1 and "test (4) must print linux, else route C" in W07_NEW23''',
  '''assert I["R6-W07"]["method"].count(W07_NEW23.replace(W07_S4_OLD24, W07_S4_24)) == 1 and \\
    "Docker alone never moves the run to route C" in W07_S4_24  # check 24, T8''')
r('''assert [x_ for j_, x_ in enumerate(RUNS["R6"]["stops"]) if j_ != 4] == \\
    [x_ for j_, x_ in enumerate(R6_STOPS_BEFORE22) if j_ != 4]''',
  '''assert [x_ for j_, x_ in enumerate(RUNS["R6"]["stops"]) if j_ not in (2, 4)] == \\
    [x_ for j_, x_ in enumerate(R6_STOPS_BEFORE22) if j_ not in (2, 4)]  # check 24: stop 2 is T8's
assert R6_STOPS_BEFORE22[2] == R6_STOP2_OLD24 and RUNS["R6"]["stops"][2] == R6_STOP2_24  # check 24, T8''')
r('''assert L["R0-04"]["how"] == L004_HOW23 and "no key or sign-in was saved" in L004_HOW23 and \\
    L["R0-04"]["pass"] == L004_PASS23  # check 23, S1''',
  '''assert L["R0-04"]["how"] == L004_HOW24 and "pass two saved no key or sign-in" in L004_PASS24 and \\
    L["R0-04"]["pass"] == L004_PASS24  # check 23, S1; check 24, T9: the first pass's refused placeholder named''')
r('''assert L["R0-17"]["pass"] == L017_PASS22 and "the installed app is proven to be that exact build" in L017_PASS22''',
  '''assert L017_PASS22.endswith(READY_OLD24) and L["R0-17"]["pass"] == L017_PASS22[:-len(READY_OLD24)] + "." and \\
    "the installed app is proven to be that exact build" in L017_PASS22  # check 24, T9: no Sandbox card claim''')
r('''assert Q["Q9"]["question"].count(CC_FILES23) == 1 and PQ["Q9"]["list"].count(CC_FILES23) == 1
assert PQ["Q9"]["list"][5] == CC_FILES23 and len(PQ["Q9"]["list"]) == len(Q9_LIST_OLD23) + 1''',
  '''assert Q["Q9"]["question"].count(CC_FILES23) == 1 and PQ["Q9"]["list"].count(CC_FILES24) == 1  # check 24, T1/T3
assert PQ["Q9"]["list"][5] == CC_FILES24 and len(PQ["Q9"]["list"]) == len(Q9_LIST_OLD23)
# check 24: Q9_LIST_OLD23 is now read from check 23's list, which already holds that entry''')
r('''assert I["R3b-08"]["method"].count(R3B08_PREFIX23) == 1 and "Only if R0-04(b) found no such route" not in LIVE23F''',
  '''assert I["R3b-08"]["method"].count(R3B08_PREFIX23.replace(R3B08_MONEY_OLD24, R3B08_MONEY24)) == 1 and \\
    "Only if R0-04(b) found no such route" not in LIVE23F  # check 24, T4: the money sentence says it always runs''')
# ---- the docstring (no backslash escapes)
d0_ = s.index('"""Check 23 fix round')
d1_ = s.index('"""\n', d0_ + 3) + 4
s = s[:d0_] + part("doc24.txt") + s[d1_:]
assert "\\" not in part("doc24.txt")
