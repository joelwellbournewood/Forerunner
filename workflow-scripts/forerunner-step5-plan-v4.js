export const meta = {
  name: 'step5-bundle-plan-v4',
  description: 'Read-only: apply the lead decisions to the step-5 bundle plan v3 (never-cut definition applied to every item, twopeople out of A07, in-bundle usage pauses and calendar, full sweeps, train CI refs and status commits), then two independent critics, one more revision and a recheck if needed.',
  phases: [
    { title: 'Revise', detail: 'v4 from v3 with the lead decisions and the recheck problems' },
    { title: 'Critic', detail: 'two independent critics: never-cut and order; files, collisions, CI and calendar' },
    { title: 'Revise again', detail: 'only if a critic says needs-changes' },
    { title: 'Recheck', detail: 'only after Revise again' },
  ],
}

const REPO = '/home/user/Forerunner'
const BASE = 'baf7376939779c1e2177f532dfc860b6435aedc1'
const WINFIX = 'f1214b7c4ef48b587cec47705c581ae7b51c4c03'

const COMMON = `
Context: Forerunner (repository ${REPO}) is a desktop app: a persistent AI project manager that plans work, delegates tasks to specialist agents and has a critic review them; React UI in apps/ui, local daemon in packages/runtime. Step 5 of the owner-approved plan is the area "sk-carried-rest": every item the earlier areas left. The helpers-visible area is merged: the work branch claude/nifty-knuth-f9udt0 is at ${BASE} (merge 350e3949 of fix/helpers-visible 2211d970, plus a status commit). A small Windows test fix ${WINFIX} (fix/win-gitconfig-paths: packages/runtime/test/helpers-copy.test.ts, new testenv/src/git-config.ts, new testenv/test/git-config.test.ts, docs/maintainers/testing.md) merges onto it before step 5 starts. Plan against ${BASE} (code at ${BASE} equals 2211d970 outside docs/status, CHANGELOG.md and docs/requirements.md).

Sources (read what your task needs, whole):
- The current plan: /tmp/frbench/step5-bundle-plan-v3.json (15 bundles, 3 trains; it answers earlier critics under critic_problems_resolved).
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
D5 (recheck problem 5): before a train's merge into the work branch is final, the train head is pushed to claude/nifty-knuth-f9udt0-backup/<train> and ci.yml and desktop.yml are started there by workflow_dispatch (android.yml too, as a read only: the owner's platforms stay Linux and Windows). The merge into claude/nifty-knuth-f9udt0 is pushed only when every Windows and Linux test job is green (on hand-started runs gitleaks scans every ref and is red from the backup branches: read the job list, not the run's conclusion). If CI is red after the main-line push, the fix is a new bundle on top with a failing test first; never re-run CI to get green, never force-push. Each train has a status commit (U-entries with "Check in the app" steps, CHANGELOG [Unreleased] lines naming each U-NNN, docs/requirements.md rows), written by the train's merge agent, about 0.5 h each; T3's after B02 is done with docs/requirements.md.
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

const revisePrompt = (from, file, problems) => `${COMMON}
${LEAD}
Task: write the next step-5 bundle plan to ${file}, starting from ${from}. Apply every lead decision D1 to D8, and fix every one of these problems (or show with code evidence that it is wrong): ${JSON.stringify(problems)}.
Keep everything that earlier critics accepted (coverage: every open item in exactly one bundle, already_fixed items with evidence, the 2 items outside step 5; whole rules; never-cut items first; at most two bundles at once with no shared file; money first with the rounding rule first). Count the items again and show the counts match. Keep the file's existing structure and add: a top-level "lead_decisions" object (D1 to D8, how each is applied), "reclassified" (every item whose never-cut class changed, with the reason), "pause_points", "calendar" and per-train "ci_ref" and "status_commit".
Return the summary.`

const criticPrompt = (file, lens, earlier) => `${COMMON}
${LEAD}
Task: check, independently and skeptically, the step-5 bundle plan in ${file}. You did not write it. Lens: ${lens}
Also check that each of these earlier problems is really fixed: ${JSON.stringify(earlier)}.
Default to needs-changes when a never-cut item (by the definition, not only by the triage mark) is uncovered, split from its rule, or ordered after the never-cut stop line; when two bundles that run at once share a file; when a lead decision is not applied; or when a narrowing note, hour figure or calendar date does not follow from the plan's own numbers. Spot-check file lists yourself with git grep at ${BASE} (at least 8 bundles, B01 and B02 included). Return pass only if you would start step 5 on this plan.`

phase('Revise')
const r0 = JSON.parse('{}')
const v4 = await agent(revisePrompt('/tmp/frbench/step5-bundle-plan-v3.json', '/tmp/frbench/step5-bundle-plan-v4.json', 'the recheck problems in /tmp/frbench/runW8-step5-plan-v2-result.json (key recheck.problems, all 5)'), { label: 'revise:v4', phase: 'Revise', schema: PLAN_SCHEMA })
if (!v4) return { error: 'revise v4 failed' }
log(`v4: ${v4.bundles} bundles, ${v4.never_cut_open} never-cut open, ${v4.hours_estimate.slice(0, 120)}`)

phase('Critic')
const earlier = 'the 5 recheck problems in /tmp/frbench/runW8-step5-plan-v2-result.json (recheck.problems)'
const critics = (await parallel([
  () => agent(criticPrompt('/tmp/frbench/step5-bundle-plan-v4.json', 'never-cut and order: classify every one of the 179 open items yourself against the definition (read each item text; check the doubtful ones in the code) and compare with the plan; every never-cut item before the stop line, whole with its rule; the fix note\'s Order and binding rules; D2\'s two-person placement; narrowing notes true; the owner\'s questions limited to the owner\'s.', earlier), { label: 'critic:never-cut', phase: 'Critic', schema: CRITIC_SCHEMA }),
  () => agent(criticPrompt('/tmp/frbench/step5-bundle-plan-v4.json', 'files, collisions, CI and calendar: run the sweeps yourself for at least 8 bundles (B01 and B02 included) and compare with the edit lists; concurrent pairs share no file, docs included; each train\'s ci_ref, workflow_dispatch and status commit are workable with the workflows\' real triggers at ' + BASE + '; pause points and the 92% rule are concrete; the hours and the calendar projection follow from the plan\'s numbers and the stated usage rate.', earlier), { label: 'critic:files-ci-calendar', phase: 'Critic', schema: CRITIC_SCHEMA }),
])).filter(Boolean)
const needs = critics.filter((c) => c.verdict === 'needs-changes')
log(`critics: ${critics.map((c) => c.verdict).join(', ')}; ${needs.reduce((s, c) => s + c.problems.length, 0)} problems`)
if (needs.length === 0 && critics.length === 2) return { v4, critics, final: '/tmp/frbench/step5-bundle-plan-v4.json', verdict: 'pass' }

phase('Revise again')
const problems = critics.flatMap((c) => c.problems)
const v5 = await agent(revisePrompt('/tmp/frbench/step5-bundle-plan-v4.json', '/tmp/frbench/step5-bundle-plan-v5.json', problems), { label: 'revise:v5', phase: 'Revise again', schema: PLAN_SCHEMA })
if (!v5) return { v4, critics, error: 'revise v5 failed' }

phase('Recheck')
const recheck = await agent(criticPrompt('/tmp/frbench/step5-bundle-plan-v5.json', 'both lenses: never-cut and order; files, collisions, CI and calendar.', problems), { label: 'recheck:v5', phase: 'Recheck', schema: CRITIC_SCHEMA })
return { v4, critics, v5, recheck, final: '/tmp/frbench/step5-bundle-plan-v5.json', verdict: recheck ? recheck.verdict : 'recheck-missing' }
