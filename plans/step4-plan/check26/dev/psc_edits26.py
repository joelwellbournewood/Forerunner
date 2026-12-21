"""dev only: turn check25's page_selfcheck.py (dev/page_selfcheck.r25.py) into check26's, count-asserted."""
import os
D = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(D, "page_selfcheck.r25.py")
OUT = os.path.join(D, "..", "page_selfcheck.py")
s = open(SRC).read()


def r(old, new, cnt=1):
    global s
    assert s.count(old) == cnt, (old[:120], s.count(old))
    s = s.replace(old, new)


r('"""Self-check of the generated step 4 page against plan.v4.json and the owner files (check 25, page stage).',
  '"""Self-check of the generated step 4 page against plan.v4.json and the owner files (check 26, page stage).')
r('''Run: python3 -I check25/page_selfcheck.py [<page.html>]  or  python3 -I check25/page_selfcheck.py <plan-dir> <page.html>''',
  open(os.path.join(D, "psc_doc26.txt")).read().rstrip("\n") + '''
Run: python3 -I check26/page_selfcheck.py [<page.html>]  or  python3 -I check26/page_selfcheck.py <plan-dir> <page.html>''')
# E6: R7-03's route C cell is 'yes, with the launcher' (V5 page[4])
r('''ok(any(x["item"] == "R7-03" and (x["A"], x["C"], x["B"]) == ("yes", "yes", "excluded (hard rules)")
       for x in plan["windows"]["items_by_option"]), "E6: the Windows table has R7-03's row")''',
  '''ok(any(x["item"] == "R7-03" and (x["A"], x["C"], x["B"]) == ("yes", "yes, with the launcher", "excluded (hard rules)")
       for x in plan["windows"]["items_by_option"]),
   "E6: the Windows table has R7-03's row (check 26, V5 page[4]: route C 'yes, with the launcher')")''')
# the verification order: v16 to v25 move one place (v4_fix26 is last)
r('''ok(list(plan["verification"])[-10:-5] == ["v4_fix16", "v4_fix17", "v4_fix18", "v4_fix19", "v4_fix20"]''',
  '''ok(list(plan["verification"])[-11:-6] == ["v4_fix16", "v4_fix17", "v4_fix18", "v4_fix19", "v4_fix20"]''')
r('"verification.v4_fix16 is recorded, before v4_fix17 (check 24, check 25: one place earlier each)")',
  '"verification.v4_fix16 is recorded, before v4_fix17 (check 24, check 25, check 26: one place earlier each)")')
for n_, v_ in ((-9, 17), (-8, 18), (-7, 19), (-6, 20), (-5, 21), (-4, 22), (-3, 23), (-2, 24)):
    r('ok(list(plan["verification"])[%d] == "v4_fix%d"' % (n_, v_),
      'ok(list(plan["verification"])[%d] == "v4_fix%d"' % (n_ - 1, v_))
r("(check 24, check 25: one place earlier each)", "(check 24, check 25, check 26: one place earlier each)", 6)
r('''"verification.v4_fix23 is recorded, before v4_fix24 (check 24; check 25: one place earlier), with its code lists; "''',
  '''"verification.v4_fix23 is recorded, before v4_fix24 (check 24; check 25, check 26: one place earlier), with its code "
   "lists; "''')
r('''"check 24: verification.v4_fix24 is recorded, before v4_fix25 (check 25), with its code lists and totals")''',
  '''"check 24: verification.v4_fix24 is recorded, before v4_fix25 (check 25; check 26: one place earlier), with its "
   "code lists and totals")''')
r('''ok(list(plan["verification"])[-1] == "v4_fix25" and list(v25.get("decisions", {})) == [f"U{k}" for k in range(1, 6)]''',
  '''ok(list(plan["verification"])[-2] == "v4_fix25" and list(v25.get("decisions", {})) == [f"U{k}" for k in range(1, 6)]''')
r('''   "check 25: verification.v4_fix25 is the last record, with U1-U5, its code lists, applied list and totals")''',
  '''   "check 25: verification.v4_fix25 is recorded, before v4_fix26 (check 26), with U1-U5, its code lists, applied list "
   "and totals")''')
# owner word limits: 45 words for R7-03's card only (V5 page[6])
r('''        ok(len(s_.split()) <= 35 and not ID_RX.search(s_) and not any(b in s_.lower() for b in bad_s_),
           f"S1-S8: {x}'s {k} is plain and 35 words at most")''',
  '''        ok(len(s_.split()) <= LIM26.get((x, k), 35) and not ID_RX.search(s_) and not any(b in s_.lower() for b in bad_s_),
           f"S1-S8: {x}'s {k} is plain and 35 words at most (check 26: 45 for R7-03's card)")''')
r('''# 9q. check 25's U1-U5 (plan, owner files and page)''',
  '''# 9q. check 25's U1-U5 (plan, owner files and page); check 26 changes the pins V1-V6 replace (each says 'check 26')''')
# U1 (e): R6-W17's card in the app's order (V5 plan[2], page[7]) and in the profile in use (V1)
r('''ok(h17_.startswith("When I say it is next, you paste your subscription token")
   and h17_.endswith("then the token is removed and 'API key only' set.")
   and "Then the token is gone, 'API key only' shows, the next task uses the key; no file holds it." in p17_
   and h17_ == lines["R6-W17"]["how"] and p17_ == lines["R6-W17"]["pass"],
   "check 25, U1 (e): R6-W17's card says the token is pasted when the check is next and removed after it, with "
   "'API key only' and the next task on the key")''',
  '''ok(h17_.startswith("When I say it is next, you paste your subscription token into the test profile in use")
   and h17_.endswith("then 'API key only' set, then the token removed.")
   and "'API key only' chosen with both saved; then token removed; only your API key shown, connected; next task uses "
       "it; no file holds the token." in p17_
   and h17_ == lines["R6-W17"]["how"] and p17_ == lines["R6-W17"]["pass"],
   "check 25, U1 (e); check 26, V1 and V5: R6-W17's card says the token is pasted into the test profile in use when "
   "the check is next; 'API key only' is set, then the token removed; the next task uses the key")''')
r('''           "(5) Switch-back, right after that task: while both credentials are still saved, 'Which Claude does the "
           "work' is set to 'API key only' (packages/billing/src/policy.ts:22, :37)",''',
  '''           "(5) Switch-back, right after that task (or its second task, if Git was missing): while both credentials "
           "are still saved, 'Which Claude does the work' is set to 'API key only' (packages/billing/src/policy.ts:22, "
           ":37)",  # check 26, V5 page[5]''')
r('''   and "C:\\\\FrTest\\\\home\\\\logs\\\\daemon-shell.log (apps/desktop/src-tauri/src/supervisor.rs:26, :43-45" in w17m25''',
  '''   and ("C:\\\\FrTest\\\\home\\\\logs\\\\daemon-shell.log, or C:\\\\FrTest\\\\home2\\\\logs\\\\daemon-shell.log on R6-W16b's yes "
        "route (apps/desktop/src-tauri/src/supervisor.rs:26, :43-45") in w17m25  # check 26, V1: the profile in use''')
r('''LEAD_BAR25_ = ("the test profile has no subscription token and API key only is selected, read back; the next task's log "
               "shows the API-key route")
ok(LEAD_BAR25_ in I["R6-W17"]["bar"] and w17m25.count("So after the check " + LEAD_BAR25_ + " (step (8) below).") == 1,
   "check 25, U1 (e): R6-W17's method and bar name the switch-back in the lead's words")
ok(("the subscription token in the test profile (Credential Manager, forerunner-step4), saved only inside R6-W17: "
    "pasted at its start and removed right after its one task, with 'API key only' set and both read back") in
   I["R6-W20"]["method"],
   "check 25, U1 (e): R6-W20's list of PC changes says the token is saved and removed inside R6-W17")''',
  '''LEAD_BAR26_ = ("the test profile in use has no subscription token and API key only is selected, read back; the newest "
               "'billing source picked' line written after the switch-back shows the API-key route")
ok(LEAD_BAR26_ in I["R6-W17"]["bar"] and w17m25.count("So after the check " + LEAD_BAR26_ + " (step (8) below).") == 1,
   "check 25, U1 (e); check 26, V1: R6-W17's method and bar name the switch-back in the lead's words, for the test "
   "profile in use and the newest line after the switch-back")
ok(("the subscription token in the test profile in use (Credential Manager, forerunner-step4, or forerunner-step4b on "
    "R6-W16b's yes route), saved only inside R6-W17: pasted at its start and, right after its task (or its second task, "
    "if Git was missing), 'API key only' set and then the token removed, both read back") in I["R6-W20"]["method"],
   "check 25, U1 (e); check 26, V1: R6-W20's list of PC changes says the token is saved in the test profile in use and "
   "removed inside R6-W17")''')
r('''ok(("On Windows you paste the token only when I say that check is next; right after its one task the token is "
    "removed and the app set to 'API key only', both shown to you on screen, and the next task must use the API key.")
   in q4p25,
   "check 25, U1 (e): question 4 on the page says the token is pasted when the check is next and removed after it")''',
  '''ok(("On Windows you paste the token only when I say that check is next; right after its task (or its second task, if "
    "Git was missing) the app is set to 'API key only' and then the token is removed, both shown to you on screen, and "
    "the next task must use the API key.") in q4p25,
   "check 25, U1 (e); check 26, V5: question 4 on the page says the token is pasted when the check is next; 'API key "
   "only' is set, then the token removed, right after its task (or its second)")''')
# U3: every names-only token search reads the pattern file, now with /i (V5 plan[3])
r('''SCAN25_P = 'findstr /s /m /l /g:"C:\\\\FrTest\\\\logs\\\\scan-patterns.txt"\'''',
  '''SCAN25_P = 'findstr /s /i /m /l /g:"C:\\\\FrTest\\\\logs\\\\scan-patterns.txt"'  # check 26, V5 plan[3]: with /i''')
# U5: the R7-03 card keeps the plan bar's promises in 45 words (V5 page[6])
r('''   and p703_25.endswith("you saw the list; only entries you agreed to are gone; every other entry is untouched.")
   and h703_25 == lines["R7-03"]["how"] and p703_25 == lines["R7-03"]["pass"]
   and len(h703_25.split()) <= 35 and len(p703_25.split()) <= 35,''',
  '''   and p703_25.endswith("you saw the list; only agreed entries are gone, the rest untouched.")
   and h703_25 == lines["R7-03"]["how"] and p703_25 == lines["R7-03"]["pass"]
   and len(h703_25.split()) <= 45 and len(p703_25.split()) <= 45,  # check 26, V5 page[6]: this card's limit is 45''')
r('''        ok(len(s_.split()) <= 35 and not ID_RX.search(s_)
           and not any(b_ in s_.lower() for b_ in ("check 25", "check 24", "%userprofile%", "c:\\\\frtest", "sha256",
                                                   "sk-ant-", "findstr", "cmdkey")),
           f"check 25: {x_}'s {k_} is plain and 35 words at most")''',
  '''        ok(len(s_.split()) <= LIM26.get((x_, k_), 35) and not ID_RX.search(s_)
           and not any(b_ in s_.lower() for b_ in ("check 25", "check 24", "%userprofile%", "c:\\\\frtest", "sha256",
                                                   "sk-ant-", "findstr", "cmdkey")),
           f"check 25: {x_}'s {k_} is plain and 35 words at most (check 26: 45 for R7-03's card)")''')
# T6: the scan after R6-W17 has /i (V5 plan[3]); the card's pass ends in the app's order (V5)
r('''SCAN25_ = 'findstr /s /m /l /g:"C:\\\\FrTest\\\\logs\\\\scan-patterns.txt"\'''',
  '''SCAN25_ = 'findstr /s /i /m /l /g:"C:\\\\FrTest\\\\logs\\\\scan-patterns.txt"'  # check 26, V5 plan[3]: with /i''')
r('''   and html.unescape(how_pass("R6-W17")[1]).endswith("the next task uses the key; no file holds it."),''',
  '''   and html.unescape(how_pass("R6-W17")[1]).endswith("next task uses it; no file holds the token."),  # check 26, V5''')
# the word limits for this round, defined once near the top (after the helpers)
r('''HERE = os.path.dirname(os.path.abspath(__file__))''',
  '''HERE = os.path.dirname(os.path.abspath(__file__))
LIM26 = {("R7-03", "how"): 45, ("R7-03", "pass"): 45}  # check 26, V5 page[6]: the owner word limit, this card only''')
# section 9r: check 26's V1-V6
r('''

# 11. design kept: tokens, light and dark, max width, overflow boxes, fonts''',
  "\n\n" + open(os.path.join(D, "psc_sec26.py")).read().rstrip("\n") + '''

# 11. design kept: tokens, light and dark, max width, overflow boxes, fonts''')
open(OUT, "w").write(s)
print("wrote", OUT)
