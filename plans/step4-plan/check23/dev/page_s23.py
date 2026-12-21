
# 9o. check 23's S1-S8 (plan, owner files and page)
v23 = plan["verification"].get("v4_fix23", {})
ok(list(plan["verification"])[-1] == "v4_fix23" and list(v23.get("decisions", {})) == [f"S{k}" for k in range(1, 9)]
   and all(v23.get(k) for k in ("s1_code", "s2_s3_code", "s4_code", "s5_code", "s6_s7_code", "s8_code"))
   and v23.get("applied") and v23.get("totals", "").startswith("unchanged: planned 44.06")
   and "S1-S8 add no model call" in v23.get("totals", ""),
   "verification.v4_fix23 is recorded, last, with its code lists; S1-S8 add no model call")
ok(close(T["planned_usd"], 44.06) and close(T["conditional_usd"], 1.55) and close(T["optional_usd"], 3.35)
   and close(T["optional_conditional_usd"], 0.0) and close(T["retry_allowance_usd"], 5.0)
   and close(T["planned_plus_reserve_usd"], 65.61) and close(T["margin_usd"], 7.39)
   and close(T["margin_to_outer_bound_usd"], 29.19),
   "S1-S8 change no cost: planned 44.06, conditional 1.55, optional 3.35, retries 5.00, bar end 65.61, margins 7.39 and "
   "29.19")
LIVE23 = json.dumps({k: v for k, v in plan.items() if k not in ("verification", "changes_after_review")},
                    ensure_ascii=False)
OWN23 = json.dumps([cov, list(lines.values()), pq, pr], ensure_ascii=False)
# S1: R0-04's bar is scoped to the second free pass on; R0-04 is done; steps 7, 8 and 14 first seen in the paid runs
b004 = I["R0-04"]["bar"]
h004, p004, li004 = how_pass("R0-04")
ok(b004.startswith("Done on 21 Dec (check 23; the status)")
   and ("Every walk from the second free pass on (check 22) that pressed Start ran with GET /setup showing github, "
        "anthropicApiKey and subscription all false, and no /home/frp/.claude* appeared; walk 1, which pressed Start "
        "with the subscription placeholder saved, is recorded as a finding (refused, 0 tokens, 0 cost) and its files "
        "were removed at 10:26 UTC.") in b004,
   "S1: R0-04's bar is scoped to the walks from the second free pass on; walk 1 is a finding")
ok((I["R0-04"]["status"], lines["R0-04"]["status"]) == ("firm", "firm") and "R0-04" not in plan["draft_items"]
   and I["R0-04"]["method"].startswith("Status (check 23): done on 21 Dec")
   and "So steps 1-6, 9-13, 15, 16 and part (b) passed on the stand-in." in I["R0-04"]["method"]
   and "Steps 7 plan, 8 approve and 14 merge cannot be done on the installed build" in I["R0-04"]["method"]
   and "fake-provider-shim.ts:5-6, :22" in I["R0-04"]["method"] and "main.ts:582, :646-657, :672-683" in I["R0-04"]["method"]
   and html.unescape(h004).startswith("Done: ") and "no key or sign-in was saved" in html.unescape(h004)
   and "planning, approving and merging are first seen in the paid runs" in html.unescape(p004)
   and "draft method" not in li004 and len(plan["draft_items"]) == 54,
   "S1: R0-04 shows as done (firm, 54 drafts); steps 7, 8 and 14 are first seen in the paid runs")
ok("repo-create.ts:114" in I["R0-14"]["method"] and "request-words.ts:1719-1720" in I["R0-14"]["method"]
   and "so it is first seen in the paid run" in I["R0-14"]["method"]
   and html.unescape(how_pass("R0-14")[0]).endswith("The card first shows in the paid runs.")
   and "practised in the free rehearsal" not in OWN23,
   "S1: R0-14's driver is ready ('Not now' only) and its card is first seen in the paid runs")
for s_ in (LIVE23, OWN23, TEXT_ALL):
    ok("second free pass running" not in s_ and "second free pass is running" not in s_,
       "S1: no live text, owner line or page text says the second free pass is running")
# S2: the Claude Code files on Windows
CC_LINE = ("the subscription check writes Claude Code's own files in your Windows user folder (.claude and .claude.json, "
           "the files your own Claude Code uses); the app does not keep them apart (a fault for fixing)")
ok(CC_LINE in QBY["Q9"]["list"] and CC_LINE in TEXT_ALL,
   "S2: question 9's list of PC changes names Claude Code's own files, on the page too")
ok("%USERPROFILE%\\.claude and %USERPROFILE%\\.claude.json" in I["R6-W17"]["method"]
   and "C:\\FrTest\\logs\\claude-after.txt" in I["R6-W17"]["method"]
   and "R7-03 removes only what this check added." in I["R6-W17"]["method"]
   and "CLAUDE_CONFIG_DIR" in I["R6-W17"]["unsure"]
   and "Claude Code's own files (check 23)" in RUNP["R6"]["setup"]
   and "Before R6-W17 (check 23): record whether %USERPROFILE%\\.claude and %USERPROFILE%\\.claude.json exist"
   in I["R6-W20"]["method"],
   "S2: R6-W17, R6's set-up and R6-W20 name the files, the record before and the record after")
ok("remove only the files and folders the subscription check added under %USERPROFILE%\\.claude" in I["R7-03"]["method"]
   and "Under %USERPROFILE%\\.claude only the files and folders R6-W17 added are gone" in I["R7-03"]["bar"]
   and "I record them first and at the end remove only what the check added." in QBY["Q4"]["why"],
   "S2: R7-03 removes only what the check added; question 4's why says so")
# S3: R5c-23's scan
ok("/home/frp/fr-4s, /home/frp/.claude, /home/frp/.claude.json, /tmp/claude-30033, /tmp/tsx-30033" in I["R5c-23"]["method"],
   "S3: R5c-23's exact-value scan names the Agent SDK's files on Linux")
# S4: Docker
for s_ in (LIVE23, OWN23, TEXT_ALL):
    ok("before Docker Desktop is set up" not in s_, "S4: nothing says 'before Docker Desktop is set up'")
ok("'missing' is not tested, since Docker is on both machines." in TEXT_ALL
   and "('missing' is not tested: Docker is on both machines)" in TEXT_ALL,
   "S4: the page says 'missing' is not tested on either machine")
# S5: R6-W16b's task-budget restart raises the cap and makes a new task
w16_ = I["R6-W16b"]["method"]
ok("if it is the task-budget form, start again as the 'too little to wrap up' step below says, with its raise of the cap "
   "(check 23)" in w16_ and "make a new task with the same text (the cancelled one stays cancelled)" in w16_
   and "without a cap change" not in w16_
   and "80% of the spend plus CHF 0.40 is above the spend for any spend below CHF 1.60" in w16_,
   "S5: R6-W16b's task-budget restart raises the cap to the spend plus CHF 0.40 and makes a new task")
ok(all(0.8 * (sp + 0.40) > sp for sp in [k / 100 for k in range(24, 160)]),
   "S5: for every first spend from CHF 0.24 to CHF 1.59 the new Start is below the raised cap's 80% line")
# S6: what the stand-in can do runs unaided
UNAIDED = "every step the stand-in can do runs unaided; plan, approve and merge are first seen in the paid runs"
ok(UNAIDED in I["R0-03"]["bar"] and UNAIDED in I["R0-04"]["method"]
   and html.unescape(how_pass("R0-03")[1]).startswith("Every step the stand-in can do runs unaided; plan, approve and "
                                                       "merge are first seen in the paid runs"),
   "S6: R0-03's bar, R0-04's step 3 and R0-03's page line say what runs unaided")
# S7: (a) Stop timing, (b) seeding after a first run, (c) chat 'add a task', (d) 'Try again', (e) the Start dialog
stop_ids = v23["lists"]["stop timing items"]
ok(len(stop_ids) >= 5 and all(I[x]["method"].count("Stop timing (check 23)") == 1 for x in stop_ids)
   and sum(I[x]["method"].count("Stop timing (check 23)") for x in I) == len(stop_ids)
   and all(I[x]["run"] != "R0" and float(I[x]["cost_usd"] or 0) > 0 for x in stop_ids),
   "S7 (a): every paid item that presses a Stop control records press-to-daemon time, and only those")
ok(v23["lists"]["seeded after a first run (R3b-08)"] == ["R3b-00", "R3b-05", "R3b-06", "R4-02"]
   and all("after its first run" in I[x]["method"] for x in ("R3b-00", "R3b-05", "R3b-06", "R4-02"))
   and "R0-04(b)'s route" not in LIVE23,
   "S7 (b): each app-made project is seeded after its first run (R3b-08)")
ADD_RB = re.compile(r"add a task[^.]{0,150}(read-back|read back|\bYes\b|confirm)", re.I)
TRY_RB = re.compile(r"Try again[^.]{0,80}(confirm|\bYes\b)", re.I)
for s_ in (LIVE23, OWN23, TEXT_ALL):
    s2_ = s_.replace("with no read-back or Yes step", "").replace("with no confirm and no model call", "")
    ok(not ADD_RB.search(s2_) and not TRY_RB.search(s2_) and "Yes, try again" not in s_,
       "S7 (c), (d): nothing expects a read-back or a Yes for chat 'add a task', or a confirm for 'Try again'")
ok("the Start dialog stays open after Start and covers the run bar until 'Close'" in I["R0-04"]["method"],
   "S7 (e): the Start dialog's cover of the run bar is recorded")
# S8: the nits on the page
ok("Done: the AppImage, run unpacked because this computer cannot open an AppImage directly, reached the setup "
   "assistant on an empty profile; a normal double-click start was not tried." in TEXT_ALL,
   "S8 page[3]: the AppImage row says it ran unpacked and a double-click start was not tried")
ok(html.unescape(how_pass("R6-W16b")[0]) == lines["R6-W16b"]["how"] == (
   "Cap CHF 0.30: if the check must be started again, the cap is raised a little first; Start the second task only at "
   "80–99%; raise to CHF 12. Any unconfirmed raise: I stop and ask.")
   and len(lines["R6-W16b"]["how"].split()) <= 35,
   "S8 page[5]: R6-W16b's How line, 35 words at most")
START_AGAIN = re.findall(r"[^.]*\b[Ss]tart(?:ed)? again\b[^.]*\.", TEXT_ALL)
ok(len(START_AGAIN) == 2 and all("the cap is raised a little first" in x for x in START_AGAIN),
   "S8 page[5]: 'start again' has one meaning on the page (the money check's restart, with its raise)")
ok(all(f'"{fb_title("R2-05")}" then fails, and that is reported as a finding.' in html.unescape(y) for y in fbl + ncl),
   "S8 page[6]: both stop-and-ask lines say the cap check then fails and is reported as a finding")
ok("If the raise to CHF 12 (or, if the check was cut, setting CHF 12 at the start) cannot be confirmed on your PC, I "
   "stop and ask you." in box, "S8 page[7]: the CHF 12 rule on the page")
ok("earlier test's profile" not in TEXT_ALL.lower() and "step p's profile" not in TEXT_ALL.lower()
   and TEXT_ALL.lower().count("the step p profile") >= 4
   and html.unescape(how_pass("R0-02")[1]).startswith("The step P profile is unchanged")
   and "step P profile unchanged" in html.unescape(how_pass("R7-03")[1]),
   "S8 page[8]: one name for step P's profile on the page")
DONE_ROWS = [r_["feature"] for r_ in rows if r_["how"].startswith("Done: ")]
ok(DONE_ROWS == [INSTALL_ROW, APPIMAGE_ROW, NOKEY_ROW] and not any(r_["how"].startswith("Done ") or
                                                                  "Part done" in r_["how"] for r_ in rows),
   "S8 page[9]: the three fully done coverage rows start 'Done: ' and no row marks done another way")
ok("throwaway profiles fr-4-rehearsal, fr-4-rehearsal2, fr-4-vault, fr-4-appimage, fr-4-nokey and fr-4smoke"
   in I["R0-02"]["method"]
   and "Before R0-06's first paid call on fr-4 (check 23), record whether /home/frp/.claude* exists" in RUNP["R0"]["setup"],
   "S8 page[10]: R0-02 names every throwaway profile; R0's set-up records /home/frp/.claude* before its paid cent")
# owner words: plain, short, no internal codes in the lines changed this round
for x in ("R0-02", "R0-03", "R0-04", "R0-07", "R0-14", "R6-W16b", "R7-03"):
    ok(len(lines[x]["title"].split()) <= 12, f"S1-S8: {x}'s title has 12 words at most")
    for k in ("how", "pass"):
        s_ = lines[x][k]
        ok(len(s_.split()) <= 35 and not ID_RX.search(s_)
           and not any(b in s_.lower() for b in ("check 23", "get /setup", "fr-4", "s4-", ".claude", "testenv")),
           f"S1-S8: {x}'s {k} is plain and 35 words at most")
for r_ in (INSTALL_ROW, APPIMAGE_ROW, NOKEY_ROW, SANDBOX_ROW):
    ok(len(cov_after[r_]["how"].split()) <= 30 and not ID_RX.search(cov_after[r_]["how"]),
       f"S4, S8: the row '{r_}' has a plain how of 30 words at most")
for bad in ("second free pass", "Docker Desktop is set up", "without a cap change", "fake-provider", "testenv",
            "CLAUDE_CONFIG_DIR", "/home/frp/.claude"):
    ok(bad not in TEXT_ALL, f"S1-S8: no '{bad}' on the page")
