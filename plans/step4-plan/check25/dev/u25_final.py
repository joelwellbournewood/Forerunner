# =====================================================================================================================
# check 25: this round's checks (U1-U5) on the final state
# =====================================================================================================================
LIVE25F = json.dumps({k: v for k, v in p.items() if k not in ("verification", "changes_after_review")},
                     ensure_ascii=False)
OWN25F = json.dumps([cov, own, pq, pr, pf, rev], ensure_ascii=False)
ALL25 = (list(strings24({k: v for k, v in p.items() if k not in ("verification", "changes_after_review")}, "plan"))
         + list(strings24({"cov": cov, "own": own, "pq": pq, "pr": pr, "pf": pf, "rev": rev}, "owner"))
         + [("gen_page.py", page_src)])
w17m_ = I["R6-W17"]["method"]
clicks_a_ = WOPT["A"]["owner_clicks"]
clicks_c_ = WOPT["C"]["owner_clicks"]
# U1 (a): the token is pasted only when R6-W17 is next; route A's and route C's set-up never ask for it earlier
assert clicks_a_[10] == CLICK11_25 and "not during set-up" in CLICK11_25 and "when this session says that check is " \
    "next" in CLICK11_25 and "never in chat" in CLICK11_25
assert [k_ for k_, c_ in enumerate(clicks_a_) if "subscription" in c_.lower()] == [10]
assert [k_ for k_, c_ in enumerate(clicks_c_) if "subscription" in c_.lower()] == [5] and \
    "Paste your subscription token only on that check's page, never during set-up or in chat." in clicks_c_[5]
assert len(clicks_c_) == 7 and [int(c_.split(".")[0]) for c_ in clicks_c_] == list(range(1, 8))
assert clicks_c_[6].startswith("7. At the end double-click 9-collect.cmd:")
# U1 (a): what the app does with only the API key under the default rule, with the code, in R6-W17's method
assert "policy.ts:68" in w17m_ and "billing-pick.ts:203-217" in w17m_ and "router.ts:265-269" in w17m_ and \
    "billing-pick.ts:778" in w17m_ and "so 'API key only' is not needed at set-up" in w17m_
# U1 (b): R6-W17's order
order_ = ["(1) Before-record, taken immediately before this check starts",
          "(2) The owner pastes the subscription token in Settings -> Accounts and keys himself.",
          "(3) Settings -> Basics -> 'Which Claude does the work' (apps/ui/src/pages/CredentialPolicySection.tsx:133",
          "(4) One small coder task", "(5) Switch-back, right after that task:",
          "(6) After-record, taken only after the switch-back", "(7) Scans, names only, never content:",
          "C:\\FrTest\\logs\\find-test-token.ps1 himself", "(8) The first paid Windows task after this check"]
at_ = [w17m_.index(o_) for o_ in order_]
assert at_ == sorted(at_) and all(w17m_.count(o_) == 1 for o_ in order_)
sw_ = w17m_[at_[4]:at_[5]]
assert sw_.index("'API key only' (packages/billing/src/policy.ts:22, :37)") < sw_.index("Then the token is removed") \
    and "policy.ts:189-193" in sw_ and "presses Change if the app asks" in sw_ and "screenshot" in sw_
assert "cmdkey /delete" in sw_ and "only with the owner's yes" in sw_ and "remove-test-token.cmd" in sw_ and \
    "'Claude: connected (API key)'" in sw_ and "Only your API key is saved: it does the work" in sw_
# U1 (c): the first paid Windows task after R6-W17 shows the API-key route in its daemon log, else R6 stops
assert "\"kind\":\"api_key\" and \"driver\":\"loop\"" in w17m_ and "'billing source picked' line" in w17m_ and \
    "daemon-shell.log" in w17m_ and "R6 stops and the owner is asked" in w17m_
assert RUNS["R6"]["stops"][5] == R6_STOP5_25 and "stop R6 and ask the owner" in R6_STOP5_25
# U1 (d): R6-W17 keeps its place; no paid Windows item after it uses the subscription; no money changes
assert RUNS["R6"]["item_ids"] == R6_ORDER_START25
for x_ in RUNS["R6"]["item_ids"][RUNS["R6"]["item_ids"].index("R6-W17") + 1:]:
    assert "subscription" not in (I[x_]["method"] + I[x_]["bar"] + I[x_]["feature"]).lower(), x_
assert all(I[x_]["cost_usd"] == I0[x_]["cost_usd"] and I[x_]["cost_range"] == I0[x_]["cost_range"] for x_ in I)
# U1 (e): the switch-back is named in R6-W17's method and bar, R6-W20's list, the page's R6-W17 card, next to Q4 and in
# route A's clicks
LEAD_BAR25 = ("the test profile has no subscription token and API key only is selected, read back; the next task's log "
              "shows the API-key route")
assert LEAD_BAR25 in I["R6-W17"]["bar"] and I["R6-W17"]["bar"].count(W17_BAR_ADD25) == 1
assert I["R6-W17"]["method"].count("So after the check " + LEAD_BAR25 + " (step (8) below).") == 1
assert "the subscription token in the test profile (Credential Manager, forerunner-step4), saved only inside R6-W17" \
    in I["R6-W20"]["method"]
assert "'API key only'" in L["R6-W17"]["how"] and "'API key only'" in L["R6-W17"]["pass"] and \
    "the next task uses the key" in L["R6-W17"]["pass"]
assert PQ["Q4"]["why"].count(PQ4_SWITCH25) == 1 and Q["Q4"]["why"].count(Q4_KEPT25) == 1
assert "'API key only'" in CLICK11_25 and "remove the token from the test profile" in CLICK11_25
assert RUNS["R6"]["setup"].endswith(R6_SETUP_NEW25) and "On Windows the subscription is used only inside R6-W17" in \
    R6_SETUP_NEW25
# U2: R7-03's end record; only entries traced to the check, only with his yes; the rest 'yours, not touched'
r703e_ = I["R7-03"]["method"]
assert r703e_.count(R703_PC_ADD25) == 1 and "C:\\FrTest\\logs\\claude-end.txt" in R703_PC_ADD25 and \
    "new or changed" in R703_PC_ADD25 and "'yours, not touched'" in R703_PC_ADD25 and TRACE24 in R703_PC_ADD25
assert I["R7-03"]["evidence"] == R703_EV25 and "claude-end.txt" in R703_EV25
U2_RULE25 = "remove only the entries that check made, and only if you agree"
for where_, s_ in (("owner Q4", PQ["Q4"]["why"]), ("owner Q9 list", PQ["Q9"]["list"][5]),
                   ("page Windows intro", WIN_INTRO25)):
    assert s_.count(U2_RULE25) == 1, where_
assert page_src.count(WIN_INTRO25) == 1 and "the entries you agree to" not in page_src + OWN25F
for old_ in ("removes only those the owner agrees to", "removes only the new entries the owner agrees to",
             "removes only those he agrees to", "removes only the entries you agree to"):
    assert old_ not in LIVE25F + OWN25F + page_src, old_
# U3: every token-prefix findstr reads the pattern file; the prefix scan is the leak test only in the test homes; the
# owner's own search for the exact token covers .claude; where the app keeps a saved key, with the code
for where_, s_ in ALL25:
    for m_ in re.finditer(r"findstr /s", s_):
        assert s_[m_.start():].startswith(SCAN25), (where_, s_[m_.start():m_.start() + 80])
    assert "/c:\"sk-ant-\"" not in s_ and "/c:\"github_pat_\"" not in s_, where_
assert sum(s_.count(SCAN25) for _, s_ in ALL25) == 4  # R6-W02's two, R6-W17's two
assert "make-scan-patterns.cmd" in I["R6-W02"]["method"] and "builds each prefix from two halves" in \
    I["R6-W02"]["method"] and I["R6-W02"]["method"].endswith(W02_PATTERNS25)
for have_ in ("Read-Host -AsSecureString", "prints only file names and a count (never the value)",
              "clears the value at the end", "C:\\FrTest\\home*, %USERPROFILE%\\.claude and %USERPROFILE%\\.claude.json",
              "packages/vault/src/open.ts:71-83", "packages/vault/src/file.ts:14-18"):
    assert have_ in W17_FIND25, have_
assert "find-test-token.ps1" in I["R6-W17"]["bar"] and "Prefix matches under .claude are information ('yours'), not a " \
    "failure." in I["R6-W17"]["bar"] and "token-search.txt" in I["R6-W17"]["evidence"]
assert "find-test-token.ps1" in clicks_c_[5] and all(l_ in clicks_c_[5] for l_ in LAUNCHERS25)
# U4
assert WIN["R6-W17"]["C"] == "yes, with the launcher" and WIN["R6-W17"]["A"] == "yes"
assert "executor.ts:693-696" in I["R3b-08"]["method"] and "executor.ts:697-699" not in LIVE25F
assert L["R1-17"]["pass"] == L117_PASS25 and L117_PASS25.startswith(
    "'Stop now' ends within 3 seconds once the app has the request, nothing more spent; the next Start reviews "
    "without rerunning.") and words(L117_PASS25) <= 35
for obj_ in (rev, rev_raw):
    assert obj_["changes"][13].count(REV13_25) == 1 and obj_["changes"][23].count(REV23_25) == 1
    assert "a08c9618" not in obj_["changes"][13] and "42.75" not in obj_["changes"][23]
assert L["R0-04"]["title"] == "Free rehearsal of every stand-in step, before any money is spent" and \
    words(L["R0-04"]["title"]) == 11
assert page_src.count(NC_WAITS25) == 1 and page_src.count(NC_NEW25) == 1 and NC_OLD25 not in page_src
assert "The Docker steps make no model call; the full-review task does" in I["R6-W07"]["method"] and \
    " No model call." not in W07_S4_25
# U5: the page's R7-03 card
assert L["R7-03"]["how"] == L703_HOW25 and L["R7-03"]["pass"] == L703_PASS25
assert "on your PC, show you new entries in .claude and whether .claude.json changed" in L703_HOW25 and \
    "remove only those the subscription check made, if you agree" in L703_HOW25
assert L703_PASS25.endswith("you saw the list; only entries you agreed to are gone; every other entry is untouched.")
# plain owner words: no internal codes or check tags, within the limits
OWN_T25 = [CLICK11_25, C_LAUNCH25, PQ4_SWITCH25, OWN_RULE25, WIN_RULE25, CC_FILES25, L17_HOW25, L17_PASS25,
           L703_HOW25, L703_PASS25, L117_PASS25, L004_TITLE25, PQ["Q4"]["why"], PQ["Q9"]["list"][5]]
for s_ in OWN_T25:
    assert not OWN_ID_RE.search(s_) and "check 2" not in s_ and "(check" not in s_, s_
for x_, k_, lim_ in (("R6-W17", "how", 35), ("R6-W17", "pass", 35), ("R7-03", "how", 35), ("R7-03", "pass", 35),
                     ("R1-17", "pass", 35), ("R0-04", "title", 12)):
    assert words(L[x_][k_]) <= lim_, (x_, k_)
assert "check 25" not in OWN25F and "check 25" not in WIN_INTRO25
for bad_ in ("Anthropic key", "Claude key", "sk-ant-", "github_pat_"):
    assert bad_ not in OWN25F, bad_
# totals unchanged (make_v4 formulas, recomputed above); U1-U5 add no model call
assert (t["planned_usd"], t["conditional_usd"], t["optional_usd"], t["optional_conditional_usd"],
        t["retry_allowance_usd"]) == (44.65, 1.2, 3.35, 0.0, 5.0)
assert (t["planned_plus_reserve_usd"], t["margin_usd"], t["margin_to_outer_bound_usd"]) == (65.85, 7.15, 28.95)
assert (RUNS["R6"]["usd"], RUNS["R6"]["items_planned_usd"], RUNS["R6"]["optional_usd"], RUNS["R6"]["stop_at_usd"]) == \
    (7.15, 7.15, 0.5, 10.0) and len(RUNS["R6"]["stops"]) == 6
# the record of this round
v25_ = p["verification"]["v4_fix25"]
assert list(p["verification"])[-1] == "v4_fix25" and list(v25_["decisions"]) == ["U1", "U2", "U3", "U4", "U5"]
assert v25_["applied"] == applied and len(applied) > 40 and v25_["lists"]["earlier self-checks changed"] == \
    EARLIER_CHANGED25
assert v25_["u1_code"] == U1_CODE and v25_["u3_code"] == U3_CODE and v25_["totals"].startswith("unchanged: planned 44.65")
