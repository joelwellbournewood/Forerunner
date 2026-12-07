export const meta = {
  name: 'sk-helpers-core-check2',
  description: 'helpers-core: independent check of the fix-up (bb3a6d32 to e4d9bb0a) for the two never-cut test gaps; one more fix and check only if needed. No merge.',
  phases: [
    { title: 'Check', detail: 'independent: new cases fail when the guard is weakened, pass on head; the sdk.ts change has no side effects; Docker case really runs' },
    { title: 'Fix again', detail: 'only if the check found a blocker' },
    { title: 'Check again', detail: 'only after Fix again' },
  ],
}

const REPO = '/home/user/Forerunner'
const FROM = 'bb3a6d32a22b3e1ec0a180fbec9cc9429d7cc1a1'
const HEAD = 'e4d9bb0a23bc17353338982f4928e5d5f9e2d9d7'
const BASE = '8c61e015debae1aabc112ccea43f35cf94749245'
const TRAILER = `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01RnhAjh3NRzs8pWu1az7fYz`

const FINDINGS = [
  { id: 'B1', issue: "HL-5 (never cut): no committed case ran a helper's commands. (1) Docker case: in a container, the helper's run_command writes to the parent's absolute path, runs git update-ref on the task branch, sets core.hooksPath with a pre-commit, plants a .gitattributes filter and a .git file; afterwards the parent's files, refs, .git/config and hooks are byte-identical, the marker is absent and the patch holds only the helper's own changes. (2) Process stand-in case: the helper's tools hold no run_command, a forged run_command is refused with tool_not_allowed, the finished event says 'could not run checks here: no container sandbox', and a tier-2 task with no engine is not put back to ready.", expected: 'Both committed; the Docker one gated on an engine so it runs in the Linux CI integration job; the process one runs everywhere; each fails if the copy, the hooks backstop or the tool list is weakened.' },
  { id: 'B2', issue: "HL-2 (never cut): no test asserted that the SDK coder's mcp__forerunner__ask_helper server timeout equals the helper timeout (the SDK default is effectively unbounded), and no test covered a subscription coder without hostCommands asking for a helper with commands (the helper must get no run_command or Bash, and the finished event and the coder's result must say why).", expected: 'A composed case reading the SDK MCP server config as Claude Code gets it; a subscription-without-hostCommands case.' },
]

const COMMON = `
Context: Forerunner (main checkout ${REPO}, work branch claude/nifty-knuth-f9udt0 at ${BASE}) is a desktop app: a persistent AI project manager that plans work, delegates tasks to specialist agents and has a critic review them; React UI in apps/ui, local daemon in packages/runtime. The area "helpers-core" (branch fix/helpers-core) lets a specialist hand one precise piece of work to a cheaper helper in a sealed copy (ADR 0125). Reports: fix /tmp/frbench/runW8-SK-fix-helpers-core.json, first review /tmp/frbench/runW8-SK-review-helpers-core.json, fix-up /tmp/frbench/runW8-SK-fixup-helpers-core.json (claims, not facts).

Rules (binding):
- Validation: AGENTS.md and docs/maintainers/validation.md. A test counts only if it can fail: it must fail when the guard it covers is weakened, and new behaviour tests must fail on the base for the right reason. Never weaken, skip or retry a test or raise a timeout to hide a flake.
- Stand-in only: --provider bench and the stand-in GitHub. Never use FORERUNNER_ANTHROPIC_API_KEY, FORERUNNER_TEST_GITHUB_TOKEN, GH_TOKEN or GITHUB_TOKEN. No real model, no real GitHub. Never print a secret.
- Machine: 16 GB, 4 CPUs, no swap. One heavy command at a time: prefix pnpm install, every test run, tsc over a package and Playwright with \`flock /tmp/frbench/heavy.lock\`. At most one bench at a time; stop it by its PID or scripts/bench/stop.mjs; never pkill -f.
- Docker: if you need an engine, start your own: \`dockerd --data-root /tmp/frbench/<your dir>/docker/data --exec-root /tmp/frbench/<your dir>/docker/exec --pidfile /tmp/frbench/<your dir>/docker/dockerd.pid -H unix:///tmp/frbench/<your dir>/docker/docker.sock\` in the background (log to a file), set DOCKER_HOST to that socket for the test run, then stop dockerd by the PID in its pidfile (kill <pid>, never pkill) and delete that directory. Report whether the container case ran or was skipped.
- Playwright: \`cp /tmp/frbench/pw-local.config.template.ts apps/ui/playwright.local.config.ts\` and run with --config playwright.local.config.ts (never commit that file; never run playwright install).
- Windows CI is several times slower: in new tests wait for the event, not for real time.
- Do not edit docs/status/UPDATE-LOG.md, CHANGELOG.md, docs/requirements.md or docs/design/core-experience.md. Do update the maintainer doc of every module you change.
- Never push, never open a pull request, never touch ${REPO}'s working tree or its checked-out branch. Never git add -N.
`

const FIX_SCHEMA = {
  type: 'object',
  properties: {
    branch: { type: 'string' }, head_sha: { type: 'string' },
    commits: { type: 'array', items: { type: 'object', properties: { sha: { type: 'string' }, subject: { type: 'string' } }, required: ['sha', 'subject'] } },
    fixed: { type: 'array', items: { type: 'object', properties: { problem: { type: 'string' }, failing_test_before: { type: 'string' }, how: { type: 'string' } }, required: ['problem', 'failing_test_before', 'how'] } },
    not_done: { type: 'array', items: { type: 'object', properties: { problem: { type: 'string' }, why: { type: 'string' } }, required: ['problem', 'why'] } },
    validation: { type: 'array', items: { type: 'object', properties: { command: { type: 'string' }, result: { type: 'string' } }, required: ['command', 'result'] } },
    new_problems: { type: 'array', items: { type: 'string' } },
  },
  required: ['branch', 'head_sha', 'commits', 'fixed', 'not_done', 'validation'],
}

const LENS = {
  type: 'object',
  properties: {
    verdict: { type: 'string', enum: ['pass', 'fix-needed'] },
    blocking: { type: 'array', items: { type: 'object', properties: { issue: { type: 'string' }, evidence: { type: 'string' }, where: { type: 'string' }, expected: { type: 'string' } }, required: ['issue', 'evidence', 'expected'] } },
    non_blocking: { type: 'array', items: { type: 'string' } },
    tests_run: { type: 'array', items: { type: 'object', properties: { file: { type: 'string' }, on_head: { type: 'string' }, weakened_or_base: { type: 'string' } }, required: ['file', 'on_head', 'weakened_or_base'] } },
    container_case: { type: 'string', description: 'ran on an engine / skipped, with the evidence' },
    notes: { type: 'string' },
  },
  required: ['verdict', 'blocking', 'non_blocking', 'tests_run', 'container_case'],
}

const checkPrompt = (from, head, findings, report) => `${COMMON}
You check, independently and skeptically, a fix-up of fix/helpers-core: from ${from} to ${head}. You did not write it. It answers these findings of the first review: ${JSON.stringify(findings)}. Its report (claims, not facts): ${JSON.stringify(report)}
Work only in your own detached worktree under /tmp/frbench/ (\`git -C ${REPO} worktree add --detach /tmp/frbench/check2-helpers-core ${head}\`), install with the heavy lock, and remove it at the end (\`git -C ${REPO} worktree remove --force <dir>\`). Never change fix/helpers-core or any branch.
1. Read the diff ${from}..${head} and the new and changed tests in full. For each finding, say whether the committed cases now cover every part of it.
2. Show that each new case can fail. Choose your own weakenings (not only the fix-up's): for B1(1) e.g. the helper's lease mounting the parent's folder, helperPatch without its own --git-dir/--work-tree, the hooks backstop off; for B1(2) run_command left in the helper's tools on the process stand-in, the tier-2 no-engine task put back to ready; for B2 the SDK server timeout withheld or set to the SDK default, Bash or run_command left in a subscription helper's options. Run the case after each weakening (it must fail for the right reason), then restore with git checkout and confirm git status is clean.
3. Run the Docker case on a real engine (start your own dockerd as the rules say). It must run, not skip, and pass on ${head}. Report the evidence.
4. The product change: sdkToolServer now passes the longest served tool's timeoutMs as the MCP server's timeout. Check every tool that server serves (use_skill, ask_helper, any other) and every caller: does any tool now time out sooner or later than before, and is that right? Does a non-helper session (helpers off) get the same server config as on ${BASE}? Any other product line the fix-up changed: say what it does.
5. Run on ${head}, each under the heavy lock: pnpm check, pnpm test:integration (with your DOCKER_HOST), pnpm test:e2e, pnpm test:injection, and the UI suite once (cd apps/ui && npx vitest run --config vitest.config.ts). Report the counts.
Verdict fix-needed only for a finding not covered, a test that cannot fail, a container case that does not really run, a regression, or a product change with a wrong side effect. Everything else is non_blocking.`

const fixPrompt = (findings, from) => `${COMMON}
You make a second fix-up of fix/helpers-core.
You run in a fresh git worktree (your current directory). Set it up: \`git checkout -B fixup2-helpers-core fix/helpers-core\` (check HEAD is ${from}), \`flock /tmp/frbench/heavy.lock pnpm install --frozen-lockfile\`.
Fix these, each with a test that fails before and passes after (if you judge one wrong, say why with evidence instead):
${findings.map((f, i) => `${i + 1}. ${JSON.stringify(f)}`).join('\n')}
Commit after each item with its tests green (message \`helpers-core: what changed (HL-n)\`, a body with why, the root cause and the test that failed before, ending with these two lines:
${TRAILER}
) and after EVERY commit run \`git branch -f fix/helpers-core HEAD\`. Then the full validation, each under the heavy lock: pnpm check, pnpm test:integration (with a Docker engine as the rules say), pnpm test:e2e, pnpm test:injection, the UI suite if any UI file changed, Playwright if any UI file changed. All green, or explain each failure. \`git grep -n "^<<<<<<< "\` finds nothing; nothing uncommitted; \`git branch -f fix/helpers-core HEAD\`; stop any engine or bench you started. Return the report.`

phase('Check')
const fixup = { head_sha: HEAD, note: 'see /tmp/frbench/runW8-SK-fixup-helpers-core.json' }
const check = await agent(checkPrompt(FROM, HEAD, FINDINGS, fixup), { label: 'check2:helpers-core', phase: 'Check', schema: LENS })
if (!check) return { check: null, fix2: null, check3: null, verdict: 'check-missing' }
log(`check2: ${check.verdict} (${check.blocking.length} blocking); container case: ${check.container_case}`)
if (check.verdict === 'pass') return { check, fix2: null, check3: null, verdict: 'pass', head: HEAD }

phase('Fix again')
const fix2 = await agent(fixPrompt(check.blocking, HEAD), { label: 'fixup2:helpers-core', phase: 'Fix again', isolation: 'worktree', schema: FIX_SCHEMA })
if (!fix2 || !/^[0-9a-f]{40}$/.test(String(fix2.head_sha)) || fix2.head_sha === HEAD) {
  return { check, fix2, check3: null, verdict: 'no-fix2-head' }
}

phase('Check again')
const check3 = await agent(checkPrompt(HEAD, fix2.head_sha, check.blocking, fix2), { label: 'check3:helpers-core', phase: 'Check again', schema: LENS })
return { check, fix2, check3, verdict: check3 && check3.verdict === 'pass' ? 'pass' : 'fix-needed', head: fix2.head_sha }
