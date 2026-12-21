# =====================================================================================================================
# check 26: V1-V6 (real helpers: every old text is asserted before it is replaced). No change here adds a model call:
# V1 names the test profile in use (forerunner-step4 or forerunner-step4b, C:\FrTest\home or home2) where R6-W17
# removes the token and reads the log, keeps that profile for the no-Git run and reads only the newest log line
# written after the switch-back; V2 adds a route C launcher that reads that one line (check-route.cmd); V3 says what
# the owner's yes and no mean at R6's sixth stop; V4 names the second paste of the token into find-test-token.ps1;
# V5 changes words (the app's order, findstr /i, question 9's list, R7-03's route C cell and card, the switch-back
# sentences); V6 records that the app cannot remove a saved Claude credential (a finding, a known limit, a card note).
# R6-W17's one small task (twice if Git is missing) was priced before; the paid Windows items after it were already
# priced as API-key runs.
# =====================================================================================================================
SCAN26 = 'findstr /s /i /m /l /g:"C:\\FrTest\\logs\\scan-patterns.txt"'
assert SCAN26 == SCAN25.replace("/s /m", "/s /i /m", 1)
PROFILE_IN_USE26 = "forerunner-step4, or forerunner-step4b on R6-W16b's yes route"
LOGS_IN_USE26 = ("C:\\FrTest\\home\\logs\\daemon-shell.log, or C:\\FrTest\\home2\\logs\\daemon-shell.log on R6-W16b's "
                 "yes route")
SECOND_TASK26 = "(or its second task, if Git was missing)"
MARK26 = "C:\\FrTest\\logs\\switch-back-time.txt"
OK26, STOP26 = "'OK: API key'", "'STOP: the subscription was used. Do not go on; tell Claude.'"
w17_v_ = I["R6-W17"]["method"]
assert w17_v_.count(W17_CC25) == 1 and w17_v_.count(W17_P2_25) == 1  # check 25's texts are the start

# ---- V5 page[5], V1: the paste paragraph names the profile in use and the app's order
W17_P2_OLD26 = "and it is removed right after this check's one task (step (5) below)."
W17_P2_NEW26 = ("and, right after this check's task " + SECOND_TASK26 + ", 'API key only' is set and then the token is "
                "removed from the test profile in use (step (5) below; check 26).")
rep(I["R6-W17"], "method", W17_P2_OLD26, W17_P2_NEW26, "items[R6-W17]")

# ---- V1: step (4)'s second run keeps the profile in use and changes only PATH
W17_STEP4_OLD26 = "(4) One small coder task (and, if W-03 showed Git missing, once more without Git on the search path). "
W17_STEP4_26 = ("(4) One small coder task (and, if W-03 showed Git missing, once more without Git on the search path: "
                "this second run keeps the test profile in use and its FORERUNNER_HOME, C:\\FrTest\\home, or "
                "C:\\FrTest\\home2 on R6-W16b's yes route, and changes only PATH; it does not use nogit-home or the "
                "step4nogit profile, which are R6-W03's; route A: the session starts the app from cmd as R6-W03 does, "
                "but with FORERUNNER_HOME set to the folder of the profile in use instead of C:\\FrTest\\nogit-home; "
                "route C: the checklist's launcher for this step does the same; check 26). ")
rep(I["R6-W17"], "method", W17_STEP4_OLD26, W17_STEP4_26, "items[R6-W17]")

# ---- V1, V5 page[5], V6: step (5) right after the task (or its second), the entry of the profile in use, the time
# mark for step (8), the missing removal recorded as a finding
rep(I["R6-W17"], "method", "(5) Switch-back, right after that task: while both", "(5) Switch-back, right after that task "
    + SECOND_TASK26 + ": while both", "items[R6-W17]")
W17_DEL_OLD26 = (
    "deletes exactly the forerunner-step4 entry for anthropic_subscription_token with cmdkey /delete (the test profile "
    "keeps its keys in Credential Manager under forerunner-step4: packages/vault/src/open.ts:48, :55-64, "
    "packages/vault/src/keyring.ts:50-61; the token's name: packages/runtime/src/setup/wizard.ts:44); on route C, "
    "remove-test-token.cmd does the same after he types yes. The app is started again.")
assert W17_SWITCH25.count(W17_DEL_OLD26) == 1
W17_DEL26 = (
    "deletes exactly the anthropic_subscription_token entry of the test profile in use with cmdkey /delete: the one "
    "under forerunner-step4 (C:\\FrTest\\home), or, on R6-W16b's yes route, the one under forerunner-step4b "
    "(C:\\FrTest\\home2, whose config names the profile step4b; R6-W16b's method) (a profile keeps its keys in "
    "Credential Manager under forerunner-<profile>: packages/vault/src/open.ts:48, :55-64, "
    "packages/vault/src/keyring.ts:50-61; the daemon opens the vault of its home's profile: "
    "packages/runtime/src/daemon/compose.ts:2022; the token's name: packages/runtime/src/setup/wizard.ts:44; check "
    "26); on route C, remove-test-token.cmd does the same after he types yes, taking the profile from the "
    "FORERUNNER_HOME it runs under. Right after the removal the time is written to " + MARK26 + " (route A: by the "
    "session; route C: by remove-test-token.cmd); only log lines written after it count in step (8). The missing "
    "removal is recorded as a finding for the fix phase (check 26): the token is removed with cmdkey only because "
    "the app cannot do it. The app is started again.")
rep(I["R6-W17"], "method", W17_DEL_OLD26, W17_DEL26, "items[R6-W17]")

# ---- V1: the state after the check names the profile in use and the newest line after the switch-back
LEAD_BAR26 = ("the test profile in use has no subscription token and API key only is selected, read back; the newest "
              "'billing source picked' line written after the switch-back shows the API-key route")
LEAD_BAR_OLD26 = ("the test profile has no subscription token and API key only is selected, read back; the next task's "
                  "log shows the API-key route")  # check 25's words (its final checks name them LEAD_BAR25)
rep(I["R6-W17"], "method", "So after the check " + LEAD_BAR_OLD26 + " (step (8) below).", "So after the check "
    + LEAD_BAR26 + " (step (8) below).", "items[R6-W17]")

# ---- V5 plan[3]: the two prefix scans in R6-W17 add /i
rep(I["R6-W17"], "method", SCAN25 + " over both,", SCAN26 + " over both,", "items[R6-W17]")
rep(I["R6-W17"], "method", SCAN25 + " over \"C:\\FrTest\\home\\*\"", SCAN26 + " over \"C:\\FrTest\\home\\*\"",
    "items[R6-W17]")

# ---- V4: who puts find-test-token.ps1 on the PC on route A
W17_FIND_OLD26 = "Then the owner runs C:\\FrTest\\logs\\find-test-token.ps1 himself (right-click -> Run with PowerShell): it asks"
W17_FIND_NEW26 = ("Then the owner runs C:\\FrTest\\logs\\find-test-token.ps1 himself (right-click -> Run with PowerShell; "
                  "route A: the session puts it in C:\\FrTest\\logs beforehand, as it does make-scan-patterns.cmd; "
                  "route C: it is in the launcher pack; check 26): it asks")
rep(I["R6-W17"], "method", W17_FIND_OLD26, W17_FIND_NEW26, "items[R6-W17]")

# ---- V1, V2, V3: step (8) reads only the newest line after the switch-back in the profile in use's log; route C's
# check-route.cmd prints only OK or STOP
W17_LOG_OLD26 = ("its 'billing source picked' line in C:\\FrTest\\home\\logs\\daemon-shell.log "
                 "(apps/desktop/src-tauri/src/supervisor.rs:26, :43-45; apps/desktop/src-tauri/src/dirs.rs:143) reads")
W17_LOG26 = ("the newest 'billing source picked' line written after the switch-back (the time at the start of the line "
             "is later than the one in " + MARK26 + "; older lines in the log do not count) in the log of the profile "
             "in use, " + LOGS_IN_USE26 + " (apps/desktop/src-tauri/src/supervisor.rs:26, :43-45; "
             "apps/desktop/src-tauri/src/dirs.rs:143; check 26), reads")
assert W17_LOG25.count(W17_LOG_OLD26) == 1
rep(I["R6-W17"], "method", W17_LOG_OLD26, W17_LOG26, "items[R6-W17]")
W17_STOPASK_OLD26 = "If it shows the subscription route, R6 stops and the owner is asked (R6's stops). "
W17_STOPASK26 = ("If it shows the subscription route, R6 stops and the owner is asked (R6's stops; what his yes and his "
                 "no mean: R6's sixth stop, check 26). ")
rep(I["R6-W17"], "method", W17_STOPASK_OLD26, W17_STOPASK26, "items[R6-W17]")
CHECK_ROUTE26 = (
    "On route C the owner double-clicks check-route.cmd right after that task, when the checklist says so (check 26): "
    "it reads only the newest 'billing source picked' line written after the time in switch-back-time.txt in "
    "%FORERUNNER_HOME%\\logs\\daemon-shell.log and prints only " + OK26 + " (\"kind\":\"api_key\" and "
    "\"driver\":\"loop\") or " + STOP26 + ", never any other log text; with no such line it prints STOP as well (it "
    "fails safe). The checklist stops there on STOP, or if 'Claude: connected (API key)' and the one-key sentence "
    "were not seen in step (5). ")
W17_PRICED_OLD26 = "they were already priced as API-key runs. On route C the owner's launchers"
rep(I["R6-W17"], "method", W17_PRICED_OLD26, "they were already priced as API-key runs. " + CHECK_ROUTE26
    + "On route C the owner's launchers", "items[R6-W17]")
W17_LAUNCH_OLD26 = "remove-test-token.cmd (5), record-after.cmd (6 and the prefix scan) and find-test-token.ps1. "
W17_LAUNCH26 = ("remove-test-token.cmd (5), record-after.cmd (6 and the prefix scan), find-test-token.ps1 (7) and "
                "check-route.cmd (8; check 26). ")
rep(I["R6-W17"], "method", W17_LAUNCH_OLD26, W17_LAUNCH26, "items[R6-W17]")
# R6-W17's Claude Code block and its step (5), as V1-V6 leave them (later checks read these); each old text occurs
# once in check 25's block
W17_PAIRS26 = [
    (W17_STEP4_OLD26, W17_STEP4_26),
    ("(5) Switch-back, right after that task: while both", "(5) Switch-back, right after that task " + SECOND_TASK26
     + ": while both"),
    (W17_DEL_OLD26, W17_DEL26),
    ("So after the check " + LEAD_BAR_OLD26 + " (step (8) below).", "So after the check " + LEAD_BAR26
     + " (step (8) below)."),
    (SCAN25 + " over both,", SCAN26 + " over both,"),
    (SCAN25 + " over \"C:\\FrTest\\home\\*\"", SCAN26 + " over \"C:\\FrTest\\home\\*\""),
    (W17_FIND_OLD26, W17_FIND_NEW26),
    (W17_LOG_OLD26, W17_LOG26),
    (W17_STOPASK_OLD26, W17_STOPASK26),
    (W17_PRICED_OLD26, "they were already priced as API-key runs. " + CHECK_ROUTE26 + "On route C the owner's launchers"),
    (W17_LAUNCH_OLD26, W17_LAUNCH26),
]
W17_CC26, W17_SWITCH26 = W17_CC25, W17_SWITCH25
for o_, n_ in W17_PAIRS26:
    assert W17_CC26.count(o_) == 1, o_[:60]
    W17_CC26 = W17_CC26.replace(o_, n_, 1)
    W17_SWITCH26 = W17_SWITCH26.replace(o_, n_, 1)
assert I["R6-W17"]["method"].count(W17_CC26) == 1 and W17_CC26.count(W17_SWITCH26) == 1 and W17_SWITCH26 != W17_SWITCH25

# ---- V1: R6-W17's bar names the profile in use and the newest line after the switch-back
W17_BAR_ADD26 = (" After the check (check 24; check 25; check 26): " + LEAD_BAR26 + " (\"kind\":\"api_key\", "
                 "\"driver\":\"loop\"; route C: check-route.cmd printed " + OK26 + "). The profile in use is "
                 "forerunner-step4 with C:\\FrTest\\home\\logs\\daemon-shell.log, or forerunner-step4b with "
                 "C:\\FrTest\\home2\\logs\\daemon-shell.log on R6-W16b's yes route. The prefix scan finds 0 files "
                 "under C:\\FrTest\\home (and C:\\FrTest\\home2 on that route), and find-test-token.ps1 finds the test "
                 "token in no file under %USERPROFILE%\\.claude, in .claude.json or under C:\\FrTest\\home* (the app "
                 "keeps saved keys in Credential Manager, or encrypted, so no plain match is expected). Prefix matches "
                 "under .claude are information ('yours'), not a failure.")
rep(I["R6-W17"], "bar", W17_BAR_ADD25, W17_BAR_ADD26, "items[R6-W17]")
W17_EV_OLD26 = "the next paid task's 'billing source picked' line from daemon-shell.log, and"
W17_EV26 = ("the next paid task's newest 'billing source picked' line written after the switch-back, from the profile "
            "in use's daemon-shell.log, with " + MARK26 + " and, on route C, check-route.cmd's printed line (check 26), "
            "the finding that the app cannot remove a saved Claude credential (for the fix phase; check 26), and")
rep(I["R6-W17"], "evidence", W17_EV_OLD26, W17_EV26, "items[R6-W17]")

# ---- V1, V5 plan[2], page[7]: the owner's R6-W17 card in the app's real order, naming the profile in use
L17_HOW26 = ("When I say it is next, you paste your subscription token into the test profile in use; one small task "
             "runs (twice if Git was missing); then 'API key only' set, then the token removed.")
assert words(L17_HOW26) == 35
setv(L["R6-W17"], "how", L17_HOW25, L17_HOW26, "owner R6-W17", 35, owner=True)
L17_PASS26 = ("The task runs, or the app says what is missing. 'API key only' chosen with both saved; then token "
              "removed; only your API key shown, connected; next task uses it; no file holds the token.")
assert words(L17_PASS26) == 35
setv(L["R6-W17"], "pass", L17_PASS25, L17_PASS26, "owner R6-W17", 35, owner=True)

# ---- V1: R6-W20's list names the profile in use; V5: the app's order; V6: removed with cmdkey
W20_TOKEN_OLD26 = ("the subscription token in the test profile (Credential Manager, forerunner-step4), saved only inside "
                   "R6-W17: pasted at its start and removed right after its one task, with 'API key only' set and both "
                   "read back (undo: done inside R6-W17; R7-03's cmdkey step deletes any forerunner-step4 entry left; "
                   "check 25); ")
assert W20_ITEM25.endswith(W20_TOKEN_OLD26)
W20_TOKEN26 = ("the subscription token in the test profile in use (Credential Manager, " + PROFILE_IN_USE26 + "), "
               "saved only inside R6-W17: pasted at its start and, right after its task " + SECOND_TASK26 + ", 'API "
               "key only' set and then the token removed, both read back (undo: done inside R6-W17 with cmdkey, since "
               "the app has no way to remove it; R7-03's cmdkey step deletes any forerunner-step4 or forerunner-step4b "
               "entry left; check 25; check 26); ")
rep(I["R6-W20"], "method", W20_TOKEN_OLD26, W20_TOKEN26, "items[R6-W20]")

# ---- V1, V2: R6's setup
R6_SETUP_OLD26 = ("the token is pasted at its start and removed right after its one task, with 'API key only' set and "
                  "read back, and the first paid Windows task after it must show the API-key route in its daemon log.")
assert R6_SETUP_NEW25.endswith(R6_SETUP_OLD26)
R6_SETUP26 = ("the token is pasted at its start into the test profile in use and, right after its task "
              + SECOND_TASK26 + ", 'API key only' is set and then the token removed, both read back, and the newest "
              "'billing source picked' line written after the switch-back, for the first paid Windows task after it, "
              "must show the API-key route in that profile's daemon log (route C: check-route.cmd; check 26).")
rep(RUNS["R6"], "setup", R6_SETUP_OLD26, R6_SETUP26, "runs[R6]")

# ---- V1, V3: R6's sixth stop names the log of the profile in use and says what his yes and his no mean
R6_STOP5_26 = ("After R6-W17, the newest 'billing source picked' line written after the switch-back in the "
               "daemon-shell.log of the profile in use (C:\\FrTest\\home\\logs, or C:\\FrTest\\home2\\logs on "
               "R6-W16b's yes route), read for the first paid Windows task after it, shows the subscription route "
               "(\"kind\":\"subscription\", \"driver\":\"sdk\") instead of the API key (route C: check-route.cmd prints "
               "STOP): stop R6 and ask the owner whether to go on (check 25). Yes: the token is removed again (R6-W17's "
               "step (5)), the app started again, the next paid task's line checked again, and only then do the "
               "remaining paid Windows checks go on. No: the remaining paid Windows checks are reported as not tried. "
               "Either way the free Windows checks and the clean-up (R7-03) run (check 26).")
setl(RUNS["R6"]["stops"], 5, R6_STOP5_25, R6_STOP5_26, "runs[R6].stops")

# ---- V1, V3, V4, V5: question 4's why (plan)
Q4_KEPT_OLD26 = "The subscription token would be saved under the test profile (forerunner-step4), " + Q4_KEPT25
Q4_KEPT26 = ("The subscription token would be saved under the test profile in use (" + PROFILE_IN_USE26 + "), never "
             "next to your own entries, and kept there only for R6-W17: pasted when the session says R6-W17 is next "
             "and, right after its task " + SECOND_TASK26 + ", 'API key only' selected and then the token removed, "
             "both read back, so the newest log line of the next paid Windows task, written after the switch-back, "
             "shows the API-key route; if it shows the subscription, R6 stops and he is asked: yes, the token is "
             "removed again, the app restarted and that line checked again before the remaining paid Windows checks "
             "go on; no, they are reported as not tried; the free Windows checks and R7-03 run either way; after the "
             "switch-back he pastes the same token once more, into the hidden prompt of find-test-token.ps1, which "
             "prints only file names and a count (R7-03 deletes whatever is left under forerunner-step4 or "
             "forerunner-step4b; check 25; check 26);")
rep(Q["Q4"], "why", Q4_KEPT_OLD26, Q4_KEPT26, "questions[Q4]")

# ---- V3, V4, V5: question 4's why (owner, the page next to question 4)
PQ4_SWITCH26 = ("On Windows you paste the token only when I say that check is next; right after its task (or its second "
                "task, if Git was missing) the app is set to 'API key only' and then the token is removed, both shown "
                "to you on screen, and the next task must use the API key. After that you paste the same token once "
                "more, into the hidden prompt of a search script that shows only file names and a count. If the next "
                "task still uses the subscription, I stop and ask you. Yes: I remove the token again, restart the app "
                "and check the next task again before the other paid Windows checks go on. No: those checks are "
                "reported as not tried. Either way the free Windows checks and the clean-up run. ")
rep(PQ["Q4"], "why", PQ4_SWITCH25, PQ4_SWITCH26, "owner Q4", owner=True)

# ---- V5 page[3]: question 9's list of PC changes names the subscription token (owner and plan)
Q9_TOKEN26 = ("your subscription token, saved in the test profile only for the subscription check and removed right "
              "after it")
Q9_LIST_OLD26 = list(PQ["Q9"]["list"])
assert len(Q9_LIST_OLD26) == 18 and Q9_LIST_OLD26[5] == CC_FILES25 and Q9_LIST_OLD26[6].startswith(
    "the test build installed over yours")
PQ["Q9"]["list"].insert(6, Q9_TOKEN26)
written.append(("owner Q9.list[6]", Q9_TOKEN26, 30))
log("owner Q9.list[6]", "inserted %r (check 26, V5 page[3]); the entries after it move down by one" % Q9_TOKEN26)
Q9_Q_OLD26 = "and you decide); the test MSI installed over your build"
Q9_Q26 = ("and you decide); your subscription token, saved in the test profile in use only for the subscription check "
          "and removed right after it (R6-W17; check 26); the test MSI installed over your build")
rep(Q["Q9"], "question", Q9_Q_OLD26, Q9_Q26, "questions[Q9]")

# ---- V4, V5 page[5]: route A's click 11
CLICK11_26 = ("11. For the subscription check only, not during set-up: when this session says that check is next, paste "
              "your Claude subscription token in Forerunner's Settings -> Accounts and keys yourself (the one 'claude "
              "setup-token' made; never in chat). Right after its task (or its second task, if Git was missing): "
              "Settings -> Basics -> 'Which Claude does the work' -> 'API key only' (press Change if asked), then say "
              "yes when I ask to remove the token from the test profile in use, and look at both on screen. After the "
              "switch-back, right-click C:\\FrTest\\logs\\find-test-token.ps1 -> Run with PowerShell and paste the "
              "same token into its hidden prompt; it prints only file names and a count.")
setl(p["windows"]["options"][0]["owner_clicks"], 10, CLICK11_25, CLICK11_26, "windows.options[A].owner_clicks",
     owner=True)

# ---- V2, V5 page[5]: route C's click 6 adds check-route.cmd and says 'its task (or its second task ...)'
C_LAUNCH_A_OLD26 = ("then remove-test-token.cmd right after its one task and 'API key only' (it removes your subscription "
                    "token from the test profile once you type yes)")
C_LAUNCH_A26 = ("then remove-test-token.cmd right after its task (or its second task, if Git was missing) and 'API key "
                "only' (it removes your subscription token from the test profile in use once you type yes)")
C_LAUNCH_B_OLD26 = "paste the same token into its hidden prompt; at the clean-up, record-end.cmd (the end record)."
C_LAUNCH_B26 = ("paste the same token into its hidden prompt; right after the first paid task after the subscription "
                "check, check-route.cmd (it prints only " + OK26 + " or " + STOP26 + "; on STOP, or if you did not see "
                "'Claude: connected (API key)' and the sentence that only your API key is saved, stop there and tell "
                "Claude); at the clean-up, record-end.cmd (the end record).")
assert C_LAUNCH25.count(C_LAUNCH_A_OLD26) == 1 and C_LAUNCH25.count(C_LAUNCH_B_OLD26) == 1
C_LAUNCH26 = C_LAUNCH25.replace(C_LAUNCH_A_OLD26, C_LAUNCH_A26, 1).replace(C_LAUNCH_B_OLD26, C_LAUNCH_B26, 1)
setl(WOPT["C"]["owner_clicks"], 5, C_LAUNCH25, C_LAUNCH26, "windows.options[C].owner_clicks", owner=True)
LAUNCHERS26 = ["make-scan-patterns.cmd", "record-before.cmd", "remove-test-token.cmd", "record-after.cmd",
               "find-test-token.ps1", "check-route.cmd", "record-end.cmd"]
assert [l_ for l_ in LAUNCHERS26 if l_ != "check-route.cmd"] == [  # check 25's list (LAUNCHERS25, set further down)
    "make-scan-patterns.cmd", "record-before.cmd", "remove-test-token.cmd", "record-after.cmd", "find-test-token.ps1",
    "record-end.cmd"]
assert all(C_LAUNCH26.count(l_) == 1 for l_ in LAUNCHERS26)
at26_ = [C_LAUNCH26.index(l_) for l_ in LAUNCHERS26]
assert at26_ == sorted(at26_), "route C's click 6 names the launchers in the order of use"

# ---- V5 plan[3]: R6-W02's two prefix scans add /i, and its pattern paragraph says why once
W02_A26 = W02_A25.replace(SCAN25, SCAN26, 1)
rep(I["R6-W02"], "method", W02_A25, W02_A26, "items[R6-W02]")
W02_B26 = W02_B25.replace(SCAN25, SCAN26, 1)
rep(I["R6-W02"], "method", W02_B25, W02_B26, "items[R6-W02]")
W02_WHY_OLD26 = "Every names-only token search in the plan uses /g: with this file (R6-W02, R6-W17)."
W02_WHY26 = ("Every names-only token search in the plan uses /i /g: with this file (R6-W02, R6-W17); /i because "
             "findstr can miss matches when it searches for several case-sensitive literal strings of different "
             "lengths, as these two prefixes are (check 26).")
assert W02_PATTERNS25.count(W02_WHY_OLD26) == 1
rep(I["R6-W02"], "method", W02_WHY_OLD26, W02_WHY26, "items[R6-W02]")
W02_PATTERNS26 = W02_PATTERNS25.replace(W02_WHY_OLD26, W02_WHY26, 1)

# ---- V5 page[4]: R7-03's route C cell
IBO_R703 = [x_ for x_ in p["windows"]["items_by_option"] if x_["item"] == "R7-03"]
assert len(IBO_R703) == 1
setv(IBO_R703[0], "C", "yes", "yes, with the launcher", "windows.items_by_option[R7-03]")

# ---- V5 page[6]: the R7-03 card keeps the plan bar's promises (45 words for this card only)
L703_PASS26 = ("Nothing running; no test keys left; step P profile unchanged unless you allowed; set-up files undone "
               "without rewriting history; scan finds 0 files; evidence kept; your projects and voice folder as "
               "before; you saw the list; only agreed entries are gone, the rest untouched.")
assert 35 < words(L703_PASS26) <= 45
setv(L["R7-03"], "pass", L703_PASS25, L703_PASS26, "owner R7-03", 45, owner=True)
LIM26 = {("R7-03", "how"): 45, ("R7-03", "pass"): 45}  # check 26: the owner word limit raised for this card only


def lim26(x_, k_):
    """check 26: an owner line's word limit (35, or 45 for R7-03's how and pass)."""
    return LIM26.get((x_, k_), 35)


# ---- V6: the app has no way to remove a saved Claude credential: a known limit and a card note
KL_REMOVE26 = ("The app has no way to remove a saved Claude credential (check 26): Settings -> Accounts and keys only "
               "opens the setup assistant (apps/ui/src/pages/SettingsPage.tsx:947-1019), no daemon route deletes one "
               "(nothing in packages/runtime/src calls a vault's delete except fr runner-key remove), and fr runner-key "
               "remove deletes only cloud runner vault keys (packages/runtime/src/secrets/runner-key-cli.ts:97-104). "
               "R6-W17 removes the test token with cmdkey and records the missing removal as a finding for the fix "
               "phase.")
KL_OLD26 = list(t["known_limits"])
assert len(KL_OLD26) == 5 and KL_OLD26[-1] == KL_DOCKER24
setv(t, "known_limits", KL_OLD26, KL_OLD26 + [KL_REMOVE26], "totals")
CARD_NOTE26 = ("The app has no button to remove a saved Claude sign-in, so I remove it for you with a Windows command; "
               "this goes on the list of things to fix. After the removal you paste the same token once more, into the "
               "hidden prompt of a search script that shows only file names and a count. 'The test profile in use' is "
               "the second test profile if one was made earlier, otherwise the first.")
assert "card_note" not in pr and list(pr) == ["names", "calendar", "plain", "windows", "number", "before_check"]
pr["card_note"] = {"R6-W17": CARD_NOTE26}
written.append(("owner plain-runs.card_note[R6-W17]", CARD_NOTE26, 75))
log("owner plain-runs.card_note", "added {'R6-W17': %r} (check 26, V6 and V4)" % CARD_NOTE26)
CARD_DEF_OLD26 = "def item_line(iid):\n"
CARD_DEF26 = ("# check 26 (V6): a plain note under a check's card (owner/plain-runs.json card_note), each for a known check\n"
              "CARD_NOTE = pr.get(\"card_note\", {})\n"
              "assert all(k in by_id for k in CARD_NOTE), (\"a card note names no check\", CARD_NOTE)\n\n\n"
              "def item_line(iid):\n")
page_rep("V6 card note list", CARD_DEF_OLD26, CARD_DEF26)
CARD_BODY_OLD26 = ("    if pas:\n        body += f'<p><b>Passes when:</b> {E(pas)}</p>'\n")
CARD_BODY26 = ("    if pas:\n        body += f'<p><b>Passes when:</b> {E(pas)}</p>'\n"
               "    if CARD_NOTE.get(iid):  # check 26 (V6)\n"
               "        body += f'<p class=\"cnote\">{E(CARD_NOTE[iid])}</p>'\n")
page_rep("V6 card note line", CARD_BODY_OLD26, CARD_BODY26)
CARD_CSS_OLD26 = ".cap2{font-size:13px;color:var(--mute);margin:6px 0 0}\n"
CARD_CSS26 = (".cap2{font-size:13px;color:var(--mute);margin:6px 0 0}\n"
              ".cnote{margin:8px 0 0;padding:6px 10px;border-left:3px solid var(--amb);background:var(--tint);"
              "font-size:14px}\n")
page_rep("V6 card note style", CARD_CSS_OLD26, CARD_CSS26)
