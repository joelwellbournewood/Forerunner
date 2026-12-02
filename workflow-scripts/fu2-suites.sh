#!/bin/bash
# Runs the remaining suites one at a time, each under the heavy lock, after pnpm check.
WT=/home/user/Forerunner/.claude/worktrees/wf_d7627aa5-b94-12
SP=/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad
cd $WT
flock /tmp/frbench/heavy.lock pnpm test:integration > $SP/fu2-int.log 2>&1; echo "exit $?" >> $SP/fu2-int.log
flock /tmp/frbench/heavy.lock pnpm test:e2e > $SP/fu2-e2e.log 2>&1; echo "exit $?" >> $SP/fu2-e2e.log
flock /tmp/frbench/heavy.lock pnpm test:injection > $SP/fu2-inj.log 2>&1; echo "exit $?" >> $SP/fu2-inj.log
env -u FORERUNNER_ANTHROPIC_API_KEY -u ANTHROPIC_API_KEY -u FORERUNNER_TEST_GITHUB_TOKEN -u FORERUNNER_LIVE flock /tmp/frbench/heavy.lock pnpm --filter @forerunner/live test > $SP/fu2-live.log 2>&1; echo "exit $?" >> $SP/fu2-live.log
(cd apps/ui && flock /tmp/frbench/heavy.lock pnpm vitest run --config vitest.config.ts > $SP/fu2-ui.log 2>&1; echo "exit $?" >> $SP/fu2-ui.log)
(cd apps/ui && flock /tmp/frbench/heavy.lock npx playwright test --config playwright.local.config.ts > $SP/fu2-pw.log 2>&1; echo "exit $?" >> $SP/fu2-pw.log)
echo done > $SP/fu2-suites.done
