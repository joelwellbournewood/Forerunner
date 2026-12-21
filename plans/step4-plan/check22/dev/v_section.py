assert {k: v for k, v in V21_NOW.items() if k != "applied"} == {k: v for k, v in V_B["v4_fix21"].items()
                                                               if k != "applied"}, "check 21's record no longer holds"
assert p["verification"]["v4_fix21"] == V_B["v4_fix21"]  # check 22: fix21's record stays as fix21 wrote it
assert list(p["verification"])[-4:] == ["v4_fix18", "v4_fix19", "v4_fix20", "v4_fix21"]
# every check of the replayed rounds that no longer holds because of check 21 is a change check 21 made
W21 = [a_["where"] for a_ in V_B["v4_fix21"]["applied"]]
ASSERT_TAG_WHERE22 = {
    "fix18 assert: 'the words say why' in ROW80['how']": "owner coverage.rows[80%].how",
    "gen_page.py (N7 fix_done_txt)": "gen_page.py (P5 done words)",
    "fix20 append: items[R0-01].sources": "items[R0-01].sources",
}
for tag_ in GONE18_BY_21 + GONE19_BY_21 + GONE20_BY_21 + GONE21_IN_21:
    assert ASSERT_TAG_WHERE22.get(tag_, tag_) in W21, tag_
# ---------- check 22: the verification record ----------
Q1_CODE = [
    "tests/live/src/ledger.ts:4-8 (/home/user/Forerunner, read only): 'The committed spend ledger, "
    "`tests/live/spend.json`: ... the cap check reads it before every call, and every call appends to it afterwards, "
    "success or failure.' tests/live/spend.json is in the checkout (268219 bytes on 21 Dec), so after R3a-01's first "
    "live call `git status --porcelain` prints ' M tests/live/spend.json'; a start check before every call would stop "
    "R3a after its first call.",
    "runs[R3a].stops[0]: a subset that fails the bar stops R3a, the cause is fixed with a failing test first and the "
    "subset re-run, so HEAD may then be a fix commit recorded under that stop rule.",
]
Q2_CODE = [
    "packages/runtime/src/daemon/server.ts:1942-1960: POST /tasks/:id/action with action 'cancel' runs the command "
    "'task.transition' with to 'cancelled'; packages/commands/src/commands/task.ts:807-808: 'const withdrawn = "
    "WAITS_ON_CARDS.includes(from) || to === \"cancelled\" ? await withdrawCards(ctx, task.id) : [];' (a cancel "
    "withdraws the task's open cards).",
    "packages/runtime/src/session/budget-card.ts:628-645 (wakeBudgetWaitsDetailed): 'const cards = (await "
    "store.humanRequest.open({ humanId: deps.humanId }, { limit: 500 })).filter(...)' with keyOf(r) === "
    "BUDGET_STOP_KEY: only open cards are read; :650-651: 'const task = row.task_id ? await store.task.get(row.task_id) "
    ": undefined; if (task?.status !== \"needs_human\") continue;': a cancelled task is skipped. So the cancelled "
    "task's card cannot wake on the raise to the spend plus CHF 0.40; the new task is the one judged.",
    "No model call in the restart: Stop now (server.ts:3125-3150), the cancel (server.ts:1942-1982), the raise "
    "(packages/commands/src/commands/budget.ts:277-284, a settings change), the new task (server.ts:1794-1822, POST "
    "/projects/:id/tasks); the 65 s wait is the caps' 60 s cache (compose.ts:1895-1902).",
]
Q3_CODE = [
    "packages/runtime/src/session/budget-pause.ts:580: '... less than its first step may cost (CHF F), so it pauses "
    "before that step.' and :582: '... too little to wrap up (two steps may cost CHF R), so it pauses and keeps its "
    "work.': both are first lines before any step runs, so the same restart (a new task at the spend plus CHF 0.40) "
    "applies after either.",
    "After a restart from either line the new task runs R2-05's Variant A at the new cap: the Start hint reads 'Left "
    "this month: CHF 0.40' (R2-05's bar allows it: 'CHF 0.40 on the retry'), it pauses at the cap with the same words, "
    "and the bar judges that pause ('after the pause of the run that is judged (after a restart, the new task's "
    "pause)'); the cap then in force (the spend plus CHF 0.40) is one of the reset's named branches. So the bar can "
    "pass after a restart from either line.",
]
Q4_CODE = [
    "packages/commands/src/commands/budget.ts:277-284: every raise of the month's cap is high risk and asks 'Confirm "
    "on this device' (apps/ui/src/components/ChangeCardDialog.tsx:123); a raise that is not confirmed leaves the cap "
    "as it was and makes no model call. One rule on the PC (the restart's raise, the reset's raise, the raise to CHF "
    "12): a failed Variant C, Variant A not run if its words were not yet seen, then the stop-and-ask "
    "(runs[R6].stops[4]); on Linux route (i) it fails R2-05; on fr-4 the existing stop-and-ask applies "
    "(totals.fallback_if_asked.trigger[0]).",
]
Q5_Q6_CODE = [
    "/tmp/frbench/step4/logs/r009-appimage-evidence.txt (10:08:30Z): the AppImage extracted with --appimage-extract as "
    "frp (/dev/fuse root-only, no libfuse.so.2), started on /home/frp/fr-4-appimage, /health after 5 s; "
    "shots/appimage/r01-setup-welcome.png shows 'Set up Forerunner' (Welcome).",
    "/tmp/frbench/step4/logs/r009-nokey-20261221T100935Z.log: 'No Claude key or subscription is set up yet. Add one in "
    "the app: Settings → Accounts and keys → Open the setup assistant. ...', ledger 0 -> 0, 'STEP r009-nokey PASSED "
    "in 5.5 s'; findings.md 10:10:53Z: the typed 'add a task: x' added nothing and the answer does not say why.",
    "/tmp/frbench/step4/logs/r009-appimage-fr-doctor.txt: '!! pnpm not found', '!! config run fr setup', 'ok container "
    "engine docker (daemon not reachable)', a vault.json created; findings.md 10:34:13Z: fr doctor exits 1 "
    "(packages/runtime/src/cli/main.ts:312-315); /tmp/frbench/step4/logs/install.log: the 037648c9 .deb went in over "
    "step P's version at 07:07 UTC.",
]
Q7_CODE = [
    "packages/runtime/src/wiring/billing-pick.ts:635-658: 'A `fake` row is the stand-in of an install without "
    "credentials: beside a real source it is never a candidate'; :778: 'const driver = decision.source.kind === "
    "\"subscription\" ? \"sdk\" : \"loop\";'. So any saved credential, even the subscription placeholder, takes the "
    "coder off the stand-in.",
    "packages/runtime/src/setup/routes.ts:138-144 (credentialsIn: github, anthropicApiKey, subscription from the "
    "vault), :245 (GET /setup returns them): the no-credential check before Start.",
    "/tmp/frbench/step4/logs/rehearsal-20261221T100027Z.log (walk 3): PASSED r-01 to r-06, r-09, r-12, r-13, r-15, "
    "r-16; NOT REACHABLE ON THE STAND-IN r-07, r-08, r-10, r-11, r-14; logs/ledger-rehearsal3-final.txt: 6 rows, "
    "fake-sonnet and fake-haiku, USD 0.001400; findings.md 09:43-10:34 UTC (the five findings by name; the SDK files "
    "removed at 10:26:59Z); logs/app-rehearsal-desktop-shell-20261221T095101Z.log: the stand-in line.",
    "/tmp/frbench/step4/logs/r013-vault-evidence.txt (10:06:10Z): config {\"version\":1,\"profile\":\"step4\"} before "
    "the first start; after setup and the Finish restart only config/vault.step4.json and vault.step4.key; profile "
    "step4 after setup; 'vault created' for vault.step4.json at 10:05:33.483Z.",
    "/tmp/frbench/step4/logs/frp-md5-check.txt: 2026-12-21T10:15:24Z raw=2d7fa00b1076cecb5895a5e3ed4f0037 "
    "no-dotdot=" + FRP_MD5_22 + "; findings.md 10:13:51Z: the raw form changes with every profile made or removed "
    "under /home/frp, through its '..' lines.",
    "findings.md 10:05:06Z (R0-07): 'Docker is installed but not running.' (not_running): the 'missing' state cannot "
    "be shown on this machine.",
]
Q8_CODE = [
    "Re-read in wt-s4-join (HEAD 037648c9) for check 22; every 80% quote matches: "
    "packages/runtime/src/session/stop-words.ts:123-133, :148-154, :170-172, :180-197, :200-202; "
    "packages/runtime/src/daemon/task-words.ts:1190-1192; packages/runtime/src/session/runner.ts:3532-3551; "
    "packages/runtime/src/session/result.ts:488-511.",
    "docs/maintainers/testing.md line numbers cited for R3a (:2388-2391, :2392-2422, :2530-2531, :2545-2550, :4505, "
    ":4539) read the same in /home/user/Forerunner at 300fd2d7 as on the live-8 branch.",
]
LISTS22 = dict(LISTS21)
LISTS22.update({
    "done before the runs (free parts)": ["R0-01", "R0-03", "R0-11", "R0-13", "R0-17"],
    "free parts done in part": {"R0-04": "first free pass (walk 3)", "R0-09": "parts (1) and (3)"},
    "drafts": len(p["draft_items"]),
    "replayed checks that no longer hold": {"fix20 start": GONE_START21, "fix18": GONE18_BY_21,
                                            "fix19": GONE19_BY_21, "fix20": GONE20_BY_21, "fix21": GONE21_IN_21},
})
assert LISTS22["drafts"] == 55 and "R0-13" not in p["draft_items"]
p["verification"]["v4_fix22"] = {
    "decisions": {
        "Q1": "R3a's start check runs once, before R3a-01's first call: HEAD " + WORK20 + " and an empty git status "
              "--porcelain, else R3a stops before any call. Before each later R3a call, porcelain may print only ' M "
              "tests/live/spend.json' (the ledger every live call appends to) and HEAD may be " + WORK20_SHORT + " or "
              "a fix commit recorded under R3a's stop rule; anything else stops R3a before that call. runs[R3a].setup "
              "uses the same words (q1_code).",
        "Q2": "Both R2-05 restarts (after 'less than its first step may cost (CHF F)' and after the task-budget form) "
              "use R6-W16b's steps: Stop now if the session still runs, Cancel task, the monthly cap set to the spend "
              "plus CHF 0.40 (a raise: 'Confirm on this device'), a new task with the same text, wait 65 s, Start. A "
              "cancelled task's open card cannot wake on the raise (q2_code). A raise that cannot be confirmed follows "
              "Q4's one rule. R2-05's bar judges the pause of the run that is judged.",
        "Q3": "R6-W16b's restart covers both pause lines ('too little to wrap up' or 'less than its first step may "
              "cost'); the bar can pass after a restart from either line (q3_code).",
        "Q4": "One rule for a raise of the cap that cannot be confirmed: on the PC (the restart's raise, the reset's "
              "raise, the raise to CHF 12) a failed Variant C, Variant A not run if its words were not yet seen, then "
              "the stop-and-ask; on Linux route (i) it fails R2-05; on fr-4 the existing stop-and-ask. 'That variant "
              "counts as not run, not failed' and the reset's 'record Windows 80% words not seen' for an unconfirmed "
              "raise are gone. The page's money rule and R6-W16b's How line say it in plain words (q4_code).",
        "Q5": "R0-09's bar drops fr doctor; its done parts are recorded: (1) the AppImage, run extracted, starts to "
              "the setup assistant; (3) the no-key answer, quoted. The doctor notes (no fr command, pnpm, config, "
              "Docker not running shown as ok, a second vault, exit 1) are fix-phase findings. The AppImage row no "
              "longer promises a health check (q5_q6_code).",
        "Q6": "R0-09's update check is not tried on Linux (step P's older version is gone; reinstalling it would undo "
              "R0-01's proof); R6-W13 carries it on the PC if the PC has an older version, with its own unsure "
              "branch. The update row (now R6-W13 alone, Windows) and R0-09's How and Passes say 'on your PC'. No "
              "cost change.",
        "Q7": "R0-04 rewritten to the stand-in's real limits: no credential saved on any walk that presses Start "
              "(GET /setup before Start; stop and clean up if the SDK's ~/.claude files appear); steps 7, 8 and 14 "
              "first seen in the paid runs unless the second free pass finds a scripted stand-in ('" + FREE2_22 + "'); "
              "the ledger bar is 'no row with a real model name'; the stand-in line in the profile's desktop-shell.log "
              "and daemon-shell.log; walk 3's passes and the five free findings by name. R0-07: 'missing' cannot be "
              "shown here; read on the PC if Docker is absent there, else not tested, with the reason. R0-13 done "
              "(firm; drafts 55). Every fr-p 'unchanged' check uses grep -v ' \\.\\.$' and the 10:15 baseline. The "
              "paid-run set-ups (R1, R2, R3b, R4, R5c) and R7-03 name the shared state FORERUNNER_HOME does not "
              "separate; R1's first run is not a fully cold start (q7_code). No cost change.",
        "Q8": "Nits: 'drive/lib4.cjs'; R3a-02's sentence; owner coverage commit " + COMMIT20 + "; 'Setting the spend "
              "plus CHF 0.40 is a raise'; the judged pause in R6-W16b's bar and page; R0-17's bar and page say the "
              "installed files are proven to be that build; 'on merge/s4-live8' and 'branch fix/s4-live8' replaced by "
              "'at 300fd2d7'. The 80% quotes re-read: unchanged (q8_code).",
    },
    "q1_code": Q1_CODE, "q2_code": Q2_CODE, "q3_code": Q3_CODE, "q4_code": Q4_CODE, "q5_q6_code": Q5_Q6_CODE,
    "q7_code": Q7_CODE, "q8_code": Q8_CODE,
    "lists": LISTS22,
    "deviations": [
        "Q4: the page says 'If this check has to be started again' instead of 'If the app has to be restarted': the "
        "restart is of the check (Stop now, Cancel task, a new task), not of the app, and the app is not restarted. It "
        "adds that the same goes for any other raise of the cap during this check (the reset's raise).",
        "Q4: on the PC the stop-and-ask is runs[R6].stops[4] (the second Windows test profile with a yes, a later "
        "window with a no); totals.fallback_if_asked covers Linux's fr-4 only. R6-W16b's rule names both.",
        "Q2: R6-W16b's task-budget restart keeps 'without a cap change' (check 21; Q3 names only the two pause lines); "
        "R2-05's task-budget restart now raises the cap to the spend plus CHF 0.40, as Q2 says.",
        "Q2: R2-05's bar also judges 'the pause of the run that is judged (after a restart, the new task's pause)', as "
        "R6-W16b's does (Q8), and totals.fallback_if_asked.trigger[0] and runs[R2].stops[2] add the restart's raise "
        "on fr-4.",
        "Q4: runs[R6].stops[4] and windows.facts[7] name the restart's and the reset's raise beside the raise to CHF 12.",
        "Q6: the update coverage row's items become R6-W13 alone and its platforms 'Windows' (its status stays "
        "'tested'); plan coverage feature S4-75 keeps R0-09, whose AppImage run showed fr doctor's notes.",
        "Q7: R0-13 is now firm (done), so draft_items has 55 ids; no row's status changes.",
        "Q8: the cost_basis of R3a-02, R3a-03 and R3a-06 and R3a-06's method also had 'on merge/s4-live8': replaced "
        "by 'at 300fd2d7' with the others.",
    ],
    "applied": applied[:],
    "totals": "unchanged: planned 44.06, conditional 1.55, optional 3.35, optional_conditional 0.00, retries 5.00, "
              "planned_plus_reserve 65.61 (under USD 73), margin 7.39, outer 29.19; never-cut USD 24.55 (47 ids); every "
              "run unchanged. Hours 59.25 (runs 44.75, fixes 14.5). Drafts 55 (R0-13 done); coverage counts and "
              "by_area unchanged. Q2's and Q3's restarts and Q4's and Q7's rules add no model call (q2_code, q4_code, "
              "q7_code).",
    "not_done_here": [
        "R0-04's steps 10 and 11 with no credential saved, part (b)'s seeding, the 'Not now' path, a scripted "
        "stand-in for plan, review and merge, and the fr doctor exit code on the AppImage: " + FREE2_22 + ".",
        "R2-06's copy of the source steps keeps 'cancel and start again with spend plus CHF 0.40': R2-06 judges "
        "Variant B, and Q2 names R2-05's restarts only.",
        "The sources lists of R3a-02, R3a-03 and R3a-06 keep '(merge/s4-live8)' as file citations (not on the page).",
        "Coverage feature S4-75's name keeps 'fr doctor' (the source list's title).",
        "The 'Set up later' coverage row keeps its how: still true, and part (3) is recorded in R0-09's status.",
        "The history in the verification records (v4_fix18 to v4_fix21) keeps the older words as they were written.",
    ],
}
assert list(p["verification"])[-5:] == ["v4_fix18", "v4_fix19", "v4_fix20", "v4_fix21", "v4_fix22"]
