#!/usr/bin/env bash
# Runs the remaining suites one at a time, each under the heavy lock.
cd /home/user/Forerunner/.claude/worktrees/wf_d7627aa5-b94-10 || exit 1
OUT=/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad
flock /tmp/frbench/heavy.lock pnpm test:integration > "$OUT/integration.log" 2>&1
echo "integration exit $?" >> "$OUT/suites.log"
flock /tmp/frbench/heavy.lock pnpm test:e2e > "$OUT/e2e.log" 2>&1
echo "e2e exit $?" >> "$OUT/suites.log"
flock /tmp/frbench/heavy.lock pnpm test:injection > "$OUT/injection.log" 2>&1
echo "injection exit $?" >> "$OUT/suites.log"
env -u FORERUNNER_ANTHROPIC_API_KEY -u ANTHROPIC_API_KEY -u FORERUNNER_TEST_GITHUB_TOKEN -u FORERUNNER_LIVE \
  flock /tmp/frbench/heavy.lock pnpm --filter @forerunner/live test > "$OUT/live.log" 2>&1
echo "live exit $?" >> "$OUT/suites.log"
(cd apps/ui && flock /tmp/frbench/heavy.lock pnpm vitest run --config vitest.config.ts > "$OUT/ui.log" 2>&1)
echo "ui exit $?" >> "$OUT/suites.log"
(cd apps/ui && flock /tmp/frbench/heavy.lock npx playwright test --config playwright.local.config.ts > "$OUT/pw.log" 2>&1)
echo "playwright exit $?" >> "$OUT/suites.log"
echo "all done" >> "$OUT/suites.log"
