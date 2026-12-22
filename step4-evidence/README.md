# Step 4 evidence (21-22 Dec 2026)

Kept for the fix round that follows step 4; the cloud session that ran step 4 held these under
`/tmp/frbench/step4`, and every path inside them still points there. Read
`docs/status/handoff/NEXT-SESSION.md` and `docs/status/handoff/round-2026-12-22/step4-results.md`
on the work branch first.

- `prompts/`: the brief each run was given (R1 to R5).
- `judge/`: frozen pass marks (`bars.json`, `bars.v2.json`, never edited after a run began), the
  runners' final reports and the independent checkers' notes (`check-*.md`).
- `findings.md`: every finding in order; its line numbers are the F-numbers used everywhere.
- `ledger/ledger.tsv`: every paid line (USD), with the run and the app's own ledger rows it matches.
- `state/`: each run's state file (ids, times, verdicts).
- `plan/plan.v4.json`: the step 4 plan (runs, items, method, bar, cost).
- `drive/`: the drivers. Shell scripts start and stop the installed app as a separate user under
  Xvfb (`start4.sh`, `quit4.sh`, `up4.sh`, `down4.sh`), a private Docker daemon (`dockerd4.sh`),
  profile environments (`frenv-*.sh`, which refuse to carry a key or token), ledger readers
  (`ledger4*.sh`, `ledger-spend*.py`); `*.cjs` drive the app's window over CDP with Playwright
  (`lib4.cjs` holds the shared helpers and the guards).
- `scripts/`: the bench scripts of R5 (seeded bench `seed-recall.mts`, chat and inbox drivers).
- `ids.json`, `driver-ids.json`: ids of the projects, tasks and pull requests the runs made.

Not kept (too large, private or token-bearing): app profiles, Docker data, downloads,
screenshots, logs, bench homes.
