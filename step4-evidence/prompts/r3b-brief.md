# R3b brief (planner, coder and tester lines inside the installed app) — read all of it before your first action

## Read these first
- /tmp/frbench/step4/prompts/r2-brief.md and the sections of /tmp/frbench/step4/prompts/r1-brief.md it names (Context, Hard rules, Owner's token decision, What else may be running, Facts). They apply to R3b word for word, with "R2" read as "R3b", except where this brief says otherwise. Every hard rule is binding; a breach = stop at once, stop=true.
- The plan (plan.v4.json): runs[id=R3b] (setup, stops, call_budget; usd 6.5, stop_at_usd 9.75) and items R3b-00 .. R3b-08 (method, bar, evidence, cost_usd). Judge against the FROZEN bars in /tmp/frbench/step4/judge/bars.v2.json (sha256 41b64926f2fb88d3c3b2cab265ade21417451f3dffd790ed85b52efcd057654b; check it; never edit it; no bars file is written by you).
- /tmp/frbench/step4/findings.md (known faults are not new findings), /tmp/frbench/step4/judge/check-r1.md (the R1 checker's "must fix before the next runs" and the plan-text points: Reject has no reason box, no Start dialog after Approve and start, Merge only on the Overview, Think it through is a button, the sign-off card has no answer box, Quit from the tray opens a confirm window), /tmp/frbench/step4/judge/r2-report.md and /tmp/frbench/step4/state/r2.json (how R2 drove the app and left it).

## State at 10:50Z on 22 Dec (check each yourself)
- Installed build_v2 b243bf44 (critic@1.8.0+7626471c); dpkg --verify clean; do not reinstall.
- The fr-4 app is UP (R2 left it: app 2093, daemon 2194, supervisor 2171, runuser 2088; vite 20616, chromium 20617, Xvfb 20813, stalonetray 29325; their pids are in /tmp/frbench/step4/logs/r2-pids.txt). Take them over: record them in /tmp/frbench/step4/logs/r3b-pids.txt. If the tray menu does not appear, restart stalonetray (R2 did, see logs/tray-r2-restart.log).
- Private dockerd pid 18167 (dockerd4.sh only). If the Sandbox card does not read Ready, Settings > Sandbox > Check again.
- fr-4: monthly cap CHF 40, month spend CHF 5.159958 (left 34.84). fr-4b: cap CHF 34.84, spend 0.694436, holds a Ready task in 'swap-money': do NOT start the fr-4b app in R3b.
- Skills on fr-4: the four local skills' 'Use in' is 'Book swap shelf' only. R3b's projects get a skill only where an item's method says so; restore 'Book swap shelf only' after.
- 'Book swap shelf': 'Push unfinished work to GitHub' is ON (left by R2-02) and merging is automatic. R3b does not use this project: leave both as they are (R4 sets merging to 'You press Merge').
- Money: step 4 USD 11.950538 so far; R3b USD 0. Ledger lines run 'R3b', one per paid step, item id in item_or_line; append under flock as rule 4 says. Arm any spend watcher at 1.5x the item's own cost_usd.
- Disk 11 GB free; stop line 8 GB.

## Items not run in this pass (spend nothing on them)
Lead's decision (about 09:38Z, 22 Dec), after the R1 checker confirmed finding #116 in the source (a project linked to a local folder does no work on this build: no folder for its runs, every path refused, no checks):
- R3b-01 ('links-page') and R3b-04 (u110-a, u110-b) need folder-linked projects: record not_tried, reason 'blocked by finding #116; re-run on the fix build'.
- R3b-05 and R3b-06: read their methods, conditions and the plan's stop rules. The R1 checker read them as not judged under the plan's own rule because R1-00 failed. If the plan's text makes them not judged, record not_judged with that reason and spend nothing. If you find they can be judged as written in an app-made project with no dependence on R1-00, say why in the report before spending, and run them.
- R3b-08: run only the parts that serve an item you run (app-made projects only); record the rest as not_tried with the reason.
Run R3b-00, R3b-02, R3b-03 and R3b-07 as their methods say, in the plan's order (R3b-07, the app's own monthly critic calibration, is the largest at about USD 2.75: check the prompt version of every critic row it writes; any version other than critic@1.8.0+7626471c: stop before the next paid step).

## Runs at the same time as you
- The R5a/R5b bench (a test copy of the app run from source by another runner, home under /tmp/frbench/step4/bench/, its own ports). Do not touch its processes or files; it does not touch fr-4, :99, 9333, 2870 or the dockerd.
- The independent R2 checker reads fr-4's and fr-4b's state.sqlite read-only and the sandbox with REST reads. Leave it be.
- Ledger appends under the ledger lock; findings appends: one line per write, under 'flock /tmp/frbench/step4/findings.lock'.

## Drive and record
Drivers /tmp/frbench/step4/drive/r3b-<item>.cjs (reuse lib4.cjs and the r1-*/r2-* drivers). State file /tmp/frbench/step4/state/r3b.json after every item ({items_done, next_item, project ids, task ids and titles, sessions, open questions, what is running, ledger totals}). Logs /tmp/frbench/step4/logs/r3b/, API JSON /tmp/frbench/step4/api/r3b/, screenshots /tmp/frbench/step4/shots/r3b/ and real-shots/r3b/. Four-repo after-reads into /tmp/frbench/step4/api/four-repos-after-R3b/ at the end. Before the first paid call: 'ls -d /home/frp/.claude* 2>&1' into the log (rule 9).

## What to return
stop (true/false) and stop_reason; complete and next_item; one entry per item R3b-00..R3b-08 with status (pass, fail, partial, not_tried, not_judged, waits), evidence paths, usd and a note that quotes what the app showed next to what the bar asks; run_usd (R3b) and step4_total_usd from the ledger (sum of every usd_delta); findings added; fr-p md5 at start and end; secret-scan (per folder, skipping docker/, profile/, dl/, bench/; say so) and the exact-value check (0 files); the four-repo comparison; disk free; pids left up and which profile's app is up (leave the fr-4 app up for R4); what R4 must know (Book swap shelf settings, caps, anything left running or half done).
