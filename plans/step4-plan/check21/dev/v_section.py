# check 21: fix20's record stays as fix20 wrote it; its code lines and lists still hold
V20_B = V_B["v4_fix20"]
assert (V20_B["o1_code"], V20_B["o2_code"], V20_B["o3_code"], V20_B["o5d_code"]) == (O1_CODE, O2_CODE, O3_CODE, O5D_CODE)
assert LISTS20 == V20_B["lists"], "check 20's lists no longer hold"
assert p["verification"]["v4_fix20"] == V20_B
assert list(p["verification"])[-3:] == ["v4_fix18", "v4_fix19", "v4_fix20"]
# every check of the replayed rounds that no longer holds is a change check 20 made (its applied list names it)
W20 = [a_["where"] for a_ in V20_B["applied"]]
ASSERT_TAG_WHERE = {
    'fix20 start: NO_80 in I["R2-05"]["bar"]': "items[R2-05].bar",
    "fix18 assert: '(R2-04 judges those words)' in I[x_]['bar']": "items[R2-05].bar",
    "fix18 assert: 'Windows: no new task starts' in ROW80['how']": "owner coverage.rows[80%].how",
    'fix19 assert: {f_["id"]: f_["status"] for f_ in p["pre_step4_fixes"]} == FIX_STATUS19':
        "pre_step4_fixes[R0-10].status",
    'fix19 assert: s_ in PF[x_]["why"]': "owner plain-fixes[R0-10].why",
    "gen_page.py (N3 route)": "gen_page.py (O2 route)",
}
assert "items[R2-06].bar" in W20  # the second '(R2-04 judges those words)' check is R2-06's bar
for tag_ in GONE_START21 + GONE18_BY_20 + GONE19_BY_20 + GONE20_IN_20:
    assert ASSERT_TAG_WHERE.get(tag_, tag_) in W20, tag_
# ---------- check 21: the verification record ----------
P1_CODE = [
    "Read-only in /home/user/Forerunner on 21 Dec (no other git command): git -C /home/user/Forerunner rev-parse HEAD "
    "printed " + WORK20 + "; git -C /home/user/Forerunner status --porcelain printed nothing.",
    "The three live files are there, dated 21 Dec 09:41: tests/live/src/calibration-sets.ts (2283 bytes), "
    "tests/live/test/live-8-critic-skills.live.test.ts (8625 bytes), tests/live/test/live-9-coder-evals.live.test.ts "
    "(8027 bytes).",
    LOG010_21 + ": head " + WORK20 + ", start 2026-12-21T09:41:49Z; pnpm install 'Done in 856ms using pnpm v10.28.0', "
    "install exit 0; vitest v4.1.12: 'Test Files 14 passed | 6 skipped (20)', 'Tests 106 passed | 25 skipped (131)', "
    "Duration 46.45s; live exit 0; end 2026-12-21T09:42:37Z.",
    "Choice: R3a's commands keep cd /home/user/Forerunner; R3a-01's start condition checks HEAD and a clean status "
    "before any call of R3a, else R3a stops before any call; runs[R3a].setup names the same check.",
]
P2_CODE = [
    "/tmp/frbench/step4/ids.json (written_at 2026-12-21T09:22:29Z): commit " + COMMIT20 + "; desktop_run " + DESKTOP20
    + " (head_sha equal to the commit, conclusion success); artifacts desktop-ubuntu-22.04 id 17415181945 (digest "
    "sha256:1b42897c...) and desktop-windows-latest id 17415110907 (digest sha256:18f67b5e...), each local zip's sha256 "
    "equal to its digest; installers .deb 16467db0..., .AppImage 3c77db6e..., .msi 30d60a0e... "
    "(Forerunner_1.0.4_x64_en-US.msi); linux_install: installed_deb_is_desktop_ubuntu_member true, "
    "deb_md5sums_equal_installed_md5sums true, dpkg_verify_clean true, the earlier build-ubuntu zip not used; harness "
    + WORK20 + " with CI run " + WORK20_CI + " (11 of 11 check runs success).",
    "/tmp/frbench/step4/logs/r0-01-identity.txt: grep -c 'Use git only to read' 1 (executor.ts:714-715 at 037648c9) and "
    "the U-115 and U-116 strings; r0-01-diff-src.txt: the 10 installed packages/*/src trees against git archive "
    "037648c9, rc=0 each; r0-01-installed-vs-deb.txt: dpkg --verify rc=0, md5sums equal (the correction at 09:17:43Z).",
    "/tmp/frbench/step4/logs/r0-01-self-test.json: ok true, 2.04 s, with voiceFolderNote 'Install Forerunner into a "
    "folder you can write to ...' (findings.md S4-F2, a finding for the fix phase).",
    "/tmp/frbench/step4/logs/r0-01-fr-doctor.txt and findings.md (09:23 UTC): '!! pnpm not found', '!! config run fr "
    "setup', 'ok container engine docker (daemon not reachable)', a second vault created; a .deb puts no fr command on "
    "PATH. df -h / on 2026-12-21T09:56:07Z: 9.0G available.",
    "R0-03: /tmp/frbench/step4/logs/ui-build.log (built from wt-s4-join at 037648c9 into /tmp/frbench/step4/ui-dist), "
    "00-proof4-20261221T092258Z.log, 00-proof4b-20261221T092314Z.log, guards4-20261221T092403Z.log; "
    "chromium-no-sandbox-flag-test.log: 'Running as root without --no-sandbox is not supported'.",
    "R0-11: backup-plan-files.sh's diff prunes step4/src*, step4/pkg-*, step4/*/ui-assets, ./step4/ids.json and "
    "./step4/*daemon*.json (docker, profile*, home*, api, ledger, dl, judge/dl, logs and ui-dist were already pruned); "
    "dry listing /tmp/frbench/step4/logs/r0-11-backup-dry-listing.txt; the script was not run. "
    "logs/secret-scan-2026-12-21.txt: a bare-prefix pattern lists 3 files (drive/lib4.cjs, smoke/ui-assets/"
    "asset-1b8447.txt, ui-dist/assets/index-Bb3uCdMQ.js: placeholders and redaction patterns); "
    "logs/secret-scan-r0-03.txt: the key-shaped scan lists 0 files.",
]
P3_CODE = [
    "apps/ui/src/shell/RunIndicator.tsx:38-42 ('Stop now': 'Stops the current task at once. It goes back to Ready; what "
    "it wrote so far stays in the folder.'); packages/runtime/src/daemon/server.ts:3125-3150 (POST /sessions/:id/stop: "
    "rt.kill.stop, the session ends, 'Stopped by you.').",
    "packages/runtime/src/session/runner.ts:2255-2260: a task moved while the session holds it does not end the session "
    "('the session goes on'), so a cancel without Stop now would let the small task start: hence Stop now first.",
    "apps/ui/src/lib/task-actions.ts:72, :113-114, :124-131 and apps/ui/src/pages/project/TasksTab.tsx:805 ('Cancel "
    "task'); server.ts:1942-1982 (:1953-1954 the transition, :1977-1978 the kill if running); "
    "packages/runtime/src/daemon/task-words.ts:75 (cancel from ready, needs_human, in_progress, ...), :76 (reopen only "
    "from cancelled); packages/commands/src/commands/task.ts:807-808 (withdrawCards).",
    "server.ts:1794-1822 (POST /projects/:id/tasks: a new task, no model call); compose.ts:1895-1902 (the caps' 60 s "
    "cache, hence the 65 s wait after the raise).",
    "packages/commands/src/commands/budget.ts:277-284 (a raise of the month's cap is high risk, a lowering medium); "
    "apps/ui/src/components/ChangeCardDialog.tsx:123 ('Confirm on this device'): setting the spend plus CHF 0.40 is a "
    "raise from the cap in force (CHF 0.30, or the spend plus CHF 0.30, both below it).",
    "packages/runtime/src/session/budget-card.ts:572-594, :636-645, :651, :652-662: the cap after a restart (the spend "
    "plus CHF 0.40) is one of check 20's named branches (O1); the new task's card keeps that cap (under CHF 1), so the "
    "relative reset reads it and the raise to CHF 12 wakes the task; the cancelled task's card is withdrawn and never "
    "woken. packages/runtime/src/session/budget-pause.ts:575-594: the 'too little to wrap up ... so it pauses and keeps "
    "its work' line.",
]
P6_CODE = [
    "Re-read in wt-s4-join (HEAD 037648c9) for check 21; every 80% quote matches: "
    "packages/runtime/src/session/stop-words.ts:123-133, :148-154, :170-172, :180-197, :200-202; "
    "packages/runtime/src/daemon/task-words.ts:1190-1192; packages/runtime/src/session/runner.ts:3532-3551, "
    ":6222-6234; packages/runtime/src/session/result.ts:488, :493-497, :509-511.",
]
DONE21 = {x_: I[x_]["method"].split("\n\n")[0] for x_ in ("R0-01", "R0-03", "R0-11")}
LISTS21 = {"fallback_if_asked.runs_anyway": [e["item"] for e in FB["runs_anyway"]],
           "fallback_if_asked.not_tried": [e["item"] for e in FB["not_tried"]],
           "fallback_if_asked.trigger ids": [ID_RE20.findall(tr_) for tr_ in FB["trigger"]],
           "if_no.waits": len(NO["waits"]), "if_no.runs_anyway": len(NO["runs_anyway"]),
           "never_cut_held_on_no": NO_HELD_NC, "coverage row 80%": ROW80["items"], "fix status": FIX_STATUS20,
           "r6_order": RUNS["R6"]["item_ids"], "build": [p["commit"], p["desktop_run"], p["ci_run"]],
           "work branch": [WORK20, WORK20_CI],
           "done before the runs (free parts)": ["R0-01", "R0-03", "R0-11", "R0-17"],
           "replayed checks that no longer hold": {"fix20 start": GONE_START21, "fix18": GONE18_BY_20,
                                                   "fix19": GONE19_BY_20, "fix20": GONE20_IN_20}}
assert {k: v for k, v in LISTS21.items() if k in LISTS20} == LISTS20
p["verification"]["v4_fix21"] = {
    "decisions": {
        "P1": "R3a's commands keep cd /home/user/Forerunner. R0-10's status records the free step of 21 Dec: the main "
              "checkout fast-forwarded locally to " + WORK20_SHORT + " (no push), pnpm install exit 0 and the offline "
              "live suite green (14 files passed, 6 skipped; 106 tests passed, 25 skipped). R3a-01's start condition: "
              "HEAD equals " + WORK20 + " and git status --porcelain is empty, else R3a stops before any call; "
              "runs[R3a].setup names " + WORK20_SHORT + " and that check (p1_code).",
        "P2": "R0-01 is done except its findings: status, steps, bar, evidence, sources and owner how/pass rewritten to "
              "the done state (status stays firm; the method opens 'Status (check 21): done ...', the owner how 'Done "
              "...'). fr doctor is dropped from the bar and the steps (a source-checkout tool; its four findings are in "
              "findings.md for the fix phase); the bar lists what held and says its one note is the known voice-folder "
              "wording (S4-F2). The purge was not redone: the installed files are proven identical. R0-03's and "
              "R0-11's free parts are marked done the same way; R0-03 step 3 adds --no-sandbox and records the "
              "build from the clean 037648c9 checkout; R0-11's secret scan uses the key-shaped pattern or skips the "
              "app's own UI bundle copies, so '0 files' can be met (p2_code). No cost change.",
        "P3": "R6-W16b's restart: Stop now if the session still runs, cancel the research task, raise the month's cap "
              "to the spend plus CHF 0.40 ('Confirm on this device'; if it cannot be confirmed, stop and ask as for "
              "the raise to CHF 12, and that variant counts as not run, not failed), make a new task with the same "
              "text (the cancelled one stays cancelled), wait 65 s, Start. The task-budget form restarts the same way "
              "without a cap change. The cap then in force is one of check 20's branches, so O1's relative reset "
              "reads it (p3_code). The bar and evidence gain the restart; the owner how and pass stay true.",
        "P4": "R0-17: the projects-and-ledger clause and the Projects screenshot are 'n/a: installed before any run on "
              "fr-4'; its sha256 wording points to R0-01 (the artifact digests and the three installer sha256 values); "
              "the owner pass drops 'existing projects and spending records are unchanged'. R0-10's bar, method and "
              "owner pass drop 'if built', 'if written' and the branch name: live-8 and live-9 joined at "
              + WORK20_SHORT + " with the dry run and review done. R2-05 and R2-06: 'if another task was ready when "
              "the line was passed, record what was seen; the month's form is judged in R6-W16b'.",
        "P5": "The Run 1 plain line and the install coverage row start 'Check the installed build on Linux'; the page "
              "header (computed in gen_page.py), Q10 (plan and owner) and totals.hours_note say 'already done before "
              "the runs'; the 80% row ends 'the month's words show only on your PC, and not at all if money runs "
              "short' (29 words); R2-04's owner pass adds 'if the spending allows it (at least CHF 0.04)' (35 words).",
        "P6": "The 80% quotes re-read: they match (p6_code). Cheap nits fixed: desktop_run_note, overview.when and the "
              "calendar say R0-01's identity check and ids.json are done and that R3a runs from /home/user/Forerunner "
              "at " + WORK20_SHORT + "; runs[R0].plain says the three fixes were made and joined. Totals unchanged.",
    },
    "p1_code": P1_CODE, "p2_code": P2_CODE, "p3_code": P3_CODE, "p6_code": P6_CODE,
    "done_status": DONE21,
    "lists": LISTS21,
    "deviations": [
        "P2: R0-03's UI was built from the clean 037648c9 checkout wt-s4-join, not from a new worktree under "
        "/tmp/frbench/step4/src (disk); its bundle is byte-identical to the installed one. Step 1 and the status say so.",
        "P2: the Linux install from the earlier build-ubuntu zip is kept: its .deb is byte-identical to the "
        "desktop-ubuntu-22.04 member, dpkg --verify is clean and the md5sums lists are equal, so R0-01 did not purge "
        "and reinstall (no model call either way).",
        "P2: R0-11's secret scan: either the key-shaped pattern (a key prefix followed by 20 or more key characters) or "
        "the bare pattern with the app's own UI bundle copies (ui-dist, smoke/ui-assets) skipped; R0-06's exact-value "
        "check runs as well. The bar names both forms.",
        "P2: R0-01's disk figure (9.0G available) was read at 09:56 UTC, after the R0-01 window (09:13-09:26) and after "
        "the downloads; the bar's 'at least 8 GB free after the download' is met.",
        "P3: Stop now comes before the cancel, because a task moved while the session holds it does not end the session "
        "(runner.ts:2255-2260): without it the small task could start.",
    ],
    "applied": applied[:],
    "totals": "unchanged: planned 44.06, conditional 1.55, optional 3.35, optional_conditional 0.00, retries 5.00, "
              "planned_plus_reserve 65.61 (under USD 73), margin 7.39, outer 29.19; never-cut USD 24.55 (47 ids); every "
              "run unchanged. Hours 59.25 (runs 44.75, fixes 14.5, already done before the runs). Drafts 56; coverage "
              "counts and by_area unchanged. P3's restart adds no model call (p3_code).",
    "not_done_here": [
        "R0-09's method and bar and coverage feature S4-75 keep 'fr doctor': they are R0-09's AppImage and update "
        "checks, outside P2's R0-01 scope (R0-01's four fr doctor findings are in findings.md for the fix phase).",
        "runs[R6].stops and the windows facts keep their wording: still true after P3 (the restart is inside "
        "R6-W16b's method), and 'other runs' is kept unchanged this round.",
        "R3a-02, R3a-03 and R3a-06 keep 'a checkout of the work branch at 300fd2d7': true, since R3a-01's start check "
        "confirms /home/user/Forerunner is that checkout before any call.",
        "The other coverage rows' 'unless money runs short' (the cap rows) are not the 80% row and are true as written.",
        "pre_step4_fixes[R0-10].why keeps '(branch fix/s4-live8)': the branch the change was built on (history; the "
        "status says it is joined at 300fd2d7).",
        "The history in the verification records (v4_fix18 to v4_fix20) keeps 'branch fix/s4-live8', 'if built' and "
        "the older statuses as they were written.",
        "R0-09's draft step (2) still says 'before the purge in R0-01', but R0-01 did no purge (deviations): that "
        "update check now needs its own downgrade and reinstall, a procedure change beyond a cheap nit; R0-09 is a "
        "draft and its unsure already allows 'not tried'. Left for the lead.",
    ],
}
assert list(p["verification"])[-4:] == ["v4_fix18", "v4_fix19", "v4_fix20", "v4_fix21"]
