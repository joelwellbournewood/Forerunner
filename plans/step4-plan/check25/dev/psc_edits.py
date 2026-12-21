"""dev only: turn check24's page_selfcheck.py (dev/page_selfcheck.r24.py) into check25's, count-asserted."""
import os
D = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(D, "page_selfcheck.r24.py")
OUT = os.path.join(D, "..", "page_selfcheck.py")
s = open(SRC).read()


def r(old, new, cnt=1):
    global s
    assert s.count(old) == cnt, (old[:120], s.count(old))
    s = s.replace(old, new)


r('"""Self-check of the generated step 4 page against plan.v4.json and the owner files (check 24, page stage).',
  '"""Self-check of the generated step 4 page against plan.v4.json and the owner files (check 25, page stage).')
r('''Run: python3 -I check24/page_selfcheck.py [<page.html>]  or  python3 -I check24/page_selfcheck.py <plan-dir> <page.html>''',
  '''@@CHECK25_DOC@@
Run: python3 -I check25/page_selfcheck.py [<page.html>]  or  python3 -I check25/page_selfcheck.py <plan-dir> <page.html>''')
# never-cut sentence: R5b-05's condition is said in plain words (U4 page[3])
r('''ok(len(nc_needed) == 1 and "One of them runs only if an earlier run did not already show the result" in H
   and "USD 0.35 of that figure is for it." in H and "Two of them run only if" not in H,
   f"never-cut sentence (check 24, T4): {len(nc_needed)} runs only if needed ({', '.join(nc_needed)})")''',
  '''ok(nc_needed == ["R5b-05"] and I["R5b-05"]["conditional"] == "only if R1 had no send-back"
   and "One of them runs only if the real project had no sent-back task; it is tagged 'only if needed', and USD 0.35 "
       "of that figure is for it." in html.unescape(H)
   and "One of them runs only if an earlier run did not already show the result" not in H
   and "Two of them run only if" not in H,
   f"never-cut sentence (check 24, T4; check 25, U4 page[3]: says what R5b-05 waits for): {len(nc_needed)} runs only "
   f"if needed ({', '.join(nc_needed)})")''')
exec(open(os.path.join(D, "psc_edits2.py")).read()) if os.path.exists(os.path.join(D, "psc_edits2.py")) else None
s = s.replace("@@CHECK25_DOC@@\n", open(os.path.join(D, "psc_doc25.txt")).read())
open(OUT, "w").write(s)
