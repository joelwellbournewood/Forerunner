# ---------- check 22: Q1-Q8 on the final state ----------
LIVE22F = json.dumps({k: v for k, v in p.items() if k not in ("verification", "changes_after_review")},
                     ensure_ascii=False)
OWN22F = json.dumps([cov, own, pq, pr, pf, rev], ensure_ascii=False)


def live_strings22():  # every string of the live plan (verification and the review history left out)
    out_ = []

    def walk_(o_, path_):
        if isinstance(o_, str):
            out_.append((path_, o_))
        elif isinstance(o_, dict):
            for k_, v_ in o_.items():
                walk_(v_, path_ + "." + str(k_))
        elif isinstance(o_, list):
            for j_, v_ in enumerate(o_):
                walk_(v_, "%s[%d]" % (path_, j_))
    for k_, v_ in p.items():
        if k_ not in ("verification", "changes_after_review"):
            walk_(v_, k_)
    return out_


# Q1: R3a's start check runs once, before R3a-01's first call; later calls allow only the ledger's own change
m3a01_ = I["R3a-01"]["method"]
assert m3a01_.startswith(R3A01_START22) and m3a01_.count(R3A01_START22) == 1
assert "R3a's start check runs once, before R3a-01's first call" in m3a01_
assert m3a01_.count("`git -C /home/user/Forerunner status --porcelain` must print nothing") == 1
assert LATER22 in m3a01_ and LATER22 in RUNS["R3a"]["setup"] and LIVE22F.count(LATER22) == 2
assert "may print only ' M tests/live/spend.json'" in LATER22 and "tests/live/src/ledger.ts:4-8" in LATER22
assert "HEAD may be " + WORK20_SHORT + " or a fix commit recorded under R3a's stop rule (runs[R3a].stops[0])" in LATER22
assert RUNS["R3a"]["setup"].count("R3a-01's start check, run once before R3a-01's first call: " + HEAD_CHECK21) == 1
assert "before any call, R3a-01's start check" not in LIVE22F and "Start condition (check 21)" not in LIVE22F
for x_ in ("R3a-02", "R3a-03", "R3a-06"):  # the later R3a items do not repeat the empty-status check
    assert "must print nothing" not in I[x_]["method"], x_
# Q2: both R2-05 restarts, and R6-W16b's, name Stop now, a cancel and a new task with the same text
m205_ = I["R2-05"]["method"]
assert m205_.count(R205_RESTART22) == 1 and m205_.count(R205_RULE22) == 1
assert "start again as the restart in the source steps below says (check 22: R6-W16b's steps, with the raise to the " \
    "spend plus CHF 0.40)" in m205_
for have_ in ("press Stop now", "cancel that task (Tasks tab -> Cancel -> 'Cancel task'", "to that spend plus CHF 0.40",
              "make a new task with the same text", "the cancelled one stays cancelled", "wait at least 65 s",
              "None of this makes a model call", CANCEL_WAKE22, "After a restart, the new task's run is the one judged."):
    assert have_ in R205_RESTART22, have_
assert "cancel the run, wait 65 s and start again" not in m205_ and \
    "cancel and start again with spend plus CHF 0.40." not in m205_
assert "0 ledger rows " + JUDGED22 + ";" in I["R2-05"]["bar"]
w16b_m22 = W16B["method"]
assert "press Stop now" in w16b_m22 and "'Cancel task'" in w16b_m22
for have_ in ("make a new task with the same text; the cancelled one stays cancelled",
              CANCEL_WAKE22 + ". After a restart, the new task's run is the one judged.",
              "Setting the spend plus CHF 0.40 is a raise and asks 'Confirm on this device'"):
    assert w16b_m22.count(have_) == 1, have_
assert "task.ts:807-808" in CANCEL_WAKE22 and "budget-card.ts:636-645, wakeBudgetWaitsDetailed" in CANCEL_WAKE22 and \
    "if (task?.status !== \\\"needs_human\\\") continue;" in json.dumps(CANCEL_WAKE22)
# Q3: R6-W16b's restart names both pause lines
assert w16b_m22.count("If the first line says 'too little to wrap up' or 'less than its first step may cost', start "
                      "again this way (check 21; check 22: after either line):") == 1
assert "If the first line says 'too little to wrap up', start again this way" not in w16b_m22
assert "0 ledger rows " + JUDGED22 + " and before the raise to CHF 12" in W16B["bar"]
# Q4: one rule for an unconfirmed raise; no live text says it 'counts as not run, not failed'
for s_ in (LIVE22F, OWN22F, page_src):
    assert "not run, not failed" not in s_ and "counts as not run, not" not in s_
assert w16b_m22.count(W16B_RULE22) == 1 and w16b_m22.count(ONE_RULE_PC22) == 2
assert "record 'Windows 80% words not seen' and go on to the raise to CHF 12" not in w16b_m22
assert "or the raise could not be confirmed" not in LIVE22F and "or the cap's raise could not be confirmed" not in LIVE22F
assert W16B["bar"].endswith(W16B_BAR_RULE22) and "Variant A counts as not run if its words were not yet seen" in \
    W16B_BAR_RULE22 and "Variant A counts as not run if its words were not yet seen" in W16B_RULE22
assert m205_.count("This is the one rule for any raise of the cap in R2-05 that cannot be confirmed") == 1
assert "on its own fresh profile it fails R2-05; on fr-4 the stop-and-ask below applies" in R205_RULE22
assert RUNS["R6"]["stops"][4] == R6_STOP22 and "(or, by the same rule, its restart's or its reset's raise; check 22)" in \
    p["windows"]["facts"][7]
assert [x_ for j_, x_ in enumerate(RUNS["R6"]["stops"]) if j_ != 4] == \
    [x_ for j_, x_ in enumerate(R6_STOPS_BEFORE22) if j_ != 4]
assert "or a restart's raise to the spend plus CHF 0.40 (check 22)" in FB["trigger"][0]
assert page_src.count(PAGE_RULE_ADD22) == 1 and L["R6-W16b"]["how"].endswith("Any unconfirmed raise: I stop and ask.")
# Q5: no fr doctor in R0-09's bar; parts (1) and (3) recorded as done; the AppImage row drops the health check
assert "doctor" not in I["R0-09"]["bar"] and "fr doctor no failed item" not in LIVE22F
assert I["R0-09"]["method"].startswith(R009_STATUS22) and "(1) Done (see the status)" in I["R0-09"]["method"] and \
    "(3) Done (see the status)" in I["R0-09"]["method"]
assert "AppImage starts to the setup assistant (done on 21 Dec: met)" in I["R0-09"]["bar"]
assert row(APPIMAGE_ROW)["how"] == APPIMAGE_HOW22 and "run the health check" not in OWN22F  # (another item's server
# keeps its own 'health check')
for s_ in (L["R0-09"]["title"], L["R0-09"]["how"], L["R0-09"]["pass"], row(APPIMAGE_ROW)["how"]):
    assert "doctor" not in s_ and "health" not in s_, s_
# Q6: the Linux update check is not tried; R6-W13 carries it on the owner's PC
assert "(2) Not tried on Linux (check 22; see the status)" in I["R0-09"]["method"]
assert "before the purge in R0-01" not in LIVE22F and "It also carries R0-09's update check" in I["R6-W13"]["unsure"]
assert (row(UPDATE_ROW)["items"], row(UPDATE_ROW)["platforms"], row(UPDATE_ROW)["how"]) == \
    (["R6-W13"], "Windows", UPDATE_HOW22) and row(UPDATE_ROW)["how"].startswith("On your PC")
assert L["R0-09"]["how"].endswith("Updating is checked on your PC.") and "update" not in L["R0-09"]["title"].lower()
# Q7, R0-04: no saved credential wherever Start is pressed; the stand-in's limits; the second free pass
m004_ = I["R0-04"]["method"]
assert m004_.startswith(R004_STATUS22) and m004_.count(R004_NOCRED22) == 1
assert "Every walk that presses Start runs on a profile with no credential saved" in R004_NOCRED22 and \
    "GET /setup shows github, anthropicApiKey and subscription all false" in R004_NOCRED22
assert I["R0-04"]["bar"] == R004_BAR22 and "Every walk that pressed Start ran on a profile with no credential saved" in \
    R004_BAR22 and "no row with a real model name" in R004_BAR22 and "The rehearsal ledger is 0" not in LIVE22F
assert "desktop-shell.log or daemon-shell.log" in R004_BAR22
assert LIVE22F.count(FREE2_22) == 3 and FREE2_22 in m004_ and FREE2_22 in I["R0-04"]["unsure"]
for have_ in ("'Preview and apply'", "'Your Claude subscription'", "'Waiting for Claude… Cancel'", "CHF 3.00",
              "'add a task' adds nothing"):
    assert have_ in R004_STATUS22, have_
assert L["R0-04"]["how"] == L004_HOW22 and "no key or sign-in saved" in L004_HOW22 and L["R0-04"]["pass"] == L004_PASS22
# Q7, R0-07: 'missing' on the PC only, or not tested
assert "the 'missing' state cannot be shown on this machine" in I["R0-07"]["method"] and \
    I["R0-07"]["method"].endswith(R007_MISSING22)
assert "'missing' on the owner's PC only if Docker is absent there, else recorded as not tested" in I["R0-07"]["bar"]
assert "For R0-07 (check 22)" in I["R6-W07"]["method"] and "missing" not in I["R0-07"]["evidence"].split("(")[0]
assert L["R0-07"]["how"] == L007_HOW22 and row(SANDBOX_ROW)["how"] == SANDBOX_HOW22
# Q7, R0-13: shows as done
assert (I["R0-13"]["status"], L["R0-13"]["status"]) == ("firm", "firm") and "R0-13" not in p["draft_items"]
assert I["R0-13"]["method"].startswith("Status (check 22): done on 21 Dec") and \
    I["R0-13"]["bar"].startswith("Done on 21 Dec (check 22): all three parts met")
assert L["R0-13"]["how"].startswith("Done") and L["R0-13"]["pass"].endswith("all met, so the Windows Credential "
                                                                               "Manager check stays planned.")
assert LISTS22["done before the runs (free parts)"] == ["R0-01", "R0-03", "R0-11", "R0-13", "R0-17"]
# Q7, fr-p: every checksum of /home/frp/fr-p leaves out the '..' lines (grep -v)
FRP_CMD22_TXT = "ls -laR /home/frp/fr-p | grep -v ' \\.\\.$' | md5sum"
assert FRP_CMD22 == "`" + FRP_CMD22_TXT + "`"
n_frp_ = 0
for path_, s_ in live_strings22():
    for m_ in re.finditer(r"md5sum", s_):
        if "/home/frp/fr-p" in s_[max(0, m_.start() - 80):m_.start()]:
            n_frp_ += 1
            assert s_[:m_.end()].endswith(FRP_CMD22_TXT), (path_, s_[max(0, m_.start() - 80):m_.end()])
    assert "find, with times" not in s_ and "listing taken before R0" not in s_, path_
    if "ls -laR /home/frp/fr-p" in s_:
        assert s_.count("ls -laR /home/frp/fr-p") == s_.count(FRP_CMD22_TXT), path_
assert n_frp_ == 4 and LIVE22F.count(FRP_MD5_22) == 4  # R0-02 and R7-03, method and bar
for x_ in ("R0-02", "R7-03"):
    assert FRP_CMD22 in I[x_]["bar"] and FRP_MD5_22 in I[x_]["bar"], x_
# Q7: the shared state in the paid runs' set-up and in R7-03; R1 is not a cold start
for x_ in ("R1", "R2", "R3b", "R4", "R5c"):
    assert RUNS[x_]["setup"] == SETUP_BEFORE22[x_] + " " + SHARED22 + (COLD22 if x_ == "R1" else ""), x_
assert SHARED_LIST22 in R703_STEP2_ADD22 and I["R7-03"]["method"].count(R703_STEP2_ADD22) == 1
assert "/home/frp/.claude" in SHARED22 and "tsx" in SHARED22 and "webview" in SHARED22
# Q8: the nits
assert "4. drive/lib4.cjs injects" in I["R0-03"]["method"] and "lib.cjs (step P's)" not in LIVE22F
assert "green).The file" not in LIVE22F and "(built in R0-10) does the following:" in I["R3a-02"]["method"]
for x_ in ("R3a-02", "R3a-03", "R3a-06"):
    assert "on merge/s4-live8" not in I[x_]["method"] + I[x_]["cost_basis"], x_
assert "on merge/s4-live8" not in LIVE22F and "fix/s4-live8" not in LIVE22F
assert "the line numbers cited are those at " + WORK20_SHORT + ", re-read for check 22" in RUNS["R3a"]["setup"]
assert cov["commit"] == COMMIT20
assert "the installed files equal that commit's build (R0-01's identity check)" in I["R0-17"]["bar"]
assert L["R0-17"]["pass"] == L017_PASS22 and "the installed app is proven to be that exact build" in L017_PASS22
# the owner lines this round wrote: plain, no internal codes, within their word limits
for x_ in ("R0-04", "R0-07", "R0-09", "R0-13", "R0-17", "R6-W16b"):
    assert words(L[x_]["how"]) <= 35 and words(L[x_]["pass"]) <= 35 and words(L[x_]["title"]) <= 12, x_
    for k_ in ("how", "pass", "title"):
        assert not OWN_ID_RE.search(L[x_][k_]), (x_, k_)
        for bad_ in ("check 22", "Q4", "Variant", "fr doctor", "GET /setup", WORK20_SHORT, "S4-"):
            assert bad_ not in L[x_][k_], (x_, k_, bad_)
for s_ in (APPIMAGE_HOW22, UPDATE_HOW22, SANDBOX_HOW22):
    assert words(s_) <= 30 and not OWN_ID_RE.search(s_), s_
assert all(words(t_) <= lim_ for _, t_, lim_ in written if lim_), "an owner text over its word limit"
# the record of this round
v22_ = p["verification"]["v4_fix22"]
assert list(p["verification"])[-1] == "v4_fix22" and list(v22_["decisions"]) == ["Q%d" % k for k in range(1, 9)]
assert (v22_["q1_code"], v22_["q2_code"], v22_["q3_code"], v22_["q4_code"], v22_["q5_q6_code"], v22_["q7_code"],
        v22_["q8_code"]) == (Q1_CODE, Q2_CODE, Q3_CODE, Q4_CODE, Q5_Q6_CODE, Q7_CODE, Q8_CODE)
assert v22_["totals"].startswith("unchanged: planned 44.06, conditional 1.55") and len(v22_["applied"]) > 60
assert v22_["lists"]["drafts"] == 55 and v22_["applied"] == applied
