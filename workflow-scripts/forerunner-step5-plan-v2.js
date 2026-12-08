export const meta = {
  name: 'step5-bundle-plan-v2',
  description: 'Read-only: rebuild the step-5 (sk-carried-rest) bundle plan on the helpers-visible head: full item list, git-grep file map, whole-rule bundles, two independent critics, one revision if needed.',
  phases: [
    { title: 'Inventory', detail: 'all 156 triage items + helpers-visible leftovers; already-fixed only with evidence' },
    { title: 'Map', detail: 'four mappers: files by git grep at 2211d970, sweeps, hotspots, size' },
    { title: 'Plan', detail: 'whole-rule bundles, order, lanes, merge trains, walk-throughs, estimates' },
    { title: 'Critic', detail: 'two independent critics: coverage/order/owner rules; collisions/file lists/estimates' },
    { title: 'Revise', detail: 'only if a critic says needs-changes' },
    { title: 'Recheck', detail: 'only after Revise' },
  ],
}

const REPO = '/home/user/Forerunner'
const HEAD = '2211d9704b4048b9deae662d09f7b12056a454a7'
const N_MAP = 4

const COMMON = `
Context: Forerunner (repository ${REPO}) is a desktop app: a persistent AI project manager that plans work, delegates tasks to specialist agents and has a critic review them; React UI in apps/ui, local daemon in packages/runtime. Step 5 of the owner-approved plan is the area "sk-carried-rest": the last skills area, carrying every item the earlier areas left. It starts after the helpers-visible area merges; that merge is running now and its tree equals fix/helpers-visible at ${HEAD}. Plan against ${HEAD}.

Sources (read what your task needs, whole):
- /tmp/frbench/phaseE.json: "triage" entries with area == "sk-carried-rest" are the authoritative 156 items (key "n" is the id, "item" the text; 30 are marked never cut). "shared_files_sk" says who owns shared files.
- /tmp/frbench/sk-carried-rest-fixnote.md: the area's fix note: where the items come from, the session lead's binding rules (fix the whole rule on every path; a test counts only if it can fail; real-model findings count as fixed only after step F re-measures them; no part of a never-cut item becomes optional), the order rules (money first, etc.) and the walk-throughs it requires.
- /tmp/frbench/step5-bundle-plan.json: the first plan (mapped: 149 items with files from item text; plan: 37 bundles, two lanes; critic: needs-changes with 11 problems). The critic's 11 problems are binding requirements for the new plan.
- /tmp/frbench/helpers-visible-leftovers.md: 25 leftovers from helpers-visible's fix-up rounds and checks (must-fix ones say so). They join step 5 as items SK-hv-<number>.
- /tmp/frbench/runW8-SK-merge-helpers-core.json problems_left; /tmp/frbench/runW8-SK-{fix,review,fixup,fixup2,check2,fixup3,check3}-helpers-visible.json not_done / non_blocking (already folded into the leftovers file; use them for evidence).
- The owner's words: /tmp/frbench/owner-decisions-2026-11-09.md (later sections overrule earlier ones). Owner defaults now in force: step 5 is not narrowed (all items stay in) unless the owner says otherwise by Sun 13 Dec; platforms are Linux and Windows only; the HL-12 Performance page Helpers row is NOT in step 5 unless the owner asks (list it as an optional bundle, unscheduled).
- Never-cut means: money, security, privacy, writing to the person's own or another person's work, a false sentence the person reads, and a missing test of any of these.

Rules (binding):
- Read only. A merge agent is working in ${REPO}'s working tree right now: never modify it, never run git checkout, merge, reset, stash, worktree add or any command that writes to the repository or its working tree. Read code only through git objects: \`git -C ${REPO} grep -n -I -e <pattern> ${HEAD} -- <paths>\`, \`git -C ${REPO} show ${HEAD}:<path>\`, \`git -C ${REPO} ls-tree -r --name-only ${HEAD}\`, \`git -C ${REPO} log --oneline <range>\`.
- No tests, no pnpm, no builds, no benches, no Docker: this is planning. Light commands only.
- Write only the /tmp/frbench file your task names. Never print or read secrets.
`

const INV_SCHEMA = {
  type: 'object',
  properties: {
    file: { type: 'string' },
    total: { type: 'integer' }, never_cut: { type: 'integer' }, already_fixed: { type: 'integer' },
    sources: { type: 'array', items: { type: 'string' } },
    notes: { type: 'string' },
  },
  required: ['file', 'total', 'never_cut', 'already_fixed', 'sources'],
}
const MAP_SCHEMA = {
  type: 'object',
  properties: {
    file: { type: 'string' }, mapped: { type: 'integer' },
    hotspots: { type: 'array', items: { type: 'object', properties: { path: { type: 'string' }, items: { type: 'integer' } }, required: ['path', 'items'] } },
    problems: { type: 'array', items: { type: 'string' } },
  },
  required: ['file', 'mapped', 'hotspots', 'problems'],
}
const PLAN_SCHEMA = {
  type: 'object',
  properties: {
    file: { type: 'string' },
    bundles: { type: 'integer' }, merge_trains: { type: 'integer' },
    hours_estimate: { type: 'string' },
    critic_problems_resolved: { type: 'array', items: { type: 'object', properties: { n: { type: 'integer' }, how: { type: 'string' } }, required: ['n', 'how'] } },
    summary: { type: 'string', description: 'the order of bundles in one paragraph, for the owner' },
    open_questions: { type: 'array', items: { type: 'string' } },
  },
  required: ['file', 'bundles', 'merge_trains', 'hours_estimate', 'critic_problems_resolved', 'summary'],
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

phase('Inventory')
const inv = await agent(`${COMMON}
Task: build the complete step-5 item list and write it to /tmp/frbench/step5-items-v2.json as a JSON array, one object per item: {id, text, origin (which report or file), never_cut (bool), severity (as the item says: never cut / major / minor / words / test / tooling), status ("open" or "already_fixed"), evidence (for already_fixed: the commit on ${HEAD}'s history and the test that proves it; else null)}.
Include: (1) all 156 triage items with area "sk-carried-rest" in /tmp/frbench/phaseE.json (id = "n"); (2) every item in /tmp/frbench/helpers-visible-leftovers.md as SK-hv-<its number> (never_cut true where it says must-fix, money, security or a false sentence); (3) any helpers-core merge problems_left still open on ${HEAD} (check each against the code; most were taken by helpers-visible).
Mark already_fixed only with evidence from ${HEAD} (the stop fix, live-early, helpers-core and helpers-visible changed code since the triage: check items whose files they touched with git log and git grep). When in doubt, open.
Return the counts.`, { label: 'inventory', phase: 'Inventory', schema: INV_SCHEMA })
if (!inv) return { error: 'inventory failed' }
log(`inventory: ${inv.total} items, ${inv.never_cut} never cut, ${inv.already_fixed} already fixed`)

phase('Map')
const maps = await parallel(Array.from({ length: N_MAP }, (_, k) => () => agent(`${COMMON}
Task: map the open items of /tmp/frbench/step5-items-v2.json whose 0-based array index i has i % ${N_MAP} == ${k} (skip already_fixed ones; list them in your output as skipped). For each item find, by git grep at ${HEAD} (not from the item's text alone), the files that implement the whole rule it is about on every path the fix note's rule 1 names: the runtime, every reader (session log, task drawer, Session page, Performance page, phone, approvals-web, the fake daemon apps/ui/test/fake-daemon.ts, packages/*/src/**/api-types.ts), both drivers (API key and subscription), and the tests that must change or be added (apps/ui/test/real-daemon-<topic>.test.ts per topic; never real-daemon.test.ts). Give the grep you ran for each file. Also the item's rule key (a short name for the rule, so items about the same rule can be bundled), its size (S, M, L), the walk-through it needs if any, and the shared hotspot files it touches (fake-daemon.ts, api-types.ts, real-daemon-harness.ts, docs/maintainers/*.md, docs/user-guide.md, evals/registry/critic/critic.md, injection suite files).
Write /tmp/frbench/step5-map-v2-${k}.json: an array of {id, rule, files[], greps[], test_files[], sweeps[], hotspots[], size, walk, never_cut, notes}. Return the summary.`, { label: `map:${k}`, phase: 'Map', schema: MAP_SCHEMA })))
const mapsOk = maps.filter(Boolean)
log(`map: ${mapsOk.length}/${N_MAP} mappers returned, ${mapsOk.reduce((s, m) => s + m.mapped, 0)} items mapped`)
if (mapsOk.length < N_MAP) log('a mapper failed: the planner must map its share itself (it is told which files exist)')

const planPrompt = (extra) => `${COMMON}
Task: write the revised step-5 bundle plan to ${extra.file}.
Inputs: /tmp/frbench/step5-items-v2.json, the maps /tmp/frbench/step5-map-v2-{0..${N_MAP - 1}}.json (if one is missing, map those items yourself the same way), the first plan and its critic in /tmp/frbench/step5-bundle-plan.json, and the fix note. ${extra.more || ''}
Requirements:
- Every open item is in exactly one bundle; every already_fixed item is listed with its evidence. Count them and show the counts match the inventory.
- Bundles are whole rules: every item about one rule (same rule key, or one sentence or fact shown on several surfaces) is in one bundle, so one fixer fixes it on every path. Resolve each of the first critic's 11 problems explicitly (critic_problems_resolved, by number), including: the 7 items it said were missing; one kept-work-gone bundle (keptgone, warningwrites, sweepreaders, unnamedgone, storedresult, fakegone, theretests); the GitHub-host collision (J1 with H1); file lists from git grep including the fix note's sweeps; the interrupted-session sentence in one bundle (F1 with E3); plannedblind's files; money first with the rounding rule (B1) first among money; the two-person walk (L5c) first because other walks depend on it; the base is after the helpers merges (${HEAD}); fake-daemon.ts and api-types.ts windows with one owner at a time (H2 after L0, D1 after A2, or merged); D1 with D2 and E1 with E2 where they are one rule.
- Size: aim for about 10 to 14 bundles plus 2 or 3 merge trains (the first critic's view), not 37 small ones; a bundle a fixer cannot finish with full validation in one run (about 6 to 10 hours) is split by surface, never by rule.
- Concurrency: at most two bundles run at once (one machine, 16 GB, one heavy command at a time), and two bundles that run at once share no file at all (check the full git-grep lists, hotspots included). Give each bundle: id, name, rule(s), items, files, test files, sweeps, never_cut count, walk-throughs, depends_on, lane, merge train, hours estimate with the basis.
- Order: never-cut items before others inside each lane; money first; then security and writing; then false sentences; then major; then words, tests and tooling. The owner may still narrow step 5 by 13 Dec: mark which bundles hold no never-cut item (candidates to drop if narrowed) without dropping them.
- The HL-12 Performance row: one optional bundle, unscheduled, owner's call.
- Also write the merge trains (which bundles merge together, what each train's merge validates: the full suites, the two-person walk, the helpers walk on a Docker engine, the Windows CI read) and the total estimate in hours (fix + review + fix-up + merge), with what drives it.
Return the summary.`

phase('Plan')
const plan = await agent(planPrompt({ file: '/tmp/frbench/step5-bundle-plan-v2.json' }), { label: 'plan', phase: 'Plan', schema: PLAN_SCHEMA })
if (!plan) return { inv, maps: mapsOk, error: 'plan failed' }
log(`plan: ${plan.bundles} bundles, ${plan.merge_trains} merge trains, ${plan.hours_estimate}`)

const criticPrompt = (file, lens) => `${COMMON}
Task: check, independently and skeptically, the step-5 bundle plan in ${file}. You did not write it. Lens: ${lens}
Default to needs-changes when a never-cut item is uncovered, split from its rule, or ordered after non-never-cut work in its lane; when two bundles that run at once share a file; or when one of the first critic's 11 problems (in /tmp/frbench/step5-bundle-plan.json, critic) is not really resolved. Spot-check file lists yourself with git grep at ${HEAD} (at least 8 bundles). Return pass only if you would start step 5 on this plan.`

phase('Critic')
const critics = await parallel([
  () => agent(criticPrompt('/tmp/frbench/step5-bundle-plan-v2.json', 'coverage and order: every item of /tmp/frbench/step5-items-v2.json is in exactly one bundle or already_fixed with real evidence (check 10 already_fixed claims against the code); never-cut items whole and first; whole rules not split; walk-throughs and the two-person walk first; the owner\'s defaults and the fix note\'s rules followed.'), { label: 'critic:coverage', phase: 'Critic', schema: CRITIC_SCHEMA }),
  () => agent(criticPrompt('/tmp/frbench/step5-bundle-plan-v2.json', 'collisions and realism: concurrent bundles share no file (hotspots included); file lists match git grep (sweeps included: readers, fake daemon, api-types, phone, approvals-web); merge trains validate what they must; hours estimates are believable against the earlier SK areas (each took about 6 to 12 hours of fix, review and fix-ups: see /tmp/frbench/status-notes.md).'), { label: 'critic:collisions', phase: 'Critic', schema: CRITIC_SCHEMA }),
])
const crit = critics.filter(Boolean)
const needs = crit.filter((c) => c.verdict === 'needs-changes')
log(`critics: ${crit.map((c) => c.verdict).join(', ')}; ${needs.reduce((s, c) => s + c.problems.length, 0)} problems`)
if (needs.length === 0 && crit.length === 2) return { inv, maps: mapsOk, plan, critics: crit, final: '/tmp/frbench/step5-bundle-plan-v2.json', verdict: 'pass' }

phase('Revise')
const problems = crit.flatMap((c) => c.problems)
const plan3 = await agent(planPrompt({ file: '/tmp/frbench/step5-bundle-plan-v3.json', more: `Start from /tmp/frbench/step5-bundle-plan-v2.json and fix every one of these critic problems (or show with evidence that it is wrong): ${JSON.stringify(problems)}` }), { label: 'revise', phase: 'Revise', schema: PLAN_SCHEMA })
if (!plan3) return { inv, maps: mapsOk, plan, critics: crit, error: 'revise failed' }

phase('Recheck')
const recheck = await agent(criticPrompt('/tmp/frbench/step5-bundle-plan-v3.json', `both lenses (coverage and order; collisions and realism), and whether each of these earlier problems is now fixed: ${JSON.stringify(problems)}`), { label: 'recheck', phase: 'Recheck', schema: CRITIC_SCHEMA })
return { inv, maps: mapsOk, plan, critics: crit, plan3, recheck, final: '/tmp/frbench/step5-bundle-plan-v3.json', verdict: recheck ? recheck.verdict : 'recheck-missing' }
