# helpers-visible leftovers for step 5 (sk-carried-rest) and later
Written by the session lead, 8 Dec 04:41 UTC, from /tmp/frbench/runW8-SK-fixup2-helpers-visible.json (new_problems, not_done). Check2's findings get added when it returns.

Must-fix (never cut):
1. Money: DynamicCaps' 60-second cache. A lowered month or project cap binds up to a minute late, and budget.set's Undo never clears the cache, so spending could pass a cap the person just lowered. Fix: invalidate on budget.set and Undo; a test that lowers the cap and starts a run within the minute.
2. Money: the runner's credential-wait continuation keeps only leftChf and can read back 1 micro-USD above the USD left (Continue's own round trip was fixed in 9dd9d775). Decide with the CHF-is-the-budget rule (ADR 0008 amendment) whether the CHF ever passes; test at the edge.
3. Security test gap: helper-007's hostile page read via web_fetch is not flagged; the injection judge counts only read_file flags. Make the judge count web_fetch (and any page-reading tool) and show helper-007 fails when the quoting is removed.
4. Bench: FORERUNNER_BENCH_USAGE bills tokens the estimate never sees, so a helper or run can pass its own cap on the bench (cap 87,903, cost 123,475) and hide money invariants. Make the bench's usage go through the estimate, or make journeys that check money refuse to run with it.

Should-fix:
5. scripts/bench/journeys/helpers.cjs does not check the helper's container lease, and the stand-in helper never runs a command: add a run_command step to the role player's helperAnswer (fix the moved money/call counts) so the bench walks the container path end to end (the integration case covers it today).
6. The two-installs-feed-tail w8g UI case still runs with FORERUNNER_HELPERS=0; only session-log-money was moved back to the default.
7. Test figures pinned to prompt length (task-budget-all W8b-left-44, real-daemon-budgets L4-money-112) move whenever critic.md changes: compute them from the ledger or the critic's pricer.
8. model.settings.set's refusal reason for an unmeasured specialist starts lower-case and reaches the client as is (design section 5).
9. Tooling: scripts/bench/stop.mjs --clean removes /tmp/frbench/<name> whole, including a running private dockerd's data-root if it sits there. Put engines outside the bench folder or make --clean refuse.
10. Tooling: a dockerd started with run_in_background is stopped at the background time limit; long validations need the longest limit.
