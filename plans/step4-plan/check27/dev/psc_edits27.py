"""dev only: turn check26's page_selfcheck.py (dev/page_selfcheck.r26.py) into check27's, count-asserted."""
import hashlib
import os
D = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(D, "page_selfcheck.r26.py")
OUT = os.path.join(D, "..", "page_selfcheck.py")
s = open(SRC).read()
assert hashlib.md5(s.encode()).hexdigest() == "5fd4b8a87560726cfe7b1d34bc50fab7"


def r(old, new, cnt=1):
    global s
    assert s.count(old) == cnt, (old[:120], s.count(old))
    s = s.replace(old, new)


r('"""Self-check of the generated step 4 page against plan.v4.json and the owner files (check 26, page stage).',
  '"""Self-check of the generated step 4 page against plan.v4.json and the owner files (check 27, page stage).')
r('''Run: python3 -I check26/page_selfcheck.py [<page.html>]  or  python3 -I check26/page_selfcheck.py <plan-dir> <page.html>''',
  open(os.path.join(D, "psc_doc27.txt")).read().rstrip("\n") + '''
Run: python3 -I check27/page_selfcheck.py [<page.html>]  or  python3 -I check27/page_selfcheck.py <plan-dir> <page.html>''')
# ---- the verification order: v16 to v26 move one place (v4_fix27 is last)
r('''ok(list(plan["verification"])[-11:-6] == ["v4_fix16", "v4_fix17", "v4_fix18", "v4_fix19", "v4_fix20"]''',
  '''ok(list(plan["verification"])[-12:-7] == ["v4_fix16", "v4_fix17", "v4_fix18", "v4_fix19", "v4_fix20"]''')
for n_, v_ in ((-10, 17), (-9, 18), (-8, 19), (-7, 20), (-6, 21), (-5, 22), (-4, 23), (-3, 24), (-2, 25)):
    r('ok(list(plan["verification"])[%d] == "v4_fix%d"' % (n_, v_),
      'ok(list(plan["verification"])[%d] == "v4_fix%d"' % (n_ - 1, v_))
r("(check 24, check 25, check 26: one place earlier each)", "(check 24 to check 27: one place earlier each)", 7)
r('''"verification.v4_fix23 is recorded, before v4_fix24 (check 24; check 25, check 26: one place earlier), with its code "''',
  '''"verification.v4_fix23 is recorded, before v4_fix24 (check 24; check 25 to 27: one place earlier), with its code "''')
r('''"check 24: verification.v4_fix24 is recorded, before v4_fix25 (check 25; check 26: one place earlier), with its "''',
  '''"check 24: verification.v4_fix24 is recorded, before v4_fix25 (check 25; check 26, 27: one place earlier), with its "''')
r('''"check 25: verification.v4_fix25 is recorded, before v4_fix26 (check 26), with U1-U5, its code lists, applied list "''',
  '''"check 25: verification.v4_fix25 is recorded, before v4_fix26 (check 26; check 27: one place earlier), with U1-U5, "
   "its code lists, applied list "''')
r('''ok(list(plan["verification"])[-1] == "v4_fix26" and list(v26.get("decisions", {})) == [f"V{k}" for k in range(1, 7)]''',
  '''ok(list(plan["verification"])[-2] == "v4_fix26" and list(v26.get("decisions", {})) == [f"V{k}" for k in range(1, 7)]''')
r('''   "check 26: verification.v4_fix26 is the last record, with V1-V6,''',
  '''   "check 26: verification.v4_fix26 is recorded, before v4_fix27 (check 27), with V1-V6,''')
# ---- the coverage comparisons: W4 (plan[3]) changes the subscription row's how, nothing else
r('''   and changed_rows == {INSTALL_ROW: ["how"], APPIMAGE_ROW: ["how"], NOKEY_ROW: ["how"], SANDBOX_ROW: ["how"]}''',
  '''   and changed_rows == {INSTALL_ROW: ["how"], APPIMAGE_ROW: ["how"], NOKEY_ROW: ["how"], SANDBOX_ROW: ["how"],
                        SUB_ROW: ["how"]}  # check 27: W4 plan[3] changes the subscription row's how''')


def cov_same27(name_):
    return ('''[{k_: v_ for k_, v_ in r_.items() if not (k_ == "how" and r_["feature"] == SUB_ROW)} for r_ in %s["rows"]] == \\
   [{k_: v_ for k_, v_ in r_.items() if not (k_ == "how" and r_["feature"] == SUB_ROW)} for r_ in cov["rows"]]''' % name_)


for n_, round_, tag_ in (("cov_b24", "24", "T1-T9"), ("cov_b25", "25", "U1-U5"), ("cov_b26", "26", "V1-V6")):
    r('''ok(%s["rows"] == cov["rows"] and %s["counts"] == cov["counts"] and %s["by_area"] == cov["by_area"],
   "check %s: %s change no coverage row, count or area total")''' % (n_, n_, n_, round_, tag_),
      '''ok(%s and %s["counts"] == cov["counts"] and %s["by_area"] == cov["by_area"],
   "check %s: %s change no coverage row, count or area total (check 27: W4 changes the subscription row's how)")'''
      % (cov_same27(n_), n_, n_, round_, tag_))
exec(open(os.path.join(D, "psc_more27.py")).read())
r("\n# 11. design kept: tokens, light and dark",
  "\n" + open(os.path.join(D, "psc_sec27.py")).read().rstrip("\n") + "\n\n# 11. design kept: tokens, light and dark")
open(OUT, "w").write(s)
