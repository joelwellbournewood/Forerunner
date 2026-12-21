# ---------- check 26: final checks (V1-V6, the lead's new self-checks) ----------
PB26 = load(os.path.join(B, "plan.v4.json"))
RUNS_B26 = {r_["id"]: r_ for r_ in PB26["runs"]}
LIVE26F = json.dumps({k: v for k, v in p.items() if k not in ("verification", "changes_after_review")},
                     ensure_ascii=False)
OWN26F = json.dumps([cov, own, pq, pr, pf, rev], ensure_ascii=False)
ALL26 = (list(strings24({k: v for k, v in p.items() if k not in ("verification", "changes_after_review")}, "plan"))
         + list(strings24({"cov": cov, "own": own, "pq": pq, "pr": pr, "pf": pf, "rev": rev}, "owner"))
         + [("gen_page.py", page_src)])
w17n_ = I["R6-W17"]["method"]
cla_ = WOPT["A"]["owner_clicks"]
clc_ = WOPT["C"]["owner_clicks"]
# V1: R6-W17's token removal and log check name forerunner-step4b and home2 for R6-W16b's yes route
assert w17n_.count(W17_CC26) == 1 and W17_CC26.count(W17_DEL26) == 1 and W17_CC26.count(W17_LOG26) == 1
for s_, where_ in ((W17_DEL26, "step (5)"), (W17_LOG26, "step (8)"), (W17_BAR_ADD26, "bar"), (W20_TOKEN26, "R6-W20"),
                   (R6_STOP5_26, "R6 stops[5]"), (Q4_KEPT26, "Q4.why")):
    assert "forerunner-step4b" in s_ or "C:\\FrTest\\home2\\logs" in s_, where_
    assert "R6-W16b's yes route" in s_, where_
assert "forerunner-step4b" in W17_DEL26 and "C:\\FrTest\\home2" in W17_DEL26 and "compose.ts:2022" in W17_DEL26
assert "C:\\FrTest\\home2\\logs\\daemon-shell.log" in W17_LOG26 and "C:\\FrTest\\home\\logs\\daemon-shell.log" in W17_LOG26
assert "forerunner-step4b" in W17_BAR_ADD26 and "C:\\FrTest\\home2\\logs\\daemon-shell.log" in W17_BAR_ADD26
assert "forerunner-step4b" in W20_TOKEN26 and "C:\\FrTest\\home2\\logs" in R6_STOP5_26 and "forerunner-step4b" in Q4_KEPT26
assert I["R6-W17"]["bar"].endswith(W17_BAR_ADD26) and I["R6-W20"]["method"].count(W20_TOKEN26) == 1
assert RUNS["R6"]["stops"][5] == R6_STOP5_26 and Q["Q4"]["why"].count(Q4_KEPT26) == 1
assert L["R6-W17"]["how"] == L17_HOW26 and "the test profile in use" in L17_HOW26
assert CARD_NOTE26.endswith("'The test profile in use' is the second test profile if one was made earlier, otherwise "
                            "the first.")
assert "remove-test-token.cmd does the same after he types yes, taking the profile from the FORERUNNER_HOME it runs " \
    "under" in W17_DEL26
assert "the newest 'billing source picked' line written after the switch-back" in W17_LOG26 and \
    "older lines in the log do not count" in W17_LOG26 and MARK26 in W17_LOG26 and MARK26 in W17_DEL26
assert "the next task's log" not in I["R6-W17"]["bar"] + w17n_ + RUNS["R6"]["setup"]
# V1: the no-Git run keeps the same profile and changes only PATH
assert W17_CC26.count(W17_STEP4_26) == 1 and "keeps the test profile in use and its FORERUNNER_HOME" in W17_STEP4_26 \
    and "changes only PATH" in W17_STEP4_26 and "it does not use nogit-home or the step4nogit profile" in W17_STEP4_26
assert "C:\\FrTest\\home2 on R6-W16b's yes route" in W17_STEP4_26
# V2: check-route.cmd in route C's click 6 and launcher list, with a stop on STOP; it prints only OK or STOP
assert clc_[5] == C_LAUNCH26 and C_LAUNCH26.count("check-route.cmd") == 1 and "on STOP" in C_LAUNCH26 and \
    "stop there and tell Claude" in C_LAUNCH26 and "'Claude: connected (API key)'" in C_LAUNCH26
assert p["verification"]["v4_fix26"]["lists"]["route C launchers (V2)"] == LAUNCHERS26 and "check-route.cmd" in LAUNCHERS26
assert "route C launchers (U4)" not in p["verification"]["v4_fix26"]["lists"]
assert w17n_.count(CHECK_ROUTE26) == 1 and OK26 in CHECK_ROUTE26 and STOP26 in CHECK_ROUTE26 and \
    "never any other log text" in CHECK_ROUTE26 and "The checklist stops there on STOP" in CHECK_ROUTE26 and \
    "fails safe" in CHECK_ROUTE26
assert w17n_.count(W17_LAUNCH26) == 1 and "check-route.cmd (8; check 26)" in W17_LAUNCH26
assert OK26 in W17_BAR_ADD26 and "check-route.cmd" in RUNS["R6"]["setup"] and "check-route.cmd prints" in R6_STOP5_26
# V3: R6's sixth stop and the page next to question 4 say what a yes and a no mean
for s_ in (R6_STOP5_26, PQ4_SWITCH26):
    assert s_.index("Yes:") < s_.index("No:") < s_.index("Either way the free Windows checks and the clean-up")
assert "Yes: the token is removed again" in R6_STOP5_26 and "only then do the remaining paid Windows checks go on" in \
    R6_STOP5_26 and "No: the remaining paid Windows checks are reported as not tried" in R6_STOP5_26
assert "Yes: I remove the token again, restart the app and check the next task again before the other paid Windows " \
    "checks go on. No: those checks are reported as not tried. Either way the free Windows checks and the clean-up " \
    "run." in PQ4_SWITCH26 and PQ["Q4"]["why"].count(PQ4_SWITCH26) == 1
# V4: route A's click 11, question 4 and the R6-W17 card name the second paste into find-test-token.ps1
LEAD_V4_26 = ("After the switch-back, right-click C:\\FrTest\\logs\\find-test-token.ps1 -> Run with PowerShell and paste "
              "the same token into its hidden prompt; it prints only file names and a count.")
assert cla_[10] == CLICK11_26 and CLICK11_26.endswith(LEAD_V4_26)
assert "paste the same token once more, into the hidden prompt" in PQ4_SWITCH26 and \
    "paste the same token once more, into the hidden prompt" in CARD_NOTE26 and \
    "pastes the same token once more, into the hidden prompt of find-test-token.ps1" in Q4_KEPT26
assert pr["card_note"] == {"R6-W17": CARD_NOTE26}
assert w17n_.count(W17_FIND_NEW26) == 1 and "route A: the session puts it in C:\\FrTest\\logs beforehand, as it does " \
    "make-scan-patterns.cmd" in W17_FIND_NEW26
# V5: the owner's R6-W17 pass and card in the app's order
at_v5_ = [L17_PASS26.index(s_) for s_ in ("'API key only' chosen with both saved", "then token removed",
                                           "only your API key shown, connected", "next task uses it",
                                           "no file holds the token")]
assert at_v5_ == sorted(at_v5_) and L["R6-W17"]["pass"] == L17_PASS26 and words(L17_PASS26) <= 35
assert "'API key only' set, then the token removed" in L17_HOW26 and words(L17_HOW26) <= 35
# V5: every findstr prefix scan has /i; R6-W02 says why once
for where_, s_ in ALL26:
    assert "findstr /s /m" not in s_, where_
    for m_ in re.finditer(r"findstr /s", s_):
        assert s_[m_.start():].startswith(SCAN26), (where_, s_[m_.start():m_.start() + 80])
assert sum(s_.count(SCAN26) for _, s_ in ALL26) == 4 and I["R6-W02"]["method"].count(W02_WHY26) == 1 and \
    LIVE26F.count("/i because findstr can miss matches") == 1
assert I["R6-W02"]["method"].count(W02_A26) == 1 and I["R6-W02"]["method"].count(W02_B26) == 1
# V5: question 9 lists the subscription token (owner and plan)
assert PQ["Q9"]["list"][6] == Q9_TOKEN26 and PQ["Q9"]["list"].count(Q9_TOKEN26) == 1 and \
    Q9_TOKEN26 == ("your subscription token, saved in the test profile only for the subscription check and removed "
                   "right after it")
assert Q["Q9"]["question"].count(Q9_Q26) == 1 and "your subscription token, saved in the test profile in use only for " \
    "the subscription check and removed right after it" in Q9_Q26
# V5: R7-03's route C entry says 'with the launcher'; the others are as they were
assert WIN["R7-03"]["C"] == "yes, with the launcher" and WIN["R7-03"]["A"] == "yes" and \
    WIN["R7-03"]["B"] == "excluded (hard rules)"
IBO_B26 = {x_["item"]: x_ for x_ in PB26["windows"]["items_by_option"]}
assert {k_: v_ for k_, v_ in WIN.items() if k_ != "R7-03"} == {k_: v_ for k_, v_ in IBO_B26.items() if k_ != "R7-03"}
# V5: the three switch-back sentences say 'right after its task (or its second task, if Git was missing)'
for where_, s_ in (("owner Q4", PQ4_SWITCH26), ("route A click 11", CLICK11_26), ("route C click 6", C_LAUNCH26)):
    assert "right after its task (or its second task, if git was missing)" in s_.lower(), where_
    assert "right after its one task" not in s_ and "right after that task" not in s_, where_
# V5: the R7-03 card keeps the projects and voice folder promise and the history promise (45 words, this card only)
assert L["R7-03"]["pass"] == L703_PASS26 and "your projects and voice folder as before" in L703_PASS26 and \
    "set-up files undone without rewriting history" in L703_PASS26 and words(L703_PASS26) <= 45
for promise_ in ("Nothing running", "no test keys left", "step P profile unchanged unless you allowed",
                 "scan finds 0 files", "evidence kept", "you saw the list", "only agreed entries are gone",
                 "the rest untouched"):
    assert promise_ in L703_PASS26, promise_
assert "the owner's own app shows his projects" in I["R7-03"]["bar"] and "dependencies\\voice folder" in \
    I["R7-03"]["bar"] and "reverting commit on main, with no force-push" in I["R7-03"]["bar"]
assert LIM26 == {("R7-03", "how"): 45, ("R7-03", "pass"): 45} and all(
    words(L[x_][k_]) <= lim26(x_, k_) for x_ in L for k_ in ("how", "pass"))
assert [x_ for x_ in L if words(L[x_]["how"]) > 35 or words(L[x_]["pass"]) > 35] == ["R7-03"]
# V6: R6-W17 and totals.known_limits record the missing remove button; the card says it in plain words
assert "The missing removal is recorded as a finding for the fix phase (check 26)" in W17_DEL26 and \
    "the token is removed with cmdkey only because the app cannot do it" in W17_DEL26
assert I["R6-W17"]["evidence"].count(W17_EV26) == 1 and "cannot remove a saved Claude credential" in W17_EV26
assert t["known_limits"][-1] == KL_REMOVE26 and len(t["known_limits"]) == 6 and \
    t["known_limits"][:-1] == PB26["totals"]["known_limits"]
for have_ in ("apps/ui/src/pages/SettingsPage.tsx:947-1019", "runner-key-cli.ts:97-104", "finding for the fix phase",
              "cmdkey"):
    assert have_ in KL_REMOVE26, have_
assert CARD_NOTE26.startswith("The app has no button to remove a saved Claude sign-in, so I remove it for you with a "
                              "Windows command; this goes on the list of things to fix.")
assert page_src.count(CARD_CSS26) == 1 and page_src.count(CARD_DEF26) == 1 and page_src.count(CARD_BODY26) == 1 and "CARD_NOTE = pr.get(\"card_note\", {})" \
    in page_src
# owner words: plain, no internal codes or check tags, no Windows command words on the card note
OWN_T26 = [L17_HOW26, L17_PASS26, PQ4_SWITCH26, Q9_TOKEN26, CLICK11_26, C_LAUNCH26, L703_PASS26, CARD_NOTE26]
for s_ in OWN_T26:
    assert not OWN_ID_RE.search(s_) and "check 2" not in s_ and "(check" not in s_, s_[:80]
for bad_ in ("cmdkey", "Read-Host", "%USERPROFILE%", "FORERUNNER_HOME", "forerunner-step4", "R6-", "R7-"):
    assert bad_ not in CARD_NOTE26, bad_
assert "check 26" not in OWN26F
for bad_ in ("Anthropic key", "Claude key", "sk-ant-", "github_pat_"):
    assert bad_ not in OWN26F, bad_
assert not re.search(r"\bQ[67]\b", LIVE26F) and "(in part)" not in OWN26F  # as checks 23 and 24 read them
for bad_ in ("fr-4b", "fr-4c", "shelf-c", "shelf-q"):
    assert bad_ not in pr["card_note"]["R6-W17"] and bad_ not in PQ4_SWITCH26 + Q9_TOKEN26 + L17_HOW26 + L17_PASS26, bad_
# money: V1-V6 change no cost, no run and no total; no model call is added
assert all(I[x_]["cost_usd"] == I0[x_]["cost_usd"] and I[x_]["cost_range"] == I0[x_]["cost_range"] and
           I[x_]["cost_basis"] == I0[x_]["cost_basis"] for x_ in I) and set(I) == set(I0)
MONEY_KEYS26 = ("usd", "usd_range", "hours", "items_planned_usd", "retry_allowance_usd", "optional_usd", "stop_at_usd",
                "item_ids", "call_budget")
for r_ in RUNS:
    assert {k_: RUNS[r_][k_] for k_ in MONEY_KEYS26} == {k_: RUNS_B26[r_][k_] for k_ in MONEY_KEYS26}, r_
assert {k_: v_ for k_, v_ in t.items() if k_ != "known_limits"} == \
    {k_: v_ for k_, v_ in PB26["totals"].items() if k_ != "known_limits"}
assert (t["planned_usd"], t["conditional_usd"], t["optional_usd"], t["retry_allowance_usd"],
        t["planned_plus_reserve_usd"], t["margin_usd"], t["margin_to_outer_bound_usd"]) == \
    (44.65, 1.2, 3.35, 5.0, 65.85, 7.15, 28.95)
assert (RUNS["R6"]["usd"], RUNS["R6"]["stop_at_usd"], len(RUNS["R6"]["stops"])) == (7.15, 10.0, 6)
assert cov == load(os.path.join(B, "owner", "coverage.json"))  # coverage rows, counts and by_area unchanged
# the record of this round
v26_ = p["verification"]["v4_fix26"]
assert list(p["verification"])[-1] == "v4_fix26" and list(v26_["decisions"]) == ["V1", "V2", "V3", "V4", "V5", "V6"]
assert v26_["applied"] == applied and len(applied) > 30 and v26_["lists"]["earlier self-checks changed"] == \
    EARLIER_CHANGED26 and v26_["totals"].startswith("unchanged: planned 44.65")
assert v26_["v1_code"] == V1_CODE and v26_["v5_code"] == V5_CODE and v26_["v6_code"] == V6_CODE
assert all(tag_ in json.dumps(v26_, ensure_ascii=False) for tag_ in ("v1_code", "v6_code", "add no model call"))
