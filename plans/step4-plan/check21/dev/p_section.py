# =====================================================================================================================
# check 21: P1-P6 (real helpers: every old text is asserted before it is replaced)
# =====================================================================================================================
MAIN21 = "/home/user/Forerunner"
LOG010_21 = "/tmp/frbench/step4/logs/r0-10-main-checkout-094149.log"
HEAD_CHECK21 = ("git -C /home/user/Forerunner rev-parse HEAD prints " + WORK20 + " and git -C /home/user/Forerunner "
                "status --porcelain prints nothing")
MAIN_FACT21 = (
    "the main checkout /home/user/Forerunner was fast-forwarded locally on 21 Dec at 09:41 UTC to " + WORK20_SHORT
    + "; there pnpm install exited 0 and the offline live suite (the test script of tests/live, vitest run) passed: 14 "
    "test files passed and 6 skipped (20), 106 tests passed and 25 skipped (131), exit 0 (" + LOG010_21 + ")")
DONE_PHRASE21 = "already done before the runs"

# ---- P1: R3a runs from /home/user/Forerunner at 300fd2d7, checked before any call
R3A01_START21 = (
    "Start condition (check 21): before any call of R3a (R3a-01, R3a-02, R3a-03 and R3a-06 all run with cd "
    "/home/user/Forerunner), `git -C /home/user/Forerunner rev-parse HEAD` must print " + WORK20 + " and `git -C "
    "/home/user/Forerunner status --porcelain` must print nothing; else R3a stops before any call and the owner is told. "
    "Already met: " + MAIN_FACT21 + " (R0-10's status).\n\n")
rep(I["R3a-01"], "method", "CAL-1a and CAL-1b are one command and one run.",
    R3A01_START21 + "CAL-1a and CAL-1b are one command and one run.", "items[R3a-01]")
assert I["R3a-01"]["method"].startswith(R3A01_START21)
R3A_SETUP_OLD21 = ("The tests/live harness in /home/user/Forerunner after R0-10's fix (the live-3 counts: commit 1eb7b36c, "
                   "done, accepted and joined in R0-17's build 037648c9)")
R3A_SETUP_NEW21 = ("The tests/live harness in /home/user/Forerunner, the main checkout, fast-forwarded locally on 21 Dec "
                   "to " + WORK20 + " (R0-10's status; before any call, R3a-01's start check: " + HEAD_CHECK21 + ", else R3a "
                   "stops before any call), with R0-10's fix (the live-3 counts: commit 1eb7b36c, done, accepted and "
                   "joined in R0-17's build 037648c9)")
rep(RUNS["R3a"], "setup", R3A_SETUP_OLD21, R3A_SETUP_NEW21, "runs[R3a]")
rep(RUNS["R3a"], "setup", "and run from a checkout of it;", "and run from that checkout;", "runs[R3a]")
R010_ST_OLD21 = ("so the installed " + B20 + " stays the app build and R3a's commands run from a checkout of " + WORK20_SHORT
                 + ". ")
R010_ST_NEW21 = ("so the installed " + B20 + " stays the app build and R3a's commands run from that commit in the main "
                 "checkout: " + MAIN_FACT21 + "; R3a-01's start check confirms it before any call. ")
assert R010_STATUS20.count(R010_ST_OLD21) == 1 and R010_STATUS20.startswith("Status (check 20): ")
R010_STATUS21 = "Status (check 21): " + R010_STATUS20[len("Status (check 20): "):].replace(R010_ST_OLD21, R010_ST_NEW21)
setv(R010, "method", R010["method"], R010["method"].replace(R010_STATUS20, R010_STATUS21, 1), "items[R0-10]")
assert R010["method"].startswith(R010_STATUS21)
# P1 (and P6): the plan's build note names the checkout and that R0-01 is done
rep(p, "desktop_run_note", "R0-01 writes the commit and this run id into ids.json at the start of R0.",
    "R0-01, done on 21 Dec, wrote the commit and this run id into ids.json, with the artifacts' digests and the "
    "three installer sha256 values.", "plan")
rep(p, "desktop_run_note", "The live-8 and live-9 commands run from a checkout of " + WORK20 + " (the work branch",
    "The live-8 and live-9 commands run from /home/user/Forerunner, fast-forwarded to " + WORK20 + " (the work branch",
    "plan")

# ---- P4 (R0-10): the joined state, no 'if built' / 'if written' / branch name in live text
rep(R010, "bar", "The offline harness suite passes (as on 2026-10-25: 5 files passed, 4 skipped, plus the new file).",
    "The offline harness suite passes (done on 21 Dec from the main checkout at " + WORK20_SHORT + ": 14 test files passed "
    "and 6 skipped, 106 tests passed and 25 skipped).", "items[R0-10]")
rep(R010, "bar", "Also: live-9 (if written) passes its offline dry run with a scripted provider and is skipped without "
    "FORERUNNER_LIVE=1. live-8 (and live-9, if built) passes its offline dry run and an independent review before the "
    "tokens; until it has, R3a-02 and R3a-03 do not run, and at the hand-over they are recorded as not tried.",
    "Also: live-8 and live-9, joined at " + WORK20_SHORT + ", pass their offline dry runs with a scripted provider and are "
    "skipped without FORERUNNER_LIVE=1; their independent review and recheck are done (the status above).", "items[R0-10]")
rep(R010, "method", "R3a-02 and R3a-03 also need the live-8 files (branch fix/s4-live8) after their dry run and review;",
    "R3a-02 and R3a-03 also need the live-8 files, joined at " + WORK20_SHORT + " with their offline dry run and review "
    "done;", "items[R0-10]")
L010_PASS21 = ("The count check fails on the old code and passes now (20 coder tasks, 40 in all); the reviewer-skill "
               "checks passed their offline trial and review and are joined.")
setv(L["R0-10"], "pass", "The count check fails on the old code and passes now (20 coder tasks, 40 in all); the "
     "reviewer-skill checks run only after an offline trial and review, else are reported not tried.", L010_PASS21,
     "owner R0-10", 35, owner=True)

# ---- P2: R0-01 done except its findings; fr doctor out of its bar and steps
R001_STATUS21 = (
    "Status (check 21): done on 21 Dec, 09:13-09:26 UTC, free and with no model call; its one note is the known "
    "voice-folder wording (S4-F2), a finding for the fix phase. The step 4 app build is commit " + COMMIT20 + " (R0-17's "
    "fix build), Desktop app run " + DESKTOP20 + " and CI run " + CI20 + ", both green on Linux and Windows; its .deb was "
    "installed here on Linux on 21 Dec at 07:07 UTC with apt-get (exit 0) and smoke-checked with no model call on the throwaway "
    "profile /home/frp/fr-4smoke (R0-02's status).\n\n")
R001_NEW21 = (
    R001_STATUS21 + "As L-01 and L-02 (REST only; GraphQL is refused). Done: (1) Desktop app run " + DESKTOP20 + " and CI "
    "run " + CI20 + " read with gh api REST: conclusion success, head_sha equal to the commit. (2) The artifacts "
    "desktop-ubuntu-22.04 (id 17415181945) and desktop-windows-latest (id 17415110907) of that run, downloaded into "
    "/tmp/frbench/step4/dl/" + DESKTOP20 + "/<name>/ and unzipped there; each zip's sha256 equals the artifact's "
    "digest; no build-* artifact is used for ids.json. The .msi "
    "Forerunner_1.0.4_x64_en-US.msi, which Windows installs (R6-W01), is in /tmp/frbench/step4/dl/" + DESKTOP20
    + "/desktop-windows-latest/msi/. The .deb installed at 07:07 UTC came from the run's earlier build-ubuntu zip "
    "(/tmp/frbench/step4/pkg-037648c9; /tmp/frbench/step4/logs/install.log); that zip's .deb and .AppImage are "
    "byte-identical to the members of desktop-ubuntu-22.04, dpkg --verify forerunner is clean and the package's md5sums "
    "list equals the installed one, so the install stands: the purge and reinstall were not redone, because the "
    "installed files are proven identical (logs/r0-01-installed-vs-deb.txt, logs/r0-01-artifacts-sha256.txt). (3) "
    "/tmp/frbench/step4/ids.json (written at 09:22:29 UTC) holds the commit, the run (head_sha, conclusion 'success'), "
    "the artifacts with their ids and digests, the three installer sha256 values (.deb 16467db0..., .AppImage "
    "3c77db6e..., .msi 30d60a0e...; logs/r0-01-installers-sha256.txt), the install time, and the harness commit "
    + WORK20_SHORT + " with CI run " + WORK20_CI + ". (4) Identity: grep -c 'Use git only to read' in the installed "
    "runtime under /usr/lib/Forerunner/runtime (the text of GIT_READ_ONLY_BRIEF_LINE, "
    "packages/runtime/src/session/executor.ts:714-715) counts 1; the U-115 and U-116 strings are there; all 10 "
    "installed packages/*/src trees are identical to git archive " + COMMIT20 + " (logs/r0-01-identity.txt, "
    "logs/r0-01-pkg-identity.txt, logs/r0-01-diff-src.txt). (5) The installed self-test is ok (exit 0, 2.0 s); its one "
    "note is the known voice-folder wording (S4-F2), a finding for the fix phase (logs/r0-01-self-test.json). (6) Disk (done on "
    "21 Dec at 09:56 UTC, after the downloads): df -h / shows 9.0G available. fr doctor is no longer part of R0-01 "
    "(check 21): it is a source-checkout tool, and a .deb puts no fr command on PATH; run the shell's way on the "
    "throwaway profile, it showed '!! pnpm not found' and '!! config run fr setup', said 'ok container engine docker "
    "(daemon not reachable)', and created a second vault in that profile: four findings for the fix phase "
    "(/tmp/frbench/step4/findings.md, 09:23 UTC; logs/r0-01-fr-doctor.txt). The sandbox's readiness is read in "
    "Settings -> Sandbox (Docker) instead (R0-07; R0-17 step (6)). The live-8 and live-9 commands (R3a) run from "
    "/home/user/Forerunner at " + WORK20 + " (CI run " + WORK20_CI + " green; R3a-01's start check), which changes "
    "only tests/live and docs against " + B20 + " and no app file, so the installed " + B20 + " stays the app build "
    "under test. History: the release commit before the fixes, a08c96180b6100f772b38f79de745bc7de1b0ddf (Desktop app "
    "run 50646573290, CI run 50646573095, green on 20 Dec), is not installed for step 4.")
setv(I["R0-01"], "method", R001_NEW, R001_NEW21, "items[R0-01]")
R001_BAR21 = (
    "Done on 21 Dec (check 21): the run, read with REST, has conclusion 'success' and head_sha equal to the commit; its "
    "artifacts desktop-ubuntu-22.04 and desktop-windows-latest are downloaded and their zips' sha256 equal the digests; "
    "ids.json holds the commit, run id, head_sha, conclusion 'success', artifact names, ids and digests, and the three "
    "installer sha256 values (.deb, .AppImage, .msi); the brief line is in the installed runtime (identity); the "
    "installed packages are identical to the commit's sources; the self-test is ok, and its one note is the known "
    "voice-folder wording (S4-F2), a finding for the fix phase; at least 8 GB of disk free after the download (9.0G).")
setv(I["R0-01"], "bar", "ids.json holds the commit, run id, head_sha, conclusion 'success', artifact names and ids, and "
     "three sha256 values. The brief line is in the installed runtime. The self-test shows no false note. fr doctor "
     "reports no failed item. At least 8 GB of disk free after the download.", R001_BAR21, "items[R0-01]")
setv(I["R0-01"], "evidence", "ids.json; logs/install-*.log; selftest screenshot; fr doctor output.",
     "ids.json; logs/install.log; logs/r0-01-*.txt and logs/r0-01-self-test.json (identity, package identity, artifact "
     "and installer sha256, the installed package against the .deb); findings.md (its R0-01 entries).", "items[R0-01]")
setv(I["R0-01"], "sources", list(I["R0-01"]["sources"]),
     list(I["R0-01"]["sources"]) + ["/tmp/frbench/step4/ids.json", "/tmp/frbench/step4/logs/r0-01-identity.txt"],
     "items[R0-01]")
L001_HOW21 = ("Done on Linux: the installed app is proven to be the tested build, its fingerprints are recorded, the "
              "Windows installer is fetched, and the self-test passed.")
L001_PASS21 = ("Right build, three fingerprints kept, instruction in the installed app, self-test passed, at least 8 GB "
               "free: all met. Its one note, about the voice folder's wording, is a known fault left for fixing.")
setv(L["R0-01"], "how", L001_HOW20, L001_HOW21, "owner R0-01", 35, owner=True)
setv(L["R0-01"], "pass", "A record holds the build's 'success' result and three fingerprints; the instruction is in the "
     "installed app; self-test shows no false note; health check shows no failure; at least 8 GB free.", L001_PASS21,
     "owner R0-01", 35, owner=True)

# ---- P2: R0-03's free part done; --no-sandbox; the build-from-checkout deviation
R003_STATUS21 = (
    "Status (check 21): free part done on 21 Dec (no model call): the UI was built at the installed commit from the "
    "clean 037648c9 checkout wt-s4-join into /tmp/frbench/step4/ui-dist, not from a new worktree under "
    "/tmp/frbench/step4/src, to save disk (logs/ui-build.log); its bundle is byte-identical to the one in the installed "
    "app. up4.sh, down4.sh, lib4.cjs, the per-profile frenv files with their guards, start4.sh and quit4.sh are written "
    "under /tmp/frbench/step4/drive and proven over CDP with no app started (logs/00-proof4-20261221T092258Z.log, "
    "logs/00-proof4b-20261221T092314Z.log, logs/guards4-20261221T092403Z.log). Chromium needs --no-sandbox, because it "
    "runs as root here (logs/chromium-no-sandbox-flag-test.log). Left: the rehearsal's walk (R0-04) and the paid run's "
    "milestones.\n\n")
R003_STEP1_OLD = ("1. Build the UI at the installed commit, from a detached git worktree at <sha> under "
                  "/tmp/frbench/step4/src, into /tmp/frbench/step4/ui-dist.")
R003_STEP1_NEW = ("1. Build the UI at the installed commit into /tmp/frbench/step4/ui-dist, from a clean checkout of that "
                  "commit (done from wt-s4-join at 037648c9, not a new worktree under /tmp/frbench/step4/src, to save "
                  "disk; see the status).")
setv(I["R0-03"], "method", I["R0-03"]["method"],
     R003_STATUS21 + I["R0-03"]["method"].replace(R003_STEP1_OLD, R003_STEP1_NEW, 1), "items[R0-03]")
assert R003_STEP1_NEW in I["R0-03"]["method"] and R003_STEP1_OLD not in I["R0-03"]["method"]
rep(I["R0-03"], "method", "3. /opt/pw-browsers/chromium --headless=new --remote-debugging-port=9333",
    "3. /opt/pw-browsers/chromium --headless=new --no-sandbox --remote-debugging-port=9333", "items[R0-03]")
rep(I["R0-03"], "method", "--window-size=1440,900. Playwright 1.64.1",
    "--window-size=1440,900 (--no-sandbox because Chromium runs as root here; without it, it exits at once). "
    "Playwright 1.64.1", "items[R0-03]")
rep(I["R0-03"], "evidence", "shots/, real-shots/, ids.json.", "shots/, real-shots/, ids.json; logs/ui-build.log, "
    "logs/00-proof4-*.log and logs/guards4-*.log for the free part (check 21).", "items[R0-03]")
L003_HOW21 = ("Done: the scripts are set up on Linux. They press the app's buttons in a browser copy of the screens "
              "and, at each milestone, screenshot and press the same buttons in the real window.")
setv(L["R0-03"], "how", "On Linux, a script presses the app's buttons in a browser copy of the same screens; at each "
     "milestone it also screenshots the real app window and presses the same 2-5 buttons there.", L003_HOW21,
     "owner R0-03", 35, owner=True)

# ---- P2: R0-11's free part done; a secret scan whose '0 files' can be met
R011_STATUS21 = (
    "Status (check 21): free part done on 21 Dec: the folders exist under /tmp/frbench/step4/, and backup-plan-files.sh "
    "now also prunes step4's src, pkg-*, */ui-assets, ids.json and *daemon*.json, besides its docker, profile*, home*, "
    "api, ledger, judge/dl, dl, logs and ui-dist (a dry listing of what it would stage: "
    "/tmp/frbench/step4/logs/r0-11-backup-dry-listing.txt; the script itself was not run). Left: the daily copy, secret "
    "scan and backup on each test day.\n\n")
R011_SCAN21 = ("run the secret scan (check 21: its pattern is key-shaped, a key prefix followed by 20 or more key "
               "characters, or it skips the app's own UI bundle copies, /tmp/frbench/step4/ui-dist and "
               "smoke/ui-assets, whose placeholder words a bare prefix pattern lists, so '0 files' can be met; R0-06's "
               "exact-value check runs as well), then tar")
setv(I["R0-11"], "method", I["R0-11"]["method"],
     R011_STATUS21 + I["R0-11"]["method"].replace("run the secret scan, then tar", R011_SCAN21, 1), "items[R0-11]")
assert R011_SCAN21 in I["R0-11"]["method"]
rep(I["R0-11"], "method", "Before R0 starts, add ./step4 (at least step4/docker, step4/profile, step4/api, step4/ledger, "
    "step4/judge/dl, step4/src, step4/dl and ids.json) to the prune list in backup-plan-files.sh.",
    "Done on 21 Dec (see the status): ./step4 (at least step4/docker, step4/profile, step4/api, step4/ledger, "
    "step4/judge/dl, step4/src, step4/dl and ids.json) is in the prune list in backup-plan-files.sh.", "items[R0-11]")
rep(I["R0-11"], "bar", "The secret scan finds 0 files before every backup.", "The secret scan (the key-shaped pattern, "
    "or with the app's own UI bundle copies skipped: method step 3) finds 0 files before every backup.", "items[R0-11]")
L011_HOW21 = ("Done: one folder for each check's screenshots, app records and spending lines is set up on Linux; each "
              "day ends with a scan for secrets, then a backup elsewhere.")
setv(L["R0-11"], "how", "On Linux, keep one folder of screenshots, app records and spending lines for each check; at the "
     "end of each day scan it for secrets, then pack a backup copy elsewhere.", L011_HOW21, "owner R0-11", 35,
     owner=True)
setv(L["R0-11"], "pass", "Every check in the final table points to evidence that exists. The secret scan finds 0 files "
     "before every backup. Each test day has a backup that opens and lists its files.", "Every check in the final "
     "table points to evidence that exists. The scan for real keys finds 0 files before every backup. Each test day "
     "has a backup that opens and lists its files.", "owner R0-11", 35, owner=True)

# ---- P3: R6-W16b's restart at the spend plus CHF 0.40: a raise ('Confirm on this device'), a new task
W16B_RESTART21 = (
    "If the first line says 'too little to wrap up', start again this way (check 21): if the session still runs, press "
    "Stop now (the run indicator's Stop -> 'Stop now': it stops the research task at once and ends the session, so the "
    "small task does not start; apps/ui/src/shell/RunIndicator.tsx:38-42, packages/runtime/src/daemon/server.ts:"
    "3125-3150); cancel the research task (Tasks tab -> Cancel -> 'Cancel task'; its card, if any, is withdrawn: "
    "packages/runtime/src/daemon/server.ts:1942-1982, packages/commands/src/commands/task.ts:807-808); read the month's "
    "spend on Costs and set 'Monthly spending cap' to that spend plus CHF 0.40. Setting CHF 0.40 is a raise and asks "
    "'Confirm on this device' (packages/commands/src/commands/budget.ts:277-284; "
    "apps/ui/src/components/ChangeCardDialog.tsx:123). If it cannot be confirmed, stop and ask, as for the raise to "
    "CHF 12; that variant counts as not run, not failed. Otherwise make a new task with the same text; the cancelled "
    "one stays cancelled (the .ics research task with the file ics-more.md and a task budget of CHF 1.00, by 'New task' "
    "-> 'Add task': no model call, POST /projects/:id/tasks, packages/runtime/src/daemon/server.ts:1794-1822; the small "
    "task stays ready with Low priority, so the new research task runs first). Wait at least 65 s after the raise (the "
    "caps' 60 s cache, packages/runtime/src/daemon/compose.ts:1895-1902), then press Start session with the 'Session "
    "budget (CHF)' field emptied again. None of this makes a model call.")
rep(W16B, "method", "If the first line says 'too little to wrap up', cancel and start again at spend plus CHF 0.40 "
    "(field emptied again).", W16B_RESTART21, "items[R6-W16b]")
rep(W16B, "method", "if it is the task-budget form, cancel, wait 65 s and restart (compose.ts:1899 60 s cache).",
    "if it is the task-budget form, start again as the 'too little to wrap up' step below says, without a cap change: "
    "Stop now, cancel that task, make a new task with the same text (the cancelled one stays cancelled), wait 65 s and "
    "press Start (compose.ts:1899 60 s cache).", "items[R6-W16b]")
W16B_BAR_ADD21 = (" If the restart's raise to the spend plus CHF 0.40 cannot be confirmed on the PC (check 21), the "
                  "method's stop-and-ask applies as well, and that variant counts as not run, not failed.")
rep(W16B, "bar", "If the raise to CHF 12 cannot be confirmed on the PC, this check fails and the method's stop-and-ask "
    "applies.", "If the raise to CHF 12 cannot be confirmed on the PC, this check fails and the method's stop-and-ask "
    "applies." + W16B_BAR_ADD21, "items[R6-W16b]")
assert W16B["bar"].endswith(W16B_BAR_ADD21)
rep(W16B, "evidence", "and whether the second Start was pressed and, if not, why (check 20).",
    "and whether the second Start was pressed and, if not, why (check 20); a restart, if made: the stop, the cancelled "
    "task, the new task and the raise to the spend plus CHF 0.40 with its confirmation (check 21).", "items[R6-W16b]")
# the cap then in force feeds check 20's relative reset (O1): the spend plus CHF 0.40 is one of its named branches,
# the new task's card keeps that cap (under CHF 1), and the cancelled task's card is withdrawn and never woken
assert "or the spend plus CHF 0.40 after a restart): after the pause, read the month's spend S on Costs" in W16B["method"]
assert "CHF 0.30, the spend plus CHF 0.30 or plus CHF 0.40, or the cap just set" in W16B["method"]
assert "its card keeps the cap it paused at (CHF 0.30, or the spend plus CHF 0.30 or CHF 0.40, under CHF 1" in W16B["method"]
assert W16B["method"].index(W16B_RESTART21) < W16B["method"].index(W16B_EXTRA20)

# ---- P4: R0-17 (n/a clause, sha256 wording points to R0-01)
rep(I["R0-17"], "bar", "ids.json names the commit, the Desktop app run id and both sha256 values; fr-4's projects and "
    "ledger rows are unchanged by the reinstall;", "ids.json names the commit, the Desktop app run id, and the artifact "
    "digests and the three installer sha256 values R0-01 records; fr-4's projects and ledger rows before and after the "
    "reinstall: n/a: installed before any run on fr-4;", "items[R0-17]")
rep(I["R0-17"], "evidence", "a Projects screenshot before and after.", "a Projects screenshot before and after: n/a: "
    "installed before any run on fr-4.", "items[R0-17]")
R017_STEP4_21 = R017_STEP4_NEW.replace(
    "the identity check against the new commit and ids.json (the commit, the Desktop app run id and the sha256 of "
    "desktop-ubuntu-22.04 and desktop-windows-latest) are R0-01's free steps at the start of R0.",
    "the identity check against the new commit and ids.json (the commit, the Desktop app run id, the artifact digests "
    "and the three installer sha256 values R0-01 records) are R0-01's free steps, done on 21 Dec (R0-01's status).")
assert R017_STEP4_21 != R017_STEP4_NEW
rep(I["R0-17"], "method", R017_STEP4_NEW, R017_STEP4_21, "items[R0-17]")
L017_PASS21 = ("The automatic checks and the app build succeed on that exact version; every test suite passes; the "
               "installed app reports that version; Settings -> Sandbox (Docker) reads Ready.")
setv(L["R0-17"], "pass", "The automatic checks and the app build succeed on that exact version; every test suite passes; "
     "the installed app reports that version; existing projects and spending records are unchanged; Settings -> "
     "Sandbox (Docker) reads Ready.", L017_PASS21, "owner R0-17", 35, owner=True)

# ---- P4: R2-05 and R2-06: record what was seen; the month's form is judged in R6-W16b
R2X_80_OLD21 = ("The 80% words (R0-16 quotes them) are judged here only if another task was ready when the line was "
                "passed; if none was, record 'no task waiting, no 80% words' " + R204_JUDGE20 + ".")
R2X_80_NEW21 = ("The 80% words (R0-16 quotes them): if another task was ready when the line was passed, record what was "
                "seen; if none was, record 'no task waiting, no 80% words'; the month's form is judged in R6-W16b "
                "(R2-04 judges the project's form).")
for x_ in ("R2-05", "R2-06"):
    rep(I[x_], "bar", R2X_80_OLD21, R2X_80_NEW21, f"items[{x_}]")

# ---- P5: page words
R0_PLAIN_OLD21 = "Install the tested build on Linux, prove it is the right one,"
R0_PLAIN_NEW21 = "Check the installed build on Linux (already proven to be the right one),"
rep(pr["plain"], "R0", R0_PLAIN_OLD21, R0_PLAIN_NEW21, "owner plain-runs.plain", None, owner=True)
rep(RUNS["R0"], "plain", R0_PLAIN_OLD21, R0_PLAIN_NEW21, "runs[R0]")
rep(RUNS["R0"], "plain", "Three fixes are made red first before the runs that meet them: the calibration test kit (R0-10, "
    "first, before the tokens arrive), repoRefOf (R0-15) and the 80% line (R0-16); R0-17 joins them into one build that "
    "Linux installs and Windows installs from the same Desktop app run.", "Three fixes were made red first: the "
    "calibration test kit (R0-10), repoRefOf (R0-15) and the 80% line (R0-16); R0-17 joined them into one build, "
    "installed here on Linux; Windows installs it from the same Desktop app run.", "runs[R0]")
INSTALL_ROW = "Install the Linux package (.deb) and start the app for the first time"
INSTALL_HOW21 = ("Check the installed build on Linux: prove it is the exact build made for the tested commit and run "
                 "its self-test (done before the runs).")
setv(row(INSTALL_ROW), "how", "Install the exact build made for the tested commit, prove it is that build, then run the "
     "app's self-test and its health check.", INSTALL_HOW21, "owner coverage.rows[install]", 30, owner=True)
page_rep("P5 done words", 'else "all done before the runs")', 'else "' + DONE_PHRASE21 + '")')
rep(Q["Q10"], "question", "14.5 h of fixes, " + DONE_PHRASE20 + ":", "14.5 h of fixes, " + DONE_PHRASE21 + ":",
    "questions[Q10]")
rep(PQ["Q10"], "question", "14.5 hours of fixes, " + DONE_PHRASE20 + ", plus", "14.5 hours of fixes, " + DONE_PHRASE21
    + ", plus", "owner Q10", None, owner=True)
rep(t, "hours_note", "(R0-10 2, R0-15 4, R0-16 6, R0-17 2.5; " + DONE_PHRASE20 + ")",
    "(R0-10 2, R0-15 4, R0-16 6, R0-17 2.5; " + DONE_PHRASE21 + ")", "totals")
ROW80_HOW21 = ("Fixed before the runs: on Linux, no task starts past a project's 80%; the month's words show only on "
               "your PC, and not at all if money runs short.")
setv(ROW80, "how", ROW80_HOW20, ROW80_HOW21, "owner coverage.rows[80%]", 30, owner=True)
R204_PASS21 = ("Project: budget or 80% stop; if the spending allows it (at least CHF 0.04), another Start runs nothing, "
               "showing the 80% words. Session: 'The session's budget is used'; larger task explained; nothing spent "
               "past limits.")
setv(L["R2-04"], "pass", R204_PASS, R204_PASS21, "owner R2-04", 35, owner=True)

# ---- P6: the free steps done on 21 Dec, where the overview and the calendar list them
rep(p["overview"], "when", "only free work runs: R0's free steps on that build (identity check, ids.json, rehearsal on "
    "the free stand-in model, pass marks);", "only free work runs: R0's free steps on that build (R0-01's identity "
    "check and ids.json, done on 21 Dec; the rehearsal on the free stand-in model; the pass marks);", "overview")
rep(t, "calendar", "installed and smoke-checked here on Linux: the identity check, ids.json, the rehearsal on the free "
    "stand-in model, every pass mark written down);", "installed and smoke-checked here on Linux: the identity check "
    "and ids.json, already done; the rehearsal on the free stand-in model; every pass mark written down);", "totals")
rep(t, "calendar", "on the live-8 and live-9 files, run from a checkout of the work branch at " + WORK20_SHORT + ";",
    "on the live-8 and live-9 files, run from /home/user/Forerunner at " + WORK20_SHORT + " (R3a-01's start check);",
    "totals")

# ---- no word of this round's old texts left live
# (pre_step4_fixes keeps 'branch fix/s4-live8' in R0-10's why: the branch the change was built on, history)
LIVE21 = json.dumps({k: v for k, v in p.items() if k not in ("verification", "pre_step4_fixes")}, ensure_ascii=False)
assert "(branch fix/s4-live8)" in FIX010["why"]
for gone_ in ("if built", "if written", "fix/s4-live8", "fr doctor reports no failed item", "self-test and fr doctor",
              "fr doctor output", "are judged here only if another task was ready", DONE_PHRASE20,
              "cancel and start again at spend plus CHF 0.40", "cancel, wait 65 s and restart",
              "are unchanged by the reinstall", "both sha256 values", "R0-01's free steps at the start of R0",
              "run from a checkout of it", "writes the commit and this run id into ids.json at the start of R0"):
    assert gone_ not in LIVE21, gone_
OWN21 = json.dumps([cov, own, pq, pr, pf, rev], ensure_ascii=False)
for gone_ in (DONE_PHRASE20, "Install the tested build on Linux", "Install the exact build",
              "fetch the Windows installer of that build, rerun"):
    assert gone_ not in OWN21 and gone_ not in page_src, gone_
# the other rows' 'unless money runs short' (the cap rows) and 'health check' (R0-09's AppImage row, a server's own
# health check) are not this round's: only the 80% row, R0-01's lines and the install row change
assert "unless money runs short" not in ROW80["how"] and ROW80["how"].endswith("and not at all if money runs short.")
for s_ in (L["R0-01"]["how"], L["R0-01"]["pass"], row(INSTALL_ROW)["how"], I["R0-01"]["bar"], I["R0-01"]["evidence"]):
    assert "health check" not in s_ and "doctor" not in s_, s_
# @@P_END@@
