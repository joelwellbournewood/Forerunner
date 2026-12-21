# dev only: exec'd by edits27_2.py: the earlier final checks that pin what W1-W4 replace (each named in
# EARLIER_CHANGED27, wrec27.py)
r('assert len(cl_) == 12 and [int(c.split(".")[0]) for c in cl_] == list(range(1, 13)) and cl_[10] == CLICK11_26  # c26',
  'assert len(cl_) == 12 and [int(c.split(".")[0]) for c in cl_] == list(range(1, 13)) and cl_[10] == CLICK11_27  # c26; c27')
r('''    assert words(ln["title"]) <= 12, (x, ln["title"])
    assert words(ln["how"]) <= lim26(x, "how") and words(ln["pass"]) <= lim26(x, "pass"), \\
        (x, words(ln["how"]), words(ln["pass"]))  # check 26: 45 for R7-03's card only (V5 page[6])''',
  '''    assert words(ln["title"]) <= lim27(x, "title"), (x, ln["title"])  # check 27: 18 for R6-W17's title (W4)
    assert words(ln["how"]) <= lim27(x, "how") and words(ln["pass"]) <= lim27(x, "pass"), \\
        (x, words(ln["how"]), words(ln["pass"]))  # check 26: 45 for R7-03's card only (V5 page[6]); check 27: LIM27''')
r('''    assert words(L[x_]["how"]) <= lim26(x_, "how") and words(L[x_]["pass"]) <= lim26(x_, "pass") and \\
        words(L[x_]["title"]) <= 12, x_  # check 26: 45 for R7-03's card only (V5 page[6])
''', '''    assert words(L[x_]["how"]) <= lim27(x_, "how") and words(L[x_]["pass"]) <= lim27(x_, "pass") and \\
        words(L[x_]["title"]) <= lim27(x_, "title"), x_  # check 26: 45 for R7-03's card only; check 27: LIM27
''', 4)
r('L["R6-W16b"]["pass"] == L16B_PASS24 and (L["R6-W16b"]["cost_usd"], L["R6-W16b"]["status"]) == (1.0, "draft")',
  'L["R6-W16b"]["pass"] == L16B_PASS27 and (L["R6-W16b"]["cost_usd"], L["R6-W16b"]["status"]) == (1.0, "draft")')
r('assert (L["R6-W16b"]["how"], L["R6-W16b"]["pass"]) == (W16B_HOW23, L16B_PASS24)  # check 22; check 23, S8; check 24',
  'assert (L["R6-W16b"]["how"], L["R6-W16b"]["pass"]) == (W16B_HOW23, L16B_PASS27)  # check 22; check 23, S8; check 24; c27')
r('assert (L["R6-W16b"]["how"], L["R6-W16b"]["pass"]) == (W16B_HOW23, L16B_PASS24)  # check 22; check 23; check 24 (T9)',
  'assert (L["R6-W16b"]["how"], L["R6-W16b"]["pass"]) == (W16B_HOW23, L16B_PASS27)  # check 22-24 (T9); check 27 (W3)')
r('assert SUB_ROW["how"] == SUB_ROW_HOW and words(SUB_ROW_HOW) <= 30 and words(SETUP_ROW["how"]) <= 30',
  'assert SUB_ROW["how"] == SUB_HOW27 and words(SUB_HOW27) <= 30 and words(SETUP_ROW["how"]) <= 30  # check 27: W4 plan[3]')
r('assert words(L["R6-W16b"]["how"]) <= 35 and words(L["R6-W16b"]["pass"]) <= 35\n',
  'assert words(L["R6-W16b"]["how"]) <= 35 and words(L["R6-W16b"]["pass"]) <= lim27("R6-W16b", "pass")  # check 27: W3\n')
r('''assert L["R0-04"]["how"] == L004_HOW24 and "pass two saved no key or sign-in" in L004_PASS24 and \\''',
  '''assert L["R0-04"]["how"] == L004_HOW27 and "pass two saved no key or sign-in" in L004_PASS24 and \\''')  # c27: W2
r('assert (L["R0-04"]["how"], L["R0-04"]["pass"]) == (L004_HOW24, L004_PASS24)  # check 24, T9: the first pass\'s fault',
  'assert (L["R0-04"]["how"], L["R0-04"]["pass"]) == (L004_HOW27, L004_PASS24)  # check 24, T9: the first pass\'s fault; c27 W2')
r('''assert w17_.count(W17_CC26) == 1 and "%USERPROFILE%\\\\.claude and %USERPROFILE%\\\\.claude.json" in w17_ and \\
    w17_.index(W17_CC26) < w17_.index("Source steps (map-windows.json W-17):")  # check 24, T1; check 25; check 26: V1-V6''',
  '''assert w17_.count(W17_CC27) == 1 and "%USERPROFILE%\\\\.claude and %USERPROFILE%\\\\.claude.json" in w17_ and \\
    w17_.index(W17_CC27) < w17_.index("Source steps (map-windows.json W-17):")  # check 24-26; check 27: W1, W4''')
r('    assert have_ in W17_CC26, have_  # check 26: the block as V1-V6 leave it',
  '    assert have_ in W17_CC27, have_  # check 26: the block as V1-V6 leave it; check 27: as W1 and W4 leave it')
r('L["R6-W17"]["pass"] == L17_PASS26  # check 25: U1, U3; c26 V1, V5',
  'L["R6-W17"]["pass"] == L17_PASS27  # check 25: U1, U3; c26 V1, V5; c27 W4')
r('t["known_limits"][-1] == KL_REMOVE26 and len(t["known_limits"]) == 6  # c26',
  't["known_limits"][-1] == KL_REMOVE27 and len(t["known_limits"]) == 6  # c26; c27 W4')
r('assert L["R6-W16b"]["pass"] == L16B_PASS24 and "(if the check was started again, the new task\'s)" in L16B_PASS24',
  'assert L["R6-W16b"]["pass"] == L16B_PASS27 and "(if the check was started again, the new task\'s)" in L16B_PASS27  # c27')
r('assert L["R0-04"]["how"] == L004_HOW24 and "a sign-in placeholder was saved and Start was refused at no cost" in L004_HOW24',
  'assert L["R0-04"]["how"] == L004_HOW27 and "a sign-in placeholder went to Anthropic and was refused, 0 tokens, 0 cost" '
  'in L004_HOW27  # check 27: W2 corrects \'Start was refused\'')
r('''assert clicks_a_[10] == CLICK11_26 and "not during set-up" in CLICK11_26 and "when this session says that check is " \\
    "next" in CLICK11_26 and "never in chat" in CLICK11_26  # check 26: V4/V5's click 11''',
  '''assert clicks_a_[10] == CLICK11_27 and "not during set-up" in CLICK11_27 and "when this session says that check is " \\
    "next" in CLICK11_27 and "never in chat" in CLICK11_27  # check 26: V4/V5's click 11; check 27: W4 page[5]''')
r('assert L["R1-17"]["pass"] == L117_PASS25 and L117_PASS25.startswith(',
  'assert L["R1-17"]["pass"] == L117_PASS27 and L117_PASS25.startswith(  # check 27: W3 (L117_PASS27)')
r('assert w17n_.count(W17_CC26) == 1 and W17_CC26.count(W17_DEL26) == 1 and W17_CC26.count(W17_LOG26) == 1',
  'assert w17n_.count(W17_CC27) == 1 and W17_CC27.count(W17_DEL27) == 1 and W17_CC27.count(W17_LOG27) == 1  # c27')
r('assert clc_[5] == C_LAUNCH26 and C_LAUNCH26.count("check-route.cmd") == 1',
  'assert clc_[5] == C_LAUNCH27 and C_LAUNCH27.count("check-route.cmd") == 1')  # check 27: W1, W4
r('assert cla_[10] == CLICK11_26 and CLICK11_26.endswith(LEAD_V4_26)',
  'assert cla_[10] == CLICK11_27 and CLICK11_27.endswith(LEAD_V4_26)  # check 27: W4 page[5]')
r('assert pr["card_note"] == {"R6-W17": CARD_NOTE26}', 'assert pr["card_note"] == {"R6-W17": CARD_NOTE27}  # check 27: W4 page[4]')
r('assert at_v5_ == sorted(at_v5_) and L["R6-W17"]["pass"] == L17_PASS26 and words(L17_PASS26) <= 35',
  'assert at_v5_ == sorted(at_v5_) and L["R6-W17"]["pass"] == L17_PASS27 and words(L17_PASS26) <= 35  # c27: W4')
r('''assert LIM26 == {("R7-03", "how"): 45, ("R7-03", "pass"): 45} and all(
    words(L[x_][k_]) <= lim26(x_, k_) for x_ in L for k_ in ("how", "pass"))
assert [x_ for x_ in L if words(L[x_]["how"]) > 35 or words(L[x_]["pass"]) > 35] == ["R7-03"]''',
  '''assert LIM26 == {("R7-03", "how"): 45, ("R7-03", "pass"): 45} and all(
    words(L[x_][k_]) <= lim27(x_, k_) for x_ in L for k_ in ("how", "pass"))  # check 27: LIM27
assert [x_ for x_ in L if words(L[x_]["how"]) > 35 or words(L[x_]["pass"]) > 35] == [
    x_ for x_ in L if x_ in ("R0-04", "R1-17", "R2-05", "R5b-04", "R5c-07", "R5c-22", "R6-W16b", "R6-W17", "R7-03")]  # c27''')
r('assert t["known_limits"][-1] == KL_REMOVE26 and len(t["known_limits"]) == 6 and',
  'assert t["known_limits"][-1] == KL_REMOVE27 and len(t["known_limits"]) == 6 and')  # check 27: W4 plan[5]
r('assert PQ["Q9"]["list"][5] == CC_FILES25 and len(PQ["Q9"]["list"]) == len(Q9_LIST_OLD23) + 1  # check 26: V5\'s token',
  'assert PQ["Q9"]["list"][5] == CC_FILES25 and len(PQ["Q9"]["list"]) == len(Q9_LIST_OLD23) == 19  # check 26: V5\'s token; '
  'check 27: the replayed fix23 reads its list from fix26\'s output, which already holds that entry')
r('''          "(2) The owner pastes the subscription token in Settings -> Accounts and keys himself.",
          "(3) Settings''', '''          "(2) The owner pastes the subscription token himself, never in chat: in Settings -> Accounts and keys he "
          "presses 'Open the setup assistant'",  # check 27: W4 page[5]
          "(3) Settings''')
r('''assert "'API key only'" in L["R6-W17"]["how"] and "'API key only'" in L["R6-W17"]["pass"] and \\
    "next task uses it" in L["R6-W17"]["pass"]''', '''assert "'API key only'" in L["R6-W17"]["how"] and "'API key only'" in L["R6-W17"]["pass"] and \\
    "the next task uses the key" in L["R6-W17"]["pass"]  # check 27: the lead's pass (W4 plan[4])''')
r('''for x_, k_, lim_ in (("R6-W17", "how", 35), ("R6-W17", "pass", 35), ("R7-03", "how", 35), ("R7-03", "pass", 45),
                     ("R1-17", "pass", 35), ("R0-04", "title", 12)):''',
  '''for x_, k_, lim_ in (("R6-W17", "how", 35), ("R6-W17", "pass", 50), ("R7-03", "how", 35), ("R7-03", "pass", 45),
                     ("R1-17", "pass", 60), ("R0-04", "title", 12)):  # check 27: R6-W17 pass 50, R1-17 pass 60 (W3, W4)''')
r('assert w17n_.count(CHECK_ROUTE26) == 1 and OK26 in CHECK_ROUTE26 and STOP26 in CHECK_ROUTE26 and',
  'assert w17n_.count(CHECK_ROUTE27) == 1 and OK26 in CHECK_ROUTE27 and STOP26 in CHECK_ROUTE27 and')  # check 27: W1
r('''    t["known_limits"][:-1] == PB26["totals"]["known_limits"]
''', '''    t["known_limits"][:-1] == PB26["totals"]["known_limits"][:-1]  # check 27: the backup is fix26's output (six lines)
''')
r('assert cov == load(os.path.join(B, "owner", "coverage.json"))  # coverage rows, counts and by_area unchanged',
  '''COV_B27 = load(os.path.join(B, "owner", "coverage.json"))  # check 27: only the subscription row's how changes (W4)
assert [r_["feature"] for r_ in cov["rows"] if r_ not in COV_B27["rows"]] == ["Pay through your Claude subscription"]
assert {k_: v_ for k_, v_ in cov.items() if k_ != "rows"} == {k_: v_ for k_, v_ in COV_B27.items() if k_ != "rows"}
assert [{k_: v_ for k_, v_ in r_.items() if k_ != "how"} for r_ in cov["rows"]] == \\
    [{k_: v_ for k_, v_ in r_.items() if k_ != "how"} for r_ in COV_B27["rows"]]  # counts and by_area unchanged''')
# the docstring for this round
a_doc_ = s.index('"""Check 26 fix round')
b_doc_ = s.index('"""\nimport hashlib') + len('"""\n')
assert a_doc_ < b_doc_ < 6000
s = s[:a_doc_] + open(os.path.join(D, "doc27.txt")).read() + s[b_doc_:]
# the files W1-W4 leave as they were are written byte for byte as the backup holds them (check 27)
r('''# unchanged files are written byte for byte as the backup holds them
for name_ in ("owner/plain-cut-order.json",):''', '''# unchanged files are written byte for byte as the backup holds them (check 27: every file W1-W4 leave as it was)
for name_ in ("owner/plain-cut-order.json", "owner/plain-questions.json", "owner/plain-fixes.json",
              "owner/revise-summary.json", "owner/revise-summary.raw.json", "gen_page.py"):''')
