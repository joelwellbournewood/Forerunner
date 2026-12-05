#!/bin/bash
set -u
unset FORERUNNER_ANTHROPIC_API_KEY FORERUNNER_TEST_GITHUB_TOKEN GH_TOKEN GITHUB_TOKEN ANTHROPIC_API_KEY
cd /tmp/frbench/c1fx-wt
L=/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad
export FORCE_COLOR=0
echo "== check start $(date -u +%T)"
flock /tmp/frbench/heavy.lock pnpm check > $L/v-check.log 2>&1; echo "== check exit $? $(date -u +%T)"
for i in $(seq 20); do
  flock /tmp/frbench/heavy.lock npx vitest run --project unit packages/runtime/test/verification.test.ts packages/runtime/test/try-run.test.ts > $L/v-rep-$i.log 2>&1
  echo "== rep $i exit $? $(grep -E '^ +Tests ' $L/v-rep-$i.log | tr -s ' ') $(date -u +%T)"
done
flock /tmp/frbench/heavy.lock pnpm test:integration > $L/v-int.log 2>&1; echo "== integration exit $? $(date -u +%T)"
flock /tmp/frbench/heavy.lock pnpm test:e2e > $L/v-e2e.log 2>&1; echo "== e2e exit $? $(date -u +%T)"
echo "== VALIDATE-DONE"
