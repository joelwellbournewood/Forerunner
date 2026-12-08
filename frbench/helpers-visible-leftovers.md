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

From check2 (8 Dec 04:54 UTC, /tmp/frbench/runW8-SK-check2-helpers-visible.json; non-blocking):
11. Test gap: helper share over every specialist instead of the asked one (A3) is caught only by the unit case helperShare('writer') === null; add a second specialist's samples to the real-daemon A case.
12. Test gap (security): the helper hunk fence in packages/runtime/src/helpers/review.ts shortened to three backticks is caught only by the helpers-review unit; add an injection case whose helper hunk holds a run of backticks.
13. Cold start: the Start estimate and the plan-card figures are the same with helpers on and off until learned samples exist (no budget 70000; plan card coder 162000, tester 168000, researcher 363333). Decide whether a first-run estimate should allow for the default-on helpers (money sentence: it may under-estimate the first tasks), and add a plan-card estimate case.
14. two-installs-feed-tail and budget-pause still run with FORERUNNER_HELPERS=0 ("about kept work"); see 6.
15. The tester's refusal reason in Details starts lower-case and names no next step (see 8).
16. Words: "stopped at its cap of CHF 0.01 … for less than CHF 0.01" reads oddly when both figures round to the same CHF.
17. Money, pre-existing: CHF rounding 1 micro apart: task.actual chfMicro 31769 vs session spent 31768. The task's figure and the session's must agree (owner rule 2026-11-16); find which side rounds.
18. Tooling: tests run from packages/runtime pick up the root config with no tests; use root `vitest run --project unit` (note in docs/maintainers/testing.md).

From fixup3 (8 Dec 05:55 UTC, /tmp/frbench/runW8-SK-fixup3-helpers-visible.json):
19. The bench's runner image is a tag of node:22-bookworm-slim (no git, no pnpm), not a build of services/cloud-runner/Dockerfile, so the walk does not exercise the real runner image (CI's sandbox-full-review job does). Consider a cached build for the bench.
20. The helpers journey's engine checks read `docker events`; on a podman bench the exec check fails instead of adapting.

From check3 (8 Dec 06:37 UTC, /tmp/frbench/runW8-SK-check3-helpers-visible.json; pass, non-blocking):
21. Must-fix (a false sentence, pre-existing): the helper's started line says "it may spend up to CHF 0.60 of this task's budget" for a task with no budget of its own; the cap comes from the run's per-specialist limit. Say what the cap really comes from.
22. Test strength (money): E1's title says the reserve is whole at the wrap-up, but it checks the spend at the ask only; removing the booking of a helper's spend to its parent (SessionBudget.record) is caught only by the older "keeps asking" E case and helpers-core.test.ts HL-4. Make E1 read the spend when the parent hears its wrap-up.
23. Test strength (money): no case with a helper has a task budget where the review's room decides (E2 at USD 0.04 spends 34516 of 40000; BA-3/BA-4 are caught by task-budget-all and task-budget-room only). Add a helper case at a budget where the review's room binds.
24. Words: when a helper that ran a check is stopped at its cap, the log line does not mention the check (the drawer does: "Ran 1 command in its own copy without error").
25. The G unit case's boundary search can land on 1 micro-USD, which budget.set refuses (CHF 0.00); the real-daemon G case still catches the weakening. Make the unit search start above the smallest settable budget.

From the helpers-visible merge (8 Dec 07:4x UTC, /tmp/frbench/runW8-SK-merge-helpers-visible.json):
NEW-1 (never cut, CI red on Windows): helpers-copy.test.ts planted git config with unescaped Windows paths -> being fixed now (wf_1fa70045-04b, branch fix/win-gitconfig-paths), not step 5.
NEW-2 (test gap): services/state-api/src/views.ts eventText helper branch (phone session log via helperEventLine) has no state-api test; add one through the route.
NEW-3 (lead): U-101 was written at the merge (no helper U-entry existed). Review it; the requirement notes the helpers-visible fix report proposed (C.2 Evidence section, C.6 depth one level) are not applied in docs/requirements.md.
NEW-4 (CI/backups): gitleaks on hand-started runs flags bench daemon tokens in frbench/*.out files in the plan-files backups. Backup script now excludes *.out and drops them from the next tree (8 Dec); history keeps them (no force-push).
NEW-5 (CI): the helper container pre-pull uses the floating tag buildpack-deps:bookworm-scm (retries + mirror), not a pinned digest; with REQUIRED=1 a pull failure fails the job. Consider pinning a digest.

From the keystore stall fix (8 Dec 10:14 UTC, /tmp/frbench/runW8-winfix-keystore.json; fix 63f54297):
NEW-6 (validation rule 8, sibling of the keystore bound): scripts/android-apk-verify.mjs:138 starts apksigner (a JVM tool, android.yml and release.yml) with spawnSync and no timeout; a hung apksigner holds the android job to its 90-minute limit with nothing naming the call. Bound it the same way (KEYTOOL_TIMEOUT_MS pattern: timeout, SIGKILL, a named and timed error, password redacted), failing test first; log a U-entry if a person can see it.
NEW-7 (test strength, pre-existing): scripts/android-keystore.test.ts real case: toThrow(/password/i) always matches because the refusal message names ANDROID_KEYSTORE_PASSWORD; the alias is not pinned in the -list refusal message (removing it passes every test). Pin the message wording: the wrong-password refusal says the password does not open the keystore; the wrong-alias refusal names the alias.
NEW-8 (CI evidence, watch): the keystore case's next failure on windows-latest prints each keytool call's duration and timestamp; read it against the other workers' log lines. Only with that Windows evidence consider moving the test temp root from C: to RUNNER_TEMP. The Windows unit shards upload no test-logs artifact ('No files were found'): check the upload path in ci.yml.
