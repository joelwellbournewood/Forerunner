# ---------- check 27: final checks (W1-W4, the lead's new self-checks) ----------
import datetime  # check 27: W1 checks the time form
LIVE27F = json.dumps({k: v for k, v in p.items() if k not in ("verification", "changes_after_review")},
                     ensure_ascii=False)
OWN27F = json.dumps([cov, own, pq, pr, pf, rev], ensure_ascii=False)
w17f_ = I["R6-W17"]["method"]
cla27_ = WOPT["A"]["owner_clicks"]
clc27_ = WOPT["C"]["owner_clicks"]
# W1: switch-back-time.txt holds the UTC time in the log's own ISO form, written with the lead's PowerShell form
assert w17f_.count(W17_MARK27) == 1 and PS_UTC27 in W17_MARK27 and PS_CMD27 in W17_MARK27 and \
    "in UTC, in the ISO form the daemon's log lines start with" in W17_MARK27 and MARK26 in W17_MARK27
assert PS_UTC27 == "(Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ss.fffZ')"
assert "never the PC's local time, such as %DATE% %TIME% or a plain Get-Date" in W17_MARK27
assert "packages/platform/src/log.ts:133 'ts: new Date().toISOString()', :163" in W17_MARK27
assert W17_DEL27.count(W17_MARK27) == 1  # step (5)
# the lead's format and the log's toISOString() give the same text: 24 characters, three decimals, a Z
assert re.fullmatch(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z", TS_EX27) and len(TS_EX27) == 24
assert datetime.datetime.strptime(TS_EX27, "%Y-%m-%dT%H:%M:%S.%fZ").isoformat(timespec="milliseconds") + "Z" == TS_EX27
FORM_RE27 = TS_FORM27.replace(".", r"\.")
for a_, b_ in (("yyyy", r"\d{4}"), ("MM", r"\d\d"), ("dd", r"\d\d"), ("HH", r"\d\d"), ("mm", r"\d\d"), ("ss", r"\d\d"),
               ("fff", r"\d{3}")):
    FORM_RE27 = FORM_RE27.replace(a_, b_, 1)
assert re.fullmatch(FORM_RE27, TS_EX27), FORM_RE27
# string order is time order for two such times (a day boundary and a ten-hour step)
for early_, late_ in (("2026-12-21T23:59:59.999Z", "2026-12-22T00:00:00.000Z"),
                      ("2026-12-21T09:59:59.000Z", "2026-12-21T10:00:00.000Z")):
    assert early_ < late_ and datetime.datetime.strptime(early_, "%Y-%m-%dT%H:%M:%S.%fZ") < \
        datetime.datetime.strptime(late_, "%Y-%m-%dT%H:%M:%S.%fZ")
# W1: step (8) and check-route.cmd compare UTC text with UTC text and read daemon-shell.log.1 too
assert W17_LOG27.count(W17_S8_27) == 1 and "the UTC time at the start of the line, its first field" in W17_LOG27 and \
    "compared as text" in W17_LOG27 and "string order is time order" in W17_LOG27
assert LOG1_27 in W17_LOG27 and W17_LOG27.count(W17_LOG1_27) == 1 and "supervisor.rs:47-49, :61-82 rotate_log, :127" in \
    W17_LOG27
assert w17f_.count(CHECK_ROUTE27) == 1 and CHECK_ROUTE27.count(W17_CR27) == 1 and \
    "comparing that UTC time as text with the first field of each line" in CHECK_ROUTE27 and \
    "%FORERUNNER_HOME%\\logs\\" + LOG1_27 in CHECK_ROUTE27
assert "older lines in the log do not count" not in w17f_ and W17_S8_OLD27 not in w17f_ and W17_CR_OLD27 not in w17f_
# W1: route C's click 6 says the time is written in UTC and check-route.cmd reads both logs
assert clc27_[5] == C_LAUNCH27 and "writes the time to " + MARK26 + " in UTC, the form the app's log lines start with, " \
    "for example " + TS_EX27 in C_LAUNCH27
assert "it reads only log lines whose UTC time is later than that time, in daemon-shell.log and, if there is one, " + \
    LOG1_27 in C_LAUNCH27
# W2: R0-04's card names at least three faults, the count of the rest, and the placeholder's real outcome
assert L["R0-04"]["how"] == L004_HOW27 and words(L004_HOW27) <= lim27("R0-04", "how") == 70
named27_ = [f_ for f_ in ("12 to 24 seconds", "covers the run bar", "CHF 3.00 against a 0.50", "without reading it back")
            if f_ in L004_HOW27]
assert len(named27_) >= 3 and len(named27_) == len(R004_NAMED27) == 4
assert "and " + NUM_WORD27 + " more" in L004_HOW27 and R004_MORE27 == len(R004_FINDINGS27) - len(R004_NAMED27) == 6
assert "placeholder went to Anthropic and was refused, 0 tokens, 0 cost" in L004_HOW27 and \
    "Start was refused" not in L004_HOW27 and "was walked" in L004_HOW27 and " passed." not in L004_HOW27
assert "Start was refused" not in OWN27F and "Start was refused" not in LIVE27F and OWN27F.count(L004_HOW27) == 1
# W3: R1-17's pass has the 5-second rule with the rehearsal's 12 to 24 seconds; the six others have the short form
assert L["R1-17"]["pass"] == L117_PASS27 and L117_PASS27.count(R117_SENT27) == 1 and "12 to 24 seconds" in R117_SENT27 \
    and "over 5 seconds is a fault" in R117_SENT27 and words(L117_PASS27) <= lim27("R1-17", "pass") == 60
for x_ in SIX_STOP27:
    assert L[x_]["pass"].endswith(" " + SHORT27) and L[x_]["pass"].count(SHORT27) == 1, x_
    assert L[x_]["pass"] == PASS_OLD27[x_] + " " + SHORT27 and words(L[x_]["pass"]) <= lim27(x_, "pass") == 60, x_
assert sum(L[x_]["pass"].count(SHORT27) for x_ in L) == 6 and sum(L[x_]["pass"].count(R117_SENT27) for x_ in L) == 1
assert OWN27F.count(SHORT27) == 6 and OWN27F.count(R117_SENT27) == 1
assert sorted(STOP27) == sorted(["R1-17"] + SIX_STOP27) and len(set(STOP27)) == 7
# W4: route C's click 6 sets 'API key only' before remove-test-token.cmd, and names nogit-inuse.cmd
assert C_LAUNCH27.index("'Which Claude does the work' -> 'API key only'") < C_LAUNCH27.index("remove-test-token.cmd")
assert C_LAUNCH27.index(NOGIT27) < C_LAUNCH27.index("'API key only'") and C_LAUNCH27.count(NOGIT27) == 1
assert [l_ for l_ in LAUNCHERS27 if C_LAUNCH27.count(l_) == 1] == LAUNCHERS27
assert sorted(LAUNCHERS27, key=C_LAUNCH27.index) == LAUNCHERS27
# W4: nogit-inuse.cmd in step (4), R6-W17's route C launcher list and this round's record
assert W17_STEP4_27.count(NOGIT27) == 1 and "keeps FORERUNNER_HOME of the profile in use" in W17_STEP4_27 and \
    "without Git on the search path" in W17_STEP4_27
assert w17f_.count(W17_LIST27) == 1 and w17f_.count(NOGIT27) == 2 and W17_LIST_OLD27 not in w17f_
assert p["verification"]["v4_fix27"]["lists"]["route C launchers (W4)"] == LAUNCHERS27 and NOGIT27 in LAUNCHERS27
assert p["verification"]["v4_fix26"]["lists"]["route C launchers (V2)"] == LAUNCHERS26  # kept as check 26 wrote it
# W4: the coverage row says two tasks on the PC if Git was missing
assert row("Pay through your Claude subscription")["how"] == SUB_HOW27 and "on your PC one task (two if Git was " \
    "missing)" in SUB_HOW27 and words(SUB_HOW27) <= 30 and "the subscription test profile" in SUB_HOW27
# W4: R6-W17's pass is the lead's sentence (48 words, limit 50) and its title the lead's (18 words, limit 18)
assert L["R6-W17"]["pass"] == L17_PASS27 == (
    "The task runs, or the app says what is missing. 'API key only' is chosen while both are saved; then the token is "
    "removed, and Settings says only your API key is saved ('Claude: connected (API key)'); the next task uses the key; "
    "no file holds the token.") and words(L17_PASS27) == 48 <= lim27("R6-W17", "pass") == 50
assert "'Claude: connected (API key)'" in L17_PASS27
assert L["R6-W17"]["title"] == T17_27 == ("Settings switched to the Claude subscription, then a small task runs (a second "
                                         "one if Git is missing)") and words(T17_27) == lim27("R6-W17", "title") == 18
# W4: route A's click 11 and R6-W17's step (2) name the setup assistant's buttons as the app shows them
assert cla27_[10] == CLICK11_27 and CLICK11_27.count(CLICK11_A27) == 1
for have_ in ("'Open the setup assistant'", "'Claude subscription'", "'Subscription token'"):
    assert have_ in CLICK11_27 and have_ in W17_S2_27, have_
assert ".tsx" not in CLICK11_27 and "never in chat" in CLICK11_27
assert w17f_.count(W17_S2_27) == 1 and "apps/ui/src/pages/SettingsPage.tsx:1023" in W17_S2_27 and \
    "apps/ui/src/pages/SetupPage.tsx:621" in W17_S2_27 and "SetupPage.tsx:688" in W17_S2_27
# W4: the known limit, R6-W01 and R0-13 cite the code as it is
assert t["known_limits"][5] == KL_REMOVE27 and "nothing deletes a saved Claude credential: " \
    "packages/runtime/src/secrets/resolver.ts:92-94 only forwards a delete, and no caller uses it for one" in KL_REMOVE27
assert "calls a vault's delete except" not in LIVE27F
assert "compose.ts:2022; check 27)" in I["R6-W01"]["method"] and "compose.ts:2020" not in LIVE27F
assert I["R0-13"]["sources"][0] == "packages/runtime/src/daemon/compose.ts:2022" and "compose.ts:2022" in \
    I["R0-13"]["why_at_risk"]
# W4: the card note names the second Windows test profile
assert pr["card_note"]["R6-W17"] == CARD_NOTE27 and CARD_NOTE27.endswith(
    "'The test profile in use' is the second Windows test profile if one was made earlier, otherwise the first.")
# the owner word limits: every card within its limit; the raised ones are exactly LIM27's
for x_ in L:
    for k_ in ("title", "how", "pass"):
        assert words(L[x_][k_]) <= lim27(x_, k_), (x_, k_)
assert {k_: v_ for k_, v_ in LIM27.items() if k_ not in LIM26} == dict(
    [(("R0-04", "how"), 70), (("R1-17", "pass"), 60), (("R6-W17", "pass"), 50), (("R6-W17", "title"), 18)]
    + [((x_, "pass"), 60) for x_ in SIX_STOP27])
assert all(v_ - (12 if k_[1] == "title" else 35) <= 25 for k_, v_ in LIM27.items() if k_[0] in STOP27)  # W3: up to +25
# owner words: plain, no internal codes or check tags
OWN_T27 = ([L004_HOW27, L117_PASS27, L17_PASS27, T17_27, CARD_NOTE27, SUB_HOW27, CLICK11_27, C_LAUNCH27]
           + [L[x_]["pass"] for x_ in SIX_STOP27])
for s_ in OWN_T27:
    assert not OWN_ID_RE.search(s_) and "check 2" not in s_ and "(check" not in s_ and ".ts:" not in s_, s_[:80]
assert "check 27" not in OWN27F and "check 26" not in OWN27F
for bad_ in ("Anthropic key", "Claude key", "sk-ant-", "github_pat_"):
    assert bad_ not in OWN27F, bad_
assert not re.search(r"\bQ[67]\b", LIVE27F) and "(in part)" not in OWN27F
for bad_ in ("fr-4b", "fr-4c", "shelf-c", "shelf-q"):
    assert all(bad_ not in s_ for s_ in OWN_T27), bad_
# money: W1-W4 change no cost, no run and no total; no model call is added (the check 26 block above compares every
# item's cost and every run's money fields with the backup)
assert all(I[x_]["cost_usd"] == I0[x_]["cost_usd"] for x_ in I) and set(I) == set(I0)
assert (t["planned_usd"], t["conditional_usd"], t["optional_usd"], t["retry_allowance_usd"],
        t["planned_plus_reserve_usd"], t["margin_usd"], t["margin_to_outer_bound_usd"]) == \
    (44.65, 1.2, 3.35, 5.0, 65.85, 7.15, 28.95)
assert (RUNS["R6"]["usd"], RUNS["R6"]["stop_at_usd"]) == (7.15, 10.0)
# the record of this round is last
v27_ = p["verification"]["v4_fix27"]
assert list(p["verification"])[-1] == "v4_fix27" and list(v27_["decisions"]) == ["W1", "W2", "W3", "W4"]
assert v27_["applied"] == applied and len(applied) >= 20 and v27_["lists"]["earlier self-checks changed"] == \
    EARLIER_CHANGED27 and v27_["totals"].startswith("unchanged: planned 44.65") and \
    "W1-W4 add no model call" in v27_["totals"]
assert v27_["w1_code"] == W1_CODE and v27_["w4_code"] == W4_CODE and v27_["w2_list"] == W2_LIST
assert all(any(a_["where"].startswith(w_) for a_ in applied) for w_ in (
    "items[R6-W17]", "windows.options[A].owner_clicks", "windows.options[C].owner_clicks", "owner R0-04", "owner R1-17",
    "owner R6-W17", "owner plain-runs.card_note", "owner coverage.rows[subscription]", "totals.known_limits",
    "items[R6-W01]", "items[R0-13]"))
