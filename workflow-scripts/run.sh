#!/bin/bash
# Runs a walk script from the worktree (node resolves playwright through the recorder).
SP=/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad
cd /home/user/Forerunner/.claude/worktrees/wf_d7627aa5-b94-5 || exit 1
timeout "${2:-400}" node "$SP/$1.cjs"
echo "EXIT $?"
python3 - "$SP/$1-result.json" <<'EOF'
import json, sys
r = json.load(open(sys.argv[1]))
for k, v in r.items():
    s = json.dumps(v)
    print(k, "=>", s[:2500])
EOF
