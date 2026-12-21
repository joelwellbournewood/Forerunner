EARLIER_CHANGED25 = [  # check 25: the earlier self-checks changed, each because U1-U5 replace what it pinned
    "start: the verification keys end with v4_fix24 (was v4_fix23); totals 44.65/1.20/65.85/7.15/28.95 and R6 7.15 "
    "(fix24's output)",
    "fix24's T1-T9 replayed check-only on fix24's output: known_limits' new last entry read as a suffix (KL_OLD24 is "
    "the list without it)",
    "KEEP snapshots: 'revise changes other' leaves out changes[13] and [23] (U4); 'other runs' leaves out R6's new sixth "
    "stop (U1 c); items_by_option leaves out R6-W17's route C cell (U4)",
    "recompute: no run changes (was R6 6.91 -> 7.15); totals stay check 24's; no note regenerated; overview money "
    "unchanged, no rewrite",
    "check 20-24 records: each record's place in verification moved back by one (v4_fix25 is last); check 24's record "
    "is compared as written (V24_NOW), and its applied list with fix24's own",
    "H6 (check 22): R6-W17's route C cell is 'yes, with the launcher' (was 'yes'; U4)",
    "H7 (check 22): R7-03's how says 'You delete both token settings and may revoke them.' (was 'you delete the two "
    "settings you added for step 4 and may revoke those two tokens'; U5); route A's click 11 is U1's (was the click "
    "read at the start)",
    "I6 (check 14): R7-03's how starts 'Undo step 4; on your PC,' (was 'undo set-up and approved PC changes'; U5)",
    "J4 (check 16): R7-03's how is U5's, still 35 words (was the 'Quit all, ...' line)",
    "L1/Q7/S2/T1 (checks 17-24): R7-03's method is check 24's with step 5b swapped for check 25's end record (was check "
    "23's text rebuilt to check 24's)",
    "M6/Q4 (checks 18, 22): R6 has 6 stops (was 5); the sixth is U1 (c)'s; check 24's T8 comparison of the other "
    "stops leaves it out too, and its 'before' stop 2 is T8's (fix24's output is the start)",
    "S2/T1-T3 (checks 23, 24): the pins on question 9's entry and list, R6-W17's records section, its unsure note, "
    "R6's setup, R6-W20's item and record, R7-03's step 5b and bar, and question 4's why read check 25's texts (U1, "
    "U2); what they check is the same (the records, no copy in C:\\FrTest, removal only with his yes, .claude.json "
    "never put back)",
    "S4/T8 (checks 23, 24): R6-W07's Docker sentence is U4's ('The Docker steps make no model call; the full-review "
    "task does')",
    "S7 (b)/T4 (checks 23, 24): R3b-08's first paragraph cites executor.ts:693-696 (was :697-699; U4 plan[3])",
    "check 23's owner-line words check: R7-03's how may hold '.claude' twice, in U5's words 'in .claude and whether "
    ".claude.json changed' (was: no '.claude' on that card)",
    "T1 (check 24): the after-record is found as 'After-record, taken only after the switch-back' (was 'taken right "
    "after this check ends'); R7-03's step 5b is U2's; the rule pinned on question 4, question 9 and the owner's lines "
    "is 'only the entries that check made, and only if you agree' (was 'only the entries you agree to')",
    "T2 (check 24): C:\\FrTest\\logs\\claude-end.txt is allowed next to the before- and after-records; R7-03's step "
    "5b and bar and R6-W17's records section are check 25's",
    "T3 (check 24): the page's Windows intro is U2's; question 9's list entry is check 25's",
    "T6 (check 24): the scans are step (7), after the switch-back and the after-record; a prefix match under .claude is "
    "information, so 'new and matches, or its sha256 changed and it matches' is gone (was the leak test there; U3 c), "
    "and find-test-token.ps1 follows; R6-W17's bar and owner pass are check 25's",
    "T7 (check 24): R0-04's owner title is U4's 11 words (was T7's longer title)",
    "T8 (check 24): R6-W07's Docker sentence is U4's",
    "T9 owner-words list (check 24): question 9's list entry is check 25's",
    "check 24 T5 cost check: the cost and range each item should have are the start's (was the start plus USD 0.12 for "
    "R6-19 and R6-W09, which fix24's output already holds); no item's cost changes this round",
    "M3 (check 18): R6-W02's home2 sentence ends with the pattern-file search (was the findstr with the two prefixes "
    "on its command line; U3)",
]
assert {k: v for k, v in V24_NOW.items() if k != "applied"} == {k: v for k, v in V_B["v4_fix24"].items()
                                                               if k != "applied"}, "check 24's record no longer holds"
assert p["verification"]["v4_fix24"] == V_B["v4_fix24"]  # check 25: fix24's record stays as fix24 wrote it
assert list(p["verification"])[-7:] == ["v4_fix18", "v4_fix19", "v4_fix20", "v4_fix21", "v4_fix22", "v4_fix23",
                                        "v4_fix24"]
# every check of the replayed rounds that no longer holds because of check 24 is a change check 24 made (its applied
# list names it); a plain assert's, an insert's or a suffix check's tag is mapped to the field it read
W24 = [a_["where"] for a_ in V_B["v4_fix24"]["applied"]]
ASSERT_TAG_WHERE25 = {
    "gen_page.py (M7 win_nc_line)": "gen_page.py (T8 win_nc_line)",
    "fix23 insert: owner Q9.list[5]": "owner Q9.list[5]",
    "fix23 suffix: runs[R6].setup": "runs[R6].setup",
}
GONE_BY_24 = (GONE_START24[len(GONE_START23):] + GONE18_BY_24 + GONE19_BY_24 + GONE20_BY_24 + GONE21_BY_24
              + GONE22_BY_24 + GONE23_BY_24 + GONE24_IN_24)
assert len(GONE_BY_24) == 25 and set(ASSERT_TAG_WHERE25) <= set(GONE_BY_24)
for tag_ in GONE_BY_24:
    assert ASSERT_TAG_WHERE25.get(tag_, tag_) in W24, tag_
# ---------- check 25: the verification record ----------
U1_CODE = [
    "Read in wt-s4-join (HEAD 037648c9). packages/billing/src/policy.ts:68 'DEFAULT_CREDENTIAL_POLICY: "
    "CredentialPolicyId = \"subscription_then_wait\"'; :115-125 ruleOf: subscription_then_wait orders subscription, "
    "plan_credits, api_key (SUBSCRIPTION_FIRST, :100-104) and lets all three serve; key_only serves api_key and "
    "plan_credits only (KEY_KINDS, :110); its id is at :22 and its label 'API key only' at :37.",
    "packages/runtime/src/wiring/billing-pick.ts:203-217: a source whose credential the vault does not hold reads "
    "available: false ('no credential ... in the vault'); packages/billing/src/router.ts:265-269: an unavailable source "
    "is skipped and the loop goes on (a stop, :271-293, is what 'then wait' holds). So with only the API key saved the "
    "default rule picks the key; 'API key only' is not needed at set-up. billing-pick.ts:300-312 policyOf reads the "
    "policy at every pick.",
    "billing-pick.ts:778 'const driver = decision.source.kind === \"subscription\" ? \"sdk\" : \"loop\";' and :779-789 "
    "log 'billing source picked' with sourceId, kind, driver, agentId and runner; a real line reads '... INFO  "
    "[billing-pick] billing source picked {\"sourceId\":...,\"kind\":...,\"driver\":...}' "
    "(/tmp/frbench/step4/logs/app-gaps-daemon-shell-20261221T111428Z.log). apps/desktop/src-tauri/src/supervisor.rs:26 "
    "DAEMON_LOG = \"daemon-shell.log\", :43-45 joins it to the logs folder; apps/desktop/src-tauri/src/dirs.rs:143 "
    "logs = <home>/logs, so on the PC C:\\FrTest\\home\\logs\\daemon-shell.log.",
    "Settings: apps/ui/src/pages/CredentialPolicySection.tsx:133 heading 'Which Claude does the work'; "
    "packages/runtime/src/daemon/credential-policy-view.ts:621 'both' needs the subscription and the API key saved, "
    ":656-664 otherwise a single sentence and no menu, :110-125 the one-key sentence 'Only your API key is saved: it "
    "does the work, at a cost per use; ...'; policy.ts:189-193 a change to a higher money rank asks the person's yes "
    "(moneyRank: subscription_then_wait 0, key_only 3). apps/ui/src/pages/SettingsPage.tsx:938-943 claudeHow gives "
    "' (API key)' when only the key is saved.",
    "No removal of a saved Claude credential in the app: SettingsPage.tsx:947-1019 (Accounts and keys) links only to "
    "the setup assistant (:990, :1007); packages/runtime/src/secrets/runner-key-cli.ts:97-104 (fr runner-key remove) "
    "deletes only runnerKeySecretName(...) = 'cloud_runner_vault_key:<id>' (packages/vault/src/runner-unlock.ts:224-229). "
    "The token is removed with cmdkey /delete, with the owner's yes, after Quit and stop.",
    "Vault: packages/vault/src/open.ts:48 prefers the OS keyring, :55-64 KeyringVault, :71-83 the encrypted file vault "
    "fallback; packages/vault/src/keyring.ts:50-61 service 'forerunner-<profile>'; "
    "packages/runtime/src/setup/wizard.ts:44 the token's name 'anthropic_subscription_token'; keyring.ts:148-151 get "
    "reads the entry, :168-170 has = get !== null; packages/runtime/src/setup/routes.ts:140-142 and "
    "billing-pick.ts:800-804 call has() each time, so a deleted entry reads as not saved; keyring.ts:18 and :164-166: "
    "the name list (__index__) that list() reads changes only through the app's own delete (:155-162).",
    "No model call: the switch-back is a Settings choice, cmdkey /list and /delete, a restart and screenshots; the "
    "log check reads one line; R6-W17's one small task was priced before.",
]
U3_CODE = [
    "Where a saved key lives on Windows: in Windows Credential Manager (KeyringVault, packages/vault/src/open.ts:55-64; "
    "entries under forerunner-<profile>, keyring.ts:50-61), or, if the OS store is unavailable, in the encrypted file "
    "vault (open.ts:71-83; packages/vault/src/file.ts:14-18, one AES-256-GCM ciphertext per entry). No plain match of "
    "the token is expected in any file.",
    "The plan's token-prefix findstr commands were R6-W02's two (the second-profile search and step (4)); R6-W17 "
    "referred to them. Both now read their strings from C:\\FrTest\\logs\\scan-patterns.txt with /l /g:. R5c-23's "
    "Linux log check is not a findstr and is unchanged.",
    "No model call: findstr, and a PowerShell script the owner runs (Read-Host -AsSecureString, Select-String): names "
    "and a count only, the value cleared at the end.",
]
LAUNCHERS25 = ["make-scan-patterns.cmd", "record-before.cmd", "remove-test-token.cmd", "record-after.cmd",
               "find-test-token.ps1", "record-end.cmd"]
LISTS25 = dict(LISTS24)
LISTS25.update({
    "drafts": len(p["draft_items"]),
    "replayed checks that no longer hold": {"fix20 start": GONE_START24, "fix18": GONE18_BY_24,
                                            "fix19": GONE19_BY_24, "fix20": GONE20_BY_24, "fix21": GONE21_BY_24,
                                            "fix22": GONE22_BY_24, "fix23": GONE23_BY_24, "fix24": GONE24_IN_24},
    "route C launchers (U4)": LAUNCHERS25,
    "PC files written (U1-U3)": ["C:\\FrTest\\logs\\scan-patterns.txt", "C:\\FrTest\\logs\\claude-before.txt",
                                 "C:\\FrTest\\logs\\claude-after.txt", "C:\\FrTest\\logs\\token-search.txt",
                                 "C:\\FrTest\\logs\\claude-end.txt"],
    "R6 stops": len(RUNS["R6"]["stops"]),
    "earlier self-checks changed": EARLIER_CHANGED25,
})
assert LISTS25["drafts"] == 54 and LISTS25["R6 stops"] == 6
p["verification"]["v4_fix25"] = {
    "decisions": {
        "U1": "On Windows the subscription is used only inside R6-W17. Route A's click 11 says to paste the token only "
              "when the session says R6-W17 is next, and route C's new click 6 says the same; until then the test "
              "profile holds only the API key, which the default rule uses (u1_code). R6-W17's order: before-record; "
              "he pastes the token; 'Which Claude does the work' set to 'Subscription first, then wait' and read "
              "back; one small task; switch-back ('API key only' chosen while both are saved and read back, then the "
              "token's Credential Manager entry deleted with his yes after Quit and stop, the app started again, "
              "'Claude: connected (API key)' and the one-key sentence read back); after-record; scans. The first paid "
              "Windows task after it must show \"kind\":\"api_key\" and \"driver\":\"loop\" in daemon-shell.log, "
              "else R6 stops and he is asked (R6's sixth stop). R6-W17's bar carries the lead's sentence; R6-W20's list, "
              "R6's setup, question 4 (plan and owner), the page's R6-W17 card and route A's clicks name the "
              "switch-back. No new money: the paid Windows items after R6-W17 were already priced as API-key runs.",
        "U2": "R7-03 takes an end record (C:\\FrTest\\logs\\claude-end.txt, the after-record's command) and lists "
              "every .claude entry new or changed since the before-record, with .claude.json's sha256 and size; the "
              "entries traced to the check (" + TRACE24 + ") are marked, only those can be removed and only with his "
              "yes; the others are listed as 'yours, not touched'. Owner question 4, the owner Q9 list, plan "
              "question 9 and the page's Windows intro say 'remove only the entries that check made, and only if you "
              "agree'.",
        "U3": "Every token-prefix findstr (R6-W02's two; R6-W17's) reads its strings from "
              "C:\\FrTest\\logs\\scan-patterns.txt with /l /g:, written once by make-scan-patterns.cmd from two halves "
              "of each prefix. In C:\\FrTest\\home and home2 the prefix scan is the leak test; under .claude and "
              ".claude.json its matches are information ('yours'). After the switch-back the owner runs "
              "find-test-token.ps1 (hidden prompt, the exact value, names and a count only, the value cleared); the "
              "bar expects 0 files, because the app keeps saved keys in Credential Manager or encrypted (u3_code). "
              "No model call.",
        "U4": "items_by_option R6-W17 route C 'yes, with the launcher'; route C's new click 6 names the launchers ("
              + ", ".join(LAUNCHERS25) + "); R3b-08 cites executor.ts:693-696; R1-17's owner pass says '3 seconds "
              "once the app has the request'; revise changes[13] 'R1 lines 1-28 run on the installed fix build "
              "037648c9' and changes[23] 'runs 44.75 + fixes 14.5' (the live hours_runs is 44.75); R0-04's owner "
              "title '" + L004_TITLE25 + "' (11 words); plan.v4.md is regenerated by gen_v4_md.py; the page's "
              "never-cut line says '" + NC_LINE25 + "'; R6-W07: 'The Docker steps make no model call; the "
              "full-review task does.'",
        "U5": "The page's R7-03 card: how '" + L703_HOW25 + "' (35 words); pass '" + L703_PASS25 + "' (35 words).",
    },
    "u1_code": U1_CODE, "u3_code": U3_CODE,
    "lists": LISTS25,
    "deviations": [
        "U1 (b): 'API key only' is chosen before the token is removed, not after: the 'Which Claude does the work' "
        "menu shows only while both credentials are saved (credential-policy-view.ts:621, :656-664); after the "
        "removal the section shows the one-key sentence, which is read back with 'Claude: connected (API key)'.",
        "U1 (b): the token cannot be removed in Settings -> Accounts and keys: the app has no button or command for it "
        "(u1_code). With the owner's yes the session deletes exactly the forerunner-step4 entry for "
        "anthropic_subscription_token with cmdkey /delete after Quit and stop and starts the app again (route C: "
        "remove-test-token.cmd); the missing removal is a finding for the fix phase. fr status may still list the "
        "name (R6-W17's unsure).",
        "U1 (c): R6 gets a sixth stop (the subscription route after R6-W17) and R6's setup says the subscription is "
        "used only inside R6-W17.",
        "U1 (a): route C had no click that mentioned the subscription token; its new click 6 names the launchers and "
        "says to paste the token only on that check's page.",
        "U2: the page's Windows intro had no 'remove only the entries you agree to'; the U2 sentence is added before "
        "the .claude.json sentence.",
        "U3: make-scan-patterns.cmd is used on both routes (route A: the session puts it in C:\\FrTest and runs it), "
        "before R6-W02's step (4).",
        "U5: R7-03's owner how and pass hold the lead's words within 35 words: the how says 'Undo step 4' for 'Quit "
        "all, delete test profiles and keys, undo set-up and approved PC changes, scan for secrets, reinstall your "
        "build', drops 'the' before 'new entries', says 'the subscription check' for 'that check' (the card has no "
        "earlier check to point to) and 'both token settings ... may revoke them' for the longer phrase; the pass "
        "leaves out 'set-up files undone without rewriting history' and 'your projects and voice folder as before'. "
        "The plan's R7-03 method and bar keep all of them.",
        "U4 plan[4]: R1-17's owner pass keeps the lead's first sentence; the rest is shortened to fit 35 words "
        "(\"'Stop after this task': counts match Tasks. 'Stop all' blocks Start; Continue resumes.\"), leaving out "
        "\"until 'Allow sessions again'\", which its how and the plan bar keep.",
    ],
    "applied": applied[:],
    "totals": "unchanged: planned 44.65, conditional 1.20, optional 3.35, optional_conditional 0.00, retries 5.00, "
              "planned_plus_reserve 65.85 (under USD 73), margin 7.15, outer 28.95; never-cut USD 24.55 (47 ids); R6 "
              "7.15 (items 7.15, optional 0.50, stop USD 10.00); every run unchanged. Hours 59.25 (runs 44.75, fixes "
              "14.5). Drafts 54; coverage counts and by_area unchanged. U1-U5 add no model call (u1_code, u3_code).",
    "not_done_here": [
        "The Windows target name cmdkey shows for the token's entry is not checked against the keyring library's docs; "
        "R6-W17 names the entry by service and account (forerunner-step4, anthropic_subscription_token) and lists the "
        "names before deleting.",
        "The history in the verification records (v4_fix18 to v4_fix24) keeps the older words as they were written.",
    ],
}
assert list(p["verification"])[-8:] == ["v4_fix18", "v4_fix19", "v4_fix20", "v4_fix21", "v4_fix22", "v4_fix23",
                                        "v4_fix24", "v4_fix25"]
