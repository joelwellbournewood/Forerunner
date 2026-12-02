#!/bin/bash
W=/home/user/Forerunner/.claude/worktrees/wf_d7627aa5-b94-13
A=/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/aside
F=$W/packages/runtime/src/loop/status-board.ts
cp $F $A/status-board.ts
python3 - "$F" <<'EOF'
import sys
p=sys.argv[1]
s=open(p).read()
old="      const body = renderIssueBody(project.id, writers);"
assert s.count(old)==1
s=s.replace(old,"      const body = renderIssueBody(project.id, writers.filter((w) => w.login.toLowerCase() === String(login).toLowerCase()));")
open(p,'w').write(s)
EOF
cd $W/apps/ui
flock /tmp/frbench/heavy.lock timeout 1200 npx vitest run --config vitest.config.ts test/two-installs-feed-tail.test.ts -t "W8g-ghw-B3" > /tmp/frbench/fix-w8h-start-tests/statusbody-mutation.log 2>&1
cp $A/status-board.ts $F
