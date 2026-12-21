"""dev only: edits that turn fix24.py's converted copy into fix25.py (in place)."""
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


r('B = os.path.join(P, "check24", "backup")', 'B = os.path.join(P, "check25", "backup")')
r('''    "plan.v4.json": "84dc01f146edb9f694898d199012bf53",
    "gen_page.py": "942a3c416a12bdb1727f585129f4b52f",
    "gen_v4_md.py": "8ddbf3ddbd0aba3e4d008e9fde718a7b",
    "step4-test-plan.r23.html": "56fdb71b4f7767c3929d480bdbb9693c",
    "owner/coverage.json": "ed714c87306270fe2d5582c7db355f94",
    "owner/items-0.json": "0d9e2aae20238c2e1740f6932bc13a65",
    "owner/items-1.json": "9612dad187d2f24285a8db8e48f89036",
    "owner/items-2.json": "64609dfdccc859a99524df45cc157687",
    "owner/plain-cut-order.json": "7c3b4cf30332e6224d33c6b4c68e8349",
    "owner/plain-fixes.json": "117a4e0f10b259ec7261adec708e6ac9",
    "owner/plain-questions.json": "c0bb29c46e37ddf42f9db9d0cd46eefb",
    "owner/plain-runs.json": "6bc94030df233c15df13cc22490c6244",
    "owner/revise-summary.json": "0ac435c15b23970ec1c74889eeef38af",
    "owner/revise-summary.raw.json": "8aa0dfe9ec2354cca7d74c59cbab401c",''', '''    "plan.v4.json": "51e3f4dfd68a224077893c6b101e6dd4",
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
    "owner/revise-summary.raw.json": "2eb15c1cb2430ae9e8434d0b3a234e66",''')
r('''    """A plain assert of fix18's to fix23's code, run in check-only mode (an error counts as gone)."""''',
  '''    """A plain assert of fix18's to fix24's code, run in check-only mode (an error counts as gone)."""''')
# ---- the state this round starts from: fix24's output
r('''EXPECT = {"planned": 44.06, "conditional": 1.55, "optional": 3.35, "optional_conditional": 0.0, "retry": 5.0,
          "ppr": 65.61, "margin": 7.39, "outer": 29.19}''',
  '''EXPECT = {"planned": 44.65, "conditional": 1.2, "optional": 3.35, "optional_conditional": 0.0, "retry": 5.0,
          "ppr": 65.85, "margin": 7.15, "outer": 28.95}  # check 25: fix24's figures''')
r('''assert list(p["verification"].keys())[-6:] == ["v4_fix18", "v4_fix19", "v4_fix20", "v4_fix21", "v4_fix22",
                                               "v4_fix23"]  # check 24''',
  '''assert list(p["verification"].keys())[-7:] == ["v4_fix18", "v4_fix19", "v4_fix20", "v4_fix21", "v4_fix22",
                                               "v4_fix23", "v4_fix24"]  # check 24; check 25''')
r('''assert (RUNS["R6"]["usd"], RUNS["R6"]["optional_usd"], RUNS["R6"]["stop_at_usd"]) == (6.91, 0.5, 10.0)
R6_ORDER_NOW''', '''assert (RUNS["R6"]["usd"], RUNS["R6"]["optional_usd"], RUNS["R6"]["stop_at_usd"]) == (7.15, 0.5, 10.0)  # check 25
R6_ORDER_NOW''')
r('assert len(p["draft_items"]) == 54  # check 24: R0-04 went firm in check 23\n',
  'assert len(p["draft_items"]) == 54  # check 24: R0-04 went firm in check 23; check 25: unchanged\n')
# ---- the replayed rounds on fix24's output: their lists of what no longer holds (named in edits25_2.py)
r('assert chk_gone == GONE_START23, chk_gone\n', 'print("DEVSTART", chk_gone)\n')
r('assert sorted(chk_gone) == sorted(SUPERSEDED_BY_19 + GONE18_BY_20 + GONE18_BY_21 + GONE18_BY_22 + GONE18_BY_23), chk_gone\n',
  'print("DEV18", chk_gone)\n')
r('assert sorted(chk_gone) == sorted(GONE19_BY_20 + GONE19_BY_21 + GONE19_BY_22 + GONE19_BY_23), chk_gone\n',
  'print("DEV19", chk_gone)\n')
r('assert sorted(chk_gone) == sorted(GONE20_IN_20 + GONE20_BY_21 + GONE20_BY_22 + GONE20_BY_23), chk_gone\n',
  'print("DEV20", chk_gone)\n')
r('assert sorted(chk_gone) == sorted(GONE21_IN_21 + GONE21_BY_22 + GONE21_BY_23), chk_gone\n', 'print("DEV21", chk_gone)\n')
r('assert sorted(chk_gone) == sorted(GONE22_IN_22 + GONE22_BY_23), chk_gone\n', 'print("DEV22", chk_gone)\n')
r('''assert chk_gone == GONE23_IN_23, chk_gone
chk_gone.clear()
log = log_real
rep, setv, setl, repl, page_rep = REAL_HELPERS
# @@T_START@@
''', '''print("DEV23", chk_gone)
chk_gone.clear()
# check 25: fix24's T1-T9 below also run in check-only mode on fix24's output (the backup copies); log stays silenced
''')
r("# check 24: T1-T9 (real helpers: every old text is asserted before it is replaced). Only T5 adds model calls: one\n",
  "# check 24: T1-T9 (check 25: run in check-only mode on fix24's output; its asserts wrapped in chk_try). Only T5 adds\n"
  "# model calls: one\n")
# the calls whose new value is built from the current one: in check-only mode they become checks of the suffix
r('''KL_OLD24 = list(t["known_limits"])
chk_try(lambda: (len(KL_OLD24) == 4), 'fix24 assert: len(KL_OLD24) == 4')
''', '''KL_OLD24 = list(t["known_limits"])[:-1]  # check 25: fix24's output already ends with KL_DOCKER24 (a suffix check below)
chk_try(lambda: (len(KL_OLD24) == 4), 'fix24 assert: len(KL_OLD24) == 4')
''')
# the end of the replayed T section: real helpers again, then check 25's U1-U5
i_rec = s.index("# recompute runs and totals (make_v4 formulas)")
i_bar = s.rindex("# =====", 0, i_rec)
s = s[:i_bar] + '''# ---- end of check 24's T1-T9 (check-only on fix24's output) ----
print("DEV24", chk_gone)
chk_gone.clear()
log = log_real
rep, setv, setl, repl, page_rep = REAL_HELPERS
# @@U_START@@
''' + s[i_bar:]
r("# @@U_START@@\n", "# @@U_START@@\n" + part("u_section.py"))
if os.path.exists(os.path.join(D, "edits25_2.py")):
    exec(open(os.path.join(D, "edits25_2.py")).read())
open(f, "w").write(s)
