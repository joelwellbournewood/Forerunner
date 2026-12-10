#!/bin/bash
cd /home/user/Forerunner/.claude/worktrees/wf_c3b53c3d-9d9-3 || exit 2
echo "== tsc (node)"
pnpm exec tsc -p tsconfig.node.json --noEmit; echo "tsc exit=$?"
echo "== biome on changed files"
pnpm exec biome check packages/runtime/src/loop/merge.ts packages/runtime/src/loop/ports.ts packages/runtime/src/daemon/compose.ts packages/runtime/src/daemon/event-lines.ts packages/runtime/test/dependent-branches-merge.test.ts packages/runtime/test/event-lines.test.ts testenv/src/githost/ops.ts testenv/src/githost/store.ts testenv/test/githost.test.ts apps/ui/test/real-daemon-merge.test.ts; echo "biome exit=$?"
echo "== ui real-daemon-merge"
cd apps/ui && pnpm exec vitest run --config vitest.config.ts test/real-daemon-merge.test.ts 2>&1 | tail -15
