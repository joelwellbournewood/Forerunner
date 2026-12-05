#!/bin/bash
cd /tmp/frbench/statuswrite-rv
echo "== biome on changed files"; npx biome check packages/runtime/src/session/executor.ts packages/runtime/src/skills/resolve.ts packages/runtime/src/daemon/compose.ts packages/runtime/test/skills-read-once.test.ts packages/runtime/test/skills-module.test.ts 2>&1 | tail -3
echo "== typecheck node"; npx tsc -p tsconfig.node.json --noEmit > /tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/tsc.out 2>&1; echo "tsc exit=$?"; tail -5 /tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/tsc.out
echo "== docs:check"; node scripts/docs-check.mjs 2>&1 | tail -3
echo "== docs:links"; node scripts/link-check.mjs 2>&1 | tail -3
echo "== skills tests"; npx vitest run --project unit packages/runtime/test/skills-run.test.ts packages/runtime/test/skills-module.test.ts packages/runtime/test/skills-read-once.test.ts packages/runtime/test/skills-records.test.ts packages/runtime/test/skills-claude-code.test.ts packages/runtime/test/estimates-skills.test.ts packages/runtime/test/brief.test.ts packages/runtime/test/token.test.ts packages/runtime/test/loop-docs.test.ts 2>&1 | grep -E "Test Files|Tests |FAIL|✗|×" | head -20
