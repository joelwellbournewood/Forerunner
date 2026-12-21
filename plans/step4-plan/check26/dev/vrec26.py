EARLIER_CHANGED26 = [  # check 26: the earlier self-checks changed, each because V1-V6 replace what it pinned
    "start: the verification keys end with v4_fix25 (was v4_fix24); totals 44.65/1.20/65.85/7.15/28.95 and R6 7.15 "
    "(fix25's output, the same figures)",
    "fix25's U1-U5 replayed check-only on fix25's output: R6's old stops and route C's old clicks are rebuilt from the "
    "current lists (R6_STOPS_OLD25 without its last stop, C_CLICKS_OLD25 from clicks 1-5 and 7), and R6-W02's tail is "
    "read with the pattern paragraph after it",
    "KEEP snapshots: items_by_option leaves out R7-03's route C cell (V5); 'plain-runs other' leaves out the new "
    "card_note key (V6)",
    "recompute: no run changes and no figure is regenerated (as in check 25)",
    "check 20-25 records: each record's place in verification moved back by one (v4_fix26 is last); check 25's record "
    "is compared as written (V25_NOW), and its applied list with fix25's own",
    "E4-E12 (checks 10, 11): R7-03's items_by_option cells are ('yes', 'yes, with the launcher', 'excluded (hard "
    "rules)'): route C's cell is V5's",
    "H6/H7 and U1 (a): route A's click 11 is CLICK11_26 (V4's second paste, V5's 'its task (or its second task ...)'); "
    "U1 (b): R6-W17's step (5) starts '(5) Switch-back, right after that task (or its second task, if Git was "
    "missing):'",
    "owner word limits (the owner-files loop and the four loops over every owner line, checks 18-25): 45 words for "
    "R7-03's how and pass, 35 for every other line (lim26; V5 page[6]); U5's limit list: R7-03 pass 45",
    "J4: R703_NEW is check 25's R7-03 method (it already holds U2's step 5b), and V1-V6 leave that method as it is",
    "L1 and U1 (c): R6's sixth stop is R6_STOP5_26 (V1's profile in use and newest line, V3's yes and no); Q4 (check "
    "22): the replayed fix22's 'before' stops come from fix25's output, which already has a sixth stop, so both sides "
    "leave stops 2, 4 and 5 out",
    "S2 (check 23/24): question 9's owner list has one entry more (V5's token entry at index 6); R6's setup ends with "
    "check 25's sentence as V1 changes it (R6_SETUP26); R6-W20's entry ends with W20_TOKEN26 (V1); the owner's "
    "question 4 ends with PQ4_SWITCH26 (V3, V4, V5)",
    "S1/S2/T3 (checks 23-25): R6-W17's Claude Code block is read as V1-V6 leave it (W17_CC26: steps (4), (5), (7), "
    "(8), the launcher list and check-route.cmd)",
    "T6 and U1 (e) (checks 24, 25): R6-W17's bar ends with W17_BAR_ADD26 and holds LEAD_BAR26 ('the test profile in "
    "use ... the newest 'billing source picked' line written after the switch-back ...'); the method's 'So after the "
    "check' sentence holds LEAD_BAR26; the owner's pass is L17_PASS26 ('next task uses it'); R6-W20's token entry, "
    "question 4 (plan Q4_KEPT26, owner PQ4_SWITCH26), click 11 ('the test profile in use') and R6's setup "
    "(R6_SETUP_NOW26) are check 26's",
    "T8 (check 24): totals.known_limits has 6 lines; check 24's Docker line is the fifth and V6's line the sixth",
    "U3 (check 25) and M3 (check 18): every names-only token findstr starts with SCAN26 ('findstr /s /i /m /l "
    "/g:...', V5 plan[3]); R6-W02 ends with W02_PATTERNS26 (its why for /i) and its home2 sentence holds W02_A26",
    "U5 (check 25): the R7-03 card's pass is L703_PASS26 (44 words; ends 'you saw the list; only agreed entries are "
    "gone, the rest untouched.'); the plain-words list checks check 26's owner texts (CLICK11_26, C_LAUNCH26, "
    "PQ4_SWITCH26, L17_HOW26, L17_PASS26, L703_PASS26)",
    "M11 (check 18): the 'plain-runs other' snapshot is compared without the new card_note key (V6)",
]
assert {k: v for k, v in V25_NOW.items() if k != "applied"} == {k: v for k, v in V_B["v4_fix25"].items()
                                                               if k != "applied"}, "check 25's record no longer holds"
assert p["verification"]["v4_fix25"] == V_B["v4_fix25"]  # check 26: fix25's record stays as fix25 wrote it
assert list(p["verification"])[-8:] == ["v4_fix18", "v4_fix19", "v4_fix20", "v4_fix21", "v4_fix22", "v4_fix23",
                                        "v4_fix24", "v4_fix25"]
# every check of the replayed rounds that no longer holds because of check 25 is a change check 25 made (its applied
# list names it); a tag whose name differs is mapped to the field check 25 wrote
W25 = [a_["where"] for a_ in V_B["v4_fix25"]["applied"]]
ASSERT_TAG_WHERE26 = {
    "gen_page.py (T3 Windows intro)": "gen_page.py (U2 Windows intro)",
}
GONE_BY_25 = (GONE_START25[len(GONE_START24):] + GONE18_BY_25 + GONE19_BY_25 + GONE20_BY_25 + GONE21_BY_25
              + GONE22_BY_25 + GONE23_BY_25 + GONE24_BY_25 + GONE25_IN_25)
assert len(GONE_BY_25) == 18 and set(ASSERT_TAG_WHERE26) <= set(GONE_BY_25)
for tag_ in GONE_BY_25:
    assert ASSERT_TAG_WHERE26.get(tag_, tag_) in W25, tag_
# ---------- check 26: the verification record ----------
V1_CODE = [
    "Read in wt-s4-join (HEAD 037648c9). packages/vault/src/keyring.ts:17 DEFAULT_KEYRING_SERVICE = \"forerunner\", "
    ":50-61 keyringServiceName gives 'forerunner-<profile>'; packages/vault/src/open.ts:44-66 openVault prefers the "
    "keyring and opens KeyringVault with the profile; packages/runtime/src/daemon/compose.ts:2022 'openVault({ profile: "
    "config?.profile ?? \"default\", env })': the daemon opens the vault of its home's profile. So C:\\FrTest\\home "
    "(profile step4) keeps the token under forerunner-step4 and C:\\FrTest\\home2 (its config names step4b, R6-W16b's "
    "method) under forerunner-step4b; packages/runtime/src/setup/wizard.ts:44 the entry's name "
    "anthropic_subscription_token.",
    "apps/desktop/src-tauri/src/dirs.rs:138-146: with FORERUNNER_HOME set, that folder is the root and logs = "
    "root.join(\"logs\") (:143); apps/desktop/src-tauri/src/supervisor.rs:26 DAEMON_LOG = \"daemon-shell.log\", "
    ":43-44 joins it to the logs folder; so the log of the profile in use is C:\\FrTest\\home\\logs\\daemon-shell.log "
    "or C:\\FrTest\\home2\\logs\\daemon-shell.log. supervisor.rs:47-49, :64: every daemon start appends to the log, "
    "and above 5 MB it is rotated before the next start (one older file, daemon-shell.log.1), so the lines after the "
    "switch-back are in daemon-shell.log.",
    "packages/runtime/src/wiring/billing-pick.ts:778-789: driver 'sdk' for a subscription source, else 'loop'; "
    "'billing source picked' is logged at info with kind and driver (a read for a figure logs at debug, :788). A "
    "real line starts with its UTC time ('2026-12-21T10:49:32.063Z INFO  [billing-...', "
    "/tmp/frbench/step4/logs/app-gaps-daemon-shell-20261221T111428Z.log; only the time and the field names were "
    "read), so 'written after the switch-back' is read by comparing that time with the time written to "
    "C:\\FrTest\\logs\\switch-back-time.txt right after the removal.",
    "R6-W03's no-Git instance uses its own home, C:\\FrTest\\nogit-home, whose config names step4nogit, so its vault "
    "holds neither the API key nor the token of the profile in use; R6-W17's second run therefore keeps the profile "
    "in use (its FORERUNNER_HOME) and changes only PATH.",
    "No model call: the second run is the one R6-W17 already had (priced before); the time mark, check-route.cmd and "
    "the log read are file reads.",
]
V5_CODE = [
    "packages/runtime/src/daemon/credential-policy-view.ts:621 'both' needs the subscription and the API key saved; "
    ":656-664 otherwise one sentence and no menu (apps/ui/src/pages/CredentialPolicySection.tsx:142-152 shows that "
    "sentence, :153 on the menu): so 'API key only' is chosen while both are saved, and after the removal Settings shows the "
    "one-key sentence and 'Claude: connected (API key)' (apps/ui/src/pages/SettingsPage.tsx:938-943).",
    "findstr: with several literal search strings of different lengths and a case-sensitive search, matches can be "
    "missed; /i avoids it. The two prefixes in scan-patterns.txt have 7 and 11 characters.",
]
V6_CODE = [
    "apps/ui/src/pages/SettingsPage.tsx:947-1019 (Settings -> Basics -> Accounts and keys): 'Claude: connected ...' "
    "and links to the setup assistant (/setup) only; no remove button.",
    "packages/runtime/src/secrets/runner-key-cli.ts:97-104: 'fr runner-key remove' deletes runnerKeySecretName(...) "
    "only (a cloud runner vault key). A search of packages/runtime/src and apps/desktop/src-tauri/src finds no other "
    "vault delete (packages/runtime/src/secrets/resolver.ts:92-94 forwards one, and nothing calls it for a Claude "
    "credential); the daemon's only DELETE route is /memory/lessons/:id (packages/runtime/src/daemon/server.ts:4084).",
    "No model call: the finding, the known limit and the card note are words.",
]
LISTS26 = dict(LISTS25)
LISTS26.update({
    "drafts": len(p["draft_items"]),
    "replayed checks that no longer hold": {"fix20 start": GONE_START25, "fix18": GONE18_BY_25,
                                            "fix19": GONE19_BY_25, "fix20": GONE20_BY_25, "fix21": GONE21_BY_25,
                                            "fix22": GONE22_BY_25, "fix23": GONE23_BY_25, "fix24": GONE24_BY_25,
                                            "fix25": GONE25_IN_25},
    "route C launchers (V2)": LAUNCHERS26,
    "PC files written (U1-U3, V1)": LISTS25["PC files written (U1-U3)"] + [MARK26],
    "R6 stops": len(RUNS["R6"]["stops"]),
    "owner word limits raised (V5 page[6])": {"R7-03 how": 45, "R7-03 pass": 45},
    "card notes (V6)": sorted(pr["card_note"]),
    "earlier self-checks changed": EARLIER_CHANGED26,
})
del LISTS26["route C launchers (U4)"], LISTS26["PC files written (U1-U3)"]
assert LISTS26["drafts"] == 54 and LISTS26["R6 stops"] == 6
p["verification"]["v4_fix26"] = {
    "decisions": {
        "V1": "R6-W17 names the test profile in use wherever it removes the token or reads the log: forerunner-step4 "
              "with C:\\FrTest\\home\\logs\\daemon-shell.log, or, on R6-W16b's yes route, forerunner-step4b with "
              "C:\\FrTest\\home2\\logs\\daemon-shell.log (v1_code): steps (5) and (8), the bar, R6-W20's token entry, "
              "R6's sixth stop, question 4's why and the owner's R6-W17 card. Step (4)'s second run without Git keeps "
              "that profile's FORERUNNER_HOME and changes only PATH (not nogit-home or step4nogit). Step (8) reads "
              "only the newest 'billing source picked' line written after the switch-back: the removal's time is "
              "written to " + MARK26 + " and older lines do not count.",
        "V2": "Route C gets check-route.cmd: it reads the newest 'billing source picked' line written after that "
              "time in %FORERUNNER_HOME%\\logs\\daemon-shell.log and prints only " + OK26 + " or " + STOP26 + " "
              "(STOP too if there is no such line). Route C's click 6 runs it right after the first paid task after "
              "the subscription check and stops there on STOP, or if 'Claude: connected (API key)' and the one-key "
              "sentence were not seen; R6-W17's launcher list names it ((8)).",
        "V3": "R6's sixth stop and the owner's question 4 say what his answer means. Yes: the token is removed again, "
              "the app restarted, the next paid task's line checked again, and only then the remaining paid Windows "
              "checks go on. No: they are reported as not tried. Either way the free Windows checks and R7-03 run.",
        "V4": "Route A's click 11 adds the lead's sentence ('After the switch-back, right-click "
              "C:\\FrTest\\logs\\find-test-token.ps1 -> Run with PowerShell and paste the same token into its hidden "
              "prompt; it prints only file names and a count.'); question 4 (plan and owner) and the R6-W17 card "
              "note mention the second paste; R6-W17 says the session puts find-test-token.ps1 in C:\\FrTest\\logs on "
              "route A, as it does make-scan-patterns.cmd.",
        "V5": "The owner's R6-W17 card in the app's order ('API key only' chosen while both are saved, then the token "
              "removed; v5_code): how '" + L17_HOW26 + "'; pass '" + L17_PASS26 + "'. Every findstr prefix scan has "
              "/i (R6-W02's two, R6-W17's two); R6-W02 says why once. Question 9's PC-change list (owner and plan) "
              "names '" + Q9_TOKEN26 + "'. items_by_option R7-03 route C 'yes, with the launcher'. Question 4, route "
              "A's click 11 and route C's click 6 say 'right after its task (or its second task, if Git was "
              "missing)'. The R7-03 card's pass '" + L703_PASS26 + "' (" + str(words(L703_PASS26)) + " words; its "
              "how and pass may have 45 words, this card only).",
        "V6": "The app has no way to remove a saved Claude credential (v6_code). R6-W17 records it as a finding for "
              "the fix phase (step (5) and its evidence; the token is removed with cmdkey because of it), "
              "totals.known_limits gets one line, and the page's R6-W17 card note says: '" + CARD_NOTE26 + "'",
    },
    "v1_code": V1_CODE, "v5_code": V5_CODE, "v6_code": V6_CODE,
    "lists": LISTS26,
    "deviations": [
        "V5 plan[2], page[7]: the lead's pass sentence has 39 words and the card also keeps its first sentence, so "
        "the owner pass reads '" + L17_PASS26 + "' (35 words, the limit): the same order and facts in fewer words; "
        "'and how to get it' is left to the plan bar, which keeps it.",
        "V5 page[3]: the owner's question 9 entry is put after the .claude entry (index 6), so the entries earlier "
        "checks pin keep their places; the plan's question 9 names the token after the .claude part.",
        "V6, V4: the card note is a new owner/plain-runs.json key, card_note, which gen_page.py shows under the "
        "R6-W17 card (one <p class=\"cnote\">); it carries the lead's sentence, the second paste and what 'the test "
        "profile in use' means.",
        "V2: check-route.cmd also prints STOP when no line after the switch-back exists (fails safe); the time it "
        "reads is written by remove-test-token.cmd (route C) or the session (route A) right after the removal.",
        "V3: 'the page next to Q4' is read as the owner's question 4 text (plain-questions Q4.why), which the page "
        "shows under question 4; R6's sixth stop says the same in the plan.",
        "V5 page[6]: R7-03's card pass keeps every earlier card promise and the two the lead named, in 44 words; the "
        "bar's other promises (the forerunner-default names unchanged, FORERUNNER_HOME gone, 10 GB free, "
        ".claude.json not put back) stay in the plan bar, and the card's how says whether .claude.json changed.",
    ],
    "applied": applied[:],
    "totals": "unchanged: planned 44.65, conditional 1.20, optional 3.35, optional_conditional 0.00, retries 5.00, "
              "planned_plus_reserve 65.85 (under USD 73), margin 7.15, outer 28.95; never-cut USD 24.55 (47 ids); R6 "
              "7.15 (items 7.15, optional 0.50, stop USD 10.00); every run unchanged. Hours 59.25 (runs 44.75, fixes "
              "14.5). Drafts 54; coverage counts and by_area unchanged. V1-V6 add no model call (v1_code, v6_code).",
    "not_done_here": [
        "Route C's launcher for R6-W17's second run without Git is not named (the checklist pack has it, as for "
        "R6-W03's no-Git start); route C's click 6 names the subscription check's launchers only.",
        "The history in the verification records (v4_fix18 to v4_fix25) keeps the older words as they were written.",
    ],
}
assert list(p["verification"])[-9:] == ["v4_fix18", "v4_fix19", "v4_fix20", "v4_fix21", "v4_fix22", "v4_fix23",
                                        "v4_fix24", "v4_fix25", "v4_fix26"]
