"""dev only: edits that turn fix27.py's converted copy into fix28.py (in place)."""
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


r('B = os.path.join(P, "check27", "backup")', 'B = os.path.join(P, "check28", "backup")')
r('''    "plan.v4.json": "a56221a43b7213c78cc0bd6096981c5a",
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
    "owner/plain-runs.json": "b5fbd9ded4776e87e2b7a36de104d1c1",''', '''    "plan.v4.json": "8e08af427c75ad56ef4d3d4cbee67215",
    "gen_page.py": "7852a075110e853ddf073b9962d7c4bd",
    "gen_v4_md.py": "8ddbf3ddbd0aba3e4d008e9fde718a7b",
    "step4-test-plan.r27.html": "a87ca2292450c83f291426bd3b2894ea",
    "owner/coverage.json": "b10611279ec8894d8d3214ca18474512",
    "owner/items-0.json": "93637be0bc01226d10e3e530030cdca1",
    "owner/items-1.json": "47a2f8b03f4c095c74b26a6e9f4e5d86",
    "owner/items-2.json": "cecf0608a02c1658ea3fff2265e8748d",
    "owner/plain-cut-order.json": "7c3b4cf30332e6224d33c6b4c68e8349",
    "owner/plain-fixes.json": "117a4e0f10b259ec7261adec708e6ac9",
    "owner/plain-questions.json": "98005340fbb1ee3eac37b22ea18cb28d",
    "owner/plain-runs.json": "3d4c974bf3c378fdd90c0e65ac967c8c",''')
r('''    """A plain assert of fix18's to fix26's code, run in check-only mode (an error counts as gone)."""''',
  '''    """A plain assert of fix18's to fix27's code, run in check-only mode (an error counts as gone)."""''')
# ---- the state this round starts from: fix27's output
r('''          "ppr": 65.85, "margin": 7.15, "outer": 28.95}  # check 25: fix24's figures; check 26, 27: the same''',
  '''          "ppr": 65.85, "margin": 7.15, "outer": 28.95}  # check 25: fix24's figures; checks 26 to 28: the same''')
r('''assert list(p["verification"].keys())[-9:] == ["v4_fix18", "v4_fix19", "v4_fix20", "v4_fix21", "v4_fix22",
                                               "v4_fix23", "v4_fix24", "v4_fix25", "v4_fix26"]  # check 24-27''',
  '''assert list(p["verification"].keys())[-10:] == ["v4_fix18", "v4_fix19", "v4_fix20", "v4_fix21", "v4_fix22",
                                                "v4_fix23", "v4_fix24", "v4_fix25", "v4_fix26", "v4_fix27"]  # c24-28''')
r('''assert (RUNS["R6"]["usd"], RUNS["R6"]["optional_usd"], RUNS["R6"]["stop_at_usd"]) == (7.15, 0.5, 10.0)  # check 25-27''',
  '''assert (RUNS["R6"]["usd"], RUNS["R6"]["optional_usd"], RUNS["R6"]["stop_at_usd"]) == (7.15, 0.5, 10.0)  # check 25-28''')
r('assert len(p["draft_items"]) == 54  # check 24: R0-04 went firm in check 23; checks 25 to 27: unchanged\n',
  'assert len(p["draft_items"]) == 54  # check 24: R0-04 went firm in check 23; checks 25 to 28: unchanged\n')


# ---- the replayed rounds on fix27's output: their lists of what no longer holds (named in edits28_2.py)
def dev(tag, expr):
    return ('from collections import Counter as _C; print("%s+", list((_C(chk_gone) - _C(%s)).elements()), "-", '
            'list((_C(%s) - _C(chk_gone)).elements()))\n' % (tag, expr, expr))


r('assert chk_gone == GONE_START26, chk_gone\n', dev("DEVSTART", "GONE_START26"))
L18 = "SUPERSEDED_BY_19 + GONE18_BY_20 + GONE18_BY_21 + GONE18_BY_22 + GONE18_BY_23 + GONE18_BY_24 + GONE18_BY_25 + GONE18_BY_26"
r('''assert sorted(chk_gone) == sorted(SUPERSEDED_BY_19 + GONE18_BY_20 + GONE18_BY_21 + GONE18_BY_22 + GONE18_BY_23
                                  + GONE18_BY_24 + GONE18_BY_25 + GONE18_BY_26), chk_gone
''', dev("DEV18", L18))
r('''assert sorted(chk_gone) == sorted(GONE19_BY_20 + GONE19_BY_21 + GONE19_BY_22 + GONE19_BY_23 + GONE19_BY_24
                                  + GONE19_BY_25 + GONE19_BY_26), chk_gone
''', dev("DEV19", "GONE19_BY_20 + GONE19_BY_21 + GONE19_BY_22 + GONE19_BY_23 + GONE19_BY_24 + GONE19_BY_25 + GONE19_BY_26"))
r('''assert sorted(chk_gone) == sorted(GONE20_IN_20 + GONE20_BY_21 + GONE20_BY_22 + GONE20_BY_23 + GONE20_BY_24
                                  + GONE20_BY_25 + GONE20_BY_26), chk_gone
''', dev("DEV20", "GONE20_IN_20 + GONE20_BY_21 + GONE20_BY_22 + GONE20_BY_23 + GONE20_BY_24 + GONE20_BY_25 + GONE20_BY_26"))
r('''assert sorted(chk_gone) == sorted(GONE21_IN_21 + GONE21_BY_22 + GONE21_BY_23 + GONE21_BY_24 + GONE21_BY_25
                                  + GONE21_BY_26), chk_gone
''', dev("DEV21", "GONE21_IN_21 + GONE21_BY_22 + GONE21_BY_23 + GONE21_BY_24 + GONE21_BY_25 + GONE21_BY_26"))
r('assert sorted(chk_gone) == sorted(GONE22_IN_22 + GONE22_BY_23 + GONE22_BY_24 + GONE22_BY_25 + GONE22_BY_26), chk_gone\n',
  dev("DEV22", "GONE22_IN_22 + GONE22_BY_23 + GONE22_BY_24 + GONE22_BY_25 + GONE22_BY_26"))
r('assert sorted(chk_gone) == sorted(GONE23_IN_23 + GONE23_BY_24 + GONE23_BY_25 + GONE23_BY_26), chk_gone\n',
  dev("DEV23", "GONE23_IN_23 + GONE23_BY_24 + GONE23_BY_25 + GONE23_BY_26"))
r('assert sorted(chk_gone) == sorted(GONE24_IN_24 + GONE24_BY_25 + GONE24_BY_26), chk_gone\n',
  dev("DEV24", "GONE24_IN_24 + GONE24_BY_25 + GONE24_BY_26"))
r('assert sorted(chk_gone) == sorted(GONE25_IN_25 + GONE25_BY_26), chk_gone\n', dev("DEV25", "GONE25_IN_25 + GONE25_BY_26"))
r('assert chk_gone == GONE26_IN_26, chk_gone\n', dev("DEV26", "GONE26_IN_26"))
# fix27's W1-W4 run in check-only mode too (log stays silenced); the real helpers come back after them
r('''chk_gone.clear()
log = log_real
rep, setv, setl, repl, page_rep = REAL_HELPERS
# @@W_START@@
''', '''chk_gone.clear()
# check 28: fix27's W1-W4 below also run in check-only mode on fix27's output (the backup copies); log stays silenced
# @@W_START@@
''')
r("# check 27: W1-W4 (real helpers: every old text is asserted before it is replaced). No change here adds a model call:\n",
  "# check 27: W1-W4 (check 28: run in check-only mode on fix27's output; its asserts wrapped in chk_try). No change here\n"
  "# adds a model call:\n")
r("# ---- end of check 27's W1-W4 ----\n", '''# ---- end of check 27's W1-W4 (check-only on fix27's output) ----
print("DEV27", chk_gone)
chk_gone.clear()
log = log_real
rep, setv, setl, repl, page_rep = REAL_HELPERS
# @@X_START@@
''' + (part("x_section28.py") if os.path.exists(os.path.join(D, "x_section28.py")) else "") + "# ---- end of check 28's X1-X6 ----\n")
if os.path.exists(os.path.join(D, "edits28_2.py")):
    exec(open(os.path.join(D, "edits28_2.py")).read())
open(f, "w").write(s)
