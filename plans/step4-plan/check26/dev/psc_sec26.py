# 9r. check 26's V1-V6 (plan, owner files and page)
v26 = plan["verification"].get("v4_fix26", {})
ok(list(plan["verification"])[-1] == "v4_fix26" and list(v26.get("decisions", {})) == [f"V{k}" for k in range(1, 7)]
   and all(v26.get(k) for k in ("v1_code", "v5_code", "v6_code", "applied", "lists", "deviations", "not_done_here"))
   and v26.get("totals", "").startswith("unchanged: planned 44.65, conditional 1.20, optional 3.35")
   and "V1-V6 add no model call" in v26.get("totals", ""),
   "check 26: verification.v4_fix26 is the last record, with V1-V6, its code lists, applied list and totals (no model "
   "call added)")
ok(close(T["planned_usd"], 44.65) and close(T["conditional_usd"], 1.2) and close(T["optional_usd"], 3.35)
   and close(T["optional_conditional_usd"], 0.0) and close(T["retry_allowance_usd"], 5.0)
   and close(T["planned_plus_reserve_usd"], 65.85) and close(T["margin_usd"], 7.15)
   and close(T["margin_to_outer_bound_usd"], 28.95)
   and (RUNP["R6"]["usd"], RUNP["R6"]["items_planned_usd"], RUNP["R6"]["optional_usd"], RUNP["R6"]["stop_at_usd"])
   == (7.15, 7.15, 0.5, 10.0) and len(RUNP["R6"]["stops"]) == 6,
   "check 26: V1-V6 change no money: planned 44.65, conditional 1.20, optional 3.35, retries 5.00, bar end 65.85, "
   "margins 7.15 and 28.95; R6 USD 7.15 under its USD 10 stop, with 6 stops")
with open(os.path.join(P, "check26", "backup", "owner", "coverage.json")) as fh:  # check 26: fix25's output
    cov_b26 = json.load(fh)
ok(cov_b26["rows"] == cov["rows"] and cov_b26["counts"] == cov["counts"] and cov_b26["by_area"] == cov["by_area"],
   "check 26: V1-V6 change no coverage row, count or area total")
w17m26 = I["R6-W17"]["method"]
s4_26 = w17m26[w17m26.index("(4) One small coder task"):w17m26.index("(5) Switch-back")]
s5_26 = w17m26[w17m26.index("(5) Switch-back"):w17m26.index("(6) After-record")]
s8_26 = w17m26[w17m26.index("(8) The first paid Windows task"):w17m26.index("On route C the owner's launchers")]
MARK26_ = "C:\\FrTest\\logs\\switch-back-time.txt"
# V1: the token removal and the log check name forerunner-step4b and home2 for R6-W16b's yes route
ok("the one under forerunner-step4 (C:\\FrTest\\home), or, on R6-W16b's yes route, the one under forerunner-step4b "
   "(C:\\FrTest\\home2" in s5_26 and "packages/runtime/src/daemon/compose.ts:2022" in s5_26
   and "taking the profile from the FORERUNNER_HOME it runs under" in s5_26 and MARK26_ in s5_26,
   "check 26, V1: R6-W17's step (5) removes the token of the test profile in use: forerunner-step4, or "
   "forerunner-step4b (home2) on R6-W16b's yes route; the removal's time is written down")
ok("C:\\FrTest\\home\\logs\\daemon-shell.log, or C:\\FrTest\\home2\\logs\\daemon-shell.log on R6-W16b's yes route"
   in s8_26 and "the newest 'billing source picked' line written after the switch-back" in s8_26
   and "older lines in the log do not count" in s8_26 and MARK26_ in s8_26,
   "check 26, V1: step (8) reads only the newest 'billing source picked' line written after the switch-back, in the "
   "log of the test profile in use (home or home2)")
b17_26 = I["R6-W17"]["bar"]
ok("forerunner-step4 with C:\\FrTest\\home\\logs\\daemon-shell.log, or forerunner-step4b with "
   "C:\\FrTest\\home2\\logs\\daemon-shell.log on R6-W16b's yes route" in b17_26
   and "forerunner-step4, or forerunner-step4b on R6-W16b's yes route" in I["R6-W20"]["method"]
   and "C:\\FrTest\\home2\\logs on R6-W16b's yes route" in RUNP["R6"]["stops"][5]
   and "the test profile in use (forerunner-step4, or forerunner-step4b on R6-W16b's yes route)" in QP["Q4"]["why"]
   and "the test profile in use" in lines["R6-W17"]["how"],
   "check 26, V1: R6-W17's bar, R6-W20's token entry, R6's sixth stop, question 4's why and the owner's R6-W17 card "
   "name the test profile in use")
ok("the next task's log" not in json.dumps([I["R6-W17"], RUNP["R6"]["setup"], RUNP["R6"]["stops"]], ensure_ascii=False),
   "check 26, V1: no R6-W17 text reads 'the next task's log' (only the newest line after the switch-back counts)")
# V1: the second run without Git keeps the same profile and changes only PATH
ok("this second run keeps the test profile in use and its FORERUNNER_HOME, C:\\FrTest\\home, or C:\\FrTest\\home2 on "
   "R6-W16b's yes route, and changes only PATH; it does not use nogit-home or the step4nogit profile" in s4_26,
   "check 26, V1: R6-W17's second run without Git keeps the test profile in use (its FORERUNNER_HOME) and changes only "
   "PATH")
# V2: check-route.cmd in route C's click 6 and launcher list, with a stop on STOP
rc26 = re.search(r'<div class="route"><h3>Route C:.*?</div>', H, re.S).group(0)
rc_li26 = [html.unescape(re.sub(r"<[^>]+>", "", x)) for x in re.findall(r"<li>(.*?)</li>", rc26, re.S)]
LAUNCH26 = ["make-scan-patterns.cmd", "record-before.cmd", "remove-test-token.cmd", "record-after.cmd",
            "find-test-token.ps1", "check-route.cmd", "record-end.cmd"]
ok(len(rc_li26) == 7 and all(rc_li26[5].count(x_) == 1 for x_ in LAUNCH26)
   and [rc_li26[5].index(x_) for x_ in LAUNCH26] == sorted(rc_li26[5].index(x_) for x_ in LAUNCH26)
   and "on STOP, or if you did not see 'Claude: connected (API key)' and the sentence that only your API key is saved, "
       "stop there and tell Claude" in rc_li26[5],
   "check 26, V2: route C's click 6 names check-route.cmd (between find-test-token.ps1 and record-end.cmd) and stops "
   "there on STOP")
ok(v26.get("lists", {}).get("route C launchers (V2)") == LAUNCH26 and "route C launchers (U4)" not in v26.get("lists", {}),
   "check 26, V2: the recorded launcher list is the one route C names, with check-route.cmd")
ok("'OK: API key'" in w17m26 and "'STOP: the subscription was used. Do not go on; tell Claude.'" in w17m26
   and "never any other log text" in w17m26 and "The checklist stops there on STOP" in w17m26
   and "check-route.cmd (8; check 26)" in w17m26,
   "check 26, V2: check-route.cmd prints only the OK or the STOP line; the checklist stops on STOP; R6-W17's launcher "
   "list names it")
# V3: R6's sixth stop and the page next to question 4 say what a yes and a no mean
st26 = RUNP["R6"]["stops"][5]
q4p26 = html.unescape(re.search(rf'<li id="q-{QNUM["Q4"]}">.*?</li>\s*(?=<li id="q-|</ol>)', H, re.S).group(0))
Q4_YN26 = ("If the next task still uses the subscription, I stop and ask you. Yes: I remove the token again, restart "
           "the app and check the next task again before the other paid Windows checks go on. No: those checks are "
           "reported as not tried. Either way the free Windows checks and the clean-up run.")
ok(st26.index("Yes: the token is removed again") < st26.index("only then do the remaining paid Windows checks go on")
   < st26.index("No: the remaining paid Windows checks are reported as not tried")
   < st26.index("Either way the free Windows checks and the clean-up (R7-03) run"),
   "check 26, V3: R6's sixth stop says what a yes and a no mean, and that the free checks and the clean-up run either "
   "way")
ok(Q4_YN26 in q4p26 and Q4_YN26 in QBY["Q4"]["why"],
   "check 26, V3: question 4 on the page says what a yes and a no mean at that stop")
# V4: route A's click 11, question 4 and the R6-W17 card name the second paste into find-test-token.ps1
LEAD_V4_26_ = ("After the switch-back, right-click C:\\FrTest\\logs\\find-test-token.ps1 -> Run with PowerShell and "
               "paste the same token into its hidden prompt; it prints only file names and a count.")
li17_26 = item_li("R6-W17")
note26 = re.search(r'<p class="cnote">(.*?)</p>', li17_26, re.S)
ok(ra_li[10].endswith(LEAD_V4_26_) and LEAD_V4_26_ in plan["windows"]["options"][0]["owner_clicks"][10],
   "check 26, V4: route A's click 11 (plan and page) adds the lead's sentence on the second paste")
ok("After that you paste the same token once more, into the hidden prompt of a search script that shows only file "
   "names and a count." in q4p26 and note26 is not None
   and "After the removal you paste the same token once more, into the hidden prompt of a search script that shows "
       "only file names and a count." in note26.group(1),
   "check 26, V4: question 4 and the R6-W17 card mention the second paste")
ok("route A: the session puts it in C:\\FrTest\\logs beforehand, as it does make-scan-patterns.cmd" in w17m26,
   "check 26, V4: R6-W17 says the session puts find-test-token.ps1 in C:\\FrTest\\logs on route A")
# V5: the owner's R6-W17 pass in the app's order
p17_26 = html.unescape(how_pass("R6-W17")[1])
pos_v5 = [p17_26.find(x_) for x_ in ("'API key only' chosen with both saved", "then token removed",
                                     "only your API key shown, connected", "next task uses it",
                                     "no file holds the token")]
ok(-1 not in pos_v5 and pos_v5 == sorted(pos_v5) and p17_26 == lines["R6-W17"]["pass"]
   and len(p17_26.split()) <= 35 and "'API key only' set, then the token removed" in lines["R6-W17"]["how"],
   "check 26, V5: R6-W17's card in the app's order: 'API key only' while both are saved, then the token removed, only "
   "the key shown, the next task on it")
# V5: every findstr prefix scan has /i; R6-W02 says why once
SCAN26_P = 'findstr /s /i /m /l /g:"C:\\FrTest\\logs\\scan-patterns.txt"'
ok(sum(s_.count("findstr /s") for s_ in LIVE24_STR) == 4 and sum(s_.count(SCAN26_P) for s_ in LIVE24_STR) == 4
   and not any("findstr /s /m" in s_ for s_ in LIVE24_STR + OWN24_STR) and "findstr /s /m" not in TEXT_ALL
   and I["R6-W02"]["method"].count("/i because findstr can miss matches when it searches for several case-sensitive "
                                   "literal strings of different lengths") == 1,
   "check 26, V5: every findstr prefix scan has /i (4 of 4); R6-W02 says why once")
# V5: question 9 lists the subscription token (owner, plan and page)
q9p26 = html.unescape(re.search(rf'<li id="q-{QNUM["Q9"]}">.*?</li>\s*(?=<li id="q-|</ol>)', H, re.S).group(0))
Q9_TOKEN26_ = ("your subscription token, saved in the test profile only for the subscription check and removed right "
               "after it")
ok(QBY["Q9"]["list"].count(Q9_TOKEN26_) == 1 and Q9_TOKEN26_ in q9p26
   and "your subscription token, saved in the test profile in use only for the subscription check and removed right "
       "after it" in QP["Q9"]["question"],
   "check 26, V5: question 9's PC-change list (owner, page and plan) names the subscription token")
# V5: R7-03's route C entry
ok([(r_["A"], r_["C"], r_["B"]) for r_ in plan["windows"]["items_by_option"] if r_["item"] == "R7-03"]
   == [("yes", "yes, with the launcher", "excluded (hard rules)")],
   "check 26, V5: the Windows table's route C cell for R7-03 is 'yes, with the launcher'")
# V5: the three switch-back sentences
for where_, s_ in (("question 4", q4p26), ("route A's click 11", ra_li[10]), ("route C's click 6", rc_li26[5])):
    ok("right after its task (or its second task, if git was missing)" in s_.lower()
       and "right after its one task" not in s_,
       f"check 26, V5: {where_} says 'right after its task (or its second task, if Git was missing)'")
# V5: the R7-03 card keeps the projects and voice folder promise and the history promise, 45 words for this card only
h703_26, p703_26, _ = how_pass("R7-03")
p703_26 = html.unescape(p703_26)
ok("your projects and voice folder as before" in p703_26 and "set-up files undone without rewriting history" in p703_26
   and all(x_ in p703_26 for x_ in ("Nothing running", "no test keys left", "step P profile unchanged unless you allowed",
                                     "scan finds 0 files", "evidence kept", "you saw the list"))
   and p703_26 == lines["R7-03"]["pass"] and len(p703_26.split()) <= 45,
   "check 26, V5: the R7-03 card keeps the plan bar's promises, your projects and voice folder and the history one "
   "included, in 45 words at most")
ok([x_ for x_ in lines if len(lines[x_]["how"].split()) > 35 or len(lines[x_]["pass"].split()) > 35] == ["R7-03"]
   and all(len(lines[x_][k_].split()) <= LIM26.get((x_, k_), 35) for x_ in lines for k_ in ("how", "pass")),
   "check 26, V5: only R7-03's card goes past 35 words, and none past its limit")
# V6: R6-W17 and totals.known_limits record the missing remove button; the card says it in plain words
NOTE_LEAD26 = ("The app has no button to remove a saved Claude sign-in, so I remove it for you with a Windows command; "
               "this goes on the list of things to fix.")
ok("The missing removal is recorded as a finding for the fix phase" in w17m26
   and "the finding that the app cannot remove a saved Claude credential" in json.dumps(I["R6-W17"]["evidence"])
   and "apps/ui/src/pages/SettingsPage.tsx:947-1019" in T["known_limits"][-1]
   and "runner-key-cli.ts:97-104" in T["known_limits"][-1] and len(T["known_limits"]) == 6,
   "check 26, V6: R6-W17 records the missing remove button as a finding, and totals.known_limits has the line")
ok(note26 is not None and html.unescape(note26.group(1)).startswith(NOTE_LEAD26)
   and pr.get("card_note") == {"R6-W17": html.unescape(note26.group(1))} and H.count('<p class="cnote">') == 1
   and ".cnote{" in re.search(r"<style>(.*?)</style>", H, re.S).group(1),
   "check 26, V6: the R6-W17 card says the app has no button to remove a saved Claude sign-in, in the lead's words")
# owner words: plain, short, no internal codes in the texts changed in check 26
OWN26_T = [lines["R6-W17"]["how"], lines["R6-W17"]["pass"], lines["R7-03"]["pass"], QBY["Q4"]["why"],
           Q9_TOKEN26_, pr["card_note"]["R6-W17"], ra_li[10], rc_li26[5]]
for s_ in OWN26_T:
    ok(not ID_RX.search(s_) and "check 2" not in s_ and "(check" not in s_, f"check 26: plain owner words ({s_[:50]}...)")
for bad in ("cmdkey", "Read-Host", "%USERPROFILE%", "FORERUNNER_HOME", "forerunner-step4"):
    ok(bad not in pr["card_note"]["R6-W17"], f"check 26: the card note does not say '{bad}'")
OWN26 = json.dumps([cov, list(lines.values()), pq, pr], ensure_ascii=False)
for bad in ("check 26", "sk-ant-", "github_pat_", "Anthropic key", "Claude key"):
    ok(bad not in TEXT_ALL and bad not in OWN26, f"check 26: no '{bad}' on the page or in the owner files")
