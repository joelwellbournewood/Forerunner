"""dev only: edits that turn fix23.py's converted copy into fix24.py (in place)."""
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


r('B = os.path.join(P, "check23", "backup")', 'B = os.path.join(P, "check24", "backup")')
r('''    "plan.v4.json": "a58ea0063cad15d85ae5e753e1dc9a55",
    "gen_page.py": "4093902e9fe9dfaf44899f58d01d5ef1",
    "gen_v4_md.py": "8ddbf3ddbd0aba3e4d008e9fde718a7b",
    "step4-test-plan.r22.html": "5cbc7dfb80d34c10a9c9908aee2ff0f9",
    "owner/coverage.json": "5c7432371c033fc1a0a7554613c6c35f",
    "owner/items-0.json": "fe8c8c633f8c4ddf5d6c601591e4fff8",
    "owner/items-1.json": "6a341090afada6dc8820e6bb64dd5fd8",
    "owner/items-2.json": "9fa7aee4e81b2ddefd1e665826b2b052",
    "owner/plain-cut-order.json": "7c3b4cf30332e6224d33c6b4c68e8349",
    "owner/plain-fixes.json": "117a4e0f10b259ec7261adec708e6ac9",
    "owner/plain-questions.json": "c47e90028ee22f51138bcc4af7f18107",
    "owner/plain-runs.json": "6bc94030df233c15df13cc22490c6244",
    "owner/revise-summary.json": "0ac435c15b23970ec1c74889eeef38af",
    "owner/revise-summary.raw.json": "8aa0dfe9ec2354cca7d74c59cbab401c",''', '''    "plan.v4.json": "84dc01f146edb9f694898d199012bf53",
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
    "owner/revise-summary.raw.json": "8aa0dfe9ec2354cca7d74c59cbab401c",''')
r('''    """A plain assert of fix18's to fix22's code, run in check-only mode (an error counts as gone)."""''',
  '''    """A plain assert of fix18's to fix23's code, run in check-only mode (an error counts as gone)."""''')
r('assert list(p["verification"].keys())[-5:] == ["v4_fix18", "v4_fix19", "v4_fix20", "v4_fix21", "v4_fix22"]  # check 23\n',
  'assert list(p["verification"].keys())[-6:] == ["v4_fix18", "v4_fix19", "v4_fix20", "v4_fix21", "v4_fix22",\n'
  '                                               "v4_fix23"]  # check 24\n')
r('assert len(p["draft_items"]) == 55  # check 23: R0-13 went firm in check 22\n',
  'assert len(p["draft_items"]) == 54  # check 24: R0-04 went firm in check 23\n')
r('assert chk_gone == GONE_START22, chk_gone\n', 'print("DEVSTART", chk_gone)\n')
r('assert sorted(chk_gone) == sorted(SUPERSEDED_BY_19 + GONE18_BY_20 + GONE18_BY_21 + GONE18_BY_22), chk_gone\n',
  'print("DEV18", chk_gone)\n')
r('assert sorted(chk_gone) == sorted(GONE19_BY_20 + GONE19_BY_21 + GONE19_BY_22), chk_gone\n', 'print("DEV19", chk_gone)\n')
r('assert sorted(chk_gone) == sorted(GONE20_IN_20 + GONE20_BY_21 + GONE20_BY_22), chk_gone\n', 'print("DEV20", chk_gone)\n')
r('assert sorted(chk_gone) == sorted(GONE21_IN_21 + GONE21_BY_22), chk_gone\n', 'print("DEV21", chk_gone)\n')
r('''assert chk_gone == GONE22_IN_22, chk_gone
chk_gone.clear()
log = log_real
rep, setv, setl, repl, page_rep = REAL_HELPERS
''', '''print("DEV22", chk_gone)
chk_gone.clear()
# check 24: fix23's S1-S8 below also run in check-only mode on fix23's output (the backup copies); log stays silenced
''')
r("# check 23: S1-S8 (real helpers: every old text is asserted before it is replaced). No change here adds a model call:\n",
  "# check 23: S1-S8 (check 24: run in check-only mode on fix23's output; its asserts wrapped in chk_try). No change here\n"
  "# adds a model call:\n")
# the calls whose new value is built from the current one: in check-only mode they become checks of the prefix/suffix
r('''chk_try(lambda: (len(p["draft_items"]) == 54 == len(DRAFTS_BEFORE23) - 1), 'fix23 assert: len(p["draft_items"]) == 54 == len(DRAFTS_BEFORE23) - 1')''',
  '''chk_ok("R0-04" not in p["draft_items"] and len(p["draft_items"]) == 54, "fix23: plan.draft_items")  # check 24: DRAFTS_BEFORE23 is fix23's output here''')
r('setv(PQ["Q9"], "list", Q9_LIST_OLD23, Q9_LIST_OLD23[:5] + [CC_FILES23] + Q9_LIST_OLD23[5:], "owner Q9")',
  'chk_ok(PQ["Q9"]["list"][5] == CC_FILES23 and PQ["Q9"]["list"].count(CC_FILES23) == 1, "fix23 insert: owner Q9.list[5]")'
  '  # check 24: was an insert')
r('setv(RUNS["R6"], "setup", SETUP_BEFORE23["R6"], SETUP_BEFORE23["R6"] + R6_SETUP_ADD23, "runs[R6]")',
  '''if chk_ok(RUNS["R6"]["setup"].endswith(R6_SETUP_ADD23) and RUNS["R6"]["setup"].count(R6_SETUP_ADD23) == 1,
          "fix23 suffix: runs[R6].setup"):  # check 24: was a suffix; SETUP_BEFORE23 is rebuilt as check 23 saw it
    SETUP_BEFORE23["R6"] = RUNS["R6"]["setup"][:-len(R6_SETUP_ADD23)]''')
r('setv(RUNS["R0"], "setup", SETUP_BEFORE23["R0"], SETUP_BEFORE23["R0"] + R0_SETUP_ADD23, "runs[R0]")',
  '''if chk_ok(RUNS["R0"]["setup"].endswith(R0_SETUP_ADD23) and RUNS["R0"]["setup"].count(R0_SETUP_ADD23) == 1,
          "fix23 suffix: runs[R0].setup"):  # check 24: was a suffix; SETUP_BEFORE23 is rebuilt as check 23 saw it
    SETUP_BEFORE23["R0"] = RUNS["R0"]["setup"][:-len(R0_SETUP_ADD23)]''')
r('''    chk_try(lambda: (I[x_]["method"].endswith(tail_) and I[x_]["cost_usd"] > 0), 'fix23 assert: I[x_]["method"].endswith(tail_) and I[x_]["cost_usd"] > 0')
    rep(I[x_], "method", tail_, tail_ + "\\n\\n" + add_, f"items[{x_}]")
    ev_ = I[x_]["evidence"]
    rep(I[x_], "evidence", ev_[-30:], ev_[-30:] + STOP_EV23, f"items[{x_}]")''',
  '''    # check 24: the suffixes check 23 added, checked as suffixes (their old tails were the then current ends)
    chk_ok(I[x_]["method"].endswith(tail_ + "\\n\\n" + add_) and I[x_]["cost_usd"] > 0, f"fix23 suffix: items[{x_}].method")
    chk_ok(I[x_]["evidence"].endswith(STOP_EV23) and I[x_]["evidence"].count(STOP_EV23) == 1,
           f"fix23 suffix: items[{x_}].evidence")''')
# the end of the replayed S section: real helpers again, then check 24's T1-T9
i_rec = s.index("# recompute runs and totals (make_v4 formulas)")
i_bar = s.rindex("# =====", 0, i_rec)
s = s[:i_bar] + '''# ---- end of check 23's S1-S8 (check-only on fix23's output) ----
print("DEV23", chk_gone)
chk_gone.clear()
log = log_real
rep, setv, setl, repl, page_rep = REAL_HELPERS
# @@T_START@@
''' + s[i_bar:]
r("# @@T_START@@\n", "# @@T_START@@\n" + part("t_section.py"))
# KEEP: the fields this round changes leave the kept list (each change is asserted where it is made)
r('''"revise changes other": json.dumps([c for k, c in enumerate(rev["changes"]) if k != 4]),''',
  '''"revise changes other": json.dumps([c for k, c in enumerate(rev["changes"]) if k not in (4, 9)]),  # check 24: 9 (T4)''')
r('''                                        [x_ for j_, x_ in enumerate(v) if j_ != 4] if (k == "stops" and r_["id"] == "R6")
                                        else v) for k, v in r_.items()}''',
  '''                                        [x_ for j_, x_ in enumerate(v) if j_ not in (2, 4)] if (k == "stops" and r_["id"] == "R6")
                                        else None if (k in ("items_planned_usd", "usd") and r_["id"] == "R6")
                                        else v) for k, v in r_.items()}''')
r('''for r_ in p["runs"] if r_["id"] not in ("R0", "R1", "R2", "R3a")]),  # check 22; check 23: R6's setup (S2)''',
  '''for r_ in p["runs"] if r_["id"] not in ("R0", "R1", "R2", "R3a")]),  # check 22; check 23: R6's setup (S2);
        # check 24: R6's stop 2 (T8) and its money (T5)''')
r('''"plain-runs other": json.dumps({k: v for k, v in pr.items() if k not in ("before_check", "plain", "calendar")},''',
  '''"plain-runs other": json.dumps({k: v for k, v in pr.items() if k not in ("before_check", "plain", "calendar",
                                                                              "windows")},  # check 24: windows (T8)''')
r('''"items_by_option": json.dumps(p["windows"]["items_by_option"]),''',
  '''"items_by_option": json.dumps([{k: (None if (k == "title" and x_["item"] == "R6-W07") else v) for k, v in x_.items()}
                                   for x_ in p["windows"]["items_by_option"]]),  # check 24: R6-W07's title (T9)''')
if os.path.exists(os.path.join(D, "edits24_2.py")):
    exec(open(os.path.join(D, "edits24_2.py")).read())
open(f, "w").write(s)
