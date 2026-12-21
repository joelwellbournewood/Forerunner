"""dev only: edits that turn fix26.py's converted copy into fix27.py (in place)."""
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


r('B = os.path.join(P, "check26", "backup")', 'B = os.path.join(P, "check27", "backup")')
r('''    "plan.v4.json": "bee913377e8d2478e490269cbd8ce19f",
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
    "owner/revise-summary.raw.json": "aa6fc2af1e45206c3dbe6ae091c58ee3",''', '''    "plan.v4.json": "a56221a43b7213c78cc0bd6096981c5a",
    "gen_page.py": "7852a075110e853ddf073b9962d7c4bd",
    "gen_v4_md.py": "8ddbf3ddbd0aba3e4d008e9fde718a7b",
    "step4-test-plan.r26.html": "39d0201847b3245427ac8bb83ec87ed2",
    "owner/coverage.json": "ed714c87306270fe2d5582c7db355f94",
    "owner/items-0.json": "421c5a3b1c6a09db3507f28195c6982a",
    "owner/items-1.json": "52e5c776146dabdf194551511d853031",
    "owner/items-2.json": "1828323f6d75ad02f80703b0c24649cc",
    "owner/plain-cut-order.json": "7c3b4cf30332e6224d33c6b4c68e8349",
    "owner/plain-fixes.json": "117a4e0f10b259ec7261adec708e6ac9",
    "owner/plain-questions.json": "98005340fbb1ee3eac37b22ea18cb28d",
    "owner/plain-runs.json": "b5fbd9ded4776e87e2b7a36de104d1c1",
    "owner/revise-summary.json": "3e1bdf48b11132b250c542effd263882",
    "owner/revise-summary.raw.json": "aa6fc2af1e45206c3dbe6ae091c58ee3",''')
r('''    """A plain assert of fix18's to fix25's code, run in check-only mode (an error counts as gone)."""''',
  '''    """A plain assert of fix18's to fix26's code, run in check-only mode (an error counts as gone)."""''')
# ---- the state this round starts from: fix26's output
r('''          "ppr": 65.85, "margin": 7.15, "outer": 28.95}  # check 25: fix24's figures; check 26: fix25's (the same)''',
  '''          "ppr": 65.85, "margin": 7.15, "outer": 28.95}  # check 25: fix24's figures; check 26, 27: the same''')
r('''assert list(p["verification"].keys())[-8:] == ["v4_fix18", "v4_fix19", "v4_fix20", "v4_fix21", "v4_fix22",
                                               "v4_fix23", "v4_fix24", "v4_fix25"]  # check 24; check 25; check 26''',
  '''assert list(p["verification"].keys())[-9:] == ["v4_fix18", "v4_fix19", "v4_fix20", "v4_fix21", "v4_fix22",
                                               "v4_fix23", "v4_fix24", "v4_fix25", "v4_fix26"]  # check 24-27''')
r('''assert (RUNS["R6"]["usd"], RUNS["R6"]["optional_usd"], RUNS["R6"]["stop_at_usd"]) == (7.15, 0.5, 10.0)  # check 25; 26''',
  '''assert (RUNS["R6"]["usd"], RUNS["R6"]["optional_usd"], RUNS["R6"]["stop_at_usd"]) == (7.15, 0.5, 10.0)  # check 25-27''')
r('assert len(p["draft_items"]) == 54  # check 24: R0-04 went firm in check 23; check 25, check 26: unchanged\n',
  'assert len(p["draft_items"]) == 54  # check 24: R0-04 went firm in check 23; checks 25 to 27: unchanged\n')
# ---- the replayed rounds on fix26's output: their lists of what no longer holds (named in edits27_2.py)
r('assert chk_gone == GONE_START25, chk_gone\n', 'from collections import Counter as _C; print("DEVSTART+", list((_C(chk_gone) - _C(GONE_START25)).elements()), "-", list((_C(GONE_START25) - _C(chk_gone)).elements()))\n')
r('''assert sorted(chk_gone) == sorted(SUPERSEDED_BY_19 + GONE18_BY_20 + GONE18_BY_21 + GONE18_BY_22 + GONE18_BY_23
                                  + GONE18_BY_24 + GONE18_BY_25), chk_gone
''', 'from collections import Counter as _C; print("DEV18+", list((_C(chk_gone) - _C(SUPERSEDED_BY_19 + GONE18_BY_20 + GONE18_BY_21 + GONE18_BY_22 + GONE18_BY_23 + GONE18_BY_24 + GONE18_BY_25)).elements()), "-", list((_C(SUPERSEDED_BY_19 + GONE18_BY_20 + GONE18_BY_21 + GONE18_BY_22 + GONE18_BY_23 + GONE18_BY_24 + GONE18_BY_25) - _C(chk_gone)).elements()))\n')
r('''assert sorted(chk_gone) == sorted(GONE19_BY_20 + GONE19_BY_21 + GONE19_BY_22 + GONE19_BY_23 + GONE19_BY_24
                                  + GONE19_BY_25), chk_gone
''', 'from collections import Counter as _C; print("DEV19+", list((_C(chk_gone) - _C(GONE19_BY_20 + GONE19_BY_21 + GONE19_BY_22 + GONE19_BY_23 + GONE19_BY_24 + GONE19_BY_25)).elements()), "-", list((_C(GONE19_BY_20 + GONE19_BY_21 + GONE19_BY_22 + GONE19_BY_23 + GONE19_BY_24 + GONE19_BY_25) - _C(chk_gone)).elements()))\n')
r('''assert sorted(chk_gone) == sorted(GONE20_IN_20 + GONE20_BY_21 + GONE20_BY_22 + GONE20_BY_23 + GONE20_BY_24
                                  + GONE20_BY_25), chk_gone
''', 'from collections import Counter as _C; print("DEV20+", list((_C(chk_gone) - _C(GONE20_IN_20 + GONE20_BY_21 + GONE20_BY_22 + GONE20_BY_23 + GONE20_BY_24 + GONE20_BY_25)).elements()), "-", list((_C(GONE20_IN_20 + GONE20_BY_21 + GONE20_BY_22 + GONE20_BY_23 + GONE20_BY_24 + GONE20_BY_25) - _C(chk_gone)).elements()))\n')
r('assert sorted(chk_gone) == sorted(GONE21_IN_21 + GONE21_BY_22 + GONE21_BY_23 + GONE21_BY_24 + GONE21_BY_25), chk_gone\n',
  'from collections import Counter as _C; print("DEV21+", list((_C(chk_gone) - _C(GONE21_IN_21 + GONE21_BY_22 + GONE21_BY_23 + GONE21_BY_24 + GONE21_BY_25)).elements()), "-", list((_C(GONE21_IN_21 + GONE21_BY_22 + GONE21_BY_23 + GONE21_BY_24 + GONE21_BY_25) - _C(chk_gone)).elements()))\n')
r('assert sorted(chk_gone) == sorted(GONE22_IN_22 + GONE22_BY_23 + GONE22_BY_24 + GONE22_BY_25), chk_gone\n',
  'from collections import Counter as _C; print("DEV22+", list((_C(chk_gone) - _C(GONE22_IN_22 + GONE22_BY_23 + GONE22_BY_24 + GONE22_BY_25)).elements()), "-", list((_C(GONE22_IN_22 + GONE22_BY_23 + GONE22_BY_24 + GONE22_BY_25) - _C(chk_gone)).elements()))\n')
r('assert sorted(chk_gone) == sorted(GONE23_IN_23 + GONE23_BY_24 + GONE23_BY_25), chk_gone\n', 'from collections import Counter as _C; print("DEV23+", list((_C(chk_gone) - _C(GONE23_IN_23 + GONE23_BY_24 + GONE23_BY_25)).elements()), "-", list((_C(GONE23_IN_23 + GONE23_BY_24 + GONE23_BY_25) - _C(chk_gone)).elements()))\n')
r('assert sorted(chk_gone) == sorted(GONE24_IN_24 + GONE24_BY_25), chk_gone\n', 'from collections import Counter as _C; print("DEV24+", list((_C(chk_gone) - _C(GONE24_IN_24 + GONE24_BY_25)).elements()), "-", list((_C(GONE24_IN_24 + GONE24_BY_25) - _C(chk_gone)).elements()))\n')
r('''assert chk_gone == GONE25_IN_25, chk_gone
chk_gone.clear()
log = log_real
rep, setv, setl, repl, page_rep = REAL_HELPERS
# @@V_START@@
''', '''from collections import Counter as _C; print("DEV25+", list((_C(chk_gone) - _C(GONE25_IN_25)).elements()), "-", list((_C(GONE25_IN_25) - _C(chk_gone)).elements()))
chk_gone.clear()
# check 27: fix26's V1-V6 below also run in check-only mode on fix26's output (the backup copies); log stays silenced
''')
r("# check 26: V1-V6 (real helpers: every old text is asserted before it is replaced). No change here adds a model call:\n",
  "# check 26: V1-V6 (check 27: run in check-only mode on fix26's output; its asserts wrapped in chk_try). No change here\n"
  "# adds a model call:\n")
r("# ---- end of check 26's V1-V6 ----\n", '''# ---- end of check 26's V1-V6 (check-only on fix26's output) ----
print("DEV26", chk_gone)
chk_gone.clear()
log = log_real
rep, setv, setl, repl, page_rep = REAL_HELPERS
# @@W_START@@
''' + (part("w_section27.py") if os.path.exists(os.path.join(D, "w_section27.py")) else "") + "# ---- end of check 27's W1-W4 ----\n")
if os.path.exists(os.path.join(D, "edits27_2.py")):
    exec(open(os.path.join(D, "edits27_2.py")).read())
open(f, "w").write(s)
