export const meta = {
  name: 'sk-live-early-fixup2',
  description: 'live-early second fix-up: the same rules on the paths the first fix-up named, then two independent checks (one more fix-up and re-check if needed)',
  phases: [
    { title: 'Fixup2', detail: 'GitHub limit words on every GitHub failure sentence; task days from when the state was reached (recall, merge, sandbox card); Details rounding; Setup default' },
    { title: 'Check', detail: 'two lenses, failing-first on 6b0ed08d, each hunts for a path still missed' },
    { title: 'Fixup3', detail: 'only if a lens found a blocker' },
    { title: 'Recheck', detail: 'only after Fixup3' },
  ],
}

const REPO = '/home/user/Forerunner'
const BRANCH = 'claude/nifty-knuth-f9udt0'
const BASE = '6b0ed08d2d5b4c8b6ce7dc77c5971c06761c7889'
const TRAILER = `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01RnhAjh3NRzs8pWu1az7fYz`

const COMMON = `
Context: Forerunner (main checkout ${REPO}, work branch ${BRANCH}) is a desktop app: a persistent AI project manager that plans work, delegates tasks to specialist agents and has a critic review them; React UI in apps/ui, local daemon in packages/runtime. The area "live-early" (branch fix/live-early, head ${BASE}) fixes what an early real-model check found: chat looks up what was recorded and says it truly, every CHF figure the person reads is what was spent or set, and pull requests carry no cache files. Its fixer's report is /tmp/frbench/runW8-SK-fix-live-early.json, the independent review is /tmp/frbench/runW8-SK-review-live-early.json (verdict fix-needed, three blockers) and the first fix-up's report is /tmp/frbench/runW8-SK-fixup-live-early.json (commits 2eadc8a8, 223fa1dd, 5ffc1e19, 6b0ed08d; all suites green). Read all three before you change or judge anything, and the area's items: \`python3 -c "import json;print(json.dumps([t for t in json.load(open('/tmp/frbench/phaseE.json'))['triage'] if t.get('area')=='live-early'],indent=1))"\`.

Why this round: the binding rule for this work is "fix the whole rule on every path" (a fix that covers one reader of a rule and leaves another reader saying the false thing is not a fix). The first fix-up's own new_problems name paths of the same three rules it did not reach. The rules:
R1 (W8j-stf-sourcewords, never cut: a false sentence the person reads). When GitHub refuses because of a rate limit (primary, or the secondary limit, now kind provider_rate_limit with details.resetAt, from packages/capabilities/src/githost/github.ts), every sentence the person reads says it is GitHub's limit and when it lifts (in the person's time zone), never that the token has no access, never "GitHub did not answer". The helper is githubLimitWords in packages/runtime/src/skills/find-words.ts; note its words say "limit on reads": a write (close a pull request, open one, push, merge, the status issue) must not be called a read.
R2 (W8j-lce-factdates, never cut: a false date the person reads). A day the person reads for when something happened (a task done, failed, cancelled, merged; a pull request merged) is the day it happened, never the record's last edit (updated_at). The first fix-up built reachedStatusAt / cardMove / changesOf in packages/runtime/src/conversation/project-facts.ts for the chat facts.
R3 (W8j-lce-retrylogcost, money, never cut). Under Details on the session page, the CHF figures the person reads add up to what the session spent: nothing counted twice, nothing lost.

Rules (binding):
- Validation: AGENTS.md and docs/maintainers/validation.md. A fix counts only with a test that fails on ${BASE} for the right reason and passes after, at the boundary the person uses (a real-daemon case through the UI's client, apps/ui/test/real-daemon-<topic>.test.ts, never real-daemon.test.ts, which no longer exists; or a UI test that reads what the screen shows; or the exact text the model receives). Never assert words your own scripted stand-in reply supplies. Never weaken, skip or delete a test; never raise a timeout to hide a flake. A changed daemon route changes apps/ui/test/fake-daemon.ts in the same commit.
- Words the person sees (docs/design/core-experience.md section 5): one sentence read at a glance, CHF only, names not ids, "you" only for the person looking, no markdown, no raw states, a sentence promises only what the app does.
- Stand-in only: --provider bench and the stand-in GitHub. Never use FORERUNNER_ANTHROPIC_API_KEY, FORERUNNER_TEST_GITHUB_TOKEN, GH_TOKEN or GITHUB_TOKEN. No real model, no real GitHub. Never print a secret.
- Machine: 16 GB, 4 CPUs, no swap. One heavy command at a time: prefix pnpm install, every test run, tsc over a package and Playwright with \`flock /tmp/frbench/heavy.lock\`. At most one bench at a time; stop it by its PID or scripts/bench/stop.mjs; never pkill -f.
- Playwright: \`cp /tmp/frbench/pw-local.config.template.ts apps/ui/playwright.local.config.ts\` and run with --config playwright.local.config.ts (never commit that file; never run playwright install).
- Windows CI is several times slower: in new tests wait for the event, not for real time; any real-time wait is at least 10 s with a message saying what it saw.
- Do not edit docs/status/UPDATE-LOG.md, CHANGELOG.md, docs/requirements.md or docs/design/core-experience.md. Do update the maintainer doc of every module you change (docs/maintainers/*) and the user guide where its words change.
- Never push, never open a pull request, never touch ${REPO}'s working tree or its checked-out branch. Never git add -N.
`

const FIX_SCHEMA = {
  type: 'object',
  properties: {
    branch: { type: 'string' },
    head_sha: { type: 'string' },
    commits: { type: 'array', items: { type: 'object', properties: { sha: { type: 'string' }, subject: { type: 'string' } }, required: ['sha', 'subject'] } },
    fixed: { type: 'array', items: { type: 'object', properties: {
      problem: { type: 'string' }, rule: { type: 'string' },
      failing_test_before: { type: 'string' }, how: { type: 'string' }, check_in_the_app: { type: 'string' },
    }, required: ['problem', 'rule', 'failing_test_before', 'how', 'check_in_the_app'] } },
    paths_swept: { type: 'array', items: { type: 'object', properties: { rule: { type: 'string' }, reader: { type: 'string', description: 'file:line or route' }, outcome: { type: 'string', description: 'fixed (with test), already right (why), or not a reader of this rule (why)' } }, required: ['rule', 'reader', 'outcome'] } },
    not_done: { type: 'array', items: { type: 'object', properties: { problem: { type: 'string' }, why: { type: 'string' } }, required: ['problem', 'why'] } },
    tests_changed_for_design: { type: 'array', items: { type: 'object', properties: { test: { type: 'string' }, why: { type: 'string' } }, required: ['test', 'why'] } },
    validation: { type: 'array', items: { type: 'object', properties: { command: { type: 'string' }, result: { type: 'string' } }, required: ['command', 'result'] } },
    new_problems: { type: 'array', items: { type: 'string' } },
    notes_for_other_areas: { type: 'array', items: { type: 'string' } },
  },
  required: ['branch', 'head_sha', 'commits', 'fixed', 'paths_swept', 'not_done', 'validation'],
}

const LENS = {
  type: 'object',
  properties: {
    lens: { type: 'string' },
    verdict: { type: 'string', enum: ['pass', 'fix-needed'] },
    blocking: { type: 'array', items: { type: 'object', properties: { issue: { type: 'string' }, evidence: { type: 'string' }, where: { type: 'string' }, expected: { type: 'string' } }, required: ['issue', 'evidence', 'expected'] } },
    non_blocking: { type: 'array', items: { type: 'string' } },
    tests_run: { type: 'array', items: { type: 'object', properties: { file: { type: 'string' }, on_head: { type: 'string' }, on_base: { type: 'string' } }, required: ['file', 'on_head', 'on_base'] } },
    paths_checked: { type: 'array', items: { type: 'string' } },
    notes: { type: 'string' },
  },
  required: ['lens', 'verdict', 'blocking', 'non_blocking', 'tests_run', 'paths_checked'],
}

const SETUP = (name, dport, uport, checkout) => `You run in a fresh git worktree (your current directory). Set it up: ${checkout}, \`flock /tmp/frbench/heavy.lock pnpm install --frozen-lockfile\`, copy the Playwright local config. If you need a bench: name "${name}", daemon port ${dport}, UI port ${uport}, started from your worktree (scripts/bench/README.md); stop it and delete its home when done.`

const fixup2Prompt = `${COMMON}
You make the second fix-up of fix/live-early.
${SETUP('fixup2-live-early', 49770, 3370, `\`git checkout -B fixup2-live-early fix/live-early\` (check HEAD is ${BASE})`)}

Fix, in this order, each with a failing-first test as the rules say:
N1 (R1). The first fix-up's new_problems: "The close-PR press and the take-over retry still say 'GitHub did not answer' for a rate limit." Start there (packages/runtime/src/daemon/pull-request-close-words.ts closeFailedSentence and its caller; packages/runtime/src/daemon/take-over-retry.ts), then sweep EVERY sentence the person reads that words a GitHub failure: grep the runtime and UI for "did not answer", "cannot read", "cannot close", "refused", tool_not_allowed and provider_rate_limit readers (pull-requests.ts, pull-request-close-words.ts, take-over-retry.ts, event-lines.ts, session-list.ts, task-words.ts, start-blocked.ts, project-status.ts, result.ts, status-board.ts, the skills panel, the merge path, the status issue, repository create and take-over, the Start check). For each reader that can receive a provider_rate_limit error, the person reads the limit and when it lifts, through one helper (extend githubLimitWords, or add a sibling, so a write is not called a read). Where a reader cannot receive one (its errors never come from GitHub's API, or it is already right), say so in paths_swept with the reason. Cases: at least the close press and the take-over retry through the UI's client against the stand-in GitHub answering a secondary-limit 403 with Retry-After and a 429 (the stand-in may need a fault injection; add it to the stand-in, not a mock), plus a table-driven unit case over every other reader you changed. Show each fails on ${BASE}.
N2 (R2). "recall.ts (~line 678) dates a task hit from task.updated_at, so a renamed task's recall date moves to the rename's day. B3 fixed only the facts block." Reuse reachedStatusAt from project-facts.ts (one helper, not a copy). Failing-first case through the chat (the chat-truth harness apps/ui/test/real-daemon-chat-truth.test.ts with SteppingClock and seedRecallHome, as the review's evidence did): rename a failed task days later and ask about it; the answer's date is the failure's day, from the recall tool result the model receives.
N3 (R2). "A merged task's day in the facts comes from the merge record's updated_at, not when the merge happened." Also packages/runtime/src/conversation/recall.ts line ~607 ("Its pull request was merged on ..." from m.updated_at). Use when the merge happened (the merge event or the pull request's merged_at as recorded); a later touch of the merge record must not move it. Failing-first case.
N4 (R2). "The sandbox notice card's Cancel task gives no day in the facts. sandbox-wiring.ts keeps the task ids in the card body, not on the human_request row's task_id, so cardMove cannot see them." Make the day reachable (prefer recording the task ids where cardMove reads them over parsing card text; keep old cards readable). Failing-first case.
N5 (R3). "Under Details each line's CHF is rounded on its own, so the per-line sum can differ from the session spend by about 1 µCHF (bench: 41780 against 41781)." Find out what the person reads: if any figure the person reads (at the precision shown) can make the lines not add up to the session's spend, fix it so they do (for example round the running total and show each line as the difference, so the shown lines always add up), with a property-style case over many random line sets at real prices. If no figure the person reads can differ, say so with the evidence and add the case that proves it.
N6 (money). apps/ui/src/pages/SetupPage.tsx keeps its own SESSION_DEFAULT_CHF_MICRO = 5_000_000 instead of the shared default (the review's non-blocking note): use the one shared constant (from the daemon's answer if the Setup page has it, else the shared package), with a case that would fail if the two drifted.
Then sweep R2's other readers: grep the runtime for updated_at used as the day or time something happened in any text the person or the model reads (recall, project facts, session list, task words, the Inbox, the status issue, the user's Changes list). Fix each one that is such a reader, with a case; list each in paths_swept.

Commit after each item with its tests green (message \`area: what changed (W8j-…)\`, a body with why, root cause and the test that failed before, ending with these two lines:
${TRAILER}
) and after EVERY commit run \`git branch -f fix/live-early HEAD\`. Walk N1 and N2 on the bench once and look at your screenshots. Then the full validation, each under the heavy lock: pnpm check, pnpm test:integration, pnpm test:e2e, pnpm test:injection, the UI suite (cd apps/ui && npx vitest run --config vitest.config.ts) and Playwright with the local config. All green, or explain each failure. \`git grep -n "^<<<<<<< "\` finds nothing; nothing uncommitted; \`git branch -f fix/live-early HEAD\`; stop your bench; remove apps/ui/playwright.local.config.ts. Return the report (only your changes, plus the final head).`

const lensCommon = (head, report) => `${COMMON}
You check, independently and skeptically, a fix-up of fix/live-early: base ${BASE}, head ${head}. You did not write it. The fix-up's report (claims, not facts): ${JSON.stringify(report)}
Work only in your own detached worktrees under /tmp/frbench/ (\`git -C ${REPO} worktree add --detach /tmp/frbench/<your dir> <sha>\`; one for ${head}, one for ${BASE} when you need to show a test fails there), install with the heavy lock, and remove them at the end (\`git -C ${REPO} worktree remove --force <dir>\`). Never change fix/live-early or any branch. If you need a bench, start it from your head worktree on the ports your lens names, and stop it.
Verdict fix-needed only for real, evidenced problems: a reader of your lens's rule that still tells the person something false (reproduce it at the person's boundary and say what the person sees), a test that cannot fail or asserts words its own stand-in supplied, a weakened test, or a regression. Everything else is non_blocking.`

const lensR1 = (head, report) => `${lensCommon(head, report)}
Your lens: R1, GitHub's rate limit on every path. Bench ports if needed: daemon 49780, UI 3380.
1. Read the diff ${BASE}..${head} for R1 and the report's paths_swept for R1.
2. Hunt for readers it missed: every place a GitHub API error reaches words the person reads (grep for tool_not_allowed, provider_rate_limit, provider_error, issueRefusalOf, "did not answer", "cannot read", "Connect GitHub", and every catch around a GitHubHost call in packages/runtime/src). For each one that can receive provider_rate_limit, decide what the person reads now; reproduce any that still says the token has no access or that GitHub did not answer (a real-daemon case or the bench with the stand-in GitHub answering a secondary-limit 403 with Retry-After, and a 429).
3. Check a write is never called a read, the time is in the person's zone, and each sentence follows section 5.
4. Run the R1 tests on ${head}; copy the test files onto the ${BASE} worktree and run them there: each must fail for the right reason. Then run the test files of every reader the diff touched on ${head}.
Report paths_checked as reader → what the person reads now.`

const lensR2R3 = (head, report) => `${lensCommon(head, report)}
Your lens: R2 (days) and R3 and N6 (money). Bench ports if needed: daemon 49781, UI 3381.
1. Read the diff ${BASE}..${head} for N2-N6 and the report's paths_swept for R2.
2. Hunt for readers it missed: every place a day or time the person or the model reads comes from updated_at or another last-edit field (grep updated_at in packages/runtime/src/conversation, daemon, session, loop). Reproduce any that still moves when the record is edited later (the chat-truth harness with SteppingClock, or a real-daemon case).
3. R3: check the Details figures add up to the session spend at the precision the person reads, across a critic retry, a review sent back, a continued run and a "could not do the work" run; and that nothing else on the session page (Costs, the run bar, the footer) now disagrees with Details. N6: the Setup page's default comes from the one shared value.
4. Run the tests for N2-N6 on ${head} and on the ${BASE} worktree: each must fail there for the right reason. Run the UI suite on ${head} once under the heavy lock.
Report paths_checked as reader → where its day or figure comes from now.`

const fixup3Prompt = (lenses) => `${COMMON}
You make the third fix-up of fix/live-early. The second fix-up's work is on fix/live-early; two independent checks found blocking problems: ${JSON.stringify(lenses)}
${SETUP('fixup3-live-early', 49790, 3390, '`git checkout -B fixup3-live-early fix/live-early`')}
Fix every blocking finding with a failing-first test as the rules say (if you judge one wrong, say why with evidence instead). Commit with the same message rules (ending with the two trailer lines below) and \`git branch -f fix/live-early HEAD\` after each commit:
${TRAILER}
Then the full validation under the heavy lock (pnpm check, test:integration, test:e2e, test:injection, the UI suite, Playwright with the local config). Remove apps/ui/playwright.local.config.ts, nothing uncommitted. Return the report (only your changes, plus the final head).`

const recheckPrompt = (prevHead, head, lenses, report) => `${COMMON}
You check, independently, the third fix-up of fix/live-early: from ${prevHead} to ${head}. It answers these blocking findings: ${JSON.stringify(lenses.map((l) => l.blocking))}. Its report (claims): ${JSON.stringify(report)}
Work only in your own detached worktrees under /tmp/frbench/ (git -C ${REPO} worktree add --detach ...), remove them at the end, never change a branch. For each finding: reproduce it on ${prevHead} at the person's boundary, show it fixed on ${head}, and run the new tests on ${prevHead} (they must fail) and ${head}. Then the UI suite on ${head} under the heavy lock. Verdict fix-needed only for a finding not fixed or a regression with evidence.`

phase('Fixup2')
const fix2 = await agent(fixup2Prompt, { label: 'fixup2:live-early', phase: 'Fixup2', isolation: 'worktree', schema: FIX_SCHEMA })
if (!fix2 || !/^[0-9a-f]{40}$/.test(String(fix2.head_sha))) {
  return { fix2, lenses: null, fix3: null, recheck: null, verdict: 'no-fixup2-head' }
}
log(`fixup2 head ${fix2.head_sha}: ${fix2.commits.length} commits, ${fix2.fixed.length} fixed, ${fix2.not_done.length} not done`)

phase('Check')
const lenses = (await parallel([
  () => agent(lensR1(fix2.head_sha, fix2), { label: 'check:R1-limit', phase: 'Check', schema: LENS }),
  () => agent(lensR2R3(fix2.head_sha, fix2), { label: 'check:R2R3-days-money', phase: 'Check', schema: LENS }),
])).filter(Boolean)
const blocked = lenses.filter((l) => l.verdict === 'fix-needed')
log(`checks: ${lenses.map((l) => `${l.lens}=${l.verdict}`).join(', ')}${lenses.length < 2 ? ' (a lens returned nothing)' : ''}`)
if (lenses.length === 2 && blocked.length === 0) {
  return { fix2, lenses, fix3: null, recheck: null, verdict: 'pass' }
}
if (lenses.length < 2) {
  return { fix2, lenses, fix3: null, recheck: null, verdict: 'lens-missing' }
}

phase('Fixup3')
const fix3 = await agent(fixup3Prompt(blocked), { label: 'fixup3:live-early', phase: 'Fixup3', isolation: 'worktree', schema: FIX_SCHEMA })
if (!fix3 || !/^[0-9a-f]{40}$/.test(String(fix3.head_sha))) {
  return { fix2, lenses, fix3, recheck: null, verdict: 'no-fixup3-head' }
}

phase('Recheck')
const recheck = await agent(recheckPrompt(fix2.head_sha, fix3.head_sha, blocked, fix3), { label: 'recheck:live-early', phase: 'Recheck', schema: LENS })
return { fix2, lenses, fix3, recheck, verdict: recheck && recheck.verdict === 'pass' ? 'pass' : 'fix-needed' }
