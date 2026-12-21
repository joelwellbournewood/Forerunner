assert {k: v for k, v in V22_NOW.items() if k != "applied"} == {k: v for k, v in V_B["v4_fix22"].items()
                                                               if k != "applied"}, "check 22's record no longer holds"
assert p["verification"]["v4_fix22"] == V_B["v4_fix22"]  # check 23: fix22's record stays as fix22 wrote it
assert list(p["verification"])[-5:] == ["v4_fix18", "v4_fix19", "v4_fix20", "v4_fix21", "v4_fix22"]
# every check of the replayed rounds that no longer holds because of check 22 is a change check 22 made (its applied
# list names it); a plain assert's tag is mapped to the field it read
W22 = [a_["where"] for a_ in V_B["v4_fix22"]["applied"]]
ASSERT_TAG_WHERE23 = {
    'fix20 start: YES_FIRST in FB["if_yes"]["rule"] and R205_HAND_NEW in m205_["method"] and R205_RAISE_NEW ':
        "items[R2-05].method",
    "fix18 assert: len(p['windows']['facts']) == 8 and p['windows']['facts'][7] == FACT7": "windows.facts[7]",
    "gen_page.py (M5 M6 win_line)": "gen_page.py (Q4 one rule)",
    'fix20 assert: NO_80_W16B20 in W16B["bar"]': "items[R6-W16b].bar",
    'fix21 assert: I["R3a-01"]["method"].startswith(R3A01_START21)': "items[R3a-01].method",
    'fix21 assert: W16B["bar"].endswith(W16B_BAR_ADD21)': "items[R6-W16b].bar",
    'fix21 assert: W16B["method"].index(W16B_RESTART21) < W16B["method"].index(W16B_EXTRA20)': "items[R6-W16b].method",
    'fix21 assert: "(branch fix/s4-live8)" in FIX010["why"]': "pre_step4_fixes[R0-10].why",
}
GONE_BY_22 = (GONE_START22[len(GONE_START21):] + GONE18_BY_22 + GONE19_BY_22 + GONE20_BY_22 + GONE21_BY_22
              + GONE22_IN_22)
assert len(GONE_BY_22) == 25 and set(ASSERT_TAG_WHERE23) <= set(GONE_BY_22)
for tag_ in GONE_BY_22:
    assert ASSERT_TAG_WHERE23.get(tag_, tag_) in W22, tag_
# ---------- check 23: the verification record ----------
S1_CODE = [
    "/tmp/frbench/step4/findings.md, the lines stamped 11:15:53Z and the CORRECTION lines at 11:26:39Z (second pass "
    "on /home/frp/fr-4-rehearsal2, no credential saved, GET /setup all false before each of 17 Starts): steps 10 and "
    "11 passed (2703 billing picks, all kind fake, driver loop); part (b): GET /projects/:id folder null and 'Nothing "
    "written yet.' before the first session, files dropped afterwards in the next run's baseline commit byte for byte.",
    "packages/runtime/src/daemon/fake-provider-shim.ts:5-6 ('echoes the last user message. Tests use the richer "
    "FakeProvider from testenv.'), :22 ('Echo: ...'); packages/runtime/src/cli/main.ts:582 ('an installed app has no "
    "testenv/'), :646-657, :672-683 (loadBench refuses '--provider bench' without the checkout's testenv/): so steps "
    "7, 8 and 14 cannot be done on the installed build and are first seen in the paid runs.",
    "packages/runtime/src/loop/repo-create.ts:114 (REPO_PROPOSAL_OPTIONS 'Create the repository', 'Not now'); "
    "packages/runtime/src/daemon/request-words.ts:1719-1720 (the card's title 'Create a repository for \"<name>\"?'): "
    "R0-14's driver presses only 'Not now'; the card needs a GitHub token, so it is first seen in the paid run.",
    "packages/runtime/src/wiring/billing-pick.ts:635-658, :778 (walk 1: any saved credential takes the coder off the "
    "stand-in; a subscription runs through the Agent SDK); findings.md 10:26:59Z: walk 1's /home/frp/.claude, "
    "/home/frp/.claude.json and /tmp/claude-30033 removed.",
]
S2_S3_CODE = [
    "packages/runtime/src/agent/sdk.ts:629-636: the subscription run's env is '...claudeCodeEnv(process.env, ...)' plus "
    "CLAUDE_CODE_OAUTH_TOKEN; :1679-1686: CLAUDE_CODE_RUN_ENV keeps PATH, PATHEXT, HOME, USERPROFILE, HOMEDRIVE, "
    "HOMEPATH: Claude Code runs with the person's own home folder, so it writes ~/.claude and ~/.claude.json there "
    "(on Linux /home/frp/.claude, /home/frp/.claude.json and /tmp/claude-30033, findings.md 10:26:59Z; on Windows "
    "%USERPROFILE%\\.claude and %USERPROFILE%\\.claude.json).",
    "No file in packages/ sets CLAUDE_CONFIG_DIR (grep: only packages/runtime/test/sdk-driver.test.ts:1069, :1171). "
    "sdk.ts:1729 'const HOST_CLAUDE_ENV = /^(CLAUDE|CCR_)/i;' and :1746 'if (HOST_CLAUDE_ENV.test(k)) continue;' drop "
    "it from the run's env; sdk-driver.test.ts:1171-1172 expects CLAUDE_CONFIG_DIR undefined there. So setting it on "
    "the PC would not keep the files apart (R6-W17's unsure); not planned.",
    "No model call: the before and after records are Test-Path, Get-FileHash, directory listings and findstr /m (names "
    "only); R7-03's removal is file deletion; R5c-23's scan is the existing exact-value scan over more paths.",
]
S4_CODE = [
    "windows.options[0].go_no_go (4): 'docker version --format \"{{.Server.Os}}\" prints linux'; '... Docker is not "
    "on Linux containers, or attaching fails too: route C'; windows.options[1].owner_clicks[2]: 'start Docker "
    "Desktop'. findings.md 10:05:06Z (R0-07): 'Docker is installed but not running.' on Linux. Nothing is installed "
    "or removed; no model call.",
]
S5_CODE = [
    "R6-W16b's 'too little to wrap up' step and its task-budget step now name the same restart: Stop now "
    "(packages/runtime/src/daemon/server.ts:3125-3150), Cancel task (server.ts:1942-1982), the raise of 'Monthly "
    "spending cap' to the spend plus CHF 0.40 (packages/commands/src/commands/budget.ts:277-284: a raise is high risk "
    "and asks 'Confirm on this device'), a new task (server.ts:1794-1822), the 65 s wait (compose.ts:1895-1902): no "
    "model call.",
    "packages/billing/src/caps.ts:239-242: finishAt = roundHalfUp(0.8 x cap) and 'finish_current' when projected >= "
    "finishAt. With spend S >= CHF 0.24 (80% of CHF 0.30) the new cap is S + 0.40, and 0.8 x (S + 0.40) > S for every "
    "S < CHF 1.60, so the new task's Start is below the raised cap's 80% line; the first Start runs under the CHF "
    "0.30 cap, so S stays far below CHF 1.60.",
]
S6_S7_CODE = [
    "Start dialog open after Start until 'Close', stop presses held in the browser (24.1 s, 17.5 s, 12.3 s; the first "
    "'Allow sessions again' about 28 s), chat 'add a task' with no read-back, 'Try again' with no confirm: findings.md "
    "11:15:53Z and 11:26:39Z; logs/g-10-chat-task-20261221T104931Z.log and ...105133Z.log. The UI's open event "
    "streams: apps/ui/src/api/sse.ts:242, :434, :508 (the cause is not proven). The New task dialog posts "
    "/projects/:id/tasks (server.ts:1794-1822): no model call.",
    "A linked local folder project opens no sandbox (docs/maintainers/sandbox.md:299-300) and its brief has no git "
    "read-only line (packages/runtime/src/session/executor.ts:697-699, GIT_READ_ONLY_BRIEF_LINE :714-715), so a folder "
    "project does not serve R3b-00, R3b-05, R3b-06 or R4-02: their projects stay app-made and are seeded after "
    "R3b-08's first run (USD 0.35, already in the conditional total).",
    "Timing a Stop press is reading two clock times (the press and the daemon's log line): no model call. No plan or "
    "owner text expected a read-back for chat 'add a task' or a confirm for 'Try again': nothing to correct beyond "
    "recording them in R0-04's status.",
]
S8_CODE = [
    "/tmp/frbench/step4/logs/r009-nokey-20261221T100935Z.log line 23: 'NO-KEY ANSWER (last agent line): " + NOKEY_QUOTE23
    + " Open Settings' ('Open Settings' is the button).",
    "Re-read in wt-s4-join (HEAD 037648c9) for check 23; every 80% quote in the plan matches: "
    "packages/runtime/src/session/stop-words.ts:123-133 (lineLimitWords), :148-154 (lineWayOut), :170-172 "
    "(lineSentence), :180-197 (outerLineLogText), :200-202 (lineStatusText); "
    "packages/runtime/src/daemon/task-words.ts:1190-1192 ('Waits: ... is past 80%'); "
    "packages/runtime/src/session/runner.ts:3532-3551, :6222-6234; packages/runtime/src/session/result.ts:488-490.",
    "/tmp/frbench/step4/logs/r0-10-main-checkout-094149.log (the newest and only one): lines 16-17 'Test Files 14 "
    "passed | 6 skipped (20)', 'Tests 106 passed | 25 skipped (131)'; line 8 'install exit 0', line 21 'live exit 0' "
    "(as R0-10's status already says).",
]
LISTS23 = dict(LISTS22)
LISTS23.update({
    "done before the runs (free parts)": ["R0-01", "R0-03", "R0-04", "R0-11", "R0-13", "R0-17"],
    "free parts done in part": {"R0-09": "parts (1) and (3)"},
    "drafts": len(p["draft_items"]),
    "replayed checks that no longer hold": {"fix20 start": GONE_START22, "fix18": GONE18_BY_22,
                                            "fix19": GONE19_BY_22, "fix20": GONE20_BY_22, "fix21": GONE21_BY_22,
                                            "fix22": GONE22_IN_22},
    "stop timing items": list(STOP_ITEMS23),
    "seeded after a first run (R3b-08)": ["R3b-00", "R3b-05", "R3b-06", "R4-02"],
    "r0-04 steps passed": "1-6, 9-13, 15, 16 and part (b)",
    "r0-04 steps first seen in the paid runs": [7, 8, 14],
})
assert LISTS23["drafts"] == 54 and "R0-04" not in p["draft_items"] and "R0-13" not in p["draft_items"]
assert all(I[x_]["status"] == "firm" for x_ in LISTS23["done before the runs (free parts)"])
p["verification"]["v4_fix23"] = {
    "decisions": {
        "S1": "R0-04's bar is scoped: '" + F2_23 + "' R0-04 is done (status firm; drafts 54): steps 1-6, 9-13, 15, 16 "
              "and part (b) passed on the stand-in; " + FIRST_PAID23 + " (echo stand-in; 'bench' needs testenv/); "
              "R0-14's driver is ready and its card is first seen in the paid run (R0-14's method and owner how). "
              "Every 'second free pass running' placeholder is replaced by the results (s1_code).",
        "S2": "The Windows subscription check writes Claude Code's own files in the owner's user folder: Q9's list of "
              "PC changes (plan and owner) names them; R6-W17's method, unsure and evidence and R6's setup name them; "
              "R6-W20 records before the check whether %USERPROFILE%\\.claude and .claude.json exist, .claude.json's "
              "sha256, listings of .claude's top level and its projects and sessions folders, a names-only findstr, "
              "and keeps a copy of .claude.json; after R6-W17 what changed is recorded; R7-03 removes only what the "
              "check added, never puts .claude.json back wholesale and shows the owner the kept copy; Q4's why (plan "
              "and owner) says the token is kept apart but these files are not. CLAUDE_CONFIG_DIR would not pass "
              "through claudeCodeEnv (s2_s3_code); not planned. No cost change.",
        "S3": "R5c-23 step (4)'s exact-value scan adds /home/frp/.claude, /home/frp/.claude.json, /tmp/claude-30033 and "
              "/tmp/tsx-30033; on the PC, R6-W17 runs R6-W02's names-only findstr over %USERPROFILE%\\.claude and "
              ".claude.json before and after the check (only a new match counts). Bars unchanged.",
        "S4": "R6-W07's 'before Docker Desktop is set up' path is gone; 'missing' is not tested on either machine "
              "(Docker is installed on both; showing it would mean removing Docker), in R6-W07, R0-07's method, bar "
              "and evidence, R0-07's owner how and the sandbox coverage row. If Docker Desktop is absent or not "
              "running at route A's go/no-go, the go/no-go's rule applies (test (4) must print linux, else route C, "
              "whose click 3 starts Docker Desktop); nothing is installed (s4_code). No cost change.",
        "S5": "R6-W16b's task-budget restart uses the 'too little to wrap up' restart's steps: Stop now if it runs, "
              "Cancel task, the cap raised to the spend plus CHF 0.40 ('Confirm on this device'; the one rule if not "
              "confirmed), a new task with the same text, wait 65 s, Start; 'without a cap change' is gone and 'as "
              "the step below says' is true. The branch where the first Start spent CHF 0.24 or more is covered "
              "(s5_code). Owner how: one meaning of 'start again' (R6-W12's how now says 'open the app again').",
        "S6": "R0-03's bar, R0-04's step 3 and R0-03's owner pass: '" + UNAIDED23 + "'. R0-03's method and R0-04's "
              "status record that some rehearsal tasks were added with the Tasks tab's New task dialog (no model "
              "call).",
        "S7": "(a) The seven paid items that press a Stop control (" + ", ".join(STOP_ITEMS23) + ") record the time "
              "from each press to the daemon's matching log line, in the real window on Linux (xdotool on Xvfb :99) "
              "and on the PC (R5b-04 runs on the bench, which has no app window: marked as a browser time); more than "
              "5 s is a finding. (b) The app-made projects (R3b-00, R3b-05, R3b-06, R4-02) are seeded after one first "
              "run, R3b-08's one-line task (a folder project opens no sandbox and has no git read-only line, so it "
              "does not serve); R3b-08's USD 0.35 is already in the conditional total, so the totals do not change. "
              "(c) chat 'add a task' adds at once, no read-back; (d) 'Try again' has no confirm: no text expected "
              "either; both are recorded in R0-04's status. (e) The Start dialog is closed with 'Close' before any "
              "run-bar click (R0-03 step 7 and each stop-timing item) (s6_s7_code).",
        "S8": "Nits: R0-09's no-key answer quoted word for word; S4-75 out of R0-09's covers and R0-09 out of S4-75's "
              "items, with the note that fr doctor has no step 4 item; the AppImage row says it ran unpacked and a "
              "double-click start was not tried; R6-W16b's How line; the Linux stop-and-ask paragraph says the cap "
              "check then fails and is reported as a finding; the PC's CHF 12 sentence names the cut case; 'the step "
              "P profile' everywhere on the page; done coverage rows start 'Done:'; R0-02 names every throwaway "
              "profile, and run R0's setup records /home/frp/.claude* before its first paid call on fr-4. The 80% "
              "quotes re-read: unchanged (s8_code).",
    },
    "s1_code": S1_CODE, "s2_s3_code": S2_S3_CODE, "s4_code": S4_CODE, "s5_code": S5_CODE, "s6_s7_code": S6_S7_CODE,
    "s8_code": S8_CODE,
    "lists": LISTS23,
    "deviations": [
        "S2 (c): the copy of .claude.json is kept in C:\\FrTest\\backup (where the plan already keeps copies of the "
        "owner's own files), not in C:\\FrTest\\logs, which 9-collect.cmd zips and sends to this session; the "
        "before-record (names and hashes only) is in C:\\FrTest\\logs.",
        "S3: on the PC the scan is R6-W02's names-only findstr, run by R6-W17 over %USERPROFILE%\\.claude and "
        ".claude.json before and after the check; a match that was there before (his own Claude Code's sign-in) does "
        "not count, a new one is a finding.",
        "S7 (b): R3b-08 stays 'conditional' (its condition now names the app-made projects that need given files), "
        "although it is now expected for watch-check-c and gen-site; moving it to planned would show planned 44.41 "
        "and conditional 1.20 with the same planned_plus_reserve 65.61. Left as is so the totals do not change.",
        "S7 (a): R5b-04 runs on the bench (a browser page, no app window), so its time is marked as a browser time.",
        "S8 page[9]: the rows marked 'Done:' are the install, AppImage and 'Set up later' rows (every item, or the "
        "row's part, done); no row is only part done, so 'Part done:' is used nowhere.",
        "S1: R0-14's method and owner how say its driver is ready and the card is first seen in the paid run.",
    ],
    "applied": applied[:],
    "totals": "unchanged: planned 44.06, conditional 1.55, optional 3.35, optional_conditional 0.00, retries 5.00, "
              "planned_plus_reserve 65.61 (under USD 73), margin 7.39, outer 29.19; never-cut USD 24.55 (47 ids); every "
              "run unchanged. Hours 59.25 (runs 44.75, fixes 14.5). Drafts 54 (R0-04 done); coverage counts and "
              "by_area unchanged. S1-S8 add no model call (s2_s3_code, s5_code, s6_s7_code).",
    "not_done_here": [
        "R7-03's Linux list of profiles to delete still says 'fr-4-rehearsal, fr-4-nokey and the AppImage and scratch "
        "profiles made in step 4' (it covers fr-4-rehearsal2, fr-4-vault, fr-4-appimage and fr-4smoke as scratch "
        "profiles); page[10] names R0-02 only.",
        "The history in the verification records (v4_fix18 to v4_fix22) keeps the older words as they were written.",
    ],
}
assert list(p["verification"])[-6:] == ["v4_fix18", "v4_fix19", "v4_fix20", "v4_fix21", "v4_fix22", "v4_fix23"]
