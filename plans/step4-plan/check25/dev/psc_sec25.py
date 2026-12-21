# 9q. check 25's U1-U5 (plan, owner files and page)
v25 = plan["verification"].get("v4_fix25", {})
ok(list(plan["verification"])[-1] == "v4_fix25" and list(v25.get("decisions", {})) == [f"U{k}" for k in range(1, 6)]
   and all(v25.get(k) for k in ("u1_code", "u3_code", "applied", "lists", "deviations"))
   and v25.get("totals", "").startswith("unchanged: planned 44.65, conditional 1.20, optional 3.35"),
   "check 25: verification.v4_fix25 is the last record, with U1-U5, its code lists, applied list and totals")
ok(close(T["planned_usd"], 44.65) and close(T["conditional_usd"], 1.2) and close(T["optional_usd"], 3.35)
   and close(T["optional_conditional_usd"], 0.0) and close(T["retry_allowance_usd"], 5.0)
   and close(T["planned_plus_reserve_usd"], 65.85) and close(T["margin_usd"], 7.15)
   and close(T["margin_to_outer_bound_usd"], 28.95)
   and (RUNP["R6"]["usd"], RUNP["R6"]["items_planned_usd"], RUNP["R6"]["optional_usd"], RUNP["R6"]["stop_at_usd"])
   == (7.15, 7.15, 0.5, 10.0),
   "check 25: U1-U5 change no money: planned 44.65, conditional 1.20, optional 3.35, retries 5.00, bar end 65.85, "
   "margins 7.15 and 28.95; R6 USD 7.15 (optional 0.50) under its USD 10 stop")
with open(os.path.join(P, "check25", "backup", "owner", "coverage.json")) as fh:  # check 25: fix24's output
    cov_b25 = json.load(fh)
ok(cov_b25["rows"] == cov["rows"] and cov_b25["counts"] == cov["counts"] and cov_b25["by_area"] == cov["by_area"],
   "check 25: U1-U5 change no coverage row, count or area total")
# U1 (a), (e): the subscription token is pasted only when R6-W17 is next, on both routes
ok("'API key only'" in ra_li[10] and "remove the token from the test profile" in ra_li[10]
   and "look at both on screen" in ra_li[10]
   and not any("subscription" in x.lower() or "API key only" in x for k, x in enumerate(ra_li) if k != 10),
   "check 25, U1: route A's click 11 switches back to 'API key only' and removes the token right after the one task; "
   "no other click names the subscription")
rc25 = re.search(r'<div class="route"><h3>Route C:.*?</div>', H, re.S).group(0)
rc_li25 = [html.unescape(re.sub(r"<[^>]+>", "", x)) for x in re.findall(r"<li>(.*?)</li>", rc25, re.S)]
LAUNCH25 = ["make-scan-patterns.cmd", "record-before.cmd", "remove-test-token.cmd", "record-after.cmd",
            "find-test-token.ps1", "record-end.cmd"]
ok(len(rc_li25) == 7 and all(x_ in rc_li25[5] for x_ in LAUNCH25)
   and [rc_li25[5].index(x_) for x_ in LAUNCH25] == sorted(rc_li25[5].index(x_) for x_ in LAUNCH25)
   and "Paste your subscription token only on that check's page, never during set-up or in chat." in rc_li25[5]
   and [k for k, x in enumerate(rc_li25) if "subscription" in x.lower()] == [5],
   "check 25, U1 and U4: route C has 7 clicks; click 6 names the six launchers in order and says to paste the token "
   "only on the subscription check's page")
ok(sorted(plan["verification"]["v4_fix25"]["lists"]["route C launchers (U4)"]) == sorted(LAUNCH25),
   "check 25, U4: the recorded launcher list is the one route C names")
h17_, p17_, _ = how_pass("R6-W17")
h17_, p17_ = html.unescape(h17_), html.unescape(p17_)
ok(h17_.startswith("When I say it is next, you paste your subscription token")
   and h17_.endswith("then the token is removed and 'API key only' set.")
   and "Then the token is gone, 'API key only' shows, the next task uses the key; no file holds it." in p17_
   and h17_ == lines["R6-W17"]["how"] and p17_ == lines["R6-W17"]["pass"],
   "check 25, U1 (e): R6-W17's card says the token is pasted when the check is next and removed after it, with "
   "'API key only' and the next task on the key")
# U1 (b): R6-W17's order
w17m25 = I["R6-W17"]["method"]
STEPS25 = ["(1) Before-record, taken immediately before this check starts",
           "(2) The owner pastes the subscription token in Settings -> Accounts and keys himself.",
           "(3) Settings -> Basics -> 'Which Claude does the work' (apps/ui/src/pages/CredentialPolicySection.tsx:133",
           "(4) One small coder task",
           "(5) Switch-back, right after that task: while both credentials are still saved, 'Which Claude does the "
           "work' is set to 'API key only' (packages/billing/src/policy.ts:22, :37)",
           "(6) After-record, taken only after the switch-back",
           "(7) Scans, names only, never content",
           "(8) The first paid Windows task after this check (normally R6-W18's) must show the API-key route"]
pos25 = [w17m25.find(x_) for x_ in STEPS25]
ok(all(w17m25.count(x_) == 1 for x_ in STEPS25) and pos25 == sorted(pos25) and -1 not in pos25
   and pos25[6] < w17m25.find("C:\\FrTest\\logs\\find-test-token.ps1") < pos25[7]
   and "policy.ts:189-193" in w17m25 and "cmdkey /delete" in w17m25 and "keyring.ts:50-61" in w17m25
   and "'Claude: connected (API key)' (SettingsPage.tsx:938-943)" in w17m25,
   "check 25, U1 (b): R6-W17 runs before-record, paste, subscription rule, one task, switch-back (API key only, token "
   "removed, both read back), after-record, scans, then the next task's API-key route")
ok('reads "kind":"api_key" and "driver":"loop" (billing-pick.ts:778-789' in w17m25
   and "C:\\FrTest\\home\\logs\\daemon-shell.log (apps/desktop/src-tauri/src/supervisor.rs:26, :43-45" in w17m25
   and "If it shows the subscription route, R6 stops and the owner is asked" in w17m25,
   "check 25, U1 (c): the next paid Windows task's 'billing source picked' line must show the API-key route")
st25 = RUNP["R6"]["stops"]
ok(len(st25) == 6 and '"kind":"subscription", "driver":"sdk"' in st25[5] and "stop R6 and ask the owner" in st25[5]
   and "daemon-shell.log" in st25[5],
   "check 25, U1 (c): R6 has 6 stops; the sixth stops R6 if the next task after R6-W17 uses the subscription")
ok(plan["verification"]["v4_fix25"]["lists"]["r6_order"] == RUNP["R6"]["item_ids"]
   and RUNP["R6"]["item_ids"].index("R6-W17") + 1 == RUNP["R6"]["item_ids"].index("R6-W18"),
   "check 25, U1 (d): R6-W17 keeps its place, right before R6-W18")
LEAD_BAR25_ = ("the test profile has no subscription token and API key only is selected, read back; the next task's log "
               "shows the API-key route")
ok(LEAD_BAR25_ in I["R6-W17"]["bar"] and w17m25.count("So after the check " + LEAD_BAR25_ + " (step (8) below).") == 1,
   "check 25, U1 (e): R6-W17's method and bar name the switch-back in the lead's words")
ok(("the subscription token in the test profile (Credential Manager, forerunner-step4), saved only inside R6-W17: "
    "pasted at its start and removed right after its one task, with 'API key only' set and both read back") in
   I["R6-W20"]["method"],
   "check 25, U1 (e): R6-W20's list of PC changes says the token is saved and removed inside R6-W17")
q4p25 = html.unescape(re.search(rf'<li id="q-{QNUM["Q4"]}">.*?</li>\s*(?=<li id="q-|</ol>)', H, re.S).group(0))
ok(("On Windows you paste the token only when I say that check is next; right after its one task the token is "
    "removed and the app set to 'API key only', both shown to you on screen, and the next task must use the API key.")
   in q4p25,
   "check 25, U1 (e): question 4 on the page says the token is pasted when the check is next and removed after it")
# U2: R7-03's end record; the rule on question 4, question 9 and the Windows intro
m703_25 = I["R7-03"]["method"]
ok("take an end record with the same command as R6-W17's after-record (route C: record-end.cmd), written to "
   "C:\\FrTest\\logs\\claude-end.txt" in m703_25
   and "every entry under %USERPROFILE%\\.claude that is new or changed between them" in m703_25
   and "with .claude.json's sha256 and size in both records" in m703_25
   and "every other entry is listed as 'yours, not touched'" in m703_25
   and "claude-end.txt" in json.dumps(I["R7-03"].get("evidence", ""), ensure_ascii=False),
   "check 25, U2: R7-03 takes an end record and lists every new or changed .claude entry; others are 'yours, not "
   "touched'")
U2_RULE25_ = "remove only the entries that check made, and only if you agree"
q9p25 = html.unescape(re.search(rf'<li id="q-{QNUM["Q9"]}">.*?</li>\s*(?=<li id="q-|</ol>)', H, re.S).group(0))
win_intro25 = html.unescape(re.search(r"<p>Nothing on your PC is connected to this session yet\..*?</p>", H,
                                      re.S).group(0))
ok(U2_RULE25_ in q4p25 and U2_RULE25_ in q9p25 and U2_RULE25_ in win_intro25
   and "the entries you agree to" not in TEXT_ALL
   and U2_RULE25_ in json.dumps(QBY["Q4"], ensure_ascii=False) and U2_RULE25_ in json.dumps(QBY["Q9"], ensure_ascii=False),
   "check 25, U2: question 4, question 9 and the Windows intro say 'remove only the entries that check made, and "
   "only if you agree'")
# U3: the token-prefix searches read the pattern file; the owner's own script looks for the exact token
SCAN25_P = 'findstr /s /m /l /g:"C:\\FrTest\\logs\\scan-patterns.txt"'
n_fs25 = sum(s_.count("findstr /s") for s_ in LIVE24_STR)
ok(n_fs25 == 4 and sum(s_.count(SCAN25_P) for s_ in LIVE24_STR) == n_fs25
   and not any('/c:"sk-ant-' in s_ or "/c:\"github_pat_" in s_ for s_ in LIVE24_STR),
   "check 25, U3 (a): every names-only token search in the plan is findstr with the pattern file (4 of 4); no prefix "
   "on a command line")
ok("make-scan-patterns.cmd" in I["R6-W02"]["method"] or "make-scan-patterns" in json.dumps(I["R6-W02"]),
   "check 25, U3 (a): R6-W02 writes the pattern file once with the launcher")
ok("(Read-Host -AsSecureString)" in w17m25
   and "prints only file names and a count (never the value)" in w17m25
   and "clears the value at the end" in w17m25
   and "find-test-token.ps1 finds the test token in no file under %USERPROFILE%\\.claude" in I["R6-W17"]["bar"]
   and "Credential Manager" in I["R6-W17"]["bar"],
   "check 25, U3 (c), (d): find-test-token.ps1 asks for the token in a hidden prompt and prints names only; the bar "
   "says where the app keeps saved keys")
# U4: the small fixes
ok([r_["C"] for r_ in plan["windows"]["items_by_option"] if r_["item"] == "R6-W17"] == ["yes, with the launcher"],
   "check 25, U4: the Windows table's route C cell for R6-W17 is 'yes, with the launcher'")
ok("packages/runtime/src/session/executor.ts:693-696" in I["R3b-08"]["method"]
   and "executor.ts:697-699" not in I["R3b-08"]["method"],
   "check 25, U4: R3b-08 cites executor.ts:693-696")
R117_25 = "'Stop now' ends within 3 seconds once the app has the request, nothing more spent; the next Start reviews without rerunning."
ok(lines["R1-17"]["pass"].startswith(R117_25) and html.unescape(how_pass("R1-17")[1]).startswith(R117_25),
   "check 25, U4: R1-17's pass matches its bar, in the owner file and on the page")
with open(os.path.join(P, "owner", "revise-summary.json")) as fh:
    rs25 = json.load(fh)
ok("R1 lines 1-28 run on the installed fix build 037648c9" in rs25["changes"][13]
   and "runs 44.75 + fixes 14.5" in rs25["changes"][23]
   and close(T["hours_runs"], 44.75) and close(T["hours_fixes"], 14.5)
   and not any("a08c9618" in rs25["changes"][k_] or "42.75" in rs25["changes"][k_] for k_ in (13, 23)),
   "check 25, U4: the revise summary names build 037648c9 and the live hours (runs 44.75 + fixes 14.5)")
ok(len(lines["R0-04"]["title"].split()) == 11,
   "check 25, U4: R0-04's title has 11 words")
ok("The Docker steps make no model call; the full-review task does" in I["R6-W07"]["method"],
   "check 25, U4: R6-W07 says the Docker steps make no model call and the full-review task does")
# U5: the R7-03 card
h703_25, p703_25, _ = how_pass("R7-03")
h703_25, p703_25 = html.unescape(h703_25), html.unescape(p703_25)
ok("on your PC, show you new entries in .claude and whether .claude.json changed; remove only those the subscription "
   "check made, if you agree" in h703_25
   and p703_25.endswith("you saw the list; only entries you agreed to are gone; every other entry is untouched.")
   and h703_25 == lines["R7-03"]["how"] and p703_25 == lines["R7-03"]["pass"]
   and len(h703_25.split()) <= 35 and len(p703_25.split()) <= 35,
   "check 25, U5: R7-03's card shows the new .claude entries, removes only what that check made with the owner's yes, "
   "and its pass says the rest is untouched")
# owner words: plain, short, no internal codes in the lines changed in check 25
for x_ in ("R0-04", "R1-17", "R6-W17", "R7-03"):
    ok(len(lines[x_]["title"].split()) <= 12, f"check 25: {x_}'s title has 12 words at most")
    for k_ in ("how", "pass"):
        s_ = lines[x_][k_]
        ok(len(s_.split()) <= 35 and not ID_RX.search(s_)
           and not any(b_ in s_.lower() for b_ in ("check 25", "check 24", "%userprofile%", "c:\\frtest", "sha256",
                                                   "sk-ant-", "findstr", "cmdkey")),
           f"check 25: {x_}'s {k_} is plain and 35 words at most")
OWN25 = json.dumps([cov, list(lines.values()), pq, pr], ensure_ascii=False)
for bad in ("check 25", "sk-ant-", "github_pat_", "Anthropic key", "Claude key", "Read-Host"):
    ok(bad not in TEXT_ALL and bad not in OWN25, f"check 25: no '{bad}' on the page or in the owner files")
