
# ---------- check 18: M1-M11 ----------
OWN_TEXT = json.dumps([cov, own, pq, pr, pf], ensure_ascii=False)
# M1
m204_ = I["R2-04"]["method"]
assert R204_EXTRA in m204_ and m204_.index(R204_EXTRA) < m204_.index("Before the session-budget part,")
assert m204_.index("set the project budget to its spend plus CHF 0.10 and Start once more.") < m204_.index(R204_EXTRA)
for have_ in (W_LOG_P, W_END_P, W_BADGE_P, W_ROW_P, "budget-card.ts:651-662", "start-gate.ts:374", "compose.ts:5581-5586",
              "runner-outer-line.test.ts:291", "docs/user-guide.md:1823-1824", "divided by 0.9", "No model call is made",
              "The words are judged here in both outcomes."):
    assert have_ in m204_, have_
b204_ = I["R2-04"]["bar"]
assert R204_BAR_ADD in b204_ and "In both outcomes the 80% words are judged here" in b204_
assert "(the method makes sure of it, so the 80% words are judged here)" not in b204_
assert I["R2-04"]["unsure"].endswith("the 80% words are judged in both outcomes, at the method's extra Start (check 18).")
assert (L["R2-04"]["how"], L["R2-04"]["pass"]) == (R204_HOW, R204_PASS) and words(R204_HOW) <= 35 and words(R204_PASS) <= 35
assert "one more Start runs nothing and shows the 80% words" in R204_PASS
for x in ("R2-05", "R2-06", "R6-W16b"):
    assert "(R2-04 judges those words)" in I[x]["bar"], x
assert [I["R2-04"][k] for k in ("cost_usd", "cost_range", "cost_basis")] == KEEP["R2-04 cost"]
# the quoted words are the join's templates filled in (stop-words.ts lineLimitWords, lineWayOut, lineSentence,
# outerLineLogText, lineStatusText; task-words.ts)
for lvl_, lim_, way_ in (("project", "the project's budget of CHF 0.30", "raise it in Settings"),
                         ("month", "this month's cap of CHF 0.30", "raise it in Settings, or wait for next month")):
    end_ = "'No new task started past 80%% of %s: %s.'" % (lim_, way_)
    assert end_ == (W_END_P if lvl_ == "project" else W_END_M), lvl_
    log_ = "did not start: no new task starts past 80%% of %s; %s.'" % (lim_, way_)
    assert log_ in (W_LOG_P if lvl_ == "project" else W_LOG_M), lvl_
    short_ = lim_.split(" of CHF")[0]
    assert ("'Stopped at 80%% of %s'" % short_) == (W_BADGE_P if lvl_ == "project" else W_BADGE_M)
    assert ("'Waits: %s is past 80%%'" % short_) == (W_ROW_P if lvl_ == "project" else W_ROW_M)
# M2
w16b18_ = I["R6-W16b"]["method"]
assert W16B_ADD in w16b18_ and W16B_EXTRA in w16b18_
assert w16b18_.index(W16B_ADD) < w16b18_.index("Press Start session.") < w16b18_.index(W16B_EXTRA) \
    < w16b18_.index("Then raise the cap to CHF 12 in Settings")
assert w16b18_.index("Read every sentence of R2-05 Variant A, the toast and the tray.") < w16b18_.index(W16B_EXTRA)
for have_ in ("'Priority' set to Low", W_LOG_M, W_END_M, W_BADGE_M, W_ROW_M, "budget-card.ts:651-659",
              "The paused research task stays paused", "Then cancel the small task", "'Cancel task'",
              "'Windows 80% words not seen'", "none of this makes a model call"):
    assert have_ in w16b18_, have_
assert NO_80_W16B in I["R6-W16b"]["bar"] and NO_80 not in I["R6-W16b"]["bar"]
assert "The 80% words on Windows are judged here (check 18)" in I["R6-W16b"]["bar"]
assert (L["R6-W16b"]["how"], L["R6-W16b"]["pass"]) == (W16B_HOW18, W16B_PASS18)
assert words(W16B_HOW18) <= 35 and words(W16B_PASS18) <= 35
assert "Start again" in W16B_HOW18 and "cancel the small task" in W16B_HOW18 and "the 80% words" in W16B_PASS18
assert "(check 18)" in I["R6-W16b"]["evidence"]
assert [I["R6-W16b"][k] for k in ("cost_usd", "cost_range", "cost_basis", "cut_rank", "status")] == KEEP["R6-W16b cost"]
assert "Windows: no new task starts" in ROW80["how"] and ROW80["items"] == ["R0-16", "R2-04", "R6-W16b"]
# M3
assert W02_HOME2 in I["R6-W02"]["method"] and "forerunner-step4b" in I["R6-W02"]["bar"]
assert "over C:\\FrTest\\home2 too on that route" in I["R6-W02"]["bar"]
assert '"C:\\FrTest\\home\\*" "C:\\FrTest\\home2\\*"' in I["R6-W02"]["method"]
assert L["R6-W02"]["pass"] == W02_PASS18 and words(W02_PASS18) <= 35
assert (L["R6-W02"]["how"], L["R6-W02"]["title"]) == (KEEP["R6-W02 how"], KEEP["R6-W02 title"])
# M4
assert pr["before_check"] == {"R6-W16b": BEFORE_W16B} and words(BEFORE_W16B) <= 35
assert RUNS["R6"]["item_ids"].index("R6-W16b") < RUNS["R6"]["item_ids"].index("R6-W02")
assert 'PRE = pr.get("before_check", {})' in page_src and '<li class="pre">' in page_src
# M5
assert CUT_CLICK in p["windows"]["options"][0]["owner_clicks"][5] and "CHF 0.30" in p["windows"]["options"][0]["owner_clicks"][5]
assert "if R6-W16b is cut for money, the cap is set to CHF 12 instead (route A's click 6)" in RUNS["R6"]["setup"]
assert "set to CHF 12 at the start if R6-W16b is cut for money" in p["windows"]["facts"][4]
assert "If that check was cut for money, the cap is set to \"\n             \"CHF 12 at the start instead." in page_src
# M6
assert RUNS["R6"]["stops"][4] == R6_STOP18 and len(RUNS["R6"]["stops"]) == 5
for s_ in (R6_STOP18, I["R6-W16b"]["method"], p["windows"]["facts"][7]):
    assert "second Windows test profile" in s_ and "second, shorter window" in s_ and "either way" in s_, s_[:80]
    assert "once more" in s_ and "with the fixed build installed" in s_, s_[:80]
assert "second fresh Windows test profile" not in LIVE_JSON and "second fresh Windows test profile" not in page_src
assert Q["Q1"]["why"].endswith(Q1_ADD) and PQ["Q1"]["why"].endswith("re-checking it needs a second, shorter window at "
                                                                     "your PC.")
assert len(p["windows"]["facts"]) == 8
# M7
assert "win_nc_line" in page_src and '<p class="fbw">{E(win_nc_line)}</p>' in page_src
assert ttl("R6-W16") == "A task's own budget stops work midway on Windows, as on Linux"
assert I["R6-W16"]["never_cut"] and I["R6-W02"]["never_cut"]
# M8
for x_, s_ in FIX_STATUS.items():
    f_ = next(f for f in p["pre_step4_fixes"] if f["id"] == x_)
    assert f_["status"] == s_ and s_ in f_["why"], x_
    assert s_ in PF[x_]["why"].replace("This is being", "being"), x_
    assert s_ in L[x_]["how"].replace("Being joined", "being joined"), x_
for x_ in ("R0-10", "R0-15", "R0-16"):
    assert "done and accepted by an independent review" in I[x_]["method"], x_
assert "being joined and checked now" in I["R0-17"]["method"] and I["R0-15"]["method"].startswith(R015_STATUS)
assert I["R0-17"]["method"].startswith(R017_STATUS)
for bad in ("re-read at the join", ACCEPTED, "accepted, joined in R0-17", "and are joined in R0-17", "joined in R0-17)",
            "(the fix was accepted by an independent review)", "the fix passed an independent review",
            "The fix, accepted by an independent review,", "being joined in R0-17 (its", UL_START):
    assert bad not in LIVE_JSON and bad not in OWN_TEXT and bad not in json.dumps(rev), bad
assert LIVE_JSON.count(ACCEPTED18) == 2 and CHOSEN18 in m205 and CHOSEN18 in I["R6-W16b"]["method"]
assert ACCEPTED18 in I["R0-16"]["unsure"] and ACCEPTED18 in RUNS["R2"]["setup"].replace("its accepted", "the accepted")
assert I["R0-16"]["sources"][10] == R016_SRC18 and SUB_WORDS18 in I["R0-16"]["method"]
for cite_ in ("stop-words.ts:180-197", "stop-words.ts:170-172", "stop-words.ts:200-202", "task-words.ts:1190-1192",
              "UPDATE-LOG.md:139, U-116", ":148-154", UL_JOIN):
    assert cite_ in I["R0-16"]["method"], cite_
for gone_ in ("stop-words.ts:178-195", "stop-words.ts:168-170", "stop-words.ts:197-200", "task-words.ts:1189-1192",
              ":146-152"):
    assert gone_ not in I["R0-16"]["method"], gone_
for w_ in K9_WORDS[:4]:
    assert w_["words"] in I["R0-16"]["method"], w_["words"]  # the words themselves are unchanged in the join
assert "being joined and checked now in R0-17)" in RUNS["R3a"]["setup"]
assert "done red first and accepted by an independent review, being joined with R0-10 and checked now" in t["calendar"]
# M9
assert "on route (ii) only, where they run on fr-4, the cap is raised back to CHF 40" in RUNS["R2"]["setup"]
assert "on route (i), the expected one, R2-05's raise at its end is on its own fresh profile" in RUNS["R2"]["setup"]
assert RUNS["R2"]["stops"][2].startswith("The cap raise cannot be confirmed (R2-05's raise back to CHF 40 on fr-4, on "
                                         "route (ii) only;") and RUNS["R2"]["stops"][2].endswith(R2_STOP_I)
assert R205_P2 in m205 and R205_P2_OLD not in m205 and "'swap-money'" in R205_P2
assert "fr-4b" not in m205.split("Verification 20 Dec")[1]
# M10
assert I["R5c-23"]["unsure"].count(SUB76 + SUB_READ) == 1
assert 'rev = load("owner/revise-summary.json"' not in page_src and "rev.get(" not in page_src
assert "when your two tokens are in place and you have said go, runs that don't meet them" in page_src
assert FB["if_yes"]["plain"] == IF_YES_PLAIN_NEW and "spare test profile" in IF_YES_PLAIN_NEW
assert PQ["Q4"]["answer"] == PQ4_ANSWER_NEW and "subscription test profile" in PQ4_ANSWER_NEW
assert SUB_ROW["how"] == SUB_ROW_HOW and words(SUB_ROW_HOW) <= 30 and words(SETUP_ROW["how"]) <= 30
assert L["R5c-23"]["how"] == R523_HOW18 and words(R523_HOW18) <= 35 and words(L["R0-02"]["title"]) <= 12
assert "fresh test profile" not in OWN_TEXT and "own fresh profile" not in OWN_TEXT and "fresh profile" not in OWN_TEXT
for gone_ in ("Going on with a fresh test profile", "their own fresh profile (the expected way)",
              "runs last on the fresh test profile"):
    assert gone_ not in page_src, gone_
assert "fb_nc_qtxt" in page_src and "fb_nc_q = [e for e in FB[\"not_tried\"]" in page_src
assert "the folder C:\\FrTest itself, and C:\\FrTest\\home2 inside it" in PQ["Q9"]["list"][2]
assert "forerunner-step4nogit" in PQ["Q9"]["list"][4] and "forerunner-step4b" in PQ["Q9"]["list"][4]
assert "forerunner-step4b with C:\\FrTest\\home2 only after a yes" in Q["Q9"]["question"]
assert "14.5 hours of fixes first, 12 hours of them already done" in PQ["Q10"]["question"]
assert "12 h of them already done" in Q["Q10"]["question"] and "{fix_done:g} h of them already done" in page_src
# M11 and the rules: owner text plain, word limits
for where_, s_, lim_ in written:
    if lim_:
        assert words(s_) <= lim_, (where_, words(s_))
for x_ in L:
    assert words(L[x_]["how"]) <= 35 and words(L[x_]["pass"]) <= 35 and words(L[x_]["title"]) <= 12, x_
for r_ in ROWS:
    assert words(r_["how"]) <= 30 and words(r_["why_not"]) <= 30, r_["feature"]
assert json.loads(KEEP["plain-runs other"]) == {k: v for k, v in pr.items() if k != "before_check"}
# the record of this round
v18_ = p["verification"]["v4_fix18"]
assert list(p["verification"])[-1] == "v4_fix18" and list(v18_["decisions"]) == ["M%d" % k for k in range(1, 12)]
assert v18_["m1_code"] == M1_CODE and v18_["m2_code"] == M2_CODE and v18_["m8_code"] == M8_CODE
assert v18_["totals"].startswith("planned 42.22, conditional 1.55")
