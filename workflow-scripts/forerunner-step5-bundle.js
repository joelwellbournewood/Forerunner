export const meta = {
  name: 'forerunner-step5-bundle',
  description: 'Step 5 (sk-carried-rest) one bundle from plan v9: fix in two parts with failing tests first, independent review, fix-up rounds until an independent check passes; pause-point backups (no merge)',
  phases: [
    { title: 'Fix', detail: 'part (a) then part (b) of the split line, each in its own worktree, each a pause point' },
    { title: 'Review', detail: 'an independent reviewer traces every site and walks the money cases' },
    { title: 'Fixup', detail: 'blocking findings fixed, then an independent recheck; at most two rounds' },
  ],
}

// args: { bundle: 'A01', startedAt: '2026-12-09 12:50 UTC', portBase: 49900, uiBase: 3500, maxRounds: 2,
//         existing: { fixA, fixB, review, rounds: [{fixup, recheck}] } (saved reports after a restart) }
const A = args || {}
const B = A.bundle || 'A01'
const b = B.toLowerCase()
const TRAIN = A.train || 'fix/sk-carried-rest-t1'
const BR = `fix/sk-carried-rest-${b}`
const BACKUP = `claude/nifty-knuth-f9udt0-backup/${b}`
const REPO = '/home/user/Forerunner'
const MAIN = 'claude/nifty-knuth-f9udt0'
const PLAN = '/tmp/frbench/step5-bundle-plan-v9.json'
const P = A.portBase || 49900
const U = A.uiBase || 3500
const MAXR = A.maxRounds || 2
const EX = A.existing || {}
const TRAILER = `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01RnhAjh3NRzs8pWu1az7fYz`

const BUNDLE_CMD = `python3 -c "import json;p=json.load(open('${PLAN}'));b=[x for x in p['bundles'] if x['id']=='${B}'][0];print(json.dumps(b,indent=1))"`

const COMMON = `
Context: Forerunner (main checkout ${REPO}, work branch ${MAIN}) is a desktop app: a persistent AI project manager that plans work, delegates tasks to specialist agents and has a critic review them; React UI in apps/ui, local daemon in packages/runtime, phone screens in apps/ui/src/mobile, the approvals web app in apps/approvals-web, the state API in services/state-api. The owner says it "does not work for a person and is not intuitive"; this is step 5 of the owner-approved plan (docs/status/handoff/NEXT-SESSION.md, newest "Status at 2026-12-08" section): "sk-carried-rest", every item the earlier areas left, in 15 bundles and three merge trains. You work on bundle ${B} of train ${TRAIN}.

Your bundle, whole (read every field: items, rules, files, test_files, conditional_files, sweep_hit_files, read_only_files with reasons, sweeps with every pattern and hit, walk_throughs, windows_tests, live_checks_for_step_F, split_line_if_overrun, notes, layer_check, docs_check): \`${BUNDLE_CMD}\`. The plan's other fields (lead_decisions D1-D8, method, pause_points, concurrency_check) are in ${PLAN}. Line numbers in the plan are at baf73769; your base is ${TRAIN} (969124ea = baf73769 plus two Windows test fixes and status docs): re-find each one before you rely on it.

Read first, whole: /tmp/frbench/sk-carried-rest-fixnote.md (the binding fix rules for this area: fix the whole rule on every path; a test counts only if it can fail; show each test failing on the base first, through the boundary the person uses as well as the unit; real-model findings count as fixed only after step F re-measures them; no part of a never-cut item becomes optional). /tmp/frbench/owner-decisions-2026-11-09.md (the owner's words; later sections overrule earlier ones). Each item's origin: W8*-ids are in /tmp/frbench/phaseE.json triage (\`python3 -c "import json;print(json.dumps([t for t in json.load(open('/tmp/frbench/phaseE.json'))['triage'] if t.get('id')=='<id>'],indent=1))"\`; read the report and finding it names); SK-hv-* and NEW-* are in /tmp/frbench/helpers-visible-leftovers.md. Then AGENTS.md, docs/maintainers/validation.md (binding), docs/design/core-experience.md section 5 (the writing rules), and docs/decisions/0008-money.md with its amendments.

Never cut (D1): money, security, privacy, writing to the person's own or another person's work, a false sentence the person reads, and a missing test of any of these. Every never_cut item of your bundle is done in full, on every path, or the bundle is not done.

THE LESSON OF THE PLAN CHECKS (binding): four rechecks in a row found never-cut sites the plan had not listed, each by tracing data, not by matching names (an alternate check runner, a CI upload, a test config that loads a shared setup, a dialog that calls the same route). The plan's file lists are a floor, not the scope. For each rule you fix, derive its sites yourself from the code: follow the value from where it is computed or stored to every place a person reads it (desktop pages and dialogs, the phone screens, approvals-web, the state API's event text, the session log, chat answers and summaries, notifications and email, the fake daemon in apps/ui/test/fake-daemon.ts) and every place that writes it; follow callers and callees; check both drivers (API key and Claude subscription); check alternate runners and fallbacks. Fix every site you find, or record it with the reason it is unaffected. Report every site you found that the plan did not list (sites_beyond_plan).

Rules:
- Failing test first, at the boundary the person uses (a UI test that clicks and asserts what appears and what is sent, through the real daemon where a route is involved: apps/ui/test/real-daemon-<topic>.test.ts cases share apps/ui/test/real-daemon-harness.ts; never re-create real-daemon.test.ts) and the unit. See it fail on your base, fix, see it pass. Money tests use real prices, rates 0.70, 0.80 and 1.25, half-centimes and a long history, and never assert a figure the test's own scripted reply supplies. A new or changed route changes apps/ui/test/fake-daemon.ts in the same commit. Persisted state is tested across a restart.
- Never weaken, skip or delete a test to make it pass; never raise a timeout to hide a flake. An existing assertion that the rule changes is updated to the new truth and listed in tests_changed with the reason.
- Windows CI runs every test: no POSIX-only paths or shell strings (use the platform module), no reliance on how long real work takes.
- Update the maintainer doc of every module you change (docs/maintainers/*; the docs check needs it) and your part of docs/user-guide.md; an ADR amendment is dated and appended. Do not edit docs/status/UPDATE-LOG.md, CHANGELOG.md or docs/requirements.md: the session lead writes them at the train's status commit from your report (put suggested lines in it).
- Words the person reads follow section 5: one sentence read at a glance, CHF only, names not ids, no raw states, no markdown, a sentence promises only what the app does.
- Stand-ins only (--provider bench and the fixtures): never use FORERUNNER_ANTHROPIC_API_KEY, FORERUNNER_TEST_GITHUB_TOKEN, GH_TOKEN or GITHUB_TOKEN; what only the real model shows goes into check_in_the_app as precise step-F live checks.
- Machine: 4 CPUs, 16 GB, no swap. One heavy command at a time, each wrapped as \`flock /tmp/frbench/heavy.lock <command>\` (pnpm check, pnpm test, pnpm test:integration, pnpm test:e2e, pnpm test:injection, the UI suite, Playwright, tsc over a whole package, cargo). One bench at a time, on your own ports; stop it with scripts/bench/stop.mjs and delete its home when done. Never kill by name pattern (no pkill -f); stop only PIDs you started. Cargo uses CARGO_TARGET_DIR=/tmp/frbench/cargo-target. Keep the disk above 6 GB free.
- Playwright: \`cp /tmp/frbench/pw-local.config.template.ts apps/ui/playwright.local.config.ts && (cd apps/ui && npx playwright test --config playwright.local.config.ts)\`; never commit that file; never run playwright install.
- Commits: \`${b}: what changed (item ids)\` with a body saying why, the root cause and the tests that failed before. Every commit is signed (the repository's git config signs with ssh; check \`git cat-file -p HEAD | grep -c gpgsig\` is 1) and ends with these two lines:
${TRAILER}
- Work on your worktree's own local branch (never check out ${BR} itself). Commit at least every 20 minutes and after each passing suite, then \`git branch -f ${BR} HEAD\`, so a restart loses little.
- Pause point (D3): when your stage is done and committed, push your head to the bundle's backup ref, and nowhere else: \`flock /tmp/frbench/push.lock git push origin HEAD:refs/heads/${BACKUP}\` (retry a network error up to 4 times, waiting 2, 4, 8, 16 s; never force; if the push is rejected as not a fast-forward, stop and report it). Never push to any other branch; never create pull requests; never re-run CI.
- Never cd into another agent's worktree; never touch the main checkout ${REPO}'s working tree.
`

const FIX_SCHEMA = {
  type: 'object',
  properties: {
    bundle: { type: 'string' }, part: { type: 'string' },
    branch: { type: 'string' }, head_sha: { type: 'string' }, backup_pushed: { type: 'string', description: 'the sha pushed to the backup ref, or why not' },
    commits: { type: 'array', items: { type: 'object', properties: { sha: { type: 'string' }, subject: { type: 'string' } }, required: ['sha', 'subject'] } },
    fixed: { type: 'array', items: { type: 'object', properties: {
      item: { type: 'string' }, rule: { type: 'string' },
      sites: { type: 'array', items: { type: 'string' }, description: 'every file:line changed for this rule' },
      failing_test_before: { type: 'string', description: 'test file and name, how it failed on the base (the assertion message), and that it passes now' },
      how: { type: 'string' },
      check_in_the_app: { type: 'string' },
    }, required: ['item', 'rule', 'sites', 'failing_test_before', 'how', 'check_in_the_app'] } },
    sites_beyond_plan: { type: 'array', items: { type: 'object', properties: { file: { type: 'string' }, rule: { type: 'string' }, what: { type: 'string' }, done: { type: 'string', description: 'fixed, or unaffected because ...' } }, required: ['file', 'rule', 'what', 'done'] } },
    not_done: { type: 'array', items: { type: 'object', properties: { item: { type: 'string' }, what: { type: 'string' }, why: { type: 'string' }, never_cut: { type: 'boolean' } }, required: ['item', 'what', 'why', 'never_cut'] } },
    tests_changed: { type: 'array', items: { type: 'object', properties: { test: { type: 'string' }, why: { type: 'string' } }, required: ['test', 'why'] } },
    walks: { type: 'array', items: { type: 'object', properties: { walk: { type: 'string' }, result: { type: 'string' }, evidence: { type: 'string' } }, required: ['walk', 'result'] } },
    validation: { type: 'array', items: { type: 'object', properties: { command: { type: 'string' }, result: { type: 'string' } }, required: ['command', 'result'] } },
    status_lines: { type: 'array', items: { type: 'string' }, description: 'suggested UPDATE-LOG, CHANGELOG and requirements lines for the session lead' },
    live_checks_for_step_F: { type: 'array', items: { type: 'string' } },
    notes_for_next: { type: 'array', items: { type: 'string' }, description: 'for part (b), the reviewer and later bundles (A02, A03 ...)' },
  },
  required: ['bundle', 'part', 'branch', 'head_sha', 'backup_pushed', 'commits', 'fixed', 'sites_beyond_plan', 'not_done', 'validation'],
}

const REVIEW_SCHEMA = {
  type: 'object',
  properties: {
    verdict: { type: 'string', enum: ['pass', 'fix-needed'] },
    blocking: { type: 'array', items: { type: 'object', properties: {
      issue: { type: 'string' }, evidence: { type: 'string' }, where: { type: 'string' }, expected: { type: 'string' }, never_cut: { type: 'boolean' },
    }, required: ['issue', 'evidence', 'expected', 'never_cut'] } },
    sites_traced: { type: 'array', items: { type: 'object', properties: { rule: { type: 'string' }, sites: { type: 'integer' }, missed: { type: 'array', items: { type: 'string' } } }, required: ['rule', 'sites', 'missed'] } },
    red_first_checked: { type: 'array', items: { type: 'object', properties: { test: { type: 'string' }, fails_without_fix: { type: 'boolean' }, how: { type: 'string' } }, required: ['test', 'fails_without_fix', 'how'] } },
    weakened_guard_caught: { type: 'array', items: { type: 'object', properties: { guard: { type: 'string' }, caught_by: { type: 'string' } }, required: ['guard', 'caught_by'] } },
    walks: { type: 'array', items: { type: 'object', properties: { walk: { type: 'string' }, result: { type: 'string' } }, required: ['walk', 'result'] } },
    validation: { type: 'array', items: { type: 'object', properties: { command: { type: 'string' }, result: { type: 'string' } }, required: ['command', 'result'] } },
    non_blocking: { type: 'array', items: { type: 'string' } },
  },
  required: ['verdict', 'blocking', 'sites_traced', 'red_first_checked', 'validation'],
}

const SPLIT = `The bundle's split line (split_line_if_overrun) divides it into part (a) and part (b); each rule stays whole in one part.`

const fixAPrompt = () => `${COMMON}
You are the fixer of bundle ${B}, PART (A). ${SPLIT} Do part (a) completely; leave part (b) to the next fixer (it reads your report).
You run in a fresh git worktree (your current directory). Set it up: if a branch ${BR} already exists with commits not in ${TRAIN}, stop and report it; else \`git checkout --detach ${TRAIN} && git checkout -B ${BR}-a && git branch -f ${BR} HEAD\` (${BR} itself is never checked out in a worktree, so later stages can move it), \`git log --oneline -3\`, \`pnpm install --frozen-lockfile\`, copy the Playwright local config. Bench (when a walk needs it): name "${b}-fixa", daemon port ${P + 1}, UI port ${U + 1}, started from your worktree.
Work: for each part-(a) rule, trace its sites (the lesson above), write the failing cases at the person's boundary and the unit, see them fail on the base, fix every site, see them pass; then the siblings. Commit as you go. At the end of part (a): \`pnpm check\` under the lock (and the UI suite if you changed apps/), fix what is red, commit, \`git branch -f ${BR} HEAD\`, push the backup ref (pause point). Stop your bench.
Return the report (part "a").`

const fixBPrompt = (fixA) => `${COMMON}
You are the fixer of bundle ${B}, PART (B). ${SPLIT} Part (a) is done on ${BR}; its fixer's report (claims to check, not facts): ${JSON.stringify(fixA)}
Set up your fresh worktree: \`git checkout --detach ${BR} && git checkout -B ${BR}-b\` (never check out ${BR} itself), and after every commit \`git branch -f ${BR} HEAD\`. \`pnpm install --frozen-lockfile\`, copy the Playwright local config. Bench: name "${b}-fixb", daemon port ${P + 2}, UI port ${U + 2}.
Work: do part (b) the same way (trace sites, failing cases first, every site, siblings). Then finish the bundle: check part (a)'s claims and fix any gap you find in its rules; run every walk in walk_throughs on the bench at the rates and half-centimes they name, with a restart between two rates, and read your screenshots; write the windows_tests if any; then the full validation, each under the lock: \`pnpm check\`, \`pnpm test:integration\`, \`pnpm test:e2e\`, \`pnpm test:injection\`, \`pnpm --filter @forerunner/live test\`, the UI suite (\`cd apps/ui && pnpm vitest run --config vitest.config.ts\`), the approvals-web suite, Playwright with the local config, and the unit and UI suites once more as CI runs them (FORCE_COLOR=1 and HOME pointing at an empty folder); cargo fmt --check, clippy -D warnings and cargo test in apps/desktop/src-tauri only if you touched it. All green, or each failure explained with whether the base has it. \`git grep -n "^<<<<<<< "\` finds nothing. Commit, \`git branch -f ${BR} HEAD\`, push the backup ref (pause point), stop your bench.
Return the report (part "b"), covering the whole bundle in fixed, not_done, sites_beyond_plan, walks, status_lines and live_checks_for_step_F.`

const reviewPrompt = (reports, round) => `${COMMON}
You are an independent reviewer of bundle ${B}${round ? ` (recheck after fix-up round ${round})` : ''}. You did not write this work; be skeptical and verify everything yourself. Do not modify ${BR}.
The fixers' reports (claims to verify, not facts): ${JSON.stringify(reports)}
Set up your fresh worktree: \`git checkout --detach ${BR}\`, \`pnpm install --frozen-lockfile\`, copy the Playwright local config. Bench: name "${b}-review${round || ''}", daemon port ${P + 10 + (round || 0)}, UI port ${U + 10 + (round || 0)}.
Do all of these:
1. Trace every never-cut rule of the bundle yourself (the lesson above), from where the value is computed or stored to every place a person reads or writes it, before you read the fixers' site lists; then compare. A site that shows the old behaviour is blocking (never_cut true).
2. Red first: for every case the fixers name for a never-cut rule (at least the eight most important), show it fails without the fix (revert the fix's lines locally, or run the test against ${TRAIN}) and passes with it. Then weaken each guard the fix added (one at a time, locally, never committed) and check a test catches it; a guard no test catches is blocking.
3. Read the diff \`git diff ${TRAIN}...${BR}\`: validation.md (boundary tests, fake daemon in step with the real one, restart cases), no weakened, skipped or deleted test without a design reason, Windows-safe tests, the writing rules in every new or changed sentence, maintainer docs updated.
4. Walk the bundle's walk_throughs on the bench like a person, at the rates and half-centimes they name, with a restart, and read your screenshots: every figure the person reads agrees with the store, to the centime, on the desktop, the phone and approvals-web.
5. Run \`pnpm check\` and the suites that matter for the changed modules, each under the lock.
Verdict fix-needed only for real, evidenced problems (a site not fixed, a test that cannot fail, a weakened test, a false sentence, a regression, a validation rule broken); everything else goes to non_blocking. Stop your bench.`

const fixupPrompt = (reports, review, round) => `${COMMON}
You finish bundle ${B}: fix-up round ${round}. The work is on ${BR}; an independent reviewer found blocking problems.
Reports so far: ${JSON.stringify(reports)}
The reviewer's findings: ${JSON.stringify(review)}
Set up your fresh worktree: \`git checkout --detach ${BR}\`, then \`git checkout -B ${BR}-fixup${round}\`; at the end \`git branch -f ${BR} HEAD\`. \`pnpm install --frozen-lockfile\`, copy the Playwright local config. Bench: name "${b}-fixup${round}", daemon port ${P + 20 + round}, UI port ${U + 20 + round}.
Fix every blocking finding, failing test first, and trace each one's siblings (the lesson above). If you judge a finding wrong, say why with evidence instead of changing code. Re-walk the walks the findings touch, then the same full validation as part (b), each under the lock. Commit, \`git branch -f ${BR} HEAD\`, push the backup ref (pause point), stop your bench.
Return the report (part "fixup${round}"), covering only your changes plus the final head.`

// ---------------------------------------------------------------------------
phase('Fix')
log(`${B}: started ${A.startedAt || ''}; train ${TRAIN}; branch ${BR}; backup ${BACKUP}`)
const fixA = EX.fixA || await agent(fixAPrompt(), { label: `fix-a:${B}`, phase: 'Fix', isolation: 'worktree', schema: FIX_SCHEMA })
if (!fixA) return { bundle: B, stopped: 'fix part (a) returned nothing; the branch may hold partial commits' }
log(`${B} part (a): head ${fixA.head_sha}, ${fixA.fixed.length} fixed, ${fixA.not_done.length} not done, backup ${fixA.backup_pushed}`)
const fixB = EX.fixB || await agent(fixBPrompt(fixA), { label: `fix-b:${B}`, phase: 'Fix', isolation: 'worktree', schema: FIX_SCHEMA })
if (!fixB) return { bundle: B, fixA, stopped: 'fix part (b) returned nothing; the branch may hold partial commits' }
log(`${B} part (b): head ${fixB.head_sha}, ${fixB.fixed.length} fixed, ${fixB.not_done.length} not done, backup ${fixB.backup_pushed}`)

phase('Review')
const reports = [fixA, fixB]
let review = EX.review || await agent(reviewPrompt(reports, 0), { label: `review:${B}`, phase: 'Review', isolation: 'worktree', schema: REVIEW_SCHEMA })
if (!review) return { bundle: B, fixA, fixB, stopped: 'review returned nothing' }
const review0 = review
log(`${B} review: ${review.verdict}, ${review.blocking.length} blocking (${review.blocking.filter(x => x.never_cut).length} never cut)`)

phase('Fixup')
const rounds = []
let round = 0
while (review && review.verdict === 'fix-needed' && round < MAXR) {
  round += 1
  const saved = (EX.rounds || [])[round - 1] || {}
  const fixup = saved.fixup || await agent(fixupPrompt(reports, review, round), { label: `fixup${round}:${B}`, phase: 'Fixup', isolation: 'worktree', schema: FIX_SCHEMA })
  if (!fixup) { rounds.push({ fixup: null }); log(`${B} fix-up ${round}: returned nothing`); break }
  reports.push(fixup)
  log(`${B} fix-up ${round}: head ${fixup.head_sha}, backup ${fixup.backup_pushed}`)
  review = saved.recheck || await agent(reviewPrompt(reports, round), { label: `recheck${round}:${B}`, phase: 'Fixup', isolation: 'worktree', schema: REVIEW_SCHEMA })
  rounds.push({ fixup, recheck: review })
  if (!review) { log(`${B} recheck ${round}: returned nothing`); break }
  log(`${B} recheck ${round}: ${review.verdict}, ${review.blocking.length} blocking`)
}
const accepted = !!review && review.verdict === 'pass'
log(`${B}: ${accepted ? 'ACCEPTED' : 'NOT accepted'} after ${round} fix-up round(s)`)
return { bundle: B, branch: BR, backup: BACKUP, accepted, fixA, fixB, review0, rounds, finalReview: review }
