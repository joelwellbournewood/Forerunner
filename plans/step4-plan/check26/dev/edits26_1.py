"""dev only: edits that turn fix25.py's converted copy into fix26.py (in place)."""
import os, sys
f = sys.argv[1]
s = open(f).read()
D = os.path.dirname(os.path.abspath(__file__))


def r(old, new, cnt=1):
    global s
    assert s.count(old) == cnt, (old[:100], s.count(old))
    s = s.replace(old, new)


def part(name):
    return open(os.path.join(D, name)).read()


r('B = os.path.join(P, "check25", "backup")', 'B = os.path.join(P, "check26", "backup")')
r('''    "plan.v4.json": "51e3f4dfd68a224077893c6b101e6dd4",
    "gen_page.py": "9d34eab918f835ccd3b70d430de09343",
    "gen_v4_md.py": "8ddbf3ddbd0aba3e4d008e9fde718a7b",
    "step4-test-plan.r24.html": "0099829989839107cc93329c75c7bc91",
    "owner/coverage.json": "ed714c87306270fe2d5582c7db355f94",
    "owner/items-0.json": "8cf8761279b0f185946054ca90fab2c0",
    "owner/items-1.json": "7f77012cd010f88d72d526723ec76750",
    "owner/items-2.json": "302cd54749d59a84580c07e794a90585",
    "owner/plain-cut-order.json": "7c3b4cf30332e6224d33c6b4c68e8349",
    "owner/plain-fixes.json": "117a4e0f10b259ec7261adec708e6ac9",
    "owner/plain-questions.json": "ef1422343cfd2486960bef9c2f541abc",
    "owner/plain-runs.json": "c6dbae2b22500a5404be85b6db37a45d",
    "owner/revise-summary.json": "9973880ec60e240c3fcffad3eddbdb94",
    "owner/revise-summary.raw.json": "2eb15c1cb2430ae9e8434d0b3a234e66",''', '''    "plan.v4.json": "bee913377e8d2478e490269cbd8ce19f",
    "gen_page.py": "24ca046356d7ab402bccf23bee7c738c",
    "gen_v4_md.py": "8ddbf3ddbd0aba3e4d008e9fde718a7b",
    "step4-test-plan.r25.html": "f9c3a94f1a49b49c4c4302fdf50640f2",
    "owner/coverage.json": "ed714c87306270fe2d5582c7db355f94",
    "owner/items-0.json": "421c5a3b1c6a09db3507f28195c6982a",
    "owner/items-1.json": "5241eea304527884208b25b0944c8a72",
    "owner/items-2.json": "34271f74410afa0660fca420c30199b1",
    "owner/plain-cut-order.json": "7c3b4cf30332e6224d33c6b4c68e8349",
    "owner/plain-fixes.json": "117a4e0f10b259ec7261adec708e6ac9",
    "owner/plain-questions.json": "019ef477ac05179ba4a3cf33c1294f53",
    "owner/plain-runs.json": "c6dbae2b22500a5404be85b6db37a45d",
    "owner/revise-summary.json": "3e1bdf48b11132b250c542effd263882",
    "owner/revise-summary.raw.json": "aa6fc2af1e45206c3dbe6ae091c58ee3",''')
r('''    """A plain assert of fix18's to fix24's code, run in check-only mode (an error counts as gone)."""''',
  '''    """A plain assert of fix18's to fix25's code, run in check-only mode (an error counts as gone)."""''')
# ---- the state this round starts from: fix25's output
r('''          "ppr": 65.85, "margin": 7.15, "outer": 28.95}  # check 25: fix24's figures''',
  '''          "ppr": 65.85, "margin": 7.15, "outer": 28.95}  # check 25: fix24's figures; check 26: fix25's (the same)''')
r('''assert list(p["verification"].keys())[-7:] == ["v4_fix18", "v4_fix19", "v4_fix20", "v4_fix21", "v4_fix22",
                                               "v4_fix23", "v4_fix24"]  # check 24; check 25''',
  '''assert list(p["verification"].keys())[-8:] == ["v4_fix18", "v4_fix19", "v4_fix20", "v4_fix21", "v4_fix22",
                                               "v4_fix23", "v4_fix24", "v4_fix25"]  # check 24; check 25; check 26''')
r('''assert (RUNS["R6"]["usd"], RUNS["R6"]["optional_usd"], RUNS["R6"]["stop_at_usd"]) == (7.15, 0.5, 10.0)  # check 25''',
  '''assert (RUNS["R6"]["usd"], RUNS["R6"]["optional_usd"], RUNS["R6"]["stop_at_usd"]) == (7.15, 0.5, 10.0)  # check 25; 26''')
r('assert len(p["draft_items"]) == 54  # check 24: R0-04 went firm in check 23; check 25: unchanged\n',
  'assert len(p["draft_items"]) == 54  # check 24: R0-04 went firm in check 23; check 25, check 26: unchanged\n')
# ---- the replayed rounds on fix25's output: their lists of what no longer holds (named in edits26_2.py)
r('assert chk_gone == GONE_START24, chk_gone\n', 'print("DEVSTART", chk_gone)\n')
r('''assert sorted(chk_gone) == sorted(SUPERSEDED_BY_19 + GONE18_BY_20 + GONE18_BY_21 + GONE18_BY_22 + GONE18_BY_23
                                  + GONE18_BY_24), chk_gone
''', 'print("DEV18", chk_gone)\n')
r('assert sorted(chk_gone) == sorted(GONE19_BY_20 + GONE19_BY_21 + GONE19_BY_22 + GONE19_BY_23 + GONE19_BY_24), chk_gone\n',
  'print("DEV19", chk_gone)\n')
r('assert sorted(chk_gone) == sorted(GONE20_IN_20 + GONE20_BY_21 + GONE20_BY_22 + GONE20_BY_23 + GONE20_BY_24), chk_gone\n',
  'print("DEV20", chk_gone)\n')
r('assert sorted(chk_gone) == sorted(GONE21_IN_21 + GONE21_BY_22 + GONE21_BY_23 + GONE21_BY_24), chk_gone\n',
  'print("DEV21", chk_gone)\n')
r('assert sorted(chk_gone) == sorted(GONE22_IN_22 + GONE22_BY_23 + GONE22_BY_24), chk_gone\n', 'print("DEV22", chk_gone)\n')
r('assert sorted(chk_gone) == sorted(GONE23_IN_23 + GONE23_BY_24), chk_gone\n', 'print("DEV23", chk_gone)\n')
r('''assert chk_gone == GONE24_IN_24, chk_gone
chk_gone.clear()
log = log_real
rep, setv, setl, repl, page_rep = REAL_HELPERS
# @@U_START@@
''', '''print("DEV24", chk_gone)
chk_gone.clear()
# check 26: fix25's U1-U5 below also run in check-only mode on fix25's output (the backup copies); log stays silenced
''')
r("# check 25: U1-U5 (real helpers: every old text is asserted before it is replaced). No change here adds a model call:\n",
  "# check 25: U1-U5 (check 26: run in check-only mode on fix25's output; its asserts wrapped in chk_try). No change here\n"
  "# adds a model call:\n")
# the calls whose old value is read from the current state: in check-only mode they read the state before check 25
r('''R6_STOPS_OLD25 = list(RUNS["R6"]["stops"])
''', '''R6_STOPS_OLD25 = list(RUNS["R6"]["stops"])[:-1]  # check 26: fix25's output already ends with R6_STOP5_25 (checked below)
''')
r('''C_CLICKS_OLD25 = list(WOPT["C"]["owner_clicks"])
''', '''C_CLICKS_OLD25 = list(WOPT["C"]["owner_clicks"][:5]) + ["6." + WOPT["C"]["owner_clicks"][6][2:]]  # check 26: fix25's
# output already holds check 25's click 6 and the old click 6 as click 7; the old list is rebuilt from them (checked below)
''')
r('''chk_try(lambda: (I["R6-W02"]["method"].endswith(W02_TAIL25)), 'fix25 assert: I["R6-W02"]["method"].endswith(W02_TAIL25)')''',
  '''chk_try(lambda: (I["R6-W02"]["method"].endswith(W02_TAIL25 + W02_PATTERNS25)), 'fix25 assert: I["R6-W02"]["method"].endswith(W02_TAIL25)')
# check 26: fix25's output already ends with the pattern paragraph, so the tail is read with it''')
# the end of the replayed U section: real helpers again, then check 26's V1-V6
r("# ---- end of check 25's U1-U5 ----\n", '''# ---- end of check 25's U1-U5 (check-only on fix25's output) ----
print("DEV25", chk_gone)
chk_gone.clear()
log = log_real
rep, setv, setl, repl, page_rep = REAL_HELPERS
# @@V_START@@
''' + part("v_section26.py") + "# ---- end of check 26's V1-V6 ----\n")
if os.path.exists(os.path.join(D, "edits26_2.py")):
    exec(open(os.path.join(D, "edits26_2.py")).read())
open(f, "w").write(s)
