# dev only: extra replacements, exec'd by psc_edits27.py
# H7: route A's click 11 names the setup assistant's buttons (W4 page[5])
r('''ok(len(ra_li) == 12 and sum("paste your Claude subscription token in Forerunner's Settings -> Accounts and keys "
                             "yourself" in x for x in ra_li) == 1''',
  '''ok(len(ra_li) == 12 and sum("in Forerunner's Settings -> Accounts and keys press 'Open the setup assistant', choose "
                             "'Claude subscription' and paste your Claude subscription token" in x for x in ra_li) == 1''')
r('''   "H7: route A has 12 clicks, one of them pasting the subscription token in Settings -> Accounts and keys (check 25, "''',
  '''   "H7: route A has 12 clicks, one of them pasting the subscription token through Settings -> Accounts and keys "
   "(check 27: its setup assistant, W4 page[5]; check 25, "''')
# the owner word limits this round raises, each for its card only (W2: R0-04's how 70; W3: the seven stop cards' passes
# 60; W4: R6-W17's pass 50 and title 18)
r('''LIM26 = {("R7-03", "how"): 45, ("R7-03", "pass"): 45}  # check 26, V5 page[6]: the owner word limit, this card only
''', '''LIM26 = {("R7-03", "how"): 45, ("R7-03", "pass"): 45}  # check 26, V5 page[6]: the owner word limit, this card only
STOP27 = ["R1-17", "R2-05", "R5b-04", "R5c-07", "R5c-18", "R5c-22", "R6-W16b"]  # check 27, W3: the seven stop cards
LIM27 = dict(LIM26)
LIM27.update({("R0-04", "how"): 70, ("R6-W17", "pass"): 50, ("R6-W17", "title"): 18})
LIM27.update({(x_, "pass"): 60 for x_ in STOP27})


def lim27(x_, k_):
    """check 27: an owner line's word limit (35 for how and pass, 12 for a title, or the raised one in LIM27)."""
    return LIM27.get((x_, k_), 12 if k_ == "title" else 35)
''')
r('''   and len(lines["R6-W16b"]["pass"].split()) <= 35
   and ("nothing spent from the judged pause''', '''   and len(lines["R6-W16b"]["pass"].split()) <= lim27("R6-W16b", "pass")  # check 27: 60 (W3)
   and ("nothing spent from the judged pause''')
r('''        ok(len(s_.split()) <= 35 and not ID_RX.search(s_)
           and not any(b in s_.lower() for b in ("doctor",''', '''        ok(len(s_.split()) <= lim27(x, k) and not ID_RX.search(s_)  # check 27: LIM27
           and not any(b in s_.lower() for b in ("doctor",''')
r('''           f"Q1-Q8: {x}'s {k} is plain and 35 words at most")''',
  '''           f"Q1-Q8: {x}'s {k} is plain and 35 words at most (check 27: or its raised limit)")''')
r('''        ok(len(s_.split()) <= LIM26.get((x, k), 35) and not ID_RX.search(s_) and not any(b in s_.lower() for b in bad_s_),''',
  '''        ok(len(s_.split()) <= lim27(x, k) and not ID_RX.search(s_) and not any(b in s_.lower() for b in bad_s_),''')
r('''           f"S1-S8: {x}'s {k} is plain and 35 words at most (check 26: 45 for R7-03's card)")''',
  '''           f"S1-S8: {x}'s {k} is plain and 35 words at most (check 26: 45 for R7-03's card; check 27: LIM27)")''')
r('''    ok(len(lines[x_]["title"].split()) <= 12, f"T1-T9: {x_}'s title has 12 words at most")''',
  '''    ok(len(lines[x_]["title"].split()) <= lim27(x_, "title"),
       f"T1-T9: {x_}'s title has 12 words at most (check 27: 18 for R6-W17's, W4 page[3])")''')
r('''        ok(len(s_.split()) <= 35 and not ID_RX.search(s_)
           and not any(b_ in s_.lower() for b_ in ("check 24", "check 23",''',
  '''        ok(len(s_.split()) <= lim27(x_, k_) and not ID_RX.search(s_)  # check 27: LIM27
           and not any(b_ in s_.lower() for b_ in ("check 24", "check 23",''')
r('''           f"T1-T9: {x_}'s {k_} is plain and 35 words at most")''',
  '''           f"T1-T9: {x_}'s {k_} is plain and 35 words at most (check 27: or its raised limit)")''')
r('''    ok(len(lines[x_]["title"].split()) <= 12, f"check 25: {x_}'s title has 12 words at most")''',
  '''    ok(len(lines[x_]["title"].split()) <= lim27(x_, "title"),
       f"check 25: {x_}'s title has 12 words at most (check 27: 18 for R6-W17's, W4 page[3])")''')
r('''        ok(len(s_.split()) <= LIM26.get((x_, k_), 35) and not ID_RX.search(s_)
           and not any(b_ in s_.lower() for b_ in ("check 25",''', '''        ok(len(s_.split()) <= lim27(x_, k_) and not ID_RX.search(s_)  # check 27: LIM27
           and not any(b_ in s_.lower() for b_ in ("check 25",''')
r('''           f"check 25: {x_}'s {k_} is plain and 35 words at most (check 26: 45 for R7-03's card)")''',
  '''           f"check 25: {x_}'s {k_} is plain and 35 words at most (check 26: 45 for R7-03's card; check 27: LIM27)")''')
# T9: R0-04's how is W2's (the main faults, the count of the rest, the placeholder went to Anthropic)
r('''ok(html.unescape(how_pass("R0-04")[0]) == ("Done: every step the stand-in can do passed. In the first pass a sign-in "
                                           "placeholder was saved and Start was refused at no cost; that is recorded as "
                                           "a fault and its files were removed."),
   "T9: R0-04's How line says the first pass's saved placeholder is a recorded fault")''',
  '''ok(html.unescape(how_pass("R0-04")[0]) == ("Done: every stand-in step was walked. Faults to fix: Stop presses took 12 to "
                                           "24 seconds to reach the app; the Start dialog covers the run bar and fills in "
                                           "CHF 3.00 against a 0.50 project budget; chat adds a task without reading it "
                                           "back; and six more. First pass: a sign-in placeholder went to Anthropic and "
                                           "was refused, 0 tokens, 0 cost; a fault too, files removed."),
   "T9: R0-04's How line says the first pass's placeholder is a recorded fault (check 27, W2: the main faults, the "
   "count of the rest, and that it went to Anthropic and was refused at 0 tokens, 0 cost)")''')
# check 25, U1 (e): R6-W17's pass is the lead's (W4 plan[4])
r('''   and "'API key only' chosen with both saved; then token removed; only your API key shown, connected; next task uses "
       "it; no file holds the token." in p17_''',
  '''   and "'API key only' is chosen while both are saved; then the token is removed, and Settings says only your API key is "
       "saved ('Claude: connected (API key)'); the next task uses the key; no file holds the token." in p17_  # check 27''')
r('''   "check 25, U1 (e); check 26, V1 and V5: R6-W17's card says''', '''   "check 25, U1 (e); check 26, V1 and V5; check 27, W4: R6-W17's card says''')
# check 25, U1 (b): step (2) names the setup assistant (W4 page[5])
r('''           "(2) The owner pastes the subscription token in Settings -> Accounts and keys himself.",''',
  '''           "(2) The owner pastes the subscription token himself, never in chat: in Settings -> Accounts and keys he "
           "presses 'Open the setup assistant'",  # check 27, W4 page[5]''')
# check 25, U4: R1-17's pass starts as its bar (W3: 'the next Start' -> 'next Start' to fit 60 words)
r('''ok(lines["R1-17"]["pass"].startswith(R117_25) and html.unescape(how_pass("R1-17")[1]).startswith(R117_25),
   "check 25, U4: R1-17's pass matches its bar, in the owner file and on the page")''',
  '''R117_27 = R117_25.replace("; the next Start reviews", "; next Start reviews", 1)  # check 27, W3
ok(R117_27 != R117_25 and lines["R1-17"]["pass"].startswith(R117_27)
   and html.unescape(how_pass("R1-17")[1]).startswith(R117_27),
   "check 25, U4: R1-17's pass matches its bar, in the owner file and on the page (check 27: 'next Start', W3)")''')
# check 26, V1: step (8)'s older-lines words are W1's
r('''   and "older lines in the log do not count" in s8_26 and MARK26_ in s8_26,''',
  '''   and "older lines do not count" in s8_26 and MARK26_ in s8_26,  # check 27: W1's words''')
# check 26, V5: R6-W17's pass in the app's order, in the lead's words (W4 plan[4]; 50 words)
r('''pos_v5 = [p17_26.find(x_) for x_ in ("'API key only' chosen with both saved", "then token removed",
                                     "only your API key shown, connected", "next task uses it",
                                     "no file holds the token")]''',
  '''pos_v5 = [p17_26.find(x_) for x_ in ("'API key only' is chosen while both are saved", "then the token is removed",
                                     "Settings says only your API key is saved ('Claude: connected (API key)')",
                                     "the next task uses the key", "no file holds the token")]  # check 27: W4''')
r('''   and len(p17_26.split()) <= 35 and "'API key only' set, then the token removed" in lines["R6-W17"]["how"],''',
  '''   and len(p17_26.split()) <= lim27("R6-W17", "pass") and "'API key only' set, then the token removed" in
   lines["R6-W17"]["how"],  # check 27: 50 (W4 plan[4])''')
r('''ok([x_ for x_ in lines if len(lines[x_]["how"].split()) > 35 or len(lines[x_]["pass"].split()) > 35] == ["R7-03"]
   and all(len(lines[x_][k_].split()) <= LIM26.get((x_, k_), 35) for x_ in lines for k_ in ("how", "pass")),
   "check 26, V5: only R7-03's card goes past 35 words, and none past its limit")''',
  '''ok([x_ for x_ in lines if len(lines[x_]["how"].split()) > 35 or len(lines[x_]["pass"].split()) > 35]
   == [x_ for x_ in lines if x_ in ("R0-04", "R1-17", "R2-05", "R5b-04", "R5c-07", "R5c-22", "R6-W16b", "R6-W17", "R7-03")]
   and all(len(lines[x_][k_].split()) <= lim27(x_, k_) for x_ in lines for k_ in ("title", "how", "pass")),
   "check 26, V5: only R7-03's card goes past 35 words, and none past its limit (check 27: also the cards whose limit "
   "W2-W4 raised, each within it)")''')
# T6: R6-W17's pass ends with the lead's words (W4 plan[4])
r('''   and html.unescape(how_pass("R6-W17")[1]).endswith("next task uses it; no file holds the token."),  # check 26, V5''',
  '''   and html.unescape(how_pass("R6-W17")[1]).endswith("the next task uses the key; no file holds the token."),  # c26 V5; c27 W4''')
