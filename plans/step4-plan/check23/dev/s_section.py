# =====================================================================================================================
# check 23: S1-S8 (real helpers: every old text is asserted before it is replaced). No change here adds a model call:
# S1 and S6 record the free passes and change words; S2-S4 add records and words on the PC and on Linux (hashes,
# listings, scans; no model); S5's restart is Stop now, Cancel task, a raise of the month's cap and a new task (no model
# call: server.ts:3125-3150, :1942-1982, :1794-1822; budget.ts:277-284); S7 adds a timing record to presses already
# planned and says when app-made projects are seeded (R3b-08's priced runs, already in the total); S8 changes words.
# =====================================================================================================================
SETUP_BEFORE23 = {x_: RUNS[x_]["setup"] for x_ in ("R0", "R3b", "R6")}
DRAFTS_BEFORE23 = list(p["draft_items"])
R004 = I["R0-04"]

# ---- S1: R0-04 done; its bar scoped to the second free pass on; no 'second free pass running' left
F2_23 = ("Every walk from the second free pass on (check 22) that pressed Start ran with GET /setup showing github, "
         "anthropicApiKey and subscription all false, and no /home/frp/.claude* appeared; walk 1, which pressed Start "
         "with the subscription placeholder saved, is recorded as a finding (refused, 0 tokens, 0 cost) and its files "
         "were removed at 10:26 UTC.")
FIRST_PAID23 = "steps 7 (plan), 8 (approve) and 14 (merge) cannot be done on the installed build and are first seen in the paid runs"
R004_BAR23 = ("Done on 21 Dec (check 23; the status): logs/rehearsal-*.log and logs/gaps-* show every driver finished, or "
              "ended at a step the stand-in cannot do, written down as such; " + FIRST_PAID23 + ". " + F2_23 + " The "
              "profile's desktop-shell.log or daemon-shell.log contains the line 'the daemon runs on the stand-in model "
              "\"fake\"'. The rehearsal ledger has no row with a real model name (the stand-in's fake-* rows are priced "
              "and expected).")
setv(R004, "bar", R004_BAR22, R004_BAR23, "items[R0-04]")
STOP_SEEN23 = ("'Stop now' reached the daemon 24.1 s, 17.5 s and 12.3 s after the press, and the first 'Allow sessions "
               "again' did nothing visible for about 28 s; GET /health from outside the browser answered in under 1.1 s; "
               "the likely cause, the browser's six connections per host held by open event streams "
               "(apps/ui/src/api/sse.ts:242, :434, :508), is not proven, and the real window's delay was not measured")
R004_STATUS23 = (
    "Status (check 23): done on 21 Dec, free, with no paid call, in two passes on throwaway profiles with the stand-in "
    "model (/tmp/frbench/step4/findings.md, its R0-04 lines and the corrections stamped 11:15:53Z and after; the "
    "drivers in /tmp/frbench/step4/drive). First pass, 09:30-10:27 UTC: walk 3, on /home/frp/fr-4-rehearsal "
    "(logs/rehearsal-20261221T100027Z.log), passed steps 1 start, 2 setup, 3 Done words, 4 the monthly cap lowered to "
    "CHF 40 in chat, 5 the Sandbox card, 6 project, 9 project and session budgets, 12 skills, 13 costs, 15 Cancel task "
    "and 16 Quit. Walk 1 pressed Start with the setup assistant's subscription placeholder saved: with any credential "
    "saved the app never uses the stand-in beside it (packages/runtime/src/wiring/billing-pick.ts:635-658, 'a fake "
    "source is a stand-in for an install without credentials; never used beside a real source') and runs a "
    "subscription through the Agent SDK (:778), so the placeholder went to Anthropic (refused, 0 tokens, 0 cost) and "
    "the SDK wrote /home/frp/.claude, /home/frp/.claude.json and /tmp/claude-30033, removed at 10:26 UTC (a finding). "
    "Second pass, 10:28-11:25 UTC, on /home/frp/fr-4-rehearsal2 with no credential saved (GET /setup showed github, "
    "anthropicApiKey and subscription all false before each of 17 Starts), independently checked (logs/gaps-* and "
    "g-*, shots/gaps, real-shots/gaps, api/gaps-*, ledger/gaps.tsv): steps 10 session and 11 stop passed (2703 "
    "billing picks, all of kind fake, driver loop; 0 real-provider lines), and every Stop kind was pressed and worked "
    "with its words (session page 'Stop after this task' and 'Stop now', run bar 'Stop ▾' with 'Stop after this task', "
    "'Stop now' and 'Stop all', then 'Allow sessions again'); part (b) passed: an app-made project has no folder until "
    "its first session runs (GET /projects/:id folder null; Files tab 'Nothing written yet.'); after it, the folder is "
    "<profile>/data/projects/<id>/workspace and files dropped there go byte for byte into the next run's baseline "
    "commit, so seeding an app-made project needs one first run (R3b-08). So steps 1-6, 9-13, 15, 16 and part (b) "
    "passed on the stand-in. Steps 7 plan, 8 approve and 14 merge cannot be done on the installed build: its only "
    "stand-in is the echo provider (packages/runtime/src/daemon/fake-provider-shim.ts:5-6, :22), and the scripted "
    "'bench' provider needs <runtime>/testenv (packages/runtime/src/cli/main.ts:582, :646-657, :672-683), which the "
    "installed runtime lacks; they are first seen in the paid runs. The 'Not now' path (R0-14): the driver presses "
    "only the option whose words are exactly 'Not now' (packages/runtime/src/loop/repo-create.ts:114) on the card "
    "titled 'Create a repository for ...' (packages/runtime/src/daemon/request-words.ts:1719-1720) and is ready; the card is not shown without a GitHub token, so it "
    "is first seen in the paid run. Some tasks were added with the Tasks tab's New task dialog, which makes no model "
    "call. Every stand-in call is priced into the ledger (walk 3: 6 rows, USD 0.0014; second pass: ledger/gaps.tsv 528 "
    "rows, fake-sonnet 461 and fake-opus 67, USD 0.46 of stand-in bookkeeping, not money). Findings for the fix phase, "
    "by name: stop presses were held in the test browser (" + STOP_SEEN23 + "; the paid runs time every Stop press in "
    "the real window, check 23); the Start dialog stays open after Start and covers the run bar until 'Close'; chat "
    "'add a task: <title>' adds at once, with no read-back or Yes step ('Added \"<title>\" to gen-site. It runs at your "
    "next Start. Undo'); 'Try again' on a failed-task card goes straight to ready, with no confirm and no model call; "
    "'Preview and apply' (Budget per session) stays busy for 31.5 s (seen again once in 3 tries in the second pass, "
    "cause not proven); the Costs screens name stand-in calls 'Your Claude subscription'; 'Waiting for Claude… "
    "Cancel' stays until a reload; the Start dialog fills CHF 3.00 against a CHF 0.50 project budget and shows no "
    "project figure; with no key, 'add a task' adds nothing and does not say why (R0-09); fr doctor exits 1. "
    "Afterwards fr-p's checksum was unchanged (" + FRP_MD5_22 + "), no /home/frp/.claude* was left, the key-shaped "
    "secret scan found 0 files and nothing was left running.\n\n")
rep(R004, "method", R004_STATUS22, R004_STATUS23, "items[R0-04]")
R004_STEP3_23 = ("3. Fix drivers until every step the stand-in can do runs unaided; plan, approve and merge are first seen "
                 "in the paid runs (check 23).")
rep(R004, "method", "3. Fix drivers until the whole walk runs with no manual help.", R004_STEP3_23, "items[R0-04]")
R004_B23 = ("(b) try seeding gen-site's and hooks-site's files into an app-made project (Q2 no route; done, check 23: "
            "the project has no folder until its first session runs, and afterwards files dropped into its folder go "
            "byte for byte into the next run's baseline commit, so each app-made project is seeded after one first run, "
            "R3b-08);")
rep(R004, "method", "(b) try seeding gen-site's and hooks-site's files into an app-made project (Q2 no route);", R004_B23,
    "items[R0-04]")
R004_UNSURE_OLD23 = ("How far the stand-in gets beyond walk 3 (steps 10 and 11 with no credential saved, part (b)'s "
                     "seeding, a scripted stand-in for plan, review and merge): " + FREE2_22 + ". Only 'fake' works on "
                     "an install; 'bench' needs the repository's testenv/. Part (b) may find no way to put files into "
                     "an app-made project without a push; then R3b-08 is used.")
R004_UNSURE23 = ("Nothing is left open for the free walk (check 23). Only 'fake' works on an install; 'bench' needs the "
                 "repository's testenv/, so plan, approve and merge are first seen in the paid runs. How long a Stop "
                 "press takes to reach the daemon in the real window was not measured here; the paid runs measure it.")
setv(R004, "unsure", R004_UNSURE_OLD23, R004_UNSURE23, "items[R0-04]")
R004_EV_ADD23 = (" Second pass (check 23): logs/gaps-* and logs/g-*, shots/gaps, real-shots/gaps, api/gaps-*, "
                 "ledger/gaps.tsv.")
rep(R004, "evidence", "findings.md (its R0-04 lines).", "findings.md (its R0-04 lines)." + R004_EV_ADD23, "items[R0-04]")
R004_NCR23 = ("prerequisite (cost 0): part (b) found how files go into app-made projects (R3b-00, R3b-05, R3b-06, and "
              "R4-02 when Q2 is no): after one first run (R3b-08) they are dropped into the project's folder (check 23); "
              "part (c) walks R1-04's skills route")
setv(R004, "never_cut_reason", "prerequisite (cost 0): part (b) is the first route tried for putting files into "
     "app-made projects (R3b-00, R3b-05, R3b-06, and R4-02 when Q2 is no; R3b-08 is the paid fallback), and part (c) "
     "walks R1-04's skills route", R004_NCR23, "items[R0-04]")
setv(R004, "status", "draft", "firm", "items[R0-04]")
setv(L["R0-04"], "status", "draft", "firm", "owner R0-04")
setv(p, "draft_items", DRAFTS_BEFORE23, [x_ for x_ in DRAFTS_BEFORE23 if x_ != "R0-04"], "plan")
assert len(p["draft_items"]) == 54 == len(DRAFTS_BEFORE23) - 1
L004_HOW23 = ("Done: on Linux, with the free stand-in model in throwaway profiles, every step it can do passed, adding "
              "project files included; from the second pass on, no key or sign-in was saved.")
L004_PASS23 = ("Every step the stand-in can do finished; planning, approving and merging are first seen in the paid runs. "
               "The app's logs name the stand-in; no real money spent.")
setv(L["R0-04"], "how", L004_HOW22, L004_HOW23, "owner R0-04", 35, owner=True)
setv(L["R0-04"], "pass", L004_PASS22, L004_PASS23, "owner R0-04", 35, owner=True)
# S1: R0-14's driver is ready; its card is first seen in the paid run (no GitHub token in the free passes)
R014_READY23 = ("Rehearsed in R0-04 as far as the stand-in allows (check 23): the driver presses only the option whose "
                "words are exactly 'Not now' (packages/runtime/src/loop/repo-create.ts:114) on the card titled 'Create a "
                "repository for …' (packages/runtime/src/daemon/request-words.ts:1719-1720) and is ready; the card is "
                "not shown without a GitHub token, so it is first seen in the paid run.")
rep(I["R0-14"], "method", "Rehearsed in R0-04.", R014_READY23, "items[R0-14]")
L014_HOW_OLD23 = ("On Linux and Windows, in every run, whenever the 'Create the repository' card shows, press 'Not now'; "
                  "never press 'Create the repository'. This is practised in the free rehearsal.")
L014_HOW23 = L014_HOW_OLD23.replace("This is practised in the free rehearsal.", "The card first shows in the paid runs.")
setv(L["R0-14"], "how", L014_HOW_OLD23, L014_HOW23, "owner R0-14", 35, owner=True)

# ---- S6: R0-03's bar, R0-04's step 3 and R0-03's page line: what the stand-in can do runs unaided
UNAIDED23 = "every step the stand-in can do runs unaided; plan, approve and merge are first seen in the paid runs"
R003 = I["R0-03"]
rep(R003, "bar", "Before the paid run, the rehearsal (L-12) walks every driver end to end on the stand-in model with no "
    "manual help.", "Before the paid run, the rehearsal (L-12) walks every driver on the stand-in model: " + UNAIDED23
    + " (check 23).", "items[R0-03]")
R003_STEP7_23 = (" 7. (check 23) The drivers close the Start dialog with 'Close' before any run-bar step: it stays open "
                 "after Start and covers the run bar (R0-04's second pass). Some rehearsal tasks were added with the "
                 "Tasks tab's New task dialog, which makes no model call.")
rep(R003, "method", "The tray menu opens on right click only (tray.rs:88). Compare with the Chromium screenshot.",
    "The tray menu opens on right click only (tray.rs:88). Compare with the Chromium screenshot." + R003_STEP7_23,
    "items[R0-03]")
L003_PASS23 = ("Every step the stand-in can do runs unaided; plan, approve and merge are first seen in the paid runs, "
               "where browser and real-window screenshots match; clicks that did nothing are noted; no output is lost.")
setv(L["R0-03"], "pass", "A free rehearsal runs every script unaided. In the paid run, each milestone's browser and "
     "real-window screenshots show the same state and figures; clicks that changed nothing are written down; no output "
     "is lost.", L003_PASS23, "owner R0-03", 35, owner=True)

# ---- S2: the Windows subscription check writes Claude Code's own files in the owner's user folder
CC_FILES23 = ("the subscription check writes Claude Code's own files in your Windows user folder (.claude and "
              ".claude.json, the files your own Claude Code uses); the app does not keep them apart (a fault for fixing)")
rep(Q["Q9"], "question", "; the test MSI installed over your build", "; " + CC_FILES23 + " (R6-W17; R6-W20 records "
    "them first; check 23); the test MSI installed over your build", "questions[Q9]")
Q9_LIST_OLD23 = list(PQ["Q9"]["list"])
assert Q9_LIST_OLD23[4].startswith("Windows Credential Manager entries named forerunner-step4")
setv(PQ["Q9"], "list", Q9_LIST_OLD23, Q9_LIST_OLD23[:5] + [CC_FILES23] + Q9_LIST_OLD23[5:], "owner Q9")
CC_CODE23 = ("packages/runtime/src/agent/sdk.ts:629-636 builds the run's environment from claudeCodeEnv, which keeps "
             "HOME, USERPROFILE, HOMEDRIVE and HOMEPATH (:1679-1686); nothing in packages/ sets CLAUDE_CONFIG_DIR")
W17_CC23 = (
    "Claude Code's own files (check 23): the subscription route runs Claude Code through the Agent SDK with the "
    "person's home folder (" + CC_CODE23 + "), so this check writes Claude Code's own files in the owner's Windows user "
    "folder, %USERPROFILE%\\.claude and %USERPROFILE%\\.claude.json, the files his own Claude Code uses; the app does "
    "not keep them apart (a fault for fixing; Q9's list names it). R6-W20 records them before this check. Right after "
    "it, record what changed: list .claude's top level and its projects and sessions folders again, name every new "
    "file and folder, take .claude.json's sha256 again and say whether it changed, and run R6-W02's names-only findstr "
    "over \"%USERPROFILE%\\.claude\\*\" and \"%USERPROFILE%\\.claude.json\" as before the check (a file that matches "
    "now and did not before is a finding, named and never opened; his own Claude Code may keep its own sign-in there, "
    "so only a new match counts). Write it to C:\\FrTest\\logs\\claude-after.txt (names and hashes only). R7-03 "
    "removes only what this check added.\n\n")
W17 = I["R6-W17"]
rep(W17, "method", "Source steps (map-windows.json W-17):", W17_CC23 + "Source steps (map-windows.json W-17):",
    "items[R6-W17]")
W17_UNSURE_ADD23 = (" CLAUDE_CONFIG_DIR would not keep the files apart even if it were set: claudeCodeEnv drops every "
                    "variable whose name starts with CLAUDE or CCR_ (packages/runtime/src/agent/sdk.ts:1729 'const "
                    "HOST_CLAUDE_ENV = /^(CLAUDE|CCR_)/i;', :1746 'if (HOST_CLAUDE_ENV.test(k)) continue;'; "
                    "packages/runtime/test/sdk-driver.test.ts:1171-1172 expects CLAUDE_CONFIG_DIR to be absent from the "
                    "run's environment), so setting it is not planned (check 23).")
setv(W17, "unsure", "Whether the token pasted on the PC is accepted there. The sign-in screen names. Whether Git Bash is "
     "needed.", "Whether the token pasted on the PC is accepted there. The sign-in screen names. Whether Git Bash is "
     "needed." + W17_UNSURE_ADD23, "items[R6-W17]")
setv(W17, "evidence", "Screenshots, session log.", "Screenshots, session log, C:\\FrTest\\logs\\claude-before.txt and "
     "claude-after.txt (names and hashes only; check 23).", "items[R6-W17]")
R6_SETUP_ADD23 = (" Claude Code's own files (check 23): R6-W17's subscription check writes %USERPROFILE%\\.claude and "
                  "%USERPROFILE%\\.claude.json, the files the owner's own Claude Code uses (the app does not keep them "
                  "apart); R6-W20 records them first and keeps a copy of .claude.json in "
                  "C:\\FrTest\\backup\\claude.json.before, and R7-03 removes only what the check added.")
setv(RUNS["R6"], "setup", SETUP_BEFORE23["R6"], SETUP_BEFORE23["R6"] + R6_SETUP_ADD23, "runs[R6]")
W20 = I["R6-W20"]
W20_ITEM23 = ("Claude Code's own files in his Windows user folder, %USERPROFILE%\\.claude and "
              "%USERPROFILE%\\.claude.json, which R6-W17's subscription check writes (the app does not keep them apart, "
              "a fault for fixing; undo: R7-03 removes only what the check added; check 23); ")
rep(W20, "method", "forerunner-step4b with C:\\FrTest\\home2 only if R6-W16b's raise cannot be confirmed and the owner "
    "says yes there); the test MSI", "forerunner-step4b with C:\\FrTest\\home2 only if R6-W16b's raise cannot be "
    "confirmed and the owner says yes there); " + W20_ITEM23 + "the test MSI", "items[R6-W20]")
W20_RECORD23 = (" Before R6-W17 (check 23): record whether %USERPROFILE%\\.claude and %USERPROFILE%\\.claude.json exist "
                "(Test-Path), the sha256 of .claude.json (Get-FileHash), a listing of .claude's top level and of its "
                "projects and sessions folders (names only), and R6-W02's names-only findstr over both; write these to "
                "C:\\FrTest\\logs\\claude-before.txt, and keep a copy of .claude.json in "
                "C:\\FrTest\\backup\\claude.json.before (not in the logs folder, so 9-collect.cmd does not send it; the "
                "session never prints or opens it).")
rep(W20, "method", "A no skips the item that needs it, recorded as not tried.", "A no skips the item that needs it, "
    "recorded as not tried." + W20_RECORD23, "items[R6-W20]")
rep(W20, "evidence", "R7-03's undo log.", "R7-03's undo log, C:\\FrTest\\logs\\claude-before.txt (check 23).",
    "items[R6-W20]")
R703 = I["R7-03"]
R703_PC_ADD23 = (" 5b) Claude Code's own files (check 23): by R6-W17's after-record (C:\\FrTest\\logs\\claude-after.txt), "
                 "remove only the files and folders the subscription check added under %USERPROFILE%\\.claude, each "
                 "listed by name; never put .claude.json back wholesale; show the owner the kept copy "
                 "(C:\\FrTest\\backup\\claude.json.before) and what changed (whether .claude.json's sha256 changed), and "
                 "he decides what to do with it.")
rep(R703, "method", "5) Undo every PC change in the R6-W20 list (each with its undo).", "5) Undo every PC change in the "
    "R6-W20 list (each with its undo)." + R703_PC_ADD23, "items[R7-03]")
R703_BAR_ADD23 = (" Under %USERPROFILE%\\.claude only the files and folders R6-W17 added are gone, .claude.json was not put "
                  "back wholesale, and the owner has seen the kept copy and what changed (check 23).")
rep(R703, "bar", "one that R6-W21 made in step 4 is gone.", "one that R6-W21 made in step 4 is gone." + R703_BAR_ADD23,
    "items[R7-03]")
Q4_WHY_OLD23 = ("The subscription token would be saved under the test profile (forerunner-step4), never next to your own "
                "entries, and deleted in R7-03.")
rep(Q["Q4"], "why", Q4_WHY_OLD23, Q4_WHY_OLD23[:-1] + "; but the check also writes Claude Code's own files in your "
    "Windows user folder (.claude and .claude.json), which the app does not keep apart (a fault for fixing): R6-W20 "
    "records them first and R7-03 removes only what the check added (check 23).", "questions[Q4]")
PQ4_WHY_ADD23 = (" The token is kept apart in the test profile, but the Windows check also writes Claude Code's own files "
                 "in your user folder (.claude and .claude.json, which your own Claude Code uses); the app does not keep "
                 "those apart. I record them first and at the end remove only what the check added.")
rep(PQ["Q4"], "why", "so it can be cut if money or time runs short.", "so it can be cut if money or time runs short."
    + PQ4_WHY_ADD23, "owner Q4")

# ---- S3: R5c-23's exact-value scan covers the Agent SDK's files on Linux
rep(I["R5c-23"], "method", "R0-06's exact-value scan over /home/frp/fr-4s, the logs and the evidence folder,",
    "R0-06's exact-value scan over /home/frp/fr-4s, /home/frp/.claude, /home/frp/.claude.json, /tmp/claude-30033, "
    "/tmp/tsx-30033, the logs and the evidence folder (check 23: the Agent SDK writes the first three on this route, "
    "packages/runtime/src/agent/sdk.ts:629-636),", "items[R5c-23]")

# ---- S4: 'missing' is not tested on either machine; nothing is installed for it
W07 = I["R6-W07"]
W07_OLD23 = ("For R0-07 (check 22): if Docker is absent on the PC, first read the card's 'missing' step and screenshot it, "
             "before Docker Desktop is set up; if Docker is installed, record 'missing not tested: Docker is installed on "
             "both machines'. No model call.")
W07_NEW23 = ("For R0-07 (check 23): the 'missing' state is not tested on either machine. Docker is installed on both "
             "(the owner wrote 'i turned on docker on this pc'), and showing 'missing' would mean removing Docker, which "
             "is not a change this check makes; record 'missing not tested: Docker is installed on both machines'. If "
             "Docker Desktop is absent or not running at route A's go/no-go, what the go/no-go says applies: its test "
             "(4) must print linux, else route C, whose click 3 starts Docker Desktop; nothing is installed for this "
             "check, and a Docker check that still cannot run is recorded as not tried. No model call.")
rep(W07, "method", W07_OLD23, W07_NEW23, "items[R6-W07]")
R007 = I["R0-07"]
R007_MISSING23 = (" 'Missing' is not tested on either machine (check 23): Docker is installed on both (the owner wrote "
                  "'i turned on docker on this pc'), and showing it would mean removing Docker, which is not a change "
                  "this check makes; it is recorded as not tested, with that reason, at no cost.")
rep(R007, "method", R007_MISSING22, R007_MISSING23, "items[R0-07]")
rep(R007, "bar", "(stopped, running and ready here; 'missing' on the owner's PC only if Docker is absent there, else "
    "recorded as not tested: check 22)", "(stopped, running and ready here; 'missing' is recorded as not tested on both "
    "machines, with the reason: check 23)", "items[R0-07]")
rep(R007, "evidence", "('missing': R6-W07 on the PC, or recorded as not tested)", "('missing': recorded as not tested, "
    "check 23)", "items[R0-07]")
L007_HOW23 = L007_HOW22.replace("('missing' only on your PC, if Docker is absent there)",
                                "('missing' is not tested: Docker is on both machines)")
assert L007_HOW23 != L007_HOW22
setv(L["R0-07"], "how", L007_HOW22, L007_HOW23, "owner R0-07", 35, owner=True)
SANDBOX_HOW23 = SANDBOX_HOW22.replace("'missing' only on your PC, if Docker is absent.",
                                      "'missing' is not tested, since Docker is on both machines.")
assert SANDBOX_HOW23 != SANDBOX_HOW22
setv(row(SANDBOX_ROW), "how", SANDBOX_HOW22, SANDBOX_HOW23, "owner coverage.rows[sandbox]", 30, owner=True)

# ---- S5: R6-W16b's task-budget restart raises the cap, as the 'too little to wrap up' step does
W16B = I["R6-W16b"]
W16B_TB_OLD23 = ("if it is the task-budget form, start again as the 'too little to wrap up' step below says, without a "
                 "cap change: Stop now, cancel that task, make a new task with the same text (the cancelled one stays "
                 "cancelled), wait 65 s and press Start (compose.ts:1899 60 s cache).")
W16B_TB_NEW23 = ("if it is the task-budget form, start again as the 'too little to wrap up' step below says, with its "
                 "raise of the cap (check 23): if the session still runs, press Stop now; cancel that task (Cancel "
                 "task); set 'Monthly spending cap' to the month's spend plus CHF 0.40, which asks 'Confirm on this "
                 "device' (if it cannot be confirmed, " + ONE_RULE_PC22 + " applies); make a new task with the same "
                 "text (the cancelled one stays cancelled), wait 65 s and press Start (compose.ts:1899 60 s cache). "
                 "This also covers a first Start that had already spent 80% of the CHF 0.30 cap or more: 80% of the "
                 "spend plus CHF 0.40 is above the spend for any spend below CHF 1.60, so the new Start is below the "
                 "raised cap's 80% line.")
rep(W16B, "method", W16B_TB_OLD23, W16B_TB_NEW23, "items[R6-W16b]")
W16B_HOW23 = ("Cap CHF 0.30: if the check must be started again, the cap is raised a little first; Start the second "
              "task only at 80–99%; raise to CHF 12. Any unconfirmed raise: I stop and ask.")
setv(L["R6-W16b"], "how", W16B_HOW22, W16B_HOW23, "owner R6-W16b", 35, owner=True)
L_W12_HOW_OLD23 = ("On Windows, close the window with X twice, read the tray menu, start a small task, choose Quit "
                   "Forerunner, press Cancel, then 'Quit and stop'; check nothing is left running; start again.")
setv(L["R6-W12"], "how", L_W12_HOW_OLD23, L_W12_HOW_OLD23[:-len("start again.")] + "then open the app again.",
     "owner R6-W12", 35, owner=True)

# ---- S7 (a): every paid press of a Stop control is timed in the real window; (e) the Start dialog is closed first
STOP_CORE23 = ("Stop timing (check 23): after Start, close the Start dialog with 'Close' first (it stays open after Start "
               "and covers the run bar). For each press of a Stop control here (on the session page 'Stop after this "
               "task' or 'Stop now'; on the run bar 'Stop ▾' with 'Stop after this task', 'Stop now' or 'Stop all'; "
               "and 'Allow sessions again'), record the time from the press to the daemon's matching log line, ")
STOP_TAIL23 = ("; more than 5 s is a finding. The free pass saw 12.3 s, 17.5 s and 24.1 s in the test browser; the likely "
               "cause, the browser's six connections per host held by open event streams, is not proven.")
STOP_LINUX23 = STOP_CORE23 + "pressing it in the real app window (xdotool on Xvfb :99, as R0-03's real-window parity does)" + STOP_TAIL23
STOP_PC23 = STOP_CORE23 + "pressing it in the app window on the PC (through CDP under route A, or by the owner under route C)" + STOP_TAIL23
STOP_BENCH23 = STOP_CORE23 + "in its browser page (this test copy of the app has no app window, so the time is marked as a browser time)" + STOP_TAIL23
STOP_EV23 = " Stop timing (check 23): the press time and the daemon's log line time for each Stop press."
STOP_ITEMS23 = {
    "R1-17": ("Watch the model-call log for 10 s after each stop.", STOP_LINUX23),
    "R2-05": ("Variant C: Variant A on Windows (S-WIN), to walk the raise's device confirmation there.", STOP_LINUX23),
    "R5b-04": ("Then start a session and do nothing while it prepares.", STOP_BENCH23),
    "R5c-07": ("Driver: all of it. Owner: none.", STOP_LINUX23),
    "R5c-18": ("U-035: Updates → Ignore on a model watch report, if one is there.", STOP_LINUX23),
    "R5c-22": ("before it starts, switch notes-style Off, then start it.", STOP_LINUX23),
    "R6-W16b": ("The free Windows items run either way.", STOP_PC23),
}
for x_, (tail_, add_) in STOP_ITEMS23.items():
    assert I[x_]["method"].endswith(tail_) and I[x_]["cost_usd"] > 0, x_
    rep(I[x_], "method", tail_, tail_ + "\n\n" + add_, f"items[{x_}]")
    ev_ = I[x_]["evidence"]
    rep(I[x_], "evidence", ev_[-30:], ev_[-30:] + STOP_EV23, f"items[{x_}]")

# ---- S7 (b): app-made projects are seeded after their first run (R3b-08's priced runs); a folder project does not serve
SEED_WHY23 = ("check 23: R0-04(b) found that an app-made project has no folder until its first session runs, so its "
              "given files are dropped into its folder after one first run and go byte for byte into the next run's "
              "baseline commit")
R3B08 = I["R3b-08"]
R3B08_PREFIX23 = (
    "Seeding after the first run (" + SEED_WHY23 + "; GET /projects/:id folder null and the Files tab 'Nothing written "
    "yet.' before it; afterwards the folder is <profile>/data/projects/<id>/workspace). In each app-made project that "
    "needs given files (watch-check-c, gen-site, and hooks-site when Q2 is no) the first task is a one-line coder task "
    "with Light review, 'Write a one-line README.md for this project.'; after it the driver copies the given files from "
    "/tmp/frbench/step4/seed/<project>/ into the folder, and the next run's baseline commit must hold them byte for "
    "byte (sha256). That is one extra real-model run per such project, priced here (USD 0.35 for the three, already in "
    "the plan's total; no other check's money changes). A folder project would need no first run, but it does not "
    "serve these checks: a project linked to a local folder opens no sandbox and its brief has no git read-only line "
    "(docs/maintainers/sandbox.md:299-300; packages/runtime/src/session/executor.ts:697-699). Fallback, if a dropped "
    "file does not reach the commit byte for byte: in that project the next task")
rep(R3B08, "method", "Only if R0-04(b) found no such route. In each app-made project the first task", R3B08_PREFIX23,
    "items[R3b-08]")
R3B08_COND23 = ("only for an app-made project that must hold given files before its first measured run (" + SEED_WHY23
                + "): watch-check-c and gen-site, and hooks-site when R4-02 uses an app-made project")
setv(R3B08, "conditional", "only if R0-04(b) found no way to put files into an app-made project without a push",
     R3B08_COND23, "items[R3b-08]")
setv(R3B08, "why_at_risk", "R0-04(b) is a draft: it may find no way to put files into an app-made project without a "
     "push. R3b-00, R3b-05, R3b-06 and R4-02 are never-cut and must not hang on it.", "An app-made project has no folder "
     "until its first session (R0-04(b), check 23), so R3b-00, R3b-05, R3b-06 and R4-02 (Q2 no), all never-cut, need "
     "this first run before their files go in.", "items[R3b-08]")
setv(R3B08, "never_cut_reason", "the fallback route of the never-cut R3b-00, R3b-05, R3b-06 and R4-02 when R0-04(b) finds "
     "no route", "the first run of the never-cut R3b-00, R3b-05, R3b-06 and R4-02 (Q2 no) projects: an app-made project "
     "has no folder before it (R0-04(b), check 23)", "items[R3b-08]")
setv(R3B08, "unsure", "Whether the coder copies long files exactly; the sha256 comparison decides, and a fix-up task "
     "follows if not.", "Whether a dropped file reaches the next run's baseline commit unchanged; the sha256 comparison "
     "decides, and the coder-copy fallback follows if not (check 23).", "items[R3b-08]")
setv(L["R3b-08"], "title", "If needed, a first task copies the starting files into new projects",
     "A first small task in each new project, then its starting files", "owner R3b-08", 12, owner=True)
setv(L["R3b-08"], "how", "Only if the free rehearsal found no other way. On Linux, in each project made in the app, a "
     "first coder task with a Light review writes the given files exactly, changing nothing else.", "On Linux, each "
     "project made in the app first runs one small task, since it has no folder before that; then its starting files "
     "are copied in exactly.", "owner R3b-08", 35, owner=True)
rep(I["R3b-00"], "method", "Put R1-00's files into it by R0-04(b)'s route, else by R3b-08:", "Put R1-00's files into it "
    "after its first run (R3b-08's one-line task; " + SEED_WHY23 + "):", "items[R3b-00]")
rep(I["R3b-00"], "method", "If seeding used R3b-08, its task writes package.json with the test script 'node -e 0';",
    "If the files had to be written by a coder task instead (R3b-08's fallback, check 23), that task writes package.json "
    "with the test script 'node -e 0';", "items[R3b-00]")
rep(I["R3b-05"], "method", "put these files into it by R0-04(b)'s route, else by R3b-08 (a first coder task that writes "
    "them):", "put these files into it after its first run (R3b-08's one-line task; " + SEED_WHY23 + "):",
    "items[R3b-05]")
rep(I["R3b-05"], "unsure", "How to put gen-site's files into an app-made project without a push is not walked: R0-04(b) "
    "tries it at no cost; if it cannot be done, R3b-08 (a first coder task that writes the given files, Light review) is "
    "the fallback, whatever Q2 says.", "How gen-site's files go into an app-made project without a push was walked in "
    "R0-04(b) on the stand-in (check 23): the project has no folder until its first session, so R3b-08's one-line first "
    "run comes first and the files are dropped in after it, whatever Q2 says.", "items[R3b-05]")
rep(I["R3b-06"], "method", "(seeded by R0-04(b)'s route or R3b-08)", "(seeded after its first run, R3b-08; check 23)",
    "items[R3b-06]")
rep(I["R4-02"], "method", "seeded by R0-04(b)'s route, else by R3b-08.", "seeded after its first run (R3b-08; check 23).",
    "items[R4-02]")
rep(I["R6-19"], "unsure", "whether gen-site's files can be seeded on the Windows project route is the same open point as "
    "R3b-05.", "whether gen-site's files can be seeded on the Windows project route: on Linux an app-made project needs "
    "one first run before its files are dropped in (R0-04(b), check 23), and the same is expected there.",
    "items[R6-19]")
rep(Q["Q2"], "default", "go into app-made projects (R0-04(b), else R3b-08)", "go into app-made projects (each seeded "
    "after a first run, R3b-08; check 23)", "questions[Q2]")
R3B_SEED_OLD23 = "seeded by R0-04(b)'s route or R3b-08."
R3B_SEED_NEW23 = ("seeded after their first run (R3b-08; check 23: an app-made project has no folder before its first "
                  "session).")
rep(RUNS["R3b"], "setup", R3B_SEED_OLD23, R3B_SEED_NEW23, "runs[R3b]")
setl(t["never_cut"], 9, "planted controls: R1-00 (host route) and R3b-00 (container route); seeding fallback R3b-08 (only "
     "if R0-04(b) finds no route)", "planted controls: R1-00 (host route) and R3b-00 (container route); seeding run "
     "R3b-08 (each app-made project's first run, check 23)", "totals.never_cut")

# ---- S8: the nits
R009 = I["R0-09"]
NOKEY_QUOTE23 = ("No Claude key or subscription is set up yet. Add one in the app: Settings → Accounts and keys → Open the "
                 "setup assistant. Until then I can still run commands that need no model: \"add a task: …\", \"make "
                 "this a task\", \"skip the … task\" and \"switch to <project>\". A session needs Claude.")
NOKEY_OLD23 = ("'add a task: x' in chat answered that no model key or subscription is set up yet and where to add one "
               "(Settings → Accounts and keys → Open the setup assistant), with the ledger")
NOKEY_NEW23 = ("'add a task: x' in chat answered, word for word (the log's 'NO-KEY ANSWER (last agent line)', check 23): '"
               + NOKEY_QUOTE23 + "', with the button 'Open Settings', and the ledger")
assert R009_STATUS22.count(NOKEY_OLD23) == 1
R009_STATUS23 = R009_STATUS22.replace(NOKEY_OLD23, NOKEY_NEW23)
rep(R009, "method", NOKEY_OLD23, NOKEY_NEW23, "items[R0-09]")
assert R009["method"].startswith(R009_STATUS23) and R009["method"].count(R009_STATUS23) == 1
setv(R009, "covers", ["S4-02", "S4-11", "S4-31", "S4-75"], ["S4-02", "S4-11", "S4-31"], "items[R0-09]")
setv(FEAT["S4-75"], "step4_items", ["R0-09", "R6-W13"], ["R6-W13"], "coverage.features[S4-75]")
setv(FEAT["S4-75"], "note", "Automated: CI installed checks (desktop.yml).", "Automated: CI installed checks "
     "(desktop.yml). fr doctor has no step 4 item (check 23): R0-01 and R0-09 no longer run it; its findings are in "
     "findings.md.", "coverage.features[S4-75]")
APPIMAGE_HOW23 = ("Done: the AppImage, run unpacked because this computer cannot open an AppImage directly, reached the "
                  "setup assistant on an empty profile; a normal double-click start was not tried.")
setv(row(APPIMAGE_ROW), "how", APPIMAGE_HOW22, APPIMAGE_HOW23, "owner coverage.rows[AppImage]", 30, owner=True)
SETUP_LATER_ROW = "Set up later: open the app without a Claude API key"
SETUP_LATER_HOW23 = ("Done: with no key, after Set up later, chat said plainly that no key is set up and where to add "
                     "one; the typed task was not added.")
setv(row(SETUP_LATER_ROW), "how", "On a profile with no key, choose Set up later, ask chat to add a task, and check it "
     "says plainly that a key is needed and where.", SETUP_LATER_HOW23, "owner coverage.rows[Set up later]", 30,
     owner=True)
INSTALL_HOW23 = ("Done: the installed Linux build was proven to be the exact build made for the tested commit, and its "
                 "self-test passed.")
setv(row(INSTALL_ROW), "how", "Check the installed build on Linux: prove it is the exact build made for the tested commit "
     "and run its self-test (done before the runs).", INSTALL_HOW23, "owner coverage.rows[install]", 30, owner=True)
# page[5]-[7]: the Windows money rule and the Linux stop-and-ask paragraph
PAGE_RULE_OLD23 = "CHF 12 at the start instead. If that raise cannot be confirmed on your PC, I stop and ask you. "
PAGE_RULE_NEW23 = ("CHF 12 at the start instead. If the raise to CHF 12 (or, if the check was cut, setting CHF 12 at the "
                   "start) cannot be confirmed on your PC, I stop and ask you. ")
page_rep("S8 page[7] CHF 12 rule", PAGE_RULE_OLD23, PAGE_RULE_NEW23)
PAGE_FB_OLD23 = '"60-second check is recorded as not tried, without a question. Only if the earlier 80% check shows a task "'
PAGE_FB_NEW23 = ('"60-second check is recorded as not tried, without a question; "\n'
                 '            f\'"{fb_title(fb_trig[0])}" then fails, and that is reported as a finding. \'\n'
                 '            "Only if the earlier 80% check shows a task "')
page_rep("S8 page[6] route (i) fails", PAGE_FB_OLD23, PAGE_FB_NEW23)
# page[8]: one name for step P's profile
setv(PQ["Q12"], "question", "The profile from step P still holds a vault with your Claude API key and GitHub token. May I "
     "delete that vault at the end?", "The step P profile still holds a vault with your Claude API key and GitHub token. "
     "May I delete that vault at the end?", "owner Q12")
setv(PQ["Q12"], "why", "Your rule makes the real project data from step P read-only, so I don't touch it without your "
     "word.", "Your rule makes the step P profile's real project data read-only, so I don't touch it without your word.",
     "owner Q12")
setv(PQ["Q12"], "default", "No: it stays as it is, and your rule that step P's data is read-only holds.", "No: it stays "
     "as it is, and your rule that the step P profile's data is read-only holds.", "owner Q12")
rep(L["R0-02"], "pass", "The earlier real project is unchanged;", "The step P profile is unchanged;", "owner R0-02", 35,
    owner=True)
rep(L["R7-03"], "pass", "earlier test's profile unchanged", "step P profile unchanged", "owner R7-03", 35, owner=True)
# page[10]: R0-02 names every throwaway profile; run R0 records /home/frp/.claude* before its paid cent on fr-4
rep(I["R0-02"], "method", "fr-4s and fr-4s2 for R5c-23, fr-4-rehearsal, fr-4-nokey).", "fr-4s and fr-4s2 for R5c-23, and "
    "the free checks' throwaway profiles fr-4-rehearsal, fr-4-rehearsal2, fr-4-vault, fr-4-appimage, fr-4-nokey and "
    "fr-4smoke; check 23).", "items[R0-02]")
R0_SETUP_ADD23 = (" Before R0-06's first paid call on fr-4 (check 23), record whether /home/frp/.claude* exists "
                  "(ls -d /home/frp/.claude*), as before each later paid run (runs R1 to R5c); after the runs, R7-03 "
                  "lists it for clean-up.")
setv(RUNS["R0"], "setup", SETUP_BEFORE23["R0"], SETUP_BEFORE23["R0"] + R0_SETUP_ADD23, "runs[R0]")

# ---- no word of this round's old texts left live
LIVE23 = json.dumps({k: v for k, v in p.items() if k not in ("verification", "changes_after_review")},
                    ensure_ascii=False)
OWN23 = json.dumps([cov, own, pq, pr, pf, rev], ensure_ascii=False)
for gone_ in ("second free pass running", "before Docker Desktop is set up", "without a cap change",
              "with no manual help", "Part (b) may find no way", "R0-04(b)'s route", "else R3b-08",
              "only if R0-04(b) finds no route", "found no such route", "if Docker is absent there",
              "no model key or subscription is set up yet and where to add one"):
    assert gone_ not in LIVE23, gone_
for gone_ in ("a second is under way", "if Docker is absent", "If needed, a first task", "The profile from step P",
              "earlier real project", "earlier test's profile", "Only if the free rehearsal found no other way",
              "A free rehearsal runs every script unaided", "(done before the runs)"):
    assert gone_ not in OWN23, gone_
assert "If that raise cannot be confirmed on your PC" not in page_src
