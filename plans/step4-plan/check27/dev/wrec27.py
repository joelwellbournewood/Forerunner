EARLIER_CHANGED27 = [  # check 27: the earlier self-checks changed, each because W1-W4 replace what it pinned
    "start: the verification keys end with v4_fix26 (was v4_fix25); totals 44.65/1.20/65.85/7.15/28.95 and R6 7.15 "
    "(fix26's output, the same figures)",
    "fix26's V1-V6 replayed check-only on fix26's output: the start-state reads are rebuilt from the current state "
    "(check 25's Claude Code texts are replaced; question 9's list before V5 is the list without entry 6; the known "
    "limits before V6 are all but the sixth; card_note is compared, not set)",
    "recompute: no run changes and no figure is regenerated (as in checks 25 and 26)",
    "check 20-26 records: each record's place in verification moved back by one (v4_fix27 is last); check 26's record "
    "is compared as written (V26_NOW), and its applied list with fix26's own",
    "the replays' owner word limits: an owner card line whose limit check 26 raised (R7-03's how and pass, 45) is held "
    "to that limit when an earlier round's code re-adds it (lim_fix27), as fix26's own V5 set it",
    "question 9's list: the replayed fix23 reads its 'before' list from fix26's output, which already holds V5's entry, "
    "so the list is 19 long both ways",
    "route A's click 11 (checks 25 and 26, three places): CLICK11_26 -> CLICK11_27 (W4 page[5]: 'Open the setup "
    "assistant', 'Claude subscription', 'Subscription token'); its ending (the second paste) is unchanged",
    "the owner word limits (four loops and the check 26 limit list): lim26 -> lim27 (W2: R0-04's how 70; W3: the seven "
    "stop cards' passes 60; W4: R6-W17's pass 50 and title 18; titles otherwise 12); the cards over 35 words are R0-04, "
    "R1-17, R2-05, R5b-04, R5c-07, R5c-22, R6-W16b, R6-W17 and R7-03 (was R7-03 only); check 26's limit list (R6-W17 "
    "pass 35, R1-17 pass 35) reads 50 and 60",
    "R6-W16b's owner pass (checks 22-24, five places): L16B_PASS24 -> L16B_PASS27 (W3 adds the press-to-app sentence); "
    "the earlier promises are still checked in it",
    "the subscription coverage row (check 25): SUB_ROW_HOW -> SUB_HOW27 (W4 plan[3]), still at most 30 words; the "
    "coverage comparison with the backup allows that one row's how to differ, counts and by_area equal",
    "R0-04's owner how (check 24, three places): L004_HOW24 -> L004_HOW27 (W2), and 'a sign-in placeholder was saved "
    "and Start was refused at no cost' -> 'a sign-in placeholder went to Anthropic and was refused, 0 tokens, 0 cost'",
    "R6-W17's Claude Code block (checks 24-26): W17_CC26, W17_DEL26, W17_LOG26 and CHECK_ROUTE26 -> their check 27 "
    "forms (W1: UTC time and daemon-shell.log.1; W4: step (2)'s buttons, step (4)'s and the list's nogit-inuse.cmd); "
    "the check 26 sentences pinned inside them are still checked in the check 26 texts",
    "R6-W17's owner pass (checks 25, 26): L17_PASS26 -> L17_PASS27, the lead's 48 words (W4 plan[4]); 'next task uses "
    "it' -> 'the next task uses the key'; check 26's order of its phrases is still checked in L17_PASS26",
    "the known limit (check 26, two places): KL_REMOVE26 -> KL_REMOVE27 (W4 plan[5]); the first five limits are "
    "compared with the backup's first five (the backup is fix26's output, which holds six)",
    "R1-17's owner pass (check 25): L117_PASS25 -> L117_PASS27 (W3); 'Stop now' and its 3 seconds still lead",
    "route C's click 6 (check 26): C_LAUNCH26 -> C_LAUNCH27 (W1: the UTC time and daemon-shell.log.1; W4: "
    "nogit-inuse.cmd, 'API key only' before remove-test-token.cmd); the check 26 sentences are still checked in "
    "C_LAUNCH26",
    "the card note (check 26): CARD_NOTE26 -> CARD_NOTE27 (W4 page[4]: 'the second Windows test profile')",
    "R6-W17's step list in the session's order (check 25): step (2) reads as W4 page[5] wrote it ('Open the setup "
    "assistant')",
]
assert {k: v for k, v in V26_NOW.items() if k != "applied"} == {k: v for k, v in V_B["v4_fix26"].items()
                                                               if k != "applied"}, "check 26's record no longer holds"
assert p["verification"]["v4_fix26"] == V_B["v4_fix26"]  # check 27: fix26's record stays as fix26 wrote it
assert list(p["verification"])[-9:] == ["v4_fix18", "v4_fix19", "v4_fix20", "v4_fix21", "v4_fix22", "v4_fix23",
                                        "v4_fix24", "v4_fix25", "v4_fix26"]
# every check of the replayed rounds that no longer holds because of check 26 is a change check 26 made (its applied
# list names it); a plain assert's tag, or a tag whose name differs, is mapped to the field check 26 wrote
W26 = [a_["where"] for a_ in V_B["v4_fix26"]["applied"]]
ASSERT_TAG_WHERE27 = {
    "fix24 assert: len(KL_OLD24) == 4": "totals.known_limits",
    "runs[R6].stops": "runs[R6].stops[5]",
    'fix25 assert: I["R6-W02"]["method"].endswith(W02_TAIL25)': "items[R6-W02].method",
    "windows.options[C].owner_clicks": "windows.options[C].owner_clicks[5]",
}
GONE_BY_26 = (GONE_START26[len(GONE_START25):] + GONE18_BY_26 + GONE19_BY_26 + GONE20_BY_26 + GONE21_BY_26
              + GONE22_BY_26 + GONE23_BY_26 + GONE24_BY_26 + GONE25_BY_26 + GONE26_IN_26)
assert len(GONE_BY_26) == 20 and set(ASSERT_TAG_WHERE27) <= set(GONE_BY_26)
for tag_ in GONE_BY_26:
    assert ASSERT_TAG_WHERE27.get(tag_, tag_) in W26, tag_
# ---------- check 27: the verification record ----------
W1_CODE = [
    "Read in wt-s4-join (HEAD 037648c9). packages/platform/src/log.ts:133 'ts: new Date().toISOString()': a UTC time "
    "in ISO form with three decimals and a Z; :163 defaultConsoleSink 'const line = `${rec.ts} "
    "${rec.level.toUpperCase().padEnd(5)} [${rec.scope}] ...': every daemon log line starts with that time. A real "
    "line starts '" + TS_EX27 + " INFO  [billing-pick] billing source picked {' "
    "(/tmp/frbench/step4/logs/app-rehearsal-daemon-shell-20261221T100416Z.log:40; only the time and the field names "
    "were read).",
    "The lead's PowerShell form " + PS_UTC27 + " writes the same form, so switch-back-time.txt and a line's first "
    "field are compared as text, and for two such strings string order is time order. cmd's %DATE% %TIME% and a plain "
    "Get-Date give the PC's local time (one hour ahead of UTC in December on a Swiss PC), which would make every new "
    "line look older for about an hour and check-route.cmd print STOP.",
    "apps/desktop/src-tauri/src/supervisor.rs:47-49 DAEMON_LOG_MAX_BYTES (5 MB, 'rotated before the next start'); "
    ":51-59 rotated_log_path adds '.1'; :61-82 rotate_log renames daemon-shell.log to daemon-shell.log.1, replacing an "
    "older one, and its comment (:61-63) says a daemon still writing keeps writing to the renamed file; :127 "
    "spawn_daemon rotates before each start; :132-136 the log is opened to append. So a line written after the "
    "switch-back can be in daemon-shell.log.1: step (8) and check-route.cmd read both.",
    "No model call: a time written to a file and a text comparison.",
]
W2_LIST = ("R0-04's method, the list after 'Findings for the fix phase, by name:' up to '. Afterwards', split at '; ' "
           "outside parentheses: %d entries; the card names %d (the held stop presses, the Start dialog covering the "
           "run bar, chat's 'add a task' without a read-back, the Start dialog's CHF 3.00 against CHF 0.50), so '%s "
           "more'. The walk-1 placeholder is a separate finding in the same method ('so the placeholder went to "
           "Anthropic (refused, 0 tokens, 0 cost)')." % (len(R004_FINDINGS27), len(R004_NAMED27), NUM_WORD27))
W4_CODE = [
    "apps/ui/src/pages/SettingsPage.tsx:1022-1024 Accounts and keys links to /setup with 'Open the setup assistant' "
    "(:1023); apps/ui/src/pages/SetupPage.tsx:621 the choice 'Claude subscription' (radio group 'How you pay for "
    "Claude'); :688 the box 'Subscription token' (named 'Replace the subscription token' once one is saved; before "
    "R6-W17 the test profile holds only the API key).",
    "packages/runtime/src/daemon/credential-policy-view.ts:621 'both' needs the subscription and the API key saved, "
    ":654-664 otherwise one sentence and no menu: so route C's click 6 sets 'API key only' first, then runs "
    "remove-test-token.cmd. apps/ui/src/pages/SettingsPage.tsx:936-943 claudeHow gives ' (API key)' when only the key "
    "is saved ('Claude: connected (API key)').",
    "packages/runtime/src/secrets/resolver.ts:92-94 'delete(name: string): Promise<boolean> { return "
    "this.opts.local.delete(name); }' only forwards; the only other vault delete in packages/runtime/src is "
    "packages/runtime/src/secrets/runner-key-cli.ts:104 (fr runner-key remove, cloud runner vault keys only); no "
    "caller deletes a saved Claude credential.",
    "packages/runtime/src/daemon/compose.ts:2022 'const vault = opts.vault ?? (await openVault({ profile: "
    "config?.profile ?? \"default\", env }));'; :2020 is the closing brace of the block before it.",
    "No model call: words, a launcher's name and two citations; R6-W17's second run without Git was priced before.",
]
LISTS27 = dict(LISTS26)
LISTS27.update({
    "drafts": len(p["draft_items"]),
    "replayed checks that no longer hold": {"fix20 start": GONE_START26, "fix18": GONE18_BY_26,
                                            "fix19": GONE19_BY_26, "fix20": GONE20_BY_26, "fix21": GONE21_BY_26,
                                            "fix22": GONE22_BY_26, "fix23": GONE23_BY_26, "fix24": GONE24_BY_26,
                                            "fix25": GONE25_BY_26, "fix26": GONE26_IN_26},
    "route C launchers (W4)": LAUNCHERS27,
    "R6 stops": len(RUNS["R6"]["stops"]),
    "owner word limits raised (W2-W4)": {"%s %s" % k_: v_ for k_, v_ in LIM27.items() if k_ not in LIM26},
    "R0-04 findings (W2)": {"list": "R0-04's method: 'Findings for the fix phase, by name:'",
                            "entries": len(R004_FINDINGS27), "named on the card": len(R004_NAMED27),
                            "more": R004_MORE27},
    "stop cards with the press-to-app rule (W3)": STOP27,
    "earlier self-checks changed": EARLIER_CHANGED27,
})
del LISTS27["route C launchers (V2)"]
assert LISTS27["drafts"] == 54 and LISTS27["R6 stops"] == 6 and len(LISTS27["owner word limits raised (W2-W4)"]) == 10
p["verification"]["v4_fix27"] = {
    "decisions": {
        "W1": "switch-back-time.txt holds the UTC time in the log's own ISO form, written with PowerShell "
              + PS_UTC27 + " (route A: by the session; route C: by remove-test-token.cmd); the daemon's log lines "
              "start with that form (w1_code), so R6-W17's step (8) and check-route.cmd compare UTC text with UTC "
              "text, and string order is time order. Both read daemon-shell.log and, if it exists, " + LOG1_27
              + ". Said in R6-W17's steps (5) and (8), its check-route.cmd paragraph and route C's click 6.",
        "W2": "R0-04's owner card (also its never-cut copy, the same owner line) names the rehearsal's main faults "
              "and the count of the rest (w2_list): '" + L004_HOW27 + "' (" + str(words(L004_HOW27)) + " words; its "
              "how may have 70, this card only). 'Start was refused' is corrected to the plan's fact.",
        "W3": "R1-17's owner pass adds '" + R117_SENT27 + "'; R2-05, R5b-04, R5c-07, R5c-18, R5c-22 and R6-W16b add '"
              + SHORT27 + "'. Their pass limits rise to 60 words (35 + 25), each for its card only.",
        "W4": "Route C's click 6 gives the app's order (first 'API key only', then remove-test-token.cmd); the "
              "launcher " + NOGIT27 + " (the app without Git on the search path, FORERUNNER_HOME of the profile in "
              "use) is named in R6-W17's step (4), its route C launcher list, route C's click 6 (the page's launcher "
              "list) and this record's route C launchers; the coverage row 'Pay through your Claude subscription' "
              "says '" + SUB_HOW27 + "'; R6-W17's owner pass is the lead's (" + str(words(L17_PASS27)) + " words, "
              "50 for this card) and its title '" + T17_27 + "'; the card note says 'the second Windows test "
              "profile'; route A's click 11 and R6-W17's step (2) name 'Open the setup assistant', 'Claude "
              "subscription' and 'Subscription token' (w4_code); the known limit says 'nothing deletes a saved Claude "
              "credential (resolver.ts:92-94 only forwards a delete, and no caller uses it for one)'; R6-W01 cites "
              "compose.ts:2022.",
    },
    "w1_code": W1_CODE, "w2_list": W2_LIST, "w4_code": W4_CODE,
    "lists": LISTS27,
    "deviations": [
        "W2: the lead's example card text has more than 70 words; the card keeps its facts in " + str(words(L004_HOW27))
        + " ('every stand-in step was walked' for 'every step the stand-in can do was walked', 'Faults to fix:' for "
        "'It found faults that go to the fix phase; the main ones:', 'a fault too, files removed' for 'that is a fault "
        "too and its files were removed'); like the lead's example it says 'was walked', not 'passed'.",
        "W3: R1-17's pass keeps every earlier promise; 'the next Start' becomes 'next Start' so that 34 + 27 words fit "
        "the 60 the lead allows (61 otherwise).",
        "W4 page[5]: route A's click 11 names the buttons without the file:line citations, as every owner click is "
        "plain; R6-W17's step (2) carries them (SettingsPage.tsx:1023, SetupPage.tsx:621, :688), and its opening "
        "paragraph points to step (2).",
        "W4 plan[3]: the coverage row has at most 30 words, so 'with only your subscription token' is left out (the "
        "row names the subscription test profile, and R5c-23's card says it holds only that token); the row has "
        + str(words(SUB_HOW27)) + " words.",
        "W4 page[3]: the lead's R6-W17 title has 18 words; the title limit (12) is 18 for this card only.",
        "W4 plan[5]: R0-13 cited the same wrong line (compose.ts:2020 in its why_at_risk and its first source); it "
        "cites compose.ts:2022 too, so the plan says one thing.",
        "W4 plan[2]: verification.v4_fix26's 'route C launchers (V2)' stays as check 26 wrote it; this record's "
        "'route C launchers (W4)' names nogit-inuse.cmd in its place in the order.",
    ],
    "applied": applied[:],
    "totals": "unchanged: planned 44.65, conditional 1.20, optional 3.35, optional_conditional 0.00, retries 5.00, "
              "planned_plus_reserve 65.85 (under USD 73), margin 7.15, outer 28.95; never-cut USD 24.55 (47 ids); R6 "
              "7.15 (items 7.15, optional 0.50, stop USD 10.00); every run unchanged. Hours 59.25 (runs 44.75, fixes "
              "14.5). Drafts 54; coverage counts and by_area unchanged (the subscription row's how changes, not its "
              "status). W1-W4 add no model call (w1_code, w4_code).",
    "not_done_here": [
        "The launchers themselves (remove-test-token.cmd, check-route.cmd, nogit-inuse.cmd and the others) are "
        "written on the PC by the session or come in the route C pack; the plan describes them, it does not hold "
        "their code.",
        "PowerShell's ':' in the lead's format is the PC's time separator; on a PC whose language uses another one "
        "the form would differ. The plan keeps the lead's exact command; adding [cultureinfo]::InvariantCulture "
        "would rule it out.",
        "The history keeps the older words as they were written, including compose.ts:2020: the first review's "
        "verification.applied[27] and verification.product_findings[10] (a maintainer-doc finding, not shown on the "
        "page), the records v4_fix18 to v4_fix26 and changes_after_review[28].",
    ],
}
assert list(p["verification"])[-10:] == ["v4_fix18", "v4_fix19", "v4_fix20", "v4_fix21", "v4_fix22", "v4_fix23",
                                         "v4_fix24", "v4_fix25", "v4_fix26", "v4_fix27"]
