export const meta = {
  name: 'forerunner-sk-stopfix',
  description: 'Small fix after skills part 4: Stop never misses a just-started session, the row shows from the first second, a failed first skills read says so, and the real-daemon UI test file is split so Windows CI stays under its limit',
  phases: [
    { title: 'Fix', detail: 'three owners in turn on one branch: Stop and the row (never cut), the failed first read (never cut), then the split' },
    { title: 'Review', detail: 'three independent reviewers, one lens each: money and work, a false sentence, the split being faithful' },
    { title: 'Fixup', detail: 'blocking findings fixed on the branch, then a second review' },
  ],
}

// args: { base: '<full sha of origin/claude/nifty-knuth-f9udt0 after the skills-agents merge>' }
const BASE = args && args.base
if (!BASE || !/^[0-9a-f]{40}$/.test(BASE)) return { error: 'args.base must be the full sha of the pushed work branch head after the skills-agents merge' }

const REPO = '/home/user/Forerunner'
const BRANCH = 'claude/nifty-knuth-f9udt0'
const FIXB = 'fix/sk-stopfix'
const BACKUP = 'claude/nifty-knuth-f9udt0-backup/sk-stopfix'
const WT = '/tmp/frbench/wt-sk-stopfix'
const TRAILER = `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01RnhAjh3NRzs8pWu1az7fYz`
const ITEM = (id) => `python3 -c "import json;d=json.load(open('/tmp/frbench/phaseE.json'));a=[a for a in d['areas'] if a['key']=='sk-carried-rest'][0];print([p for p in a['problems'] if '${id}:' in p][0])"`

const COMMON = `
Context: Forerunner (main checkout ${REPO}, work branch ${BRANCH}, pushed head ${BASE}) is a desktop app: a React UI in apps/ui, a local daemon in packages/runtime, a Tauri shell in apps/desktop. A person starts sessions in which agents work on their project and spend their money; Stop and Stop all are how they stop that. This branch ${FIXB} carries one small fix of the planned area sk-carried-rest (/tmp/frbench/phaseE.json), five items, all built on ${BASE}:
- W8j-sgfu-stopmiss (never cut: money and the person's work). Read it: ${ITEM('W8j-sgfu-stopmiss')}
- W8j-sgfu-laterow (never cut: money and a false picture). Read it: ${ITEM('W8j-sgfu-laterow')}
- W8j-sgfu-stopcleanup (major; same case and window as the two above). Read it: ${ITEM('W8j-sgfu-stopcleanup')}
- W8j-wf-firstfail (never cut: a false sentence the person reads). Read it: ${ITEM('W8j-wf-firstfail')}
- W8j-ci-uiwinsplit (major: CI green on Windows is binding). Read it: ${ITEM('W8j-ci-uiwinsplit')}
Evidence from the probes that found the Stop items: /tmp/frbench/probe-stopwin.out (Stop in the window: with a 500 ms context step the Stop answered 'stopped' while the agent did a task and two critic reviews), /tmp/frbench/probe-laterow.out (a delayed getRepo: POST /sessions answered at 55.1 s and the first row showed at 60.2 s, already running), and the probe test itself /tmp/frbench/probe-laterow.test.ts.txt. Source reports: /tmp/frbench/runW8-SK-winstatuswrite.json (followup, followup_review), /tmp/frbench/runW8-SK-win-skfindred.json, /tmp/frbench/runW8-SK-ci-time.json. These are leads to CHECK, not facts: the code has moved since (skills part 4 is merged into ${BASE}).

Binding rules (AGENTS.md and docs/maintainers/validation.md apply too; read them):
- Failing first: every behaviour change starts with a case that fails on ${BASE} at the boundary the person uses (a real-daemon route case in the apps/ui real-daemon tests with apps/ui/test/fake-daemon.ts changed in the same commit when a route's answer changes; a UI test when a screen shows something new; docs/user-guide.md and the maintainer doc of every module you change). Record the command and the failing output.
- Keep every assertion. Never skip a case on any platform (no it.skip, skipIf, runIf, or a process.platform branch that drops a claim). Never raise a timeout or a wait (testTimeout, listWaitMs, untilAgentFree's bound, any setTimeout in a test). Never retry a test. A test waits on real state, never on a timer.
- Words a person reads are plain, short and true; never 'stopped' or 'Stopped by you' while work goes on; never 'No skills yet' when the read failed.
- Linux cannot run Windows. To check on Windows push the branch to the backup ref ${BACKUP} (allowed; fast-forward only, never force, never any other ref) under \`flock /tmp/frbench/push.lock\` with up to 4 tries on network errors, then start BOTH workflows there: \`gh api -X POST repos/joelwellbournewood/forerunner/actions/workflows/ci.yml/dispatches -f ref=${BACKUP}\` and \`gh api -X POST repos/joelwellbournewood/forerunner/actions/workflows/desktop.yml/dispatches -f ref=${BACKUP}\`; find the runs with \`gh api 'repos/joelwellbournewood/forerunner/actions/runs?branch=${BACKUP}&event=workflow_dispatch&per_page=4' --jq '.workflow_runs[]|[.id,.name,.head_sha,.status,.conclusion]|@tsv'\`. gh api REST only (no gh run, gh pr, no GraphQL). Do not wait for runs to finish; report their ids. Note: gitleaks on a dispatched run scans every ref's history and is red from the plan-files backup's stand-in tokens; that job is not yours to judge.
- One heavy command at a time on this machine: every pnpm install, pnpm test, test:integration, test:e2e, the UI suite, Playwright and pnpm check runs under \`flock /tmp/frbench/heavy.lock\`. Never kill processes by name pattern (no pkill -f).
- Never touch the main checkout ${REPO}'s working tree or its branch ${BRANCH}; never push ${BRANCH}. Work only in your worktree.
- Commits are signed (the repository's git config signs with ssh; check \`git cat-file commit HEAD | grep -c 'BEGIN SSH SIGNATURE'\` is 1). Message: \`area: what changed (<item id>)\` with a body saying why, the root cause and the cases that failed before, ending with these two lines:
${TRAILER}
- The repository is public: never print, log or commit a key or token; never use FORERUNNER_ANTHROPIC_API_KEY or FORERUNNER_TEST_GITHUB_TOKEN; never start a bench with --provider bench-live. Never commit apps/ui/playwright.local.config.ts.
- Do not edit docs/status/UPDATE-LOG.md, CHANGELOG.md or docs/requirements.md (the session lead writes those).
- Playwright, when the UI or a route changed: \`cp /tmp/frbench/pw-local.config.template.ts apps/ui/playwright.local.config.ts\` and run with that config and --trace off.
`

const FIX_SCHEMA = {
  type: 'object',
  properties: {
    branch: { type: 'string' },
    head_sha: { type: 'string' },
    commits: { type: 'array', items: { type: 'object', properties: { sha: { type: 'string' }, subject: { type: 'string' } }, required: ['sha', 'subject'] } },
    causes: { type: 'array', items: { type: 'object', properties: { item: { type: 'string' }, cause: { type: 'string' }, evidence: { type: 'string' } }, required: ['item', 'cause', 'evidence'] } },
    fixed: { type: 'array', items: { type: 'object', properties: { item: { type: 'string' }, failing_test_before: { type: 'string' }, how: { type: 'string' }, person_sees_now: { type: 'string' }, check_in_the_app: { type: 'string' } }, required: ['item', 'failing_test_before', 'how', 'person_sees_now'] } },
    assertions_kept: { type: 'string' },
    not_done: { type: 'array', items: { type: 'object', properties: { item: { type: 'string' }, why: { type: 'string' } }, required: ['item', 'why'] } },
    validation: { type: 'array', items: { type: 'object', properties: { command: { type: 'string' }, result: { type: 'string' } }, required: ['command', 'result'] } },
    ci_runs: { type: 'string', description: 'run ids started on the backup ref (CI and Desktop app) and the head they run; empty if this step does not push' },
    new_problems: { type: 'array', items: { type: 'string' } },
  },
  required: ['branch', 'head_sha', 'commits', 'fixed', 'not_done', 'validation'],
}

const SPLIT_SCHEMA = {
  type: 'object',
  properties: {
    branch: { type: 'string' },
    head_sha: { type: 'string' },
    commits: { type: 'array', items: { type: 'object', properties: { sha: { type: 'string' }, subject: { type: 'string' } }, required: ['sha', 'subject'] } },
    files: { type: 'array', items: { type: 'object', properties: { path: { type: 'string' }, describes: { type: 'number' }, cases: { type: 'number' }, linux_seconds_alone: { type: 'number' } }, required: ['path', 'cases'] } },
    cases_before: { type: 'number' },
    cases_after: { type: 'number' },
    names_equal: { type: 'string', description: 'how you showed the full names before and after are the same multiset, and where the two lists are saved' },
    bodies_equal: { type: 'string', description: 'how you showed every case body and every hook is word for word the same, and what (if anything) differs and why' },
    setup_per_file: { type: 'string', description: 'what each file sets up (daemon, temp folders, env, hooks) and why no case now reads a different daemon state than before' },
    references_updated: { type: 'array', items: { type: 'string' } },
    linux_timing: { type: 'string', description: 'the UI suite wall clock before and after on this machine, 3 runs each' },
    validation: { type: 'array', items: { type: 'object', properties: { command: { type: 'string' }, result: { type: 'string' } }, required: ['command', 'result'] } },
    ci_runs: { type: 'string' },
    not_done: { type: 'array', items: { type: 'object', properties: { item: { type: 'string' }, why: { type: 'string' } }, required: ['item', 'why'] } },
    new_problems: { type: 'array', items: { type: 'string' } },
  },
  required: ['branch', 'head_sha', 'commits', 'files', 'cases_before', 'cases_after', 'names_equal', 'bodies_equal', 'setup_per_file', 'validation', 'ci_runs', 'not_done'],
}

const REVIEW_SCHEMA = {
  type: 'object',
  properties: {
    verdict: { type: 'string', enum: ['pass', 'fix-needed'] },
    what_i_checked: { type: 'string' },
    blocking: { type: 'array', items: { type: 'object', properties: { issue: { type: 'string' }, evidence: { type: 'string' }, where: { type: 'string' }, expected: { type: 'string' } }, required: ['issue', 'evidence', 'expected'] } },
    non_blocking: { type: 'array', items: { type: 'string' } },
    claims_checked: { type: 'array', items: { type: 'object', properties: { claim: { type: 'string' }, holds: { type: 'boolean' }, note: { type: 'string' } }, required: ['claim', 'holds'] } },
  },
  required: ['verdict', 'what_i_checked', 'blocking', 'non_blocking'],
}

const SETUP = `Set up: \`cd ${REPO} && git fetch -q origin ${BRANCH} && test "$(git rev-parse origin/${BRANCH})" = "${BASE}" || echo 'origin moved: report it'\`; then \`(git worktree list | grep -q '${WT}') || git worktree add -b ${FIXB} ${WT} ${BASE}\`. If ${FIXB} already exists with commits not made by an earlier step of this fix (an earlier step's commits are expected), stop and report it instead of resetting it. Work in ${WT} only; \`flock /tmp/frbench/heavy.lock pnpm install --frozen-lockfile\` there before the first test.`

phase('Fix')
const stop = await agent(`${COMMON}
${SETUP}

You own the three Stop items, in one change: W8j-sgfu-stopmiss, W8j-sgfu-laterow and W8j-sgfu-stopcleanup. What a person must get, on every path that starts a session (POST /sessions, Start from the plan card, Continue, a queued continuation, the scheduler and the handover job if they start sessions the same way — read packages/runtime to list them):
1. From the moment a session is said to have started, it has a row the person sees in the Sessions list (with a plain line while it reads the project's skills or prepares, for example 'Reading the project's skills'), and Stop on that row or Stop all stops it: no model call after the Stop, no task done, no push, no docs status written, and the row ends 'killed' with 'Stopped by you'.
2. A Stop is never answered 'stopped' while work goes on. If the kill is not registered yet, the Stop is recorded and honoured before any model call (or the kill is registered before the session is reported started) — your choice, with the reason in the commit body and in the maintainer doc. Keep ADR 0124's one skills read per run (581c5f7a); if a decision changes, amend the ADR.
3. The plan-figure case's cleanup (stopcleanup) waits until the run can be stopped (a registered kill, read through the real daemon) before it presses Stop, then asserts 'killed' with 'Stopped by you', so a missed Stop fails instead of passing slowly; show it fails when the kill is registered late (a 400 ms delay before kill.register, as the review did) and passes 5 runs.
Failing first, at the person's boundary: real-daemon cases that (a) stop in the window between 'started' and the registered kill (make the context step slow on real state, for example a Headroom probe stand-in that waits for a signal the test gives), and (b) start a project linked to the stand-in git host whose getRepo is held until the test releases it, read GET /sessions within the first second, see the row, press Stop and see it end 'killed' with no model call; (c) Stop all in the same window. The fake daemon in step; a UI test that the row and its line show while skills are read. Show each case failing on ${BASE} and passing after, 5 runs each.
Validation (heavy lock, record each): the new and changed cases 5 runs; pnpm check; pnpm test:integration; pnpm test:e2e; the UI suite (apps/ui); Playwright with the local config if the UI changed. Commit (signed, trailers). Do not push; the split step pushes.`, { label: 'fix:stop', phase: 'Fix', schema: FIX_SCHEMA })
if (!stop) return { stop: null }
log(`stop: ${stop.head_sha} (${(stop.commits || []).length} commits; not done: ${(stop.not_done || []).length})`)

const firstfail = await agent(`${COMMON}
${SETUP}
The branch already has the Stop fix (${stop.head_sha}); build on it.

You own W8j-wf-firstfail. Read packages/runtime/src/skills/ (resolve.ts SkillCatalog and its 'reading' state from 0e86b11e, repo.ts RepoSkills, fetch.ts, view.ts), the routes in packages/runtime/src/daemon/routes.ts and the UI skills panel and Start dialog (apps/ui). What a person must see: for a project whose FIRST repository-skills read fails with nothing kept (the copy cannot be made, the repository is unreachable or refuses the credential, or a slow read that then fails), the skills panel and the Start dialog say in plain words that this project's skills cannot be read now and why (the same words the fetched rows use for 'cannot be read now'), and the list never says 'No skills yet' for it; once a later read succeeds, the skills show and the sentence goes. The 'still being read' line from 0e86b11e must only promise what then happens: when that read fails, the next look says it cannot be read now, never 'No skills yet'. A project with no skills in a readable repository still says 'No skills yet'.
Failing first, at the person's boundary: a SkillCatalog case (first read fails quickly; slow then fails), a real-daemon GET /skills case with the fake daemon in step, an apps/ui test for the panel line and for the Start dialog if it shows skills. Show each failing on the code before your change. Update docs/user-guide.md and the maintainer doc (docs/maintainers/extensions.md or the one that owns skills).
Validation (heavy lock, record each): the new cases 5 runs; pnpm check; pnpm test:integration; the UI suite; Playwright with the local config. Commit (signed, trailers). Do not push.`, { label: 'fix:firstfail', phase: 'Fix', schema: FIX_SCHEMA })
if (!firstfail) return { stop, firstfail: null }
log(`firstfail: ${firstfail.head_sha}`)

const split = await agent(`${COMMON}
${SETUP}
The branch already has the Stop fix and the failed-first-read fix (${firstfail.head_sha}); build on it. The split goes last so no other change lands in the old file after it.

You own W8j-ci-uiwinsplit: split apps/ui/test/real-daemon.test.ts (about 48 900 lines, about 237 top-level describe groups, about 640 cases, plus the cases the two earlier steps added) into several files so vitest runs them in parallel. Facts to start from (check them): apps/ui/vitest.config.ts runs test/**/*.test.ts(x) with environment jsdom by default; the real-daemon file must not run under jsdom and apps/ui/test/browser-imports.test.ts:181 asserts \`jsdomTestFiles().some((f) => f.endsWith("real-daemon.test.ts"))\` is false — after the split that assertion would pass trivially, so widen it to every new real-daemon file (the claim is kept: none of them runs under jsdom), never drop it. AGENTS.md:111, .github/workflows/ci.yml:94 (a comment), docs/maintainers/* and many test and source comments name the file; update the ones that tell a person or an agent where route cases go (AGENTS.md, the maintainer docs, the ci.yml comment, the pull request template if it names it) and leave plain historical mentions in code comments only if they still point somewhere true.
How:
1. Before you change anything, on ${firstfail.head_sha}: list every case's full name (describe path + name) with vitest's JSON reporter (\`npx vitest run test/real-daemon.test.ts --reporter=json --outputFile=/tmp/frbench/split-before.json\` in apps/ui, heavy lock) and save the per-describe durations; run the full UI suite 3 times and record the wall clock.
2. Read the file's top: imports, helpers, shared state and any file-level beforeAll/afterAll/beforeEach. Move the shared helpers (no tests) into a helper module (for example apps/ui/test/real-daemon/harness.ts) imported by every new file; every new file gets the same hooks the old file ran for its cases, so each case runs against the same kind of daemon state it had before (if a describe relied on state left by an earlier describe in the same file, keep those describes in the same file and say so). Group the describes into files of roughly equal Linux time (use step 1's durations), about 8 to 12 files; name them so a reader can find a route's cases (for example real-daemon/sessions.test.ts, real-daemon/skills.test.ts ...). Keep the environment directive the old file had in every new file.
3. Prove it is faithful: the multiset of full case names before equals after (save both sorted lists and diff them: empty); every case body and every hook body is byte-for-byte the same text as before apart from import lines (write a small script that extracts each it/test call and hook from the old file at ${firstfail.head_sha} and from the new files and compares them; save its output under /tmp/frbench/split-*); the same count of expect calls before and after. Any difference is explained or undone.
4. Every new file passes alone, and the full UI suite passes 3 runs (heavy lock); record the wall clock of each and each file's time.
Then the branch's full validation (heavy lock, record each): pnpm check; pnpm test:integration; pnpm test:e2e; the UI suite; Playwright with the local config. Commit (signed, trailers; one commit for the split, its body naming the new files and the case counts). Then push ${FIXB} to ${BACKUP} and start CI and the Desktop app there as described, and report both run ids and the head they run. Do not wait for them.`, { label: 'fix:split', phase: 'Fix', schema: SPLIT_SCHEMA })
if (!split) return { stop, firstfail, split: null }
log(`split: ${split.head_sha}; ${split.cases_before} -> ${split.cases_after} cases in ${(split.files || []).length} files; runs ${split.ci_runs}`)

phase('Review')
const HEAD = split.head_sha
const REVIEW_BASE = (name) => `${COMMON}
You are an INDEPENDENT reviewer of ${FIXB} (head ${HEAD}) against ${BASE}. You did not write it; assume nothing it says is true until you checked it. Work in your own worktree: \`cd ${REPO} && git worktree add --detach /tmp/frbench/wt-sk-stopfix-${name} ${HEAD} 2>/dev/null || true; cd /tmp/frbench/wt-sk-stopfix-${name} && git checkout -q --detach ${HEAD} && flock /tmp/frbench/heavy.lock pnpm install --frozen-lockfile\`. To run a case on the base, use a second detached worktree at ${BASE} (/tmp/frbench/wt-sk-stopfix-${name}-base). Never commit or push. When you are done remove your worktrees (\`git -C ${REPO} worktree remove --force <path>\`).
Commits: each is signed (\`git cat-file commit <sha> | grep -c 'BEGIN SSH SIGNATURE'\` = 1) and ends with the two trailers; no key or token in \`git diff ${BASE}..${HEAD}\`.
The fix reports (claims to check, not facts): ${JSON.stringify({ stop: { causes: stop.causes, fixed: stop.fixed, not_done: stop.not_done, commits: stop.commits }, firstfail: { causes: firstfail.causes, fixed: firstfail.fixed, not_done: firstfail.not_done, commits: firstfail.commits }, split: { files: split.files, cases_before: split.cases_before, cases_after: split.cases_after, names_equal: split.names_equal, bodies_equal: split.bodies_equal, setup_per_file: split.setup_per_file, references_updated: split.references_updated, ci_runs: split.ci_runs, not_done: split.not_done } })}
Verdict pass only if nothing blocking remains in your lens. Blocking: a person can still lose money or work, read a false sentence, or a test claim was dropped, weakened, skipped, retried or given a longer wait.`

const LENSES = [
  { name: 'stop', prompt: `Your lens: money and the person's work (W8j-sgfu-stopmiss, W8j-sgfu-laterow, W8j-sgfu-stopcleanup). Reproduce both probes yourself on ${BASE} (a slow context step: Stop answers 'stopped' while the agent works; a held getRepo: no row for a long time while the agent works), then the same on ${HEAD}: the row shows from the first second, Stop and Stop all stop it with no model call, no task done, no push, and 'killed' with 'Stopped by you'. List every path that starts a session (read packages/runtime) and check each one: is there any path where the session runs before its row exists or before a Stop can reach it? Check the cleanup now fails when the kill is registered late (the 400 ms delay) and passes 5 runs. Check ADR 0124's one read per run still holds. Run the new cases 5 times, pnpm check and pnpm test:integration (heavy lock).` },
  { name: 'firstfail', prompt: `Your lens: a false sentence the person reads (W8j-wf-firstfail). On ${BASE}, make a project's first repository-skills read fail quickly, and slowly then fail, and read what GET /skills, the skills panel and the Start dialog say (through the real daemon and the UI tests). On ${HEAD} the same: plain words that the skills cannot be read now and why, never 'No skills yet', never a 'still being read' promise that is not kept; a readable repository with no skills still says 'No skills yet'; after a later good read the skills show and the sentence goes; after a restart with nothing kept the same. Check the words are short, plain and the same as the fetched rows' words. Check the fake daemon answers in the same shape, and the user guide is true. Run the new cases 5 times and the UI suite (heavy lock).` },
  { name: 'split', prompt: `Your lens: the split is faithful and does what it is for (W8j-ci-uiwinsplit). Independently of the fix's own scripts, write your own check: at ${split.commits && split.commits.length ? split.commits[split.commits.length - 1].sha + '^' : BASE + ' plus the two earlier fixes'} list every case's full name and body text in apps/ui/test/real-daemon.test.ts, and at ${HEAD} in the new files; the names are the same multiset, every body and every hook is the same text, the expect count is the same. Check each new file runs the hooks the old file ran for its cases (temp folders, daemon start and stop, env), the environment directive, that no describe lost state it relied on from an earlier describe, and that apps/ui/test/browser-imports.test.ts still proves none of the real-daemon files runs under jsdom (not trivially). Run every new file alone and the full UI suite 3 times (heavy lock) and compare the wall clock with ${BASE}. Read the CI and Desktop app runs on the backup ref (${split.ci_runs}) if they have finished: every Windows and Linux test job green, and the minutes of 'UI unit tests (windows-latest)' and 'app tests (ubuntu-latest)' against their limits (60 and 45; before: 39 to 55 and 18 to 27). If a job failed, read its log (\`gh api repos/joelwellbournewood/forerunner/actions/jobs/<id>/logs\`). Do not wait for runs that have not finished; say which.` },
]

const reviews = await parallel(LENSES.map((l) => () => agent(`${REVIEW_BASE(l.name)}\n\n${l.prompt}`, { label: `review:${l.name}`, phase: 'Review', schema: REVIEW_SCHEMA })))
const named = LENSES.map((l, i) => ({ lens: l.name, review: reviews[i] }))
const missing = named.filter((r) => !r.review).map((r) => r.lens)
const blocking = named.flatMap((r) => (r.review && r.review.verdict !== 'pass' ? (r.review.blocking || []).map((b) => ({ lens: r.lens, ...b })) : []))
log(`reviews: ${named.map((r) => `${r.lens}=${r.review ? r.review.verdict : 'none'}`).join(', ')}; ${blocking.length} blocking`)
if (missing.length) return { stop, firstfail, split, reviews: named, missing }
if (!blocking.length) return { stop, firstfail, split, reviews: named }

phase('Fixup')
const nonBlocking = named.flatMap((r) => (r.review ? (r.review.non_blocking || []).map((n) => `${r.lens}: ${n}`) : []))
const fixup = await agent(`${COMMON}
You fix the BLOCKING findings of the independent reviews of ${FIXB}, in its worktree ${WT} (the branch is checked out there; if the worktree is gone: \`git -C ${REPO} worktree add ${WT} ${FIXB}\`). Blocking findings: ${JSON.stringify(blocking)}. Non-blocking notes (fix the small and safe ones, list the rest in not_done): ${JSON.stringify(nonBlocking)}.
For each blocking finding: reproduce it, write the failing case first where it is behaviour, fix, keep every assertion. If a finding is about the split, keep the split faithful (re-run the names and bodies comparison and save it). Then the branch's full validation (heavy lock): the changed cases 5 runs, pnpm check, test:integration, test:e2e, the UI suite, Playwright with the local config. Push ${FIXB} to ${BACKUP} (fast-forward only) and start CI and the Desktop app there again; report the new run ids.`, { label: 'fixup:sk-stopfix', phase: 'Fixup', schema: FIX_SCHEMA })
if (!fixup) return { stop, firstfail, split, reviews: named, fixup: null }
log(`fixup: ${fixup.head_sha}; runs ${fixup.ci_runs}`)

const review2 = await agent(`${COMMON}
You are the second INDEPENDENT reviewer of ${FIXB}, now at ${fixup.head_sha}, against ${BASE}, after a fix-up. Work in your own detached worktree (/tmp/frbench/wt-sk-stopfix-review2 at ${fixup.head_sha}; heavy lock for install and tests; never commit or push; remove it when done). The first reviews' blocking findings were: ${JSON.stringify(blocking)}. The fix-up's report (claims to check): ${JSON.stringify({ fixed: fixup.fixed, not_done: fixup.not_done, commits: fixup.commits, validation: fixup.validation })}.
Check each blocking finding is resolved with evidence (reproduce it on ${HEAD} and see it fixed on ${fixup.head_sha}); check the fix-up dropped no assertion, raised no wait, skipped or retried nothing, and kept the split faithful (names and bodies comparison against the old file). Run the changed cases 5 times, pnpm check, test:integration and the UI suite (heavy lock). Read the new CI and Desktop app runs (${fixup.ci_runs}) if finished. Commits signed with the two trailers; no key or token in the diff. Verdict pass only if nothing blocking remains.`, { label: 'review2:sk-stopfix', phase: 'Review', schema: REVIEW_SCHEMA })
return { stop, firstfail, split, reviews: named, fixup, review2 }
