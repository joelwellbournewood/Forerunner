EARLIER_CHANGED24 = [  # check 24: the earlier self-checks changed, each because T1-T9 replace what it pinned
    "start: the verification keys end with v4_fix23 (was v4_fix22); draft_items 54 (fix23's S-check, value-derived)",
    "fix23's S-checks replayed check-only: draft_items, Q9.list[5] insert, R6 and R0 setup suffixes, R7-03/STOP "
    "suffixes read as values (no new wording)",
    "KEEP snapshots: 'revise changes other' leaves out changes[9] (T4); 'other runs' leaves out R6's money and stop 2 "
    "(T5, T8); 'plain-runs other' leaves out windows (T8); items_by_option leaves out R6-W07's title (T9)",
    "recompute: changed runs = R6 only (6.91 -> 7.15, stop 10.00); totals pinned to 44.65/1.20/65.85/7.15/28.95; "
    "needed group R5b-05 and R5c-12 (USD 0.65); totals_note regenerated; overview money text; R3b-08 out of the "
    "revise-summary's conditional ids",
    "check 20-23 records: each record's place in verification moved back by one (v4_fix24 is last); check 23's record "
    "is compared as written (V23_NOW), and its applied list with fix23's own",
    "check 17 J4: items[R7-03].method is check 23's text with step 5b (T1/T2) and step 2's six profiles (T9) replaced",
    "check 18 M-checks, check 22 Q4 and P4: owner R6-W16b pass is check 24's ('the new task's', T9), three places",
    "check 18 M11: 'plain-runs other' compare leaves out windows; routes A and C differ only in their go text (T8)",
    "check 20 O1/O3 and check 21 P3: the only cost, range and basis changes are R6-19 and R6-W09's first runs (T5)",
    "check 21 P2: R0-03 and R0-11 start 'Part done: ' (T9)",
    "check 22 Q4: R6's stops equal check 22's apart from stops 2 (T8) and 4",
    "check 22 Q2 and check 23 S1: R0-04's owner how and pass are check 24's (T9)",
    "check 22 P4: R0-17's owner pass no longer claims the Sandbox card (T9)",
    "check 23 totals: planned 44.65, conditional 1.20, planned_plus_reserve 65.85, margin 7.15, outer 28.95 (T4, T5)",
    "check 23 R3b-08: conditional cleared (T4); S7 (b): R3b-08's prefix carries the always-runs money sentence (T4)",
    "check 23 S2: R6-W17's block (T1, T2, T6), R6's setup, R6-W20's item and record (the record now in R6-W17), "
    "R7-03's step 5b and bar, question 4 (plan and owner) and the owner Q9 list entry are check 24's",
    "check 23 S4: R6-W07's Docker sentence is check 24's (T8)",
]

assert {k: v for k, v in V23_NOW.items() if k != "applied"} == {k: v for k, v in V_B["v4_fix23"].items()
                                                               if k != "applied"}, "check 23's record no longer holds"
assert p["verification"]["v4_fix23"] == V_B["v4_fix23"]  # check 24: fix23's record stays as fix23 wrote it
assert list(p["verification"])[-6:] == ["v4_fix18", "v4_fix19", "v4_fix20", "v4_fix21", "v4_fix22", "v4_fix23"]
# every check of the replayed rounds that no longer holds because of check 23 is a change check 23 made (its applied
# list names it); a plain assert's or a prefix check's tag is mapped to the field it read
W23 = [a_["where"] for a_ in V_B["v4_fix23"]["applied"]]
ASSERT_TAG_WHERE24 = {
    "gen_page.py (O2 route)": "gen_page.py (S8 page[6] route (i) fails)",
    "gen_page.py (Q4 one rule)": "gen_page.py (S8 page[7] CHF 12 rule)",
    "fix22 prefix: items[R0-09].method": "items[R0-09].method",
    "owner coverage.rows[appimage].how": "owner coverage.rows[AppImage].how",
    "fix22 prefix: items[R0-04].method": "items[R0-04].method",
    "fix22 suffix: items[R0-07].method": "items[R0-07].method",
    "fix22: plan.draft_items": "plan.draft_items",
}
GONE_BY_23 = (GONE_START23[len(GONE_START22):] + GONE18_BY_23 + GONE19_BY_23 + GONE20_BY_23 + GONE21_BY_23
              + GONE22_BY_23 + GONE23_IN_23)
assert len(GONE_BY_23) == 20 and set(ASSERT_TAG_WHERE24) <= set(GONE_BY_23)
for tag_ in GONE_BY_23:
    assert ASSERT_TAG_WHERE24.get(tag_, tag_) in W23, tag_
# ---------- check 24: the verification record ----------
T1_T2_T6_CODE = [
    "packages/runtime/src/agent/sdk.ts:630-638 (wt-s4-join, wt-s4-live8join and /home/user/Forerunner read the same): "
    "the subscription run's env is 'const env: Record<string, string | undefined> = {' at :630 with "
    "...claudeCodeEnv(...), CLAUDE_CODE_DISABLE_WEB_FETCH at :635 and withoutClaudeCodeAuth at :637; :1683-1686 keep "
    "HOME, USERPROFILE, HOMEDRIVE and HOMEPATH in CLAUDE_CODE_RUN_ENV (the set starts at :1679): Claude Code writes "
    "%USERPROFILE%\\.claude and .claude.json on the PC. R6-W17's citation (check 23: :629-636, :1679-1686) is "
    "corrected with R5c-23's.",
    "sdk.ts:1729 'const HOST_CLAUDE_ENV = /^(CLAUDE|CCR_)/i;' and :1746 'if (HOST_CLAUDE_ENV.test(k)) continue;': "
    "CLAUDE_CONFIG_DIR cannot keep the files apart (R6-W17's unsure, unchanged).",
    "No model call: the records are Test-Path, Get-ChildItem -Recurse -File and Get-FileHash (names, sizes, sha256), "
    "the copy is one copy command outside C:\\FrTest, and the token scan is R6-W02's findstr /s /m (names only). "
    "The token prefixes searched (sk-ant-, github_pat_) cover the subscription token, whose prefix is sk-ant-.",
]
T4_T5_CODE = [
    "A project made from a folder opens no sandbox: docs/maintainers/sandbox.md:299-300 ('A linked local folder "
    "project opens no sandbox'); packages/runtime/src/session/executor.ts:693-696 (a linked folder's brief has only "
    "'Do not commit, push or open a pull request'; GIT_READ_ONLY_BRIEF_LINE is added at :702 for the others, "
    "defined at :713-714). So gen-site (CAL-4b's tester in Docker Desktop) and hooks-site (CAL-5a in Docker Desktop) "
    "stay app-made on Windows, seeded after one first run as on Linux.",
    "Priced like R3b-08's per project: step P coder 0.059 plus review 0.065 = 0.124, about USD 0.12 a first run "
    "(R3b-08's cost_basis). R6-19 1.15 -> 1.27 (0.8-1.5 -> 0.92-1.62); R6-W09 1.00 -> 1.12 (0.5-1.5 -> 0.62-1.62). "
    "These two first runs are the only model calls this round adds.",
    "R3b-08's conditional cleared: its USD 0.35 moves from conditional_usd to planned_usd; its runs were already "
    "priced (no new call). The needed group is now R5b-05 and R5c-12 (USD 0.65); the never-cut conditional item is "
    "R5b-05 alone, so the page says 'One of them runs only if ...; USD 0.35 of that figure is for it.'",
]
T8_CODE = [
    "windows.options[A].owner_clicks[4] 'Start Docker Desktop (Linux containers, the default).' and "
    "options[C].owner_clicks[2] '... start Docker Desktop': starting Docker is already one of his clicks on both "
    "routes, so a Docker test that fails asks him to start it (or switch it back) and runs again; only the shared "
    "folder or attaching moves route A to route C. Nothing is installed; an absent Docker leaves the Docker items not "
    "tried: " + DOCKER_ITEMS24 + ". No cost change.",
]
T9_CODE = [
    "R1-17: the 3 s run from the daemon's stop log line to the end of the run; the press-to-daemon time keeps check "
    "23's own rule (more than 5 s is a finding), as in its stop-timing paragraph.",
    "Re-read in wt-s4-join (HEAD 037648c9) for check 24; every 80% quote in the plan matches: "
    "packages/runtime/src/session/stop-words.ts:123-133 (lineLimitWords), :148-154 (lineWayOut), :170-172 "
    "(lineSentence), :180-197 (outerLineLogText), :200-202 (lineStatusText); "
    "packages/runtime/src/daemon/task-words.ts:1190-1192 ('Waits: ... is past 80%'); "
    "packages/runtime/src/session/runner.ts:3532-3551, :6222-6234; packages/runtime/src/session/result.ts:488-490.",
    "/tmp/frbench/step4/logs/r0-10-main-checkout-094149.log (head 300fd2d7, 09:41:49Z to 09:42:37Z): line 8 'install "
    "exit 0', lines 16-17 'Test Files 14 passed | 6 skipped (20)' and 'Tests 106 passed | 25 skipped (131)', line 21 "
    "'live exit 0' (R0-10's status unchanged).",
]
LISTS24 = dict(LISTS23)
LISTS24.update({
    "drafts": len(p["draft_items"]),
    "replayed checks that no longer hold": {"fix20 start": GONE_START23, "fix18": GONE18_BY_23,
                                            "fix19": GONE19_BY_23, "fix20": GONE20_BY_23, "fix21": GONE21_BY_23,
                                            "fix22": GONE22_BY_23, "fix23": GONE23_IN_23},
    "first runs added (T5)": {"R6-19": FIRST_RUN24, "R6-W09": FIRST_RUN24},
    "docker items not tried if Docker is absent (T8)": DOCKER_ITEMS24,
    "throwaway profiles named in R7-03 (T9)": SIX24,
    "earlier self-checks changed": EARLIER_CHANGED24,
})
assert LISTS24["drafts"] == 54
p["verification"]["v4_fix24"] = {
    "decisions": {
        "T1": "R6-W17 takes the .claude before-record immediately before it starts and the after-record right after it "
              "ends; R6-W20 only names the step. R7-03 shows the owner every entry new between the two records, "
              "marks those traced to the check (" + TRACE24 + "), removes those only with his yes in that list and "
              "nothing else; its bar: the owner saw the list, only entries he agreed to are gone, every other entry "
              "is untouched. Questions 4 and 9 (plan and owner) say the same.",
        "T2": "No copy of .claude.json in C:\\FrTest: the record keeps only its sha256 and size in C:\\FrTest\\logs; one "
              "copy is made as " + CLAUDE_COPY24 + ", never opened, printed or sent; R7-03 tells him where it is and "
              "that he deletes it when he has decided (or the session with his yes). Route A's risks keep 'no key "
              "file is put in a shared folder' true. R6's setup says the same.",
        "T3": "Owner Q4's why, owner Q9's .claude line and the page's Windows intro say: '" + DECIDE24 + "' Owner Q9's "
              "question and the Windows intro add '" + EXCEPT24 + "' to 'each has an undo'; R6-W20's owner pass too.",
        "T4": "R3b-08 always runs: conditional cleared, 'Fallback' and '(fallback)' gone from its feature and area, it "
              "runs for watch-check-c and gen-site (and hooks-site when R4-02 uses an app-made project). USD 0.35 "
              "moves from conditional to planned: totals_note, the page's 'only if needed' allowance, the never-cut "
              "sentence ('One of them ...; USD 0.35 of that figure is for it.'), Run 5's header and revise-summary "
              "changes[9] follow (t4_t5_code).",
        "T5": "R6-19 (gen-site) and R6-W09 (hooks-site) keep app-made projects (a folder project opens no sandbox) "
              "and each says: first a one-line coder task with a Light review in the new Windows project, then the "
              "given files copied from C:\\FrTest\\seed\\<project>\\ and checked by fingerprint (certutil). Each first "
              "run, about USD 0.12, is added to the item's cost: planned 44.65, conditional 1.20, planned_plus_reserve "
              "65.85, margin 7.15, outer 28.95; R6 7.15 (stop USD 10). No other Windows item seeds an app-made "
              "project (R6-19's step 0 uses a local folder project, C:\\FrTest\\watch-check, which needs no seeding).",
        "T6": "After R6-W17, R6-W02's names-only findstr runs again over C:\\FrTest\\home (and C:\\FrTest\\home2 on "
              "that route), and over .claude and .claude.json, where a file counts if it is new and matches or its "
              "sha256 changed and it matches; names only, never content. R6-W17's bar and owner pass carry it.",
        "T7": "Run 1's summary (owner and plan): '" + REHEARSED24 + "'. R0-04's owner title '" + L004_TITLE24 + "' "
              "(the lead's 15-word title shortened to the 12-word limit) and its feature match.",
        "T8": "A failing docker test never moves the Windows run to route C: route A's go/no-go asks the owner to "
              "start Docker Desktop (or switch it back to Linux containers) and runs (4) again; route C only if the "
              "shared folder or attaching fails. If Docker is absent, the run stays on its route, nothing is "
              "installed and the Docker items are not tried. Route C's go/no-go applies the same rule. R6-W07, "
              "R6-W08, R6's stop 2, question 1's default (plan and owner), the owner's route texts, "
              "windows.recommendation, never_cut[5], a new known limit and the page's never-cut Windows line agree "
              "(t8_code). No cost change.",
        "T9": "R5c-23 names /home/frp/.claude, /home/frp/.claude.json and /tmp/claude-30033 with sdk.ts:630-638 and "
              ":1683-1686; R7-03's step 2 and bar name the six throwaway profiles; R6-W07's feature, bar and owner "
              "lines say each state shown (not missing: Docker is installed on the PC); R1-17's bar says where its "
              "3 s is measured; R6-W16b's owner pass says '(if the check was started again, the new task's)'; R0-03 "
              "and R0-11 start 'Part done:'; R0-17 no longer claims the Sandbox card (R0-07 reads it); R0-04's how "
              "names the first pass's refused sign-in placeholder. The 80% quotes re-read: unchanged (t9_code).",
    },
    "t1_t2_t6_code": T1_T2_T6_CODE, "t4_t5_code": T4_T5_CODE, "t8_code": T8_CODE, "t9_code": T9_CODE,
    "lists": LISTS24,
    "deviations": [
        "T7: R0-04's owner title is 'A free rehearsal of every step the stand-in can do, before spending' (12 words): "
        "the lead's wording has 15 and owner titles are at most 12.",
        "T9 plan[8]: R1-17's owner pass is unchanged (35 words already); the plan bar carries where the 3 s is "
        "measured.",
        "T9 page[8]: R0-04's how is the lead's sentence after 'Done: every step the stand-in can do passed.' (35 "
        "words); 'no key or sign-in was saved' moved to its pass ('pass two saved no key or sign-in').",
        "T1/T9: R6-W17's own citation (check 23: sdk.ts:629-636, :1679-1686) is corrected to :630-638 and :1683-1686 "
        "too.",
        "T8: 'the totals' not-tried lists' is read as totals.never_cut[5] and a new totals.known_limits entry; "
        "totals.fallback_if_asked (the Linux fr-4c fallback) names no Docker item and is unchanged; the 'fallback' "
        "text changed is windows.recommendation's route C.",
        "T5: R6's usd_range stays 4.8-8 (hand-set): 7.15 plus the optional 0.50 stays inside it; R6's hours stay 6.",
        "T1: R7-03's owner lines are unchanged: its pass is already 35 words and check 23 keeps '.claude' out of "
        "them; the page's Q4, Q9 and Windows intro say it to the owner.",
    ],
    "applied": applied[:],
    "totals": "planned 44.65 (44.06 + 0.35 + 2 x 0.12), conditional 1.20, optional 3.35, optional_conditional 0.00, "
              "retries 5.00, planned_plus_reserve 65.85 (under USD 73), margin 7.15, outer 28.95; never-cut USD 24.55 "
              "(47 ids); R6 7.15 (items 7.15, optional 0.50, stop USD 10.00); every other run unchanged. Hours 59.25 "
              "(runs 44.75, fixes 14.5). Drafts 54; coverage counts and by_area unchanged. Only T5's two first runs "
              "add model calls (t4_t5_code).",
    "not_done_here": [
        "R3b-08's method still cites executor.ts:697-699 for the folder brief (check 23's words); the lines are "
        ":693-696 in wt-s4-join (T5's new paragraphs cite those).",
        "The history in the verification records (v4_fix18 to v4_fix23) keeps the older words as they were written.",
    ],
}
assert list(p["verification"])[-7:] == ["v4_fix18", "v4_fix19", "v4_fix20", "v4_fix21", "v4_fix22", "v4_fix23",
                                        "v4_fix24"]
