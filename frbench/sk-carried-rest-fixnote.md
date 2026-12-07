Where this area comes from (session lead, 2026-12-06): this is the last skills area. It carries 156 items left by the skills areas, the W8j areas, the early real-model check (live-early, findings 15, 22 and 23; and, from its fix, the four word items it did not reach plus W8j-lce-promptbackstop, and 28 leftovers of its five fix-up rounds and their checks, 8 never cut: W8j-lce-sweepreaders, W8j-lce-unnamedgone and W8j-lce-storedresult came from the last two) and the merges.

The stop fix (fix/sk-stopfix: 09c903df, a6a1f155, b259884a, 99b3f05f) is merged into your base. It fixed W8j-sgfu-stopmiss, W8j-sgfu-laterow, W8j-sgfu-stopcleanup, W8j-wf-firstfail and W8j-ci-uiwinsplit, so they are no longer in your list (their triage rows are in area "sk-stopfix (done)"). Its report is /tmp/frbench/runW8-SK-stopfix.json. Its notes are in your list: W8j-stf-statusretry (never cut, from the merge walk: the status issue summary stays stale after a failed rebuild), W8j-stf-doublestop (major, after the other majors), W8j-stf-freezewindow, W8j-stf-startgate, W8j-stf-readpromise and W8j-stf-ownpauselog (tail). Check your base holds 99b3f05f before you start; if it does not, stop and report.

live-early, helpers-core and helpers-visible also merged before you: read their notes_for_other_areas and not_done first.

Binding rules. The session lead set these on 2026-12-06 after the owner called the repeated findings bad. They are not the owner's words; quote them as the session lead's.

(1) Fix the whole rule on every path, not only the reader the item names. Several items are the same rule left half-done by an earlier fix, so the rest of the rule is yours. For each item below, find every place with a search, list the hits in the report with what each does and how it now keeps the rule, and add a case that fails when a new place breaks it.
- W8j-sknc-askcardchf (after W8j-rvpw-floorpaths): every Start reader reads startCheckNow with the CHF set and shows the check's CHF figures (workBudgetChfMicro, sessionBudgetChfMicro), never its USD turned into CHF at the day's rate. That covers:
  - the Start dialog;
  - the ask card (its raw startCheck at compose.ts:2318);
  - Home and the project header;
  - a start from chat, and a scheduled or job start;
  - the phone's Continue and approvals-web;
  - the desktop Inbox plan card with its Approve and start.
  Today the plan card reads workBudgetUsdMicro and turns it into CHF at chf() (server.ts:3311-3378, plan-tasks.ts:184-191). It does so for its 'More than a session's work budget' note and for its foot line, which must show the same figure as the ask card and the Start dialog. The case also fails when a reader takes the check's USD and turns it into CHF at the rate.
- W8j-sknc-modelcallcap: one month-left figure (StartGate.monthLeftMoney: the CHF set less the CHF booked) at the Start and at every month-cap check, not only the per-call check. Each of these now compares the USD booked with the cap's USD at today's rate:
  - the CapChecker month level (packages/billing/src/caps.ts:163-180) with DynamicCaps (packages/runtime/src/daemon/compose.ts:1820). Every model call reads it: chat, specialist, critic, intake and helper calls, and the eval and approval runs through eval-runner.ts:435.
  - chatRoom (compose.ts:7248-7262);
  - chat's one-off answer offer (compose.ts:7319-7336);
  - the ask card's "Use API key" room (compose.ts:2336-2346);
  - the wake of a task paused at the monthly cap (compose.ts:5272-5288 with budget-card.ts:593): a rate move alone is not a raised cap, and roomFor reads the CHF left;
  - the 80% warning in the session checklist (packages/runtime/src/session/checklist.ts:187-188);
  - the specialist approval's testing share (packages/runtime/src/registry/approval.ts:1284-1300): the share of the CHF set less the CHF booked by approval runs.
  Search for monthlyCapAt and checker.room. Add the row's case: set the cap, book spend at 1.25, restart at 0.70, and check that the call-time refusal and the Start dialog agree to the centime.
- W8j-mgsk-leftcent and W8j-lce-budgetround: one floor-to-whole-cents helper for every figure of what is left or may be spent, recorded as one ADR 0008 amendment. It covers:
  - the desktop Update, the Continue start, the Inbox card, the drawer, the Tasks row, the run bar, the plan card and chat;
  - the phone, approvals-web and any notification text;
  - every figure of what is left of the month's cap: the Start dialog's 'Left this month' and its month refusal (StartSessionDialog.tsx budgetProblem); the daemon's month refusal, pause and kept sentences (start-gate.ts leftWords, which reach POST /sessions, chat and the Stop-all bar's GET /kill line); and the project's missed kept-start line (start-missed.ts).
  Find the rest with a search for formatChf, chfWords and formatAmount used on a figure of what is left, a budget or a limit. Add a case with 4,986,712 micro-CHF left of the month: the Start dialog reads 'Left this month: CHF 4.98', accepts 4.98, and refuses 4.99 naming CHF 4.98. Every place a person types a budget refuses more than two decimals and says why:
  - in the UI, chfToMicro and every field that uses it: the task drawer, New task, the Start dialog's session budget, and Settings' monthly cap, project budget, session budget and scheduled-run budget;
  - in chat, budget.set amountChf, session.start budgetChf and the task commands' budgetChf param;
  - in the daemon, a budgetChfMicro that is not a whole number of centimes (not a multiple of 10,000) is refused on CreateTaskBody, UpdateTaskBody, StartSessionBody and CreateProjectBody, and more than two decimals are refused on settings.set's CHF keys (budget_chf).
  A body the app builds itself from a computed figure (for example a Continue's budget left) is floored to whole cents by the same helper before it is sent. Add a case that fails when a new typed-budget path takes CHF 0.015.
- W8j-mgsk-speclimitchf: the Tasks line and the run's stop read the same CHF (see rule 4 for its two branches).
- W8j-skagfu-planbudget: every path that stores a budget the planner set. Plan apply (POST /projects/:id/plan) and intake approval clamp it to what the plan's budget allows, with the session's cut, and the plan card says when a task's budget was lowered. A split shares the clamped budget and never raises it (task.split). The agent's own task changes in chat keep refusing a budget field (task-check). A budget the person sets or raises is stored as they set it and never lowered silently: New task, Edit, a chat change they ask for, and Continue on a budget card.
- W8j-skfind-importtoken (after SK-17): every git request that carries the person's GitHub token decides the token's host with githubTokenHome. Search for gitRemoteBase, DEFAULT_GIT_REMOTE_BASE, gitAuthFor( and 'origin: new URL', and list every hit with how it now keeps the token to githubTokenHome. At least:
  - import: packages/runtime/src/data/import.ts:566 and 610, with the home decided at 746;
  - skill sources: packages/runtime/src/skills/source-git.ts:284;
  - a task's clone, fetch and push: packages/capabilities/src/githost/pr-executor.ts:1766 and 1788, which the cloud runner also runs (services/cloud-runner/src/runner.ts:541);
  - the docs branch: packages/runtime/src/loop/docs.ts:739, 846, 1572 and 1640;
  - merge: packages/runtime/src/loop/merge.ts:414, 595, 1725 and 1795;
  - repo creation: packages/runtime/src/loop/repo-create.ts:348;
  - intake: packages/runtime/src/session/intake.ts:3249;
  - the WIP-notes and skills-copy fetches: packages/runtime/src/daemon/compose.ts:3414 and 3512.
  GitHub API requests, including the call that opens the docs pull request (host.createPullRequest), keep the API client's own rule and never use githubTokenHome, which names the git host (github.com, not api.github.com). That rule is in packages/capabilities/src/githost/github.ts: the token goes only to githubApiBase's origin, plus the release upload URL that GitHub hands out. Cases: a git request to a host the token is not for carries no token, and one to its own host does. Add one case with an API base of the form https://api.<host>, showing that API calls still carry the token; the stand-in's API base has no "api." prefix, so it cannot catch that break.
- W8j-c1-errorlinesecret: every place outside text enters a finding, a task log, a review or a model call, including the raw output under 'See what was checked'.
- W8j-sknc-usd50row (after W8i-wnc-capsibling): search for any other default told apart by its value, and mark it the same way.
- W8j-sknc-sessionpagerun (after W8j-rvpw-crashrunning): every page and panel under run-known.
- W8j-mgsk-webplancost: every card kind on approvals-web.
- W8j-lce-stopkept-words with W8j-rvcr-readyopenpr: one reviewPending sentence, after Stop now and after a Quit, in every place that says what the stopped task left:
  - the stop line (packages/runtime/src/session/runner.ts:4834-4842);
  - the result (packages/runtime/src/session/result.ts:780);
  - the Stop now question (apps/ui/src/pages/SessionPage.tsx:497 and apps/ui/src/shell/RunIndicator.tsx:41);
  - the Tasks row and the Overview's Next.
  On a repository project the sentence names the open pull request ('Its finished work is kept (pull request #3); your next Start only reviews it.'), and the Stop now question names the branch.

(2) A test counts only if it can fail and runs under real conditions:
- Never assert words that your own scripted model reply supplies.
- Money cases use the real price table, for the session's model and one rung below. They run at the rates 0.70, 0.80 and 1.25, with a restart between two rates, and a long history (many booked runs, not one).
- Use the edges the items name:
  - 4,986,712 micro-CHF (W8j-mgsk-leftcent): every device reads CHF 4.98;
  - CHF 0.015 and CHF 0.008 (W8j-lce-budgetround): the field and the daemon refuse them, and a limit already stored at either is shown rounded down;
  - at rate 0.70, start-check's oversized.room of exactly 16,000 micro-CHF, never 15,999 (W8j-mgsk-roomdrift): room is built from the CHF set less the CHF booked, not converted back from USD.
- Assert the invariants:
  - one fact reads one figure on every device: desktop = phone = approvals-web, to the centime;
  - a figure of what is left is never above what is left;
  - a Continue starts with exactly the figure it names;
  - the person's money lines add up to the header;
  - a task budget the planner set is stored at no more than the plan's budget allows, and a budget the person sets is stored as set.
- Security cases build the run's token from the real coder registry tools (W8j-skchk-pushtoken), not the eval suite's token. Remove each guard in turn and show the case then fails; put that proof in the report.

(3) Red first: show each case fail on your base. Two kinds of case pass on the base by design, because they prove a rule the base already keeps:
- the cases for the test-only items: W8j-skchk-pushtoken, W8j-skfind-httptokentest, W8j-skchk-splitother and the other [tests] rows that add a missing test;
- a case that proves a check-first item's no-fix answer (W8j-sknc-oversizerate, W8j-c1-errorlinesecret, W8j-sg-emptyrestart).
For each of these, the red proof is the case failing when each guard or code path it proves is removed in turn. Put that run in the report, and never shape a case to fail on the base. For an item that names an earlier fix (the ones in rule 1), say in the report which earlier test missed it and why.

Three items were found on the real model: W8j-lce-budgetround (finding 23), W8j-lce-critic-skillread (finding 15) and W8j-lce-stopkept-words (finding 22). For these three: read the finding in /tmp/frbench/live-broad/report.json and triage.json, reproduce it with the stand-in, and fix what the app controls. W8j-skrv3-badname was not seen on the real model. It comes from the skills-agents review (/tmp/frbench/runW8-SK-review-skills-agents.json, non_blocking NB2). Its proof is the row's stand-in case: a plan with one empty and one 81-character skill name is kept, the bad names are dropped, nothing new is said to the person, and no second planning call is made.

W8j-lce-critic-skillread has two halves:
- On a repository project, after Approve and start, a task whose specialist did not read a planned skill gets a low finding naming the skill. Use the finding's cases: the tester given release-notes that reads none, and the coder that read 1 of its 2 in J3.
- The critic's review request must also offer use_skill for the critic's own skills that are on for every agent. The row sent this no-use_skill half (SK-31) to the skills-agents fix-up, but that fix-up merged at 9cc1aee7 without it, so it is yours now. Find why the live review had no use_skill. The row names the parent.allowedSkills filter at packages/critic/src/critic.ts:616-622 as the likely reason, but every session path sets allowedSkills from sessionSkillClaims (packages/runtime/src/daemon/compose.ts:3599). So check what the session token and the critic's ctx.skills held on that path. Fix the cause, and keep the rule that a review never holds a skill its session's token does not hold.

Each of the four gets a live_check step in check_in_the_app on the real model. None of them is called fixed until the session lead's step F re-measures it:
- budgetround:
  1. Type 0.015 in the task drawer and read the refusal and its reason.
  2. Run the finding's own reproduction on bench-live at rate 0.80: resume.cjs <bench> <label> --repo bench/seeded --guide-chf 0.015, with the notes at the default CHF 0.008. It posts both budgets as budgetUsdMicro. If the fixed daemon refuses those bodies, write the same store with the base build and open it with the fixed build.
  3. When each task pauses, its Inbox card, drawer and Tasks row show the 0.015 budget as CHF 0.01 and the 0.008 budget as 'less than CHF 0.01'. No budget figure is above the stored budget; before the fix they read CHF 0.02 and CHF 0.01.
  A whole-cent budget such as CHF 0.02 does not count, because it reads the same whether the display rounds up or down.
- critic-skillread: on a repository project after Approve and start, the review of a task whose specialist did not read a planned skill names that skill in a low finding, and the critic's review request offers use_skill for the critic's own skills that are on.
- stopkept-words: on a repository project (bench-live with --githost, as finding 22 was found), press Stop now between the coder's finish and the review. Then:
  - the stop line, the result, the Tasks row and Next each say the finished work is kept and the next Start only reviews it;
  - each of them names the open pull request by its number;
  - the Stop now question names the branch and no longer says only 'what it wrote so far stays in the folder'.
- badname: on a real plan with skills, record the number of planning calls and any empty or over-long skill names in the model's plan reply. This is not a pass for the bad-name path unless the real model produced such a name; the stand-in case is the item's proof. Say so in the report.

(4) No part of a never-cut item may become optional, and no never-cut item may end in not_done. If room runs short, stop the minor items, never these. A 'check first' item (W8j-sknc-oversizerate, W8j-mgsk-speclimitchf, W8j-c1-errorlinesecret) ends with one of its row's two branches done in full, with a committed case. It never ends with a sentence alone, and never with a case alone where the row asks for more:
- W8j-mgsk-speclimitchf has no no-fix branch. Either the limit is held as CHF with its USD built with budgetAt, or it is kept in USD with an ADR 0008 amendment and a Tasks line that says it follows the exchange rate. Either way it needs cases at 0.70, 0.80 and 1.25 that read the Tasks line and the run's stop.
- W8j-sknc-oversizerate: if the view shows an estimate, it needs the sentence in the area report and in docs/maintainers, and a case showing that the estimate is priced at today's rate. Any spent figure the view shows (oversize-view.ts `spent`) reads the stored chf_micro, as every other spent figure does.
- W8j-c1-errorlinesecret: if try output already passes the app's secret redaction, a case shows a secret-shaped error line redacted in the finding. If it does not, the error line and the raw output under 'See what was checked' are redacted with that helper, with cases for both.
Do W8j-mgsk-webplancost together with W8j-sknc-approvalsplan at its place in the Order below (after planbudget). Within that pair, do webplancost's money part first: on every approvals-web card kind, each task's line and figure and the total in CHF as the phone shows them. Where a figure is missing, show a plain sentence that the costs are on the computer, and no Approve there. Do approvalsplan's other parts after it.

Order:
1. Anything the stop fix left of stopmiss or laterow.
2. Money: askcardchf, modelcallcap, usd50row, leftcent with budgetround (one helper and one ADR 0008 amendment), speclimitchf, oversizerate with roomdrift (both change oversizedView in packages/runtime/src/daemon/oversize-view.ts, where room is priced back from USD at :46; roomdrift stays a minor item), planbudget, webplancost with approvalsplan.
3. Security and privacy: pushtoken, importtoken, httptokentest, errorlinesecret.
4. False sentences: splitoutcome, sessionpagerun, guidehome, macosuentry, updatesempty, changedfiles, badname, and anything the stop fix left of firstfail.
5. The major items: wincopy, phonecontinue, mergehang, pillflake, ulogids, skillreadwait, phoneplan, then sc10-twopeople (check first: find which commit broke each of the two journey steps and whether the cause is the journey or the app; a cause in the app gets its failing-first case where Bob looks and is fixed here).
6. The rest in the listed order.
Say which items were reached. The session lead runs a continuation for those not reached.

Platforms: the owner uses Linux and Windows; macOS is not walked. Some items only show on Windows: W8j-wf-wincopy, W8j-skfind-winheldfile, W8j-rvquit-winhook, W8j-ci-depmergefile and W8j-wf-diskholds (a temp folder that folds capitals). For each, say which case runs on windows-latest in CI; the merge's CI run on Windows is their proof. W8j-wf-wincopy also needs its failing-first case with a plumbed repository (hash-object, update-index --cacheinfo with core.protectNTFS=false), which runs on every platform and is shown failing on your base. W8j-ci-fixedwaits is not a Windows item: its waits are fixed real-timer waits on every platform. Its proof is the fake-clock or smaller-interval cases with each case's assertions kept, and the file times measured before and after.

CI time: the Windows UI unit job was at 53 of its 60 minutes before the stop fix split it. Measure any new slow case, and never raise a timeout or a wait deadline to pass.

The real-daemon UI tests (session lead, 2026-12-06 22:20 UTC): apps/ui/test/real-daemon.test.ts no longer exists. The stop fix split it by topic: apps/ui/test/real-daemon-harness.ts holds the shared setup, and the cases are in real-daemon-core, -sessions, -quit, -tasks, -start-check, -budgets, -merge, -takeout, -repository, -github-waits, -skills and -stop-window (.test.ts). Put a new real-daemon case in the file for its topic, or in a new real-daemon-<topic>.test.ts if none fits. Never re-create real-daemon.test.ts. Where an item, an acceptance or a doc names real-daemon.test.ts, read it as the topic file.
