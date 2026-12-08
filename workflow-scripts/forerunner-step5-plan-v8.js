export const meta = {
  name: 'step5-bundle-plan-v8',
  description: 'Read-only: exhaustive layer sweep of all 74 never-cut items (4 independent sweepers over A01-A08), then v8 with the v7 recheck problems and every verified sweep finding, then an independent recheck (one more round if it still finds never-cut gaps).',
  phases: [
    { title: 'Sweep', detail: 'four independent layer sweeps of the never-cut items, two bundles each' },
    { title: 'Revise', detail: 'v8 from v7 with the recheck problems and verified sweep findings' },
    { title: 'Recheck', detail: 'independent, both lenses; one more round only on never-cut gaps' },
  ],
}
const REPO = '/home/user/Forerunner'
const BASE = 'baf7376939779c1e2177f532dfc860b6435aedc1'
const WINFIX = 'f1214b7c4ef48b587cec47705c581ae7b51c4c03'

const COMMON = `
Context: Forerunner (repository ${REPO}) is a desktop app: a persistent AI project manager that plans work, delegates tasks to specialist agents and has a critic review them; React UI in apps/ui, local daemon in packages/runtime. Step 5 of the owner-approved plan is the area "sk-carried-rest": every item the earlier areas left. The helpers-visible area is merged: the work branch claude/nifty-knuth-f9udt0 is at ${BASE} (merge 350e3949 of fix/helpers-visible 2211d970, plus a status commit). A small Windows test fix ${WINFIX} (fix/win-gitconfig-paths: packages/runtime/test/helpers-copy.test.ts, new testenv/src/git-config.ts, new testenv/test/git-config.test.ts, docs/maintainers/testing.md) merges onto it before step 5 starts. Plan against ${BASE} (code at ${BASE} equals 2211d970 outside docs/status, CHANGELOG.md and docs/requirements.md).

Sources (read what your task needs, whole):
- The current plan: /tmp/frbench/step5-bundle-plan-v7.json (15 bundles plus C01, 3 trains; earlier versions v3 to v6 beside it; it answers earlier critics under critic_problems_resolved; each bundle has files, test_files, conditional_files, sweep_hit_files, read_only_files, sweeps and layer_check). Its recheck: /tmp/frbench/runW8-step5-plan-v7-result.json (key result.recheck).
- The item list /tmp/frbench/step5-items-v2.json and the maps /tmp/frbench/step5-map-v2-{0..3}.json.
- The run's whole record: /tmp/frbench/runW8-step5-plan-v2-result.json (keys inv, maps, plan, critics, plan3, recheck). The recheck's 5 problems are binding.
- /tmp/frbench/phaseE.json (triage rows with area "sk-carried-rest"), /tmp/frbench/sk-carried-rest-fixnote.md (the binding rules: fix the whole rule on every path; a test counts only if it can fail; real-model findings count as fixed only after step F re-measures them; no part of a never-cut item becomes optional; and the Order), /tmp/frbench/helpers-visible-leftovers.md (SK-hv-*; NEW-1..5).
- The owner's words: /tmp/frbench/owner-decisions-2026-11-09.md (later sections overrule earlier ones). Owner defaults in force: step 5 is not narrowed unless the owner says so by Sun 13 Dec; platforms Linux and Windows only; HL-12 (Performance page Helpers row) not built unless the owner asks.
- AGENTS.md and docs/maintainers/validation.md at ${BASE} (definition of done; U-entries; CHANGELOG), .github/workflows/*.yml at ${BASE} (push triggers; workflow_dispatch).
- Never-cut means: money, security, privacy, writing to the person's own or another person's work, a false sentence the person reads, and a missing test of any of these.

Rules (binding):
- Read only. Someone may be merging in ${REPO}'s working tree: never modify it, never run git checkout, merge, reset, stash, worktree add or any command that writes to the repository or its working tree. Read code only through git objects: \`git -C ${REPO} grep -n -I -e <pattern> ${BASE} -- <paths>\`, \`git -C ${REPO} show ${BASE}:<path>\`, \`git -C ${REPO} ls-tree -r --name-only ${BASE}\`, \`git -C ${REPO} log --oneline <range>\`.
- No tests, no pnpm, no builds, no benches, no Docker: this is planning. Light commands only.
- Write only the /tmp/frbench file your task names. Never print or read secrets.
`

const LEAD = `
The session lead's decisions (binding; they settle the recheck's problems and the plan's open questions):
D1 (recheck problem 1): apply the never-cut definition to ALL 179 open items, uniformly. The triage marks are a floor, not a ceiling. Classify every open item against the definition and record, for each item whose class changes, a one-line reason with the code evidence. At least: W8j-lce-quotematch and W8j-lce-stopquote are money (a wrong CHF figure the person reads): never cut, into A01 (which owns event-audience.ts and the rounding rule for money lines). Decide W8j-rvquit-eventtext, W8j-pm5-staledialog (Escape answers the Inbox card with "You said no; nothing changed."), W8j-stf-doublestop ("Stopped by you" while the session still works) and W8j-fxpw-answersmarker (commits a request id into the person's repository: writing to the person's work, so never cut) by the definition. Every never-cut item is done before the never-cut stop line (the T2 merge). Where the fix note's Order put a never-cut item later because of a dependency, check the dependency in the code: if it is real, move the minimal prerequisite before the stop line with it (say which and why); if it is not, move the item. Correct every narrowing note (for example A12's "no money figure changes") so it is true. Recount never_cut_open and the hours.
D2 (recheck problem 2, open question 4): the two-person app fix and any leftover bisect leave A07. They become a conditional bundle in T3 among the majors (the fix note puts twopeople last among the majors), with the plan-card files listed (InboxPage.tsx, intake-card.ts, plan-tasks.ts, the fake daemon, and what the sweep finds). B01's bisect gets a hard cap; at the cap it writes its state and the search continues in that T3 bundle. The T2 walk reads 41/43 with B01's known marks and the cause written. Exception: if D1 classifies a two-person failing step as never cut (for example a false sentence on Bob's plan card), its fix must land before the stop line: then say so and place it there instead.
D3 (recheck problem 3): pause points inside a bundle: after the fixer's commit, after each review, after each fix-up round, and after each stage of a train merge's validation. At each, the branch is pushed to claude/nifty-knuth-f9udt0-backup/<bundle or train> and a short handoff is written. Rule: never start a stage whose expected usage would cross the 92% weekly line. Add a calendar projection: weekly usage resets on Sundays at about 05:00 UTC; usage rises about 1 to 1.4% per working hour, so one window gives about 65 to 90 hours of work before the 92% line; the current window ends at the 92% line, forecast for the evening of Tue 8 Dec 2026, and only a few hours of step-5 work fit before it; the next windows open Sun 13 Dec, Sun 20 Dec, Sun 27 Dec 2026 and so on. Project in which window and on about which date T1, T2 and T3 merge (a low and a high case), so the owner can weigh narrowing by 13 Dec. After step 5 come step F (final independent check, about USD 73.6 of real-model checks), step P (a real project run) and the hand-over: give their rough window too.
D4 (recheck problem 4): run every sweep in every bundle as git grep at ${BASE}, B01 and B02 included. Add each hit to the edit lists, or mark it read only with the reason. Re-run the overlap check (by path prefix, docs included, with the docs check's MODULE_DOCS rules in scripts) for every pair that runs at once, and restate the hours that change.
D5 (corrected 10:45 UTC 8 Dec by the session lead): before a train's merge into the work branch is final, the train head is pushed to claude/nifty-knuth-f9udt0-backup/<train> and ci.yml, desktop.yml and android.yml are started there by workflow_dispatch. AGENTS.md's definition of done says 'CI green on Windows and Linux (and Android for app changes)' and 'Every build runs on Windows and Linux, with an Android client': that repository rule stands (the owner's 'Linux and Windows only' is about the platforms the owner walks, not about dropping the Android CI rule). So a train that changes the app (apps/, packages/ the Android client builds from, services/state-api) is pushed to the main line only when the Windows and Linux test jobs AND the android.yml build are green; a train that changes no app code reads android.yml but is not held by it. On hand-started runs gitleaks scans every ref and is red from the backup branches: read the job list, not the run's conclusion. If CI is red after the main-line push, the fix is a new bundle on top with a failing test first; never re-run CI to get green, never force-push. Each train has a status commit (U-entries with 'Check in the app' steps, CHANGELOG [Unreleased] lines naming each U-NNN, docs/requirements.md rows), written by the train's merge agent, about 0.5 h each; T3's after B02 is done with docs/requirements.md. Android is therefore not an owner question.
D6: pipelining (fixer N+1 starting from N's head while N is reviewed) is NOT used: weekly usage, not wall time, is the binding limit, so it saves no calendar time and adds shared-file risk.
D7: the Windows halves (skillreadwait, lastseen, wincopy and any other): each fixer adds a test that runs in the windows-latest CI job wherever the behaviour can be reached there (for example wincopy with a file name such as CON.txt), and reads the Windows CI log of its train run. Only what needs the installed app goes to the owner's "Check in the app" steps and step F2 (the Windows desktop window CI).
D8: keep 15 bundles; do not merge rest bundles beyond a 10 h fix.
Still the owner's: narrowing (default: no, all items stay in) and HL-12 (default: not built; the eight other specialists keep helpers off). List only these two (and any new question only the owner can answer) under open_questions, each with its default.
`

const PLAN_SCHEMA = {
  type: 'object',
  properties: {
    file: { type: 'string' },
    bundles: { type: 'integer' }, merge_trains: { type: 'integer' },
    never_cut_open: { type: 'integer' },
    hours_estimate: { type: 'string' },
    calendar: { type: 'string', description: 'which weekly window and about which date T1, T2, T3, F, P and the hand-over land, low and high case' },
    problems_resolved: { type: 'array', items: { type: 'object', properties: { ref: { type: 'string' }, how: { type: 'string' } }, required: ['ref', 'how'] } },
    reclassified: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' }, now_never_cut: { type: 'boolean' }, reason: { type: 'string' }, bundle: { type: 'string' } }, required: ['id', 'now_never_cut', 'reason', 'bundle'] } },
    summary: { type: 'string', description: 'the order of bundles in one paragraph, for the owner, plain words' },
    open_questions: { type: 'array', items: { type: 'string' } },
  },
  required: ['file', 'bundles', 'merge_trains', 'never_cut_open', 'hours_estimate', 'calendar', 'problems_resolved', 'reclassified', 'summary', 'open_questions'],
}
const CRITIC_SCHEMA = {
  type: 'object',
  properties: {
    verdict: { type: 'string', enum: ['pass', 'needs-changes'] },
    problems: { type: 'array', items: { type: 'object', properties: { what: { type: 'string' }, evidence: { type: 'string' }, fix: { type: 'string' }, never_cut: { type: 'boolean' } }, required: ['what', 'evidence', 'fix', 'never_cut'] } },
    checked: { type: 'array', items: { type: 'string' } },
    estimate_view: { type: 'string' },
  },
  required: ['verdict', 'problems', 'checked', 'estimate_view'],
}


const SWEEP_SCHEMA = {
  type: 'object',
  properties: {
    bundles: { type: 'array', items: { type: 'string' } },
    items_checked: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' }, bundle: { type: 'string' }, layers: { type: 'array', items: { type: 'string' } }, patterns_run: { type: 'integer' }, hits: { type: 'integer' } }, required: ['id', 'bundle', 'layers', 'patterns_run', 'hits'] } },
    findings: { type: 'array', items: { type: 'object', properties: {
      item: { type: 'string' }, bundle: { type: 'string' }, file: { type: 'string' },
      layer: { type: 'string', description: 'daemon/server, UI, desktop shell, services, docs, unit test, integration/e2e/live test, test config, CI workflow, script' },
      evidence: { type: 'string', description: 'file:line at base and what it says or does that the rule covers' },
      in_plan: { type: 'string', description: "'unplaced', or 'placed-elsewhere:<bundle>:<list>' when the file is in another bundle only, so the rule would be split" },
      proposed: { type: 'string', enum: ['edit', 'test', 'conditional', 'read-only'] },
      reason: { type: 'string' },
    }, required: ['item', 'bundle', 'file', 'layer', 'evidence', 'in_plan', 'proposed', 'reason'] } },
    notes: { type: 'string' },
  },
  required: ['bundles', 'items_checked', 'findings', 'notes'],
}

phase('Sweep')
const PAIRS = [['A01', 'A02'], ['A03', 'A04'], ['A05', 'A06'], ['A07', 'A08']]
const sweeps = (await parallel(PAIRS.map((pair, i) => () => agent(`${COMMON}
Task: an independent, exhaustive layer sweep of the never-cut items in bundles ${pair.join(' and ')} of /tmp/frbench/step5-bundle-plan-v7.json (each bundle's never_cut_items and items). You did not write the plan. Three rechecks in a row found never-cut call sites the plan had not placed, each time at a layer the plan's own sweep skipped (UI call sites, test configs that load a shared global setup, tests that pin a money string). Your job is to find every remaining one in these two bundles, so the next recheck finds none.
For EACH never-cut item: read its rule and the code at ${BASE}; derive from the code (not from the plan's pattern list) every place the rule reaches, at every layer: daemon and server code (packages/*, services/*), UI (apps/ui, apps/approvals-web, the mobile screens), the desktop shell (apps/desktop/src-tauri), docs (docs/user-guide.md, docs/maintainers/*, ADRs the rule amends), unit tests, integration, e2e, live and app tests, test configs (every vitest config, global setups, fake daemons, fixtures), CI workflows (.github/workflows) and scripts. Search by the message text, by the function and constant names, by the call pattern, and by the data the rule protects (follow callers and callees one level). Then check each hit against ALL bundles' files, test_files, conditional_files, sweep_hit_files and read_only_files (use python on the JSON). Report a finding only when the file is unplaced anywhere, or placed only in another bundle so the rule would be split. A file placed read only with a reason that is still true is not a finding. Include the v7 recheck's problems for these bundles if they fall here (they are known; confirm them and look for their siblings).
Be concrete: file:line evidence at ${BASE}. Do not report style or non-never-cut matters. Return every finding, and for each item the layers you checked and the count of patterns and hits.`, { label: `sweep:${pair.join('+')}`, phase: 'Sweep', schema: SWEEP_SCHEMA })))).filter(Boolean)
const allFindings = sweeps.flatMap(s => s.findings)
log(`sweep: ${sweeps.length}/4 sweepers returned, ${allFindings.length} findings`)
if (sweeps.length < 4) log(`WARNING: only ${sweeps.length} of 4 sweepers returned; the missing pairs are not swept`)

phase('Revise')
const problems = 'the 6 problems of the v7 recheck in /tmp/frbench/runW8-step5-plan-v7-result.json (key result.recheck.problems), all binding (four are never-cut placements: NEW-8 test configs and app test-tmp tests in A04 with a package-cwd failing-first case; the A01 money test layer, session-review-inbox, chat-depth-words and held-words tests; A07 elsewhere-chat.test.ts; A08 SkillsGroup.tsx and extensions.test.tsx; plus the narrowing high-case P date and the A08 stage figure)'
const reviseTask = (from, to, extra) => `${COMMON}
${LEAD}
Task: write the next step-5 bundle plan to ${to}, starting from ${from}. Fix every one of these: ${problems}.${extra}
Verify each finding at ${BASE} before placing it; reject a false positive only with a written reason (record rejected findings in the file). Keep every never-cut rule whole in one bundle before the T2 stop line. If a bundle's fix would exceed D8's 10 h, move a whole other item (never part of a rule) to another bundle before the stop line, and say which and why. Update each touched bundle's layer_check (patterns, hits, placed, unplaced must be honest). Restate hours, D8, the overlap and docs checks for every pair that runs at once, and the calendar and narrowing dates if they move (all dates must follow from the plan's own numbers). Keep everything earlier critics accepted; keep the file's structure; record what changed in critic_problems_resolved.
Return the summary.`
const findingsText = JSON.stringify(allFindings)
const v8 = await agent(reviseTask('/tmp/frbench/step5-bundle-plan-v7.json', '/tmp/frbench/step5-bundle-plan-v8.json', `
Also place the findings of four independent layer sweeps of the never-cut items (A01-A08), given here as JSON: ${findingsText}`), { label: 'revise:v8', phase: 'Revise', schema: PLAN_SCHEMA })
if (!v8) return { error: 'revise v8 failed', sweeps }
log(`v8: ${v8.bundles} bundles, ${v8.never_cut_open} never-cut open`)

phase('Recheck')
const recheckTask = (file) => `${COMMON}
${LEAD}
Task: check, independently and skeptically, the step-5 bundle plan in ${file}. You did not write it. Lens: both (never-cut and order; files, collisions, CI and calendar). Check that each of these earlier problems is really fixed: ${problems}; and that the layer-sweep findings recorded in the plan are placed or rejected with a true reason. Then run your own layer check: pick at least 14 never-cut items across A01 to A08, different from the ones the v7 recheck sampled where you can (the v7 recheck in /tmp/frbench/runW8-step5-plan-v7-result.json lists them under checked), and with your own git grep at ${BASE} look for call sites in UI, desktop shell, docs, tests, test configs, CI and scripts that the rule covers but no bundle lists.
Default to needs-changes when a never-cut item (by the definition) is uncovered, split from its rule, or after the stop line; when two bundles that run at once share a file; when a lead decision is not applied; or when a narrowing note, hour figure or calendar date does not follow from the plan's own numbers. Spot-check file lists with git grep at ${BASE} (at least 8 bundles, A08, B01 and B02 included). Mark a problem never_cut only if it is about a never-cut item. Return pass only if you would start step 5 on this plan.`
const recheck = await agent(recheckTask('/tmp/frbench/step5-bundle-plan-v8.json'), { label: 'recheck:v8', phase: 'Recheck', schema: CRITIC_SCHEMA })
const ncProblems = recheck ? recheck.problems.filter(p => p.never_cut) : []
if (!recheck || recheck.verdict === 'pass' || ncProblems.length === 0) {
  return { sweeps, v8, recheck, final: '/tmp/frbench/step5-bundle-plan-v8.json', verdict: recheck ? recheck.verdict : 'recheck-missing', rounds: 1 }
}
log(`recheck v8: ${ncProblems.length} never-cut problems; one more round`)
const v9 = await agent(reviseTask('/tmp/frbench/step5-bundle-plan-v8.json', '/tmp/frbench/step5-bundle-plan-v9.json', `
The v8 recheck then found these problems, all binding (fix them all, never-cut first): ${JSON.stringify(recheck.problems)}`), { label: 'revise:v9', phase: 'Revise', schema: PLAN_SCHEMA })
if (!v9) return { error: 'revise v9 failed', sweeps, v8, recheck }
const recheck2 = await agent(recheckTask('/tmp/frbench/step5-bundle-plan-v9.json') + `
Also confirm each of the v8 recheck's problems is fixed: ${JSON.stringify(recheck.problems)}`, { label: 'recheck:v9', phase: 'Recheck', schema: CRITIC_SCHEMA })
return { sweeps, v8, recheck, v9, recheck2, final: '/tmp/frbench/step5-bundle-plan-v9.json', verdict: recheck2 ? recheck2.verdict : 'recheck-missing', rounds: 2 }
