"""dev only: edits that turn fix22.py's converted copy into fix23.py (in place)."""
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


r('B = os.path.join(P, "check22", "backup")', 'B = os.path.join(P, "check23", "backup")')
r('''    "plan.v4.json": "ed2a9b102c7e09f019718ff92655872b",
    "gen_page.py": "8deb4b08405acb6d1dc77e4cb4f28ad1",
    "gen_v4_md.py": "8ddbf3ddbd0aba3e4d008e9fde718a7b",
    "step4-test-plan.r21.html": "f09a0aaee1f1f81193836fceb3487bb8",
    "owner/coverage.json": "2fac85811c1f2d581e15f3aeff73e132",
    "owner/items-0.json": "289284c415ad01494519cbe21e037174",
    "owner/items-1.json": "fa112642d829511d7f896c827ccff21f",
    "owner/items-2.json": "42f6b6179e225213a4956aec373eeebc",
    "owner/plain-cut-order.json": "7c3b4cf30332e6224d33c6b4c68e8349",
    "owner/plain-fixes.json": "117a4e0f10b259ec7261adec708e6ac9",
    "owner/plain-questions.json": "c47e90028ee22f51138bcc4af7f18107",
    "owner/plain-runs.json": "6bc94030df233c15df13cc22490c6244",
    "owner/revise-summary.json": "0ac435c15b23970ec1c74889eeef38af",
    "owner/revise-summary.raw.json": "8aa0dfe9ec2354cca7d74c59cbab401c",''', '''    "plan.v4.json": "a58ea0063cad15d85ae5e753e1dc9a55",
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
    "owner/revise-summary.raw.json": "8aa0dfe9ec2354cca7d74c59cbab401c",''')
r('''    """A plain assert of fix18's, fix19's, fix20's or fix21's code, run in check-only mode (an error counts as gone)."""''',
  '''    """A plain assert of fix18's to fix22's code, run in check-only mode (an error counts as gone)."""''')
r('assert list(p["verification"].keys())[-4:] == ["v4_fix18", "v4_fix19", "v4_fix20", "v4_fix21"]  # check 22\n',
  'assert list(p["verification"].keys())[-5:] == ["v4_fix18", "v4_fix19", "v4_fix20", "v4_fix21", "v4_fix22"]  # check 23\n')
r('assert len(p["draft_items"]) == 56\n', 'assert len(p["draft_items"]) == 55  # check 23: R0-13 went firm in check 22\n')
r('assert chk_gone == GONE_START21, chk_gone\n', 'print("DEVSTART", chk_gone)\n')
r('assert sorted(chk_gone) == sorted(SUPERSEDED_BY_19 + GONE18_BY_20 + GONE18_BY_21), chk_gone\n', 'print("DEV18", chk_gone)\n')
r('assert sorted(chk_gone) == sorted(GONE19_BY_20 + GONE19_BY_21), chk_gone\n', 'print("DEV19", chk_gone)\n')
r('assert sorted(chk_gone) == sorted(GONE20_IN_20 + GONE20_BY_21), chk_gone\n', 'print("DEV20", chk_gone)\n')
r('''assert chk_gone == GONE21_IN_21, chk_gone
chk_gone.clear()
log = log_real
rep, setv, setl, repl, page_rep = REAL_HELPERS
''', '''print("DEV21", chk_gone)
chk_gone.clear()
# check 23: fix22's Q1-Q8 below also run in check-only mode on fix22's output (the backup copies); log stays silenced
''')
r("# check 22: Q1-Q8 (real helpers: every old text is asserted before it is replaced)\n",
  "# check 22: Q1-Q8 (check 23: run in check-only mode on fix22's output; its asserts wrapped in chk_try)\n")
# the calls whose new value is built from the current one: in check-only mode they become checks of the prefix/suffix
r('setv(R009, "method", R009["method"], R009_STATUS22 + R009["method"], "items[R0-09]")',
  'chk_ok(R009["method"].startswith(R009_STATUS22) and R009["method"].count(R009_STATUS22) == 1,\n'
  '       "fix22 prefix: items[R0-09].method")  # check 23: was a prefix')
r('setv(R004, "method", R004["method"], R004_STATUS22 + R004["method"], "items[R0-04]")',
  'chk_ok(R004["method"].startswith(R004_STATUS22) and R004["method"].count(R004_STATUS22) == 1,\n'
  '       "fix22 prefix: items[R0-04].method")  # check 23: was a prefix')
r('setv(R007, "method", R007["method"], R007["method"] + R007_MISSING22, "items[R0-07]")',
  'chk_ok(R007["method"].endswith(R007_MISSING22) and R007["method"].count(R007_MISSING22) == 1,\n'
  '       "fix22 suffix: items[R0-07].method")  # check 23: was a suffix')
r('setv(R013, "method", R013["method"], R013_STATUS22 + R013["method"], "items[R0-13]")',
  'chk_ok(R013["method"].startswith(R013_STATUS22) and R013["method"].count(R013_STATUS22) == 1,\n'
  '       "fix22 prefix: items[R0-13].method")  # check 23: was a prefix')
r('''setv(R013, "bar", R013["bar"], "Done on 21 Dec (check 22): all three parts met (the status). " + R013["bar"],
     "items[R0-13]")''', '''chk_ok(R013["bar"].startswith("Done on 21 Dec (check 22): all three parts met (the status). ")
       and R013["bar"].count("Done on 21 Dec (check 22)") == 1, "fix22 prefix: items[R0-13].bar")  # check 23: was a prefix''')
i0 = s.index("chk_try(lambda: (len(p[\"draft_items\"]) == 55 == len(DRAFTS_BEFORE22) - 1)")
i1 = s.index("\n", i0)
s = s[:i0] + ('chk_ok("R0-13" not in p["draft_items"] and len(p["draft_items"]) == 55, "fix22: plan.draft_items")'
              '  # check 23: DRAFTS_BEFORE22 is fix22\'s output here') + s[i1:]
r('''for x_ in ("R1", "R2", "R3b", "R4", "R5c"):
    setv(RUNS[x_], "setup", SETUP_BEFORE22[x_], SETUP_BEFORE22[x_] + " " + SHARED22 + (COLD22 if x_ == "R1" else ""),
         f"runs[{x_}]")''', '''for x_ in ("R1", "R2", "R3b", "R4", "R5c"):  # check 23: was a suffix; SETUP_BEFORE22 is rebuilt as check 22 saw it
    suf_ = " " + SHARED22 + (COLD22 if x_ == "R1" else "")
    if chk_ok(RUNS[x_]["setup"].endswith(suf_) and RUNS[x_]["setup"].count(SHARED22) == 1, f"fix22 suffix: runs[{x_}].setup"):
        SETUP_BEFORE22[x_] = RUNS[x_]["setup"][:-len(suf_)]''')
# the end of the replayed Q section: real helpers again, then check 23's S1-S8
i_rec = s.index("# recompute runs and totals (make_v4 formulas)")
i_bar = s.rindex("# =====", 0, i_rec)
s = s[:i_bar] + '''# ---- end of check 22's Q1-Q8 (check-only on fix22's output) ----
print("DEV22", chk_gone)
chk_gone.clear()
log = log_real
rep, setv, setl, repl, page_rep = REAL_HELPERS
# @@S_START@@
''' + s[i_bar:]
if os.path.exists(os.path.join(D, "s_section.py")):
    r("# @@S_START@@\n", "# @@S_START@@\n" + part("s_section.py"))
if os.path.exists(os.path.join(D, "edits2.py")):
    exec(open(os.path.join(D, "edits2.py")).read())
open(f, "w").write(s)
