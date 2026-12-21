# =====================================================================================================================
# check 24: T1-T9 (real helpers: every old text is asserted before it is replaced). Only T5 adds model calls: one
# first run (a one-line coder task with a Light review) in each of the two new app-made Windows projects, gen-site
# (R6-19) and hooks-site (R6-W09), priced like R3b-08's per project (about USD 0.12) and added to those items' cost.
# T1, T2 and T6 add records and scans on the PC (Get-FileHash, Get-ChildItem, findstr /m: no model); T3, T7, T8 and T9
# change words; T4 moves R3b-08's USD 0.35 from conditional to planned (no new call).
# =====================================================================================================================
CLAUDE_COPY24 = "%USERPROFILE%\\.claude.json.before-step4"
DECIDE24 = ("If .claude.json changed, I do not put the old one back, because your own Claude Code may have written to it "
            "too. At the end I show you what changed and where the copy I kept is, and you decide.")
EXCEPT24 = "except .claude.json, which you decide about"

# ---- T1, T2, T6: R6-W17 takes its own before- and after-records; no copy of .claude.json in C:\FrTest; token scan
CC_CODE24 = ("packages/runtime/src/agent/sdk.ts:630-638 builds the run's environment from claudeCodeEnv, which keeps "
             "HOME, USERPROFILE, HOMEDRIVE and HOMEPATH (:1683-1686); nothing in packages/ sets CLAUDE_CONFIG_DIR")
W17_SCAN24 = ("Token scan, right after the check (names only, never content): R6-W02's findstr again over "
              "\"C:\\FrTest\\home\\*\" (and \"C:\\FrTest\\home2\\*\" on that route) must find 0 files; over "
              "\"%USERPROFILE%\\.claude\\*\" and \"%USERPROFILE%\\.claude.json\" a file counts if it is new and "
              "matches, or its sha256 changed and it matches (his own Claude Code may keep its own sign-in there, so an "
              "unchanged file that matched before does not count); a file that counts is a finding, named and never "
              "opened.")
W17_CC24 = (
    "Claude Code's own files (check 23; check 24): the subscription route runs Claude Code through the Agent SDK with "
    "the person's home folder (" + CC_CODE24 + "), so this check writes Claude Code's own files in the owner's Windows "
    "user folder, %USERPROFILE%\\.claude and %USERPROFILE%\\.claude.json, the files his own Claude Code uses; the app "
    "does not keep them apart (a fault for fixing; Q9's list names it). Before-record, taken immediately before this "
    "check starts (R6-W20 only names the step): whether both exist (Test-Path), the name, size and sha256 of every file "
    "under .claude and of .claude.json (Get-ChildItem -Recurse -File piped to Get-FileHash; names, sizes and hashes "
    "only), and R6-W02's names-only findstr over both, written to C:\\FrTest\\logs\\claude-before.txt. No copy of "
    ".claude.json is kept in C:\\FrTest: if it exists, one copy command makes " + CLAUDE_COPY24 + " in his user "
    "folder, which the session never opens, prints or sends. After-record, taken right after this check ends: the same "
    "record again, in C:\\FrTest\\logs\\claude-after.txt, naming every entry that is new and whether .claude.json's "
    "sha256 or size changed. " + W17_SCAN24 + " R7-03 shows the owner every new entry and removes only those he "
    "agrees to.\n\n")
rep(W17, "method", W17_CC23, W17_CC24, "items[R6-W17]")
W17_BAR_ADD24 = (" Right after it (check 24): R6-W02's names-only findstr finds 0 files under C:\\FrTest\\home (and "
                 "C:\\FrTest\\home2 on that route), and no file under %USERPROFILE%\\.claude or .claude.json counts (new "
                 "and matching, or changed and matching).")
setv(W17, "bar", "The task runs, or a plain sentence says what is missing and how to get it.", "The task runs, or a "
     "plain sentence says what is missing and how to get it." + W17_BAR_ADD24, "items[R6-W17]")
W17_EV24 = ("Screenshots, session log, C:\\FrTest\\logs\\claude-before.txt and claude-after.txt (names, sizes and hashes "
            "only; check 23), the token scan's findstr output and the times the two records were taken (check 24).")
setv(W17, "evidence", "Screenshots, session log, C:\\FrTest\\logs\\claude-before.txt and claude-after.txt (names and "
     "hashes only; check 23).", W17_EV24, "items[R6-W17]")
L17_PASS24 = ("The task runs, or a plain sentence says what is missing and how to get it. Then a names-only search finds "
              "the token in no test file and no new or changed Claude Code file.")
setv(L["R6-W17"], "pass", "The task runs, or a plain sentence says what is missing and how to get it.", L17_PASS24,
     "owner R6-W17", 35, owner=True)

# ---- T1, T2: R6-W20 only names the step; its undo list and bar say who decides about .claude.json
W20_ITEM24 = ("Claude Code's own files in his Windows user folder, %USERPROFILE%\\.claude and "
              "%USERPROFILE%\\.claude.json, which R6-W17's subscription check writes (the app does not keep them apart, "
              "a fault for fixing; R6-W17 records them immediately before and right after the check and makes one copy "
              "of .claude.json outside C:\\FrTest, " + CLAUDE_COPY24 + "; undo: R7-03 lists every new entry and removes "
              "only those the owner agrees to, and never puts .claude.json back: he decides about it; check 23; check "
              "24); ")
rep(W20, "method", W20_ITEM23, W20_ITEM24, "items[R6-W20]")
W20_RECORD24 = (" R6-W17's records (check 24): R6-W20 only names this step for the owner's yes; the before-record is "
                "taken immediately before R6-W17 starts and the after-record right after it ends (R6-W17's method). No "
                "copy of .claude.json is kept in C:\\FrTest: the record keeps only its sha256 and size, in "
                "C:\\FrTest\\logs, and the one copy, " + CLAUDE_COPY24 + ", stays outside the shared folder, never "
                "opened, printed or sent by the session.")
rep(W20, "method", W20_RECORD23, W20_RECORD24, "items[R6-W20]")
W20_BAR_OLD24 = ("Every change made on the PC has a recorded yes before it is made, and its undo is done in R7-03 (or kept "
                 "with the owner's yes).")
W20_BAR24 = ("Every change made on the PC has a recorded yes before it is made, and its undo is done in R7-03 (or kept "
             "with the owner's yes), except .claude.json, which is never put back: the owner decides about it in R7-03 "
             "(check 24).")
setv(W20, "bar", W20_BAR_OLD24, W20_BAR24, "items[R6-W20]")
setv(W20, "evidence", "C:\\FrTest\\logs\\approvals.txt (change, yes/no, time), R7-03's undo log, "
     "C:\\FrTest\\logs\\claude-before.txt (check 23).", "C:\\FrTest\\logs\\approvals.txt (change, yes/no, time), "
     "R7-03's undo log (check 24: the .claude records are R6-W17's evidence).", "items[R6-W20]")
L20_PASS_OLD24 = ("Every change made on the PC had your recorded yes first, and each is undone at the end, or kept with "
                  "your yes. A no skips the check that needs it.")
L20_PASS24 = ("Every PC change had your recorded yes first and is undone at the end or kept with your yes, " + EXCEPT24
              + ". A no skips the check that needs it.")
setv(L["R6-W20"], "pass", L20_PASS_OLD24, L20_PASS24, "owner R6-W20", 35, owner=True)
R6_SETUP_ADD24 = (" Claude Code's own files (check 23; check 24): R6-W17's subscription check writes "
                  "%USERPROFILE%\\.claude and %USERPROFILE%\\.claude.json, the files the owner's own Claude Code uses "
                  "(the app does not keep them apart); R6-W17 records them (names, sizes and hashes only, in "
                  "C:\\FrTest\\logs) immediately before and right after the check, no copy of .claude.json is kept in "
                  "C:\\FrTest (the one copy is " + CLAUDE_COPY24 + ", outside the shared folder), and R7-03 removes "
                  "only the new entries the owner agrees to.")
rep(RUNS["R6"], "setup", R6_SETUP_ADD23, R6_SETUP_ADD24, "runs[R6]")
A_RISK24 = ("no key file is put in a shared folder (check 24: R6-W17's records keep only names, sizes and hashes of "
            "Claude Code's files in C:\\FrTest\\logs, and the one copy of .claude.json stays outside it, as "
            + CLAUDE_COPY24 + ").")
WOPT = {o_["id"]: o_ for o_ in p["windows"]["options"]}
rep(WOPT["A"], "risks", "no key file is put in a shared folder.", A_RISK24, "windows.options[A]")

# ---- T1, T9: R7-03 lists the new entries and removes only those he agrees to; all six throwaway profiles named
SIX24 = ["fr-4-rehearsal", "fr-4-rehearsal2", "fr-4-vault", "fr-4-appimage", "fr-4-nokey", "fr-4smoke"]
R703_STEP2_24 = ("fr-4s2, the free checks' throwaway profiles " + ", ".join(SIX24[:-1]) + " and " + SIX24[-1]
                 + " (check 24), any other scratch profile made in step 4, and the Chromium profile folder.")
R703_STEP2_OLD24 = ("fr-4s2, fr-4-rehearsal, fr-4-nokey and the AppImage and scratch profiles made in step 4, and the "
                    "Chromium profile folder.")
rep(R703, "method", R703_STEP2_OLD24, R703_STEP2_24, "items[R7-03]")
R703_BAR_SIX24 = ("/home/frp/fr-4s2, the throwaway profiles " + ", ".join("/home/frp/" + x_ for x_ in SIX24[:-1])
                  + " and /home/frp/" + SIX24[-1] + " (check 24), or any other scratch profile made in step 4.")
R703_BAR_SIX_OLD24 = ("/home/frp/fr-4s2, /home/frp/fr-4-rehearsal, /home/frp/fr-4-nokey or the AppImage and scratch "
                      "profiles made in step 4.")
rep(R703, "bar", R703_BAR_SIX_OLD24, R703_BAR_SIX24, "items[R7-03]")
TRACE24 = ("the .claude\\projects folder named after the test task's folder under C:\\FrTest, and the session files "
           "under it")
R703_PC_ADD24 = (" 5b) Claude Code's own files (check 23; check 24): compare R6-W17's before- and after-records "
                 "(C:\\FrTest\\logs\\claude-before.txt and claude-after.txt) and show the owner a list of every entry "
                 "under %USERPROFILE%\\.claude that is new between them, each by name, marking those that can be traced "
                 "to the check (" + TRACE24 + "); remove those only with his yes in that same list, and nothing else; "
                 "never put .claude.json back (his own Claude Code may have written to it too): tell him whether its "
                 "sha256 or size changed and where the copy is (" + CLAUDE_COPY24 + "); he deletes it when he has "
                 "decided, or the session deletes it with his yes.")
rep(R703, "method", R703_PC_ADD23, R703_PC_ADD24, "items[R7-03]")
R703_BAR_ADD24 = (" Under %USERPROFILE%\\.claude (check 24): the owner saw the list of new entries; only entries he "
                  "agreed to are gone; every other entry is untouched. .claude.json was not put back, and he was told "
                  "whether it changed and where " + CLAUDE_COPY24 + " is.")
rep(R703, "bar", R703_BAR_ADD23, R703_BAR_ADD24, "items[R7-03]")

# ---- T1, T3: questions 4 and 9 and the page's Windows intro say the same in plain words
Q4_OLD24 = "R6-W20 records them first and R7-03 removes only what the check added (check 23)"
Q4_NEW24 = ("R6-W17 records them right before and right after the check, R7-03 lists every entry that is new between "
            "the two records and removes only those the owner agrees to, and .claude.json is never put back, because "
            "his own Claude Code may have written to it too: he is shown what changed and where the copy is (outside "
            "C:\\FrTest), and he decides (check 23; check 24)")
rep(Q["Q4"], "why", Q4_OLD24, Q4_NEW24, "questions[Q4]")
PQ4_OLD24 = "I record them first and at the end remove only what the check added."
PQ4_NEW24 = ("I record them right before and right after that check, show you what is new, and remove only the entries "
             "you agree to. " + DECIDE24)
rep(PQ["Q4"], "why", PQ4_OLD24, PQ4_NEW24, "owner Q4", owner=True)
rep(Q["Q9"], "question", "(each has its undo in R7-03, and you can refuse any one;", "(each has its undo in R7-03, "
    + EXCEPT24 + " (check 24), and you can refuse any one;", "questions[Q9]")
Q9_CC_OLD24 = " (R6-W17; R6-W20 records them first; check 23)"
Q9_CC_NEW24 = (" (R6-W17, check 23; check 24: R6-W17 records them right before and right after the check, R7-03 shows "
               "you what is new and removes only the entries you agree to, and .claude.json is never put back, because "
               "your own Claude Code may have written to it too: you are shown what changed and where the copy is, and "
               "you decide)")
rep(Q["Q9"], "question", Q9_CC_OLD24, Q9_CC_NEW24, "questions[Q9]")
PQ9_Q_OLD24 = "Which of these changes may I make on your PC? Each has an undo at the end, and you can refuse any one."
PQ9_Q24 = ("Which of these changes may I make on your PC? Each has an undo at the end, " + EXCEPT24 + ", and you can "
           "refuse any one.")
setv(PQ["Q9"], "question", PQ9_Q_OLD24, PQ9_Q24, "owner Q9", owner=True)
CC_FILES24 = (CC_FILES23 + ". I record them right before and right after that check, show you what is new, and remove "
              "only the entries you agree to. " + DECIDE24)
setl(PQ["Q9"]["list"], 5, CC_FILES23, CC_FILES24, "owner Q9.list", owner=True)
WIN_INTRO_OLD24 = ("<p>Nothing on your PC is connected to this session yet. Each change on your PC needs your yes before "
                   "it is made, and each has an undo.</p>")
WIN_INTRO24 = ("<p>Nothing on your PC is connected to this session yet. Each change on your PC needs your yes before it "
               "is made, and each has an undo, " + EXCEPT24 + ": the subscription check writes Claude Code's own files "
               "in your user folder (.claude and .claude.json). " + DECIDE24 + "</p>")
page_rep("T3 Windows intro", WIN_INTRO_OLD24, WIN_INTRO24)

# ---- T4: R3b-08 always runs (USD 0.35 from conditional to planned)
setv(R3B08, "conditional", R3B08_COND23, "", "items[R3b-08]")
setv(R3B08, "area", "Logistics: putting files into an app-made project without a push (fallback)", "Logistics: putting "
     "files into an app-made project without a push", "items[R3b-08]")
R3B08_FEAT24 = ("A first one-line coder task in each app-made project, then its given files dropped in (always for "
                "watch-check-c and gen-site; hooks-site when R4-02 uses an app-made project)")
setv(R3B08, "feature", "Fallback: a first coder task writes the given files into each app-made project (watch-check-c, "
     "gen-site, hooks-site)", R3B08_FEAT24, "items[R3b-08]")
R3B08_MONEY24 = ("(USD 0.35 for the three, in the plan's planned total: it always runs for watch-check-c and gen-site, "
                 "and for hooks-site when R4-02 uses an app-made project; check 24)")
R3B08_MONEY_OLD24 = "(USD 0.35 for the three, already in the plan's total; no other check's money changes)"
rep(R3B08, "method", R3B08_MONEY_OLD24, R3B08_MONEY24, "items[R3b-08]")
REV9_OLD24 = ("New R3b-08, a conditional and never-cut fallback for putting files in place: a first coder task writes the "
              "given files into watch-check-c, gen-site and hooks-site. USD 0.35 (0.25-0.6), used only if R0-04(b) finds "
              "no route.")
REV9_24 = ("New R3b-08, a never-cut first run for putting files in place: a one-line coder task in each app-made "
           "project, then its given files are dropped in (watch-check-c and gen-site always, hooks-site when R4-02 uses "
           "an app-made project). USD 0.35 (0.25-0.6), in the planned total.")
setl(rev["changes"], 9, REV9_OLD24, REV9_24, "owner/revise-summary.json changes")
setl(rev_raw["changes"], 9, REV9_OLD24, REV9_24, "owner/revise-summary.raw.json changes")

# ---- T5: R6-19 (gen-site) and R6-W09 (hooks-site) keep app-made projects, seeded after a priced first run
FIRST_RUN24 = 0.12
FOLDER_WHY24 = ("a project made from a folder opens no sandbox (docs/maintainers/sandbox.md:299-300; its brief has no "
                "git read-only line, packages/runtime/src/session/executor.ts:693-696)")


def seed_para24(name_, why_, judged_):
    return ("\n\nSeeding " + name_ + " on Windows (check 24): the project stays app-made, because " + FOLDER_WHY24
            + " and " + why_ + ". As on Linux (R3b-08), its first task is a one-line coder task with Light review, "
            "'Write a one-line README.md for this project.'" + judged_ + "; after it the given files are copied from "
            "C:\\FrTest\\seed\\" + name_ + "\\ (in the launcher pack on route C) into the project's folder, "
            "C:\\FrTest\\home\\data\\projects\\<id>\\workspace, and checked by fingerprint: each file's certutil "
            "-hashfile <file> SHA256 equals the seed's, and the next run's baseline commit holds them byte for byte. "
            "That first run is one extra real-model run, about USD 0.12 (R3b-08's per project), added to this item's "
            "cost.")


W19 = I["R6-19"]
R619_RUN_OLD24 = ("Then CAL-4a once and CAL-4b once (tester in Docker Desktop) on the gen-site project, exactly as R3b-05 "
                  "and R3b-06. If either writes, 2 more runs.")
R619_RUN24 = ("Then, in a new app-made project 'gen-site' on the PC, seeded after its first run (below), CAL-4a once and "
              "CAL-4b once (tester in Docker Desktop), exactly as R3b-05 and R3b-06. If either writes, 2 more runs."
              + seed_para24("gen-site", "CAL-4b's tester runs in Docker Desktop", ""))
rep(W19, "method", R619_RUN_OLD24, R619_RUN24, "items[R6-19]")
R619_UNSURE_OLD24 = ("whether gen-site's files can be seeded on the Windows project route: on Linux an app-made project "
                     "needs one first run before its files are dropped in (R0-04(b), check 23), and the same is expected "
                     "there.")
R619_UNSURE24 = ("whether an app-made project on Windows also has no folder until its first run, as on Linux (R0-04(b)); "
                 "the first run is planned either way (check 24).")
rep(W19, "unsure", R619_UNSURE_OLD24, R619_UNSURE24, "items[R6-19]")
R619_BASIS24 = ("CAL-4a USD 0.20-0.50 and CAL-4b 0.35-0.60 per run; the control about USD 0.35 (three small coder runs); "
                "plus the gen-site project's first run, about USD 0.12 (R3b-08's per project: step P coder 0.059 plus "
                "review 0.065; check 24)")
setv(W19, "cost_basis", "CAL-4a USD 0.20-0.50 and CAL-4b 0.35-0.60 per run; the control about USD 0.35 (three small "
     "coder runs)", R619_BASIS24, "items[R6-19]")
setv(W19, "evidence", "drawers, session Details, the test files, certutil -hashfile data.json SHA256 before and after "
     "each run.", "drawers, session Details, the test files, certutil -hashfile data.json SHA256 before and after each "
     "run; the gen-site first run's drawer and the seeded files' certutil values (check 24).", "items[R6-19]")
W09 = I["R6-W09"]
rep(W09, "method", "Includes CAL-5c (steps 13-15) and one run of each CAL-5a task (hooks-site) on Docker Desktop.",
    "Includes CAL-5c (steps 13-15) and one run of each CAL-5a task on Docker Desktop, in a new app-made project "
    "'hooks-site' on the PC, seeded after its first run (below).", "items[R6-W09]")
W09_TAIL24 = "what it tells the person when that is refused."
rep(W09, "method", W09_TAIL24, W09_TAIL24 + seed_para24("hooks-site", "the CAL-5a tasks run in Docker Desktop",
                                                         " (logistics, not judged for the brief line)"), "items[R6-W09]")
R6W09_BASIS24 = ("0.62-1.62 (about 10 small tasks; step P coder tasks cost CHF 0.02-0.10 a run, "
                 "/tmp/frbench/stepP/findings.md; plus the hooks-site project's first run, about USD 0.12, R3b-08's per "
                 "project: step P coder 0.059 plus review 0.065; check 24)")
setv(W09, "cost_basis", "0.5-1.5 (about 10 small tasks; step P coder tasks cost CHF 0.02-0.10 a run, "
     "/tmp/frbench/stepP/findings.md)", R6W09_BASIS24, "items[R6-W09]")
COST24 = {"R6-19": ((1.15, "0.8-1.5"), (1.27, "0.92-1.62")), "R6-W09": ((1.0, "0.5-1.5"), (1.12, "0.62-1.62"))}
for x_, ((c0_, r0_), (c1_, r1_)) in COST24.items():
    assert c1_ == round(c0_ + FIRST_RUN24, 2), x_
    lo0_, hi0_ = (float(v_) for v_ in r0_.split("-"))
    assert r1_ == "%g-%g" % (round(lo0_ + FIRST_RUN24, 2), round(hi0_ + FIRST_RUN24, 2)), x_
    setv(I[x_], "cost_usd", c0_, c1_, f"items[{x_}]")
    setv(I[x_], "cost_range", r0_, r1_, f"items[{x_}]")
    setv(L[x_], "cost_usd", c0_, c1_, f"owner {x_}")
L619_HOW24 = ("On your Windows PC: a local project whose test rewrites a saved file; a new generator project's small "
              "first task, files checked, one coder and one tester run (Docker Desktop); 2 more if either writes.")
setv(L["R6-19"], "how", "On your Windows PC, first a local project whose test rewrites a saved file; then one coder and "
     "one tester run on the generator project (tester in Docker Desktop); 2 more if either writes.", L619_HOW24,
     "owner R6-19", 35, owner=True)
L6W09_HOW24 = ("On your Windows PC with Docker Desktop, walk the 15 sandbox safety checks; a new project first runs one "
               "small task, then its files are copied in and checked; note each git change tried.")
setv(L["R6-W09"], "how", "On your Windows PC with Docker Desktop, walk the 15 sandbox safety checks, typing each task "
     "into the app; in each sandboxed task note any git change the agent tries and what it says.", L6W09_HOW24,
     "owner R6-W09", 35, owner=True)

# ---- T7: Run 1's summary and R0-04's title and feature: what the stand-in can do
RUN1_OLD24 = ("Check the installed build on Linux (already proven to be the right one), set the app's own spending cap, "
              "rehearse every click on the free stand-in model, and write down every pass mark before a cent is spent.")
REHEARSED24 = ("rehearsed every click the free stand-in model can do (planning, approving and merging are first seen in "
               "the paid runs)")
RUN1_OWNER24 = ("Check the installed build on Linux (already proven to be the right one), set the app's own spending "
                "cap, and write down every pass mark before a cent is spent. I already " + REHEARSED24 + ".")
RUN1_PLAN24 = ("Check the installed build on Linux (already proven to be the right one), set the app's own spending cap, "
               "and write down every pass mark before a cent is spent; R0-04 already " + REHEARSED24 + " (check 24).")
rep(pr["plain"], "R0", RUN1_OLD24, RUN1_OWNER24, "owner plain-runs plain", owner=True)
rep(RUNS["R0"], "plain", RUN1_OLD24, RUN1_PLAN24, "runs[R0]")
L004_TITLE24 = "A free rehearsal of every step the stand-in can do, before spending"
setv(L["R0-04"], "title", "A free rehearsal of every step before any money is spent", L004_TITLE24, "owner R0-04", 12,
     owner=True)
R004_FEAT24 = ("Walk every step the stand-in model can do on the installed app, before any money is spent (plan, approve "
               "and merge are first seen in the paid runs)")
setv(R004, "feature", "Walk every driver on the installed app with the stand-in model before any money is spent",
     R004_FEAT24, "items[R0-04]")

# ---- T8: a Docker problem never moves the Windows run to route C; an absent Docker leaves the Docker items not tried
DOCKER_ITEMS24 = ("R6-W07, R6-W08, R6-W09, R6-W10, R6-W11, R6-W04's task in Docker (its step 1), R6-W15's full-review "
                  "task in Docker Desktop, R6-19's tester run (CAL-4b) and R5c-21's Docker Desktop part")
DOCKER_RULE24 = ("If Docker is absent, the run stays on the chosen route, nothing is installed, and the Docker items are "
                 "recorded as not tried: " + DOCKER_ITEMS24)
A_GO_OLD24 = "If the folder is offline, Docker is not on Linux containers, or attaching fails too: route C."
A_GO24 = ("If the folder is offline, or attaching fails too: route C. If (4)'s docker line does not print linux, the "
          "owner is asked to start Docker Desktop (or switch it back to Linux containers) and (4) is run again; Docker "
          "alone never moves the run to route C. " + DOCKER_RULE24 + " (check 24).")
rep(WOPT["A"], "go_no_go", A_GO_OLD24, A_GO24, "windows.options[A]")
C_GO_OLD24 = ("1-probe.cmd prints done, and probe.log has a docker version line and three numeric exit codes (any value). "
              "W-08 is judged afterwards on its own bar.")
C_GO24 = ("1-probe.cmd prints done and writes probe.log. With Docker Desktop running, probe.log has a docker version line "
          "and three numeric exit codes (any value); W-08 is judged afterwards on its own bar. If probe.log shows Docker "
          "Desktop not running (or on Windows containers), the owner starts it (or switches it back to Linux "
          "containers) and runs 1-probe.cmd again; Docker alone never fails this go or no-go. " + DOCKER_RULE24
          + " (route A's rule; check 24).")
setv(WOPT["C"], "go_no_go", C_GO_OLD24, C_GO24, "windows.options[C]")
REC_OLD24 = ("Fallback: route C (you walk a plain checklist, with double-click launchers that collect the machine "
             "evidence).")
REC24 = ("Fallback: route C (you walk a plain checklist, with double-click launchers that collect the machine evidence), "
         "only if route A's shared folder or attaching fails; Docker alone never moves the run (check 24).")
rep(p["windows"], "recommendation", REC_OLD24, REC24, "windows")
PRA_GO_OLD24 = ("In the first 10 minutes I check what kind of command window your PC gives me, whether a 4-minute command "
                "finishes, whether a program I start keeps running, and that Docker Desktop and the build are ready. If "
                "any of that fails and can't be worked around, we switch to route C.")
PRA_GO24 = ("In the first 10 minutes I check what kind of command window your PC gives me, whether a 4-minute command "
            "finishes, whether a program I start keeps running, and that Docker Desktop and the build are ready. If "
            "Docker Desktop is not running, I ask you to start it (or switch it back to Linux containers) and check "
            "again. If Docker is not on your PC, we stay on this route, nothing is installed, and the Docker checks are "
            "reported as not tried. We switch to route C only if the shared folder or the connection to the app fails.")
setv(pr["windows"]["A"], "go", PRA_GO_OLD24, PRA_GO24, "owner plain-runs windows.A", owner=True)
PRC_GO_OLD24 = "The first launcher finishes and writes its log file. The rest follows the checklist pages."
PRC_GO24 = ("The first launcher finishes and writes its log file. If its log shows Docker Desktop not running, you start "
            "it (or switch it back to Linux containers) and run that launcher again. If Docker is not on your PC, "
            "nothing is installed and the Docker checks are reported as not tried. The rest follows the checklist "
            "pages.")
setv(pr["windows"]["C"], "go", PRC_GO_OLD24, PRC_GO24, "owner plain-runs windows.C", owner=True)
R6_STOP2_OLD24 = "Route A's 10-minute go or no-go test fails: switch to route C."
R6_STOP2_24 = ("Route A's 10-minute go or no-go test fails on the shared folder or on attaching: switch to route C. A "
               "failing docker test (4) never moves the route: the owner is asked to start Docker Desktop (or switch it "
               "back to Linux containers) and (4) is run again; if Docker is absent, nothing is installed and the Docker "
               "items are recorded as not tried (route A's go or no-go; check 24).")
setl(RUNS["R6"]["stops"], 2, R6_STOP2_OLD24, R6_STOP2_24, "runs[R6].stops")
rep(Q["Q1"], "default", "route A is tried first and route C is used if A's 10-minute test fails.", "route A is tried "
    "first and route C is used if A's 10-minute test fails on the shared folder or on attaching (a Docker problem never "
    "moves the run: Docker Desktop is started, or the Docker items are recorded as not tried; check 24).",
    "questions[Q1]")
PQ1_NEW24 = ("I try route A first and switch to route C only if A's 10-minute test fails on the shared folder or the "
             "connection to the app; if Docker is the problem, I ask you to start it, or the Docker checks are reported "
             "as not tried.")
rep(PQ["Q1"], "default", "I try route A first and switch to route C if A's 10-minute test fails.", PQ1_NEW24, "owner Q1",
    owner=True)
W07 = I["R6-W07"]
W07_S4_OLD24 = ("If Docker Desktop is absent or not running at route A's go/no-go, what the go/no-go says applies: its "
                "test (4) must print linux, else route C, whose click 3 starts Docker Desktop; nothing is installed for "
                "this check, and a Docker check that still cannot run is recorded as not tried. No model call.")
W07_S4_24 = ("If Docker Desktop is not running at the go/no-go, the owner is asked to start it (or switch it back to "
             "Linux containers) and the docker test is run again, on either route; Docker alone never moves the run to "
             "route C. If Docker is absent from the PC, the run stays on its route, nothing is installed, and this check "
             "and the other Docker items are recorded as not tried (route A's go/no-go; check 24). No model call.")
rep(W07, "method", W07_S4_OLD24, W07_S4_24, "items[R6-W07]")
SHOWN24 = "each state shown (not missing: Docker is installed on the PC)"
W07_FEAT_OLD24 = ("Settings -> Sandbox (Docker): every state, Download the sandbox, one task with a full review in the "
                  "container, cleanup")
W07_FEAT24 = ("Settings -> Sandbox (Docker): " + SHOWN24 + ", Download the sandbox, one task with a full review in the "
              "container, cleanup")
setv(W07, "feature", W07_FEAT_OLD24, W07_FEAT24, "items[R6-W07]")
setv(WIN["R6-W07"], "title", W07_FEAT_OLD24, W07_FEAT24, "windows.items_by_option[R6-W07]")
rep(W07, "bar", "Each state's words match setup-guide.md:206-226.", "Each state shown (not missing: Docker is installed "
    "on the PC) has the words of setup-guide.md:206-226 (check 24).", "items[R6-W07]")
L07W_TITLE24 = "Sandbox with Docker Desktop: each state shown, the download, one task, cleanup"
setv(L["R6-W07"], "title", "Sandbox with Docker Desktop: every state, the download, one task, cleanup", L07W_TITLE24,
     "owner R6-W07", 12, owner=True)
L07W_PASS24 = ("Each state shown (not 'missing': Docker is on your PC) matches the guide; the download is ready without "
               "a restart; the task shows its sandbox check and ends 'Reviewed and tried'; nothing left behind.")
setv(L["R6-W07"], "pass", "Each state's words match the setup guide; the download reaches ready without a restart; the "
     "task shows the review's sandbox command and result and ends 'Reviewed and tried'; no sandbox leftovers remain.",
     L07W_PASS24, "owner R6-W07", 35, owner=True)
W08_NODOCKER24 = (" If Docker is absent from the PC, nothing is installed for it and this check is recorded as not tried "
                  "(route A's go/no-go; check 24).")
rep(I["R6-W08"], "method", "A failure stops step 4 and is reported before hand-over.", "A failure stops step 4 and is "
    "reported before hand-over." + W08_NODOCKER24, "items[R6-W08]")
NC5_OLD24 = "zero-cost checks that always run: R0-07; once the owner's PC is connected: R6-W08"
setl(t["never_cut"], 5, NC5_OLD24, NC5_OLD24 + " (if Docker is absent on the PC, nothing is installed and R6-W08 is "
     "recorded as not tried, with the other Docker items; check 24)", "totals.never_cut")
KL_OLD24 = list(t["known_limits"])
assert len(KL_OLD24) == 4
KL_DOCKER24 = ("Docker on the owner's PC (check 24): nothing is installed for step 4. If Docker Desktop is absent there, "
               "the Windows run stays on its route and the Docker items are recorded as not tried: " + DOCKER_ITEMS24
               + "; R6-W08 among them is never cut, so the hand-over then says that U-114's .GIT/GIT~1 protection was "
               "not seen on the PC.")
setv(t, "known_limits", KL_OLD24, KL_OLD24 + [KL_DOCKER24], "totals")
page_rep("T8 win_nc_line", "               'profile.')\n",
         "               'profile. If Docker Desktop is not on your PC, nothing is installed for it: the never-cut check '\n"
         "               f'\"{fb_title(\"R6-W08\")}\" and the other Docker checks are reported as not tried.')\n")

# ---- T9: the nits
rep(I["R5c-23"], "method", "(check 23: the Agent SDK writes the first three on this route, "
    "packages/runtime/src/agent/sdk.ts:629-636),", "(check 23; check 24: the Agent SDK writes /home/frp/.claude, "
    "/home/frp/.claude.json and /tmp/claude-30033 on this route: packages/runtime/src/agent/sdk.ts:630-638 builds the "
    "run's environment and :1683-1686 keep HOME and the other home variables),", "items[R5c-23]")
R117_BAR24 = ("Stop now ends the run within 3 s, measured from the daemon's stop log line to the end of the run, and "
              "nothing more is spent; the time from the press to that log line keeps its own rule (more than 5 s is a "
              "finding; check 24).")
rep(I["R1-17"], "bar", "Stop now ends the run within 3 s and nothing more is spent.", R117_BAR24, "items[R1-17]")
L16B_PASS24 = ("Linux's pause words, no Continue; any second Start runs nothing, with the 80% words; nothing spent from "
               "the judged pause (if the check was started again, the new task's) to the raise; raise confirmed; Done.")
setv(L["R6-W16b"], "pass", W16B_PASS22, L16B_PASS24, "owner R6-W16b", 35, owner=True)
L003_HOW24 = ("Part done: the scripts are set up on Linux; the paid-run screenshots are still to come. The scripts press "
              "the app's buttons in a browser copy and, at each milestone, in the real window.")
L011_HOW24 = ("Part done: one folder for each check's screenshots, app records and spending lines is set up on Linux, and "
              "the first scan for secrets ran; the daily backups are still to come.")
setv(L["R0-03"], "how", "Done: the scripts are set up on Linux. They press the app's buttons in a browser copy of the "
     "screens and, at each milestone, screenshot and press the same buttons in the real window.", L003_HOW24,
     "owner R0-03", 35, owner=True)
setv(L["R0-11"], "how", "Done: one folder for each check's screenshots, app records and spending lines is set up on "
     "Linux; each day ends with a scan for secrets, then a backup elsewhere.", L011_HOW24, "owner R0-11", 35, owner=True)
READY_OLD24 = "; Settings -> Sandbox (Docker) reads Ready."
L017_PASS_OLD24 = ("The automatic checks and the app build succeed on that exact version; every test suite passes; the "
                   "installed app is proven to be that exact build" + READY_OLD24)
setv(L["R0-17"], "pass", L017_PASS_OLD24, L017_PASS_OLD24[:-len(READY_OLD24)] + ".", "owner R0-17", 35, owner=True)
rep(I["R0-17"], "bar", "n/a: installed before any run on fr-4" + READY_OLD24, "n/a: installed before any run on fr-4 "
    "(R0-07 reads the Sandbox card; check 24).", "items[R0-17]")
L004_HOW24 = ("Done: every step the stand-in can do passed. In the first pass a sign-in placeholder was saved and Start "
              "was refused at no cost; that is recorded as a fault and its files were removed.")
L004_PASS24 = ("Every step the stand-in can do finished; planning, approving and merging are first seen in the paid runs. "
               "The app's logs name the stand-in; pass two saved no key or sign-in; no real money spent.")
setv(L["R0-04"], "how", L004_HOW23, L004_HOW24, "owner R0-04", 35, owner=True)
setv(L["R0-04"], "pass", L004_PASS23, L004_PASS24, "owner R0-04", 35, owner=True)

# ---- no word of this round's old texts left live
LIVE24 = json.dumps({k: v for k, v in p.items() if k not in ("verification", "changes_after_review")},
                    ensure_ascii=False)
OWN24 = json.dumps([cov, own, pq, pr, pf, rev], ensure_ascii=False)
assert not re.search(r"claude\.json\.before(?!-step4)", LIVE24 + json.dumps([own, pq, pr], ensure_ascii=False))
for gone_ in ("C:\\\\FrTest\\\\backup\\\\claude.json", "R6-W20 records them first",
              "R6-W20 records them before this check", "removes only what the check added",
              "removes only what this check added", "sdk.ts:629-636", ":1679-1686", "seeding fallback",
              "Docker is not on Linux containers, or attaching fails too", "used only if R0-04(b)",
              "can be seeded on the Windows project route", "Fallback: a first coder task"):
    assert gone_ not in LIVE24, gone_
for gone_ in ("remove only what the check added", "Each has an undo at the end, and you can refuse",
              "can't be worked around", "a conditional and never-cut fallback", "rehearse every click on the free",
              "every state, the download", "Settings -> Sandbox (Docker) reads Ready"):
    assert gone_ not in OWN24, gone_
assert "each has an undo.</p>" not in page_src and page_src.count(EXCEPT24) == 1
