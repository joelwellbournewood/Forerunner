#!/bin/bash
# Red-first: run the new tests against the code at 6f76f881 (the fix's source files put back).
set -u
W=/home/user/Forerunner/.claude/worktrees/wf_da0f4fe1-52a-1
S=/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad
cd $W
export TMPDIR=/tmp/w36/RUNNER-1-AppData-Local-Temp
git checkout -- packages/capabilities/src/githost/git.ts packages/capabilities/src/githost/push-words.ts packages/runtime/src/loop/critic.ts packages/runtime/src/loop/folder-watch.ts
echo "== source at $(git rev-parse HEAD), diff of src vs HEAD:"; git diff --stat -- packages/capabilities/src packages/runtime/src
pnpm exec vitest run --project unit packages/capabilities/test/git.test.ts -t "U-108 round 2" > $S/red-git.log 2>&1; echo "git.test.ts exit $?"
pnpm exec vitest run --project unit packages/capabilities/test/pr-executor.test.ts -t "U-108 round 2" > $S/red-pr.log 2>&1; echo "pr-executor exit $?"
pnpm exec vitest run --project unit packages/runtime/test/folder-git-fsmonitor.test.ts > $S/red-fsm.log 2>&1; echo "fsmonitor exit $?"
pnpm exec vitest run --project integration packages/capabilities/test/git-lfs-push.integration.test.ts > $S/red-int.log 2>&1; echo "integration exit $?"
cp $S/r2-fixed/git.ts $S/r2-fixed/push-words.ts packages/capabilities/src/githost/
cp $S/r2-fixed/critic.ts $S/r2-fixed/folder-watch.ts packages/runtime/src/loop/
echo "== restored:"; git diff --stat -- packages/capabilities/src packages/runtime/src
