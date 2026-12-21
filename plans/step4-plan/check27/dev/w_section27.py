# =====================================================================================================================
# check 27: W1-W4 (real helpers: every old text is asserted before it is replaced). No change here adds a model call:
# W1 says how switch-back-time.txt holds its time (UTC, the daemon log's own ISO form, written with PowerShell) and
# that step (8) and check-route.cmd compare it as text with each line's first field, in daemon-shell.log and its
# rotated copy daemon-shell.log.1; W2 gives R0-04's owner card the rehearsal's main faults and the count of the rest;
# W3 adds the press-to-app timing to the seven stop cards; W4 changes words (route C's order, the launcher
# nogit-inuse.cmd, the coverage row, R6-W17's owner pass and title, the card note, route A's click 11 and step (2),
# the known limit and two compose.ts citations). Every item's cost and every total stay as check 26 left them.
# =====================================================================================================================
w17_w_ = I["R6-W17"]["method"]
TS_FORM27 = "yyyy-MM-ddTHH:mm:ss.fffZ"
PS_UTC27 = "(Get-Date).ToUniversalTime().ToString('" + TS_FORM27 + "')"  # the lead's form (W1)
PS_CMD27 = 'powershell -NoProfile -Command "' + PS_UTC27 + '"'
TS_EX27 = "2026-12-21T10:01:56.558Z"  # the start of a real 'billing source picked' line (the rehearsal's log, line 40)
LOG1_27 = "daemon-shell.log.1"
NOGIT27 = "nogit-inuse.cmd"
SECOND27 = "(or its second task, if Git was missing)"
assert SECOND27 == SECOND_TASK26 and MARK26 == "C:\\FrTest\\logs\\switch-back-time.txt"
assert w17_w_ == w17_v_ and w17_w_.count(W17_CC26) == 1  # check 26's texts (fix26's output) are the start

# ---- W1 (plan[0], page[7]): step (5) says how the time is written, in UTC, the log's own form
W17_MARK_OLD27 = ("Right after the removal the time is written to " + MARK26 + " (route A: by the session; route C: by "
                  "remove-test-token.cmd); only log lines written after it count in step (8).")
W17_MARK27 = ("Right after the removal the time is written to " + MARK26 + " (route A: by the session; route C: by "
              "remove-test-token.cmd) in UTC, in the ISO form the daemon's log lines start with, by " + PS_CMD27
              + " (for example " + TS_EX27 + "; never the PC's local time, such as %DATE% %TIME% or a plain Get-Date; "
              "check 27): every log line starts with its UTC time in the same form (packages/platform/src/log.ts:133 "
              "'ts: new Date().toISOString()', :163 the line begins with it), so the file's time and each line's first "
              "field are compared as text, and string order is time order; only log lines written after it count in "
              "step (8).")
rep(I["R6-W17"], "method", W17_MARK_OLD27, W17_MARK27, "items[R6-W17]")

# ---- W1: step (8) compares UTC text with UTC text and reads the rotated copy too
W17_S8_OLD27 = ("(the time at the start of the line is later than the one in " + MARK26 + "; older lines in the log do "
                "not count)")
W17_S8_27 = ("(the UTC time at the start of the line, its first field, is later than the UTC time in " + MARK26
             + ", compared as text: both have the same ISO form, so string order is time order; older lines do not "
             "count; check 27)")
rep(I["R6-W17"], "method", W17_S8_OLD27, W17_S8_27, "items[R6-W17]")
W17_LOG1_OLD27 = ("on R6-W16b's yes route (apps/desktop/src-tauri/src/supervisor.rs:26, :43-45; "
                  "apps/desktop/src-tauri/src/dirs.rs:143; check 26), reads")
W17_LOG1_27 = ("on R6-W16b's yes route (apps/desktop/src-tauri/src/supervisor.rs:26, :43-45; "
               "apps/desktop/src-tauri/src/dirs.rs:143; check 26), together with " + LOG1_27 + " in the same folder if "
               "it exists (before a start the app renames a log over 5 MB to " + LOG1_27 + ", and a daemon still "
               "writing keeps writing to the renamed file: supervisor.rs:47-49, :61-82 rotate_log, :127; check 27), "
               "reads")
rep(I["R6-W17"], "method", W17_LOG1_OLD27, W17_LOG1_27, "items[R6-W17]")

# ---- W1: check-route.cmd compares the time as text and reads daemon-shell.log.1 too
W17_CR_OLD27 = ("written after the time in switch-back-time.txt in %FORERUNNER_HOME%\\logs\\daemon-shell.log and prints "
                "only")
W17_CR27 = ("written after the time in switch-back-time.txt, comparing that UTC time as text with the first field of "
            "each line, in %FORERUNNER_HOME%\\logs\\daemon-shell.log and, if it exists, %FORERUNNER_HOME%\\logs\\"
            + LOG1_27 + " (check 27), and prints only")
rep(I["R6-W17"], "method", W17_CR_OLD27, W17_CR27, "items[R6-W17]")

# ---- W4 (plan[2], page[6]): step (4) and the launcher list name nogit-inuse.cmd
W17_S4_OLD27 = "route C: the checklist's launcher for this step does the same; check 26). "
W17_S4_27 = ("route C: the owner double-clicks " + NOGIT27 + " when the checklist says so, which does the same: it "
             "starts the app without Git on the search path and keeps FORERUNNER_HOME of the profile in use; check 26; "
             "check 27). ")
rep(I["R6-W17"], "method", W17_S4_OLD27, W17_S4_27, "items[R6-W17]")
W17_LIST_OLD27 = "record-before.cmd (1), remove-test-token.cmd (5),"
W17_LIST27 = "record-before.cmd (1), " + NOGIT27 + " (4, only if Git was missing; check 27), remove-test-token.cmd (5),"
rep(I["R6-W17"], "method", W17_LIST_OLD27, W17_LIST27, "items[R6-W17]")

# ---- W4 (page[5]): step (2) and the opening paragraph name the setup assistant's buttons
W17_S2_OLD27 = "(2) The owner pastes the subscription token in Settings -> Accounts and keys himself."
W17_S2_27 = ("(2) The owner pastes the subscription token himself, never in chat: in Settings -> Accounts and keys he "
             "presses 'Open the setup assistant' (apps/ui/src/pages/SettingsPage.tsx:1023), chooses 'Claude "
             "subscription' (apps/ui/src/pages/SetupPage.tsx:621) and pastes the token into 'Subscription token' "
             "(SetupPage.tsx:688; check 27).")
rep(I["R6-W17"], "method", W17_S2_OLD27, W17_S2_27, "items[R6-W17]")
W17_OPEN_OLD27 = "the owner pastes the subscription token in Settings -> Accounts and keys himself, never in chat,"
W17_OPEN27 = ("the owner pastes the subscription token himself through Settings -> Accounts and keys and its setup "
              "assistant (step (2); check 27), never in chat,")
rep(I["R6-W17"], "method", W17_OPEN_OLD27, W17_OPEN27, "items[R6-W17]")
W17_M27 = I["R6-W17"]["method"]
W17_PAIRS27 = [(W17_S2_OLD27, W17_S2_27), (W17_S4_OLD27, W17_S4_27), (W17_MARK_OLD27, W17_MARK27),
               (W17_S8_OLD27, W17_S8_27), (W17_LOG1_OLD27, W17_LOG1_27), (W17_CR_OLD27, W17_CR27),
               (W17_LIST_OLD27, W17_LIST27)]


def w17_27(s_):
    """check 27: a check 26 text of R6-W17's Claude Code block as W1 and W4 leave it."""
    for o_, n_ in W17_PAIRS27:
        if o_ in s_:
            assert s_.count(o_) == 1, o_[:60]
            s_ = s_.replace(o_, n_, 1)
    return s_


assert all(W17_CC26.count(o_) == 1 for o_, n_ in W17_PAIRS27)
W17_CC27 = w17_27(W17_CC26)
assert W17_M27.count(W17_CC27) == 1 and W17_M27.count(W17_OPEN27) == 1
W17_DEL27, W17_LOG27, W17_STEP4_27 = w17_27(W17_DEL26), w17_27(W17_LOG26), w17_27(W17_STEP4_26)
assert W17_CC27.count(W17_DEL27) == 1 and W17_CC27.count(W17_LOG27) == 1 and W17_CC27.count(W17_STEP4_27) == 1
assert W17_DEL27 != W17_DEL26 and W17_LOG27 != W17_LOG26 and W17_STEP4_27 != W17_STEP4_26
CHECK_ROUTE27 = w17_27(CHECK_ROUTE26)
assert W17_M27.count(CHECK_ROUTE27) == 1 and CHECK_ROUTE27 != CHECK_ROUTE26 and LOG1_27 in CHECK_ROUTE27
assert W17_M27.count(W17_LAUNCH26) == 1 and W17_M27.count(W17_LIST27 + " " + W17_LAUNCH26[len("remove-test-token.cmd (5), "):]) == 1

# ---- W4 (page[5]): route A's click 11
CLICK11_A_OLD27 = ("paste your Claude subscription token in Forerunner's Settings -> Accounts and keys yourself (the one "
                   "'claude setup-token' made; never in chat).")
CLICK11_A27 = ("in Forerunner's Settings -> Accounts and keys press 'Open the setup assistant', choose 'Claude "
               "subscription' and paste your Claude subscription token (the one 'claude setup-token' made) into "
               "'Subscription token' yourself, never in chat.")
assert p["windows"]["options"][0]["id"] == "A" and p["windows"]["options"][0]["owner_clicks"][10] == CLICK11_26
CLICK11_27 = CLICK11_26.replace(CLICK11_A_OLD27, CLICK11_A27, 1)
assert CLICK11_26.count(CLICK11_A_OLD27) == 1 and CLICK11_27 != CLICK11_26
setl(p["windows"]["options"][0]["owner_clicks"], 10, CLICK11_26, CLICK11_27, "windows.options[A].owner_clicks",
     owner=True)

# ---- W4 (plan[1], plan[2]) and W1: route C's click 6, in the app's order, with nogit-inuse.cmd and the UTC time
C_LAUNCH_A_OLD27 = ("then remove-test-token.cmd right after its task " + SECOND27 + " and 'API key only' (it removes "
                    "your subscription token from the test profile in use once you type yes), then record-after.cmd")
C_LAUNCH_A27 = ("then " + NOGIT27 + " only if Git was missing, when its page says so (it starts the app without Git on "
                "the search path, in the test profile in use), then, right after its task " + SECOND27 + ", first "
                "Settings -> Basics -> 'Which Claude does the work' -> 'API key only' (press Change if asked), then "
                "remove-test-token.cmd (it removes your subscription token from the test profile in use once you type "
                "yes, and writes the time to " + MARK26 + " in UTC, the form the app's log lines start with, for "
                "example " + TS_EX27 + "), then record-after.cmd")
C_LAUNCH_B_OLD27 = "check-route.cmd (it prints only "
C_LAUNCH_B27 = ("check-route.cmd (it reads only log lines whose UTC time is later than that time, in daemon-shell.log "
                "and, if there is one, " + LOG1_27 + ", and prints only ")
assert WOPT["C"]["owner_clicks"][5] == C_LAUNCH26
assert C_LAUNCH26.count(C_LAUNCH_A_OLD27) == 1 and C_LAUNCH26.count(C_LAUNCH_B_OLD27) == 1
C_LAUNCH27 = C_LAUNCH26.replace(C_LAUNCH_A_OLD27, C_LAUNCH_A27, 1).replace(C_LAUNCH_B_OLD27, C_LAUNCH_B27, 1)
setl(WOPT["C"]["owner_clicks"], 5, C_LAUNCH26, C_LAUNCH27, "windows.options[C].owner_clicks", owner=True)
LAUNCHERS27 = ["make-scan-patterns.cmd", "record-before.cmd", NOGIT27, "remove-test-token.cmd", "record-after.cmd",
               "find-test-token.ps1", "check-route.cmd", "record-end.cmd"]
assert [l_ for l_ in LAUNCHERS27 if l_ != NOGIT27] == LAUNCHERS26
assert all(C_LAUNCH27.count(l_) == 1 for l_ in LAUNCHERS27)
at27_ = [C_LAUNCH27.index(l_) for l_ in LAUNCHERS27]
assert at27_ == sorted(at27_)
assert C_LAUNCH27.index("-> 'API key only' (press Change if asked)") < C_LAUNCH27.index("remove-test-token.cmd")
W17_LAUNCH27 = ["record-before.cmd", NOGIT27, "remove-test-token.cmd", "record-after.cmd", "find-test-token.ps1",
                "check-route.cmd"]
w17_at27_ = [W17_M27.index(l_ + " (") for l_ in W17_LAUNCH27]
assert w17_at27_ == sorted(w17_at27_) and W17_M27[w17_at27_[0]:].count(NOGIT27) == 1

# ---- W2 (page[0]): R0-04's owner card names the main faults and the count of the rest (70 words, this card only)
M004_27 = I["R0-04"]["method"]
F_HEAD27, F_END27 = "Findings for the fix phase, by name: ", ". Afterwards fr-p's checksum"
assert M004_27.count(F_HEAD27) == 1 and M004_27.count(F_END27) == 1


def top_split27(s_, sep_="; "):
    """check 27: split s_ at sep_ outside parentheses (R0-04's list of findings)."""
    out_, depth_, cur_, i_ = [], 0, "", 0
    while i_ < len(s_):
        ch_ = s_[i_]
        depth_ += (ch_ == "(") - (ch_ == ")")
        if depth_ == 0 and s_.startswith(sep_, i_):
            out_.append(cur_)
            cur_, i_ = "", i_ + len(sep_)
            continue
        cur_ += ch_
        i_ += 1
    assert depth_ == 0, s_[:80]
    return out_ + [cur_]


R004_FINDINGS27 = top_split27(M004_27[M004_27.index(F_HEAD27) + len(F_HEAD27):M004_27.index(F_END27)])
R004_NAMED_HEADS27 = ("stop presses were held in the test browser", "the Start dialog stays open after Start",
                      "chat 'add a task: <title>' adds at once", "the Start dialog fills CHF 3.00 against a CHF 0.50")
R004_NAMED27 = [f_ for f_ in R004_FINDINGS27 if f_.startswith(R004_NAMED_HEADS27)]
assert len(R004_FINDINGS27) == 10 and len(R004_NAMED27) == len(R004_NAMED_HEADS27) == 4, R004_FINDINGS27
assert R004_FINDINGS27[-1] == "fr doctor exits 1" and "24.1 s, 17.5 s and 12.3 s" in R004_NAMED27[0]
R004_MORE27 = len(R004_FINDINGS27) - len(R004_NAMED27)
NUM_WORD27 = {5: "five", 6: "six", 7: "seven"}[R004_MORE27]
assert "so the placeholder went to Anthropic (refused, 0 tokens, 0 cost)" in M004_27
L004_HOW_OLD27 = ("Done: every step the stand-in can do passed. In the first pass a sign-in placeholder was saved and "
                  "Start was refused at no cost; that is recorded as a fault and its files were removed.")
L004_HOW27 = ("Done: every stand-in step was walked. Faults to fix: Stop presses took 12 to 24 seconds to "
              "reach the app; the Start dialog covers the run bar and fills in CHF 3.00 against a 0.50 project budget; "
              "chat adds a task without reading it back; and " + NUM_WORD27 + " more. First pass: a sign-in "
              "placeholder went to Anthropic and was refused, 0 tokens, 0 cost; a fault too, files removed.")
assert words(L004_HOW27) == 68, words(L004_HOW27)  # 'passed' -> 'was walked', as the lead's example says
setv(L["R0-04"], "how", L004_HOW_OLD27, L004_HOW27, "owner R0-04", 70, owner=True)

# ---- W3 (page[1]): the press-to-app time on the seven stop cards (each limit may rise by up to 25 words)
STOP27 = list(STOP_ITEMS23)
SIX_STOP27 = ["R2-05", "R5b-04", "R5c-07", "R5c-18", "R5c-22", "R6-W16b"]
assert STOP27 == ["R1-17"] + SIX_STOP27, STOP27
R117_SENT27 = ("The time from your press to the app getting it is timed too; over 5 seconds is a fault (the free "
               "rehearsal saw 12 to 24 seconds).")
SHORT27 = "Press-to-app time over 5 seconds is a fault."
L117_PASS_OLD27 = ("'Stop now' ends within 3 seconds once the app has the request, nothing more spent; the next Start "
                   "reviews without rerunning. 'Stop after this task': counts match Tasks. 'Stop all' blocks Start; "
                   "Continue resumes.")
L117_FIRST27 = ("'Stop now' ends within 3 seconds once the app has the request, nothing more spent; next Start reviews "
                "without rerunning.")  # 'the next Start' -> 'next Start': 34 + 27 words would be 61, one over 60
L117_PASS27 = (L117_FIRST27 + " " + R117_SENT27 + " 'Stop after this task': counts match Tasks. 'Stop all' blocks "
               "Start; Continue resumes.")
assert words(L117_PASS_OLD27) == 34 and words(R117_SENT27) == 27 and words(L117_PASS27) == 60
setv(L["R1-17"], "pass", L117_PASS_OLD27, L117_PASS27, "owner R1-17", 60, owner=True)
PASS_OLD27 = {x_: L[x_]["pass"] for x_ in SIX_STOP27}
for x_ in SIX_STOP27:
    assert words(PASS_OLD27[x_]) <= 35 and PASS_OLD27[x_].endswith(".") and SHORT27 not in PASS_OLD27[x_], x_
    setv(L[x_], "pass", PASS_OLD27[x_], PASS_OLD27[x_] + " " + SHORT27, "owner " + x_, 60, owner=True)
assert PASS_OLD27["R6-W16b"] == L16B_PASS24
L16B_PASS27 = L16B_PASS24 + " " + SHORT27  # check 27: R6-W16b's pass (W3)

# ---- W4 (plan[4], page[2], page[3]): R6-W17's owner pass (50 words) and title (the lead's, 18 words), this card only
L17_PASS27 = ("The task runs, or the app says what is missing. 'API key only' is chosen while both are saved; then the "
              "token is removed, and Settings says only your API key is saved ('Claude: connected (API key)'); the next "
              "task uses the key; no file holds the token.")
assert words(L17_PASS27) == 48
setv(L["R6-W17"], "pass", L17_PASS26, L17_PASS27, "owner R6-W17", 50, owner=True)
T17_OLD27 = "Settings switched to the Claude subscription, then one task runs"
T17_27 = "Settings switched to the Claude subscription, then a small task runs (a second one if Git is missing)"
assert words(T17_27) == 18
setv(L["R6-W17"], "title", T17_OLD27, T17_27, "owner R6-W17", 18, owner=True)

# ---- W4 (page[4]): the card note names the second Windows test profile
CARD_NOTE27 = CARD_NOTE26.replace("is the second test profile if", "is the second Windows test profile if", 1)
assert CARD_NOTE27 != CARD_NOTE26 and pr["card_note"] == {"R6-W17": CARD_NOTE26}
setv(pr["card_note"], "R6-W17", CARD_NOTE26, CARD_NOTE27, "owner plain-runs.card_note", 75, owner=True)

# ---- W4 (plan[3]): the coverage row says two tasks on the PC if Git was missing (30 words)
SUB_ROW27 = row("Pay through your Claude subscription")
SUB_HOW_OLD27 = ("On Linux, the subscription test profile, with only your subscription token, runs one chat answer and one "
                 "task; on your PC one task too, cut first if money runs short.")
SUB_HOW27 = ("On Linux, the subscription test profile runs one chat answer and one task; on your PC one task (two if "
             "Git was missing), cut first if money runs short.")
assert SUB_ROW27 is SUB_ROW and words(SUB_HOW27) <= 30 and SUB_ROW27["status"] == "tested (draft method)"
setv(SUB_ROW27, "how", SUB_HOW_OLD27, SUB_HOW27, "owner coverage.rows[subscription]", 30, owner=True)

# ---- W4 (plan[5]): the known limit's delete sentence, and compose.ts:2022 where the vault is opened
KL_DEL_OLD27 = "(nothing in packages/runtime/src calls a vault's delete except fr runner-key remove)"
KL_DEL27 = ("(nothing deletes a saved Claude credential: packages/runtime/src/secrets/resolver.ts:92-94 only forwards a "
            "delete, and no caller uses it for one; check 27)")
KL_REMOVE27 = KL_REMOVE26.replace(KL_DEL_OLD27, KL_DEL27, 1)
assert KL_REMOVE26.count(KL_DEL_OLD27) == 1 and t["known_limits"][-1] == KL_REMOVE26 and len(t["known_limits"]) == 6
setl(t["known_limits"], 5, KL_REMOVE26, KL_REMOVE27, "totals.known_limits")
rep(I["R6-W01"], "method", "keyringServiceName; compose.ts:2020)", "keyringServiceName; compose.ts:2022; check 27)",
    "items[R6-W01]")
rep(I["R0-13"], "why_at_risk", "(compose.ts:2020; keyring.ts keyringServiceName)",
    "(compose.ts:2022; keyring.ts keyringServiceName; check 27)", "items[R0-13]")
setl(I["R0-13"]["sources"], 0, "packages/runtime/src/daemon/compose.ts:2020", "packages/runtime/src/daemon/compose.ts:2022",
     "items[R0-13].sources")

# ---- the owner word limits this round raises, each for its card only (W2, W3, W4)
LIM27 = dict(LIM26)
LIM27.update({("R0-04", "how"): 70, ("R1-17", "pass"): 60, ("R6-W17", "pass"): 50, ("R6-W17", "title"): 18})
LIM27.update({(x_, "pass"): 60 for x_ in SIX_STOP27})


def lim27(x_, k_):
    """check 27: an owner line's word limit (35 for how and pass, 12 for a title, or the raised one in LIM27)."""
    return LIM27.get((x_, k_), 12 if k_ == "title" else 35)


for x_ in L:
    for k_ in ("title", "how", "pass"):
        assert words(L[x_][k_]) <= lim27(x_, k_), (x_, k_, words(L[x_][k_]))
assert sorted(x_ for x_ in L if any(words(L[x_][k_]) > (12 if k_ == "title" else 35)
                                    for k_ in ("title", "how", "pass"))) == [
    "R0-04", "R1-17", "R2-05", "R5b-04", "R5c-07", "R5c-22", "R6-W16b", "R6-W17", "R7-03"]  # R5c-18's pass has 30 words
