
# =====================================================================================================================
# check 23: S1-S8 on the final state (the round's own checks, before the files are written)
# =====================================================================================================================
LIVE23F = json.dumps({k: v for k, v in p.items() if k not in ("verification", "changes_after_review")},
                     ensure_ascii=False)
OWN23F = json.dumps([cov, own, pq, pr, pf, rev], ensure_ascii=False)
# totals, hours and counts: unchanged
assert {k_: t[k_] for k_ in ("planned_usd", "conditional_usd", "retry_allowance_usd", "planned_plus_reserve_usd",
                             "optional_usd", "optional_conditional_usd", "margin_usd",
                             "margin_to_outer_bound_usd")} == {
    "planned_usd": 44.06, "conditional_usd": 1.55, "retry_allowance_usd": 5.0, "planned_plus_reserve_usd": 65.61,
    "optional_usd": 3.35, "optional_conditional_usd": 0.0, "margin_usd": 7.39,
    "margin_to_outer_bound_usd": 29.19}
assert (t["never_cut_usd"], t["never_cut_count"]) == (24.55, 47) and (t["hours_runs"], t["hours"]) == (44.75, 59.25)
assert I["R3b-08"]["cost_usd"] == 0.35 and I["R3b-08"]["conditional"] == R3B08_COND23 and not I["R3b-08"]["optional"]
# S1: R0-04's bar is scoped to the second free pass on; R0-04 is done; steps 7, 8 and 14 first seen in the paid runs
m004_23 = I["R0-04"]["method"]
assert I["R0-04"]["bar"] == R004_BAR23 and I["R0-04"]["bar"].count(F2_23) == 1
assert "Every walk from the second free pass on (check 22) that pressed Start ran with GET /setup showing github, " \
       "anthropicApiKey and subscription all false, and no /home/frp/.claude* appeared" in I["R0-04"]["bar"]
assert "walk 1, which pressed Start with the subscription placeholder saved, is recorded as a finding (refused, 0 " \
       "tokens, 0 cost) and its files were removed at 10:26 UTC" in I["R0-04"]["bar"]
assert (I["R0-04"]["status"], L["R0-04"]["status"]) == ("firm", "firm") and "R0-04" not in p["draft_items"]
assert m004_23.startswith("Status (check 23): done on 21 Dec") and m004_23.count(R004_STATUS23) == 1
assert "So steps 1-6, 9-13, 15, 16 and part (b) passed on the stand-in." in R004_STATUS23
assert "Steps 7 plan, 8 approve and 14 merge cannot be done on the installed build" in R004_STATUS23 and \
    "they are first seen in the paid runs" in R004_STATUS23 and FIRST_PAID23 in I["R0-04"]["bar"]
assert "the card is not shown without a GitHub token, so it is first seen in the paid run" in R004_STATUS23
assert R004_STEP3_23 in m004_23 and R004_B23 in m004_23 and I["R0-04"]["unsure"] == R004_UNSURE23
assert L["R0-04"]["how"].startswith("Done: ") and "from the second pass on, no key or sign-in was saved" in \
    L["R0-04"]["how"] and "planning, approving and merging are first seen in the paid runs" in L["R0-04"]["pass"]
assert I["R0-14"]["method"].count(R014_READY23) == 1 and L["R0-14"]["how"] == L014_HOW23
assert "done before the runs (free parts)" in p["verification"]["v4_fix23"]["lists"] and \
    p["verification"]["v4_fix23"]["lists"]["done before the runs (free parts)"] == ["R0-01", "R0-03", "R0-04", "R0-11",
                                                                                   "R0-13", "R0-17"]
# S1: no live text says 'second free pass running' (plan, owner files, page generator)
for where_, blob_ in (("plan", LIVE23F), ("owner", OWN23F), ("page", page_src)):
    assert "second free pass running" not in blob_ and "a second is under way" not in blob_, where_
# S2: the Q9 list and R6-W17 name Claude Code's files in the Windows user folder; R7-03 removes only what was added
assert Q["Q9"]["question"].count(CC_FILES23) == 1 and PQ["Q9"]["list"].count(CC_FILES23) == 1
assert PQ["Q9"]["list"][5] == CC_FILES23 and len(PQ["Q9"]["list"]) == len(Q9_LIST_OLD23) + 1
w17_ = I["R6-W17"]["method"]
assert w17_.count(W17_CC23) == 1 and "%USERPROFILE%\\.claude and %USERPROFILE%\\.claude.json" in w17_ and \
    w17_.index(W17_CC23) < w17_.index("Source steps (map-windows.json W-17):")
assert "R7-03 removes only what this check added." in w17_ and "claude-after.txt" in w17_
assert I["R6-W17"]["unsure"].endswith(W17_UNSURE_ADD23) and "CLAUDE_CONFIG_DIR" in I["R6-W17"]["unsure"] and \
    "setting it is not planned" in I["R6-W17"]["unsure"]
assert RUNS["R6"]["setup"].endswith(R6_SETUP_ADD23)
w20_ = I["R6-W20"]["method"]
assert w20_.count(W20_ITEM23) == 1 and w20_.endswith(W20_RECORD23)
for have_ in ("(Test-Path)", "the sha256 of .claude.json (Get-FileHash)", "projects and sessions folders (names only)",
              "keep a copy of .claude.json in C:\\FrTest\\backup\\claude.json.before"):
    assert have_ in W20_RECORD23, have_
r703_ = I["R7-03"]["method"]
assert r703_.count(R703_PC_ADD23) == 1 and I["R7-03"]["bar"].count(R703_BAR_ADD23) == 1
assert "remove only the files and folders the subscription check added" in R703_PC_ADD23 and \
    "never put .claude.json back wholesale" in R703_PC_ADD23 and "show the owner the kept copy" in R703_PC_ADD23
assert Q["Q4"]["why"].count("R6-W20 records them first and R7-03 removes only what the check added (check 23).") == 1
assert PQ["Q4"]["why"].endswith(PQ4_WHY_ADD23)
# S3: R5c-23's step (4) scan names the Agent SDK's files on Linux
n23_m = I["R5c-23"]["method"]
s4_ = n23_m[n23_m.index("(4) The token, names only:"):n23_m.index("(5) If cheap")]
for path_ in ("/home/frp/.claude,", "/home/frp/.claude.json", "/tmp/claude-30033", "/tmp/tsx-30033"):
    assert path_ in s4_, path_
assert I["R5c-23"]["bar"] == KEEP["R5c-23.bar"]  # the bar is unchanged
# S4: no live text says 'before Docker Desktop is set up'; 'missing' is not tested on either machine
for where_, blob_ in (("plan", LIVE23F), ("owner", OWN23F), ("page", page_src)):
    assert "before Docker Desktop is set up" not in blob_, where_
assert I["R6-W07"]["method"].count(W07_NEW23) == 1 and "test (4) must print linux, else route C" in W07_NEW23
assert "prints linux" in p["windows"]["options"][0]["go_no_go"] and "start Docker Desktop" in \
    p["windows"]["options"][1]["owner_clicks"][2]
assert I["R0-07"]["method"].endswith(R007_MISSING23) and "not tested" in L["R0-07"]["how"]
assert "if Docker is absent" not in OWN23F and "'missing' is not tested" in row(SANDBOX_ROW)["how"]
# S5: R6-W16b's task-budget restart raises the cap and names a new task with the same text
w16b23_ = I["R6-W16b"]["method"]
assert w16b23_.count(W16B_TB_NEW23) == 1 and "without a cap change" not in LIVE23F
assert "set 'Monthly spending cap' to the month's spend plus CHF 0.40" in W16B_TB_NEW23 and \
    "make a new task with the same text" in W16B_TB_NEW23 and "press Stop now" in W16B_TB_NEW23 and \
    "(Cancel task)" in W16B_TB_NEW23 and "wait 65 s and press Start" in W16B_TB_NEW23
assert "'Confirm on this device'" in W16B_TB_NEW23 and ONE_RULE_PC22 in W16B_TB_NEW23
assert "If the first line says 'too little to wrap up' or 'less than its first step may cost', start again this way" \
    in w16b23_ and w16b23_.index(W16B_TB_NEW23) < w16b23_.index("If the first line says 'too little to wrap up' or")
# the branch where the first Start already spent 80% of CHF 0.30 or more: 0.8 x (S + 0.40) > S for every S < 1.60
assert all(round(0.8 * (s_ / 100 + 0.40), 4) > s_ / 100 for s_ in range(24, 160))
assert L["R6-W16b"]["how"] == W16B_HOW23 and words(W16B_HOW23) <= 35
# one meaning of 'start again' on the page: only the check is started again (no 'Start again' for a second Start)
for x_, ln_ in L.items():
    for k_ in ("how", "pass", "title"):
        assert "start again" not in ln_[k_].lower(), (x_, k_)
# S6: what the stand-in can do runs unaided; plan, approve and merge first seen in the paid runs
assert UNAIDED23 in I["R0-03"]["bar"] and UNAIDED23 in R004_STEP3_23
assert L["R0-03"]["pass"] == L003_PASS23 and L003_PASS23.lower().startswith(UNAIDED23[:40].lower())
assert "New task dialog, which makes no model call" in I["R0-03"]["method"] and \
    "Tasks tab's New task dialog, which makes no model call" in R004_STATUS23
# S7 (a): every paid item that presses a Stop control records the time from the press to the daemon's log line
STOP_RE23 = re.compile(r"Stop now|Stop after this task|Stop all|Allow sessions again|Stop ▾|press Stop")
pressing_ = {i_["id"] for i_ in p["items"] if i_["cost_usd"] > 0 and STOP_RE23.search(
    i_["method"].split("\n\nStop timing (check 23)")[0] + " " + i_["bar"])}
assert pressing_ == set(STOP_ITEMS23) | {"R6-W12"}, pressing_
# R6-W12 only reads the tray menu's labels and presses Quit, not a Stop control
assert "read the menu: No session runs / Open Forerunner / Desktop control: off / Stop desktop control (not active) / " \
       "Stop all sessions / Allow sessions again" in I["R6-W12"]["method"]
for x_, (tail_, add_) in STOP_ITEMS23.items():
    assert I[x_]["cost_usd"] > 0 and I[x_]["method"].endswith(tail_ + "\n\n" + add_), x_
    assert "record the time from the press to the daemon's matching log line" in add_ and \
        "more than 5 s is a finding" in add_ and "close the Start dialog with 'Close' first" in add_, x_
    assert I[x_]["evidence"].endswith(STOP_EV23), x_
assert "in the real app window (xdotool on Xvfb :99" in STOP_LINUX23 and "in the app window on the PC" in STOP_PC23
assert sum(I[x_]["method"].count("Stop timing (check 23)") for x_ in I) == len(STOP_ITEMS23)
# S7 (b): app-made projects are seeded after their first run (R3b-08), never before it
assert I["R3b-08"]["method"].count(R3B08_PREFIX23) == 1 and "Only if R0-04(b) found no such route" not in LIVE23F
for x_ in ("R3b-00", "R3b-05", "R3b-06", "R4-02"):
    assert "after its first run" in I[x_]["method"] and "R0-04(b)'s route" not in I[x_]["method"], x_
assert "R0-04(b)'s route" not in LIVE23F and "else by R3b-08" not in LIVE23F
assert "app-made project has no folder before its first session" in RUNS["R3b"]["setup"]
assert t["never_cut"][9].endswith("seeding run R3b-08 (each app-made project's first run, check 23)")
assert L["R3b-08"]["title"] == "A first small task in each new project, then its starting files" and \
    words(L["R3b-08"]["title"]) <= 12
# S7 (c), (d): no text expects a read-back for chat 'add a task' or a confirm for 'Try again'
ADD_RB_RE23 = re.compile(r"add a task[^.]{0,150}(read-back|read back|readback|\bYes\b|confirm)", re.I)
TRY_RB_RE23 = re.compile(r"Try again[^.]{0,80}(confirm|\bYes\b)", re.I)
for blob_ in (LIVE23F, OWN23F):
    blob2_ = blob_.replace("with no read-back or Yes step", "").replace("with no confirm and no model call", "") \
        .replace("with no read-back", "").replace("with no confirm", "")
    assert "Yes, try again" not in blob_ and not ADD_RB_RE23.search(blob2_) and not TRY_RB_RE23.search(blob2_), \
        (ADD_RB_RE23.search(blob2_), TRY_RB_RE23.search(blob2_))
assert "adds at once, with no read-back or Yes step" in R004_STATUS23 and "'Try again' on a failed-task card goes " \
    "straight to ready, with no confirm and no model call" in R004_STATUS23
# S8: the nits
assert I["R0-09"]["method"].count("'" + NOKEY_QUOTE23 + "'") == 1 and I["R0-09"]["covers"] == ["S4-02", "S4-11", "S4-31"]
assert FEAT["S4-75"]["step4_items"] == ["R6-W13"] and "fr doctor has no step 4 item" in FEAT["S4-75"]["note"]
assert row(APPIMAGE_ROW)["how"] == APPIMAGE_HOW23 and "run unpacked because this computer cannot open an AppImage " \
    "directly" in APPIMAGE_HOW23 and "a normal double-click start was not tried" in APPIMAGE_HOW23
assert page_src.count(PAGE_RULE_NEW23) == 1 and "If that raise cannot be confirmed on your PC" not in page_src
assert page_src.count('" then fails, and that is reported as a finding. ') == 1
for s_ in (PQ["Q12"]["question"], PQ["Q12"]["why"], PQ["Q12"]["default"], L["R0-02"]["pass"], L["R7-03"]["pass"]):
    assert "step P profile" in s_, s_
assert "The profile from step P" not in OWN23F and "earlier real project" not in OWN23F and \
    "earlier test's profile" not in OWN23F
# every coverage row whose items (or its named part) are all done says so first
DONE_ROWS23 = (INSTALL_ROW, APPIMAGE_ROW, SETUP_LATER_ROW)
for name_ in DONE_ROWS23:
    assert row(name_)["how"].startswith("Done: ") and words(row(name_)["how"]) <= 30, name_
for r_ in cov["rows"]:
    if r_["how"].startswith(("Done", "Part done")):
        assert r_["how"].startswith(("Done: ", "Part done: ")), r_["how"]
assert sum(r_["how"].startswith("Done: ") for r_ in cov["rows"]) == 3
for prof_ in ("fr-4-rehearsal,", "fr-4-rehearsal2", "fr-4-vault", "fr-4-appimage", "fr-4-nokey", "fr-4smoke"):
    assert prof_ in I["R0-02"]["method"], prof_
assert RUNS["R0"]["setup"].endswith(R0_SETUP_ADD23) and "ls -d /home/frp/.claude*" in R0_SETUP_ADD23
# no internal codes, Q6/Q7 or banned words on the owner lines this round wrote; word limits hold
for x_ in ("R0-02", "R0-03", "R0-04", "R0-07", "R0-14", "R3b-08", "R6-W12", "R6-W16b", "R7-03"):
    assert words(L[x_]["how"]) <= 35 and words(L[x_]["pass"]) <= 35 and words(L[x_]["title"]) <= 12, x_
    for k_ in ("how", "pass", "title"):
        assert not OWN_ID_RE.search(L[x_][k_]), (x_, k_)
        for bad_ in ("check 23", "check 22", "stand-in model \"fake\"", "S4-", "GET /setup", ".claude"):
            assert bad_ not in L[x_][k_], (x_, k_, bad_)
for s_ in (APPIMAGE_HOW23, SETUP_LATER_HOW23, INSTALL_HOW23, SANDBOX_HOW23):
    assert words(s_) <= 30 and not OWN_ID_RE.search(s_), s_
for s_ in (CC_FILES23, PQ4_WHY_ADD23, PQ["Q12"]["question"], PQ["Q12"]["why"], PQ["Q12"]["default"]):
    assert not OWN_ID_RE.search(s_) and "check 23" not in s_, s_
assert not re.search(r"\bQ[67]\b", LIVE23F) and "(in part)" not in OWN23F
for bad_ in ("fr-4b", "fr-4c", "shelf-c", "shelf-q"):
    assert bad_ not in OWN23F, bad_
assert all(words(t_) <= lim_ for _, t_, lim_ in written if lim_), "an owner text over its word limit"
# the record of this round
v23_ = p["verification"]["v4_fix23"]
assert list(p["verification"])[-1] == "v4_fix23" and list(v23_["decisions"]) == ["S%d" % k for k in range(1, 9)]
assert (v23_["s1_code"], v23_["s2_s3_code"], v23_["s4_code"], v23_["s5_code"], v23_["s6_s7_code"], v23_["s8_code"]) == \
    (S1_CODE, S2_S3_CODE, S4_CODE, S5_CODE, S6_S7_CODE, S8_CODE)
assert v23_["totals"].startswith("unchanged: planned 44.06, conditional 1.55") and v23_["applied"] == applied
assert v23_["lists"]["drafts"] == 54 and len(applied) > 60
