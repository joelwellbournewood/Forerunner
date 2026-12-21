# dev only: exec'd at the end of edits25_2.py: fix24's final checks that pin wording U1-U5 replace (each named in
# EARLIER_CHANGED25, v_section25.py)
r('''assert (WIN["R6-W17"]["A"], WIN["R6-W17"]["C"]) == ("yes", "yes") and "only if Q4" not in WIN["R6-W17"]["title"]''',
  '''assert (WIN["R6-W17"]["A"], WIN["R6-W17"]["C"]) == ("yes", "yes, with the launcher") and \\
    "only if Q4" not in WIN["R6-W17"]["title"]  # check 25: route C's cell (U4)''')
r('''assert "you delete the two settings you added for step 4 and may revoke those two tokens" in L["R7-03"]["how"]
cl_ = p["windows"]["options"][0]["owner_clicks"]
assert len(cl_) == 12 and [int(c.split(".")[0]) for c in cl_] == list(range(1, 13)) and cl_[10] == NEW_CLICK''',
  '''assert "You delete both token settings and may revoke them." in L["R7-03"]["how"]  # check 25: U5's shorter words
cl_ = p["windows"]["options"][0]["owner_clicks"]
assert len(cl_) == 12 and [int(c.split(".")[0]) for c in cl_] == list(range(1, 13)) and cl_[10] == CLICK11_25  # c25''')
r('''assert "undo set-up and approved PC changes" in L["R7-03"]["how"] and words(L["R7-03"]["how"]) <= 35''',
  '''assert L["R7-03"]["how"].startswith("Undo step 4; on your PC,") and words(L["R7-03"]["how"]) <= 35  # check 25: U5''')
r('''assert L["R7-03"]["how"] == ("Quit all, delete test profiles and keys, undo set-up and approved PC changes, scan for secrets, "
                             "reinstall your build; you delete the two settings you added for step 4 and may revoke those "
                             "two tokens.") and words(L["R7-03"]["how"]) == 35''',
  '''assert L["R7-03"]["how"] == L703_HOW25 and words(L["R7-03"]["how"]) == 35  # check 25: U5's how''')
r('''assert R703_NEW.count(R703_PC_ADD23) == 1  # check 24
assert I["R7-03"]["method"] == R703_NEW.replace(R703_PC_ADD23, "", 1).replace(
    "without that yes it stays as it is. 3. Run the final secret scan",
                                                "without that yes it stays as it is." + R703_STEP2_ADD22
                                                + " 3. Run the final secret scan", 1).replace(
    "5) Undo every PC change in the R6-W20 list (each with its undo).", "5) Undo every PC change in the R6-W20 list (each "
    "with its undo)." + R703_PC_ADD24, 1).replace(R703_STEP2_OLD24, R703_STEP2_24, 1)
# check 17, L1; check 22, Q7; check 23, S2 (step 5b); check 24, T1/T9: R703_NEW is now check 23's text, so its step 5b
# is taken out first and check 24's put in its place; step 2 names the six throwaway profiles''',
  '''assert R703_NEW.count(R703_PC_ADD24) == 1 and R703_NEW.count(R703_STEP2_24) == 1  # check 25
assert I["R7-03"]["method"] == R703_NEW.replace(R703_PC_ADD24, R703_PC_ADD25, 1)
# check 17, L1; check 22, Q7; check 23, S2 (step 5b); check 24, T1/T9; check 25: R703_NEW is now check 24's text (step 2
# already names the six throwaway profiles), so only its step 5b is swapped for check 25's (U2)''')
r('''assert RUNS["R6"]["stops"][4] == R6_STOP22 and len(RUNS["R6"]["stops"]) == 5  # check 18, M6; check 22, Q4''',
  '''assert RUNS["R6"]["stops"][4] == R6_STOP22 and len(RUNS["R6"]["stops"]) == 6  # check 18, M6; check 22, Q4
assert RUNS["R6"]["stops"][5] == R6_STOP5_25  # check 25: U1 (c)'s stop is the sixth''')
r('''assert W02_HOME2 in I["R6-W02"]["method"] and "forerunner-step4b" in I["R6-W02"]["bar"]''',
  '''assert W02_HOME2.replace(W02_A_OLD25, W02_A25, 1) in I["R6-W02"]["method"] and "forerunner-step4b" in \\
    I["R6-W02"]["bar"]  # check 25: the search reads the pattern file (U3)''')
r('''assert RUNS["R6"]["stops"][4] == R6_STOP22 and len(RUNS["R6"]["stops"]) == 5  # check 22, Q4''',
  '''assert RUNS["R6"]["stops"][4] == R6_STOP22 and len(RUNS["R6"]["stops"]) == 6  # check 22, Q4; check 25: 6 stops''')
r('''def cost_now24(x_):  # check 24: cost, range and basis each item should have now
    if x_ not in T5_COST24:
        return [I0[x_]["cost_usd"], I0[x_]["cost_range"], basis_now22(x_)]
    lo_, hi_ = (float(v_) for v_ in I0[x_]["cost_range"].split("-"))
    return [round(I0[x_]["cost_usd"] + FIRST_RUN24, 2), "%g-%g" % (round(lo_ + FIRST_RUN24, 2), round(hi_ + FIRST_RUN24, 2)),
            T5_COST24[x_]]


assert {x for x in I if I[x]["cost_usd"] != I0[x]["cost_usd"]} == set(T5_COST24)  # check 24, T5''',
  '''def cost_now24(x_):  # check 24: cost, range and basis each item should have now
    # check 25: I0 is fix24's output, which already holds T5's first runs, so the cost and range are I0's (U1-U5 change
    # no cost); T5's two items keep check 24's basis
    if x_ not in T5_COST24:
        return [I0[x_]["cost_usd"], I0[x_]["cost_range"], basis_now22(x_)]
    return [I0[x_]["cost_usd"], I0[x_]["cost_range"], T5_COST24[x_]]


assert {x for x in I if I[x]["cost_usd"] != I0[x]["cost_usd"]} == set()  # check 24, T5; check 25: no cost changes''')
r('''assert [x_ for j_, x_ in enumerate(RUNS["R6"]["stops"]) if j_ not in (2, 4)] == \\
    [x_ for j_, x_ in enumerate(R6_STOPS_BEFORE22) if j_ not in (2, 4)]  # check 24: stop 2 is T8's''',
  '''assert [x_ for j_, x_ in enumerate(RUNS["R6"]["stops"]) if j_ not in (2, 4, 5)] == \\
    [x_ for j_, x_ in enumerate(R6_STOPS_BEFORE22) if j_ not in (2, 4)]  # check 24: stop 2 is T8's; check 25: 5 is U1's''')
r('''assert R6_STOPS_BEFORE22[2] == R6_STOP2_OLD24 and RUNS["R6"]["stops"][2] == R6_STOP2_24  # check 24, T8''',
  '''assert R6_STOPS_BEFORE22[2] == R6_STOP2_24 and RUNS["R6"]["stops"][2] == R6_STOP2_24  # check 24, T8; check 25: the
# replayed fix22 read its 'before' stops from fix24's output, which already holds T8's stop 2''')
r('''assert Q["Q9"]["question"].count(CC_FILES23) == 1 and PQ["Q9"]["list"].count(CC_FILES24) == 1  # check 24, T1/T3
assert PQ["Q9"]["list"][5] == CC_FILES24 and len(PQ["Q9"]["list"]) == len(Q9_LIST_OLD23)
# check 24: Q9_LIST_OLD23 is now read from check 23's list, which already holds that entry
w17_ = I["R6-W17"]["method"]
assert w17_.count(W17_CC24) == 1 and "%USERPROFILE%\\\\.claude and %USERPROFILE%\\\\.claude.json" in w17_ and \\
    w17_.index(W17_CC24) < w17_.index("Source steps (map-windows.json W-17):")  # check 24, T1
assert "R7-03 shows the owner every new entry and removes only those he agrees to." in w17_ and \\
    "claude-after.txt" in w17_  # check 24, T1
assert I["R6-W17"]["unsure"].endswith(W17_UNSURE_ADD23) and "CLAUDE_CONFIG_DIR" in I["R6-W17"]["unsure"] and \\
    "setting it is not planned" in I["R6-W17"]["unsure"]
assert RUNS["R6"]["setup"].endswith(R6_SETUP_ADD24)  # check 24, T1/T2
w20_ = I["R6-W20"]["method"]
assert w20_.count(W20_ITEM24) == 1 and w20_.endswith(W20_RECORD24)  # check 24, T1/T2
# check 24, T1/T2: the record moved to R6-W17 and keeps no copy in C:\\FrTest
for have_ in ("(Test-Path)", "sha256", "Get-FileHash", "names, sizes and hashes only", "No copy of .claude.json is kept "
              "in C:\\\\FrTest", CLAUDE_COPY24):
    assert have_ in W17_CC24, have_
assert "R6-W20 only names this step" in W20_RECORD24 and "C:\\\\FrTest\\\\backup" not in W20_RECORD24
r703_ = I["R7-03"]["method"]
assert r703_.count(R703_PC_ADD24) == 1 and I["R7-03"]["bar"].count(R703_BAR_ADD24) == 1  # check 24, T1/T2
assert "remove those only with his yes in that same list, and nothing else" in R703_PC_ADD24 and \\
    "never put .claude.json back" in R703_PC_ADD24 and "where the copy is" in R703_PC_ADD24  # check 24, T1/T2
assert Q["Q4"]["why"].count(Q4_NEW24 + ".") == 1  # check 24, T1/T3
assert PQ["Q4"]["why"].endswith(PQ4_WHY_ADD23.replace(PQ4_OLD24, PQ4_NEW24))  # check 24, T1/T3''',
  '''# check 25: U1 and U2 replace check 24's T1-T3 words pinned below; each pin is now check 25's text
Q9_CC_NEW25 = Q9_CC_NEW24.replace(Q9_RULE_OLD25, Q9_RULE25)
assert Q9_CC_NEW24.count(Q9_RULE_OLD25) == 1
assert Q["Q9"]["question"].count(CC_FILES23 + Q9_CC_NEW25) == 1 and PQ["Q9"]["list"].count(CC_FILES25) == 1  # c24 T1/T3
assert PQ["Q9"]["list"][5] == CC_FILES25 and len(PQ["Q9"]["list"]) == len(Q9_LIST_OLD23)
# check 24: Q9_LIST_OLD23 is now read from check 23's list, which already holds that entry
w17_ = I["R6-W17"]["method"]
assert w17_.count(W17_CC25) == 1 and "%USERPROFILE%\\\\.claude and %USERPROFILE%\\\\.claude.json" in w17_ and \\
    w17_.index(W17_CC25) < w17_.index("Source steps (map-windows.json W-17):")  # check 24, T1; check 25
assert "R7-03 takes an end record and removes only the entries this check made, and only with the owner's yes" in w17_ \\
    and "claude-after.txt" in w17_  # check 24, T1; check 25 (U2)
assert I["R6-W17"]["unsure"].endswith(W17_UNSURE_ADD23 + W17_UNSURE_ADD25) and "CLAUDE_CONFIG_DIR" in \\
    I["R6-W17"]["unsure"] and "setting it is not planned" in I["R6-W17"]["unsure"]  # check 25: U1's note follows
assert R6_SETUP_ADD24.count(R6_SETUP_OLD25) == 1 and RUNS["R6"]["setup"].endswith(
    R6_SETUP_ADD24.replace(R6_SETUP_OLD25, R6_SETUP_NEW25))  # check 24, T1/T2; check 25
w20_ = I["R6-W20"]["method"]
W20_RECORD25 = W20_RECORD24.replace("and the after-record right after it ends (R6-W17's method).",
                                    "and the after-record right after its switch-back (R6-W17's method; check 25).")
assert W20_RECORD25 != W20_RECORD24
assert w20_.count(W20_ITEM25) == 1 and w20_.endswith(W20_RECORD25)  # check 24, T1/T2; check 25
# check 24, T1/T2: the record moved to R6-W17 and keeps no copy in C:\\FrTest
for have_ in ("(Test-Path)", "sha256", "Get-FileHash", "names, sizes and hashes only", "No copy of .claude.json is kept "
              "in C:\\\\FrTest", CLAUDE_COPY24):
    assert have_ in W17_CC25, have_
assert "R6-W20 only names this step" in W20_RECORD25 and "C:\\\\FrTest\\\\backup" not in W20_RECORD25
r703_ = I["R7-03"]["method"]
assert r703_.count(R703_PC_ADD25) == 1 and I["R7-03"]["bar"].count(R703_BAR_ADD25) == 1  # check 24, T1/T2; check 25
assert "remove those only with his yes in that same list, and nothing else" in R703_PC_ADD25 and \\
    "never put .claude.json back" in R703_PC_ADD25 and "where the copy is" in R703_PC_ADD25  # check 24, T1/T2
Q4_NEW25 = Q4_NEW24.replace(Q4_RULE_OLD25, Q4_RULE25)
assert Q4_NEW24.count(Q4_RULE_OLD25) == 1 and Q["Q4"]["why"].count(Q4_NEW25 + ".") == 1  # check 24, T1/T3; check 25
PQ4_END25 = " " + PQ4_SWITCH25 + PQ4_WHY_ADD23[1:].replace(PQ4_OLD24, PQ4_NEW24).replace(OWN_RULE_OLD25, OWN_RULE25)
assert PQ4_WHY_ADD23.startswith(" The token is kept apart") and PQ["Q4"]["why"].endswith(PQ4_END25)  # c24 T1/T3; c25''')
r('''assert I["R6-W07"]["method"].count(W07_NEW23.replace(W07_S4_OLD24, W07_S4_24)) == 1 and \\
    "Docker alone never moves the run to route C" in W07_S4_24  # check 24, T8''',
  '''assert I["R6-W07"]["method"].count(W07_NEW23.replace(W07_S4_OLD24, W07_S4_25)) == 1 and \\
    "Docker alone never moves the run to route C" in W07_S4_25  # check 24, T8; check 25: U4's Docker sentence''')
r('''assert I["R3b-08"]["method"].count(R3B08_PREFIX23.replace(R3B08_MONEY_OLD24, R3B08_MONEY24)) == 1 and \\''',
  '''assert I["R3b-08"]["method"].count(R3B08_PREFIX23.replace(R3B08_MONEY_OLD24, R3B08_MONEY24).replace(
    "executor.ts:697-699)", "executor.ts:693-696; check 25)")) == 1 and \\''')
r('''        for bad_ in ("check 23", "check 22", "stand-in model \\"fake\\"", "S4-", "GET /setup", ".claude"):
            assert bad_ not in L[x_][k_], (x_, k_, bad_)''',
  '''        for bad_ in ("check 23", "check 22", "stand-in model \\"fake\\"", "S4-", "GET /setup", ".claude"):
            if bad_ == ".claude" and (x_, k_) == ("R7-03", "how"):  # check 25: U5 puts '.claude' on this card
                assert L[x_][k_].count(".claude") == 2 and "in .claude and whether .claude.json changed" in L[x_][k_]
                continue
            assert bad_ not in L[x_][k_], (x_, k_, bad_)''')
# ---- check 24's T1-T9 final checks
r('''a_at_ = w17f_.index("After-record, taken right after this check ends")''',
  '''a_at_ = w17f_.index("After-record, taken only after the switch-back")  # check 25: U1 (b)''')
r('''assert r703f_.count(R703_PC_ADD24) == 1 and "remove those only with his yes in that same list, and nothing else" in \\
    R703_PC_ADD24 and TRACE24 in R703_PC_ADD24''',
  '''assert r703f_.count(R703_PC_ADD25) == 1 and "remove those only with his yes in that same list, and nothing else" in \\
    R703_PC_ADD25 and TRACE24 in R703_PC_ADD25  # check 25: U2's step 5b''')
r('''assert "removes only those the owner agrees to" in Q4_NEW24 and "removes only the entries you agree to" in Q9_CC_NEW24
assert "remove only the entries you agree to" in PQ4_NEW24 and "remove only the entries you agree to" in CC_FILES24''',
  '''assert "removes only those the check made, and only with the owner's yes" in Q4_NEW25 and \\
    "removes only the entries that check made, and only if you agree" in Q9_CC_NEW25  # check 25: U2's rule
assert "remove only the entries that check made, and only if you agree" in PQ4_END25 and \\
    "remove only the entries that check made, and only if you agree" in CC_FILES25  # check 25: U2's rule''')
r('''        assert "claude" not in m_.group(0).lower() or m_.group(0).rstrip(".") in (
            "C:\\\\FrTest\\\\logs\\\\claude-before.txt", "C:\\\\FrTest\\\\logs\\\\claude-after.txt"), (where_, m_.group(0))''',
  '''        assert "claude" not in m_.group(0).lower() or m_.group(0).rstrip(".") in (
            "C:\\\\FrTest\\\\logs\\\\claude-before.txt", "C:\\\\FrTest\\\\logs\\\\claude-after.txt",
            "C:\\\\FrTest\\\\logs\\\\claude-end.txt"), (where_, m_.group(0))  # check 25: R7-03's end record (U2)''')
r('''assert CLAUDE_COPY24 in R703_PC_ADD24 and CLAUDE_COPY24 in R703_BAR_ADD24 and CLAUDE_COPY24 in A_RISK24
assert "never opens, prints or sends" in W17_CC24 and "he deletes it when he has decided, or the session deletes it " \\
    "with his yes" in R703_PC_ADD24''',
  '''assert CLAUDE_COPY24 in R703_PC_ADD25 and CLAUDE_COPY24 in R703_BAR_ADD25 and CLAUDE_COPY24 in A_RISK24  # check 25
assert "never opens, prints or sends" in W17_CC25 and "he deletes it when he has decided, or the session deletes it " \\
    "with his yes" in R703_PC_ADD25  # check 25''')
r('''assert page_src.count(DECIDE24) == 1 and page_src.count(WIN_INTRO24) == 1
assert PQ["Q4"]["why"].endswith(DECIDE24) and PQ["Q9"]["list"][5].endswith(DECIDE24) and DECIDE24 in CC_FILES24''',
  '''assert page_src.count(DECIDE24) == 1 and page_src.count(WIN_INTRO25) == 1  # check 25: U2's Windows intro
assert PQ["Q4"]["why"].endswith(DECIDE24) and PQ["Q9"]["list"][5].endswith(DECIDE24) and DECIDE24 in CC_FILES25''')
r('''assert w17f_.count(W17_SCAN24) == 1 and a_at_ < w17f_.index("Token scan, right after the check") and \\
    "C:\\\\FrTest\\\\home2" in W17_SCAN24 and "new and matches, or its sha256 changed and it matches" in W17_SCAN24
assert I["R6-W17"]["bar"].endswith(W17_BAR_ADD24) and L["R6-W17"]["pass"] == L17_PASS24''',
  '''# check 25 (U3): the prefix scan is the leak test only in the test homes; under .claude the owner's own search for the
# exact token is; both run after the switch-back and the after-record
s7_at_ = w17f_.index("(7) Scans, names only, never content:")
assert a_at_ < s7_at_ < w17f_.index("find-test-token.ps1") and "C:\\\\FrTest\\\\home2" in w17f_[s7_at_:] and \\
    "its matches are recorded as information ('yours'), not as a failure" in w17f_[s7_at_:]
assert "new and matches, or its sha256 changed and it matches" not in w17f_
assert I["R6-W17"]["bar"].endswith(W17_BAR_ADD25) and L["R6-W17"]["pass"] == L17_PASS25  # check 25: U1, U3''')
r('''assert L["R0-04"]["title"] == L004_TITLE24 and I["R0-04"]["feature"] == R004_FEAT24''',
  '''assert L["R0-04"]["title"] == L004_TITLE25 and I["R0-04"]["feature"] == R004_FEAT24  # check 25: U4's title''')
r('''assert I["R6-W07"]["method"].count(W07_S4_24) == 1 and I["R6-W08"]["method"].count(W08_NODOCKER24) == 1''',
  '''assert I["R6-W07"]["method"].count(W07_S4_25) == 1 and I["R6-W08"]["method"].count(W08_NODOCKER24) == 1  # c25''')
r('''OWN_T24 += [PQ["Q1"]["default"], PQ["Q4"]["why"], PQ["Q9"]["question"], CC_FILES24, pr["windows"]["A"]["go"],''',
  '''OWN_T24 += [PQ["Q1"]["default"], PQ["Q4"]["why"], PQ["Q9"]["question"], CC_FILES25, pr["windows"]["A"]["go"],''')
# ---- the docstring
i0_ = s.index('"""Check 24 fix round')
i1_ = s.index('"""\n', i0_ + 3) + 4
assert s[i1_:].startswith("import hashlib")
s = s[:i0_] + part("doc25.txt") + s[i1_:]
