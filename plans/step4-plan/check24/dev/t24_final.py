


# =====================================================================================================================
# check 24: T1-T9 on the final state (the round's own checks, before the files are written)
# =====================================================================================================================
LIVE24F = json.dumps({k: v for k, v in p.items() if k not in ("verification", "changes_after_review")},
                     ensure_ascii=False)
OWN24F = json.dumps([cov, own, pq, pr, pf, rev], ensure_ascii=False)


def strings24(o_, path_=""):  # every string of a JSON value, with where it is
    if isinstance(o_, str):
        yield path_, o_
    elif isinstance(o_, dict):
        for k_, v_ in o_.items():
            yield from strings24(v_, path_ + "/" + str(k_))
    elif isinstance(o_, list):
        for j_, v_ in enumerate(o_):
            yield from strings24(v_, path_ + "[%d]" % j_)


ALL24 = (list(strings24({k: v for k, v in p.items() if k not in ("verification", "changes_after_review")}, "plan"))
         + list(strings24({"cov": cov, "own": own, "pq": pq, "pr": pr, "pf": pf, "rev": rev}, "owner"))
         + [("gen_page.py", page_src)])
# totals (make_v4 formulas, recomputed above): T4 moves R3b-08's 0.35 to planned, T5 adds two first runs of 0.12
assert (t["planned_usd"], t["conditional_usd"], t["retry_allowance_usd"], t["planned_plus_reserve_usd"]) == \
    (44.65, 1.2, 5.0, 65.85)
assert (t["margin_usd"], t["margin_to_outer_bound_usd"], t["optional_usd"], t["optional_conditional_usd"]) == \
    (7.15, 28.95, 3.35, 0.0)
assert round(44.06 + 0.35 + 2 * FIRST_RUN24, 2) == t["planned_usd"]
assert (RUNS["R6"]["usd"], RUNS["R6"]["items_planned_usd"], RUNS["R6"]["stop_at_usd"]) == (7.15, 7.15, 10.0)
assert RUNS["R6"]["usd"] < RUNS["R6"]["stop_at_usd"]
assert (t["never_cut_usd"], t["never_cut_count"]) == (24.55, 47) and (t["hours_runs"], t["hours"]) == (44.75, 59.25)
assert len(p["draft_items"]) == 54
# T1: the .claude before-record is taken immediately before R6-W17, the after-record right after it
w17f_ = I["R6-W17"]["method"]
b_at_ = w17f_.index("Before-record, taken immediately before this check starts (R6-W20 only names the step)")
a_at_ = w17f_.index("After-record, taken right after this check ends")
assert b_at_ < a_at_ < w17f_.index("Source steps (map-windows.json W-17):") and w17f_.count("Before-record") == 1
assert "R6-W20 only names this step" in I["R6-W20"]["method"] and "claude-before.txt" not in I["R6-W20"]["method"] + \
    I["R6-W20"]["evidence"]
for where_, s_ in ALL24:
    for bad_ in ("R6-W20 records them", "R6-W20 records Claude", "R6-W20's before-record", "records them first"):
        assert bad_ not in s_, (where_, bad_)
assert {x_ for x_ in I if "claude-before.txt" in json.dumps(I[x_])} == {"R6-W17", "R7-03"}
# T1: R7-03 removes nothing without the owner's yes; the bar says so
r703f_ = I["R7-03"]["method"]
assert r703f_.count(R703_PC_ADD24) == 1 and "remove those only with his yes in that same list, and nothing else" in \
    R703_PC_ADD24 and TRACE24 in R703_PC_ADD24
assert "the owner saw the list of new entries; only entries he agreed to are gone; every other entry is untouched" in \
    I["R7-03"]["bar"]
for gone_ in ("remove only the files and folders the subscription check added", "removes only what",
              "remove only what the check added"):
    assert gone_ not in r703f_ + I["R7-03"]["bar"], gone_
assert "removes only those the owner agrees to" in Q4_NEW24 and "removes only the entries you agree to" in Q9_CC_NEW24
assert "remove only the entries you agree to" in PQ4_NEW24 and "remove only the entries you agree to" in CC_FILES24
# T2: no text keeps a copy of .claude.json in C:\FrTest; only names, sizes and hashes are recorded there
FRT_RE24 = re.compile(r"C:\\FrTest\\[^\s,;)'\"]+")
for where_, s_ in ALL24:
    assert not re.search(r"claude\.json\.before(?!-step4)", s_), where_
    for m_ in FRT_RE24.finditer(s_):
        assert "claude" not in m_.group(0).lower() or m_.group(0).rstrip(".") in (
            "C:\\FrTest\\logs\\claude-before.txt", "C:\\FrTest\\logs\\claude-after.txt"), (where_, m_.group(0))
    for sent_ in re.split(r"(?<=[.;:])\s", s_):
        if ".claude.json" in sent_ and "copy" in sent_.lower() and "FrTest" in sent_:
            assert "no copy" in sent_.lower() or "outside" in sent_, (where_, sent_[:200])
assert LIVE24F.lower().count("no copy of .claude.json is kept in c:\\\\frtest") == 3  # R6-W17, R6-W20, R6's setup
assert CLAUDE_COPY24 in R703_PC_ADD24 and CLAUDE_COPY24 in R703_BAR_ADD24 and CLAUDE_COPY24 in A_RISK24
assert "never opens, prints or sends" in W17_CC24 and "he deletes it when he has decided, or the session deletes it " \
    "with his yes" in R703_PC_ADD24
# T3: the page, question 4 and question 9 say that he decides about .claude.json
assert page_src.count(DECIDE24) == 1 and page_src.count(WIN_INTRO24) == 1
assert PQ["Q4"]["why"].endswith(DECIDE24) and PQ["Q9"]["list"][5].endswith(DECIDE24) and DECIDE24 in CC_FILES24
assert PQ["Q9"]["question"] == PQ9_Q24 and EXCEPT24 in Q["Q9"]["question"] and L["R6-W20"]["pass"] == L20_PASS24
for where_, s_ in ALL24:  # every 'each has an undo' is followed by the .claude.json exception
    for m_ in re.finditer(r"(?i)each (?:change )?has (?:an|its) undo", s_):
        assert EXCEPT24 in s_[m_.end():m_.end() + 60], (where_, s_[m_.start():m_.end() + 60])
# T4: R3b-08 always runs; it is not conditional and not called a fallback
assert I["R3b-08"]["conditional"] == "" and "fallback" not in I["R3b-08"]["area"].lower() and \
    not I["R3b-08"]["feature"].startswith("Fallback")
assert I["R3b-08"]["feature"] == R3B08_FEAT24 and R3B08_MONEY24 in I["R3b-08"]["method"]
assert "R3b-08" not in [i_["id"] for i_ in cond_needed] and rev["changes"][9] == REV9_24 == rev_raw["changes"][9]
assert "conditional" not in REV9_24 and "used only if" not in REV9_24
# T5: R6-19 and R6-W09 name and price a first run in a new app-made project
for x_, name_ in (("R6-19", "gen-site"), ("R6-W09", "hooks-site")):
    m_ = I[x_]["method"]
    assert m_.count("Seeding " + name_ + " on Windows (check 24)") == 1, x_
    assert "its first task is a one-line coder task with Light review" in m_ and "about USD 0.12" in m_, x_
    assert "C:\\FrTest\\seed\\" + name_ + "\\" in m_ and "certutil -hashfile <file> SHA256" in m_, x_
    assert "first run, about USD 0.12" in I[x_]["cost_basis"], x_
    assert I[x_]["cost_usd"] == L[x_]["cost_usd"] == cost_now24(x_)[0] and I[x_]["cost_range"] == cost_now24(x_)[1], x_
assert (I["R6-19"]["cost_usd"], I["R6-W09"]["cost_usd"]) == (1.27, 1.12)
assert (I["R6-19"]["cost_range"], I["R6-W09"]["cost_range"]) == ("0.92-1.62", "0.62-1.62")
assert "small first task" in L["R6-19"]["how"] and "first runs one small task" in L["R6-W09"]["how"]
# T6: after R6-W17 the names-only token scan runs again over the test homes and the new or changed .claude files
assert w17f_.count(W17_SCAN24) == 1 and a_at_ < w17f_.index("Token scan, right after the check") and \
    "C:\\FrTest\\home2" in W17_SCAN24 and "new and matches, or its sha256 changed and it matches" in W17_SCAN24
assert I["R6-W17"]["bar"].endswith(W17_BAR_ADD24) and L["R6-W17"]["pass"] == L17_PASS24
# T7: Run 1 rehearsed what the stand-in can do; R0-04's title and feature say the same
assert pr["plain"]["R0"].count(RUN1_OWNER24) == 1 and RUNS["R0"]["plain"].count(RUN1_PLAN24) == 1 and \
    REHEARSED24 in RUN1_OWNER24 and "rehearse every click" not in pr["plain"]["R0"] + RUNS["R0"]["plain"]
assert L["R0-04"]["title"] == L004_TITLE24 and I["R0-04"]["feature"] == R004_FEAT24
# T8: route A's go/no-go asks him to start Docker before any switch; an absent Docker leaves the Docker items not tried
ago_ = WOPT["A"]["go_no_go"]
assert ago_.count(A_GO24) == 1 and "the owner is asked to start Docker Desktop" in A_GO24 and \
    "Docker alone never moves the run to route C" in A_GO24 and A_GO_OLD24 not in ago_
assert WOPT["C"]["go_no_go"] == C_GO24 and "the owner starts it" in C_GO24 and DOCKER_RULE24 in C_GO24
assert pr["windows"]["A"]["go"] == PRA_GO24 and PRA_GO24.index("I ask you to start it") < \
    PRA_GO24.index("We switch to route C only if")
assert pr["windows"]["C"]["go"] == PRC_GO24 and "nothing is installed" in PRC_GO24
assert RUNS["R6"]["stops"][2] == R6_STOP2_24 and p["windows"]["recommendation"].count(REC24) == 1
assert I["R6-W07"]["method"].count(W07_S4_24) == 1 and I["R6-W08"]["method"].count(W08_NODOCKER24) == 1
assert t["never_cut"][5].endswith("recorded as not tried, with the other Docker items; check 24)")
assert t["known_limits"][-1] == KL_DOCKER24 and len(t["known_limits"]) == 5
for x_ in ("R6-W07", "R6-W08", "R6-W09", "R6-W10", "R6-W11", "R6-19", "R5c-21"):
    assert x_ in DOCKER_ITEMS24, x_
assert "If Docker Desktop is not on your PC, nothing is installed for it" in page_src
# T9: the nits
assert "/home/frp/.claude, /home/frp/.claude.json and /tmp/claude-30033 on this route: " \
       "packages/runtime/src/agent/sdk.ts:630-638" in I["R5c-23"]["method"] and ":1683-1686" in I["R5c-23"]["method"]
r703s_ = r703f_[r703f_.index("2. Delete the step 4 profiles"):r703f_.index(" 3. Run the final secret scan")]
for prof_ in SIX24:  # R7-03 names all six throwaway profiles in step 2 and in its bar
    assert re.search(re.escape(prof_) + r"(?![\w-])", r703s_), prof_
    assert re.search(re.escape("/home/frp/" + prof_) + r"(?![\w-])", I["R7-03"]["bar"]), prof_
assert I["R6-W07"]["feature"] == W07_FEAT24 and ("E" + SHOWN24[1:]) in I["R6-W07"]["bar"] and WIN["R6-W07"]["title"] == W07_FEAT24
assert L["R6-W07"]["title"] == L07W_TITLE24 and L["R6-W07"]["pass"] == L07W_PASS24
assert I["R1-17"]["bar"].count(R117_BAR24) == 1 and "from the daemon's stop log line to the end of the run" in R117_BAR24
assert L["R6-W16b"]["pass"] == L16B_PASS24 and "(if the check was started again, the new task's)" in L16B_PASS24
assert (L["R0-03"]["how"], L["R0-11"]["how"]) == (L003_HOW24, L011_HOW24)
assert L003_HOW24.startswith("Part done: ") and L011_HOW24.startswith("Part done: ")
assert "Sandbox" not in L["R0-17"]["pass"] and "R0-07 reads the Sandbox card" in I["R0-17"]["bar"]
assert L["R0-04"]["how"] == L004_HOW24 and "a sign-in placeholder was saved and Start was refused at no cost" in L004_HOW24
# plain owner words: no internal codes, no check tags, within the limits; earlier rules hold
OWN_T24 = [L[x_][k_] for x_ in ("R0-03", "R0-04", "R0-11", "R0-17", "R6-19", "R6-W07", "R6-W09", "R6-W16b", "R6-W17",
                                "R6-W20") for k_ in ("how", "pass", "title")]
OWN_T24 += [PQ["Q1"]["default"], PQ["Q4"]["why"], PQ["Q9"]["question"], CC_FILES24, pr["windows"]["A"]["go"],
            pr["windows"]["C"]["go"], pr["plain"]["R0"]]
for s_ in OWN_T24:
    assert not OWN_ID_RE.search(s_) and "check 2" not in s_ and "(check" not in s_, s_
for x_ in ("R0-03", "R0-04", "R0-11", "R0-17", "R6-19", "R6-W07", "R6-W09", "R6-W16b", "R6-W17", "R6-W20"):
    assert words(L[x_]["how"]) <= 35 and words(L[x_]["pass"]) <= 35 and words(L[x_]["title"]) <= 12, x_
for r_ in cov["rows"]:
    assert words(r_["how"]) <= 30 and words(r_["why_not"]) <= 30, r_["feature"]
assert "check 24" not in OWN24F and "check 24" not in WIN_INTRO24
assert not re.search(r"\bQ[67]\b", LIVE24F) and "(in part)" not in OWN24F
for bad_ in ("fr-4b", "fr-4c", "shelf-c", "shelf-q"):
    assert bad_ not in OWN24F, bad_
assert all(words(t_) <= lim_ for _, t_, lim_ in written if lim_), "an owner text over its word limit"
assert json.dumps(rev).isascii() and json.dumps(rev_raw).isascii()
# the record of this round
v24_ = p["verification"]["v4_fix24"]
assert list(p["verification"])[-1] == "v4_fix24" and list(v24_["decisions"]) == ["T%d" % k for k in range(1, 10)]
assert (v24_["t1_t2_t6_code"], v24_["t4_t5_code"], v24_["t8_code"], v24_["t9_code"]) == \
    (T1_T2_T6_CODE, T4_T5_CODE, T8_CODE, T9_CODE)
assert v24_["totals"].startswith("planned 44.65 (44.06 + 0.35 + 2 x 0.12), conditional 1.20") and \
    v24_["applied"] == applied and len(applied) > 60
assert v24_["lists"]["drafts"] == 54 and v24_["lists"]["earlier self-checks changed"] == EARLIER_CHANGED24
