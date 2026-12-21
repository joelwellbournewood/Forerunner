# =====================================================================================================================
# check 25: U1-U5 (real helpers: every old text is asserted before it is replaced). No change here adds a model call:
# U1 moves the subscription token's paste into R6-W17 and adds a switch-back (a Settings choice, a Credential Manager
# entry removed with cmdkey, a restart and screen read-backs) and a read of one daemon log line; U2 adds an end record
# (Get-ChildItem, Get-FileHash); U3 adds a pattern file and a PowerShell search run by the owner (findstr, Select-String:
# names and a count only); U4 and U5 change words. R6-W17's one small task was already priced; the paid Windows items
# after it were already priced as API-key runs.
# =====================================================================================================================
SCAN25 = 'findstr /s /m /l /g:"C:\\FrTest\\logs\\scan-patterns.txt"'
U25_SUB_RULE = "'Subscription first, then wait'"
R6_ORDER_START25 = list(RUNS["R6"]["item_ids"])  # U1 (d): R6-W17 keeps its place
U1_PICK_CODE25 = ("the pick finds no subscription credential in the vault and reads it as unavailable "
                  "(packages/runtime/src/wiring/billing-pick.ts:203-217), an unavailable source is skipped, not waited "
                  "for (packages/billing/src/router.ts:265-269), and a key run takes the loop driver "
                  "(billing-pick.ts:778)")

# ---- U1 (a): route A's click 11 moves out of set-up: the token is pasted only when R6-W17 is next
CLICK11_OLD25 = ("11. For the subscription check: in Forerunner's Settings -> Accounts and keys paste your Claude subscription "
                 "token yourself (the one 'claude setup-token' made; never in chat).")
CLICK11_25 = ("11. For the subscription check only, not during set-up: when this session says that check is next, paste "
              "your Claude subscription token in Forerunner's Settings -> Accounts and keys yourself (the one 'claude "
              "setup-token' made; never in chat). Right after its one task: Settings -> Basics -> 'Which Claude does the "
              "work' -> 'API key only' (press Change if asked), then say yes when I ask to remove the token from the "
              "test profile, and look at both on screen.")
setl(p["windows"]["options"][0]["owner_clicks"], 10, CLICK11_OLD25, CLICK11_25, "windows.options[A].owner_clicks",
     owner=True)

# ---- U1 (a), (b), (c), (d), (e): R6-W17's method, bar, evidence, unsure and owner line
W17_P2_OLD25 = ("Q4 was answered yes on 21 Dec: the owner pastes the subscription token in Settings -> Accounts and keys "
                "himself, never in chat (route A's click list has the step); without it this item is recorded as not "
                "tried. If money runs short it is cut at rank 7 of the cut order.")
W17_P2_25 = ("Q4 was answered yes on 21 Dec. On Windows the subscription is used only inside this check (check 25): until "
             "it starts, the test profile holds only the API key; the owner pastes the subscription token in Settings -> "
             "Accounts and keys himself, never in chat, only when the session says this check is next (route A's click "
             "11; route C's checklist page), and it is removed right after this check's one task (step (5) below). With "
             "only the API key saved, the default rule " + U25_SUB_RULE + " (packages/billing/src/policy.ts:68) uses "
             "the key: " + U1_PICK_CODE25 + "; so 'API key only' is not needed at set-up. Without the token this item "
             "is recorded as not tried. If money runs short it is cut at rank 7 of the cut order.")
rep(I["R6-W17"], "method", W17_P2_OLD25, W17_P2_25, "items[R6-W17]")
W17_SWITCH25 = (
    "(5) Switch-back, right after that task: while both credentials are still saved, 'Which Claude does the work' is "
    "set to 'API key only' (packages/billing/src/policy.ts:22, :37); the owner presses Change if the app asks (a "
    "change to a preset that can move more money asks his yes, policy.ts:189-193), and 'Saved' and the selection are "
    "read back with a screenshot. Then the token is removed from the test profile. The app has no button or command "
    "that removes a saved Claude credential (Settings -> Accounts and keys only opens the setup assistant, "
    "apps/ui/src/pages/SettingsPage.tsx:947-1019; fr runner-key remove deletes only cloud_runner_vault_key entries, "
    "packages/runtime/src/secrets/runner-key-cli.ts:97-104, packages/vault/src/runner-unlock.ts:224-229; a finding "
    "for the fix phase), so after Tray -> Quit Forerunner -> Quit and stop, and only with the owner's yes, the session "
    "lists the Credential Manager names (cmdkey /list, names only) and deletes exactly the forerunner-step4 entry for "
    "anthropic_subscription_token with cmdkey /delete (the test profile keeps its keys in Credential Manager under "
    "forerunner-step4: packages/vault/src/open.ts:48, :55-64, packages/vault/src/keyring.ts:50-61; the token's name: "
    "packages/runtime/src/setup/wizard.ts:44); on route C, remove-test-token.cmd does the same after he types yes. "
    "The app is started again. Whether a credential is saved is read from its entry each time (keyring.ts:148-151, "
    ":168-170; packages/runtime/src/setup/routes.ts:140-142; billing-pick.ts:800-804), so Settings -> Accounts and "
    "keys must read 'Claude: connected (API key)' (SettingsPage.tsx:938-943) and 'Which Claude does the work' the "
    "one-key sentence 'Only your API key is saved: it does the work, at a cost per use; ...' "
    "(packages/runtime/src/daemon/credential-policy-view.ts:110-125), both read back with screenshots. So after the "
    "check the test profile has no subscription token and API key only is selected, read back; the next task's log "
    "shows the API-key route (step (8) below). ")
W17_FIND25 = (
    "Then the owner runs C:\\FrTest\\logs\\find-test-token.ps1 himself (right-click -> Run with PowerShell): it asks "
    "him to paste the same subscription token into a hidden prompt (Read-Host -AsSecureString), searches "
    "C:\\FrTest\\home*, %USERPROFILE%\\.claude and %USERPROFILE%\\.claude.json for that exact value, prints only file "
    "names and a count (never the value), writes them to C:\\FrTest\\logs\\token-search.txt and clears the value at "
    "the end. Expected: 0 files, because the app keeps a saved key in Windows Credential Manager, or, if the OS store "
    "is unavailable, in its encrypted file vault (one AES-256-GCM ciphertext per entry: packages/vault/src/open.ts:71-83, "
    "packages/vault/src/file.ts:14-18), never as plain text; a match is a finding, named and never opened (if that "
    "file's sha256 is the same as in the before-record, the finding says it was there before this check). ")
W17_LOG25 = (
    "(8) The first paid Windows task after this check (normally R6-W18's) must show the API-key route: its 'billing "
    "source picked' line in C:\\FrTest\\home\\logs\\daemon-shell.log (apps/desktop/src-tauri/src/supervisor.rs:26, "
    ":43-45; apps/desktop/src-tauri/src/dirs.rs:143) reads \"kind\":\"api_key\" and \"driver\":\"loop\" "
    "(billing-pick.ts:778-789; a subscription pick reads \"kind\":\"subscription\" and \"driver\":\"sdk\"); the session "
    "reads only that line. If it shows the subscription route, R6 stops and the owner is asked (R6's stops). No paid "
    "Windows item after this check uses the subscription; they were already priced as API-key runs. ")
W17_CC25 = (
    "Claude Code's own files and the switch-back (check 23; check 24; check 25): the subscription route runs Claude "
    "Code through the Agent SDK with the person's home folder (" + CC_CODE24 + "), so this check writes Claude Code's "
    "own files in the owner's Windows user folder, %USERPROFILE%\\.claude and %USERPROFILE%\\.claude.json, the files "
    "his own Claude Code uses; the app does not keep them apart (a fault for fixing; Q9's list names it). The order "
    "(check 25): (1) Before-record, taken immediately before this check starts (R6-W20 only names the step): whether "
    "both exist (Test-Path), the name, size and sha256 of every file under .claude and of .claude.json (Get-ChildItem "
    "-Recurse -File piped to Get-FileHash; names, sizes and hashes only), and the names-only prefix scan " + SCAN25
    + " over both, recorded as information only (his own Claude Code sign-in there holds a token with that prefix), "
    "written to C:\\FrTest\\logs\\claude-before.txt. No copy of .claude.json is kept in C:\\FrTest: if it exists, one "
    "copy command makes " + CLAUDE_COPY24 + " in his user folder, which the session never opens, prints or sends. "
    "(2) The owner pastes the subscription token in Settings -> Accounts and keys himself. (3) Settings -> Basics -> "
    "'Which Claude does the work' (apps/ui/src/pages/CredentialPolicySection.tsx:133; its menu shows only while both "
    "the subscription and the API key are saved: packages/runtime/src/daemon/credential-policy-view.ts:621, :656-664) "
    "is set to " + U25_SUB_RULE + " (the default; left as it is if it already reads so) and read back with a "
    "screenshot. (4) One small coder task (and, if W-03 showed Git missing, once more without Git on the search path). "
    + W17_SWITCH25 +
    "(6) After-record, taken only after the switch-back: the same record as (1), in "
    "C:\\FrTest\\logs\\claude-after.txt, naming every entry that is new or changed and whether .claude.json's sha256 or "
    "size changed. (7) Scans, names only, never content: the prefix scan " + SCAN25 + " over \"C:\\FrTest\\home\\*\" "
    "(and \"C:\\FrTest\\home2\\*\" on that route) must find 0 files; that is the leak test. Over .claude and "
    ".claude.json its matches are recorded as information ('yours'), not as a failure. " + W17_FIND25 + W17_LOG25 +
    "On route C the owner's launchers do these steps when the checklist page says so: record-before.cmd (1), "
    "remove-test-token.cmd (5), record-after.cmd (6 and the prefix scan) and find-test-token.ps1. "
    "R7-03 takes an end record and removes only the entries this check made, and only with the owner's yes (R7-03's "
    "step 5b).\n\n")
rep(I["R6-W17"], "method", W17_CC24, W17_CC25, "items[R6-W17]")
W17_BAR_ADD25 = (" After the check (check 24; check 25): the test profile has no subscription token and API key only is "
                 "selected, read back; the next task's log shows the API-key route (\"kind\":\"api_key\", "
                 "\"driver\":\"loop\"). The prefix scan finds 0 files under C:\\FrTest\\home (and C:\\FrTest\\home2 on "
                 "that route), and find-test-token.ps1 finds the test token in no file under %USERPROFILE%\\.claude, "
                 "in .claude.json or under C:\\FrTest\\home* (the app keeps saved keys in Credential Manager, or "
                 "encrypted, so no plain match is expected). Prefix matches under .claude are information ('yours'), "
                 "not a failure.")
rep(I["R6-W17"], "bar", W17_BAR_ADD24, W17_BAR_ADD25, "items[R6-W17]")
W17_EV25 = ("Screenshots (the rule set to the subscription; 'API key only' saved; after the restart 'Claude: connected "
            "(API key)' and the one-key sentence; check 25), session log, C:\\FrTest\\logs\\claude-before.txt and "
            "claude-after.txt (names, sizes and hashes only; check 23), the prefix scan's findstr output, "
            "C:\\FrTest\\logs\\token-search.txt (names and a count only), the cmdkey /list names before and after the "
            "removal, the next paid task's 'billing source picked' line from daemon-shell.log, and the times the two "
            "records were taken (check 24; check 25).")
setv(I["R6-W17"], "evidence", W17_EV24, W17_EV25, "items[R6-W17]")
W17_UNSURE_ADD25 = (" Whether fr status still lists the removed token's name after cmdkey /delete: the keyring vault's "
                    "name list (__index__, packages/vault/src/keyring.ts:18, :164-166) changes only through the app's "
                    "own delete, while 'saved' reads the entry itself (:168-170); a cosmetic finding if so (check 25).")
rep(I["R6-W17"], "unsure", "so setting it is not planned (check 23).", "so setting it is not planned (check 23)."
    + W17_UNSURE_ADD25, "items[R6-W17]")
L17_HOW_OLD25 = ("On Windows, after you paste your subscription token yourself, switch Settings to the Claude subscription "
                 "and run one small coder task; if Git was found missing earlier, once more with Git hidden.")
L17_HOW25 = ("When I say it is next, you paste your subscription token and one small task runs on it (twice if Git was "
             "missing); then the token is removed and 'API key only' set.")
setv(L["R6-W17"], "how", L17_HOW_OLD25, L17_HOW25, "owner R6-W17", 35, owner=True)
L17_PASS25 = ("The task runs, or a plain sentence says what is missing and how to get it. Then the token is gone, 'API "
              "key only' shows, the next task uses the key; no file holds it.")
setv(L["R6-W17"], "pass", L17_PASS24, L17_PASS25, "owner R6-W17", 35, owner=True)

# ---- U1 (e), U2: R6-W20's list of PC changes names the token's paste and removal; its undo is the U2 rule
W20_ITEM25 = ("Claude Code's own files in his Windows user folder, %USERPROFILE%\\.claude and "
              "%USERPROFILE%\\.claude.json, which R6-W17's subscription check writes (the app does not keep them apart, "
              "a fault for fixing; R6-W17 records them immediately before the check and right after its switch-back, "
              "and makes one copy of .claude.json outside C:\\FrTest, " + CLAUDE_COPY24 + "; undo: R7-03 takes an end "
              "record, lists every entry new or changed since R6-W17's first record, removes only those traced to the "
              "check and only with the owner's yes, and never puts .claude.json back: he decides about it; check 23; "
              "check 24; check 25); the subscription token in the test profile (Credential Manager, forerunner-step4), "
              "saved only inside R6-W17: pasted at its start and removed right after its one task, with 'API key only' "
              "set and both read back (undo: done inside R6-W17; R7-03's cmdkey step deletes any forerunner-step4 "
              "entry left; check 25); ")
rep(I["R6-W20"], "method", W20_ITEM24, W20_ITEM25, "items[R6-W20]")
rep(I["R6-W20"], "method", "and the after-record right after it ends (R6-W17's method).", "and the after-record right "
    "after its switch-back (R6-W17's method; check 25).", "items[R6-W20]")

# ---- U1 (c), U2: R6's setup and a stop for a subscription pick after R6-W17
R6_SETUP_OLD25 = "and R7-03 removes only the new entries the owner agrees to."
R6_SETUP_NEW25 = ("and R7-03 takes an end record and removes only the entries that check made, and only with the owner's "
                  "yes (check 25). On Windows the subscription is used only inside R6-W17 (check 25): until it starts "
                  "the test profile holds only the API key; the token is pasted at its start and removed right after "
                  "its one task, with 'API key only' set and read back, and the first paid Windows task after it must "
                  "show the API-key route in its daemon log.")
rep(RUNS["R6"], "setup", R6_SETUP_OLD25, R6_SETUP_NEW25, "runs[R6]")
R6_STOP5_25 = ("After R6-W17, the first paid Windows task's 'billing source picked' line in daemon-shell.log shows the "
               "subscription route (\"kind\":\"subscription\", \"driver\":\"sdk\") instead of the API key: stop R6 and "
               "ask the owner (check 25).")
R6_STOPS_OLD25 = list(RUNS["R6"]["stops"])
assert len(R6_STOPS_OLD25) == 5 and R6_STOPS_OLD25[2] == R6_STOP2_24
setv(RUNS["R6"], "stops", R6_STOPS_OLD25, R6_STOPS_OLD25 + [R6_STOP5_25], "runs[R6]")

# ---- U1 (e), U2: question 4 (plan and owner), question 9 (plan and owner), the page's Windows intro
Q4_KEPT_OLD25 = "never next to your own entries, and deleted in R7-03;"
Q4_KEPT25 = ("never next to your own entries, and kept there only for R6-W17: pasted when the session says R6-W17 is "
             "next and removed right after its one task, with 'API key only' selected and both read back, so the next "
             "paid Windows task's log shows the API-key route (R7-03 deletes whatever is left under forerunner-step4; "
             "check 25);")
rep(Q["Q4"], "why", Q4_KEPT_OLD25, Q4_KEPT25, "questions[Q4]")
Q4_RULE_OLD25 = "R7-03 lists every entry that is new between the two records and removes only those the owner agrees to"
Q4_RULE25 = ("R7-03 takes an end record, lists every entry new or changed since the first record and removes only those "
             "the check made, and only with the owner's yes (check 25)")
rep(Q["Q4"], "why", Q4_RULE_OLD25, Q4_RULE25, "questions[Q4]")
Q9_RULE_OLD25 = "R7-03 shows you what is new and removes only the entries you agree to"
Q9_RULE25 = ("R7-03 takes an end record, shows you what is new and removes only the entries that check made, and only "
             "if you agree (check 25)")
rep(Q["Q9"], "question", Q9_RULE_OLD25, Q9_RULE25, "questions[Q9]")
OWN_RULE_OLD25 = ("I record them right before and right after that check, show you what is new, and remove only the "
                  "entries you agree to.")
OWN_RULE25 = ("I record them right before and right after that check and again at the end, show you what is new, and "
              "remove only the entries that check made, and only if you agree.")
PQ4_SWITCH25 = ("On Windows you paste the token only when I say that check is next; right after its one task the token is "
                "removed and the app set to 'API key only', both shown to you on screen, and the next task must use the "
                "API key. ")
rep(PQ["Q4"], "why", "The token is kept apart in the test profile, but", PQ4_SWITCH25 + "The token is kept apart in the "
    "test profile, but", "owner Q4", owner=True)
rep(PQ["Q4"], "why", OWN_RULE_OLD25, OWN_RULE25, "owner Q4", owner=True)
CC_FILES25 = CC_FILES24.replace(OWN_RULE_OLD25, OWN_RULE25)
assert CC_FILES24.count(OWN_RULE_OLD25) == 1 and CC_FILES25 != CC_FILES24
setl(PQ["Q9"]["list"], 5, CC_FILES24, CC_FILES25, "owner Q9.list", owner=True)
WIN_RULE25 = ("I record those files right before and right after that check and again at the end, show you what is new, "
              "and remove only the entries that check made, and only if you agree.")
WIN_INTRO25 = WIN_INTRO24.replace(" " + DECIDE24, " " + WIN_RULE25 + " " + DECIDE24)
assert WIN_INTRO24.count(" " + DECIDE24) == 1 and WIN_INTRO25 != WIN_INTRO24
page_rep("U2 Windows intro", WIN_INTRO24, WIN_INTRO25)

# ---- U2: R7-03 takes an end record and removes only the entries traced to the check, with the owner's yes
R703_PC_ADD25 = (" 5b) Claude Code's own files (check 23; check 24; check 25): take an end record with the same command "
                 "as R6-W17's after-record (route C: record-end.cmd), written to C:\\FrTest\\logs\\claude-end.txt, and compare it with R6-W17's "
                 "before-record (C:\\FrTest\\logs\\claude-before.txt), so anything written after R6-W17 shows too; "
                 "show the owner a list of every entry under %USERPROFILE%\\.claude that is new or changed between "
                 "them, each by name, with .claude.json's sha256 and size in both records, marking those that can be "
                 "traced to the check (" + TRACE24 + "); remove those only with his yes in that same list, and nothing "
                 "else; every other entry is listed as 'yours, not touched' (his own Claude Code, including the session "
                 "that runs route A, also writes there); never put .claude.json back (his own Claude Code may have "
                 "written to it too): tell him whether its sha256 or size changed and where the copy is ("
                 + CLAUDE_COPY24 + "); he deletes it when he has decided, or the session deletes it with his yes.")
rep(I["R7-03"], "method", R703_PC_ADD24, R703_PC_ADD25, "items[R7-03]")
R703_BAR_ADD25 = (" Under %USERPROFILE%\\.claude (check 24; check 25): the end record (C:\\FrTest\\logs\\claude-end.txt) "
                  "was compared with R6-W17's before-record, so entries written after R6-W17 are listed too, changed "
                  "ones included and those traced to the check marked; the owner saw the list of new entries; only "
                  "entries he agreed to are gone; every other entry is untouched, and only traced entries could be "
                  "removed. .claude.json was not put back, and he was told whether it changed and where "
                  + CLAUDE_COPY24 + " is.")
rep(I["R7-03"], "bar", R703_BAR_ADD24, R703_BAR_ADD25, "items[R7-03]")
R703_EV_OLD25 = "logs/cleanup.txt (pgrep, ls, df output), final secret scan."
R703_EV25 = ("logs/cleanup.txt (pgrep, ls, df output), final secret scan; on the PC, C:\\FrTest\\logs\\claude-end.txt and "
             "the list of new or changed .claude entries shown to the owner, with his answers (check 25).")
setv(I["R7-03"], "evidence", R703_EV_OLD25, R703_EV25, "items[R7-03]")

# ---- U5: the page's R7-03 card (the owner line)
L703_HOW_OLD25 = ("Quit all, delete test profiles and keys, undo set-up and approved PC changes, scan for secrets, reinstall "
                  "your build; you delete the two settings you added for step 4 and may revoke those two tokens.")
L703_HOW25 = ("Undo step 4; on your PC, show you new entries in .claude and whether .claude.json changed; remove only "
              "those the subscription check made, if you agree. You delete both token settings and may revoke them.")
assert words(L703_HOW25) == 35
setv(L["R7-03"], "how", L703_HOW_OLD25, L703_HOW25, "owner R7-03", 35, owner=True)
L703_PASS_OLD25 = ("Nothing running; no test keys left; step P profile unchanged (keys gone only if you allowed); set-up "
                   "files undone without rewriting history; scan finds 0 files; evidence kept; your projects and voice "
                   "folder as before.")
L703_PASS25 = ("Nothing running; no test keys left; step P profile unchanged unless you allowed; scan finds 0 files; "
               "evidence kept; you saw the list; only entries you agreed to are gone; every other entry is untouched.")
setv(L["R7-03"], "pass", L703_PASS_OLD25, L703_PASS25, "owner R7-03", 35, owner=True)

# ---- U3: every token-prefix findstr reads its search strings from a pattern file (R6-W02's two; R6-W17's above)
W02_A_OLD25 = 'findstr /s /m /c:"sk-ant-" /c:"github_pat_" "C:\\FrTest\\home\\*" "C:\\FrTest\\home2\\*".'
W02_A25 = SCAN25 + ' "C:\\FrTest\\home\\*" "C:\\FrTest\\home2\\*".'
rep(I["R6-W02"], "method", W02_A_OLD25, W02_A25, "items[R6-W02]")
W02_B_OLD25 = ('(4) A file-name-only search that no plain copy exists: findstr /s /m /c:"sk-ant-" /c:"github_pat_" '
               '"C:\\FrTest\\home\\*".')
W02_B25 = '(4) A file-name-only search that no plain copy exists: ' + SCAN25 + ' "C:\\FrTest\\home\\*".'
rep(I["R6-W02"], "method", W02_B_OLD25, W02_B25, "items[R6-W02]")
W02_PATTERNS25 = (
    "\n\nThe search strings (check 25): the pattern file C:\\FrTest\\logs\\scan-patterns.txt holds the Claude API key's "
    "prefix (the subscription token has it too) and the GitHub fine-grained token's prefix, one per line. It is written "
    "once, before step (4)'s first search, by the launcher C:\\FrTest\\make-scan-patterns.cmd (route A: the session "
    "puts it there and runs it; route C: it is in the launcher pack and double-clicked when its checklist page says "
    "so), which builds each prefix from two halves, so the whole prefix never appears on a command line, in a "
    "launcher's text or in a session transcript (route A runs through the owner's own Claude Code, which keeps its "
    "transcripts under %USERPROFILE%\\.claude). Every names-only token search in the plan uses /g: with this file "
    "(R6-W02, R6-W17). In C:\\FrTest\\home and home2 (test profiles only) a match is a leak; under "
    "%USERPROFILE%\\.claude and .claude.json it is not, since his own Claude Code sign-in there holds a token with that "
    "prefix (R6-W17).")
W02_TAIL25 = "If a file matches, report its name and never open it."
assert I["R6-W02"]["method"].endswith(W02_TAIL25)
rep(I["R6-W02"], "method", W02_TAIL25, W02_TAIL25 + W02_PATTERNS25, "items[R6-W02]")

# ---- U4 plan[2]: route C names the launchers; R6-W17's route C cell
C_CLICKS_OLD25 = list(WOPT["C"]["owner_clicks"])
assert len(C_CLICKS_OLD25) == 6 and C_CLICKS_OLD25[5].startswith("6. At the end double-click 9-collect.cmd:")
C_LAUNCH25 = ("6. Some checklist pages name a launcher; double-click it only when its page says so: make-scan-patterns.cmd "
              "(once, before the first search for plain copies of keys); for the subscription check, record-before.cmd "
              "right before it (the record before, and the one copy), then remove-test-token.cmd right after its one "
              "task and 'API key only' (it removes your subscription token from the test profile once you type yes), "
              "then record-after.cmd (the record after, and the names-only searches), then right-click "
              "C:\\FrTest\\logs\\find-test-token.ps1 -> Run with PowerShell and paste the same token into its hidden "
              "prompt; at the clean-up, record-end.cmd (the end record). Paste your subscription token only on that "
              "check's page, never during set-up or in chat.")
C_CLICKS25 = C_CLICKS_OLD25[:5] + [C_LAUNCH25, "7." + C_CLICKS_OLD25[5][2:]]
setv(WOPT["C"], "owner_clicks", C_CLICKS_OLD25, C_CLICKS25, "windows.options[C]")
written.append(("windows.options[C].owner_clicks[5]", C_LAUNCH25, None))
IBO_W17 = [x_ for x_ in p["windows"]["items_by_option"] if x_["item"] == "R6-W17"]
assert len(IBO_W17) == 1
setv(IBO_W17[0], "C", "yes", "yes, with the launcher", "windows.items_by_option[R6-W17]")

# ---- U4 plan[3]: R3b-08's citation of the linked-folder brief
rep(I["R3b-08"], "method", "packages/runtime/src/session/executor.ts:697-699)", "packages/runtime/src/session/executor.ts"
    ":693-696; check 25)", "items[R3b-08]")

# ---- U4 plan[4]: R1-17's owner pass matches its bar (3 s once the app has the request)
L117_PASS_OLD25 = ("'Stop now' ends within 3 seconds, nothing more spent; the next Start reviews without rerunning. "
                   "'Stopped after the task, as asked' with counts matching Tasks. 'Stop all' blocks Start until 'Allow "
                   "sessions again'; Continue resumes.")
L117_PASS25 = ("'Stop now' ends within 3 seconds once the app has the request, nothing more spent; the next Start reviews "
               "without rerunning. 'Stop after this task': counts match Tasks. 'Stop all' blocks Start; Continue "
               "resumes.")
setv(L["R1-17"], "pass", L117_PASS_OLD25, L117_PASS25, "owner R1-17", 35, owner=True)

# ---- U4 plan[5]: the revise summary's changes 13 and 23 (re-read: the live hours_runs is 44.75)
assert t["hours_runs"] == 44.75 == rev["totals"]["hours_runs"] == rev_raw["totals"]["hours_runs"]
REV13_OLD25, REV13_25 = "R1 lines 1-28 stay on a08c9618.", "R1 lines 1-28 run on the installed fix build 037648c9."
REV23_OLD25, REV23_25 = "hours (runs 42.75 + fixes 14.5)", "hours (runs 44.75 + fixes 14.5)"
for tag_, obj_ in (("owner/revise-summary.json", rev), ("owner/revise-summary.raw.json", rev_raw)):
    repl(obj_["changes"], 13, REV13_OLD25, REV13_25, tag_ + " changes")
    repl(obj_["changes"], 23, REV23_OLD25, REV23_25, tag_ + " changes")

# ---- U4 plan[6], page[4]: R0-04's owner title (11 words; replaces T7's longer one)
L004_TITLE25 = "Free rehearsal of every stand-in step, before any money is spent"
setv(L["R0-04"], "title", L004_TITLE24, L004_TITLE25, "owner R0-04", 12, owner=True)

# ---- U4 page[5]: R6-W07's Docker sentence says which steps make no model call
W07_S4_25 = W07_S4_24.replace(" No model call.", " The Docker steps make no model call; the full-review task does "
                              "(check 25).")
assert W07_S4_24.endswith(" No model call.") and W07_S4_24.count(" No model call.") == 1
rep(I["R6-W07"], "method", W07_S4_24, W07_S4_25, "items[R6-W07]")

# ---- U4 page[3]: the never-cut line says what R5b-05 waits for (its condition in the plan)
NC_OLD25 = ('''    nc_sentence = (f" {NUMW.get(k, str(k))} of them {'runs' if k == 1 else 'run'} only if an earlier run did not "
                   f"already show the result or find a simpler way; {'it is' if k == 1 else 'they are'} tagged "
                   f"'only if needed', and {usd(nc_needed_usd)} of that figure is for {'it' if k == 1 else 'them'}.")
''')
NC_NEW25 = ('''    if k == 1 and nc_needed[0] in NC_WAITS:  # check 25 (page[3]): one such check: say what it waits for
        assert by_id[nc_needed[0]].get("conditional") == NC_WAITS[nc_needed[0]][0], ("its condition changed", nc_needed[0])
        nc_sentence = (f" One of them runs only if {NC_WAITS[nc_needed[0]][1]}; it is tagged 'only if needed', and "
                       f"{usd(nc_needed_usd)} of that figure is for it.")
    else:
        nc_sentence = (f" {NUMW.get(k, str(k))} of them {'runs' if k == 1 else 'run'} only if an earlier run did not "
                       f"already show the result or find a simpler way; {'it is' if k == 1 else 'they are'} tagged "
                       f"'only if needed', and {usd(nc_needed_usd)} of that figure is for {'it' if k == 1 else 'them'}.")
''')
page_rep("U4 page[3] never-cut line", NC_OLD25, NC_NEW25)
NC_WAITS_OLD25 = 'NUMW = {1: "One", 2: "Two", 3: "Three", 4: "Four", 5: "Five", 6: "Six", 7: "Seven", 8: "Eight", 9: "Nine"}\n'
NC_WAITS25 = (NC_WAITS_OLD25 + "# check 25: what a never-cut check that runs only if needed waits for (plan condition, "
              "plain words)\nNC_WAITS = {\"R5b-05\": (\"only if R1 had no send-back\", \"the real project had no "
              "sent-back task\")}\n")
page_rep("U4 page[3] NC_WAITS", NC_WAITS_OLD25, NC_WAITS25)
assert I["R5b-05"]["conditional"] == "only if R1 had no send-back" and I["R5b-05"]["never_cut"]
assert L["R5b-05"]["how"].startswith("Only if the real project had no sent-back task:")
NC_LINE25 = ("One of them runs only if the real project had no sent-back task; it is tagged 'only if needed', and "
             "USD 0.35 of that figure is for it.")
# ---- end of check 25's U1-U5 ----
