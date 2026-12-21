"""dev only: check20/page_selfcheck.py -> check21/page_selfcheck.py (string edits, each must occur once)."""
import os
import sys

S = sys.argv[1]
src = open(os.path.join(S, "check20", "page_selfcheck.py")).read()


def r(old, new, cnt=1):
    global src
    assert src.count(old) == cnt, (old[:100], src.count(old))
    src = src.replace(old, new)


r('''month's words show only on the PC unless money runs short. The coverage comparison reads check20/backup and allows only
the 80% row's how.
Run: python3 -I check20/page_selfcheck.py [<page.html>]  or  python3 -I check20/page_selfcheck.py <plan-dir> <page.html>''',
  '''month's words show only on the PC unless money runs short. The coverage comparison reads check20/backup and allows only
the 80% row's how.
Check 21 (P1-P6: section 9m): R0-01, R0-03 and R0-11 show as done (their page lines start 'Done'); R0-01's lines name no
health check (fr doctor left R0-01) and its one known note in plain words; R3a-01 starts with the HEAD check for
300fd2d7 in the plan (never on the page); R0-03 carries --no-sandbox; R6-W16b's restart at the spend plus CHF 0.40 asks
'Confirm on this device' and makes a new task; R2-05 and R2-06 say 'the month's form is judged in R6-W16b'; the Run 1
plain line and the install row start 'Check the installed build on Linux'; the header and question 10 say 'already done
before the runs'; the 80% row ends 'and not at all if money runs short'; R2-04's pass adds 'if the spending allows it
(at least CHF 0.04)'. The coverage comparison reads check21/backup and allows only the 80% row's and the install row's
how. Totals unchanged.
Run: python3 -I check21/page_selfcheck.py [<page.html>]  or  python3 -I check21/page_selfcheck.py <plan-dir> <page.html>''')
# hours: the header and question 10 say 'already done before the runs'
r('''DONE_PHRASE = "all done before the runs"  # check 20, O4: every fix is done; R0-10's live-8/9 joined''',
  '''DONE_PHRASE = "already done before the runs"  # check 21, P5 (check 20: 'all done before the runs')''')
r('''   and "already done" not in figs[4][1]
''', '''   and "all done" not in figs[4][1] and figs[4][1].count("already done") == 1
''')
r('''   and "already done" not in H,
   "H3, N7: the page header and the time question say 59.25 h, 14.5 h of fixes, all done or being joined before the runs")''',
  '''   and "all done before the runs" not in H and "of them already done" not in H,
   "H3, N7, P5: the page header and the time question say 59.25 h, 14.5 h of fixes, already done before the runs")''')
# the coverage comparison: check21/backup; the 80% row's and the install row's how
r('''with open(os.path.join(P, "check20", "backup", "owner", "coverage.json")) as fh:''',
  '''with open(os.path.join(P, "check21", "backup", "owner", "coverage.json")) as fh:''')
r('''FOLDER_ROW = "Make a project from a folder on this computer"
# check 20, O5 (b): only the 80% row's how changes (the month's words only on the PC); check 18's and 19's rows hold
ok(set(cov_before) == set(cov_after) and len(cov_before) == len(cov_after) == 171
   and changed_rows == {ROW80_NEW: ["how"]}''', '''FOLDER_ROW = "Make a project from a folder on this computer"
INSTALL_ROW = "Install the Linux package (.deb) and start the app for the first time"
# check 21, P5: only the 80% row's and the install row's how change; check 18's, 19's and 20's rows hold
ok(set(cov_before) == set(cov_after) and len(cov_before) == len(cov_after) == 171
   and changed_rows == {ROW80_NEW: ["how"], INSTALL_ROW: ["how"]}
   and cov_after[INSTALL_ROW]["how"].startswith("Check the installed build on Linux")
   and len(cov_after[INSTALL_ROW]["how"].split()) <= 30''')
r('''   and "the month's words show only on your PC, unless money runs short" in cov_after[ROW80_NEW]["how"]
   and "'Open it' button" in cov_after[ROW516]["how"] and ROW80_OLD not in cov_after''',
  '''   and cov_after[ROW80_NEW]["how"].endswith("the month's words show only on your PC, and not at all if money runs short.")
   and "'Open it' button" in cov_after[ROW516]["how"] and ROW80_OLD not in cov_after''')
# R2-05 and R2-06: record what was seen; the month's form is judged in R6-W16b
R2X = ('''"The 80% words (R0-16 quotes them): if another task was ready when the line was passed, record what was seen; "
       "if none was, record 'no task waiting, no 80% words'; the month's form is judged in R6-W16b (R2-04 judges the "
       "project's form)."''')
r('''    ok("record 'no task waiting, no 80% words' (R2-04 judges the project's form of these words; the month's form is "
       "judged only in R6-W16b)" in I[x]["bar"],  # check 20, O5 (b)''', '''    ok(''' + R2X + ''' in I[x]["bar"]
       and "are judged here only if another task was ready" not in I[x]["bar"],  # check 21, P4''')
r('''J20 = "(R2-04 judges the project's form of these words; the month's form is judged only in R6-W16b)"  # check 20, O5 (b)
for x in ("R2-05", "R2-06", "R6-W16b"):
    ok(J20 in I[x]["bar"] and "(R2-04 judges those words)" not in I[x]["bar"],
       f"M1, O5 (b): {x}'s bar says R2-04 judges the project's form and R6-W16b the month's")''',
  '''J20 = "(R2-04 judges the project's form of these words; the month's form is judged only in R6-W16b)"  # check 20, O5 (b)
J21 = "the month's form is judged in R6-W16b (R2-04 judges the project's form)"  # check 21, P4
for x in ("R2-05", "R2-06", "R6-W16b"):
    ok((J20 if x == "R6-W16b" else J21) in I[x]["bar"] and "(R2-04 judges those words)" not in I[x]["bar"],
       f"M1, O5 (b), P4: {x}'s bar says R2-04 judges the project's form and R6-W16b the month's")''')
r('''   and "one more Start runs nothing and shows the 80% words" in p204
   and len(lines["R2-04"]["how"].split()) <= 35 and len(lines["R2-04"]["pass"].split()) <= 35,
   "M1: R2-04's page line: one more Start, which runs nothing and shows the 80% words (35 words at most each)")''',
  '''   and "if the spending allows it (at least CHF 0.04), another Start runs nothing, showing the 80% words" in p204
   and len(lines["R2-04"]["how"].split()) <= 35 and len(lines["R2-04"]["pass"].split()) <= 35,
   "M1, P5: R2-04's page line: if the spending allows it, another Start runs nothing and shows the 80% words (35 words "
   "at most each)")''')
r('''ok(len(ROW80["how"].split()) <= 30 and "the month's words show only on your PC, unless money runs short" in ROW80["how"],''',
  '''ok(len(ROW80["how"].split()) <= 30 and "the month's words show only on your PC, and not at all if money runs short" in
   ROW80["how"],''')
# R0-10's status is check 21's
r('''ok(m010.startswith("Status (check 20): the live-3 count fix is done and accepted by an independent review")''',
  '''ok(m010.startswith("Status (check 21): the live-3 count fix is done and accepted by an independent review")''')
r('''and I["R0-10"]["method"].startswith("Status (check 20): ")''', '''and I["R0-10"]["method"].startswith("Status (check 21): ")''')
# 9l: check 20's record is no longer the last; R0-01's line is the done line; the 80% words and the done hours
r('''ok(list(plan["verification"])[-1] == "v4_fix20" and list(v20.get("decisions", {})) == [f"O{k}" for k in range(1, 6)]''',
  '''ok(list(plan["verification"])[-2] == "v4_fix20" and list(v20.get("decisions", {})) == [f"O{k}" for k in range(1, 6)]''')
r('''   "verification.v4_fix20 is recorded, last, with its code lists")''',
  '''   "verification.v4_fix20 is recorded, before check 21's, with its code lists")''')
r('''ok(h001.startswith("Done on Linux: the tested build is installed and passed its first start.")
   and "fetch the Windows installer of that build" in h001 and len(lines["R0-01"]["how"].split()) <= 35
   and I["R0-01"]["method"].startswith("Status (check 20): the Linux install of the step 4 app build is done on 21 Dec"),
   "O4: R0-01's page line says the Linux install is done and names what is left")''',
  '''ok(h001.startswith("Done on Linux: the installed app is proven to be the tested build")
   and "fetch the Windows installer of that build" not in h001 and len(lines["R0-01"]["how"].split()) <= 35
   and I["R0-01"]["method"].startswith("Status (check 21): done on 21 Dec, 09:13-09:26 UTC"),
   "O4, P2: R0-01's page line says it is done (check 21)")''')
r('''ok(TEXT_ALL.count("the month&#x27;s words show only on your PC, unless money runs short") +
   TEXT_ALL.count("the month's words show only on your PC, unless money runs short") == 1,
   "O5 (b): the page says once that the month's 80% words are seen only on the PC unless money runs short")
ok(H.count("44.75 h of runs plus 14.5 h of fixes, all done before the runs") == 1
   and "14.5 hours of fixes, all done before the runs, plus" in html.unescape(H) and "being joined" not in H,
   "O4: the page header and question 10 say 'all done before the runs'")''',
  '''ok(TEXT_ALL.count("the month&#x27;s words show only on your PC, and not at all if money runs short") +
   TEXT_ALL.count("the month's words show only on your PC, and not at all if money runs short") == 1
   and "the month's words show only on your PC, unless money runs short" not in html.unescape(TEXT_ALL),
   "O5 (b), P5: the page says once that the month's 80% words are seen only on the PC, and not at all if money runs short")
ok(H.count("44.75 h of runs plus 14.5 h of fixes, already done before the runs") == 1
   and "14.5 hours of fixes, already done before the runs, plus" in html.unescape(H) and "being joined" not in H
   and "all done before the runs" not in H,
   "O4, P5: the page header and question 10 say 'already done before the runs'")''')
# check 21: v4_fix21 is last, so each earlier record sits one place further back
r('''ok(list(plan["verification"])[-5:] == ["v4_fix16", "v4_fix17", "v4_fix18", "v4_fix19", "v4_fix20"] and''',
  '''ok(list(plan["verification"])[-6:-1] == ["v4_fix16", "v4_fix17", "v4_fix18", "v4_fix19", "v4_fix20"] and''')
r('''ok(list(plan["verification"])[-4] == "v4_fix17" and''', '''ok(list(plan["verification"])[-5] == "v4_fix17" and''')
r('''ok(list(plan["verification"])[-3] == "v4_fix18" and''', '''ok(list(plan["verification"])[-4] == "v4_fix18" and''')
r('''ok(list(plan["verification"])[-2] == "v4_fix19" and''', '''ok(list(plan["verification"])[-3] == "v4_fix19" and''')
# check 21, P4 and P6: R0-10 says joined at 300fd2d7; the calendar says R3a runs from /home/user/Forerunner
r('''R3A = ("R3a-01 starts from that commit; R3a-02 and R3a-03 also need the live-8 files (branch fix/s4-live8) after their dry "
       "run and review")''', '''R3A = ("R3a-01 starts from that commit; R3a-02 and R3a-03 also need the live-8 files, joined at 300fd2d7 with "
       "their offline dry run and review done")  # check 21, P4''')
r('''   "and live-9 files, run from a checkout of the work branch at 300fd2d7; R3a-06 first starts a private Docker daemon "''',
  '''   "and live-9 files, run from /home/user/Forerunner at 300fd2d7 (R3a-01's start check); R3a-06 first starts a private "
   "Docker daemon "''')
# 9m: check 21's P1-P6
i_ = src.index("# 11. design kept:")
src = src[:i_] + open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "ps_section.py")).read() + "\n" + src[i_:]
open(os.path.join(S, "check21", "page_selfcheck.py"), "w").write(src)
print("page_selfcheck.py written")
