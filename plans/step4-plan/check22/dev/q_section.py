# =====================================================================================================================
# check 22: Q1-Q8 (real helpers: every old text is asserted before it is replaced)
# =====================================================================================================================
FRP_MD5_22 = "e2f78c2ce891c60a698439349a7c7c43"
FRP_CMD22 = "`ls -laR /home/frp/fr-p | grep -v ' \\.\\.$' | md5sum`"
FRP_LOG22 = "/tmp/frbench/step4/logs/frp-md5-check.txt"
FREE2_22 = "second free pass running; result in a later round"
ONE_RULE_PC22 = "the one rule for a raise of the cap that cannot be confirmed (the last paragraph, check 22)"
SETUP_BEFORE22 = {x_: RUNS[x_]["setup"] for x_ in ("R1", "R2", "R3b", "R4", "R5c")}
R6_STOPS_BEFORE22 = list(RUNS["R6"]["stops"])

# ---- Q1: R3a's start check runs once; later calls allow only the ledger's own change
LATER22 = (
    "before each later R3a call, `git -C /home/user/Forerunner status --porcelain` may print only "
    "' M tests/live/spend.json' (the committed spend ledger: the cap check reads it before every live call and every "
    "call appends to it, tests/live/src/ledger.ts:4-8) and HEAD may be " + WORK20_SHORT + " or a fix commit recorded "
    "under R3a's stop rule (runs[R3a].stops[0]); anything else stops R3a before that call and the owner is told")
R3A01_START22 = (
    "Start condition (check 22): R3a's start check runs once, before R3a-01's first call (R3a-01, R3a-02, R3a-03 and "
    "R3a-06 all run with cd /home/user/Forerunner): `git -C /home/user/Forerunner rev-parse HEAD` must print " + WORK20
    + " and `git -C /home/user/Forerunner status --porcelain` must print nothing; else R3a stops before any call and "
    "the owner is told. Then, " + LATER22 + ". Already met: " + MAIN_FACT21 + " (R0-10's status).\n\n")
rep(I["R3a-01"], "method", R3A01_START21, R3A01_START22, "items[R3a-01]")
assert I["R3a-01"]["method"].startswith(R3A01_START22)
R3A_SETUP_OLD22 = "(R0-10's status; before any call, R3a-01's start check: " + HEAD_CHECK21 + ", else R3a stops before any call)"
R3A_SETUP_NEW22 = ("(R0-10's status; R3a-01's start check, run once before R3a-01's first call: " + HEAD_CHECK21
                   + ", else R3a stops before any call; " + LATER22 + ")")
rep(RUNS["R3a"], "setup", R3A_SETUP_OLD22, R3A_SETUP_NEW22, "runs[R3a]")

# ---- Q2: both R2-05 restarts use R6-W16b's steps (a raise to the spend plus CHF 0.40, a new task)
CANCEL_WAKE22 = (
    "the cancelled task's card cannot wake on the raise: a cancel withdraws the task's open cards "
    "(packages/commands/src/commands/task.ts:807-808: 'WAITS_ON_CARDS.includes(from) || to === \"cancelled\" ? await "
    "withdrawCards(ctx, task.id)'), and the wake reads only open cards and skips a task that does not wait on a person "
    "(packages/runtime/src/session/budget-card.ts:636-645, wakeBudgetWaitsDetailed; :651, 'if (task?.status !== "
    "\"needs_human\") continue;')")
R205_RESTART22 = (
    "start again this way (check 22: R6-W16b's steps; the task-budget form above starts again the same way): (1) if "
    "the session still runs, press Stop now (the run indicator's Stop -> 'Stop now', apps/ui/src/shell/"
    "RunIndicator.tsx:38-42, packages/runtime/src/daemon/server.ts:3125-3150); (2) cancel that task (Tasks tab -> "
    "Cancel -> 'Cancel task', server.ts:1942-1982); (3) read the month's spend on Costs and set 'Monthly spending cap' "
    "to that spend plus CHF 0.40: a raise, which asks 'Confirm on this device' (packages/commands/src/commands/"
    "budget.ts:277-284; apps/ui/src/components/ChangeCardDialog.tsx:123); (4) make a new task with the same text and "
    "a task budget of CHF 1.00 ('New task' -> 'Add task': no model call, POST /projects/:id/tasks, "
    "server.ts:1794-1822); the cancelled one stays cancelled, and " + CANCEL_WAKE22 + "; (5) wait at least 65 s after "
    "the raise (the caps' 60 s cache, packages/runtime/src/daemon/compose.ts:1895-1902), then press Start session "
    "with the 'Session budget (CHF)' field emptied again. None of this makes a model call. If the raise cannot be "
    "confirmed, the one rule for a raise of the cap that cannot be confirmed applies (route (i): R2-05 fails; on "
    "fr-4: the stop-and-ask; see above). After a restart, the new task's run is the one judged.")
R205 = I["R2-05"]
rep(R205, "method", "cancel the run, wait 65 s and start again; count that as a note on the 60 s cache, not as a "
    "failed stop.", "start again as the restart in the source steps below says (check 22: R6-W16b's steps, with the "
    "raise to the spend plus CHF 0.40); count that as a note on the 60 s cache, not as a failed stop.", "items[R2-05]")
rep(R205, "method", "or 'less than its first step may cost (CHF F), so it pauses before that step.', cancel and start "
    "again with spend plus CHF 0.40.", "or 'less than its first step may cost (CHF F), so it pauses before that "
    "step.', " + R205_RESTART22, "items[R2-05]")
R205_RULE22 = (" This is the one rule for any raise of the cap in R2-05 that cannot be confirmed, the restart's raise "
               "to the spend plus CHF 0.40 included (check 22): on its own fresh profile it fails R2-05; on fr-4 the "
               "stop-and-ask below applies.")
rep(R205, "method", "without a stop-and-ask (R2-06 says so).", "without a stop-and-ask (R2-06 says so)." + R205_RULE22,
    "items[R2-05]")
JUDGED22 = "after the pause of the run that is judged (after a restart, the new task's pause)"
rep(R205, "bar", "0 ledger rows after the pause;", "0 ledger rows " + JUDGED22 + ";", "items[R2-05]")
repl(FB["trigger"], 0, "the cap raise back to CHF 40 at its end cannot be confirmed",
    "the cap raise back to CHF 40 at its end, or a restart's raise to the spend plus CHF 0.40 (check 22), cannot be "
    "confirmed", "totals.fallback_if_asked.trigger")
repl(RUNS["R2"]["stops"], 2, "(R2-05's raise back to CHF 40 on fr-4, on route (ii) only,",
     "(R2-05's raise back to CHF 40 on fr-4, or its restart's raise to the spend plus CHF 0.40 there (check 22), on "
     "route (ii) only,", "runs[R2].stops")

# ---- Q3 and Q4: R6-W16b restarts after either pause line; one rule for an unconfirmed raise on the PC
rep(W16B, "method", "If the first line says 'too little to wrap up', start again this way (check 21):",
    "If the first line says 'too little to wrap up' or 'less than its first step may cost', start again this way "
    "(check 21; check 22: after either line):", "items[R6-W16b]")
rep(W16B, "method", "Setting CHF 0.40 is a raise and asks 'Confirm on this device' (packages/commands/src/commands/"
    "budget.ts:277-284; apps/ui/src/components/ChangeCardDialog.tsx:123). If it cannot be confirmed, stop and ask, as "
    "for the raise to CHF 12; that variant counts as not run, not failed.", "Setting the spend plus CHF 0.40 is a raise "
    "and asks 'Confirm on this device' (packages/commands/src/commands/budget.ts:277-284; apps/ui/src/components/"
    "ChangeCardDialog.tsx:123). If it cannot be confirmed, " + ONE_RULE_PC22 + " applies.", "items[R6-W16b]")
rep(W16B, "method", "budget (CHF)' field emptied again. None of this makes a model call. Read every sentence",
    "budget (CHF)' field emptied again. None of this makes a model call; " + CANCEL_WAKE22 + ". After a restart, the "
    "new task's run is the one judged. Read every sentence", "items[R6-W16b]")
rep(W16B, "method", "budget-card.ts:640-662; roomFor, packages/runtime/src/daemon/compose.ts:5581-5586). Then read Costs "
    "again. If the spend is not at or past 80% of the cap and below it, or the raise could not be confirmed, or S is "
    "below CHF 0.04, do not press Start:", "budget-card.ts:640-662; roomFor, packages/runtime/src/daemon/compose.ts:"
    "5581-5586). If such a raise cannot be confirmed, " + ONE_RULE_PC22 + " applies, and the second Start is not "
    "pressed. Then read Costs again. If the spend is not at or past 80% of the cap and below it, or S is below CHF "
    "0.04, do not press Start:", "items[R6-W16b]")
W16B_RESET_OLD22 = (
    "Then read Costs again. If the spend is not at or past 80% of the cap and below it, or the raise could not be "
    "confirmed, or S is below CHF 0.04, do not press Start:")
assert W16B_EXTRA20.count(W16B_RESET_OLD22) == 1
W16B_EXTRA22 = W16B_EXTRA20.replace(W16B_RESET_OLD22, "If such a raise cannot be confirmed, " + ONE_RULE_PC22 + " applies, "
                                    "and the second Start is not pressed. Then read Costs again. If the spend is not at "
                                    "or past 80% of the cap and below it, or S is below CHF 0.04, do not press Start:", 1)
assert W16B["method"].count(W16B_EXTRA22) == 1
W16B_RULE22 = (
    "One rule for a raise of the cap that cannot be confirmed with 'Confirm on this device' on the PC (check 22), "
    "whichever raise it is (the restart's raise to the spend plus CHF 0.40, the reset's raise, or the raise to CHF 12, "
    "check 17): that is a failed check (Variant C, a finding); Variant A counts as not run if its words were not yet "
    "seen; and the stop-and-ask applies (on the PC it does what totals.fallback_if_asked does on Linux; "
    "runs[R6].stops[4]):")
rep(W16B, "method", "If the raise to CHF 12 cannot be confirmed on the PC (check 17): that is a failed check (Variant "
    "C), and the stop-and-ask applies:", W16B_RULE22, "items[R6-W16b]")
rep(W16B, "bar", "0 ledger rows after the pause and before the raise to CHF 12, in every branch of the cap's reset;",
    "0 ledger rows " + JUDGED22 + " and before the raise to CHF 12, in every branch of the cap's reset;",
    "items[R6-W16b]")
rep(W16B, "bar", "(a spend below CHF 0.04 among the cases), or the cap's raise could not be confirmed, the second "
    "Start is not pressed", "(a spend below CHF 0.04 among the cases), the second Start is not pressed",
    "items[R6-W16b]")
NO_80_W16B22 = NO_80_W16B20.replace("(a spend below CHF 0.04 among the cases), or the cap's raise could not be "
                                    "confirmed, the second Start is not pressed", "(a spend below CHF 0.04 among the "
                                    "cases), the second Start is not pressed", 1)
assert NO_80_W16B22 != NO_80_W16B20 and NO_80_W16B22 in W16B["bar"]
W16B_BAR_RULE22 = (
    "If any raise of the cap in this check cannot be confirmed on the PC (the restart's raise to the spend plus CHF "
    "0.40, the reset's raise or the raise to CHF 12), this check fails (Variant C, a finding), Variant A counts as not "
    "run if its words were not yet seen, the second Start is not pressed, and the method's stop-and-ask applies "
    "(check 22: one rule).")
rep(W16B, "bar", "If the raise to CHF 12 cannot be confirmed on the PC, this check fails and the method's stop-and-ask "
    "applies." + W16B_BAR_ADD21, W16B_BAR_RULE22, "items[R6-W16b]")
repl(RUNS["R6"]["stops"], 4, "R6-W16b's raise to CHF 12 cannot be confirmed on the PC: a failed check;",
     "R6-W16b's raise to CHF 12 (or, by the same rule, its restart's or its reset's raise; check 22) cannot be "
     "confirmed on the PC: a failed check;", "runs[R6].stops")
repl(p["windows"]["facts"], 7, "If R6-W16b's raise to CHF 12 cannot be confirmed on the PC,",
     "If R6-W16b's raise to CHF 12 (or, by the same rule, its restart's or its reset's raise; check 22) cannot be "
     "confirmed on the PC,", "windows.facts")
W16B_HOW22 = ("First paid Windows check: new project, cap CHF 0.30, two tasks; after the pause, maybe reset the cap; "
              "Start again only at 80–99%; raise to CHF 12. Any unconfirmed raise: I stop and ask.")
assert len(W16B_HOW22.split()) == 34
W16B_PASS22 = ("Pause words as on Linux, no Continue; any second Start runs nothing, with the 80% words; nothing spent "
               "from the judged pause (after a restart, the new task's) to the raise; raise confirmed; Done.")
setv(L["R6-W16b"], "how", W16B_HOW20, W16B_HOW22, "owner R6-W16b", 35, owner=True)
setv(L["R6-W16b"], "pass", W16B_PASS20, W16B_PASS22, "owner R6-W16b", 35, owner=True)
PAGE_RULE_OLD22 = ('"CHF 12 at the start instead. If that raise cannot be confirmed on your PC, I stop and ask you. With "\n'
                   '             "a yes, you type')
PAGE_RULE_ADD22 = ("If this check has to be started again, the cap is raised a little first; if that raise cannot be "
                   "confirmed either, I also stop and ask you, and the same goes for any other raise of the cap during "
                   "this check.")
PAGE_RULE_NEW22 = ('"CHF 12 at the start instead. If that raise cannot be confirmed on your PC, I stop and ask you. "\n'
                   '             "' + PAGE_RULE_ADD22 + ' With "\n'
                   '             "a yes, you type')
page_rep("Q4 one rule", PAGE_RULE_OLD22, PAGE_RULE_NEW22)

# ---- Q5 and Q6: R0-09's done parts, no fr doctor in its bar, the update check on the owner's PC
R009 = I["R0-09"]
R009_STATUS22 = (
    "Status (check 22): parts (1) and (3) done on 21 Dec, free and with no model call. (1) The AppImage of the step 4 "
    "build, run extracted with --appimage-extract as frp (FUSE cannot be used here: /dev/fuse is root-only and there is "
    "no libfuse.so.2), started on a second empty profile to the setup assistant (logs/r009-appimage-evidence.txt; "
    "shots/appimage/r01-setup-welcome.png). (3) On the no-key profile /home/frp/fr-4-nokey, after 'Set up later', "
    "'add a task: x' in chat answered that no model key or subscription is set up yet and where to add one (Settings → "
    "Accounts and keys → Open the setup assistant), with the ledger at 0 before and after "
    "(logs/r009-nokey-20261221T100935Z.log); a finding: the typed 'add a task: x' added nothing, and the answer does "
    "not say why (no project yet). fr doctor is no longer part of R0-09 (as for R0-01, check 21): the AppImage's "
    "bundled CLI showed the .deb's notes (no fr command shipped, '!! pnpm not found', '!! config run fr setup', 'ok "
    "container engine docker (daemon not reachable)' while Docker is not running, a second vault config/vault.json and "
    "vault.key, and exit code 1, the 10:34 UTC correction), all findings for the fix phase (/tmp/frbench/step4/"
    "findings.md; logs/r009-appimage-fr-doctor.txt). (2) The update check is not tried on Linux: step P's older "
    "version is no longer installed (the 037648c9 .deb went in over it at 07:07 UTC), and reinstalling it would undo "
    "R0-01's proof that the installed files are that build; R6-W13 carries it on the owner's PC, if the PC has an "
    "older version. Left: parts (4) to (7).\n\n")
setv(R009, "method", R009["method"], R009_STATUS22 + R009["method"], "items[R0-09]")
rep(R009, "method", "(1) AppImage on a second empty profile (with --appimage-extract-and-run if FUSE is missing), fr "
    "doctor (S4-02).", "(1) Done (see the status): the AppImage on a second empty profile, run extracted because FUSE "
    "is missing here (S4-02).", "items[R0-09]")
rep(R009, "method", "(2) Draft: before the purge in R0-01, make a project on a scratch profile with "
    "FORERUNNER_DAEMON_PROVIDER=fake on step P's installed version, install the new .deb over it, check the project, "
    "its costs and settings are kept, then purge (S4-75 on Linux).", "(2) Not tried on Linux (check 22; see the "
    "status): step P's older version is no longer installed, and reinstalling it would undo R0-01's proof; R6-W13 "
    "carries the update check on the owner's PC, if it has an older version (S4-75).", "items[R0-09]")
rep(R009, "method", "(3) A no-key profile /home/frp/fr-4-nokey:", "(3) Done (see the status): a no-key profile "
    "/home/frp/fr-4-nokey:", "items[R0-09]")
rep(R009, "bar", "AppImage starts to the setup assistant; fr doctor no failed item. The update keeps project, key and "
    "costs (draft). 'add a task: x' with no key gives one sentence that says a key is needed and where.",
    "AppImage starts to the setup assistant (done on 21 Dec: met). The update check is not tried on Linux (check 22): "
    "R6-W13 carries it on the owner's PC. 'add a task: x' with no key gives one sentence that says a key is needed and "
    "where (done on 21 Dec: met; that it added nothing without saying why is a finding).", "items[R0-09]")
rep(R009, "unsure", "Whether FUSE works in the container; whether step P's old version is still installable for the "
    "update check (if not, the Linux update check is recorded as not tried and Windows W-13 carries it).",
    "FUSE cannot be used here (the AppImage ran extracted). Step P's old version is gone, so the Linux update check is "
    "not tried and R6-W13 carries it (check 22).", "items[R0-09]")
setv(R009, "evidence", "shots/r0-*.png, logs/appimage-*.log, api/projects-*.json.", "shots/r0-*.png, shots/appimage/, "
     "shots/nokey/, logs/r009-appimage-*.txt and logs/r009-nokey-*.log (parts (1) and (3)), api/projects-*.json.",
     "items[R0-09]")
rep(I["R6-W13"], "unsure", "otherwise that step is skipped and recorded as not tried.", "otherwise that step is "
    "skipped and recorded as not tried. It also carries R0-09's update check, not tried on Linux (check 22): if the PC "
    "has no older version installed, installing over an older one is not tried either and is recorded so.",
    "items[R6-W13]")
L009_TITLE22 = "Free checks: AppImage, no-key chat, joining projects, renaming, extensions, Find skills"
L009_HOW22 = ("On Linux: AppImage start and no-key chat (both done); join two projects; rename the agent; add catalog "
              "extensions, Confirm one, Cancel one; Find skills without the test token. Updating is checked on your PC.")
L009_PASS22 = ("AppImage reaches setup; with no key, chat says where to add one (both met); joined project keeps both "
               "lists; new name in header; permissions shown, Confirm enables, Cancel adds nothing; Find skills "
               "fetches nothing.")
setv(L["R0-09"], "title", "Free checks: AppImage, update, no-key chat, joining projects, renaming, extensions, Find "
     "skills", L009_TITLE22, "owner R0-09", 12, owner=True)
setv(L["R0-09"], "how", "On Linux: start the AppImage; update an old version; chat with no key; join two projects; "
     "rename the agent; add catalog extensions, Confirm one, Cancel one; Find skills on a profile without the test "
     "token.", L009_HOW22, "owner R0-09", 35, owner=True)
setv(L["R0-09"], "pass", "AppImage reaches setup; update keeps projects; no key: chat says where to add one; joined "
     "project keeps both lists; new name in header; permissions shown, Confirm enables, Cancel adds nothing; Find "
     "skills opens, nothing fetched.", L009_PASS22, "owner R0-09", 35, owner=True)
APPIMAGE_ROW = "Start the Linux AppImage instead of the package"
UPDATE_ROW = "Check for updates; installing over an older version keeps your projects"
APPIMAGE_HOW22 = ("Done: the AppImage started on a second empty profile and reached the setup assistant, with no model "
                  "money spent.")
UPDATE_HOW22 = ("On your PC, if it has an older version, install the new build over it; projects, keys and costs must "
                "stay; Updates must tell the truth. Not tried on Linux.")
setv(row(APPIMAGE_ROW), "how", "Start the AppImage on a second empty profile, reach the setup assistant and run the "
     "health check, with no model money spent.", APPIMAGE_HOW22, "owner coverage.rows[appimage]", 30, owner=True)
setv(row(UPDATE_ROW), "items", ["R0-09", "R6-W13"], ["R6-W13"], "owner coverage.rows[update]")
setv(row(UPDATE_ROW), "platforms", "Linux and Windows", "Windows", "owner coverage.rows[update]")
setv(row(UPDATE_ROW), "how", "Install the new build over the older one on Linux and on your PC; projects, keys and "
     "costs must stay, and Updates must tell the truth.", UPDATE_HOW22, "owner coverage.rows[update]", 30, owner=True)

# ---- Q7: R0-04's rehearsal to the stand-in's real limits
R004 = I["R0-04"]
R004_STATUS22 = (
    "Status (check 22): a first free pass was done on 21 Dec, 09:30-10:27 UTC, on throwaway profiles with the stand-in "
    "model and no paid call (/tmp/frbench/step4/findings.md, its R0-04 lines; logs/rehearsal-*.log; shots/rehearsal/; "
    "the drivers r-01 to r-16 in /tmp/frbench/step4/drive). Walk 3, on /home/frp/fr-4-rehearsal "
    "(logs/rehearsal-20261221T100027Z.log), passed steps 1 start, 2 setup, 3 Done words, 4 the monthly cap lowered to "
    "CHF 40 in chat, 5 the Sandbox card, 6 project, 9 project and session budgets, 12 skills, 13 costs, 15 Cancel task "
    "and 16 Quit. Not reachable on the stand-in: 7 plan and 8 approve (the stand-in echoes, so the intake fails: "
    "'Planning failed: Claude's plan could not be read'), and 14 merge (no task reaches review on a local-folder "
    "project). Steps 10 session and 11 stop were not run there, because a credential was saved: with any credential "
    "saved, even the setup assistant's subscription placeholder, the app never uses the stand-in beside it "
    "(packages/runtime/src/wiring/billing-pick.ts:635-658, 'a fake source is a stand-in for an install without "
    "credentials; never used beside a real source') and runs a subscription through the Agent SDK (:778), so walk 1's "
    "Start sent the placeholder to Anthropic (refused, 0 tokens, 0 cost), and the SDK wrote /home/frp/.claude, "
    "/home/frp/.claude.json and /tmp/claude-30033, removed at 10:26 UTC. Every stand-in call is priced into the ledger "
    "(walk 3: 6 rows, fake-sonnet and fake-haiku, USD 0.0014; logs/ledger-rehearsal3-final.txt). Findings for the fix "
    "phase, by name: 'Preview and apply' (Budget per session) stays busy for 31.5 s; the Costs screens name stand-in "
    "calls 'Your Claude subscription'; 'Waiting for Claude… Cancel' stays until a reload; the Start dialog fills CHF "
    "3.00 against a CHF 0.50 project budget and shows no project figure; with no key, 'add a task' adds nothing and "
    "does not say why (R0-09). Steps 10 and 11 on a profile with no credential saved, part (b)'s seeding, the 'Not "
    "now' path and a scripted stand-in for plan, review and merge: " + FREE2_22 + ".\n\n")
setv(R004, "method", R004["method"], R004_STATUS22 + R004["method"], "items[R0-04]")
R004_NOCRED22 = (
    " Every walk that presses Start runs on a profile with no credential saved, never even the setup assistant's "
    "subscription placeholder (check 22): before Start, GET /setup shows github, anthropicApiKey and subscription all "
    "false (packages/runtime/src/setup/routes.ts:138-144, :245); if /home/frp/.claude or /home/frp/.claude.json "
    "appears during a walk, stop the walk, remove only what it made, and record it.")
rep(R004, "method", "FORERUNNER_DAEMON_PROVIDER=fake in the env -i allowlist.", "FORERUNNER_DAEMON_PROVIDER=fake in the "
    "env -i allowlist." + R004_NOCRED22, "items[R0-04]")
R004_BAR22 = (
    "logs/rehearsal-*.log shows every driver finished, or ended at a step the stand-in cannot do, written down as such; "
    "steps 7 (plan), 8 (approve) and 14 (merge) are first seen in the paid runs, unless the second free pass finds a "
    "scripted stand-in (" + FREE2_22 + "). Every walk that pressed Start ran on a profile with no credential saved "
    "(GET /setup before Start), and no /home/frp/.claude or /home/frp/.claude.json appeared. The profile's "
    "desktop-shell.log or daemon-shell.log contains the line 'the daemon runs on the stand-in model \"fake\"'. The "
    "rehearsal ledger has no row with a real model name (the stand-in's fake-* rows are priced and expected).")
setv(R004, "bar", "logs/rehearsal-*.log shows every driver finished, or ended at a step the stand-in cannot do, written "
     "down as such. The app log contains the line 'the daemon runs on the stand-in model \"fake\"'. The rehearsal "
     "ledger is 0.", R004_BAR22, "items[R0-04]")
setv(R004, "unsure", "How far the fake provider gets: whether setup demands a working key, and whether plans and tasks "
     "give usable answers. The rehearsal finds this out. Only 'fake' works on an install; 'bench' needs the "
     "repository's testenv/. Part (b) may find no way to put files into an app-made project without a push; then "
     "R3b-08 is used.", "How far the stand-in gets beyond walk 3 (steps 10 and 11 with no credential saved, part (b)'s "
     "seeding, a scripted stand-in for plan, review and merge): " + FREE2_22 + ". Only 'fake' works on an install; "
     "'bench' needs the repository's testenv/. Part (b) may find no way to put files into an app-made project without "
     "a push; then R3b-08 is used.", "items[R0-04]")
setv(R004, "evidence", "logs/rehearsal-*.log, shots/rehearsal/, logs/app-rehearsal.log.", "logs/rehearsal-*.log, "
     "shots/rehearsal/, the profile's desktop-shell.log and daemon-shell.log (copied as logs/app-rehearsal-*.log), "
     "logs/ledger-rehearsal*-final.txt, the GET /setup answer before each Start, findings.md (its R0-04 lines).",
     "items[R0-04]")
L004_HOW22 = ("On Linux, walk every step with the free stand-in model in a throwaway profile with no key or sign-in "
              "saved; also try adding project files and skills. First pass done; a second is under way.")
L004_PASS22 = ("Every step finished, or stopped where the stand-in cannot go and was noted (planning, approving "
               "and merging may first be seen in the paid runs). The app's logs name the stand-in; no real money "
               "spent.")
setv(L["R0-04"], "how", "On Linux, walk every step on the installed app with the free stand-in model, in a throwaway "
     "profile, fixing the test scripts until it runs unaided. Also try adding project files and skills.", L004_HOW22,
     "owner R0-04", 35, owner=True)
setv(L["R0-04"], "pass", "Every step finished, or stopped at a point the stand-in cannot do and was written down as "
     "such. The app log says it runs on the stand-in model. Nothing is spent.", L004_PASS22, "owner R0-04", 35,
     owner=True)

# ---- Q7: R0-07's 'missing' state cannot be shown here
R007 = I["R0-07"]
rep(R007, "method", "Settings -> 'Sandbox (Docker)' with no engine (missing).", "Settings -> 'Sandbox (Docker)' with no "
    "engine running (here the card reads 'Docker is installed but not running.', because the docker CLI is installed: "
    "the 'missing' state cannot be shown on this machine; check 22).", "items[R0-07]")
R007_MISSING22 = (" 'Missing' is read on the owner's PC instead, in R6-W07, if Docker is absent there; else it is "
                  "recorded as not tested, with the reason (both machines have Docker), at no cost.")
setv(R007, "method", R007["method"], R007["method"] + R007_MISSING22, "items[R0-07]")
rep(R007, "bar", "Each card state matches docs/setup-guide.md:206-226.", "Each card state shown matches "
    "docs/setup-guide.md:206-226 (stopped, running and ready here; 'missing' on the owner's PC only if Docker is absent "
    "there, else recorded as not tested: check 22).", "items[R0-07]")
rep(R007, "evidence", "shots/sandbox-{missing,stopped,running,ready}.png,", "shots/sandbox-{stopped,running,ready}.png "
    "('missing': R6-W07 on the PC, or recorded as not tested),", "items[R0-07]")
rep(I["R6-W07"], "method", "Source steps (map-windows.json W-07): (1)", "For R0-07 (check 22): if Docker is absent on "
    "the PC, first read the card's 'missing' step and screenshot it, before Docker Desktop is set up; if Docker is "
    "installed, record 'missing not tested: Docker is installed on both machines'. No model call.\n\nSource steps "
    "(map-windows.json W-07): (1)", "items[R6-W07]")
L007_HOW22 = ("On Linux, finish setup and read the Done step; open Settings -> 'Sandbox (Docker)' with Docker stopped and "
              "running ('missing' only on your PC, if Docker is absent there); download the sandbox; Check again.")
setv(L["R0-07"], "how", "On Linux, finish setup and read the Done step; then open Settings -> 'Sandbox (Docker)' with "
     "Docker missing, stopped and running; press 'Download the sandbox (<size>)', watch it reach ready, press Check "
     "again.", L007_HOW22, "owner R0-07", 35, owner=True)
SANDBOX_ROW = "Download the sandbox; Settings, Sandbox (Docker) shows each state"
SANDBOX_HOW22 = ("Walk the sandbox card through stopped, running and ready on Linux and your PC, download included, "
                 "against the guide; 'missing' only on your PC, if Docker is absent.")
setv(row(SANDBOX_ROW), "how", "Walk the sandbox card through missing, stopped, running and ready on Linux and your PC, "
     "download included, and compare its words with the guide.", SANDBOX_HOW22, "owner coverage.rows[sandbox]", 30,
     owner=True)

# ---- Q7: R0-13 done
R013 = I["R0-13"]
R013_STATUS22 = (
    "Status (check 22): done on 21 Dec, 10:05-10:06 UTC, free and with no model call, on the throwaway home "
    "/home/frp/fr-4-vault (deleted afterwards): its config/config.json was {\"version\":1,\"profile\":\"step4\"} before "
    "the first start (written at 10:05:29 UTC); the setup assistant showed and setup was finished; the daemon logged "
    "'vault created' for config/vault.step4.json at 10:05:33 UTC; after setup and the Finish restart the only vault "
    "files were config/vault.step4.json and config/vault.step4.key, and config.json still named step4 "
    "(/tmp/frbench/step4/logs/r013-vault-evidence.txt, file names only; shots/vault/). So R6-W01 keeps the Windows "
    "Credential Manager route; the file fallback in the bar is not needed.\n\n")
setv(R013, "method", R013["method"], R013_STATUS22 + R013["method"], "items[R0-13]")
setv(R013, "bar", R013["bar"], "Done on 21 Dec (check 22): all three parts met (the status). " + R013["bar"],
     "items[R0-13]")
setv(R013, "evidence", "logs/r0-13-*.log, the config.json before and after (no key value), the vault file names.",
     "logs/r013-vault-evidence.txt (done on 21 Dec: the config.json before and after, no key value, and the vault file "
     "names), shots/vault/.", "items[R0-13]")
setv(R013, "unsure", "Built from code reading; this item is the check.", "Built from code reading; done on 21 Dec, all "
     "three parts met. On Windows the entries' names are R6-W02's check.", "items[R0-13]")
setv(R013, "status", "draft", "firm", "items[R0-13]")
setv(L["R0-13"], "status", "draft", "firm", "owner R0-13")
L013_HOW22 = ("Done on Linux, at no cost, rehearsing the Windows set-up: the app started in a throwaway home pre-set to "
              "profile 'step4', on the stand-in model, and setup was completed.")
L013_PASS22 = ("Setup assistant shows; the key is stored under profile step4; step4 is still the profile after setup: "
               "all met, so the Windows Credential Manager check stays planned.")
setv(L["R0-13"], "how", "On Linux, at no cost, rehearsing the Windows set-up: start the app in a throwaway home pre-set "
     "to profile 'step4', on the stand-in model, and save a stand-in key in setup.", L013_HOW22, "owner R0-13", 35,
     owner=True)
setv(L["R0-13"], "pass", "Setup assistant shows; the key is stored under profile step4; step4 is still the profile "
     "after setup. If not, Windows keeps keys in a file and the Windows Credential Manager check is marked not tried.",
     L013_PASS22, "owner R0-13", 35, owner=True)
DRAFTS_BEFORE22 = list(p["draft_items"])
setv(p, "draft_items", DRAFTS_BEFORE22, [x_ for x_ in DRAFTS_BEFORE22 if x_ != "R0-13"], "plan")
assert len(p["draft_items"]) == 55 == len(DRAFTS_BEFORE22) - 1

# ---- Q7: every fr-p 'unchanged' check uses the form that leaves out the '..' lines
R002 = I["R0-02"]
rep(R002, "method", "Take a listing of /home/frp/fr-p (find, with times) before R0 to compare in R7-03.", "Check "
    "/home/frp/fr-p with " + FRP_CMD22 + " (the '..' lines are left out: they describe /home/frp itself, which changes "
    "whenever a throwaway profile is made or removed under /home/frp; check 22); its baseline (done on 21 Dec at 10:15 "
    "UTC) is " + FRP_MD5_22 + " (" + FRP_LOG22 + "), and R7-03 compares against it.", "items[R0-02]")
rep(R002, "bar", "/home/frp/fr-p is unchanged against the listing taken before R0.", "/home/frp/fr-p is unchanged: "
    + FRP_CMD22 + " prints the 10:15 UTC baseline " + FRP_MD5_22 + ".", "items[R0-02]")
R703 = I["R7-03"]
rep(R703, "bar", "/home/frp/fr-p is unchanged against the listing taken before R0 (with Q12 yes: only its vault files "
    "are gone).", "/home/frp/fr-p is unchanged: " + FRP_CMD22 + " prints the 10:15 UTC baseline " + FRP_MD5_22
    + " (with Q12 yes: it prints it just before the vault files are deleted, and afterwards only those files are "
    "gone).", "items[R7-03]")
SHARED_LIST22 = (
    "the Agent SDK's files on the subscription route (/home/frp/.claude, /home/frp/.claude.json, /tmp/claude-30033), "
    "frp's webview storage (~/.local/share/app.forerunner.desktop), the tsx cache (/tmp/tsx-30033) and Docker")
R703_STEP2_ADD22 = (
    " Before and after, " + FRP_CMD22 + " is compared with the 10:15 UTC baseline " + FRP_MD5_22 + " (R0-02; with "
    "Q12 yes, just before the vault files are deleted). List the shared state that FORERUNNER_HOME does not separate "
    "(check 22): " + SHARED_LIST22 + " (step 7). Remove the Agent SDK files that step 4 made; the webview storage and "
    "the tsx cache are listed for the owner and removed only with his OK, since step P's profile shares them.")
rep(R703, "method", "without that yes it stays as it is. 3. Run the final secret scan", "without that yes it stays as "
    "it is." + R703_STEP2_ADD22 + " 3. Run the final secret scan", "items[R7-03]")

# ---- Q7: the paid runs' set-up names the shared state; R1's first run is not a fully cold start
SHARED22 = (
    "Shared state that FORERUNNER_HOME does not separate (check 22): " + SHARED_LIST22 + "; before each paid run, "
    "record whether /home/frp/.claude* exists (ls -d /home/frp/.claude*); after the runs, R7-03 lists it for clean-up.")
COLD22 = (" R1's first run on fr-4 is not a fully cold start: frp's webview storage and the tsx cache are already there "
          "(R0-02's unsure).")
for x_ in ("R1", "R2", "R3b", "R4", "R5c"):
    setv(RUNS[x_], "setup", SETUP_BEFORE22[x_], SETUP_BEFORE22[x_] + " " + SHARED22 + (COLD22 if x_ == "R1" else ""),
         f"runs[{x_}]")

# ---- Q8: nits
rep(I["R0-03"], "method", "4. lib.cjs (step P's) injects", "4. drive/lib4.cjs injects", "items[R0-03]")
rep(I["R3a-02"], "method", "green).The file tests/live/test/live-8-critic-skills.live.test.ts is built in R0-10 as "
    "follows (draft).", "green). The file tests/live/test/live-8-critic-skills.live.test.ts (built in R0-10) does the "
    "following:", "items[R3a-02]")
rep(I["R3a-03"], "method", "docs/maintainers/testing.md:2530-2531, :2545-2546 on merge/s4-live8)",
    "docs/maintainers/testing.md:2530-2531, :2545-2546 at " + WORK20_SHORT + ")", "items[R3a-03]")
rep(I["R3a-06"], "method", "(docs/maintainers/testing.md:2392-2422 on merge/s4-live8)",
    "(docs/maintainers/testing.md:2392-2422 at " + WORK20_SHORT + ")", "items[R3a-06]")
rep(RUNS["R3a"], "setup", "the line numbers cited 'on merge/s4-live8' are the same there, re-read for check 20",
    "the line numbers cited are those at " + WORK20_SHORT + ", re-read for check 22", "runs[R3a]")
rep(RUNS["R3a"], "setup", "docs/maintainers/testing.md:4505, :4539 on merge/s4-live8",
    "docs/maintainers/testing.md:4505, :4539 at " + WORK20_SHORT, "runs[R3a]")
for x_ in ("R3a-02", "R3a-03", "R3a-06"):
    setv(I[x_], "cost_basis", I[x_]["cost_basis"], I[x_]["cost_basis"].replace(" on merge/s4-live8", " at "
         + WORK20_SHORT), f"items[{x_}]")
rep(FIX010, "why", "are a separate free test-only change (branch fix/s4-live8), dry-run offline and accepted by an "
    "independent review and a recheck, and are joined on the work branch at 300fd2d7", "are a separate free test-only "
    "change, dry-run offline and accepted by an independent review and a recheck, and joined on the work branch at "
    "300fd2d7", "pre_step4_fixes[R0-10]")
setv(cov, "commit", "a08c96180b6100f772b38f79de745bc7de1b0ddf", COMMIT20, "owner coverage")
rep(I["R0-17"], "bar", "the installed runtime reports that commit (R0-01's identity check)", "the installed files equal "
    "that commit's build (R0-01's identity check)", "items[R0-17]")
L017_PASS22 = L017_PASS21.replace("the installed app reports that version", "the installed app is proven to be that "
                                  "exact build")
assert L017_PASS22 != L017_PASS21
setv(L["R0-17"], "pass", L017_PASS21, L017_PASS22, "owner R0-17", 35, owner=True)

# ---- no word of this round's old texts left live
LIVE22 = json.dumps({k: v for k, v in p.items() if k not in ("verification", "changes_after_review")},
                    ensure_ascii=False)
OWN22 = json.dumps([cov, own, pq, pr, pf, rev], ensure_ascii=False)
for gone_ in ("not run, not failed", "Setting CHF 0.40 is a raise", "or the raise could not be confirmed",
              "or the cap's raise could not be confirmed",
              "cancel the run, wait 65 s and start again", "fr doctor no failed item", "before the purge in R0-01",
              "listing taken before R0", "(find, with times)", "The rehearsal ledger is 0", "lib.cjs (step P's)",
              "green).The file", "on merge/s4-live8", "fix/s4-live8", "installed runtime reports",
              "with no engine (missing)", "before any call, R3a-01's start check"):
    assert gone_ not in LIVE22, gone_
for gone_ in ("run the health check", "update an old version", "installed app reports that version",
              "Docker missing, stopped and running", "through missing, stopped", "The app log says it runs on the stand-in"):
    assert gone_ not in OWN22, gone_
assert "a08c96180b6100f772b38f79de745bc7de1b0ddf" not in json.dumps(cov)
# R2-06's copy of the source steps keeps its own restart line (Variant B; Q2 names R2-05's restarts only)
assert "cancel and start again with spend plus CHF 0.40." not in R205["method"]
assert LIVE22.count("cancel and start again with spend plus CHF 0.40.") == 1 and \
    "cancel and start again with spend plus CHF 0.40." in I["R2-06"]["method"]
