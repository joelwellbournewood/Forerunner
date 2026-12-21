# dev only: exec'd by psc_edits.py (same globals: s, r)
r('''ok(len(w17) == 1 and (w17[0]["A"], w17[0]["C"]) == ("yes", "yes") and "Q4 answered yes" in w17[0]["title"]
   and "only if Q4" not in w17[0]["title"], "H6: the Windows table runs R6-W17 on routes A and C without a condition")''',
  '''ok(len(w17) == 1 and (w17[0]["A"], w17[0]["C"]) == ("yes", "yes, with the launcher") and "Q4 answered yes" in
   w17[0]["title"] and "only if Q4" not in w17[0]["title"],
   "H6: the Windows table runs R6-W17 on routes A and C without a condition (check 25, U4: route C 'yes, with the "
   "launcher')")''')
r('''ok("you delete the two settings you added for step 4 and may revoke those two tokens" in lines["R7-03"]["how"]
   and "undo set-up and approved PC changes" in lines["R7-03"]["how"],
   "H7, I6, J4: R7-03: you delete the two settings you added and may revoke those two tokens; approved PC changes are undone")''',
  '''ok("You delete both token settings and may revoke them." in lines["R7-03"]["how"]
   and lines["R7-03"]["how"].startswith("Undo step 4; on your PC,"),
   "H7, I6, J4: R7-03: you delete both token settings and may revoke them; step 4 is undone (check 25, U5: the card's "
   "shorter words)")''')
r('''ok(len(ra_li) == 12 and sum("Accounts and keys paste your Claude subscription token yourself" in x for x in ra_li) == 1,
   "H7: route A has 12 clicks, one of them pasting the subscription token in Settings -> Accounts and keys")''',
  '''ok(len(ra_li) == 12 and sum("paste your Claude subscription token in Forerunner's Settings -> Accounts and keys "
                             "yourself" in x for x in ra_li) == 1
   and [k for k, x in enumerate(ra_li) if "subscription" in x.lower()] == [10]
   and "not during set-up: when this session says that check is next" in ra_li[10],
   "H7: route A has 12 clicks, one of them pasting the subscription token in Settings -> Accounts and keys (check 25, "
   "U1: click 11, only when the subscription check is next, never during set-up)")''')
r('''ok("you delete the two settings you added for step 4 and may revoke those two tokens" in h703
   and len(lines["R7-03"]["how"].split()) <= 35, "J4: R7-03's page line, within 35 words")''',
  '''ok("You delete both token settings and may revoke them." in html.unescape(h703)
   and len(lines["R7-03"]["how"].split()) <= 35, "J4: R7-03's page line, within 35 words (check 25, U5)")''')
# the verification order: v4_fix25 is last, so v16 to v24 each move one place back
r('''ok(list(plan["verification"])[-9:-4] == ["v4_fix16", "v4_fix17", "v4_fix18", "v4_fix19", "v4_fix20"]''',
  '''ok(list(plan["verification"])[-10:-5] == ["v4_fix16", "v4_fix17", "v4_fix18", "v4_fix19", "v4_fix20"]''')
r('''"verification.v4_fix16 is recorded, before v4_fix17 (check 24: one place earlier)")''',
  '''"verification.v4_fix16 is recorded, before v4_fix17 (check 24, check 25: one place earlier each)")''')
for k_, n_ in ((8, 17), (7, 18), (6, 19), (5, 20), (4, 21), (3, 22), (2, 23)):
    r('ok(list(plan["verification"])[-%d] == "v4_fix%d"' % (k_, n_),
      'ok(list(plan["verification"])[-%d] == "v4_fix%d"' % (k_ + 1, n_))
for n_ in (17, 18):
    r('"verification.v4_fix%d is recorded, before v4_fix%d (check 24: one place earlier)")' % (n_, n_ + 1),
      '"verification.v4_fix%d is recorded, before v4_fix%d (check 24, check 25: one place earlier each)")' % (n_, n_ + 1))
r('''"verification.v4_fix19 is recorded, before v4_fix20, with its code lists (check 24: one place earlier)")''',
  '''"verification.v4_fix19 is recorded, before v4_fix20, with its code lists (check 24, check 25: one place earlier each)")''')
r('''"verification.v4_fix20 is recorded, before check 21's, with its code lists (check 24: one place earlier)")''',
  '''"verification.v4_fix20 is recorded, before check 21's, with its code lists (check 24, check 25: one place earlier each)")''')
r('''"verification.v4_fix21 is recorded, before check 22's, with its code lists (check 24: one place earlier)")''',
  '''"verification.v4_fix21 is recorded, before check 22's, with its code lists (check 24, check 25: one place earlier each)")''')
r('''"verification.v4_fix22 is recorded, before v4_fix23, with its code lists (check 24: one place earlier)")''',
  '''"verification.v4_fix22 is recorded, before v4_fix23, with its code lists (check 24, check 25: one place earlier each)")''')
r('''"verification.v4_fix23 is recorded, before v4_fix24 (check 24), with its code lists; S1-S8 add no model call")''',
  '''"verification.v4_fix23 is recorded, before v4_fix24 (check 24; check 25: one place earlier), with its code lists; "
   "S1-S8 add no model call")''')
r('''ok(list(plan["verification"])[-1] == "v4_fix24" and list(v24.get("decisions", {})) == [f"T{k}" for k in range(1, 10)]''',
  '''ok(list(plan["verification"])[-2] == "v4_fix24" and list(v24.get("decisions", {})) == [f"T{k}" for k in range(1, 10)]''')
r('''"check 24: verification.v4_fix24 is recorded, last, with its code lists and totals")''',
  '''"check 24: verification.v4_fix24 is recorded, before v4_fix25 (check 25), with its code lists and totals")''')
r('''   and len(RUNP["R6"]["stops"]) == 5 and "second Windows test profile" in RUNP["R6"]["stops"][4]
   and "second fresh Windows test profile" not in RUNP["R6"]["stops"][4]
   and "cannot be confirmed" in RUNP["R6"]["stops"][4], "L1: the Windows run's set-up and stops")''',
  '''   and len(RUNP["R6"]["stops"]) == 6 and "second Windows test profile" in RUNP["R6"]["stops"][4]
   and "second fresh Windows test profile" not in RUNP["R6"]["stops"][4]
   and "cannot be confirmed" in RUNP["R6"]["stops"][4],
   "L1: the Windows run's set-up and stops (check 25: six stops, the sixth U1's API-key route check)")''')
r('''   and "R7-03 shows the owner every new entry and removes only those he agrees to." in I["R6-W17"]["method"]''',
  '''   and ("R7-03 takes an end record and removes only the entries this check made, and only with the owner's yes "
        "(R7-03's step 5b).") in I["R6-W17"]["method"]  # check 25, U2''')
r('''   "S2 (check 24, T1): R6-W17, R6's set-up and R6-W20 name the files, the record before and the record after")''',
  '''   "S2 (check 24, T1; check 25, U2: R7-03's end record): R6-W17, R6's set-up and R6-W20 name the files, the record "
   "before and the record after")''')
r('''   and ("I record them right before and right after that check, show you what is new, and remove only the entries "
        "you agree to.") in QBY["Q4"]["why"],
   "S2 (check 24, T1): R7-03 removes only the new entries the owner agrees to; question 4's why says so")''',
  '''   and ("I record them right before and right after that check and again at the end, show you what is new, and "
        "remove only the entries that check made, and only if you agree.") in QBY["Q4"]["why"],
   "S2 (check 24, T1; check 25, U2): R7-03 removes only the entries the check made, with the owner's yes; question "
   "4's why says so")''')
r('''        ok(len(s_.split()) <= 35 and not ID_RX.search(s_)
           and not any(b in s_.lower() for b in ("check 23", "get /setup", "fr-4", "s4-", ".claude", "testenv")),
           f"S1-S8: {x}'s {k} is plain and 35 words at most")''',
  '''        bad_s_ = ("check 23", "get /setup", "fr-4", "s4-", ".claude", "testenv")
        if (x, k) == ("R7-03", "how"):  # check 25, U5: the card names .claude in the lead's words
            bad_s_ = tuple(b for b in bad_s_ if b != ".claude")
            ok(s_.count(".claude") == 2 and "in .claude and whether .claude.json changed" in s_,
               "S1-S8 (check 25, U5): R7-03's how names .claude only in the lead's words")
        ok(len(s_.split()) <= 35 and not ID_RX.search(s_) and not any(b in s_.lower() for b in bad_s_),
           f"S1-S8: {x}'s {k} is plain and 35 words at most")''')
# ---- section 9p (check 24's T1-T9): pins U1-U5 replace
r('''ok("Before-record, taken immediately before this check starts (R6-W20 only names the step)" in w17m_
   and "After-record, taken right after this check ends" in w17m_
   and w17m_.index("Before-record, taken immediately before") < w17m_.index("After-record, taken right after")
   and ("R6-W17's records (check 24): R6-W20 only names this step for the owner's yes; the before-record is taken "
        "immediately before R6-W17 starts and the after-record right after it ends") in I["R6-W20"]["method"]
   and "R6-W20 records them" not in LIVE24 and "Before R6-W17 (check 23)" not in LIVE24,
   "T1: R6-W17 takes the .claude before-record immediately before it starts and the after-record right after; R6-W20 "
   "only names the step")''',
  '''ok("Before-record, taken immediately before this check starts (R6-W20 only names the step)" in w17m_
   and "After-record, taken only after the switch-back" in w17m_
   and w17m_.index("Before-record, taken immediately before") < w17m_.index("After-record, taken only after")
   and ("R6-W17's records (check 24): R6-W20 only names this step for the owner's yes; the before-record is taken "
        "immediately before R6-W17 starts and the after-record right after its switch-back") in I["R6-W20"]["method"]
   and "R6-W20 records them" not in LIVE24 and "Before R6-W17 (check 23)" not in LIVE24,
   "T1: R6-W17 takes the .claude before-record immediately before it starts and the after-record right after (check "
   "25, U1: after the switch-back); R6-W20 only names the step")''')
r('''ok("show the owner a list of every entry under %USERPROFILE%\\\\.claude that is new between them" in m703_''',
  '''ok("show the owner a list of every entry under %USERPROFILE%\\\\.claude that is new or changed between them" in m703_''')
r('''   "T1: R7-03 lists the new entries and removes nothing without the owner's yes; its bar says only agreed entries are gone")''',
  '''   "T1: R7-03 lists the new entries and removes nothing without the owner's yes; its bar says only agreed entries are "
   "gone (check 25, U2: new or changed since the before-record, in an end record)")''')
r('''            ok("claude" not in path_.lower() or path_.rstrip(".") in ("C:\\\\FrTest\\\\logs\\\\claude-before.txt",
                                                                      "C:\\\\FrTest\\\\logs\\\\claude-after.txt"),
               f"T2: in the {name_}, no Claude Code file under C:\\\\FrTest but the two records ({path_})")''',
  '''            ok("claude" not in path_.lower() or path_.rstrip(".") in ("C:\\\\FrTest\\\\logs\\\\claude-before.txt",
                                                                      "C:\\\\FrTest\\\\logs\\\\claude-after.txt",
                                                                      "C:\\\\FrTest\\\\logs\\\\claude-end.txt"),
               f"T2: in the {name_}, no Claude Code file under C:\\\\FrTest but the records (check 25: and R7-03's end "
               f"record) ({path_})")''')
r('''ok(("Token scan, right after the check (names only, never content): R6-W02's findstr again over "
    "\\"C:\\\\FrTest\\\\home\\\\*\\" (and \\"C:\\\\FrTest\\\\home2\\\\*\\" on that route) must find 0 files") in w17m_
   and "a file counts if it is new and matches, or its sha256 changed and it matches" in w17m_
   and "R6-W02's names-only findstr finds 0 files under C:\\\\FrTest\\\\home" in I["R6-W17"]["bar"]
   and html.unescape(how_pass("R6-W17")[1]).endswith("Then a names-only search finds the token in no test file and no "
                                                     "new or changed Claude Code file."),
   "T6: after R6-W17, the names-only search runs again over the test homes and the new or changed .claude files")''',
  '''SCAN25_ = 'findstr /s /m /l /g:"C:\\\\FrTest\\\\logs\\\\scan-patterns.txt"'
ok(("(7) Scans, names only, never content: the prefix scan " + SCAN25_ + " over \\"C:\\\\FrTest\\\\home\\\\*\\" (and "
    "\\"C:\\\\FrTest\\\\home2\\\\*\\" on that route) must find 0 files; that is the leak test.") in w17m_
   and "Over .claude and .claude.json its matches are recorded as information ('yours'), not as a failure." in w17m_
   and "a file counts if it is new and matches, or its sha256 changed and it matches" not in w17m_
   and "The prefix scan finds 0 files under C:\\\\FrTest\\\\home" in I["R6-W17"]["bar"]
   and "find-test-token.ps1 finds the test token in no file under %USERPROFILE%\\\\.claude" in I["R6-W17"]["bar"]
   and html.unescape(how_pass("R6-W17")[1]).endswith("the next task uses the key; no file holds it."),
   "T6: after R6-W17, the names-only search runs again over the test homes (check 25, U3: the prefix scan is the leak "
   "test only there; the owner's own search for the exact token covers .claude)")''')
r('''   and lines["R0-04"]["title"] == "A free rehearsal of every step the stand-in can do, before spending"
   and ">A free rehearsal of every step the stand-in can do, before spending<" in item_li("R0-04")''',
  '''   and lines["R0-04"]["title"] == "Free rehearsal of every stand-in step, before any money is spent"
   and ">Free rehearsal of every stand-in step, before any money is spent<" in item_li("R0-04")''')
r('''   "T7: run 1's summary, R0-04's title (12 words) and its feature say what the free rehearsal covered")''',
  '''   "T7: run 1's summary, R0-04's title (check 25, U4: 11 words) and its feature say what the free rehearsal covered")''')
# check 25's own section 9q, before the design checks
r("\n# 11. design kept: tokens, light and dark, max width, overflow boxes, fonts\n",
  "\n" + open(os.path.join(D, "psc_sec25.py")).read() + "\n# 11. design kept: tokens, light and dark, max width, "
  "overflow boxes, fonts\n")
