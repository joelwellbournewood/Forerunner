#!/bin/bash
export TMPDIR=/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/step3-long-temp-folder-like-windows-appdata-local-temp-review-cs
W=/home/user/Forerunner/.claude/worktrees/wf_5637fe69-17a-2
OUT=/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad
cd $W
echo "start $(date)" > $OUT/review-cs-status.txt
git -C $W rev-parse HEAD >> $OUT/review-cs-status.txt
git -C $W status --short >> $OUT/review-cs-status.txt
pnpm exec vitest run --project unit packages/commands/test $(ls packages/runtime/test/{conversation,chat,live-chat,closeout,money-words-sweep,task-proposal-sync,remote-watcher,helpers-composed,sandbox}*.test.ts 2>/dev/null | grep -v integration) > $OUT/review-cs-unit.txt 2>&1
echo "unit exit $? $(date)" >> $OUT/review-cs-status.txt
cd $W/apps/ui && pnpm exec vitest run --config vitest.config.ts > $OUT/review-cs-ui.txt 2>&1
echo "ui exit $? $(date)" >> $OUT/review-cs-status.txt
