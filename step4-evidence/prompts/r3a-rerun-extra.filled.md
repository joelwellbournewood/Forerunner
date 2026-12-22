R3a RE-RUN ON CRITIC 1.8.0 (replaces the start check and the state of the first R3a prompt):
(1) Pass marks: judge against /tmp/frbench/step4/judge/bars.v2.json (mode 444; its sha256 is in
    /tmp/frbench/step4/ids.json under bars.v2). bars.json (v1) stays as it is and is history only.
(2) Start check, once before the first call: 'git -C /home/user/Forerunner rev-parse HEAD' prints
    b243bf449a9fcedbfa80ae2da87383098f7d292f and 'git -C /home/user/Forerunner status --porcelain' prints only
    ' M tests/live/spend.json' (the earlier R3a rows are in it). The critic's prompt version through
    the loader is critic@1.8.0+7626471c; record it.
(3) Money state: the step4 total before this re-run is USD 0.477542; R3a has spent USD 0.477542
    of its stop_at_usd 12.69 (estimate 8.46). Ledger lines: append under
    'flock /tmp/frbench/step4/ledger/ledger.lock', compute usd_step4_total as the sum of every
    usd_delta in the file, usd_run_total as the sum of the R3a lines. The spend.json baseline for
    this re-run is its current row count and sum: record both in
    /tmp/frbench/step4/logs/r3a/spend-baseline-rerun.json before the first call.
(4) R3a-01: run the subset first as its own command (SUBSET=10) and stop there if it misses the
    0.8/0.9 bar (do not run the full set): stop=true, stop_reason 'R3a subset failed on 1.8.0', and
    write each miss and false send-back with its findingTexts. If the subset passes, run the full
    set (CAL-1b) as its own command, then R3a-02 .. R3a-06 as the plan says. Every review row names
    the prompt version; the calibration report now keeps findingTexts: copy every miss's and false
    send-back's finding texts into your result.
(5) R3a-06 needs Docker: use FORERUNNER_RUNNER_IMAGE=ghcr.io/joelwellbournewood/forerunner-runner:1.0.4
    on the existing private dockerd (DOCKER_HOST=unix:///tmp/frbench/step4/docker/docker.sock, pid
    7634 after the 21:14 restart; manage it only with 'bash /tmp/frbench/step4/drive/dockerd4.sh
    status|stop|start'). Do not build an image, do not start a second dockerd; df before and after.
(6) Timing: hold 'flock -s /tmp/frbench/heavy.lock' around each timed command; record 'uptime'
    before and after; a timing figure measured at load above 2.0 is not_judged with the reason.
(7) Do not touch the app, /home/frp/fr-4, ports 2870/9333, display :99 or the bench. No GitHub
    token is needed for R3a: do not read or use FORERUNNER_TEST_GITHUB_TOKEN*, or the Claude sign-in token.
(8) Record a row for critic 1.8.0 in your result for docs/status/gates.md:39 (the main session
    commits it; you do not commit).
