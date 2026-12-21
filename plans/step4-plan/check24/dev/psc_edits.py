#!/usr/bin/env python3
"""Dev only: make check24/page_selfcheck.py from the round-23 copy (check24/dev/page_selfcheck.r23.py).

Every old text is asserted (exactly once) before it is replaced. Run: python3 -I check24/dev/psc_edits.py
"""
import os

DEV = os.path.dirname(os.path.abspath(__file__))
C24 = os.path.dirname(DEV)
with open(os.path.join(DEV, "page_selfcheck.r23.py")) as f:
    S = f.read()


def r(old, new, cnt=1):
    global S
    n = S.count(old)
    assert n == cnt, (n, cnt, old[:200])
    S = S.replace(old, new)


def part(name):
    with open(os.path.join(DEV, name)) as f:
        return f.read()


TOT24_COND = ('close(T["planned_usd"], 44.65) and close(T["conditional_usd"], 1.2) and close(T["optional_usd"], 3.35)\n'
              '   and close(T["optional_conditional_usd"], 0.0) and close(T["retry_allowance_usd"], 5.0)\n'
              '   and close(T["planned_plus_reserve_usd"], 65.85) and close(T["margin_usd"], 7.15)\n'
              '   and close(T["margin_to_outer_bound_usd"], 28.95)')

# docstring: first line, a check 24 paragraph, the Run line
r('(check 22, page stage)', '(check 24, page stage)')
r("""check23/backup and allows only the install, AppImage, no-key and sandbox rows' how. Totals unchanged.
Run: python3 -I check23/page_selfcheck.py [<page.html>]  or  python3 -I check23/page_selfcheck.py <plan-dir> <page.html>""",
  """check23/backup and allows only the install, AppImage, no-key and sandbox rows' how. Totals unchanged.
Check 24 (T1-T9: section 9p): R6-W17 takes the .claude before-record immediately before it starts and the after-record
right after it (R6-W20 only names the step); no copy of .claude.json in C:\\\\FrTest (the one copy is
%USERPROFILE%\\\\.claude.json.before-step4); R7-03 lists the new entries and removes only those the owner agrees to, and
never puts .claude.json back: the page says he decides; R3b-08 always runs (USD 0.35 moves to planned); R6-19 and R6-W09
each add a priced first run (USD 0.12); the token scan again after R6-W17; the Run 1 rehearsal words; route A's go or
no-go asks him to start Docker before any switch, and absent Docker means the Docker checks are not tried; R5c-23, R7-03's
six profiles, R6-W07, R1-17, R6-W16b, 'Part done:', R0-17 and R0-04. Totals: planned 44.65, conditional 1.20, bar end
65.85, margins 7.15 and 28.95. The checks changed for it (each message says 'check 24'): the totals pins (section 0, O1,
P1-P6, Q1-Q8, S1-S8), only-if-needed USD 0.65, the never-cut sentence (one check), N1/N2/N9's sum, the verification
order (v16 to v23 move one place), M2's and S8 page[5]'s R6-W16b words, M7's Windows line, P2's 'Part done', Q7's and
S1's R0-04 words, and S2's .claude texts. The coverage comparison also reads check24/backup and allows no row change.
Run: python3 -I check24/page_selfcheck.py [<page.html>]  or  python3 -I check24/page_selfcheck.py <plan-dir> <page.html>""")

# 0. totals
r("""ok(close(T["planned_usd"], 44.06) and close(T["conditional_usd"], 1.55) and close(T["optional_usd"], 3.35)
   and close(T["optional_conditional_usd"], 0.0) and close(T["planned_plus_reserve_usd"], 65.61)
   and close(T["margin_usd"], 7.39) and close(T["margin_to_outer_bound_usd"], 29.19),
   "plan totals are the N4 figures: 44.06 / 1.55 / 3.35 / 0.00 / 65.61 / 7.39 / 29.19")""",
  """ok(close(T["planned_usd"], 44.65) and close(T["conditional_usd"], 1.2) and close(T["optional_usd"], 3.35)
   and close(T["optional_conditional_usd"], 0.0) and close(T["planned_plus_reserve_usd"], 65.85)
   and close(T["margin_usd"], 7.15) and close(T["margin_to_outer_bound_usd"], 28.95),
   "plan totals are check 24's figures (T4, T5): 44.65 / 1.20 / 3.35 / 0.00 / 65.85 / 7.15 / 28.95")""")
r('ok(close(yes_usd, 0.55) and close(needed_usd, 1.00) and',
  'ok(close(yes_usd, 0.55) and close(needed_usd, 0.65) and  # check 24, T4: R3b-08 left the only-if-needed group\n  ')

# 7. never-cut sentence: one check runs only if needed (R5b-05)
r("""ok(len(nc_needed) == 2 and "Two of them run only if an earlier run did not already show the result" in H,
   f"never-cut sentence: {len(nc_needed)} run only if needed ({', '.join(nc_needed)})")""",
  """ok(len(nc_needed) == 1 and "One of them runs only if an earlier run did not already show the result" in H
   and "USD 0.35 of that figure is for it." in H and "Two of them run only if" not in H,
   f"never-cut sentence (check 24, T4): {len(nc_needed)} runs only if needed ({', '.join(nc_needed)})")""")

# verification order: v4_fix24 is now last, so every earlier record moves one place
r('ok(list(plan["verification"])[-8:-3] == ["v4_fix16"', 'ok(list(plan["verification"])[-9:-4] == ["v4_fix16"')
r('"verification.v4_fix16 is recorded, before v4_fix17")',
  '"verification.v4_fix16 is recorded, before v4_fix17 (check 24: one place earlier)")')
r('ok(list(plan["verification"])[-7] == "v4_fix17"', 'ok(list(plan["verification"])[-8] == "v4_fix17"')
r('"verification.v4_fix17 is recorded, before v4_fix18")',
  '"verification.v4_fix17 is recorded, before v4_fix18 (check 24: one place earlier)")')
r('ok(list(plan["verification"])[-6] == "v4_fix18"', 'ok(list(plan["verification"])[-7] == "v4_fix18"')
r('"verification.v4_fix18 is recorded, before v4_fix19")',
  '"verification.v4_fix18 is recorded, before v4_fix19 (check 24: one place earlier)")')
r('ok(list(plan["verification"])[-5] == "v4_fix19"', 'ok(list(plan["verification"])[-6] == "v4_fix19"')
r('"verification.v4_fix19 is recorded, before v4_fix20, with its code lists")',
  '"verification.v4_fix19 is recorded, before v4_fix20, with its code lists (check 24: one place earlier)")')
r('ok(list(plan["verification"])[-4] == "v4_fix20"', 'ok(list(plan["verification"])[-5] == "v4_fix20"')
r('"verification.v4_fix20 is recorded, before check 21\'s, with its code lists")',
  '"verification.v4_fix20 is recorded, before check 21\'s, with its code lists (check 24: one place earlier)")')
r('ok(list(plan["verification"])[-3] == "v4_fix21"', 'ok(list(plan["verification"])[-4] == "v4_fix21"')
r('"verification.v4_fix21 is recorded, before check 22\'s, with its code lists")',
  '"verification.v4_fix21 is recorded, before check 22\'s, with its code lists (check 24: one place earlier)")')
r('ok(list(plan["verification"])[-2] == "v4_fix22"', 'ok(list(plan["verification"])[-3] == "v4_fix22"')
r('"verification.v4_fix22 is recorded, before v4_fix23, with its code lists")',
  '"verification.v4_fix22 is recorded, before v4_fix23, with its code lists (check 24: one place earlier)")')
r('ok(list(plan["verification"])[-1] == "v4_fix23"', 'ok(list(plan["verification"])[-2] == "v4_fix23"')
r('"verification.v4_fix23 is recorded, last, with its code lists; S1-S8 add no model call")',
  '"verification.v4_fix23 is recorded, before v4_fix24 (check 24), with its code lists; S1-S8 add no model call")')

# M2 and S8 page[5]: R6-W16b's pass words (T9)
r('and "nothing spent from the judged pause (after a restart, the new task\'s) to the raise" in html.unescape(p16b)',
  'and ("nothing spent from the judged pause (if the check was started again, the new task\'s) to the raise"  # check 24, T9\n'
  '        in html.unescape(p16b))')
r("""START_AGAIN = re.findall(r"[^.]*\\b[Ss]tart(?:ed)? again\\b[^.]*\\.", TEXT_ALL)
ok(len(START_AGAIN) == 2 and all("the cap is raised a little first" in x for x in START_AGAIN),
   "S8 page[5]: 'start again' has one meaning on the page (the money check's restart, with its raise)")""",
  """START_AGAIN = re.findall(r"[^.]*\\b[Ss]tart(?:ed)? again\\b[^.]*\\.", TEXT_ALL)
SA_PASS24 = [x for x in START_AGAIN if "(if the check was started again, the new task's)" in x]  # check 24, T9
ok(len(START_AGAIN) == 3 and len(SA_PASS24) == 1 and "nothing spent from the judged pause" in SA_PASS24[0]
   and all("the cap is raised a little first" in x for x in START_AGAIN if x not in SA_PASS24),
   "S8 page[5] (check 24, T9): 'start again' has one meaning on the page (the money check's restart, with its raise; "
   "R6-W16b's pass names the same restart)")""")

# M7: the never-cut Windows line adds the absent-Docker sentence (T8)
r('''           "comes too late; with a yes, they run on the second Windows test profile.")
fbw = re.findall''',
  '''           "comes too late; with a yes, they run on the second Windows test profile."
           # check 24, T8: absent Docker means nothing is installed and the Docker checks are not tried
           f' If Docker Desktop is not on your PC, nothing is installed for it: the never-cut check "{fb_title("R6-W08")}" '
           "and the other Docker checks are reported as not tried.")
fbw = re.findall''')
r('"M7: one Windows line under \'Checks that are never cut\'")',
  '"M7 (check 24, T8: with the absent-Docker sentence): one Windows line under \'Checks that are never cut\'")')

# N1, N2, N9: the planned total moved again (T4 + T5)
r("""   and close(T["planned_usd"] - 42.22, 0.47 + 0.32 + 1.05),
   "N1, N2, N9 add no model call (R2-04 and R6-W16b keep their cost); only N4 moves the total (+1.84)")""",
  """   and close(T["planned_usd"] - 42.22, 0.47 + 0.32 + 1.05 + 0.35 + 2 * 0.12),
   "N1, N2, N9 add no model call (R2-04 and R6-W16b keep their cost); N4 moved the total +1.84 and check 24 +0.59 "
   "(T4: R3b-08's 0.35 now planned; T5: two first runs at 0.12)")""")

# O1, O3; P1-P6; Q1-Q8; S1-S8: the totals pins read check 24's figures
r("""ok(close(T["planned_usd"], 44.06) and close(T["conditional_usd"], 1.55) and close(T["retry_allowance_usd"], 5.0)
   and close(T["planned_plus_reserve_usd"], 65.61) and {x: I[x]["cost_usd"] for x in ("R2-04", "R6-W16b")}
   == {"R2-04": 0.6, "R6-W16b": 1.0},
   "O1, O3 add no model call: totals unchanged (planned 44.06, conditional 1.55, retries 5.00, bar end 65.61)")""",
  """ok(close(T["planned_usd"], 44.65) and close(T["conditional_usd"], 1.2) and close(T["retry_allowance_usd"], 5.0)
   and close(T["planned_plus_reserve_usd"], 65.85) and {x: I[x]["cost_usd"] for x in ("R2-04", "R6-W16b")}
   == {"R2-04": 0.6, "R6-W16b": 1.0},
   "O1, O3 add no model call (R2-04 and R6-W16b keep their cost); totals are check 24's (planned 44.65, conditional "
   "1.20, retries 5.00, bar end 65.85)")""")
r("""ok(close(T["planned_usd"], 44.06) and close(T["conditional_usd"], 1.55) and close(T["optional_usd"], 3.35)
   and close(T["optional_conditional_usd"], 0.0) and close(T["retry_allowance_usd"], 5.0)
   and close(T["planned_plus_reserve_usd"], 65.61) and close(T["margin_usd"], 7.39)
   and close(T["margin_to_outer_bound_usd"], 29.19),
   "P1-P6 change no cost: planned 44.06, conditional 1.55, optional 3.35, retries 5.00, bar end 65.61, margins 7.39 and "
   "29.19")""",
  "ok(" + TOT24_COND + """,
   "P1-P6 change no cost; totals are check 24's: planned 44.65, conditional 1.20, optional 3.35, retries 5.00, bar end "
   "65.85, margins 7.15 and 28.95")""")
r("""ok(close(T["planned_usd"], 44.06) and close(T["conditional_usd"], 1.55) and close(T["optional_usd"], 3.35)
   and close(T["optional_conditional_usd"], 0.0) and close(T["retry_allowance_usd"], 5.0)
   and close(T["planned_plus_reserve_usd"], 65.61) and close(T["margin_usd"], 7.39)
   and close(T["margin_to_outer_bound_usd"], 29.19),
   "Q1-Q8 change no cost: planned 44.06, conditional 1.55, optional 3.35, retries 5.00, bar end 65.61, margins 7.39 and "
   "29.19")""",
  "ok(" + TOT24_COND + """,
   "Q1-Q8 change no cost; totals are check 24's: planned 44.65, conditional 1.20, optional 3.35, retries 5.00, bar end "
   "65.85, margins 7.15 and 28.95")""")
r("""ok(close(T["planned_usd"], 44.06) and close(T["conditional_usd"], 1.55) and close(T["optional_usd"], 3.35)
   and close(T["optional_conditional_usd"], 0.0) and close(T["retry_allowance_usd"], 5.0)
   and close(T["planned_plus_reserve_usd"], 65.61) and close(T["margin_usd"], 7.39)
   and close(T["margin_to_outer_bound_usd"], 29.19),
   "S1-S8 change no cost: planned 44.06, conditional 1.55, optional 3.35, retries 5.00, bar end 65.61, margins 7.39 and "
   "29.19")""",
  "ok(" + TOT24_COND + """,
   "S1-S8 change no cost; totals are check 24's: planned 44.65, conditional 1.20, optional 3.35, retries 5.00, bar end "
   "65.85, margins 7.15 and 28.95")""")

# P2: R0-03 and R0-11 are part done (T9)
r("""    ok(html.unescape(hx) == lines[x]["how"] and lines[x]["how"].startswith("Done"), f"P2: {x}'s page line starts 'Done'")""",
  """    DONE_W24 = "Part done: " if x in ("R0-03", "R0-11") else "Done"  # check 24, T9: R0-03 and R0-11 are part done
    ok(html.unescape(hx) == lines[x]["how"] and lines[x]["how"].startswith(DONE_W24),
       f"P2 (check 24): {x}'s page line starts '{DONE_W24.strip()}'")""")

# Q7 and S1: R0-04's 'no key or sign-in' moved to its pass (T9)
r("""   and "no key or sign-in was saved" in html.unescape(h004),
   "Q7: R0-04 forbids a saved credential wherever Start is pressed (method, bar, page line)")""",
  """   and "saved no key or sign-in" in html.unescape(p004),  # check 24, T9: the words moved to the pass line
   "Q7 (check 24): R0-04 forbids a saved credential wherever Start is pressed (method, bar, page line)")""")
r("""   and html.unescape(h004).startswith("Done: ") and "no key or sign-in was saved" in html.unescape(h004)""",
  """   and html.unescape(h004).startswith("Done: ") and "saved no key or sign-in" in html.unescape(p004)  # check 24""")
r('"S1: R0-04 shows as done (firm, 54 drafts); steps 7, 8 and 14 are first seen in the paid runs")',
  '"S1 (check 24: the no-key words in the pass line): R0-04 shows as done (firm, 54 drafts); steps 7, 8 and 14 are first "\n'
  '   "seen in the paid runs")')

# S2: the .claude texts are check 24's (T1, T2, T3)
r("""ok(CC_LINE in QBY["Q9"]["list"] and CC_LINE in TEXT_ALL,
   "S2: question 9's list of PC changes names Claude Code's own files, on the page too")""",
  """ok(QBY["Q9"]["list"][5].startswith(CC_LINE) and CC_LINE in TEXT_ALL,  # check 24: the entry goes on (T1, T3)
   "S2 (check 24): question 9's list of PC changes names Claude Code's own files, on the page too")""")
r("""   and "R7-03 removes only what this check added." in I["R6-W17"]["method"]
   and "CLAUDE_CONFIG_DIR" in I["R6-W17"]["unsure"]
   and "Claude Code's own files (check 23)" in RUNP["R6"]["setup"]
   and "Before R6-W17 (check 23): record whether %USERPROFILE%\\\\.claude and %USERPROFILE%\\\\.claude.json exist"
   in I["R6-W20"]["method"],
   "S2: R6-W17, R6's set-up and R6-W20 name the files, the record before and the record after")""",
  """   and "R7-03 shows the owner every new entry and removes only those he agrees to." in I["R6-W17"]["method"]
   and "CLAUDE_CONFIG_DIR" in I["R6-W17"]["unsure"]
   and "Claude Code's own files (check 23; check 24)" in RUNP["R6"]["setup"]
   and ("R6-W17's records (check 24): R6-W20 only names this step for the owner's yes; the before-record is taken "
        "immediately before R6-W17 starts") in I["R6-W20"]["method"],
   "S2 (check 24, T1): R6-W17, R6's set-up and R6-W20 name the files, the record before and the record after")""")
r("""ok("remove only the files and folders the subscription check added under %USERPROFILE%\\\\.claude" in I["R7-03"]["method"]
   and "Under %USERPROFILE%\\\\.claude only the files and folders R6-W17 added are gone" in I["R7-03"]["bar"]
   and "I record them first and at the end remove only what the check added." in QBY["Q4"]["why"],
   "S2: R7-03 removes only what the check added; question 4's why says so")""",
  """ok("remove those only with his yes in that same list, and nothing else" in I["R7-03"]["method"]
   and "only entries he agreed to are gone; every other entry is untouched" in I["R7-03"]["bar"]
   and ("I record them right before and right after that check, show you what is new, and remove only the entries "
        "you agree to.") in QBY["Q4"]["why"],
   "S2 (check 24, T1): R7-03 removes only the new entries the owner agrees to; question 4's why says so")""")

# coverage: check 24 changes no row (compared with fix23's output in check24/backup)
r("""   "N8, M10f, L4, L2, Q5-Q7, S4, S8: only the install, AppImage, no-key and sandbox rows changed this round; the folder and 80% rows \"""",
  """   "N8, M10f, L4, L2, Q5-Q7, S4, S8: only the install, AppImage, no-key and sandbox rows changed in check 23; the folder and 80% rows \"""")

# 9p, before section 11
r("""
# 11. design kept: tokens, light and dark, max width, overflow boxes, fonts
""", "\n" + part("psc_9p.py") + """
# 11. design kept: tokens, light and dark, max width, overflow boxes, fonts
""")

with open(os.path.join(C24, "page_selfcheck.py"), "w") as f:
    f.write(S)
print("written", os.path.join(C24, "page_selfcheck.py"))
