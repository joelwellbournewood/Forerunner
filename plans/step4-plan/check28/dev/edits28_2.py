# dev only: exec'd by edits28_1.py (same globals: s, r, part, D) after x_section28.py is inserted
import re as _re


def rline(prefix, new):
    """Replace the one line of s that starts with prefix by new (new ends with a newline)."""
    global s
    hits = [m for m in _re.finditer(r"(?m)^" + _re.escape(prefix) + r".*\n", s)]
    assert len(hits) == 1, (prefix, len(hits))
    s = s[:hits[0].start()] + new + s[hits[0].end():]


# ---- the replayed rounds on fix27's output: what no longer holds, by name (each is a change of check 27, see below)
rline('from collections import Counter as _C; print("DEVSTART+"', '''# check 28: fix20's start-state checks, run on fix27's output: the same two as on fix22's to fix26's output
GONE_START27 = list(GONE_START26)
assert chk_gone == GONE_START27, chk_gone
''')
rline('from collections import Counter as _C; print("DEV18+"', '''# check 28: fix18's code on fix27's output: the subscription row's how (W4 plan[3] replaced check 18's text)
GONE18_BY_27 = ['owner coverage.rows[subscription].how']
assert sorted(chk_gone) == sorted(SUPERSEDED_BY_19 + GONE18_BY_20 + GONE18_BY_21 + GONE18_BY_22 + GONE18_BY_23
                                  + GONE18_BY_24 + GONE18_BY_25 + GONE18_BY_26 + GONE18_BY_27), chk_gone
''')
for n_ in (19, 20, 21, 22, 23):
    prev_ = {19: "GONE19_BY_20 + GONE19_BY_21 + GONE19_BY_22 + GONE19_BY_23 + GONE19_BY_24 + GONE19_BY_25 + GONE19_BY_26",
             20: "GONE20_IN_20 + GONE20_BY_21 + GONE20_BY_22 + GONE20_BY_23 + GONE20_BY_24 + GONE20_BY_25 + GONE20_BY_26",
             21: "GONE21_IN_21 + GONE21_BY_22 + GONE21_BY_23 + GONE21_BY_24 + GONE21_BY_25 + GONE21_BY_26",
             22: "GONE22_IN_22 + GONE22_BY_23 + GONE22_BY_24 + GONE22_BY_25 + GONE22_BY_26",
             23: "GONE23_IN_23 + GONE23_BY_24 + GONE23_BY_25 + GONE23_BY_26"}[n_]
    rline('from collections import Counter as _C; print("DEV%d+"' % n_,
          '# check 28: check 27 replaced no further check %d text\nGONE%d_BY_27 = []\n'
          'assert sorted(chk_gone) == sorted(%s\n                                  + GONE%d_BY_27), chk_gone\n'
          % (n_, n_, prev_, n_))
rline('from collections import Counter as _C; print("DEV24+"', '''# check 28: fix24's code on fix27's output: the two owner lines W2 and W3 replaced (R0-04's how, R6-W16b's pass)
GONE24_BY_27 = ['owner R6-W16b.pass', 'owner R0-04.how']
assert sorted(chk_gone) == sorted(GONE24_IN_24 + GONE24_BY_25 + GONE24_BY_26 + GONE24_BY_27), chk_gone
''')
rline('from collections import Counter as _C; print("DEV25+"', '''# check 28: fix25's code on fix27's output: R1-17's owner pass (W3 replaced it)
GONE25_BY_27 = ['owner R1-17.pass']
assert sorted(chk_gone) == sorted(GONE25_IN_25 + GONE25_BY_26 + GONE25_BY_27), chk_gone
''')
rline('from collections import Counter as _C; print("DEV26+"', '''# check 28: fix26's code on fix27's output: the texts check 27 replaced (W1, W4: R6-W17's steps (2), (4), (5) and (8)
# and the check-route.cmd paragraph, and fix26's block check on them; W4: R6-W17's owner pass, route A's click 11, route
# C's click 6, the known limit's delete sentence and the card note)
GONE26_BY_27 = ['items[R6-W17].method', 'items[R6-W17].method', 'items[R6-W17].method', 'items[R6-W17].method',
                'fix26 assert: I["R6-W17"]["method"].count(W17_CC26) == 1 and W17_CC26.count(W17_SWITCH26) == 1 and W17_S',
                'owner R6-W17.pass', 'windows.options[A].owner_clicks[10]', 'windows.options[C].owner_clicks[5]',
                'totals.known_limits', 'fix26 set: owner plain-runs.card_note']
assert sorted(chk_gone) == sorted(GONE26_IN_26 + GONE26_BY_27), chk_gone
''')
# ---- fix27's own W1-W4 on fix27's output: the start-state reads are rebuilt so that every check holds
r("chk_try(lambda: (w17_w_ == w17_v_ and w17_w_.count(W17_CC26) == 1), 'fix27 assert: w17_w_ == w17_v_ and "
  "w17_w_.count(W17_CC26) == 1')  # check 26's texts (fix26's output) are the start\n",
  "chk_try(lambda: (w17_w_ == w17_v_ and w17_w_.count(W17_CC26) == 0), 'fix27 assert: w17_w_ == w17_v_ and "
  "w17_w_.count(W17_CC26) == 1')  # check 28: on fix27's output check 26's texts are replaced\n")
r('''chk_try(lambda: (p["windows"]["options"][0]["id"] == "A" and p["windows"]["options"][0]["owner_clicks"][10] == CLICK11_26), ''',
  '''chk_try(lambda: (p["windows"]["options"][0]["id"] == "A" and p["windows"]["options"][0]["owner_clicks"][10] == CLICK11_26.replace(CLICK11_A_OLD27, CLICK11_A27, 1)), ''')  # check 28
r('''chk_try(lambda: (WOPT["C"]["owner_clicks"][5] == C_LAUNCH26), ''',
  '''chk_try(lambda: (WOPT["C"]["owner_clicks"][5] == C_LAUNCH26.replace(C_LAUNCH_A_OLD27, C_LAUNCH_A27, 1).replace(C_LAUNCH_B_OLD27, C_LAUNCH_B27, 1)), ''')  # check 28
r('PASS_OLD27 = {x_: L[x_]["pass"] for x_ in SIX_STOP27}\n',
  'assert all(L[x_]["pass"].endswith(" " + SHORT27) for x_ in SIX_STOP27)  # check 28: fix27\'s output holds W3\'s form\n'
  'PASS_OLD27 = {x_: L[x_]["pass"][:-len(" " + SHORT27)] for x_ in SIX_STOP27}  # check 28: the passes before W3\n')
r('''chk_try(lambda: (CARD_NOTE27 != CARD_NOTE26 and pr["card_note"] == {"R6-W17": CARD_NOTE26}), ''',
  '''chk_try(lambda: (CARD_NOTE27 != CARD_NOTE26 and pr["card_note"] == {"R6-W17": CARD_NOTE27}), ''')  # check 28
r('''chk_try(lambda: (KL_REMOVE26.count(KL_DEL_OLD27) == 1 and t["known_limits"][-1] == KL_REMOVE26 and len(t["known_limits"]) == 6), ''',
  '''chk_try(lambda: (KL_REMOVE26.count(KL_DEL_OLD27) == 1 and t["known_limits"][-1] == KL_REMOVE27 and len(t["known_limits"]) == 6), ''')  # c28
r('print("DEV27", chk_gone)\n', '''# check 28: fix27's own code on fix27's output: every change holds
GONE27_IN_27 = []
assert chk_gone == GONE27_IN_27, chk_gone
''')
# ---- the verification record: v4_fix27 stays as check 27 wrote it; v4_fix28 is added
for a_, b_, old_c, new_c in ((-9, -7, "# check 23-27: v4_fix20 to v4_fix26 follow", "# check 23-28: v4_fix20 to v4_fix27 follow"),
                             (-9, -6, "# check 27: v4_fix21 to v4_fix26 follow", "# check 27, 28: v4_fix21 to v4_fix27 follow"),
                             (-9, -5, "# check 27: v4_fix22 to v4_fix26 follow", "# check 27, 28: v4_fix22 to v4_fix27 follow"),
                             (-9, -4, "# check 24-27", "# check 24-28"), (-9, -3, "# check 25-27", "# check 25-28")):
    hits_ = [m for m in _re.finditer(r'(?m)^assert list\(p\["verification"\]\)\[%d:%d\] == (.*)  %s$'
                                     % (a_, b_, _re.escape(old_c)), s)]
    assert len(hits_) == 1, (a_, b_)
    s = s[:hits_[0].start()] + 'assert list(p["verification"])[%d:%d] == %s  %s' % (a_ - 1, b_ - 1, hits_[0].group(1), new_c) \
        + s[hits_[0].end():]
r('''assert list(p["verification"])[-9:-2] == ["v4_fix18", "v4_fix19", "v4_fix20", "v4_fix21", "v4_fix22", "v4_fix23",''',
  '''assert list(p["verification"])[-10:-3] == ["v4_fix18", "v4_fix19", "v4_fix20", "v4_fix21", "v4_fix22", "v4_fix23",''')
r('''assert list(p["verification"])[-9:-1] == ["v4_fix18", "v4_fix19", "v4_fix20", "v4_fix21", "v4_fix22", "v4_fix23",''',
  '''assert list(p["verification"])[-10:-2] == ["v4_fix18", "v4_fix19", "v4_fix20", "v4_fix21", "v4_fix22", "v4_fix23",''')
r('''assert list(p["verification"])[-9:] == ["v4_fix18", "v4_fix19", "v4_fix20", "v4_fix21", "v4_fix22", "v4_fix23",
                                        "v4_fix24", "v4_fix25", "v4_fix26"]
''', '''assert list(p["verification"])[-10:-1] == ["v4_fix18", "v4_fix19", "v4_fix20", "v4_fix21", "v4_fix22", "v4_fix23",
                                          "v4_fix24", "v4_fix25", "v4_fix26"]  # check 28: v4_fix27 follows
''')
r('p["verification"]["v4_fix27"] = {\n', 'V27_NOW = {  # check 28: fix27\'s record, rebuilt from the same constants\n')
END27 = '''assert list(p["verification"])[-10:] == ["v4_fix18", "v4_fix19", "v4_fix20", "v4_fix21", "v4_fix22", "v4_fix23",
                                         "v4_fix24", "v4_fix25", "v4_fix26", "v4_fix27"]
'''
i0 = s.index('V27_NOW = {')
i1 = s.index(END27, i0)
s = s[:i1] + (part("xrec28.py") if os.path.exists(os.path.join(D, "xrec28.py")) else "raise SystemExit('DEV no xrec28')\n") + s[i1 + len(END27):]
if os.path.exists(os.path.join(D, "edits28_3.py")):
    exec(open(os.path.join(D, "edits28_3.py")).read())
