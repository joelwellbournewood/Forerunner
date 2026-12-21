# ---------- check 21: P1-P6 on the final state ----------
LIVE21F = json.dumps({k: v for k, v in p.items() if k != "verification"}, ensure_ascii=False)
OWN21F = json.dumps([cov, own, pq, pr, pf, rev], ensure_ascii=False)
# P1: R3a runs from /home/user/Forerunner at 300fd2d7; R3a-01 names the HEAD check; R0-10 records the 21 Dec step
for x_ in ("R3a-01", "R3a-02", "R3a-06"):
    assert "cd /home/user/Forerunner" in I[x_]["method"], x_
assert I["R3a-01"]["method"].startswith("Start condition (check 21): before any call of R3a")
for have_ in ("`git -C /home/user/Forerunner rev-parse HEAD` must print " + WORK20,
              "`git -C /home/user/Forerunner status --porcelain` must print nothing",
              "else R3a stops before any call", MAIN_FACT21):
    assert I["R3a-01"]["method"].count(have_) == 1, have_
assert RUNS["R3a"]["setup"].startswith(R3A_SETUP_NEW21) and HEAD_CHECK21 in RUNS["R3a"]["setup"]
assert "after R0-10's fix (the live-3" not in RUNS["R3a"]["setup"] and "run from a checkout of it" not in LIVE21F
assert R010["method"].startswith("Status (check 21): ") and MAIN_FACT21 in R010["method"]
assert "14 test files passed and 6 skipped, 106 tests passed and 25 skipped" in R010["bar"]
assert "as on 2026-10-25" not in R010["bar"]
for gone_ in ("if built", "if written", "fix/s4-live8"):
    assert gone_ not in R010["bar"] + R010["method"] + L["R0-10"]["pass"] + L["R0-10"]["how"], gone_
assert L["R0-10"]["pass"] == L010_PASS21 and words(L010_PASS21) <= 35
# P2: R0-01, R0-03 and R0-11 show as done (status stays firm; method and owner 'how' say done)
for x_ in ("R0-01", "R0-03", "R0-11", "R0-17"):
    assert I[x_]["status"] == "firm" and L[x_]["status"] == "firm", x_
    assert L[x_]["how"].startswith("Done"), x_
assert I["R0-01"]["method"].startswith("Status (check 21): done on 21 Dec, 09:13-09:26 UTC, free and with no model call")
assert I["R0-03"]["method"].startswith("Status (check 21): free part done on 21 Dec (no model call)")
assert I["R0-11"]["method"].startswith("Status (check 21): free part done on 21 Dec:")
assert I["R0-17"]["method"].startswith("Status (check ") and " done" in I["R0-17"]["method"].split("\n\n")[0]
# R0-01: no fr doctor in its bar, steps, evidence or owner lines; the bar lists what held and names the one note
assert "doctor" not in I["R0-01"]["bar"] + I["R0-01"]["evidence"] + L["R0-01"]["how"] + L["R0-01"]["pass"]
assert "health check" not in L["R0-01"]["how"] + L["R0-01"]["pass"]
assert I["R0-01"]["method"].count("fr doctor") == 1 and "fr doctor is no longer part of R0-01 (check 21)" in \
    I["R0-01"]["method"] and "self-test and fr doctor" not in I["R0-01"]["method"]
assert I["R0-01"]["bar"].startswith("Done on 21 Dec (check 21):")
for have_ in ("head_sha equal to the commit", "three installer sha256 values (.deb, .AppImage, .msi)",
              "the brief line is in the installed runtime", "the installed packages are identical",
              "its one note is the known voice-folder wording (S4-F2), a finding for the fix phase", "(9.0G)"):
    assert have_ in I["R0-01"]["bar"], have_
assert "the purge and reinstall were not redone, because the installed files are proven identical" in I["R0-01"]["method"]
assert "voice folder" in L["R0-01"]["pass"] and "known fault" in L["R0-01"]["pass"]
assert I["R0-01"]["sources"][-3:] == ["/tmp/frbench/step4/logs/install.log", "/tmp/frbench/step4/ids.json",
                                      "/tmp/frbench/step4/logs/r0-01-identity.txt"]
# R0-03: --no-sandbox in step 3, and the build-from-checkout deviation in step 1 and the status
assert "3. /opt/pw-browsers/chromium --headless=new --no-sandbox --remote-debugging-port=9333" in I["R0-03"]["method"]
assert "--no-sandbox because Chromium runs as root here" in I["R0-03"]["method"]
assert R003_STEP1_NEW in I["R0-03"]["method"] and "wt-s4-join" in I["R0-03"]["method"].split("\n\n")[0]
# R0-11: a scan whose '0 files' can be met
assert R011_SCAN21 in I["R0-11"]["method"] and "key-shaped pattern" in I["R0-11"]["bar"]
assert "The secret scan finds 0 files" not in I["R0-11"]["bar"] and "The scan for real keys finds 0 files" in L["R0-11"]["pass"]
# P3: the restart at the spend plus CHF 0.40 is a raise, asks Confirm on this device, and makes a new task
for have_ in ("Setting CHF 0.40 is a raise and asks 'Confirm on this device'",
              "If it cannot be confirmed, stop and ask, as for the raise to CHF 12; that variant counts as not run, not "
              "failed.", "make a new task with the same text; the cancelled one stays cancelled", "press Stop now",
              "RunIndicator.tsx:38-42", "server.ts:1794-1822", "compose.ts:1895-1902"):
    assert have_ in W16B["method"], have_
assert "cancel and start again at spend plus CHF 0.40" not in W16B["method"] and "cancel, wait 65 s and restart" not in \
    W16B["method"]
assert W16B["bar"].endswith(W16B_BAR_ADD21) and NO_80_W16B20 in W16B["bar"]
assert W16B["method"].count(W16B_EXTRA20) == 1 and "or the spend plus CHF 0.40 after a restart" in W16B["method"]
assert (L["R6-W16b"]["how"], L["R6-W16b"]["pass"]) == (W16B_HOW20, W16B_PASS20)
# P4: R0-17's n/a clause and R0-01 wording; R2-05 and R2-06's 80% clause
assert "n/a: installed before any run on fr-4" in I["R0-17"]["bar"] and "n/a: installed before any run on fr-4" in \
    I["R0-17"]["evidence"] and "unchanged by the reinstall" not in I["R0-17"]["bar"]
assert "the artifact digests and the three installer sha256 values R0-01 records" in I["R0-17"]["bar"] + I["R0-17"]["method"]
assert "existing projects and spending records are unchanged" not in L["R0-17"]["pass"]
for x_ in ("R2-05", "R2-06"):
    assert R2X_80_NEW21 in I[x_]["bar"] and "are judged here only if another task was ready" not in I[x_]["bar"], x_
# P5: page words
assert pr["plain"]["R0"].startswith("Check the installed build on Linux") and \
    RUNS["R0"]["plain"].startswith("Check the installed build on Linux")
assert row(INSTALL_ROW)["how"].startswith("Check the installed build on Linux") and words(row(INSTALL_ROW)["how"]) <= 30
assert ROW80["how"] == ROW80_HOW21 and words(ROW80_HOW21) <= 30
assert L["R2-04"]["pass"] == R204_PASS21 and words(R204_PASS21) <= 35 and \
    "if the spending allows it (at least CHF 0.04)" in R204_PASS21
assert 'else "' + DONE_PHRASE21 + '")' in page_src and DONE_PHRASE20 + '")' not in page_src
assert DONE_PHRASE21 in Q["Q10"]["question"] and DONE_PHRASE21 in PQ["Q10"]["question"] and DONE_PHRASE21 in t["hours_note"]
assert DONE_PHRASE20 not in LIVE21F + OWN21F
# P6: the done free steps where the overview, the calendar and the build note list them
assert "R0-01's identity check and ids.json, done on 21 Dec" in p["overview"]["when"]
assert "the identity check and ids.json, already done" in t["calendar"] and rev["calendar"] == t["calendar"]
assert "run from /home/user/Forerunner at " + WORK20_SHORT + " (R3a-01's start check)" in t["calendar"]
assert "R0-01, done on 21 Dec, wrote the commit and this run id into ids.json" in p["desktop_run_note"]
# owner text: plain, no internal codes, word limits; items' statuses
for x_ in ("R0-01", "R0-03", "R0-10", "R0-11", "R0-17", "R2-04"):
    for k_ in ("how", "pass"):
        assert words(L[x_][k_]) <= 35 and not OWN_ID_RE.search(L[x_][k_]), (x_, k_)
        for bad_ in ("S4-F2", "doctor", "harness", "pretend", "fr-4smoke", B20, WORK20_SHORT):
            assert bad_ not in L[x_][k_], (x_, k_, bad_)
for s_ in (ROW80["how"], row(INSTALL_ROW)["how"], pr["plain"]["R0"]):
    for bad_ in ("S4-F2", "doctor", "harness", "pretend", "fr-4smoke", B20):
        assert bad_ not in s_, (bad_, s_[:80])
assert all(i_["status"] in ("firm", "draft") for i_ in p["items"]) and len(p["draft_items"]) == 56
# no cost, range or basis change this round (P3's restart makes no model call)
assert all([I[x][k] for k in ("cost_usd", "cost_range", "cost_basis")] == [I0[x][k] for k in ("cost_usd", "cost_range",
                                                                                              "cost_basis")] for x in I)
v21_ = p["verification"]["v4_fix21"]
assert list(p["verification"])[-1] == "v4_fix21" and list(v21_["decisions"]) == ["P%d" % k for k in range(1, 7)]
assert v21_["totals"].startswith("unchanged: planned 44.06, conditional 1.55") and len(v21_["applied"]) > 40
