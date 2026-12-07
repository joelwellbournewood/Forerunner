export const meta = {
  name: 'sk-live-early-fixup4',
  description: 'live-early targeted fix: the regression the third fix-up made (a limit-held pull request beside "Nothing left."), then an independent check (one more fix and check only if needed)',
  phases: [
    { title: 'Fix', detail: 'every reader of the kept pull request reason counts a limit-held one; failing-first on 1d38e50f' },
    { title: 'Check', detail: 'independent: reproduce on 1d38e50f, fixed on the new head, sweep the reason readers' },
    { title: 'Fix again', detail: 'only if the check found a blocker' },
    { title: 'Check again', detail: 'only after Fix again' },
  ],
}

const REPO = '/home/user/Forerunner'
const BRANCH = 'claude/nifty-knuth-f9udt0'
const BASE = '1d38e50f061fbb3e49ed03a43fbd5b605bdc1e08'
const TRAILER = `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01RnhAjh3NRzs8pWu1az7fYz`

const FINDING = {
  issue: "R1, accept path (a regression from the third fix-up, commit 366fccef). The fix-up changes the reason of a kept task whose pull request GitHub's limit refuses to prLimitReason, but runner.ts still builds prWaits only from rows whose reason === PR_WAITS_REASON. A task done in this session whose pull request waits for GitHub's limit is therefore not counted in prWaits. result.ts's 'nothing left' builder (W8g-ghw2-lastresult: 'not while a done task's pull request still waits to open') then adds 'Nothing left.' to the session result and to the Overview's Last result. The same screen's Next and Tasks row say the pull request still opens at the next Start.",
  evidence: "Real-daemon probe through the UI's client, stand-in GitHub only. A first task runs while GitHub answers. GitHub is then unreachable during a second task's run, so the work is kept. At the critic's accept, the stand-in's secondaryLimit refuses POST /repos/alice/rvaccept/pulls (403, Retry-After 3600). Head 1d38e50f: log 'GitHub's limit on changes is reached until 7 December 11:24, so the pull request of \"Write kite/offline.txt for the days offline\" did not open: it opens at your next Start once the limit lifts.'; session summary and Overview Last result both 'Did 1 task: ... it opens at your next Start once the limit lifts.\\nNothing left. CHF 0.01.'; Next '...its pull request opens at your next Start after GitHub's limit on changes lifts at 7 December 11:24.'; Tasks row 'Accepted · pull request opens once GitHub's limit lifts'. On 4a7fd79a the same scenario has no 'Nothing left.' (probe outputs /tmp/frbench/rv3le-logs/probe-accept-head.txt and probe-accept-base.txt).",
  where: "packages/runtime/src/session/runner.ts:5237-5240 (prWaits), packages/runtime/src/session/result.ts:871 ('nothing left' builder); accept path openOrKeepWaiting -> keptPullRequests.waits; the new reason is set at runner.ts:6860 (const reason = limited ? prLimitReason(limited.lifts) : PR_WAITS_REASON)",
  expected: "A done task whose pull request waits for GitHub's limit counts as waiting wherever the waiting reason is read (keptForPullRequest(reason) !== null, not reason === PR_WAITS_REASON). The limit task never also gets a 'once GitHub answers' line: its limit line stays the only line for that fact. A real-daemon case in apps/ui/test/real-daemon-github-limit.test.ts covers the accept path (work kept, then GitHub's secondary limit on POST /pulls at the critic's accept) and asserts the session summary and the Overview's Last result never say 'Nothing left.' while Next says the pull request opens after the limit lifts. That case fails on 1d38e50f.",
}
const SECOND = "Same screen, same cause (one place per fact, docs/design/core-experience.md section 5 rule 9): on the accept path the Overview's Last result repeats the whole limit sentence beside Next, which says the same fact; lastResultBesideNext shortens prStillWaits lines but not the third fix-up's limit lines (prLimitResultLines)."

const COMMON = `
Context: Forerunner (main checkout ${REPO}, work branch ${BRANCH}) is a desktop app: a persistent AI project manager that plans work, delegates tasks to specialist agents and has a critic review them; React UI in apps/ui, local daemon in packages/runtime. The area "live-early" (branch fix/live-early, head ${BASE}) has had three fix-ups; the reports are /tmp/frbench/runW8-SK-fixup-live-early.json and /tmp/frbench/runW8-SK-fixup2-live-early.json (keys fix2, lenses, fix3, recheck). The third fix-up (commits 366fccef, ba28fa41, 1d38e50f) made a waiting pull request turned away by GitHub's rate limit say the limit and when it lifts, through a new task reason prLimitReason(lifts) beside the old PR_WAITS_REASON, read through keptForPullRequest (packages/runtime/src/session/github-wait.ts). Its independent recheck found one regression this change caused; this round fixes that and nothing wider.

The rule (binding): fix the whole rule on every path. Here the rule is: a done task whose pull request waits to open (because GitHub did not answer, OR because GitHub's limit turned it away) counts as waiting on every reader of the task's reason, and the person reads exactly one line for that fact. So: grep the whole repository (packages/*/src, apps/ui/src, apps/ui/test/fake-daemon.ts) for every comparison with PR_WAITS_REASON or its literal text, and every reader that decides "waits to open" from a task's reason, and make each one count a limit-held pull request too (through keptForPullRequest or one helper, not a copy). List each in paths_swept with what it does now.

Rules (binding):
- Validation: AGENTS.md and docs/maintainers/validation.md. A fix counts only with a test that fails on ${BASE} for the right reason and passes after, at the boundary the person uses (a real-daemon case through the UI's client, apps/ui/test/real-daemon-<topic>.test.ts; or a UI test that reads what the screen shows). Never assert words your own scripted stand-in reply supplies. Never weaken, skip or delete a test; never raise a timeout to hide a flake. A changed daemon route changes apps/ui/test/fake-daemon.ts in the same commit.
- Words the person sees (docs/design/core-experience.md section 5): one sentence read at a glance, CHF only, names not ids, "you" only for the person looking, no markdown, no raw states, a sentence promises only what the app does, one place per fact.
- Stand-in only: --provider bench and the stand-in GitHub (its secondaryLimit fault, and <bench>/githost-limit.json on a bench). Never use FORERUNNER_ANTHROPIC_API_KEY, FORERUNNER_TEST_GITHUB_TOKEN, GH_TOKEN or GITHUB_TOKEN. No real model, no real GitHub. Never print a secret.
- Machine: 16 GB, 4 CPUs, no swap. One heavy command at a time: prefix pnpm install, every test run, tsc over a package and Playwright with \`flock /tmp/frbench/heavy.lock\`. At most one bench at a time; stop it by its PID or scripts/bench/stop.mjs; never pkill -f.
- Playwright: \`cp /tmp/frbench/pw-local.config.template.ts apps/ui/playwright.local.config.ts\` and run with --config playwright.local.config.ts (never commit that file; never run playwright install).
- Windows CI is several times slower: in new tests wait for the event, not for real time; any real-time wait is at least 10 s with a message saying what it saw.
- Do not edit docs/status/UPDATE-LOG.md, CHANGELOG.md, docs/requirements.md or docs/design/core-experience.md. Do update the maintainer doc of every module you change (docs/maintainers/*).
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

const fixPrompt = (findings, from, label, ports) => `${COMMON}
You make ${label} of fix/live-early.
${SETUP(`${label.replace(/\s+/g, '-')}-live-early`, ports[0], ports[1], `\`git checkout -B ${label.replace(/\s+/g, '-')}-live-early fix/live-early\` (check HEAD is ${from})`)}

Fix these, each with a failing-first test as the rules say (if you judge one wrong, say why with evidence instead):
${findings.map((f, i) => `${i + 1}. ${typeof f === 'string' ? f : JSON.stringify(f)}`).join('\n')}
Then the sweep the rule asks for (every reader of the kept pull request reason).

Commit after each item with its tests green (message \`area: what changed (W8j-stf-sourcewords)\`, a body with why, root cause and the test that failed before, ending with these two lines:
${TRAILER}
) and after EVERY commit run \`git branch -f fix/live-early HEAD\`. Then the full validation, each under the heavy lock: pnpm check, pnpm test:integration, pnpm test:e2e, pnpm test:injection, the UI suite (cd apps/ui && npx vitest run --config vitest.config.ts) and Playwright with the local config. All green, or explain each failure. \`git grep -n "^<<<<<<< "\` finds nothing; nothing uncommitted; \`git branch -f fix/live-early HEAD\`; stop any bench; remove apps/ui/playwright.local.config.ts. Return the report (only your changes, plus the final head).`

const checkPrompt = (from, head, findings, report, ports) => `${COMMON}
You check, independently and skeptically, a targeted fix of fix/live-early: from ${from} to ${head}. You did not write it. It answers these findings: ${JSON.stringify(findings)}. Its report (claims, not facts): ${JSON.stringify(report)}
Work only in your own detached worktrees under /tmp/frbench/ (\`git -C ${REPO} worktree add --detach /tmp/frbench/<your dir> <sha>\`; one for ${head}, one for ${from}), install with the heavy lock, and remove them at the end (\`git -C ${REPO} worktree remove --force <dir>\`). Never change fix/live-early or any branch. Bench ports if needed: daemon ${ports[0]}, UI ${ports[1]}; stop it.
1. Reproduce each finding on ${from} at the person's boundary (the accept path: work kept while GitHub does not answer, then GitHub's secondary limit on POST /pulls at the critic's accept; also the Start path the third fix-up covered) and show what the person reads on ${head}: session summary, the Overview's Last result, Next, the header, the Tasks row, the Start dialog. No "Nothing left." while a pull request waits to open; exactly one line per fact; no "once GitHub answers" for a limit-held one.
2. Hunt for readers the fix missed: grep the whole repository for PR_WAITS_REASON, its literal text, keptForPullRequest and prLimitReason, and every reader that decides from a task's reason that its pull request waits to open. For each, say what it does now with a limit-held pull request; reproduce any that is still wrong.
3. Run the new tests on ${head} and copy them onto the ${from} worktree: each must fail there for the right reason. Run the test files of every reader the diff touched on ${head}, then the UI suite on ${head} once under the heavy lock.
Verdict fix-needed only for a finding not fixed, a reader still wrong with evidence, a test that cannot fail, or a regression. Everything else is non_blocking.`

phase('Fix')
const findings1 = [FINDING, SECOND]
const fix = await agent(fixPrompt(findings1, BASE, 'fixup4', [49800, 3400]), { label: 'fixup4:live-early', phase: 'Fix', isolation: 'worktree', schema: FIX_SCHEMA })
if (!fix || !/^[0-9a-f]{40}$/.test(String(fix.head_sha)) || fix.head_sha === BASE) {
  return { fix, check: null, fix2: null, check2: null, verdict: 'no-fix-head' }
}
log(`fixup4 head ${fix.head_sha}: ${fix.commits.length} commits, ${fix.fixed.length} fixed, ${fix.not_done.length} not done`)

phase('Check')
const check = await agent(checkPrompt(BASE, fix.head_sha, findings1, fix, [49810, 3410]), { label: 'check:fixup4', phase: 'Check', schema: LENS })
if (!check) return { fix, check: null, fix2: null, check2: null, verdict: 'check-missing' }
log(`check: ${check.verdict} (${check.blocking.length} blocking)`)
if (check.verdict === 'pass') return { fix, check, fix2: null, check2: null, verdict: 'pass' }

phase('Fix again')
const fix2 = await agent(fixPrompt(check.blocking, fix.head_sha, 'fixup5', [49820, 3420]), { label: 'fixup5:live-early', phase: 'Fix again', isolation: 'worktree', schema: FIX_SCHEMA })
if (!fix2 || !/^[0-9a-f]{40}$/.test(String(fix2.head_sha)) || fix2.head_sha === fix.head_sha) {
  return { fix, check, fix2, check2: null, verdict: 'no-fix2-head' }
}

phase('Check again')
const check2 = await agent(checkPrompt(fix.head_sha, fix2.head_sha, check.blocking, fix2, [49830, 3430]), { label: 'check2:fixup5', phase: 'Check again', schema: LENS })
return { fix, check, fix2, check2, verdict: check2 && check2.verdict === 'pass' ? 'pass' : 'fix-needed' }
