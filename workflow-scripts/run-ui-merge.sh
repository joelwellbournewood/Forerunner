#!/bin/bash
cd /home/user/Forerunner/.claude/worktrees/wf_c3b53c3d-9d9-3/apps/ui || exit 2
exec pnpm exec vitest run --config vitest.config.ts test/real-daemon-merge.test.ts
