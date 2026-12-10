#!/bin/bash
cd /home/user/Forerunner/.claude/worktrees/wf_c3b53c3d-9d9-3 || exit 2
T=packages/runtime/test
exec pnpm exec vitest run \
  $T/dependent-branches-merge.test.ts $T/dependent-branches-restart.test.ts $T/dependent-branches.test.ts \
  $T/l3-merge.test.ts $T/loop-merge.test.ts $T/merge-in-app-restart.test.ts $T/merge-in-app.test.ts \
  $T/merge-record-restart.test.ts $T/merge-record.test.ts $T/merged-copy-restart.test.ts $T/merged-copy.test.ts \
  $T/merged-elsewhere.test.ts $T/pr-answers-page.test.ts $T/pr-answers-takeout.test.ts $T/pr-answers.test.ts \
  $T/pull-requests-view.test.ts $T/task-words-merge.test.ts $T/event-lines.test.ts \
  testenv/test/githost.test.ts packages/capabilities/test/github.test.ts
