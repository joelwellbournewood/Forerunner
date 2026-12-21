"""dev only: edits that turn fix21.py's converted copy into fix22.py (in place)."""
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


r('B = os.path.join(P, "check21", "backup")', 'B = os.path.join(P, "check22", "backup")')
r('''    "plan.v4.json": "b6435462237a95f5ddfc92c04d6fbd61",
    "gen_page.py": "3a1c20bb985f9d9fbd1b215e76e34201",
    "gen_v4_md.py": "8ddbf3ddbd0aba3e4d008e9fde718a7b",
    "step4-test-plan.r20.html": "b5304a408e02582c3eae6421b540e8fc",
    "owner/coverage.json": "3bf3b60692f9b674fc1164ea84488a6d",
    "owner/items-0.json": "6f2b6cdc1c48680f9ea5d1299c255cd3",
    "owner/items-1.json": "c2455880958de30a6757ca99761f94ff",
    "owner/items-2.json": "0b44db9b6ccb7156b5c9e789f77e2158",
    "owner/plain-cut-order.json": "7c3b4cf30332e6224d33c6b4c68e8349",
    "owner/plain-fixes.json": "117a4e0f10b259ec7261adec708e6ac9",
    "owner/plain-questions.json": "6722451a975b56ec3e9991abdb3ab111",
    "owner/plain-runs.json": "e21c7dfa6c93b2f1f3d34e6f3c1b20b8",
    "owner/revise-summary.json": "04a3b1b621a1668ac7c9c0bc56d4d821",
    "owner/revise-summary.raw.json": "259846fa82c079fbdd4ba38e8090fd16",''', '''    "plan.v4.json": "ed2a9b102c7e09f019718ff92655872b",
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
    "owner/revise-summary.raw.json": "8aa0dfe9ec2354cca7d74c59cbab401c",''')
r('''    """check 21: a plain assert of fix18's, fix19's or fix20's code, run in check-only mode (an error counts as gone)."""''',
  '''    """A plain assert of fix18's, fix19's, fix20's or fix21's code, run in check-only mode (an error counts as gone)."""''')
r('assert list(p["verification"].keys())[-3:] == ["v4_fix18", "v4_fix19", "v4_fix20"]\n',
  'assert list(p["verification"].keys())[-4:] == ["v4_fix18", "v4_fix19", "v4_fix20", "v4_fix21"]  # check 22\n')
r('assert chk_gone == GONE_START21, chk_gone\n', 'print("DEVSTART", chk_gone)\n')
r('''assert [x_ for x_ in chk_gone if x_ in SUPERSEDED_BY_19] == SUPERSEDED_BY_19, chk_gone
assert [x_ for x_ in chk_gone if x_ not in SUPERSEDED_BY_19] == GONE18_BY_20, chk_gone
''', 'print("DEV18", chk_gone)\n')
r('assert chk_gone == GONE19_BY_20, chk_gone\n', 'print("DEV19", chk_gone)\n')
r('''assert chk_gone == GONE20_IN_20, chk_gone
assert R204_SESS_NEW in I["R2-04"]["method"] and R204_ROUTE_ADD + " " + R204_SESS_NEW in I["R2-04"]["method"]
chk_gone.clear()
log = log_real
rep, setv, setl, repl, page_rep = REAL_HELPERS
''', '''print("DEV20", chk_gone)
assert R204_SESS_NEW in I["R2-04"]["method"] and R204_ROUTE_ADD + " " + R204_SESS_NEW in I["R2-04"]["method"]
chk_gone.clear()
# check 22: fix21's P1-P6 below also run in check-only mode on fix21's output (the backup copies); log stays silenced
''')
r('''setv(I["R0-01"], "sources", list(I["R0-01"]["sources"]),
     list(I["R0-01"]["sources"]) + ["/tmp/frbench/step4/ids.json", "/tmp/frbench/step4/logs/r0-01-identity.txt"],
     "items[R0-01]")''', '''chk_ok(I["R0-01"]["sources"][-2:] == ["/tmp/frbench/step4/ids.json", "/tmp/frbench/step4/logs/r0-01-identity.txt"],
       "fix21 append: items[R0-01].sources")  # check 22: was an append''')
r('''setv(I["R0-03"], "method", I["R0-03"]["method"],
     R003_STATUS21 + I["R0-03"]["method"].replace(R003_STEP1_OLD, R003_STEP1_NEW, 1), "items[R0-03]")''',
  '''chk_ok(I["R0-03"]["method"].startswith(R003_STATUS21) and I["R0-03"]["method"].count(R003_STATUS21) == 1,
       "fix21 prefix: items[R0-03].method")  # check 22: was a prefix''')
r('''setv(I["R0-11"], "method", I["R0-11"]["method"],
     R011_STATUS21 + I["R0-11"]["method"].replace("run the secret scan, then tar", R011_SCAN21, 1), "items[R0-11]")''',
  '''chk_ok(I["R0-11"]["method"].startswith(R011_STATUS21) and I["R0-11"]["method"].count(R011_STATUS21) == 1,
       "fix21 prefix: items[R0-11].method")  # check 22: was a prefix''')
r("# ---- end of check 21's P1-P6 ----\n", """# ---- end of check 21's P1-P6 (check-only on fix21's output) ----
print("DEV21", chk_gone)
chk_gone.clear()
log = log_real
rep, setv, setl, repl, page_rep = REAL_HELPERS
# @@Q_START@@
""")
if os.path.exists(os.path.join(D, "q_section.py")):
    r("# @@Q_START@@\n", "# @@Q_START@@\n" + part("q_section.py"))
if os.path.exists(os.path.join(D, "edits2.py")):
    exec(open(os.path.join(D, "edits2.py")).read())
open(f, "w").write(s)
