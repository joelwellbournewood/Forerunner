# 9s. check 27's W1-W4 (plan, owner files and page). The earlier checks changed for it (each message says 'check 27'):
# the verification order (v16 to v26 one place back), the coverage comparisons (the subscription row's how), H7's
# route A click 11, the word limits of Q1-Q8, S1-S8, T1-T9, check 25 and check 26 (LIM27), M2's R6-W16b pass limit,
# T6's and check 25 U1 (e)'s and check 26 V5's R6-W17 pass, T9's R0-04 how, check 25 U1 (b)'s step (2), check 25 U4's
# R1-17 pass ('next Start') and check 26 V1's step (8) words
w17m27 = I["R6-W17"]["method"]
s2_27 = w17m27[w17m27.index("(2) The owner pastes"):w17m27.index("(3) Settings")]
s4_27 = w17m27[w17m27.index("(4) One small coder task"):w17m27.index("(5) Switch-back")]
s5_27 = w17m27[w17m27.index("(5) Switch-back"):w17m27.index("(6) After-record")]
s8_27 = w17m27[w17m27.index("(8) The first paid Windows task"):w17m27.index("On route C the owner double-clicks check-route.cmd")]
cr_27 = w17m27[w17m27.index("On route C the owner double-clicks check-route.cmd"):w17m27.index("On route C the owner's launchers")]
ls_27 = w17m27[w17m27.index("On route C the owner's launchers"):w17m27.index("Source steps (map-windows.json W-17):")]
PS_UTC27_ = "(Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ss.fffZ')"
TS_EX27_ = "2026-12-21T10:01:56.558Z"
# W1: switch-back-time.txt holds the UTC time in the log's ISO form, written with the lead's PowerShell command
ok(MARK26_ in s5_27 and PS_UTC27_ in s5_27 and "in UTC, in the ISO form the daemon's log lines start with" in s5_27
   and "never the PC's local time" in s5_27 and "packages/platform/src/log.ts:133" in s5_27 and ":163" in s5_27
   and "string order is time order" in s5_27,
   "check 27, W1: step (5) writes switch-back-time.txt in UTC, in the log's ISO form, with the lead's PowerShell "
   "command, never in local time")
ok(re.fullmatch(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z", TS_EX27_) is not None and TS_EX27_ in s5_27,
   "check 27, W1: the example time has the form the PowerShell command and the log's toISOString() both give")
# W1: step (8) and check-route.cmd compare UTC text with UTC text and read daemon-shell.log.1 too
ok("the UTC time at the start of the line, its first field, is later than the UTC time in " + MARK26_ in s8_27
   and "compared as text" in s8_27 and "daemon-shell.log.1" in s8_27 and "rotate_log" in s8_27
   and "older lines in the log do not count" not in s8_27,
   "check 27, W1: step (8) compares the line's UTC time as text with the file's and reads daemon-shell.log.1 too")
ok("comparing that UTC time as text with the first field of each line" in cr_27
   and "%FORERUNNER_HOME%\\logs\\daemon-shell.log and, if it exists, %FORERUNNER_HOME%\\logs\\daemon-shell.log.1" in cr_27,
   "check 27, W1: check-route.cmd compares the UTC time as text and reads daemon-shell.log and daemon-shell.log.1")
rc27 = re.search(r'<div class="route"><h3>Route C:.*?</div>', H, re.S).group(0)
rc_li27 = [html.unescape(re.sub(r"<[^>]+>", "", x)) for x in re.findall(r"<li>(.*?)</li>", rc27, re.S)]
ok(len(rc_li27) == 7 and "writes the time to " + MARK26_ + " in UTC, the form the app's log lines start with, for "
   "example " + TS_EX27_ in rc_li27[5]
   and "it reads only log lines whose UTC time is later than that time, in daemon-shell.log and, if there is one, "
       "daemon-shell.log.1" in rc_li27[5]
   and rc_li27[5] == re.sub(r"^\d+\. ", "", {o_["id"]: o_ for o_ in plan["windows"]["options"]}["C"]["owner_clicks"][5]),
   "check 27, W1: route C's click 6 (page and plan) says the time is written in UTC and check-route.cmd reads both logs")
# W2: R0-04's card names at least three faults, the count of the rest, and that the placeholder went to Anthropic
h004_27 = html.unescape(how_pass("R0-04")[0])
F004_27 = [x_ for x_ in ("Stop presses took 12 to 24 seconds", "covers the run bar", "CHF 3.00 against a 0.50",
                         "without reading it back") if x_ in h004_27]
M004_27 = I["R0-04"]["method"]
LIST004_27 = M004_27[M004_27.index("Findings for the fix phase, by name: ") + len("Findings for the fix phase, by name: "):
                     M004_27.index(". Afterwards fr-p's checksum")]
depth_, n004_27 = 0, 1
for i_, ch_ in enumerate(LIST004_27):
    depth_ += (ch_ == "(") - (ch_ == ")")
    n004_27 += depth_ == 0 and LIST004_27.startswith("; ", i_)
ok(len(F004_27) >= 3 and n004_27 == 10 and "and " + {6: "six"}.get(n004_27 - len(F004_27), "?") + " more" in h004_27
   and "a sign-in placeholder went to Anthropic and was refused, 0 tokens, 0 cost" in h004_27
   and "Start was refused" not in h004_27 and "so the placeholder went to Anthropic (refused, 0 tokens, 0 cost)" in M004_27
   and h004_27 == lines["R0-04"]["how"] and len(h004_27.split()) <= 70,
   "check 27, W2: R0-04's card names 4 faults and 'six more' (R0-04's list of findings has 10), and says the "
   "placeholder went to Anthropic and was refused at 0 tokens, 0 cost (70 words at most)")
# W3: R1-17's pass has the 5-second rule with the rehearsal's 12 to 24 seconds; the six others the short form
R117_SENT27_ = ("The time from your press to the app getting it is timed too; over 5 seconds is a fault (the free "
                "rehearsal saw 12 to 24 seconds).")
SHORT27_ = "Press-to-app time over 5 seconds is a fault."
p117_27 = html.unescape(how_pass("R1-17")[1])
ok(R117_SENT27_ in p117_27 and p117_27 == lines["R1-17"]["pass"] and len(p117_27.split()) <= 60,
   "check 27, W3: R1-17's pass (page and owner file) times the press-to-app delay: over 5 seconds is a fault, the "
   "rehearsal saw 12 to 24 seconds")
for x_ in STOP27[1:]:
    p_ = html.unescape(how_pass(x_)[1])
    ok(p_.endswith(" " + SHORT27_) and p_.count(SHORT27_) == 1 and p_ == lines[x_]["pass"] and len(p_.split()) <= 60,
       f"check 27, W3: {x_}'s pass ends with the short press-to-app rule (60 words at most)")
cards27 = [html.unescape(m_.group(0)) for m_ in re.finditer(r'<li class="it"><div class="ith">.*?</li>', H, re.S)]
ref27 = [re.search(r'<span class="ref">ref ([^<]*)</span>', c_).group(1) for c_ in cards27]
ok(sorted({r_ for r_, c_ in zip(ref27, cards27) if SHORT27_ in c_}) == sorted(STOP27[1:])
   and {r_ for r_, c_ in zip(ref27, cards27) if R117_SENT27_ in c_} == {"R1-17"}
   and all(SHORT27_ in c_ for r_, c_ in zip(ref27, cards27) if r_ in STOP27[1:])
   and all(R117_SENT27_ in c_ for r_, c_ in zip(ref27, cards27) if r_ == "R1-17")
   and TEXT_ALL.count(SHORT27_) == sum(r_ in STOP27[1:] for r_ in ref27),
   "check 27, W3: on the page the short rule is on the six cards (each copy, the never-cut list's too) and the long "
   "one on R1-17's")
ok(ref27.count("R0-04") == 2 and all("<b>How:</b> " + h004_27 + "</p>" in c_ for r_, c_ in zip(ref27, cards27)
                                     if r_ == "R0-04"),
   "check 27, W2: both R0-04 cards on the page (its run and the never-cut list) show the new How line")
# W4: route C's click 6 sets 'API key only' before remove-test-token.cmd and names nogit-inuse.cmd
LAUNCH27 = ["make-scan-patterns.cmd", "record-before.cmd", "nogit-inuse.cmd", "remove-test-token.cmd",
            "record-after.cmd", "find-test-token.ps1", "check-route.cmd", "record-end.cmd"]
ok(all(rc_li27[5].count(x_) == 1 for x_ in LAUNCH27)
   and [rc_li27[5].index(x_) for x_ in LAUNCH27] == sorted(rc_li27[5].index(x_) for x_ in LAUNCH27)
   and rc_li27[5].index("'Which Claude does the work' -> 'API key only'") < rc_li27[5].index("remove-test-token.cmd"),
   "check 27, W4: route C's click 6 names the eight launchers in order, nogit-inuse.cmd among them, and sets 'API key "
   "only' before remove-test-token.cmd")
v27 = plan["verification"].get("v4_fix27", {})
ok(v27.get("lists", {}).get("route C launchers (W4)") == LAUNCH27
   and v26.get("lists", {}).get("route C launchers (V2)") == LAUNCH26,
   "check 27, W4: the recorded launcher list is the one route C names, with nogit-inuse.cmd (check 26's kept)")
ok("nogit-inuse.cmd" in s4_27 and "keeps FORERUNNER_HOME of the profile in use" in s4_27
   and "nogit-inuse.cmd (4, only if Git was missing; check 27)" in ls_27,
   "check 27, W4: R6-W17's step (4) and its route C launcher list name nogit-inuse.cmd")
# W4: the coverage row says two tasks on the PC if Git was missing (owner file and page)
SUB_HOW27_ = ("On Linux, the subscription test profile runs one chat answer and one task; on your PC one task (two if Git "
              "was missing), cut first if money runs short.")
ok(cov_after[SUB_ROW]["how"] == SUB_HOW27_ and len(SUB_HOW27_.split()) <= 30
   and "<tr><td>" + SUB_ROW + "</td><td><span class=\"chip st-d\">Tested, method still a draft</span></td><td>"
       + html.escape(SUB_HOW27_, quote=False) + "</td>" in H,
   "check 27, W4: the subscription coverage row (owner file and page) says 'on your PC one task (two if Git was "
   "missing)'")
# W4: R6-W17's pass is the lead's (48 words, limit 50) and its title the lead's (18 words)
L17_PASS27_ = ("The task runs, or the app says what is missing. 'API key only' is chosen while both are saved; then the "
               "token is removed, and Settings says only your API key is saved ('Claude: connected (API key)'); the next "
               "task uses the key; no file holds the token.")
T17_27_ = "Settings switched to the Claude subscription, then a small task runs (a second one if Git is missing)"
li17_27 = item_li("R6-W17")
ok(html.unescape(how_pass("R6-W17")[1]) == L17_PASS27_ == lines["R6-W17"]["pass"] and len(L17_PASS27_.split()) == 48
   and "'Claude: connected (API key)'" in L17_PASS27_,
   "check 27, W4: R6-W17's pass is the lead's 48 words and names 'Claude: connected (API key)'")
ok(lines["R6-W17"]["title"] == T17_27_ and T17_27_ in li17_27 and len(T17_27_.split()) == 18,
   "check 27, W4: R6-W17's title is the lead's (18 words, the limit for this card)")
# W4: route A's click 11 names the setup assistant's buttons; step (2) carries the code lines
ok(all(x_ in ra_li[10] for x_ in ("'Open the setup assistant'", "'Claude subscription'", "'Subscription token'"))
   and ".tsx" not in ra_li[10] and "never in chat" in ra_li[10]
   and ra_li[10] == re.sub(r"^\d+\. ", "", {o_["id"]: o_ for o_ in plan["windows"]["options"]}["A"]["owner_clicks"][10]),
   "check 27, W4: route A's click 11 (page and plan) names 'Open the setup assistant', 'Claude subscription' and "
   "'Subscription token', in plain words")
ok(all(x_ in s2_27 for x_ in ("'Open the setup assistant' (apps/ui/src/pages/SettingsPage.tsx:1023)",
                              "'Claude subscription' (apps/ui/src/pages/SetupPage.tsx:621)",
                              "'Subscription token' (SetupPage.tsx:688")),
   "check 27, W4: R6-W17's step (2) names the three controls with their code lines")
# W4: the card note, the known limit and the compose.ts citations
ok(note26 is not None and html.unescape(note26.group(1)).endswith(
       "'The test profile in use' is the second Windows test profile if one was made earlier, otherwise the first."),
   "check 27, W4: the R6-W17 card note says 'the second Windows test profile'")
ok("nothing deletes a saved Claude credential: packages/runtime/src/secrets/resolver.ts:92-94 only forwards a delete, "
   "and no caller uses it for one" in T["known_limits"][-1] and "calls a vault's delete except" not in T["known_limits"][-1],
   "check 27, W4: the known limit says nothing deletes a saved Claude credential (resolver.ts:92-94)")
LIVE27 = json.dumps({k: v for k, v in plan.items() if k not in ("verification", "changes_after_review")},
                    ensure_ascii=False)
ok("compose.ts:2022; check 27)" in I["R6-W01"]["method"] and "compose.ts:2020" not in LIVE27,
   "check 27, W4: R6-W01 (and R0-13) cite compose.ts:2022, where the vault is opened")
# the round's record, money and plain words
ok(list(plan["verification"])[-1] == "v4_fix27" and list(v27.get("decisions", {})) == ["W1", "W2", "W3", "W4"]
   and all(v27.get(k) for k in ("w1_code", "w2_list", "w4_code", "applied", "lists", "deviations", "not_done_here"))
   and v27.get("totals", "").startswith("unchanged: planned 44.65, conditional 1.20, optional 3.35")
   and "W1-W4 add no model call" in v27.get("totals", ""),
   "check 27: verification.v4_fix27 is the last record, with W1-W4, its code lists, applied list and totals (no model "
   "call added)")
ok(close(T["planned_usd"], 44.65) and close(T["conditional_usd"], 1.2) and close(T["optional_usd"], 3.35)
   and close(T["retry_allowance_usd"], 5.0) and close(T["planned_plus_reserve_usd"], 65.85)
   and close(T["margin_usd"], 7.15) and close(T["margin_to_outer_bound_usd"], 28.95)
   and (RUNP["R6"]["usd"], RUNP["R6"]["stop_at_usd"]) == (7.15, 10.0),
   "check 27: W1-W4 change no money: planned 44.65, conditional 1.20, optional 3.35, retries 5.00, bar end 65.85, "
   "margins 7.15 and 28.95; R6 USD 7.15 under its USD 10 stop")
with open(os.path.join(P, "check27", "backup", "owner", "coverage.json")) as fh:  # check 27: fix26's output
    cov_b27 = json.load(fh)
ok([r_["feature"] for r_ in cov["rows"] if r_ not in cov_b27["rows"]] == [SUB_ROW]
   and [{k_: v_ for k_, v_ in r_.items() if k_ != "how"} for r_ in cov_b27["rows"]]
   == [{k_: v_ for k_, v_ in r_.items() if k_ != "how"} for r_ in cov["rows"]]
   and cov_b27["counts"] == cov["counts"] and cov_b27["by_area"] == cov["by_area"],
   "check 27: only the subscription row's how changes; no status, count or area total")
OWN27_T = [h004_27, p117_27, L17_PASS27_, T17_27_, SUB_HOW27_, ra_li[10], rc_li27[5], html.unescape(note26.group(1))]
OWN27_T += [lines[x_]["pass"] for x_ in STOP27[1:]]
for s_ in OWN27_T:
    ok(not ID_RX.search(s_) and "check 2" not in s_ and "(check" not in s_ and ".ts:" not in s_,
       f"check 27: plain owner words ({s_[:50]}...)")
OWN27 = json.dumps([cov, list(lines.values()), pq, pr], ensure_ascii=False)
for bad in ("check 27", "Start was refused", "fr-4b", "fr-4c", "shelf-c", "shelf-q"):
    ok(bad not in TEXT_ALL and bad not in OWN27, f"check 27: no '{bad}' on the page or in the owner files")
