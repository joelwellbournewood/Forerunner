# dev only: exec'd at the end of edits26_2.py: fix25's final checks that pin wording V1-V6 replace (each named in
# EARLIER_CHANGED26, vrec26.py)
r('''assert I["R7-03"]["platform"] == "linux, windows" and \\
    (WIN["R7-03"]["A"], WIN["R7-03"]["C"], WIN["R7-03"]["B"]) == ("yes", "yes", "excluded (hard rules)")''',
  '''assert I["R7-03"]["platform"] == "linux, windows" and \\
    (WIN["R7-03"]["A"], WIN["R7-03"]["C"], WIN["R7-03"]["B"]) == ("yes", "yes, with the launcher",
                                                               "excluded (hard rules)")  # check 26: route C (V5)''')
r('''assert len(cl_) == 12 and [int(c.split(".")[0]) for c in cl_] == list(range(1, 13)) and cl_[10] == CLICK11_25  # c25''',
  '''assert len(cl_) == 12 and [int(c.split(".")[0]) for c in cl_] == list(range(1, 13)) and cl_[10] == CLICK11_26  # c26''')
r('''    assert words(ln["how"]) <= 35 and words(ln["pass"]) <= 35, (x, words(ln["how"]), words(ln["pass"]))''',
  '''    assert words(ln["how"]) <= lim26(x, "how") and words(ln["pass"]) <= lim26(x, "pass"), \\
        (x, words(ln["how"]), words(ln["pass"]))  # check 26: 45 for R7-03's card only (V5 page[6])''')
r('''assert R703_NEW.count(R703_PC_ADD24) == 1 and R703_NEW.count(R703_STEP2_24) == 1  # check 25
assert I["R7-03"]["method"] == R703_NEW.replace(R703_PC_ADD24, R703_PC_ADD25, 1)''',
  '''assert R703_NEW.count(R703_PC_ADD25) == 1 and R703_NEW.count(R703_STEP2_24) == 1  # check 26: fix25's text
assert I["R7-03"]["method"] == R703_NEW  # check 26: R703_NEW is check 25's text; V1-V6 leave R7-03's method as it is''')
r('''assert RUNS["R6"]["stops"][5] == R6_STOP5_25  # check 25: U1 (c)'s stop is the sixth''',
  '''assert RUNS["R6"]["stops"][5] == R6_STOP5_26  # check 25: U1 (c)'s stop is the sixth; check 26: V1/V3's words''')
r('''assert PQ["Q9"]["list"][5] == CC_FILES25 and len(PQ["Q9"]["list"]) == len(Q9_LIST_OLD23)''',
  '''assert PQ["Q9"]["list"][5] == CC_FILES25 and len(PQ["Q9"]["list"]) == len(Q9_LIST_OLD23) + 1  # check 26: V5's token''')
r('''    R6_SETUP_ADD24.replace(R6_SETUP_OLD25, R6_SETUP_NEW25))  # check 24, T1/T2; check 25''',
  '''    R6_SETUP_ADD24.replace(R6_SETUP_OLD25, R6_SETUP_NEW25).replace(R6_SETUP_OLD26, R6_SETUP26))  # c24 T1/T2; c25; c26 V1''')
r('''assert w20_.count(W20_ITEM25) == 1 and w20_.endswith(W20_RECORD25)  # check 24, T1/T2; check 25''',
  '''assert w20_.count(W20_ITEM25.replace(W20_TOKEN_OLD26, W20_TOKEN26)) == 1 and w20_.endswith(W20_RECORD25)  # c24; c25; c26 V1''')
r('''PQ4_END25 = " " + PQ4_SWITCH25 + PQ4_WHY_ADD23''', '''PQ4_END25 = " " + PQ4_SWITCH26 + PQ4_WHY_ADD23''')
r('''assert I["R6-W17"]["bar"].endswith(W17_BAR_ADD25) and L["R6-W17"]["pass"] == L17_PASS25  # check 25: U1, U3''',
  '''assert I["R6-W17"]["bar"].endswith(W17_BAR_ADD26) and L["R6-W17"]["pass"] == L17_PASS26  # check 25: U1, U3; c26 V1, V5''')
r('''assert t["known_limits"][-1] == KL_DOCKER24 and len(t["known_limits"]) == 5''',
  '''assert t["known_limits"][-2] == KL_DOCKER24 and t["known_limits"][-1] == KL_REMOVE26 and len(t["known_limits"]) == 6  # c26''')
r('''assert clicks_a_[10] == CLICK11_25 and "not during set-up" in CLICK11_25 and "when this session says that check is " \\
    "next" in CLICK11_25 and "never in chat" in CLICK11_25''',
  '''assert clicks_a_[10] == CLICK11_26 and "not during set-up" in CLICK11_26 and "when this session says that check is " \\
    "next" in CLICK11_26 and "never in chat" in CLICK11_26  # check 26: V4/V5's click 11''')
r('''"(4) One small coder task", "(5) Switch-back, right after that task:",''',
  '''"(4) One small coder task", "(5) Switch-back, right after that task " + SECOND_TASK26 + ":",  # check 26''')
r('''assert RUNS["R6"]["stops"][5] == R6_STOP5_25 and "stop R6 and ask the owner" in R6_STOP5_25''',
  '''assert RUNS["R6"]["stops"][5] == R6_STOP5_26 and "stop R6 and ask the owner" in R6_STOP5_26  # check 26: V1/V3''')
r('''assert LEAD_BAR25 in I["R6-W17"]["bar"] and I["R6-W17"]["bar"].count(W17_BAR_ADD25) == 1
assert I["R6-W17"]["method"].count("So after the check " + LEAD_BAR25 + " (step (8) below).") == 1
assert "the subscription token in the test profile (Credential Manager, forerunner-step4), saved only inside R6-W17" \\
    in I["R6-W20"]["method"]
assert "'API key only'" in L["R6-W17"]["how"] and "'API key only'" in L["R6-W17"]["pass"] and \\
    "the next task uses the key" in L["R6-W17"]["pass"]
assert PQ["Q4"]["why"].count(PQ4_SWITCH25) == 1 and Q["Q4"]["why"].count(Q4_KEPT25) == 1
assert "'API key only'" in CLICK11_25 and "remove the token from the test profile" in CLICK11_25
assert RUNS["R6"]["setup"].endswith(R6_SETUP_NEW25) and "On Windows the subscription is used only inside R6-W17" in \\
    R6_SETUP_NEW25''',
  '''# check 26: V1 names the profile in use and the newest line after the switch-back; each pin is now check 26's text
assert LEAD_BAR25 == LEAD_BAR_OLD26 and LEAD_BAR25 not in I["R6-W17"]["bar"] + I["R6-W17"]["method"]
assert LEAD_BAR26 in I["R6-W17"]["bar"] and I["R6-W17"]["bar"].count(W17_BAR_ADD26) == 1
assert I["R6-W17"]["method"].count("So after the check " + LEAD_BAR26 + " (step (8) below).") == 1
assert I["R6-W20"]["method"].count(W20_TOKEN26) == 1 and "saved only inside R6-W17" in W20_TOKEN26
assert "'API key only'" in L["R6-W17"]["how"] and "'API key only'" in L["R6-W17"]["pass"] and \\
    "next task uses it" in L["R6-W17"]["pass"]
assert PQ["Q4"]["why"].count(PQ4_SWITCH26) == 1 and Q["Q4"]["why"].count(Q4_KEPT26) == 1
assert "'API key only'" in CLICK11_26 and "remove the token from the test profile in use" in CLICK11_26
R6_SETUP_NOW26 = R6_SETUP_NEW25.replace(R6_SETUP_OLD26, R6_SETUP26)
assert RUNS["R6"]["setup"].endswith(R6_SETUP_NOW26) and "On Windows the subscription is used only inside R6-W17" in \\
    R6_SETUP_NOW26''')
r('''        assert s_[m_.start():].startswith(SCAN25), (where_, s_[m_.start():m_.start() + 80])''',
  '''        assert s_[m_.start():].startswith(SCAN26), (where_, s_[m_.start():m_.start() + 80])  # check 26: /i (V5)''')
r('''assert sum(s_.count(SCAN25) for _, s_ in ALL25) == 4  # R6-W02's two, R6-W17's two''',
  '''assert sum(s_.count(SCAN26) for _, s_ in ALL25) == 4  # R6-W02's two, R6-W17's two (check 26: with /i)''')
r('''    I["R6-W02"]["method"] and I["R6-W02"]["method"].endswith(W02_PATTERNS25)''',
  '''    I["R6-W02"]["method"] and I["R6-W02"]["method"].endswith(W02_PATTERNS26)  # check 26: V5's why /i''')
r('''assert L["R7-03"]["how"] == L703_HOW25 and L["R7-03"]["pass"] == L703_PASS25''',
  '''assert L["R7-03"]["how"] == L703_HOW25 and L["R7-03"]["pass"] == L703_PASS26  # check 26: V5 page[6]''')
r('''assert L703_PASS25.endswith("you saw the list; only entries you agreed to are gone; every other entry is untouched.")''',
  '''assert L703_PASS26.endswith("you saw the list; only agreed entries are gone, the rest untouched.")  # check 26''')
r('''OWN_T25 = [CLICK11_25, C_LAUNCH25, PQ4_SWITCH25, OWN_RULE25, WIN_RULE25, CC_FILES25, L17_HOW25, L17_PASS25,
           L703_HOW25, L703_PASS25, L117_PASS25''',
  '''OWN_T25 = [CLICK11_26, C_LAUNCH26, PQ4_SWITCH26, OWN_RULE25, WIN_RULE25, CC_FILES25, L17_HOW26, L17_PASS26,
           L703_HOW25, L703_PASS26, L117_PASS25''')  # check 26: V1-V5's owner texts
r('''for x_, k_, lim_ in (("R6-W17", "how", 35), ("R6-W17", "pass", 35), ("R7-03", "how", 35), ("R7-03", "pass", 35),''',
  '''for x_, k_, lim_ in (("R6-W17", "how", 35), ("R6-W17", "pass", 35), ("R7-03", "how", 35), ("R7-03", "pass", 45),''')
r('''assert W02_HOME2.replace(W02_A_OLD25, W02_A25, 1) in I["R6-W02"]["method"] and "forerunner-step4b" in \\
    I["R6-W02"]["bar"]  # check 25: the search reads the pattern file (U3)''',
  '''assert W02_HOME2.replace(W02_A_OLD25, W02_A26, 1) in I["R6-W02"]["method"] and "forerunner-step4b" in \\
    I["R6-W02"]["bar"]  # check 25: the search reads the pattern file (U3); check 26: with /i (V5)''')
r('''    assert words(L[x_]["how"]) <= 35 and words(L[x_]["pass"]) <= 35 and words(L[x_]["title"]) <= 12, x_''',
  '''    assert words(L[x_]["how"]) <= lim26(x_, "how") and words(L[x_]["pass"]) <= lim26(x_, "pass") and \\
        words(L[x_]["title"]) <= 12, x_  # check 26: 45 for R7-03's card only (V5 page[6])''', 4)
r('''assert json.loads(KEEP["plain-runs other"]) == {k: v for k, v in pr.items()
                                                if k not in ("before_check", "plain", "calendar", "windows")}''',
  '''assert json.loads(KEEP["plain-runs other"]) == {k: v for k, v in pr.items() if k not in (
    "before_check", "plain", "calendar", "windows", "card_note")}  # check 26: card_note is new (V6)''')
r('''    [x_ for j_, x_ in enumerate(R6_STOPS_BEFORE22) if j_ not in (2, 4)]  # check 24: stop 2 is T8's; check 25: 5 is U1's''',
  '''    [x_ for j_, x_ in enumerate(R6_STOPS_BEFORE22) if j_ not in (2, 4, 5)]  # check 24: stop 2 is T8's; check 25: 5 is
# U1's; check 26: the replayed fix22 read its 'before' stops from fix25's output, which already holds a sixth stop''')
r('''assert w17_.count(W17_CC25) == 1 and "%USERPROFILE%\\\\.claude and %USERPROFILE%\\\\.claude.json" in w17_ and \\
    w17_.index(W17_CC25) < w17_.index("Source steps (map-windows.json W-17):")  # check 24, T1; check 25''',
  '''assert w17_.count(W17_CC26) == 1 and "%USERPROFILE%\\\\.claude and %USERPROFILE%\\\\.claude.json" in w17_ and \\
    w17_.index(W17_CC26) < w17_.index("Source steps (map-windows.json W-17):")  # check 24, T1; check 25; check 26: V1-V6''')
r('''    assert have_ in W17_CC25, have_''', '''    assert have_ in W17_CC26, have_  # check 26: the block as V1-V6 leave it''')
r('''assert "never opens, prints or sends" in W17_CC25 and''', '''assert "never opens, prints or sends" in W17_CC26 and''')
# the docstring for this round
a_doc_ = s.index('"""Check 25 fix round')
b_doc_ = s.index('"""\nimport hashlib') + len('"""\n')
assert a_doc_ < b_doc_ < 6000
s = s[:a_doc_] + open(os.path.join(D, "doc26.txt")).read() + s[b_doc_:]
