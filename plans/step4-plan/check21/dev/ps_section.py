# 9m. check 21's P1-P6 (page and owner files)
v21 = plan["verification"].get("v4_fix21", {})
ok(list(plan["verification"])[-1] == "v4_fix21" and list(v21.get("decisions", {})) == [f"P{k}" for k in range(1, 7)]
   and all(v21.get(k) for k in ("p1_code", "p2_code", "p3_code", "p6_code")) and v21.get("applied"),
   "verification.v4_fix21 is recorded, last, with its code lists")
ok(close(T["planned_usd"], 44.06) and close(T["conditional_usd"], 1.55) and close(T["optional_usd"], 3.35)
   and close(T["optional_conditional_usd"], 0.0) and close(T["retry_allowance_usd"], 5.0)
   and close(T["planned_plus_reserve_usd"], 65.61) and close(T["margin_usd"], 7.39)
   and close(T["margin_to_outer_bound_usd"], 29.19),
   "P1-P6 change no cost: planned 44.06, conditional 1.55, optional 3.35, retries 5.00, bar end 65.61, margins 7.39 and "
   "29.19")
# P1: R3a-01 names the HEAD check for 300fd2d7 (the plan only: no commit on the page)
m3a1 = I["R3a-01"]["method"]
ok(m3a1.startswith("Start condition (check 21): before any call of R3a")
   and "`git -C /home/user/Forerunner rev-parse HEAD` must print 300fd2d738ecd90852e6c7b413dcc7d74857f0c9" in m3a1
   and "`git -C /home/user/Forerunner status --porcelain` must print nothing" in m3a1
   and "else R3a stops before any call" in m3a1
   and all("cd /home/user/Forerunner" in I[x]["method"] for x in ("R3a-01", "R3a-02", "R3a-06"))
   and "300fd2d738ecd90852e6c7b413dcc7d74857f0c9" in RUNP["R3a"]["setup"]
   and "git -C /home/user/Forerunner rev-parse HEAD prints" in RUNP["R3a"]["setup"]
   and "after R0-10's fix (the live-3" not in RUNP["R3a"]["setup"],
   "P1: R3a-01's start condition checks HEAD = 300fd2d7 and a clean status before any call; R3a's set-up names it")
ok("14 test files passed and 6 skipped (20), 106 tests passed and 25 skipped (131), exit 0" in I["R0-10"]["method"]
   and "r0-10-main-checkout-094149.log" in I["R0-10"]["method"],
   "P1: R0-10's status records the main checkout's install and offline live suite on 21 Dec")
# P2: R0-01, R0-03 and R0-11 show as done; R0-01 asks for no fr doctor and names its one known note
for x in ("R0-01", "R0-03", "R0-11"):
    hx, px, _ = how_pass(x)
    ok(html.unescape(hx) == lines[x]["how"] and lines[x]["how"].startswith("Done"), f"P2: {x}'s page line starts 'Done'")
    ok(I[x]["status"] == "firm" and lines[x]["status"] == "firm" and I[x]["method"].startswith("Status (check 21): ")
       and " done on 21 Dec" in I[x]["method"].split("\n\n")[0], f"P2: {x} is marked done (status firm, method status)")
h001_, p001_, li001_ = how_pass("R0-01")
ok("doctor" not in li001_ and "health check" not in html.unescape(li001_)
   and "doctor" not in I["R0-01"]["bar"] + I["R0-01"]["evidence"]
   and I["R0-01"]["method"].count("fr doctor") == 1 and "fr doctor is no longer part of R0-01" in I["R0-01"]["method"],
   "P2: no live text asks for fr doctor in R0-01's bar, steps or page line")
ok("voice folder" in html.unescape(p001_) and "known fault" in html.unescape(p001_)
   and len(lines["R0-01"]["pass"].split()) <= 35 and "S4-F2" not in li001_
   and "its one note is the known voice-folder wording (S4-F2), a finding for the fix phase" in I["R0-01"]["bar"]
   and "the purge and reinstall were not redone, because the installed files are proven identical" in I["R0-01"]["method"],
   "P2: R0-01's pass line names the one known note in plain words; its bar names S4-F2; the purge was not redone")
ok("--headless=new --no-sandbox --remote-debugging-port=9333" in I["R0-03"]["method"]
   and "--no-sandbox because Chromium runs as root here" in I["R0-03"]["method"]
   and "not from a new worktree under /tmp/frbench/step4/src" in I["R0-03"]["method"],
   "P2: R0-03 carries --no-sandbox and records the build from the clean checkout")
ok("key-shaped" in I["R0-11"]["method"] and "key-shaped pattern" in I["R0-11"]["bar"]
   and "The scan for real keys finds 0 files before every backup." in html.unescape(how_pass("R0-11")[1]),
   "P2: R0-11's secret scan can reach 0 files (key-shaped pattern, or the app's own UI bundle copies skipped)")
# P3: R6-W16b's restart
w16 = I["R6-W16b"]["method"]
ok("Setting CHF 0.40 is a raise and asks 'Confirm on this device'" in w16
   and "If it cannot be confirmed, stop and ask, as for the raise to CHF 12; that variant counts as not run, not failed." in w16
   and "make a new task with the same text; the cancelled one stays cancelled" in w16
   and "cancel and start again at spend plus CHF 0.40" not in w16
   and "that variant counts as not run, not failed" in I["R6-W16b"]["bar"],
   "P3: R6-W16b's restart is a raise with 'Confirm on this device', a stop-and-ask if not confirmed, and a new task")
# P4: R0-17, R0-10
ok("n/a: installed before any run on fr-4" in I["R0-17"]["bar"] and "n/a: installed before any run on fr-4" in
   I["R0-17"]["evidence"] and "the artifact digests and the three installer sha256 values R0-01 records" in I["R0-17"]["bar"]
   and "existing projects and spending records are unchanged" not in lines["R0-17"]["pass"]
   and not any(w in I["R0-10"]["bar"] + I["R0-10"]["method"] + lines["R0-10"]["pass"]
               for w in ("if built", "if written", "fix/s4-live8")),
   "P4: R0-17's n/a clause and R0-01 wording; R0-10 says joined at 300fd2d7 with the dry run and review done")
# P5: the Run 1 plain line, the install row, the 80% row, R2-04's pass, the done hours
ok(plain_r0.startswith("Check the installed build on Linux (already proven to be the right one),")
   and "Install the tested build on Linux" not in TEXT_ALL,
   "P5: the Run 1 plain line starts 'Check the installed build on Linux'")
ok(cov_after[INSTALL_ROW]["how"] in TEXT_ALL and "health check" not in cov_after[INSTALL_ROW]["how"],
   "P5: the install row's how is on the page and names no health check")
ok(len(cov_after[ROW80_NEW]["how"].split()) <= 30 and len(lines["R2-04"]["pass"].split()) <= 35,
   "P5: the 80% row's how (30 words at most) and R2-04's pass (35 at most)")
# owner words: no internal codes, commit hashes or banned words in the lines changed this round
for x in ("R0-01", "R0-03", "R0-10", "R0-11", "R0-17", "R2-04"):
    for k in ("how", "pass"):
        s_ = lines[x][k]
        ok(not ID_RX.search(s_) and not any(b in s_.lower() for b in ("doctor", "harness", "pretend", "fr-4smoke",
                                                                      "037648c9", "300fd2d7", "s4-f2")),
           f"P2-P5: {x}'s {k} is plain (no code, commit or banned word)")
for bad in ("fr doctor", "S4-F2", "--no-sandbox", "rev-parse", "300fd2d7", "037648c9"):
    ok(bad not in TEXT_ALL, f"P1-P6: no '{bad}' on the page")
