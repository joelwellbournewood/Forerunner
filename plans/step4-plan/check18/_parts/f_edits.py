
# =====================================================================================================================
# check 18: the code read for this round (read-only, in the worktree wt-s4-join, branch merge/s4-prestep4; no git)
# =====================================================================================================================
UL_JOIN = "docs/status/UPDATE-LOG.md:1758-1759 and docs/user-guide.md:1823-1824 on branch merge/s4-prestep4"
ACCEPTED18 = "as in the accepted fix, joined in the step 4 build"
W_LOG_P = ("'\"<task>\" did not start: no new task starts past 80% of the project's budget of CHF 0.30; raise it in "
           "Settings.'")
W_END_P = "'No new task started past 80% of the project's budget of CHF 0.30: raise it in Settings.'"
W_BADGE_P = "'Stopped at 80% of the project's budget'"
W_ROW_P = "'Waits: the project's budget is past 80%'"
SMALL_W = "Write win-notes.txt: three lines on what a calendar file is"
W_LOG_M = ("'\"" + SMALL_W + "\" did not start: no new task starts past 80% of this month's cap of CHF 0.30; raise it "
           "in Settings, or wait for next month.'")
W_END_M = "'No new task started past 80% of this month's cap of CHF 0.30: raise it in Settings, or wait for next month.'"
W_BADGE_M = "'Stopped at 80% of this month's cap'"
W_ROW_M = "'Waits: this month's cap is past 80%'"
M1_CODE = [
    "packages/runtime/src/session/runner.ts:3532-3551 (merge/s4-prestep4): before every queued task, the first "
    "included, the runner reads the month's and the project's 80% lines (outerLineNow); past one, the task is skipped "
    "and session.budget_line is written once (outerLineLogText). With a ready task, a Start past the line therefore "
    "ends at once and runs no task; runner.ts:3505-3521: with no task in the queue nothing is written.",
    "packages/runtime/src/session/stop-words.ts:123-133 (lineLimitWords: \"the project's budget of CHF <amount>\"), "
    ":148-154 (lineWayOut: 'raise it in Settings'), :170-172 (lineSentence, 'started' for an ended session), :180-197 "
    "(outerLineLogText), :200-202 (lineStatusText); packages/runtime/src/daemon/task-words.ts:1190-1192 (the row's "
    "'Waits: ... is past 80%'); runner.ts:6222-6234 and packages/runtime/src/session/result.ts:488 (the result's and "
    "the Inbox Update's sentence).",
    "packages/runtime/src/session/budget-card.ts:651-662 (wakeLimitWaits), called first by every Start "
    "(packages/runtime/src/daemon/start-gate.ts:374): a paused task is made ready only if its limit changed and "
    "roomFor allows (packages/runtime/src/daemon/compose.ts:5581-5586: allow only below 80%); so a task paused at the "
    "project budget stays paused at that Start and makes no call.",
    "packages/runtime/src/daemon/compose.ts:2592-2597, :2620: the line is read with nothing cached; a limit at or past "
    "its cap is not a line (no 80% words then), hence the method's budget of spending / 0.9 in that case.",
    "packages/runtime/test/runner-outer-line.test.ts:291: 'a project already past its line at Start: no task starts, "
    "and the session says so once, naming them'; docs/user-guide.md:1823-1824: 'A Start while the spending is still "
    "past the line ends at once with the same words and runs no task.'; docs/status/UPDATE-LOG.md:1758-1759 (U-116).",
    "packages/runtime/src/daemon/server.ts:1794-1822: POST /projects/:id/tasks makes a task with no model call.",
    "packages/commands/src/intent.ts:1088-1115 (matchScopedBudget): 'set the project budget to <amount> CHF' is "
    "understood by a fixed pattern; packages/runtime/src/conversation/agent.ts:1625-1638: a line a pattern understood "
    "runs its command with a read-back and no model call ('set this project's budget to CHF ...' matches no pattern "
    "and goes to the model, so R2-04's first budget line now uses the pattern's words too).",
]
M2_CODE = [
    "packages/runtime/src/session/runner.ts:7922-7924: with no approved first session (a goal-only project has none: "
    "packages/runtime/src/session/next-session.ts:181-191), ready tasks run by priority, then by age; "
    "apps/ui/src/pages/project/NewTaskDialog.tsx:340-341: the 'Priority' field ('High runs first.').",
    "runner.ts:3186-3201, :5249-5268: the pause at the cap ends the session and clears the queue with no 80% words "
    "(the small task stays ready).",
    "runner.ts:3532-3551 with stop-words.ts:123-133, :148-154, :170-172, :180-197, :200-202 and task-words.ts:1190-1192: "
    "the Start after the pause, with the month's spend at or past CHF 0.24 and below CHF 0.30, skips the small task with "
    "the month's words and runs no task.",
    "packages/runtime/src/session/budget-card.ts:651-659 (from start-gate.ts:374): that Start wakes no paused task, "
    "because the cap did not change, so the research task's pause and card stay as they were.",
    "packages/runtime/src/daemon/compose.ts:2592-2597: the line is read with nothing cached (no 65 s wait); at or past "
    "CHF 0.30 there is no line, and the small task meets the cap's stop before any model call "
    "(packages/billing/src/caps.ts:7, :242).",
    "apps/ui/src/lib/task-actions.ts:72, :133-135; apps/ui/src/pages/project/TasksTab.tsx:805: Cancel -> 'Cancel task' "
    "drops the small task with no model call.",
    "budget-card.ts:651-662 with compose.ts:5581-5586: the raise to CHF 12 changes the limit and leaves room below 80% "
    "(CHF 9.60), so the research task is made ready; Start then runs it to Done.",
]
M8_CODE = [
    "Re-read in wt-s4-join (branch merge/s4-prestep4) for check 18; the words are the accepted fix's, unchanged: "
    "stop-words.ts:123-133 (lineLimitWords), :148-154 (lineWayOut), :170-172 (lineSentence), :180-197 "
    "(outerLineLogText), :200-202 (lineStatusText); task-words.ts:1190-1192; runner.ts:3532-3551, :6222-6234; "
    "result.ts:488.",
    "packages/runtime/src/daemon/fanout.ts:433, :437, :441: the phone's warnings name the limit without an amount "
    "(unchanged).",
    "docs/status/UPDATE-LOG.md:138 (U-115), :139 (U-116), :1758-1759; docs/user-guide.md:1823-1824.",
    "Only the line numbers moved (fix/s4-eighty -> merge/s4-prestep4): outerLineLogText 178-195 -> 180-197, "
    "lineSentence 168-170 -> 170-172, lineStatusText 197-200 -> 200-202, lineWayOut 146-152 -> 148-154, the row "
    "1189-1192 -> 1190-1192, U-116's line 138 -> 139, the session-started-past-the-line words UPDATE-LOG.md:1674-1675 -> "
    "1758-1759.",
]

# =====================================================================================================================
# M8 (first, since M1, M2 and M9 build on the new wording): every fix status the same everywhere
# =====================================================================================================================
CHOSEN18 = ("After R0-16, whose route (i) was chosen: " + ACCEPTED18.replace("as in the accepted fix", "as in its "
            "accepted fix") + ", a session started past the month's 80% line ends at once and runs no task ("
            + UL_JOIN + "), so")
for obj_, tag_ in ((m205_, "items[R2-05]"), (W16B, "items[R6-W16b]")):
    rep(obj_, "method", CHOSEN, CHOSEN18, tag_)
rep(RUNS["R2"], "setup", "R0-16 chose its route (i); as in its accepted fix, a session started past",
    "R0-16 chose its route (i); as in its accepted fix, joined in the step 4 build, a session started past", "runs[R2]")
rep(R016, "feature", "(the fix was accepted by an independent review)",
    "(the fix is done and accepted by an independent review, and is being joined and checked now in R0-17)",
    "items[R0-16]")
rep(R016, "why_at_risk", "The fix is on branch fix/s4-eighty, accepted by an independent review and being joined in R0-17",
    "The fix is on branch fix/s4-eighty, done and accepted by an independent review, and being joined and checked now "
    "in R0-17", "items[R0-16]")
M016_HEAD_OLD = ("What the fix does now (branch fix/s4-eighty, worktree wt-s4-eighty, accepted by an independent review "
                 "and being joined in R0-17, which changes only a comment and docs; the words below are " + ACCEPTED + ")")
M016_HEAD = ("What the fix does now (done and accepted by an independent review on branch fix/s4-eighty, worktree "
             "wt-s4-eighty; being joined and checked now in R0-17 on branch merge/s4-prestep4, worktree wt-s4-join, "
             "which changes only a comment and docs; the words below are " + ACCEPTED18 + ", re-read there and "
             "unchanged; the line numbers are the join's)")
rep(R016, "method", M016_HEAD_OLD, M016_HEAD, "items[R0-16]")
SUB_WORDS18 = SUB_WORDS.replace("(stop-words.ts:123-133, :146-152)", "(stop-words.ts:123-133, :148-154)")
assert SUB_WORDS18 != SUB_WORDS
for old_, new_ in (
        ("(packages/runtime/src/session/stop-words.ts:178-195)", "(packages/runtime/src/session/stop-words.ts:180-197)"),
        ("(stop-words.ts:168-170; runner.ts:6222-6234, packages/runtime/src/session/result.ts:488; "
         "docs/status/UPDATE-LOG.md:138, U-116)",
         "(stop-words.ts:170-172; runner.ts:6222-6234, packages/runtime/src/session/result.ts:488; "
         "docs/status/UPDATE-LOG.md:139, U-116)"),
        ("(stop-words.ts:197-200)", "(stop-words.ts:200-202)"),
        ("(packages/runtime/src/daemon/task-words.ts:1189-1192)", "(packages/runtime/src/daemon/task-words.ts:1190-1192)"),
        ("'raise it in Settings' (stop-words.ts:123-133, :146-152).", "'raise it in Settings' (stop-words.ts:123-133, :148-154)."),
        ("runs no task (" + UL_START + ").", "runs no task (" + UL_JOIN + ")."),
        (SUB_WORDS, SUB_WORDS18)):
    rep(R016, "method", old_, new_, "items[R0-16]")
rep(R016, "unsure", "(" + ACCEPTED + ": " + UL_START + ")", "(" + ACCEPTED18 + ": " + UL_JOIN + ")", "items[R0-16]")
rep(R016, "unsure", "The joined fix decides; the runner reads the fixed code before R2.",
    "The joined fix was re-read in the step 4 build (branch merge/s4-prestep4, check 18): its words are unchanged; the "
    "runner reads the fixed code again before R2.", "items[R0-16]")
R016_SRC18 = ("packages/runtime/src/session/stop-words.ts:123-202 on branch merge/s4-prestep4 (the accepted fix, joined in "
              "the step 4 build)")
setl(R016["sources"], 10, R016_SRC, R016_SRC18, "items[R0-16].sources")
for gone_ in (ACCEPTED, UL_START, "re-read at the join"):
    assert gone_ not in json.dumps(R016), gone_
R010_STATUS18 = R010_STATUS.replace("Status (check 17)", "Status (check 18)").replace(
    "commit 1eb7b36c; joined in R0-17)", "commit 1eb7b36c; being joined and checked now in R0-17)")
assert R010_STATUS18.count("check 18") == 1 and "being joined and checked now in R0-17)" in R010_STATUS18
rep(R010, "method", R010_STATUS, R010_STATUS18, "items[R0-10]")
R010_FROM_OLD = ("R3a starts from that commit; tests/live is not part of the installed app, so R0-10 needs no new build. "
                 "The product fixes R0-15 and R0-16 follow the same rule and are joined in R0-17.")
R3A_LIVE8 = ("R3a-01 starts from that commit; R3a-02 and R3a-03 also need the live-8 files (branch fix/s4-live8) after "
             "their dry run and review")
R010_FROM = (R3A_LIVE8 + "; tests/live is not part of the installed app, so R0-10 needs no new build. The product fixes "
             "R0-15 and R0-16 follow the same rule; both are done and accepted by an independent review and are being "
             "joined and checked now in R0-17.")
rep(R010, "method", R010_FROM_OLD, R010_FROM, "items[R0-10]")
R015_STATUS = ("Status (check 18): done and accepted by an independent review; being joined and checked now in R0-17 "
               "(branch merge/s4-prestep4; U-115 at docs/status/UPDATE-LOG.md:138 there).\n\n")
assert I["R0-15"]["method"].startswith("Normal development work under AGENTS.md")
setv(I["R0-15"], "method", I["R0-15"]["method"], R015_STATUS + I["R0-15"]["method"], "items[R0-15]")
R017_STATUS = "Status (check 18): being joined and checked now (branch merge/s4-prestep4, worktree wt-s4-join).\n\n"
assert I["R0-17"]["method"].startswith("(1) Join R0-10, R0-15 and R0-16")
setv(I["R0-17"], "method", I["R0-17"]["method"], R017_STATUS + I["R0-17"]["method"], "items[R0-17]")
rep(RUNS["R3a"], "setup", "(the live-3 counts: commit 1eb7b36c, accepted, joined in R0-17)",
    "(the live-3 counts: commit 1eb7b36c, done and accepted by an independent review, being joined and checked now in "
    "R0-17)", "runs[R3a]")
rep(t, "calendar", "R0-10 (the live-3 fix, done and accepted; then live-8,",
    "R0-10 (the live-3 fix, done and accepted by an independent review; then live-8,", "totals")
rep(t, "calendar",
    "R0-15 (repoRefOf) and R0-16 (the 80% line) red first, reviewed and joined with R0-10, every suite, push, CI and the "
    "Desktop app run, then R0-17 installs that build here",
    "R0-15 (repoRefOf) and R0-16 (the 80% line), done red first and accepted by an independent review, being joined "
    "with R0-10 and checked now (R0-17: every suite, push, CI and the Desktop app run), then R0-17 installs that build "
    "here", "totals")
rep(t, "calendar", "R3a (from the R0-10 commit) and R1",
    "R3a (R3a-01 starts from the R0-10 commit; R3a-02 and R3a-03 also need the live-8 files, branch fix/s4-live8, after "
    "their dry run and review) and R1", "totals")
FIX_STATUS = {"R0-10": "done and accepted by an independent review", "R0-15": "done and accepted by an independent review",
              "R0-16": "done and accepted by an independent review", "R0-17": "being joined and checked now"}
FIX015, FIX017 = p["pre_step4_fixes"][1], p["pre_step4_fixes"][3]
assert (FIX015["id"], FIX017["id"]) == ("R0-15", "R0-17")
rep(FIX015, "why", "only on forerunner-sandbox.", "only on forerunner-sandbox. The fix is done and accepted by an "
    "independent review (U-115) and is being joined and checked now in R0-17.", "pre_step4_fixes[R0-15]")
rep(FIX016, "why", "The fix (branch fix/s4-eighty, accepted by an independent review, joined in R0-17) stops new tasks",
    "The fix (branch fix/s4-eighty) is done and accepted by an independent review and is being joined and checked now "
    "in R0-17; it stops new tasks", "pre_step4_fixes[R0-16]")
rep(FIX017, "why", "the build Linux tested.", "the build Linux tested. Status: being joined and checked now (branch "
    "merge/s4-prestep4).", "pre_step4_fixes[R0-17]")
assert "done and accepted by an independent review" in FIX010["why"]
for f_ in (FIX015, FIX016):
    setv(f_, "kind", "product fix; joined in R0-17", "product fix; being joined in R0-17", f"pre_step4_fixes[{f_['id']}]")
for f_ in p["pre_step4_fixes"]:
    assert "status" not in f_
    f_["status"] = FIX_STATUS[f_["id"]]
    log(f"pre_step4_fixes[{f_['id']}].status", "added: " + f_["status"])
rep(PF["R0-10"], "why", "The count fix is done and accepted.", "The count fix is done and accepted by an independent "
    "review.", "owner plain-fixes[R0-10]", owner=True)
rep(PF["R0-15"], "why", "only on forerunner-sandbox.", "only on forerunner-sandbox. The fix is done and accepted by an "
    "independent review.", "owner plain-fixes[R0-15]", owner=True)
rep(PF["R0-16"], "why", "The fix, accepted by an independent review, makes new tasks wait:",
    "The fix is done and accepted by an independent review. It makes new tasks wait:", "owner plain-fixes[R0-16]",
    owner=True)
rep(PF["R0-17"], "why", "Windows installs the build of the same commit.",
    "Windows installs the build of the same commit. This is being joined and checked now.", "owner plain-fixes[R0-17]",
    owner=True)
for x_, s_ in FIX_STATUS.items():
    assert s_ in PF[x_]["why"].replace("This is being", "being"), x_
setv(L["R0-10"], "how",
     "Code work, not in the app, before any paid run: the kit's count fix (20 coder tasks, 40 in all) is done and "
     "accepted; the reviewer-skill checks are built and tried offline.",
     "Code work before any paid run: the kit's count fix (20 coder tasks, 40 in all) is done and accepted by an "
     "independent review; the reviewer-skill checks are built and tried offline.", "owner R0-10", 35, owner=True)
setv(L["R0-15"], "how",
     "Code fix before step 4, no model calls: two new tests show today's app reads a folder path as a GitHub repository "
     "name; then fix, document, independent review, all test suites.",
     "Code fix before step 4, no model calls: two new tests showed the old build reading a folder path as a GitHub "
     "repository name; the fix is done and accepted by an independent review.", "owner R0-15", 35, owner=True)
setv(L["R0-15"], "pass",
     "Both tests fail today and pass after the fix; every suite is green; the reviewer finds no other spot doing this. "
     "In the installed app, the first folder project makes 0 such GitHub requests.",
     "Both tests failed before the fix and pass with it; every suite is green; the reviewer found no other spot doing "
     "this. In the installed app, the first folder project makes 0 such GitHub requests.", "owner R0-15", 35, owner=True)
setv(L["R0-16"], "how",
     "Code fix before any paid run: a new test with two ready tasks on the stand-in model showed the second task "
     "starting past the 80% line, with nothing said; the fix passed an independent review.",
     "Code fix before any paid run: a new test with two ready tasks showed the second starting past the 80% line, with "
     "nothing said; the fix is done and accepted by an independent review.", "owner R0-16", 35, owner=True)
setv(L["R0-17"], "how",
     "Join the three fixes, run every test suite, send them to GitHub, wait for the automatic checks and the app build "
     "to pass, then install that build on Linux; Windows installs the same build.",
     "Being joined and checked now: the three fixes together, every test suite, then GitHub's automatic checks and the "
     "app build; then that build is installed on Linux, and Windows installs the same build.", "owner R0-17", 35,
     owner=True)
REV4_NEW18 = REV4_NEW.replace("The fix was accepted by an independent review and is joined in R0-17.",
                              "The fix is done and accepted by an independent review and is being joined and checked "
                              "now in R0-17.")
REV_R016_WHY_NEW18 = REV_R016_WHY_NEW.replace(
    "it was accepted by an independent review and is joined in R0-17.",
    "it is done and accepted by an independent review and is being joined and checked now in R0-17.")
assert REV4_NEW18 != REV4_NEW and REV_R016_WHY_NEW18 != REV_R016_WHY_NEW
for tag_, obj_ in (("owner/revise-summary.json", rev), ("owner/revise-summary.raw.json", rev_raw)):
    repl(obj_["changes"], 4, REV4_NEW, REV4_NEW18, tag_ + " changes")
    fx_ = {f["id"]: f for f in obj_["pre_step4_fixes"]}
    setv(fx_["R0-16"], "why", REV_R016_WHY_NEW, REV_R016_WHY_NEW18, tag_ + " pre_step4_fixes[R0-16]")
    rep(fx_["R0-10"], "why", "The count fix is done and accepted (commit 1eb7b36c)",
        "The count fix is done and accepted by an independent review (commit 1eb7b36c)", tag_ + " pre_step4_fixes[R0-10]")
    rep(fx_["R0-15"], "why", "(no getFile call, no docs pull request).",
        "(no getFile call, no docs pull request). The fix is done and accepted by an independent review and is being "
        "joined and checked now in R0-17.", tag_ + " pre_step4_fixes[R0-15]")
    rep(fx_["R0-17"], "why", "not the hard-coded run 50646573290.",
        "not the hard-coded run 50646573290. Status: being joined and checked now.", tag_ + " pre_step4_fixes[R0-17]")
assert rev == rev_raw and json.dumps(rev).isascii()

# =====================================================================================================================
# M1: R2-04 sees the project's 80% words for sure, with no model call: one more Start past the line
# =====================================================================================================================
R204_EXTRA = (
    "The 80% words for sure (check 18): once the project-budget part has ended, whichever of (a) or (b) came, and with "
    "the project's spending at or past CHF 0.24 (80% of CHF 0.30; read on Costs), keep one task ready (if none is, add "
    "one with 'New task' -> 'Add task', which is POST /projects/:id/tasks and makes no model call) and press Start once "
    "more. The session ends at once and runs no task: the runner checks the project's 80% line before the first task "
    "too and skips it, writing once to the session log " + W_LOG_P + " (packages/runtime/src/session/stop-words.ts:180-197, "
    ":123-133, :148-154; runner.ts:3532-3551); the session's result, the Inbox Update and the notification say "
    + W_END_P + " (stop-words.ts:170-172; runner.ts:6222-6234; packages/runtime/src/session/result.ts:488); the "
    "session's badge reads " + W_BADGE_P + " (stop-words.ts:200-202) and the ready task's row " + W_ROW_P + " "
    "(packages/runtime/src/daemon/task-words.ts:1190-1192). This holds while another task is paused at the project "
    "budget: a Start wakes only paused tasks whose limit changed and that have room below 80% "
    "(packages/runtime/src/session/budget-card.ts:651-662, called by packages/runtime/src/daemon/start-gate.ts:374; "
    "roomFor, packages/runtime/src/daemon/compose.ts:5581-5586), so the paused task stays paused and makes no call; "
    "the join's test packages/runtime/test/runner-outer-line.test.ts:291 ('a project already past its line at Start: "
    "no task starts, and the session says so once, naming them') and docs/user-guide.md:1823-1824 on branch "
    "merge/s4-prestep4 say the same. If the spending has reached CHF 0.30 (outcome (a) with the budget used up), no "
    "80% line is said, because a limit at or past its cap is not a line (compose.ts:2594-2597, :2620): then first set "
    "the project budget to the spending divided by 0.9, rounded up to the centime, with chat 'set the project "
    "budget to <amount> CHF' -> Yes (a fixed pattern, so no model call: packages/commands/src/intent.ts:1088-1115, "
    "packages/runtime/src/conversation/agent.ts:1625-1638; past its 80% line and below the budget; the paused task "
    "is not woken, since it has no room below 80%), and the words name that budget. No model call is made either way, so the cost is "
    "unchanged. The words are judged here in both outcomes. ")
rep(I["R2-04"], "method", "set the project budget to its spend plus CHF 0.10 and Start once more. Before the "
    "session-budget part,", "set the project budget to its spend plus CHF 0.10 and Start once more. " + R204_EXTRA
    + "Before the session-budget part,", "items[R2-04]")
rep(I["R2-04"], "bar", "(the method makes sure of it, so the 80% words are judged here)", "(the method makes sure of it)",
    "items[R2-04]")
R204_BAR_ADD = (
    " In both outcomes the 80% words are judged here (check 18), at the method's extra Start after the project-budget "
    "part: it ends at once and runs no task, with the session log " + W_LOG_P + ", the result, the Inbox Update and the "
    "notification " + W_END_P + ", the badge " + W_BADGE_P + " and the task's row " + W_ROW_P + " (with the budget the "
    "method set, if it set one); 0 ledger rows from that Start.")
rep(I["R2-04"], "bar", "the stop at 100% pauses the run with the project words.",
    "the stop at 100% pauses the run with the project words." + R204_BAR_ADD, "items[R2-04]")
rep(I["R2-04"], "unsure", "which of (a) or (b) comes depends on the real tasks' sizes.",
    "which of (a) or (b) comes depends on the real tasks' sizes; the 80% words are judged in both outcomes, at the "
    "method's extra Start (check 18).", "items[R2-04]")
setv(I["R2-04"], "evidence", "card and row screenshots, ledger.tsv, session log.",
     "card and row screenshots, ledger.tsv, session log, and the extra Start's Inbox Update and task row (check 18).",
     "items[R2-04]")
R204_HOW = ("On Linux, project 'Swap flyer' in a local folder: budget CHF 0.30 in Chat, Start; once it stops, Start once "
            "more; later set the budget per session to CHF 0.20 and add a bigger task.")
R204_PASS = ("Project: the budget stop or the 80% stop; one more Start runs nothing and shows the 80% words. Session: "
             "'The session's budget is used.' The larger task is explained. Nothing spent past either limit.")
setv(L["R2-04"], "how",
     "On Linux, project 'Swap flyer' in a local folder: set its budget to CHF 0.30 in Chat and Start; later set the "
     "budget per session to CHF 0.20 and add a bigger translation task.", R204_HOW, "owner R2-04", 35, owner=True)
setv(L["R2-04"], "pass",
     "Project: 'Ended before the project's budget of CHF 0.30 ran out.' or the 80% stop, words matching actions. "
     "Session: 'The session's budget is used.' The larger task is explained. Nothing spent past either limit.",
     R204_PASS, "owner R2-04", 35, owner=True)
for x_ in ("R2-05", "R2-06"):
    assert "(R2-04 judges those words)" in I[x_]["bar"], x_
assert "the words say why" in ROW80["how"]  # true now in both outcomes

# =====================================================================================================================
# M2: R6-W16b sees the month's 80% words on Windows: a second small task, one Start after the pause
# =====================================================================================================================
W16B_ADD = (
    "Then add a second small task with 'New task' -> 'Add task' ('" + SMALL_W + "'), with 'Priority' set to Low, so "
    "that the research task runs first (with no approved first session, ready tasks run by priority, then by age: "
    "packages/runtime/src/session/runner.ts:7922-7924; the dialog's 'Priority' field, 'High runs first.', "
    "apps/ui/src/pages/project/NewTaskDialog.tsx:340-341); adding it makes no model call (POST /projects/:id/tasks, "
    "packages/runtime/src/daemon/server.ts:1794-1822; check 18). ")
rep(W16B, "method", "with the file ics-more.md and a task budget of CHF 1.00. Press Start session.",
    "with the file ics-more.md and a task budget of CHF 1.00. " + W16B_ADD + "Press Start session.", "items[R6-W16b]")
W16B_EXTRA = (
    "Then, before the raise, the month's 80% words (check 18): read the month's spend on Costs and, with the small task "
    "still ready, press Start once more (the 'Session budget (CHF)' field emptied again; no 65 s wait is needed, since "
    "the line is read with nothing cached: packages/runtime/src/daemon/compose.ts:2592-2593). With the spend at or past "
    "CHF 0.24 and below CHF 0.30, the session ends at once and runs no task: the session log says once " + W_LOG_M
    + " (packages/runtime/src/session/stop-words.ts:180-197; runner.ts:3532-3551); the result, the Inbox Update and "
    "the notification say " + W_END_M + " (stop-words.ts:170-172; result.ts:488); the badge reads " + W_BADGE_M + " "
    "(stop-words.ts:200-202) and the small task's row " + W_ROW_M + " (packages/runtime/src/daemon/task-words.ts:"
    "1190-1192). The paused research task stays paused, with its card: a Start wakes only paused tasks whose limit "
    "changed (packages/runtime/src/session/budget-card.ts:651-659, from packages/runtime/src/daemon/start-gate.ts:374), "
    "and the cap has not changed. If the spend has reached CHF 0.30, no 80% line is said (a limit at or past its cap "
    "is not a line, compose.ts:2594-2597): that Start runs the small task into the cap's stop before any model call "
    "(packages/billing/src/caps.ts:7, :242), and 'Windows 80% words not seen' is recorded. Then cancel the small task "
    "(Tasks tab -> Cancel -> 'Cancel task', apps/ui/src/lib/task-actions.ts:72, :133-135), so that only the research "
    "task is left; none of this makes a model call. ")
rep(W16B, "method", "Read every sentence of R2-05 Variant A, the toast and the tray. Then raise the cap to CHF 12",
    "Read every sentence of R2-05 Variant A, the toast and the tray. " + W16B_EXTRA + "Then raise the cap to CHF 12",
    "items[R6-W16b]")
NO_80_W16B = (
    "no new task starts past it and the current one finishes (or pauses at the cap, with the cap pause's words); "
    + NEW_OUTCOME + ". The 80% words on Windows are judged here (check 18), at the method's Start after the pause and "
    "before the raise: it ends at once and runs no task, with the month's words as R0-16 quotes them: " + W_END_M
    + " in the result, the Inbox Update and the notification, the session log's line naming the small task, the badge "
    + W_BADGE_M + " and the small task's row " + W_ROW_M + "; the paused research task stays paused until the raise. "
    "If the spend had reached CHF 0.30, record 'Windows 80% words not seen' (R2-04 judges those words).")
rep(W16B, "bar", "The 80% line (the build has R0-16): " + NO_80, "The 80% line (the build has R0-16): " + NO_80_W16B,
    "items[R6-W16b]")
setv(W16B, "evidence", "C:\\FrTest\\shots, CDP page text (route A), Costs screenshots, daemon log lines.",
     "C:\\FrTest\\shots, CDP page text (route A), Costs screenshots, daemon log lines; the extra Start's session log, "
     "Inbox Update and the small task's row (check 18).", "items[R6-W16b]")
W16B_HOW18 = ("First paid check on Windows: new project, cap CHF 0.30, a research task and a small one; Start; after the "
              "pause, Start again; cancel the small task; raise to CHF 12, Start.")
W16B_PASS18 = ("Same pause words as on Linux, no Continue; the second Start runs nothing, with the 80% words; nothing "
               "spent after the pause; same CHF everywhere; raise confirmed on the PC; task ends Done.")
setv(L["R6-W16b"], "how",
     "First paid check on Windows, in a new project: set 'Monthly spending cap' to CHF 0.30, start a CHF 1.00 research "
     "task with 'Session budget (CHF)' empty; after the pause, raise to CHF 12, Start.", W16B_HOW18, "owner R6-W16b", 35,
     owner=True)
setv(L["R6-W16b"], "pass",
     "The same pause words as on Linux; nothing spent after the pause; no Continue on the card; same CHF everywhere; the "
     "raise is confirmed on the PC's own device and the task ends Done.", W16B_PASS18, "owner R6-W16b", 35, owner=True)
assert "Windows: no new task starts" in ROW80["how"]  # kept: the Start does not disturb the paused task (M2_CODE)

# =====================================================================================================================
# M3: R6-W02 on the second Windows test profile (after a yes at R6-W16b's stop-and-ask)
# =====================================================================================================================
W02_HOME2 = (
    "If R6-W16b's raise cannot be confirmed and the owner says yes at its stop-and-ask, steps 2-4 run on the second "
    "Windows test profile, C:\\FrTest\\home2 (check 18): the owner types the key and the test token in its setup "
    "assistant, its entries are under forerunner-step4b (names only), and step 4's search runs over both profile "
    "folders: findstr /s /m /c:\"sk-ant-\" /c:\"github_pat_\" \"C:\\FrTest\\home\\*\" \"C:\\FrTest\\home2\\*\".")
rep(I["R6-W02"], "method", "so the first model call on the PC is R6-W16b's (check 17).",
    "so the first model call on the PC is R6-W16b's (check 17). " + W02_HOME2, "items[R6-W02]")
rep(I["R6-W02"], "bar", "Entries for forerunner-step4 exist under Windows Credentials (names only).",
    "Entries for forerunner-step4 exist under Windows Credentials (names only), and for forerunner-step4b if the "
    "second Windows test profile was made (R6-W16b's yes route).", "items[R6-W02]")
rep(I["R6-W02"], "bar", "The findstr search (run over C:\\FrTest\\home) finds 0 files.",
    "The findstr search (run over C:\\FrTest\\home, and over C:\\FrTest\\home2 too on that route) finds 0 files.",
    "items[R6-W02]")
W02_PASS18 = ("Entries for each test profile exist, names only; your existing entries are unchanged; after restart Chat "
              "answers with no 'add your key' prompt; the search finds 0 files; the key is never shown.")
setv(L["R6-W02"], "pass",
     "Entries for the test profile exist, names only; your existing entries are unchanged; after restart Chat answers "
     "with no 'add your key' prompt; the search finds 0 files; the key is never shown.", W02_PASS18, "owner R6-W02", 35,
     owner=True)

# =====================================================================================================================
# M4: on the page, the typing of the key and token comes on its own line above R6-W16b
# =====================================================================================================================
assert ttl("R6-W02") == "Key and token kept in Windows Credential Manager, working after restart"
BEFORE_W16B = ('First you type the Claude API key and the test token in setup on your PC: the first step of "'
               + ttl("R6-W02") + '", further down.')
pr["before_check"] = {"R6-W16b": BEFORE_W16B}
written.append(("owner plain-runs.before_check[R6-W16b]", BEFORE_W16B, 35))
log("owner plain-runs.before_check", "added {'R6-W16b': " + repr(BEFORE_W16B) + "}")

# =====================================================================================================================
# M5: if R6-W16b is cut for money, the cap is CHF 12 from the start (route A's click 6, the money rule, the set-up)
# =====================================================================================================================
CUT_CLICK = "If that check was cut for money, set CHF 12 here instead."
repl(p["windows"]["options"][0]["owner_clicks"], 5, "that check then raises it to CHF 12.)",
     "that check then raises it to CHF 12. " + CUT_CLICK + ")", "windows.options[A].owner_clicks")
written.append(("windows.options[A].owner_clicks[5]", p["windows"]["options"][0]["owner_clicks"][5], None))
rep(RUNS["R6"], "setup", "if R6-W16b is cut, the cap is set to CHF 12 before the first paid item.",
    "if R6-W16b is cut for money, the cap is set to CHF 12 instead (route A's click 6), before the first paid item.",
    "runs[R6]")
repl(p["windows"]["facts"], 4, "raised to CHF 12 at its end for the rest of the test:",
     "raised to CHF 12 at its end for the rest of the test (or set to CHF 12 at the start if R6-W16b is cut for money):",
     "windows.facts")

# =====================================================================================================================
# M6: the Windows stop-and-ask: a yes means typing the key and token once more; a no means a second window or not tried
# =====================================================================================================================
R6_STOP18 = (
    "R6-W16b's raise to CHF 12 cannot be confirmed on the PC: a failed check; stop and ask the owner. With his yes, he "
    "types the key and the test token once more, in the second Windows test profile (a fresh one, C:\\FrTest\\home2, "
    "R6-W16b's method), and the paid Windows items go on there; with his no, they wait for a fix (made in step 4's fix "
    "phase) and then need a second, shorter window at his PC with the fixed build installed, or are reported as not "
    "tried. The free Windows items run either way.")
setl(RUNS["R6"]["stops"], 4, R6_STOP_NEW, R6_STOP18, "runs[R6].stops")
rep(W16B, "method", "With his yes, a second fresh Windows test profile carries on the paid Windows items: "
    "C:\\FrTest\\home2 with", "With his yes, the paid Windows items go on in the second Windows test profile, a fresh "
    "one (check 18): C:\\FrTest\\home2 with", "items[R6-W16b]")
rep(W16B, "method", "the key and the test token typed again by the owner in its setup assistant (Credential Manager "
    "entries under forerunner-step4b)", "the key and the test token typed once more by the owner in its setup assistant "
    "(Credential Manager entries under forerunner-step4b; R6-W02's steps 2-4 then run there)", "items[R6-W16b]")
rep(W16B, "method", "With his no, the paid Windows items wait until a fix makes the raise work (tried again after each "
    "fix in step 4's fix phase); the free Windows items still run, and the paid ones not run by the hand-over are "
    "reported as not tried.", "With his no, the paid Windows items wait for a fix that makes the raise work (made in "
    "step 4's fix phase); they then need a second, shorter window at the owner's PC with the fixed build installed, "
    "where the raise is tried again first, or, if none comes before the hand-over, they are reported as not tried. The "
    "free Windows items run either way.", "items[R6-W16b]")
FACT7 = ("If R6-W16b's raise to CHF 12 cannot be confirmed on the PC, the session stops and asks the owner (check 18): "
         "with a yes he types the key and the test token once more, in the second Windows test profile "
         "(C:\\FrTest\\home2), and the paid Windows checks go on there; with a no, the paid Windows checks wait for a "
         "fix and then need a second, shorter window at his PC with the fixed build installed, or are reported as not "
         "tried. The free Windows checks run either way (runs[R6].stops[4], R6-W16b's method).")
assert len(p["windows"]["facts"]) == 7
p["windows"]["facts"].append(FACT7)
log("windows.facts", "added [7]: " + FACT7)
Q1_ADD = " If a Windows fix is needed, re-checking it needs a second, shorter window at the PC."
setv(Q["Q1"], "why", Q["Q1"]["why"], Q["Q1"]["why"] + Q1_ADD, "questions[Q1]")
assert PQ["Q1"]["why"].endswith("and 5–7 hours for all of them.")
setv(PQ["Q1"], "why", PQ["Q1"]["why"], PQ["Q1"]["why"] + " If a Windows fix is needed, re-checking it needs a second, "
     "shorter window at your PC.", "owner Q1", None, owner=True)

# =====================================================================================================================
# M9: route (ii)-only text marked; route (i)'s case given
# =====================================================================================================================
rep(RUNS["R2"], "setup", "The monthly-cap items come last and the cap is raised back to CHF 40 through Settings ('Confirm "
    "on this device').", "The monthly-cap items come last; on route (ii) only, where they run on fr-4, the cap is raised "
    "back to CHF 40 through Settings at their end ('Confirm on this device'); on route (i), the expected one, R2-05's "
    "raise at its end is on its own fresh profile, to CHF 40 less fr-4's month spend (R2-05).", "runs[R2]")
repl(RUNS["R2"]["stops"], 2, "The cap raise cannot be confirmed: record a finding,",
     "The cap raise cannot be confirmed (R2-05's raise back to CHF 40 on fr-4, on route (ii) only; or R0-08's raise of "
     "fr-4's cap to CHF 50: totals.fallback_if_asked.trigger): record a finding,", "runs[R2].stops")
R2_STOP_I = (" On route (i), the expected one, where R2-05 runs on its own fresh profile, a raise there that cannot be "
             "confirmed fails R2-05, and R2-06 is recorded as not tried, with no question (R2-06 says so).")
assert RUNS["R2"]["stops"][2].endswith("(totals.fallback_if_asked.if_no).")
setl(RUNS["R2"]["stops"], 2, RUNS["R2"]["stops"][2], RUNS["R2"]["stops"][2] + R2_STOP_I, "runs[R2].stops")
R205_P2_OLD = ("Variant A only, on the Book swap shelf project, after R2-01 to R2-04. Research task as R2-01 with the file "
               "swap/ics-more.md and a task budget of CHF 1.00.")
R205_P2 = ("Variant A only. On route (ii), on the Book swap shelf project on fr-4, after R2-01 to R2-04; on route (i), "
           "the expected one, in the app-made project 'swap-money' on route (i)'s own fresh profile (see the first "
           "paragraph), after R2-01 to R2-04. Research task as R2-01 with the file swap/ics-more.md (on route (i), in "
           "'swap-money', the file ics-more.md) and a task budget of CHF 1.00.")
rep(m205_, "method", R205_P2_OLD, R205_P2, "items[R2-05]")

# =====================================================================================================================
# M10: nits
# =====================================================================================================================
# (a) R0-10.method and totals.calendar: done above with M8 (R3A_LIVE8)
assert R3A_LIVE8 in R010["method"] and "R3a-01 starts from the R0-10 commit; R3a-02 and R3a-03 also need the live-8 " \
    "files, branch fix/s4-live8, after their dry run and review" in t["calendar"]
# (b)
SUB_READ = " The allowance is read in Settings before the run."
rep(I["R5c-23"], "unsure", SUB76, SUB76 + SUB_READ, "items[R5c-23]")
# (d) revise-summary(.raw).json: totals and calendar from plan.v4.json (after the recompute below); gen_page.py no
# longer falls back to revise-summary
page_rep("M10d rev load", 'rev = load("owner/revise-summary.json", {})\n', "")
page_rep("M10d fixes", 'fixes = pf or rev.get("pre_step4_fixes") or plan.get("pre_step4_fixes") or []',
         'fixes = pf or plan.get("pre_step4_fixes") or []')
page_rep("M10d calendar", 'calendar = pr.get("calendar") or plain(rev.get("calendar") or T.get("calendar", ""))',
         'calendar = pr.get("calendar") or plain(T.get("calendar", ""))')
# (e)
page_rep("M10e", "If the new build is not ready when your two tokens are in place, runs that don't meet them start on "
         "today's build meanwhile.", "If the new build is not ready when your two tokens are in place and you have "
         "said go, runs that don't meet them start on today's build meanwhile.")
# (f) one name per profile: the test profile, the money-check profile, the spare test profile, the subscription test
# profile, the second Windows test profile
IF_YES_PLAIN_NEW = FB["if_yes"]["plain"].replace("run on the fresh test profile for the checks that ran there",
                                                  "run on the spare test profile for the checks that ran there")
assert IF_YES_PLAIN_NEW != FB["if_yes"]["plain"]
setv(FB["if_yes"], "plain", FB["if_yes"]["plain"], IF_YES_PLAIN_NEW, "totals.fallback_if_asked.if_yes", owner=True)
PQ4_ANSWER_NEW = PQ["Q4"]["answer"].replace(
    "I use it on a fresh test profile here on Linux, and you paste",
    "I use it here on Linux on the subscription test profile, a new one with only this token, and you paste")
assert PQ4_ANSWER_NEW != PQ["Q4"]["answer"]
setv(PQ["Q4"], "answer", PQ["Q4"]["answer"], PQ4_ANSWER_NEW, "owner Q4", None, owner=True)
SUB_ROW = row("Pay through your Claude subscription")
SUB_ROW_HOW = ("On Linux, the subscription test profile, with only your subscription token, runs one chat answer and one "
               "task; on your PC one task too, cut first if money runs short.")
setv(SUB_ROW, "how", "On Linux, a fresh test profile with only your subscription token runs one chat answer and one task; "
     "on your PC one task too, cut first if money runs short.", SUB_ROW_HOW, "owner coverage.rows[subscription]", 30,
     owner=True)
SETUP_ROW = row("Setup assistant: your name, your agent's name and your time zone")
rep(SETUP_ROW, "how", "Walk the setup assistant on a fresh profile on Linux and on your PC,",
    "Walk the setup assistant on the test profile on Linux and on your PC,", "owner coverage.rows[setup assistant]", 30,
    owner=True)
R523_HOW18 = ("On Linux, the subscription test profile, whose only Claude sign-in is your subscription token: one chat "
              "answer and one small task; then read Costs and, if it costs nothing, try once with a wrong token.")
setv(L["R5c-23"], "how", "On Linux, a fresh test profile whose only Claude sign-in is your subscription token: one chat "
     "answer and one small task; then read Costs and, if it costs nothing, try once with a wrong token.", R523_HOW18,
     "owner R5c-23", 35, owner=True)
setv(L["R0-02"], "title", "The app starts in a fresh test profile, with no secrets leaked",
     "The app starts in the test profile, with no secrets leaked", "owner R0-02", 12, owner=True)
page_rep("M10f fb_line", "you before going on. Going on with a fresh test profile would leave these checks, if not yet "
         "run, ", "you before going on. Going on with the spare test profile (an empty one kept for this case) would "
         "leave these checks, if not yet run, ")
page_rep("M10f money", "If these two money checks run on their own fresh profile (the expected way) and its raise fails, "
         "the ", "If these two money checks run on the money-check profile, an empty one of their own (the expected "
         "way), and its raise fails, the ")
page_rep("M10f money 2", "runs last on the fresh test profile if you say ", "runs last on the spare test profile if you say ")
# (c) and (f): the never-cut sentence names the spare profile and the parts that exist only with a yes
page_rep("M10c fb_nc_yes", 'fb_nc_yes = ((f" Going on with a fresh test profile would leave {NUMW',
         'fb_nc_yes = ((f" Going on with the spare test profile would leave {NUMW')
page_rep("M10c fb_nc_q", "# check 16, K5: 'would leave', and only for a check not yet run at the stop\n",
         "# check 18, M10c: the never-cut checks whose parts exist only with a yes to a question, computed from the "
         "only_with entries\n"
         "fb_nc_q = [e for e in FB[\"not_tried\"] if e.get(\"only_with\") and e[\"item\"] in never_ids]\n"
         "fb_nc_qs = {}\n"
         "for e in fb_nc_q:\n"
         "    fb_nc_qs.setdefault(e[\"only_with\"], []).append(e[\"plain\"])\n"
         "fb_nc_qtxt = \"\".join(f\" ({NUMW.get(len(fb_nc_part) + len(ps), str(len(fb_nc_part) + len(ps))).lower()} with \"\n"
         "                     f\"a yes to question {QNUM[q]}: also {fb_and(ps)})\" for q, ps in fb_nc_qs.items())\n"
         "# check 16, K5: 'would leave', and only for a check not yet run at the stop\n")
page_rep("M10c ends", "              + (\", if not yet run, waiting for the test profile's raise, apart from its Settings step.\"\n"
         "                 if len(fb_nc_part) == 1\n"
         "                 else \", if not yet run, waiting for the test profile's raise, apart from their Settings steps.\"))\n",
         "              + (\", if not yet run, waiting for the test profile's raise, apart from its Settings step\"\n"
         "                 if len(fb_nc_part) == 1\n"
         "                 else \", if not yet run, waiting for the test profile's raise, apart from their Settings steps\")\n"
         "              + fb_nc_qtxt + \".\")\n")
NC_Q = [e for e in FB["not_tried"] if e.get("only_with") and e["item"] in t["never_cut_ids"]]
assert [(e["item"], e["only_with"]) for e in NC_Q] == [("R4-02", "Q2")], NC_Q
# (g) question 6 on the page ('Changes on your PC', Q9) and the plan's Q9
setl(PQ["Q9"]["list"], 2, "the folder C:\\FrTest itself",
     "the folder C:\\FrTest itself, and C:\\FrTest\\home2 inside it if a second Windows test profile is made",
     "owner Q9.list", None, owner=True)
setl(PQ["Q9"]["list"], 4, "Windows Credential Manager entries named forerunner-step4",
     "Windows Credential Manager entries named forerunner-step4 and forerunner-step4nogit, and forerunner-step4b if a "
     "second Windows test profile is made", "owner Q9.list", None, owner=True)
rep(Q["Q9"], "question", "Credential Manager entries under forerunner-step4;",
    "Credential Manager entries under forerunner-step4 and forerunner-step4nogit (R6-W03), and forerunner-step4b with "
    "C:\\FrTest\\home2 only after a yes at R6-W16b's stop-and-ask;", "questions[Q9]")
# (h) the header and the Time question: 14.5 h of fixes, 12 h of them already done
FIX_DONE_H = sum(f_["hours"] for f_ in p["pre_step4_fixes"] if f_["status"].startswith("done"))
assert FIX_DONE_H == 12.0 and t["hours_fixes"] == 14.5
rep(PQ["Q10"], "question", "about 44.75 hours of runs and 14.5 hours of fixes first, plus",
    "about 44.75 hours of runs and 14.5 hours of fixes first, 12 hours of them already done, plus", "owner Q10", None,
    owner=True)
rep(Q["Q10"], "question", "(about 44.75 h of runs and 14.5 h of fixes before the runs that need them)",
    "(about 44.75 h of runs and 14.5 h of fixes before the runs that need them, 12 h of them already done: R0-10, "
    "R0-15 and R0-16; R0-17's 2.5 h is in progress)", "questions[Q10]")
page_rep("M10h fix_done", "fix_hours = float(T.get(\"hours_fixes\") or sum(float(f.get(\"hours\", 0) or 0) for f in fixes))\n",
         "fix_hours = float(T.get(\"hours_fixes\") or sum(float(f.get(\"hours\", 0) or 0) for f in fixes))\n"
         "# check 18, M10h: the fixes already done (plan.pre_step4_fixes[].status); each plain card says its status\n"
         "FIX_STATUS = {f[\"id\"]: f.get(\"status\", \"\") for f in plan.get(\"pre_step4_fixes\", [])}\n"
         "fix_done = sum(float(f[\"hours\"]) for f in plan.get(\"pre_step4_fixes\", []) if FIX_STATUS[f[\"id\"]].startswith(\"done\"))\n"
         "for f in pf:\n"
         "    assert FIX_STATUS.get(f[\"id\"]) and FIX_STATUS[f[\"id\"]] in f[\"why\"], (\"a fix card does not say its status\", f[\"id\"])\n")
page_rep("M10h header", "of session time: {hours_runs:g} h of runs plus {fix_hours:g} h of fixes first</span>",
         "of session time: {hours_runs:g} h of runs plus {fix_hours:g} h of fixes, {fix_done:g} h of them already "
         "done</span>")

# =====================================================================================================================
# gen_page.py: M4 (the line above R6-W16b), M5 and M6 (the Windows money rule and stop-and-ask), M7 (never-cut)
# =====================================================================================================================
page_rep("M4 PRE", "def runs_detail():\n",
         "# check 18, M4: a line shown above a check in its run (owner/plain-runs.json before_check); each names a later\n"
         "# check of the same run by its owner title\n"
         "PRE = pr.get(\"before_check\", {})\n"
         "def _pre_title(x):\n"
         "    return re.sub(r\"\\s*\\((?:optional|only with your yes)\\)$\", \"\", lines[x][\"title\"])\n"
         "\n\n"
         "for _i, _s in PRE.items():\n"
         "    _ids = next(r for r in runs if r[\"id\"] == by_id[_i][\"run\"])[\"item_ids\"]\n"
         "    assert any('\"' + _pre_title(x) + '\"' in _s for x in _ids[_ids.index(_i) + 1:]), \\\n"
         "        (\"a before-check line names no later check of its run\", _i)\n"
         "\n\n"
         "def runs_detail():\n")
page_rep("M4 loop", "        out.extend(item_line(i) for i in ids)\n",
         "        for i in ids:\n"
         "            if i in PRE:\n"
         "                out.append(f'<li class=\"pre\"><p>{E(PRE[i])}</p></li>')\n"
         "            out.append(item_line(i))\n")
page_rep("M4 css", ".its{list-style:none;padding:0;margin:8px 0 0}\n",
         ".its{list-style:none;padding:0;margin:8px 0 0}\n"
         ".pre{padding:4px 0 4px 14px;margin:0 0 8px;border-left:3px dashed var(--rule)}"
         ".pre p{margin:0;font-size:15px;color:var(--mute)}.fbw{max-width:70ch}\n")
page_rep("M6 assert", "assert any(\"cannot be confirmed\" in s and \"second fresh Windows test profile\" in s for s in "
         "WIN_RUN[0].get(\"stops\", [])), \\\n    \"the Windows run's stops do not say what a failed raise means\"\n",
         "assert any(\"cannot be confirmed\" in s and \"second Windows test profile\" in s and \"second, shorter window\" in s\n"
         "           for s in WIN_RUN[0].get(\"stops\", [])), \"the Windows run's stops do not say what a failed raise means\"\n"
         "# check 18, M5: if the monthly-cap check is cut for money, CHF 12 is set from the start (set-up and click 6)\n"
         "assert \"cut for money\" in WIN_RUN[0][\"setup\"] and any(\"If that check was cut for money, set CHF 12 here \"\n"
         "                                                        \"instead.\" in c for o in plan[\"windows\"][\"options\"]\n"
         "                                                        if o.get(\"id\") == \"A\" for c in o[\"owner_clicks\"])\n")
page_rep("M5 M6 win_line",
         "win_line += (f' The first paid check there is \"{win_first}\": the cap starts at CHF 0.30 and its raise to CHF 12 '\n"
         "             \"sets the cap for the rest of the Windows run. If that raise cannot be confirmed on your PC, I stop and \"\n"
         "             \"ask you: with a yes, a second fresh Windows test profile carries on the paid Windows checks; with a no, \"\n"
         "             \"they wait until a fix makes the raise work, and those not run by the hand-over are reported as not \"\n"
         "             \"tried.\")\n",
         "win_line += (f' The first paid check there is \"{win_first}\": the cap starts at CHF 0.30 and its raise to CHF 12 '\n"
         "             \"sets the cap for the rest of the Windows run. If that check was cut for money, the cap is set to \"\n"
         "             \"CHF 12 at the start instead. If that raise cannot be confirmed on your PC, I stop and ask you. With \"\n"
         "             \"a yes, you type the key and the test token once more, in the second Windows test profile, and the \"\n"
         "             \"paid Windows checks go on there. With a no, the paid Windows checks wait for a fix; then they need \"\n"
         "             \"a second, shorter window at your PC with the fixed build installed, or they are reported as not \"\n"
         "             \"tried. The free Windows checks run either way.\")\n")
page_rep("M7 win_nc_line", "owner_minutes = plain(T.get(\"owner_minutes\", \"\"))\n",
         "# check 18, M7: the never-cut Windows checks that a no at the Windows stop-and-ask holds back\n"
         "WIN_NC_PAID = [x for x in WIN_PAID[1:] if x in never_ids]\n"
         "assert WIN_NC_PAID == [\"R6-W02\", \"R6-W16\"], WIN_NC_PAID\n"
         "win_nc_line = (f'If the Windows raise fails and you say no, the never-cut check \"{fb_title(\"R6-W16\")}\" and the '\n"
         "               f'paid step of the Windows setup check, \"{fb_title(\"R6-W02\")}\", also wait for the fix, and are '\n"
         "               'reported as not tried if the fix comes too late; with a yes, they run on the second Windows test '\n"
         "               'profile.')\n"
         "owner_minutes = plain(T.get(\"owner_minutes\", \"\"))\n")
page_rep("M7 template", "<p class=\"fbl\">{E(fb_nc_line)}</p>\n",
         "<p class=\"fbl\">{E(fb_nc_line)}</p>\n<p class=\"fbw\">{E(win_nc_line)}</p>\n")

# ---- M11: if_no.runs_anyway in the rule's order (check 17 moved R6-W16b and left this list in the old order;
# same 47 members, so no count and no text changes)
assert sorted(NO_ANYWAY) == sorted(NO["runs_anyway"]) and NO_ANYWAY != NO["runs_anyway"]
setv(NO, "runs_anyway", list(NO["runs_anyway"]), list(NO_ANYWAY), "totals.fallback_if_asked.if_no")

# ---- M11: R2-04's first budget line in the words a fixed pattern understands (no model call; the old words went to
# the model: packages/commands/src/intent.ts:1088-1115, packages/runtime/src/conversation/agent.ts:1625-1638)
rep(I["R2-04"], "method", "Chat: 'set this project's budget to CHF 0.30' -> Yes.",
    "Chat: 'set the project budget to 0.30 CHF' -> Yes (a fixed pattern, so no model call).", "items[R2-04]")
