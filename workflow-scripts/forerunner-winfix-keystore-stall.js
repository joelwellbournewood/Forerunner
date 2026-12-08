export const meta = {
  name: 'winfix-keystore-stall',
  description: 'Find why scripts/android-keystore.test.ts took 20.6 s (2.2-5.0 s in 15 earlier runs) in the Windows unit shard 2 of CI run 48023368569, fix the cause without raising a timeout, independent review. No merge, no push.',
  phases: [
    { title: 'Investigate', detail: 'CI logs and artifacts, shard composition, local timing of each keytool call idle and under contention' },
    { title: 'Fix', detail: 'cause removed or bounded, failing test first for product changes; branch from the git-config fix' },
    { title: 'Review', detail: 'independent: no hidden timeout raise, the test can still fail, Windows coverage kept' },
    { title: 'Fix again', detail: 'only if the review found a blocker' },
    { title: 'Review again', detail: 'only after Fix again' },
  ],
}

const REPO = '/home/user/Forerunner'
const BASE = 'f1214b7c4ef48b587cec47705c581ae7b51c4c03'
const BRANCH = 'fix/win-keystore-stall'
const TRAILER = `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01RnhAjh3NRzs8pWu1az7fYz`

const PROBLEM = `CI run 48023368569 (workflow_dispatch on claude/nifty-knuth-f9udt0-backup/winfix = ${BASE}, the git-config Windows fix on top of the work branch baf73769) failed one test, Windows only, in job "unit tests 2 of 2 (windows-latest)" (job 147329790048; log saved at /tmp/frbench/ci-win-unit2-f1214b7c.log, failure at lines about 10080-10100 and 18205-18240): scripts/android-keystore.test.ts > "android-keystore generated development key" > "generates a keystore with keytool, keeps the password out of stdout, and is idempotent": "Test timed out in 20000ms" (the test took 20620 ms; the unit project's testTimeout is 20 s in vitest.config.ts). The same case took 2.2 to 5.0 s in 15 earlier windows-latest runs between 5 and 8 Dec (logs saved in /tmp/frbench/kslogs/*.log; whole files 2.2-5.1 s; on baf73769 at 07:20 it took 2245 ms). The case runs the real keytool (JDK on the runner) about four or five times in one test: -genkeypair for the development key, then -list for the secret check, a wrong password and a wrong alias (see scripts/android-keystore.mjs runKeytool and setupKeystore). The fix being tested (${BASE}) touched only packages/runtime/test/helpers-copy.test.ts, testenv/src/git-config.ts, testenv/test/git-config.test.ts and docs/maintainers/testing.md; it made helpers-copy.test.ts's HL-5 case run fully on Windows for the first time (it used to fail at once), and it added one test file, which can move the cut between the two Windows shards (ci.yml: files sorted by a hash of their path and cut in two). Every other job of the run was green (gitleaks red only from the known all-refs scan of a hand-started run).`

const COMMON = `
Context: Forerunner (main checkout ${REPO}) is a desktop app (Linux and Windows; an Android build exists, the owner's platforms are Linux and Windows). scripts/android-keystore.mjs prepares the Android signing key for android.yml and release.yml.
${PROBLEM}

Rules (binding):
- Validation: AGENTS.md and docs/maintainers/validation.md. A test counts only if it can fail. Never weaken, skip (no skipIf(win32)), retry or loosen a test, and never raise a timeout (the test's, the file's or the project's), to make it pass. Never replace the real keytool with a fake in the one case that exercises it. A fix must remove or bound the cause; a change that only makes the next CI run likely to pass is a re-run in disguise and does not count.
- Acceptable kinds of change (the session lead's view; the evidence decides which apply): removing work the case does not need for its assertions (for example a duplicated keytool launch); a product change that bounds every keytool call (a spawnSync timeout with an error that names the call and redacts the password), with a failing test first; recording each real keytool call's duration in the failure message so a stall is located next time; splitting the case so each test checks one claim, only if that is the right structure on its own merits and the reviewer agrees it is not a timeout raise in disguise; moving the real-keytool case to another vitest project only if that project still runs on windows-latest in CI (check .github/workflows/ci.yml) and its timing model fits external-process tests.
- Machine: 16 GB, 4 CPUs, Linux, a JDK with keytool at /usr/bin/keytool (OpenJDK 21). One heavy command at a time: prefix pnpm install, every test run, tsc over a package and any CPU-contention experiment with \`flock /tmp/frbench/heavy.lock\`. Keep experiments short (a few minutes each).
- GitHub: only \`gh api\` REST reads (logs, artifacts, runs) of joelwellbournewood/Forerunner; no writes, no re-runs, no dispatches.
- Stand-in only; never use FORERUNNER_ANTHROPIC_API_KEY, FORERUNNER_TEST_GITHUB_TOKEN, GH_TOKEN or GITHUB_TOKEN for the app. Never print a secret.
- Do not edit docs/status/UPDATE-LOG.md, CHANGELOG.md, docs/requirements.md or docs/design/core-experience.md. A changed module updates its maintainer doc (docs/maintainers/; testing.md for test helpers).
- Never push, never open a pull request, never touch ${REPO}'s working tree or its checked-out branch. Never git add -N. Never cd into ${REPO}/.claude/worktrees/* except your own worktree.
`

const INV_SCHEMA = {
  type: 'object',
  properties: {
    durations: { type: 'string', description: 'the case and file durations per run, Windows and Linux, and the shard composition change' },
    experiments: { type: 'array', items: { type: 'object', properties: { what: { type: 'string' }, result: { type: 'string' } }, required: ['what', 'result'] } },
    causes: { type: 'array', items: { type: 'object', properties: { cause: { type: 'string' }, likelihood: { type: 'string' }, evidence: { type: 'string' } }, required: ['cause', 'likelihood', 'evidence'] } },
    recommended_fix: { type: 'string' },
    unknowns: { type: 'string' },
  },
  required: ['durations', 'experiments', 'causes', 'recommended_fix', 'unknowns'],
}
const FIX_SCHEMA = {
  type: 'object',
  properties: {
    branch: { type: 'string' }, head_sha: { type: 'string' },
    commits: { type: 'array', items: { type: 'object', properties: { sha: { type: 'string' }, subject: { type: 'string' } }, required: ['sha', 'subject'] } },
    cause_addressed: { type: 'string' },
    why_not_a_timeout_raise: { type: 'string' },
    red_first: { type: 'string' },
    validation: { type: 'array', items: { type: 'object', properties: { command: { type: 'string' }, result: { type: 'string' } }, required: ['command', 'result'] } },
    new_problems: { type: 'array', items: { type: 'string' } },
  },
  required: ['branch', 'head_sha', 'commits', 'cause_addressed', 'why_not_a_timeout_raise', 'red_first', 'validation'],
}
const LENS = {
  type: 'object',
  properties: {
    verdict: { type: 'string', enum: ['pass', 'fix-needed'] },
    blocking: { type: 'array', items: { type: 'object', properties: { issue: { type: 'string' }, evidence: { type: 'string' }, expected: { type: 'string' } }, required: ['issue', 'evidence', 'expected'] } },
    non_blocking: { type: 'array', items: { type: 'string' } },
    weakenings: { type: 'array', items: { type: 'object', properties: { what: { type: 'string' }, result: { type: 'string' } }, required: ['what', 'result'] } },
    timeout_judgement: { type: 'string' },
    notes: { type: 'string' },
  },
  required: ['verdict', 'blocking', 'non_blocking', 'weakenings', 'timeout_judgement'],
}

phase('Investigate')
const inv = await agent(`${COMMON}
You investigate, read only (scratch files only under /tmp/frbench/ksinv/). Find why the case took 20.6 s in this run.
1. Durations: from /tmp/frbench/kslogs/*.log (15 earlier windows-latest unit-shard logs; ANSI codes inside) and /tmp/frbench/ci-win-unit2-f1214b7c.log, tabulate the case and file durations; also the Linux unit job of the same runs if quick (gh api actions/runs/<id>/jobs, actions/jobs/<id>/logs). Did the case land on the other shard in some runs? Did this run's shard 2 gain or lose files (compare the file lists of shard 2 in this run and in the baf73769 run 48009542949)? Which heavy files ran near it (the reporter prints a file when it finishes; long files such as merge-record.test.ts run for minutes)?
2. Artifacts: list the run's artifacts (gh api repos/joelwellbournewood/Forerunner/actions/runs/48023368569/artifacts) and read test-logs-windows-unit-2 if it holds anything about this case.
3. The case: read scripts/android-keystore.test.ts and scripts/android-keystore.mjs at ${BASE} (git -C ${REPO} show ${BASE}:<path>). Count the real keytool launches, the key algorithm and size, and anything that can block (a prompt on the console, stdin, SecureRandom, a network lookup, a file lock).
4. Experiments on this Linux machine, under the heavy lock, a few minutes each: time each real keytool call of the case idle; then with all 4 CPUs busy (for example 4 node busy loops) and with several JVMs starting at once; note the worst slowdown factor. If you can make a single call stall for seconds, find what it waits on (strace -f -tt -e trace=file,process,read briefly, or jcmd/jstack).
5. Rank the causes with evidence and recommend a fix that obeys the rules. Say plainly what cannot be known from Linux.`, { label: 'investigate:keystore', phase: 'Investigate', schema: INV_SCHEMA })
if (!inv) return { verdict: 'investigation-missing' }
log(`investigation: ${inv.causes.length} causes; recommended: ${String(inv.recommended_fix).slice(0, 160)}`)

const fixPrompt = (task, from, work) => `${COMMON}
The investigation's findings (claims; check what you rely on): ${JSON.stringify(inv)}
You fix it. You run in a fresh git worktree (your current directory). Set up: \`git checkout -B ${work} ${from}\` (never check out ${BRANCH} itself), \`flock /tmp/frbench/heavy.lock pnpm install --frozen-lockfile\`.
Task: ${task}
For any product change in scripts/android-keystore.mjs: write the failing test first (for a bounded call: a fake keytool that hangs, through the injectable spawn, must end with an error naming the call; show it failing on ${from}), then the fix. Keep every assertion of the real-keytool case. Show on Linux that the case still fails when its guard is weakened (for example the password check removed from setupKeystore, or the idempotence broken): run, see the right failure, restore, git status clean.
Commit with a message that names the CI failure, the cause found (with the evidence), what changed and why it is not a timeout raise, ending with these two lines:
${TRAILER}
Then under the heavy lock: pnpm check (all green). \`git branch -f ${BRANCH} HEAD\` after every commit; nothing uncommitted. Return the report.`

const reviewPrompt = (from, head, report) => `${COMMON}
The investigation's findings (claims): ${JSON.stringify(inv)}
You review, independently and skeptically, the fix ${from}..${head} on ${BRANCH}. You did not write it. Its report (claims, not facts): ${JSON.stringify(report)}
Work only in your own detached worktree (\`git -C ${REPO} worktree add --detach /tmp/frbench/ksfix-review ${head}\`), install with the heavy lock, remove the worktree at the end.
1. Read the diff whole. Is any timeout raised, directly or in disguise (a split that only spreads the same work over more 20 s budgets, a move to a project with a larger limit, a fake in place of the real keytool, a skip)? Give your judgement in timeout_judgement.
2. Does the change remove or bound the cause the investigation found, and is that cause supported by evidence? If the cause is not known, is the change still a real improvement (bounded calls, a located stall next time), and does it say honestly that the next CI run is the evidence?
3. Weakenings on Linux: break the product guards the case covers (password check, alias check, idempotence, password kept out of the log) one at a time; the case must fail each time; restore; git status clean. For a new bounded-call test: remove the bound and see it fail.
4. Windows: does the real-keytool case still run on windows-latest in CI (ci.yml, the vitest project)?
5. Under the heavy lock: pnpm check.
Verdict fix-needed for a hidden timeout raise, lost coverage, an assertion lost, a weakening not caught, or a cause claimed without evidence. Everything else is non_blocking.`

phase('Fix')
const fix = await agent(fixPrompt('Fix the cause the investigation found, within the rules. If the cause cannot be proven from Linux, make the strongest honest change the rules allow (bound every keytool call in the product with a clear error, test first; record each real call\'s duration in the case\'s failure message; remove work the case does not need) and say plainly in the commit and the report that the cause is not proven.', BASE, 'ksfix-work-1'), { label: 'fix:keystore', phase: 'Fix', isolation: 'worktree', schema: FIX_SCHEMA })
if (!fix || !/^[0-9a-f]{40}$/.test(String(fix.head_sha)) || fix.head_sha === BASE) return { inv, fix, verdict: 'no-fix-head' }

phase('Review')
const review = await agent(reviewPrompt(BASE, fix.head_sha, fix), { label: 'review:keystore', phase: 'Review', schema: LENS })
if (!review) return { inv, fix, verdict: 'review-missing', head: fix.head_sha }
if (review.verdict === 'pass') return { inv, fix, review, verdict: 'pass', head: fix.head_sha }

phase('Fix again')
const fix2 = await agent(fixPrompt(`Fix these review findings: ${JSON.stringify(review.blocking)}`, fix.head_sha, 'ksfix-work-2'), { label: 'fix2:keystore', phase: 'Fix again', isolation: 'worktree', schema: FIX_SCHEMA })
if (!fix2 || !/^[0-9a-f]{40}$/.test(String(fix2.head_sha)) || fix2.head_sha === fix.head_sha) return { inv, fix, review, fix2, verdict: 'no-fix2-head', head: fix.head_sha }

phase('Review again')
const review2 = await agent(reviewPrompt(fix.head_sha, fix2.head_sha, fix2), { label: 'review2:keystore', phase: 'Review again', schema: LENS })
return { inv, fix, review, fix2, review2, verdict: review2 && review2.verdict === 'pass' ? 'pass' : 'fix-needed', head: fix2.head_sha }
