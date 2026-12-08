export const meta = {
  name: 'winfix-validate-63f54297',
  description: 'Run every suite required before a push on the tree of fix/win-keystore-stall (63f54297 = work branch baf73769 + the git-config and keystore fixes): install, audit, pnpm check, UI suite and Playwright, integration with the helper container required on a private dockerd, e2e, injection. Read only for the repository; no merge, no push.',
  phases: [{ title: 'Validate', detail: 'detached worktree at 63f54297, every suite under the heavy lock' }],
}
const REPO = '/home/user/Forerunner'
const HEAD = '63f542970748064bb8b4e772913ca218cc256e01'
const BASE = 'baf7376939779c1e2177f532dfc860b6435aedc1'
const SCHEMA = {
  type: 'object',
  properties: {
    verdict: { type: 'string', enum: ['pass', 'fail'] },
    suites: { type: 'array', items: { type: 'object', properties: { command: { type: 'string' }, result: { type: 'string' } }, required: ['command', 'result'] } },
    container_case: { type: 'string' },
    failures: { type: 'array', items: { type: 'object', properties: { test: { type: 'string' }, cause: { type: 'string' }, on_base_too: { type: 'string' } }, required: ['test', 'cause', 'on_base_too'] } },
    cleanup: { type: 'string' },
  },
  required: ['verdict', 'suites', 'container_case', 'failures', 'cleanup'],
}
phase('Validate')
const r = await agent(`Validate one tree of Forerunner before it is merged and pushed. Do not merge, push, commit or change any branch.

The tree: ${HEAD} (branch fix/win-keystore-stall) = the work branch claude/nifty-knuth-f9udt0 at ${BASE} plus two reviewed fixes: f1214b7c (helpers-core test: planted git config paths parse on Windows; files packages/runtime/test/helpers-copy.test.ts, testenv/src/git-config.ts, testenv/test/git-config.test.ts, docs/maintainers/testing.md) and 63f54297 (scripts/android-keystore.mjs bounds, names and times every keytool call; scripts/android-keystore.test.ts; docs/maintainers/release.md). A --no-ff merge of it into the work branch has exactly this tree, so your run is the merge's validation. CLAUDE.md: pnpm check, pnpm test:integration, pnpm test:e2e and the UI suite run before every push.

Work only in your own detached worktree: \`git -C ${REPO} worktree add --detach /tmp/frbench/winfix-validate ${HEAD}\`; run everything there with absolute paths; remove it at the end (\`git -C ${REPO} worktree remove --force /tmp/frbench/winfix-validate\`). Never touch ${REPO}'s working tree, its checked-out branch, or anything under ${REPO}/.claude/worktrees/. Machine rule: one heavy command at a time, each as \`flock /tmp/frbench/heavy.lock <command>\`.

Run, in order:
- pnpm install --frozen-lockfile ; pnpm audit --audit-level high
- DOCS_CHECK_BASE=origin/claude/nifty-knuth-f9udt0 pnpm check (it must say which docs it checked). Lint 0 warnings.
- the UI suite: cd apps/ui && npx vitest run --config vitest.config.ts ; Playwright with the local config (copy /tmp/frbench/pw-local.config.template.ts in as apps/ui/playwright.local.config.ts for the run, remove it after; never commit it).
- pnpm test:integration with FORERUNNER_HELPER_CONTAINER_REQUIRED=1 and DOCKER_HOST pointing at your own private dockerd: every path under /tmp/frbench/winfix-dk (data-root, exec-root, pidfile, socket); start it detached, \`( nohup dockerd --data-root /tmp/frbench/winfix-dk/data --exec-root /tmp/frbench/winfix-dk/exec --pidfile /tmp/frbench/winfix-dk/docker.pid -H unix:///tmp/frbench/winfix-dk/docker.sock > /tmp/frbench/winfix-dk/dockerd.log 2>&1 & )\` (not as a tool background task, which is stopped at its time limit; if another dockerd's bridge collides, add --bridge=none or a distinct --bip as earlier runs did). The runner image: pull mirror.gcr.io/library/node:22-bookworm-slim and tag it node:22-bookworm-slim and forerunner-runner:local; Docker Hub may answer 429: pull from mirror.gcr.io and tag buildpack-deps:bookworm-scm the same way, changing no test file. Say whether packages/runtime/test/helpers-container.integration.test.ts RAN (its describe title names the engine) in container_case; a skip is not a pass. Stop the dockerd by the PID in its pidfile (never pkill -f) and remove the folder.
- pnpm test:e2e ; pnpm test:injection
If a suite fails: say whether the same test fails on ${BASE} too (run just that test in a second detached worktree at ${BASE}, then remove it), and whether the cause is in the two fixes. Never weaken, skip or retry a test, never raise a timeout. A flaky-looking failure is reported with its log, not re-run until it passes.
Stand-in model only; never use FORERUNNER_ANTHROPIC_API_KEY, FORERUNNER_TEST_GITHUB_TOKEN, GH_TOKEN or GITHUB_TOKEN. Never print a token. Report every suite's command and result (files and tests counts), and what you cleaned up.`, { label: 'validate:winfix', phase: 'Validate', schema: SCHEMA })
return r
