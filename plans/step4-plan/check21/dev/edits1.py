"""dev only: edits that turn fix20.py's converted copy into fix21.py (in place)."""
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


r('B = os.path.join(P, "check20", "backup")', 'B = os.path.join(P, "check21", "backup")')
r('''    "plan.v4.json": "bbaaaa4aaf3e01abaf6d596c42dda551",
    "gen_page.py": "b413b5f3b760332b2d89342801254910",
    "gen_v4_md.py": "8ddbf3ddbd0aba3e4d008e9fde718a7b",
    "step4-test-plan.r19.html": "8e8bd6f32b8a0a0df6c1a8431e8cc313",
    "owner/coverage.json": "b198f94713c4cf9972c27d20a871d822",
    "owner/items-0.json": "f63bc3de63592cfde6a953485f552ee2",
    "owner/items-1.json": "557e5290d33c93cf07a3e6b69e0ac01d",
    "owner/items-2.json": "0b44db9b6ccb7156b5c9e789f77e2158",
    "owner/plain-cut-order.json": "7c3b4cf30332e6224d33c6b4c68e8349",
    "owner/plain-fixes.json": "5d810dae18176d83184d4122adc0b19c",
    "owner/plain-questions.json": "8af4cbe5046aa8d3fca22b0405ee32ba",
    "owner/plain-runs.json": "e21c7dfa6c93b2f1f3d34e6f3c1b20b8",
    "owner/revise-summary.json": "dd531a56a9b570ed8ac39d2489195e77",
    "owner/revise-summary.raw.json": "b3fd02026d8c3b75b249e18d05fa648c",''', '''    "plan.v4.json": "b6435462237a95f5ddfc92c04d6fbd61",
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
    "owner/revise-summary.raw.json": "259846fa82c079fbdd4ba38e8090fd16",''')
r('''def rep_chk(obj, key, old, new, where, limit=None, owner=False):''', '''def chk_try(fn, tag):
    """check 21: a plain assert of fix18's, fix19's or fix20's code, run in check-only mode (an error counts as gone)."""
    try:
        ok_ = bool(fn())
    except Exception:  # noqa: BLE001 - a lookup that fails on the newer state is a check that no longer holds
        ok_ = False
    return chk_ok(ok_, tag)


def rep_chk(obj, key, old, new, where, limit=None, owner=False):''')
r('assert list(p["verification"].keys())[-2:] == ["v4_fix18", "v4_fix19"]',
  'assert list(p["verification"].keys())[-3:] == ["v4_fix18", "v4_fix19", "v4_fix20"]')
r('''# check 19: from here to the recompute, fix18's mutations run in check-only mode (see rep_chk)
rep, setv, setl, repl, page_rep = rep_chk, setv_chk, setl_chk, repl_chk, page_rep_chk
''', '''print("DEVSTART", chk_gone)
chk_gone.clear()
# check 19: from here to the recompute, fix18's mutations run in check-only mode (see rep_chk)
rep, setv, setl, repl, page_rep = rep_chk, setv_chk, setl_chk, repl_chk, page_rep_chk
''')
r('assert chk_gone == SUPERSEDED_BY_19, chk_gone\n', 'print("DEV18", chk_gone)\n')
r('assert chk_gone == [], ("a check 19 change is not in place", chk_gone)\n', 'print("DEV19", chk_gone)\nchk_gone.clear()\n')
r('''assert len(checked18) - N_CHECKED18 > 60, len(checked18) - N_CHECKED18
rep, setv, setl, repl, page_rep = REAL_HELPERS
''', '''assert len(checked18) - N_CHECKED18 > 60, len(checked18) - N_CHECKED18
N_CHECKED19 = len(checked18)
# check 21: fix20's O1-O5 below also run in check-only mode on fix20's output (the backup copies); log is silenced
log_real = log


def log(where, what):
    pass


''')
r('''I["R2-04"]["sources"].extend(["apps/ui/src/lib/task-actions.ts:72,113-114,124-131",
                              "packages/runtime/src/daemon/server.ts:1942-1982",
                              "packages/commands/src/commands/task.ts:807-808"])''', '''chk_ok(I["R2-04"]["sources"][3:6] == ["apps/ui/src/lib/task-actions.ts:72,113-114,124-131",  # check 21: was extend
                                     "packages/runtime/src/daemon/server.ts:1942-1982",
                                     "packages/commands/src/commands/task.ts:807-808"], "fix20 extend: items[R2-04].sources")''')
r('''I["R0-01"]["sources"].append("/tmp/frbench/step4/logs/install.log")''', '''chk_ok(I["R0-01"]["sources"][-1] == "/tmp/frbench/step4/logs/install.log", "fix20 append: items[R0-01].sources")  # check 21''')
r('''# @@O_END@@
''', '''# @@O_END@@
print("DEV20", chk_gone)
chk_gone.clear()
log = log_real
rep, setv, setl, repl, page_rep = REAL_HELPERS
# @@P_START@@
''')
r('# @@P_START@@\n', '# @@P_START@@\n' + part('p_section.py'))
if os.path.exists(os.path.join(D, 'edits2.py')):
    exec(open(os.path.join(D, 'edits2.py')).read())
open(f, "w").write(s)
